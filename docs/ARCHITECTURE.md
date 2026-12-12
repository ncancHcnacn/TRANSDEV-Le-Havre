# Architecture de « Mon Espace »

Application du personnel de Transdev Le Havre : santé, sécurité et vie pratique.
Une seule base de code sert le site web (PWA), l'application Android / iOS
(Capacitor) et le serveur.

```
 Téléphone / PC                       Machine serveur (Docker)
┌──────────────────────┐   HTTPS    ┌──────────┐  HTTP   ┌───────────────┐  HTTP   ┌──────────────┐
│ static/ (HTML, CSS,  │──────────▶ │  proxy   │───────▶ │ app (Rust,    │───────▶ │ db (rqlite = │
│ modules JS)          │  :8443     │  nginx   │  :8080  │ axum)         │  :4001  │ SQLite)      │
│ PWA ou app Capacitor │            │ certif.  │         │ données en    │         │ volume db    │
│ IndexedDB : clés     │            └──────────┘         │ mémoire + DB  │         └──────────────┘
│ localStorage : suivi │                                 │ fichiers :    │
└─────────┬────────────┘                                 │ volume        │   ffmpeg (compression
          │  WebRTC (appels vidéo, téléphone à téléphone) │ data          │   des vidéos, en tâche
          └──────────── option : relais TURN (coturn) ────└───────────────┘   de fond)
```

## Principes

- **Aucun framework, aucune étape de build** côté client : des modules ES
  (`static/js/*.js`) chargés tels quels. Ce qui est dans `static/` est ce qui est
  servi, et ce qui est embarqué dans l'app mobile.
- **Hors ligne d'abord** : service worker (`static/sw.js`, réseau d'abord, repli
  cache ; l'API n'est jamais mise en cache), copies locales des actus et guides.
- **Les données de santé restent sur le téléphone** (`journal.js`, par matricule).
  Le serveur ne reçoit que des compteurs anonymes (`stats.rs`).
- **Le serveur ne lit pas les messages** : chiffrement de bout en bout dans le
  navigateur (`crypto.js`). Il ne voit que des enveloppes opaques et des
  métadonnées (qui, quand).
- **Jamais distraire un conducteur qui roule** : pas de sonnerie, rappels
  discrets, rien pendant une séance ; bandeau « à l'arrêt » permanent.
- **Charte Transdev** : rouge `#FF0000` (texte rouge `#E00000`), noir `#1E1E1E`,
  Verdana, angles droits, pictogrammes officiels (`static/img/picto/`).
- **CSP stricte** : aucun script ni attribut `style` en ligne dans le HTML. Les
  styles calculés se posent depuis JS (`el.style.x = …`).

## Serveur (`src/`)

Rust 2021, axum 0.7, tokio. Un dossier par domaine ; un domaine trop gros est
lui-même un dossier (`mod.rs` + un fichier par sujet). Aucun fichier ne dépasse
~450 lignes.

```
src/
├── main.rs          démarrage : chargement des collections, tâches de fond, écoute
├── routes.rs        table des routes, CORS, en-têtes de sécurité (CSP), fichiers statiques
├── infra/           socle
│   ├── state.rs     AppState (état en mémoire, un Mutex par collection), collections persistantes, uid()
│   ├── db.rs        persistance rqlite : une table par collection, save() n'écrit que les différences
│   └── media.rs     compression ffmpeg en arrière-plan, validation du cadrage « x% y% »
├── auth/            comptes
│   ├── mod.rs       (réexporte tout : crate::auth::user, crate::auth::staff…)
│   ├── session.rs   sessions à jeton (empreinte SHA-256), user()/staff()/authed(), déconnexion
│   ├── login.rs     connexion, argon2, freins aux essais répétés, mot de passe
│   ├── model.rs     User, appareils, horaires et absences, validations
│   ├── seed.rs      comptes de démonstration, premier administrateur, chargement
│   ├── account.rs   clé publique, appareils, suppression de compte
│   └── staff.rs     annuaire, contacts, horaires et absences du staff
├── messaging/       messagerie
│   ├── chat/        conversations chiffrées : model (types, droits, purge), read, send, typing
│   ├── calls/       appels vidéo : signalisation WebRTC (mod.rs), identifiants TURN (ice.rs)
│   ├── vault.rs     coffre de la clé de compte (« code de messagerie »)
│   ├── alerts.rs    alertes email du staff (démonstration)
│   └── notifs.rs    cloche : messages non lus, tickets mis à jour
├── content/         contenus
│   ├── news.rs, polls.rs, popups.rs     actus, sondages anonymes, popups à usage unique
│   ├── guides.rs    Manuel : guides texte / vidéo, quiz, médias en flux
│   ├── tickets.rs   import CSV Mobirecord, signalements par agent
│   └── goals.rs, stats.rs, radio.rs, suggestions.rs
└── gallery/         médias partagés
    ├── photos.rs, videos.rs, likes.rs   photos des rappels, vidéos d'exercices, likes
    └── campaigns/   thèmes photo (mod.rs) et archive .tar (archive.rs)
```

### Modèle de données

Tout est **en mémoire** (`AppState`) et recopié en base à chaque modification
(`state.db.save(COLLECTION, &valeur)`). Collections (`state.rs`, `ALL`) :
`users`, `sessions`, `messages`, `convs`, `alerts`, `vaults`, `videos`, `likes`,
`news`, `guides`, `goals`, `stats`, `reads`, `tickets`, `radio`, `popups`,
`answers`, `suggestions`, `campaigns`, `media_themes`. Les appels, les essais de connexion et les plafonds de
statistiques restent en mémoire seulement.

Fichiers (volume `mon-espace_data`, dossier `data/`) : `videos/` (exercices),
`guide-media/` (images et vidéos du Manuel), `photos/` (photos des rappels),
`archives/` (archives de thèmes en cours de téléchargement, effacées après 1 h).

Ordre de verrouillage à respecter : `convs` avant `messages`, `campaigns` avant
`media_themes`.

### Schéma d'un handler

```rust
pub async fn exemple(State(state): State<AppState>, headers: HeaderMap, Json(b): Json<Corps>)
    -> Result<StatusCode, StatusCode> {
    let me = crate::auth::staff(&state, &headers).await?; // session (401) et droits (403)
                                                          // (crate::auth::user : tout compte)
    if !valide(&b) { return Err(StatusCode::BAD_REQUEST); }                    // validation
    let mut v = state.collection.lock().await;                                // état
    /* modifier v */
    state.db.save(COLLECTION, &*v).await;                                     // persistance
    Ok(StatusCode::NO_CONTENT)
}
```

## Client (`static/`)

Sans build : les fichiers sont servis tels quels. Un dossier par domaine, les
mêmes pour les écrans, le CSS et le JS.

```
static/
├── index.html       coquille : en-tête, notifications, bannière, appel vidéo, popups
├── views/           écrans (<main id="view-…">), un fichier par domaine :
│                    accueil, sante, messagerie, manuel, compte, admin
├── css/             base/ (charte, composants, pictos, cartes), accueil/, sante/,
│                    messagerie/, manuel/, compte.css, admin.css, responsive/ (téléphone, PC),
│                    animations.css — chargés dans cet ordre (index.html)
├── js/
│   ├── boot.js      insère views/*.html dans la page puis charge app.js
│   ├── app.js       point d'entrée : initialise chaque module (initXxx())
│   ├── core/        auth, nav, util, store, config, data, stats, sons, accessibilité, numéros
│   ├── accueil/     actus (banners), sondages, popups, notifications, podiums, suggestions
│   ├── sante/       éveil musculaire, radios, respiration, bilan, suivi (+ scenes), hydratation, objectifs
│   ├── messagerie/  chat/ (index, list, thread, compose, code, dispo, typing, vocal), crypto, voice, calls
│   ├── manuel/      guides/ (index, quiz, admin), tickets
│   ├── compte/      paramètres, alertes email, horaires
│   └── admin/       comptes, messagerie, statistiques, photos, vidéos, thèmes photo
└── sw.js            service worker ; sa liste SHELL est générée : `make sw`
```

- `js/core/nav.js` : `show("vue")` affiche une vue ; `onShow("vue", fn)` pour réagir.
  Les vues réservées au staff sont dans `STAFF_VIEWS`.
- `js/core/auth.js` : session, `api(chemin, options)` (ajoute le jeton, gère l'adresse
  du serveur pour l'app mobile), `isDemo()`.
- `js/core/util.js` : `F(id)`, `esc()`, `picto()`, toasts, popups, réglages de popups,
  cadrage par glisser (`dragFrame`).
- État partagé d'un module découpé : un objet `S` exporté par son `index.js`
  (ex. `S.THREAD`, conversation ouverte), jamais de `let` réaffecté depuis un autre fichier.
- CSS : mobile d'abord ; PC à partir de 1024 px (`css/responsive/pc.css`) ; thème
  sombre `html[data-theme="dark"]` ; couleurs en variables (`--ink`, `--muted`,
  `--surface`, `--line`…) dans `css/base/charte.css`.

## Messagerie chiffrée (résumé)

1. Chaque appareil crée une paire ECDH P-256 (clé privée non exportable,
   IndexedDB) et publie sa clé publique (`PUT /api/me/pubkey`).
2. Un message = clé AES-GCM aléatoire ; cette clé est « emballée » pour chaque
   appareil autorisé (ECDH → HKDF → AES-GCM). Le serveur indique les appareils
   autorisés (`GET /api/chat/keys`), il stocke `{v, iv, ct, spk, k:{appareil:…}}`.
3. Le code de messagerie scelle une clé de compte (appareil `v-…`) avec
   PBKDF2-SHA256 600 000 itérations : un nouvel appareil relit l'historique.
4. L'objet d'une conversation est chiffré de la même façon.

## Infrastructure

- `docker-compose.yml` : `db` (rqlite), `app` (image de production), `dev`
  (compilation automatique avec cargo-watch), `proxy` (nginx HTTPS, certificat
  autosigné régénéré si l'IP change), `turn` (relais coturn, à la demande).
- `Dockerfile` : compilation Rust puis image Debian minimale avec ffmpeg, compte
  non root.
- `mobile/` : coque Capacitor 9 ; `make mobile-sync` copie `static/`.
- `.env` (non versionné, modèle `.env.example`) : ports, comptes de démo,
  premier administrateur, relais TURN.
