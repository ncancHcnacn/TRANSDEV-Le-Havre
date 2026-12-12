# Reprendre le projet

Guide pour une personne qui découvre le code. Lire d'abord
[ARCHITECTURE.md](ARCHITECTURE.md), puis [FONCTIONNALITES.md](FONCTIONNALITES.md).

## 1. Démarrer (seul Docker est requis)

```sh
git clone … && cd Hackaton_Transdev
cp .env.example .env        # garder DEMO_ACCOUNTS=1 pour développer
make dev                    # appli + base + proxy, recompilation automatique
```

- Ouvrir **https://localhost:8443** et accepter le certificat autosigné.
- Comptes de démo (mot de passe `1234`) : conducteur `9007`, infirmière `8001`,
  prévention `8002`, manager de proximité `8003` (administration).
- Modifier un fichier de `src/` : le serveur se recompile seul (quelques
  dizaines de secondes). Modifier `static/` : recharger la page.
- Changement de `docker-compose.yml` (ex. ajout de ffmpeg) : `make stop`
  puis `make dev` pour recréer les conteneurs.

## 2. Vérifier avant de livrer

```sh
make fmt            # formatage Rust
make clippy         # analyse Rust (aucun avertissement toléré)
make test           # tests unitaires Rust
make test-ui        # tests navigateur (appli lancée avec make dev)
./tests/ui/run.sh parametres-cadrage   # un seul fichier de test
```

Les tests navigateur (`tests/ui/*.mjs`, Playwright dans Docker) se connectent
avec les comptes de démo et figent l'horloge à 8 h 30. Certains modifient la
base (`comptes-appels` supprime des comptes, `code-messagerie` pose un code) :
à lancer sur une base neuve (voir la section « Lancer » du README).

## 3. Ajouter une fonctionnalité

**Côté serveur**

1. Créer le fichier dans le dossier de son domaine (`src/content/mondomaine.rs`,
   en-tête : un commentaire qui dit à quoi il sert), le déclarer dans le
   `mod.rs` du domaine (`pub mod mondomaine;`) et ajouter ses routes dans
   `routes.rs`. Au-delà de ~400 lignes, en faire un dossier (`mod.rs` + un
   fichier par sujet, `pub use sujet::*;`).
2. Données persistantes : ajouter une constante `Coll` dans `infra/state.rs`, l'ajouter
   à `ALL`, un champ dans `AppState`, le charger au démarrage dans `main.rs`.
   Pour faire évoluer un type, ajouter des champs `#[serde(default)]` : les
   données existantes restent lisibles.
3. Toujours : session et droits (`crate::auth::user` ou `crate::auth::staff`,
   puis `function` si besoin), validation des
   tailles et formats, puis `state.db.save(...)`. Un test unitaire dans le
   fichier (`#[cfg(test)] mod tests`).

**Côté client**

1. Ajouter la vue dans le fichier de son domaine `static/views/<domaine>.html`
   (`<main id="view-x" hidden>`), son nom dans `VIEWS` (et `STAFF_VIEWS` si
   réservée) dans `js/core/nav.js`.
2. Créer `static/js/<domaine>/x.js` avec `export function initX()`, l'appeler
   dans `js/app.js` ; ses styles dans `static/css/<domaine>/` (fichier lié dans
   `index.html`, à sa place dans l'ordre de chargement).
3. `make sw` : régénère la liste des fichiers disponibles hors ligne (`sw.js`).
4. Échapper tout texte venant du serveur (`esc()`), pas de `style="…"` dans le
   HTML (CSP), pictogrammes avec `picto("nom")`.
5. Ajouter un test dans `tests/ui/` et l'inscrire dans `run.sh`.

## 4. Conventions

- Textes de l'interface en français, vouvoiement, phrases courtes.
- Commentaires en français sans accents dans le code (compatibilité des
  terminaux), avec accents dans la documentation.
- Le nom du cache du service worker (`sw.js`) ne change pas : les mises à jour
  passent par la stratégie « réseau d'abord ».
- Ne jamais versionner : `.env`, `data/`, `backups/`, exports Mobirecord, vidéos
  lourdes (`ressources/`).
- Pas de donnée personnelle réelle dans le code ni dans les tests.

## 5. Mettre en production

1. `.env` : `DEMO_ACCOUNTS=0`, `ADMIN_MATRICULE`, `ADMIN_PASSWORD` (provisoire),
   éventuellement `TURN_SECRET` / `ICE_URLS` pour les appels entre réseaux.
2. Un vrai certificat (`cert.pem`, `key.pem`) dans le volume `mon-espace_certs`.
3. `make docker-build` puis `docker compose up -d db app proxy`.
4. Sauvegardes : `make db-backup` (base) + copie du volume `mon-espace_data` (fichiers).
5. App mobile : retirer le HTTP en clair de `mobile/capacitor.config.json`, puis
   `make apk` (Android) ; iOS se compile sur un Mac (`npx cap open ios`).

## 6. Limites connues et pistes

- **Emails d'alerte** : démonstration seulement (`alerts.rs`, brancher un envoi
  SMTP dans `on_message`).
- **Numéros internes** à renseigner dans `static/js/core/phones.js`.
- **Un seul serveur** : l'état est en mémoire ; pour plusieurs instances, il
  faudrait lire la base à chaque requête (ou un cache partagé).
- **Vidéos** : compression côté serveur seulement (un envoi de 500 Mo en 4G
  reste long) ; les médias du Manuel sont publics sous des noms aléatoires.
- **iOS** : projet prêt mais non testé (pas de Mac pendant le hackathon).
- **Clés publiques** distribuées par le serveur, sans vérification hors bande
  imposée (empreinte affichée pour comparaison manuelle).
