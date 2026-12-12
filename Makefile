PORT ?= 8080
IMG ?= mon-espace:latest
RUST_VERSION ?= 1.90-slim
RUST_IMG = rust:$(RUST_VERSION)
# Cache cargo partage entre les cibles (evite de re-telecharger les deps).
CARGO_CACHE = -v mon-espace-cargo-home:/usr/local/cargo

.PHONY: sw help dev test test-ui turn fmt clippy docker-build docker-run stop clean check-docker mobile-sync apk seed-videos import-tickets db-backup db-shell

help:
	@echo "Usage: make [cible]  (seul Docker est requis)"
	@echo "  dev           - tout en live : rebuild auto, jamais de rebuild (reco)"
	@echo "  fmt           - verifier le formatage (dans Docker)"
	@echo "  clippy        - analyser avec clippy (dans Docker)"
	@echo "  docker-build  - construire l'image $(IMG)"
	@echo "  docker-run    - lancer le conteneur sur http://localhost:$(PORT)"
	@echo "  stop          - stopper le conteneur $(IMG)"
	@echo "  test          - tests unitaires Rust (dans Docker)"
	@echo "  test-ui       - tests navigateur + accessibilite (appli lancee, comptes demo)"
	@echo "  sw            - regenerer la liste des fichiers hors ligne (static/sw.js)"
	@echo "  turn          - relais STUN/TURN des appels video (TURN_SECRET dans .env)"
	@echo "  mobile-sync   - copier static/ dans les projets Android/iOS (Capacitor)"
	@echo "  apk           - compiler l'APK Android de debug (dans Docker)"
	@echo "  clean         - supprimer target/ (dans Docker, gere le root)"
	@echo "  seed-videos   - ajouter au Manuel les guides video de ressources/"
	@echo "  import-tickets - importer l'export Mobirecord (CSV=chemin, defaut ressources/*.csv)"
	@echo "  db-backup     - copie de la base SQLite dans backups/ (fichier .sqlite)"
	@echo "  db-shell      - console SQL sur la base (rqlite)"

dev: check-docker
	@$(MAKE) --no-print-directory stop
	PORT=$(PORT) IMG=$(IMG) RUST_VERSION=$(RUST_VERSION) docker compose up --build dev proxy

test: check-docker
	docker run --rm -v $(CURDIR):/app -w /app $(CARGO_CACHE) $(RUST_IMG) cargo test

test-ui: check-docker
	./tests/ui/run.sh

# Liste SHELL du service worker = fichiers de static/ (apres ajout/renommage).
sw:
	python3 scripts/sw_shell.py

fmt: check-docker
	docker run --rm -v $(CURDIR):/app -w /app $(CARGO_CACHE) $(RUST_IMG) cargo fmt --check

clippy: check-docker
	docker run --rm -v $(CURDIR):/app -w /app $(CARGO_CACHE) $(RUST_IMG) cargo clippy --all-targets -- -D warnings

docker-build: check-docker
	PORT=$(PORT) IMG=$(IMG) RUST_VERSION=$(RUST_VERSION) docker compose build app

docker-run: check-docker
	@$(MAKE) --no-print-directory stop
	PORT=$(PORT) IMG=$(IMG) RUST_VERSION=$(RUST_VERSION) docker compose up app

# Relais STUN/TURN des appels video (voir docs/FONCTIONNALITES.md).
turn: check-docker
	docker compose --profile turn up -d turn

stop: check-docker
	docker compose down --remove-orphans
	docker ps -q --filter "ancestor=$(IMG)" | xargs -r docker stop
	docker ps -q --filter "publish=$(PORT)" | xargs -r docker stop

check-docker:
	@command -v docker >/dev/null 2>&1 || (echo "Erreur: 'docker' introuvable. Installe Docker (https://docs.docker.com/engine/install/ubuntu/)."; exit 1)
	@docker compose version >/dev/null 2>&1 || (echo "Erreur: plugin 'docker compose' introuvable."; exit 1)

clean: check-docker
	docker run --rm -v $(CURDIR):/app -w /app $(RUST_IMG) rm -rf /app/target

# --- App mobile (Capacitor) : static/ embarque dans une app native ---
NODE_IMG = node:24-bookworm-slim
UIDGID = $(shell id -u):$(shell id -g)

mobile-sync: check-docker
	docker run --rm -v $(CURDIR):/a -w /a/mobile $(NODE_IMG) sh -c "npm ci --no-audit --no-fund && npm run sync && chown -R $(UIDGID) /a/mobile"

apk: mobile-sync
	docker build -q -t mon-espace-android-build -f mobile/Dockerfile.android mobile
	docker run --rm -v $(CURDIR)/mobile:/src -v mon-espace-android-sdk:/opt/android-sdk -v mon-espace-gradle:/root/.gradle mon-espace-android-build \
		sh -c "./gradlew --no-daemon assembleDebug && chown -R $(UIDGID) /src/android"
	@echo "APK : mobile/android/app/build/outputs/apk/debug/app-debug.apk"

# Ajoute au Manuel les guides video de ressources/ (serveur lance).
seed-videos:
	python3 scripts/seed_guide_videos.py https://localhost:8443 ressources

# Importe un export CSV Mobirecord (serveur lance) : make import-tickets CSV=fichier.csv
CSV ?= $(firstword $(wildcard ressources/*mobirecord*.csv))
import-tickets:
	python3 scripts/import_tickets.py "$(CSV)" https://localhost:8443

# Base SQLite (conteneur db) : sauvegarde coherente via l'API rqlite.
db-backup: check-docker
	@mkdir -p backups
	docker compose exec -T db wget -qO- localhost:4001/db/backup > backups/mon-espace-$$(date +%Y%m%d-%H%M%S).sqlite
	@ls -1t backups | head -1

db-shell: check-docker
	docker compose exec db rqlite
