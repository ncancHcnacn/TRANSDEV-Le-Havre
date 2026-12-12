# TRANSDEV Le Havre - App : Mon Espace

**Prototype d'application pour le personnel de Transdev Le Havre** : informer, échanger en confiance et prendre soin de sa santé, depuis un téléphone ou un PC.

Projet réalisé en équipe de 4 lors du **hackathon organisé par Transdev Le Havre**.

---

## Le projet

Transdev Le Havre réunit des métiers très différents : conducteurs de bus, conducteurs de tram, personnel de bureau, équipes de santé et de prévention. Ils n'ont ni les mêmes horaires ni les mêmes contraintes, et un conducteur au volant ne peut pas être sollicité comme un agent assis à son poste.

**Mon Espace** répond à trois besoins :

| Besoin | Ce que fait l'application |
|---|---|
| **Transmettre l'information** | Actus de l'entreprise en bannière, Manuel de guides (texte ou vidéo) avec quiz, contacts utiles, signalements Mobirecord de chaque agent |
| **Échanger de façon anonyme et être conseillé** | Messagerie chiffrée de bout en bout avec l'infirmière, la prévention et le manager de proximité, messages vocaux, appel vidéo, sondages anonymes |
| **Prévenir et gérer sa santé** | Éveil musculaire guidé, suivi de l'hydratation, du sommeil et du stress, bilan quotidien, respiration, objectifs d'équipe, numéros d'urgence |

### Principes de conception

- **Ne jamais distraire un conducteur qui roule** : aucune sonnerie, rappels discrets, rien pendant une séance, bandeau « à l'arrêt » permanent.
- **Les données de santé restent sur le téléphone.** Le serveur ne reçoit que des compteurs anonymes.
- **Le serveur ne lit pas les messages** : le chiffrement se fait dans le navigateur, le serveur ne voit que des enveloppes opaques.
- **Hors ligne d'abord** : une fois connecté, l'essentiel reste utilisable sans réseau.
- **Charte graphique Transdev** : rouge, noir, Verdana, angles droits, pictogrammes officiels.

---

## Fonctionnalités principales

**Accueil et information**
- Bannière d'actus publiées par le staff, par catégorie (Sécurité, Santé, Éveil musculaire, Guide)
- Sondages anonymes, popups, cloche de notifications avec historique
- Contacts : infirmerie, assistance sociale, SST, CSE, 6 sites d'exploitation

**Santé**
- Éveil musculaire guidé (2, 4 ou 6 min, mains libres, vidéos de démonstration)
- Mon suivi : eau, sommeil et stress, avec thèmes ludiques (Jardin, Équipe de foot, Petit compagnon)
- Bilan « Comment ça va ? », respiration, radios, podiums et objectifs d'équipe
- Thèmes photo saisonniers (Noël, Octobre rose, Novembre bleu…)
- Urgences : 15, 17, 18, 112, 114, 3114, 119, 3919

**Manuel**
- Guides en 3 catégories (Technique, Bonnes pratiques, Administratif), en texte pas-à-pas ou en vidéo
- Quiz par guide et « Tester mes connaissances »
- Créés et modifiés depuis l'administration

**Messagerie chiffrée**
- Conversations par fonction (infirmière, prévention, manager de proximité) avec objet chiffré et date de suppression automatique
- Messages vocaux et appels vidéo discrets (aucune sonnerie)
- Code de messagerie pour retrouver son historique sur un nouveau téléphone

**Signalements**
- Import des exports Mobirecord, chaque agent ne voit que ses propres signalements
- Notification à chaque ticket nouveau ou mis à jour

**Administration (staff)**
- Actus, guides, vidéos d'exercices, modération des photos, thèmes photo, comptes, statistiques anonymes

Le détail complet est dans [docs/FONCTIONNALITES.md](docs/FONCTIONNALITES.md).

---

## Technologies

| Couche | Choix |
|---|---|
| Serveur | Rust (axum, tokio) |
| Base de données | SQLite servie par rqlite |
| Client | HTML, CSS et modules JavaScript, sans framework ni étape de build |
| Application mobile | Capacitor (Android et iOS), même code que le site |
| Hors ligne | PWA avec service worker |
| Chiffrement | Web Crypto : ECDH P-256, AES-GCM, HKDF, PBKDF2 |
| Appels vidéo | WebRTC, relais TURN (coturn) facultatif |
| HTTPS | Proxy nginx |
| Déploiement | Docker |

---

## Démarrage rapide

Seul **Docker** est requis.

```sh
git clone https://github.com/Pixyde/Hackaton_Transdev.git
cd Hackaton_Transdev
cp .env.example .env     # garder DEMO_ACCOUNTS=1 pour développer
make dev                 # application, base et proxy, recompilation automatique
```

Ouvrir **https://localhost:8443** et accepter le certificat autosigné.

> Le chiffrement et le service worker exigent un contexte sécurisé (`localhost`, HTTPS ou l'app mobile). Pour tester depuis un téléphone, utiliser un tunnel HTTPS, par exemple `cloudflared tunnel --url http://localhost:8080`.

### Comptes de démonstration

Mot de passe : `1234` (uniquement avec `DEMO_ACCOUNTS=1`).

| Rôle | Matricule | Nom |
|---|---|---|
| Conducteur | `9007` | Robin Martin |
| Infirmière | `8001` | Claire Petit |
| Prévention | `8002` | Karim Benali |
| Manager de proximité | `8003` | Sophie Leroy |

La connexion se fait par **matricule** (4 chiffres). Il n'y a pas d'inscription libre : les comptes sont créés côté serveur.

### Commandes utiles

| Commande | Rôle |
|---|---|
| `make dev` | Tout en direct, rebuild automatique |
| `make docker-build` | Construit l'image de production |
| `make docker-run` | Lance l'image de production sur http://localhost:8080 |
| `make test` | Tests unitaires Rust |
| `make test-ui` | Tests navigateur et accessibilité (appli lancée avec `make dev`) |
| `make apk` | APK Android de debug |
| `make db-backup` | Sauvegarde de la base dans `backups/` |
| `make db-shell` | Console SQL sur la base |

Certains tests navigateur modifient la base (`comptes-appels`, `code-messagerie`) : les lancer sur une base neuve.

---

## Production

- `DEMO_ACCOUNTS=0` : aucun compte de démo, ceux qui ont gardé `1234` sont retirés au démarrage.
- Le premier compte d'administration est créé depuis `ADMIN_MATRICULE` et `ADMIN_PASSWORD`. Ce mot de passe est provisoire et doit être changé à la première connexion.
- Mots de passe : 8 caractères minimum, pas uniquement des chiffres, sans le matricule.

Procédure complète dans [docs/REPRISE.md](docs/REPRISE.md).

---

## Structure du dépôt

```
.
├── src/          serveur Rust : infra/, auth/, messaging/, content/, gallery/
├── static/       interface sans build : views/, css/, js/ (un dossier par domaine)
├── tests/ui/     tests navigateur (Playwright)
├── mobile/       coque Capacitor (Android / iOS)
├── proxy/        nginx HTTPS (certificat autosigné)
├── turn/         relais STUN/TURN des appels vidéo (facultatif)
├── scripts/      import des signalements, ajout des guides vidéo
└── docs/         documentation détaillée
```

---

## Documentation

| Document | Contenu |
|---|---|
| [docs/FONCTIONNALITES.md](docs/FONCTIONNALITES.md) | Ce que fait l'appli, sécurité, stockage, HTTPS, app mobile |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Organisation du code, données, chiffrement, infrastructure |
| [docs/REPRISE.md](docs/REPRISE.md) | Démarrer, vérifier, ajouter une fonctionnalité, mettre en production |

---

## Limites connues

Il s'agit d'un prototype réalisé pendant un hackathon.

- Les emails d'alerte du staff sont une démonstration : aucun envoi réel, l'envoi SMTP reste à brancher.
- L'état du serveur est en mémoire : une seule instance est possible.
- L'application iOS est prête mais n'a pas été testée (pas de Mac pendant le hackathon) ; sur iPhone, la PWA reste l'option de démonstration.
- Les numéros internes sont à renseigner dans `static/js/core/phones.js`.
- Les clés publiques de chiffrement sont distribuées par le serveur, sans vérification hors bande imposée (l'empreinte est affichée pour comparaison manuelle).

---

## Équipe

Projet réalisé par une équipe de 4 personnes lors du hackathon Transdev Le Havre.

<!-- Ajouter ici les noms des membres de l'équipe -->
