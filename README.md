# Mon Espace — santé, sécurité et vie pratique du personnel (PWA + app mobile + Rust + Docker)

Application du personnel de Transdev Le Havre (hackathon 42 Le Havre) : santé
(éveil musculaire, suivi de l'hydratation, bilan, messagerie chiffrée avec
l'infirmière, la prévention et le management), Manuel de guides avec quiz,
signalements Mobirecord, actus et contacts. Une seule base de code pour le site
(PWA hors ligne), l'app Android / iOS (Capacitor) et le serveur (Rust).

## Lancer (seul Docker est requis)
```sh
make dev           # tout en live : rebuild auto (reco, jamais de rebuild manuel)
make docker-build  # construit l'image prod (avant démo)
make docker-run    # image prod sur http://localhost:8080
make test          # tests unitaires Rust
make test-ui       # tests navigateur + accessibilite (appli lancee : make dev)
./tests/ui/run.sh comptes-appels  # vocal, appel vidéo, suppression de compte (supprime 8001/8002 : base de dev)
./tests/ui/run.sh relais-turn     # relais TURN des appels vidéo (après make turn)
./tests/ui/run.sh code-messagerie # code de messagerie (pose un code sur le compte 9007 : base neuve)
make apk           # APK Android de debug (Capacitor, dans Docker)
make db-backup     # copie de la base SQLite dans backups/
make db-shell      # console SQL sur la base
```
Configuration : copier `.env.example` en `.env` (non versionné) et l'adapter.

Connexion par **matricule** (4 chiffres). Pas d'inscription libre : les comptes (matricule, prénom, nom) sont créés côté serveur (`data/users.json`). Chacun change son mot de passe dans « Paramètres » (engrenage en haut à droite ; pour le staff, deux onglets : Paramètres et Administration) : 8 caractères minimum, pas uniquement des chiffres, sans le matricule ; les autres appareils du compte sont alors déconnectés.

- **Démo** (`make dev`, `DEMO_ACCOUNTS=1`) : comptes avec le mot de passe `1234` : conducteur `9007` (Robin Martin, présent dans l'export Mobirecord), infirmière `8001` (Claire Petit), prévention `8002` (Karim Benali), manager de proximité `8003` (Sophie Leroy).
- **Production** (`DEMO_ACCOUNTS=0`, défaut du service `app`) : aucun compte de démo ; ceux qui ont gardé `1234` sont retirés au démarrage. Le premier compte d'administration est créé depuis `ADMIN_MATRICULE` et `ADMIN_PASSWORD` (mot de passe provisoire, à changer obligatoirement à la première connexion), s'il n'existe encore aucun compte staff.

## Documentation
- [docs/FONCTIONNALITES.md](docs/FONCTIONNALITES.md) : ce que fait l'appli, sécurité, stockage, HTTPS, app mobile.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) : organisation du code, données, chiffrement, infrastructure.
- [docs/REPRISE.md](docs/REPRISE.md) : démarrer, vérifier, ajouter une fonctionnalité, mettre en production.

## Arborescence
```
.
├── src/          serveur Rust (axum) : infra/, auth/, messaging/, content/, gallery/
├── static/       interface sans build : views/, css/, js/ (un dossier par domaine)
├── tests/ui/     tests navigateur (Playwright)
├── mobile/       coque Capacitor (Android / iOS)
├── proxy/        nginx HTTPS (certificat autosigné)
├── turn/         relais STUN/TURN des appels vidéo (facultatif)
├── scripts/      import des signalements, ajout des guides vidéo
└── docs/         documentation
```
