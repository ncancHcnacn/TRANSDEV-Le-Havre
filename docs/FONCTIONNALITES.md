# Fonctionnalités, sécurité et exploitation

Détail de ce que fait l'application. Pour le code, voir [ARCHITECTURE.md](ARCHITECTURE.md) ; pour reprendre le projet, [REPRISE.md](REPRISE.md).

## Fonctionnalités
- Bannière haute : carrousel auto + balayage tactile ; actus publiées par le staff sur le serveur (`GET/PUT /api/news`), copie locale pour le hors ligne, texte uniquement (pas de HTML : pas d'injection).
- 4 boutons : Tickets (signalements Mobirecord), Santé, Manuel, Contacts.
- Santé (menu en tuiles, sur le fond clair ou sombre du thème : une grande tuile colorée et un pictogramme officiel par rubrique, 2 par ligne sur téléphone, 3 sur PC ; objectifs d'équipe en haut, « Parler à un professionnel » en bas) : éveil musculaire guidé (2/4/6 min, mains libres, vidéos de démo serveur), radios, hydratation (photo boisson, compteur du jour), chat, urgences (15, 17, 18, 112, 114, 3114, 119, 3919), podiums.
- Manuel : 3 catégories, recherche, tri, tirage des fiches les moins revues, choix vidéo / texte, quiz, suivi de complétion (local).
- Contacts : infirmerie, assistance sociale, SST, CSE, 6 sites d'exploitation (source : livret d'accueil) — embarqués.
- Administration (staff : engrenage › onglet Administration) : actus, vidéos d'exercices, modération photos ; horaires et absences depuis le chat.
- **Popups désactivables** : Paramètres › Popups et sons (rappels « Pensez à boire », messages de l'équipe), réglage propre au téléphone.
- **Sons** (`static/js/core/sounds.js`, générés par le navigateur, aucun fichier) : gouttes d'eau pour « Pensez à boire », cloche pour les messages de l'équipe ; éveil musculaire : montée de trois notes au lancement, deux bips à la fin de chaque exercice, 3-2-1 puis bip de départ avant le suivant, petite fanfare à la fin. Coupables dans Paramètres (case « Sons »). Les demandes d'appel vidéo restent silencieuses (jamais de sonnerie pour un conducteur).
- **Cadrage des photos et vidéos** : dans l'éditeur d'actus, on fait glisser l'aperçu de la bannière ; pour une vidéo d'exercice, Administration › Vidéos › « Cadrer » (aperçu au format écran de téléphone). Le point focal (`pos`, « x% y% ») est enregistré avec l'actu ou la vidéo.
- **Historique des notifications** : la cloche garde les notifications déjà lues sous « Historique » (30 jours, 50 au plus), cliquables vers leur source (article, guide, conversation, signalement ; « supprimé » si la source n'existe plus). Gardé sur le téléphone seulement, par compte, effaçable (« Effacer ») et supprimé avec le compte (`static/js/accueil/notifs.js`).
- **Charte Transdev** : Verdana et angles droits partout (y compris champs et boutons, que certains navigateurs arrondissent), palette officielle ; le rouge `#E00000` remplace `#FF0000` seulement sous du texte (contraste AA). Vérifié sur chaque écran par `tests/ui/charte.mjs`.
- **Thèmes photo** (Noël, Octobre rose, Novembre bleu…) : sujet des photos des rappels et des vidéos pendant une période. Administration › Thèmes photo : le staff choisit le nom, la couleur et la période (modèles proposés, modifiables). Le thème en cours est rappelé en haut de Photos boisson et proposé pour les envois ; dans Photos boisson et Vidéos, « Thème des prochains envois » rattache les médias à un thème. Les conducteurs ne les voient que pendant la période (dans les rappels, une photo du thème en cours sort une fois sur deux) et le thème est indiqué sur la photo (pastille « Thème photo » dans le rappel et dans les tops). Une fois le thème terminé, « Télécharger » donne une archive `.tar` de ses photos et vidéos (s'ouvre sous Windows, macOS et Linux) ; **14 jours après la fin**, elles sont supprimées du serveur. Supprimer un thème supprime aussi ses médias (`src/gallery/campaigns/`, `static/js/admin/campaigns.js`).
- **Catégories des actus** : Sécurité (rouge), Santé (bleu), Éveil musculaire (violet), Guide (noir et bordeaux). L'éditeur propose la liste ; la catégorie donne la rubrique et la couleur de la bannière, de la carte et de l'aperçu (`CATEGORIES` dans `static/js/core/data.js`).
- **Mode démo** : bouton « Passer » dans l'éveil musculaire (saute l'exercice ou la pause en cours), visible seulement quand le serveur tourne avec `DEMO_ACCOUNTS=1`.
- **Messagerie sur PC** (1024 px et plus) : liste des interlocuteurs et conversations à gauche, conversation ouverte à droite.

## Hors ligne d'abord
- **Connexion obligatoire** avant tout accès (réseau requis pour la première connexion). La session reste ouverte 12 h après la connexion (pas de déconnexion pour inactivité).
- **Une fois connecté, sans réseau** : accueil, actus (dernière copie reçue), Manuel (fiches pas-à-pas), Urgences, Contacts sites, Éveil musculaire, Hydratation.
- **Réseau requis** : chat santé, podiums ; administration pour le staff.
- Web : service worker (`static/sw.js`) — réseau d'abord avec délai max 3 s, repli sur le cache ; l'API (`/api/`) n'est **jamais** mise en cache (messages, photos, sessions).
- App mobile : les fichiers sont embarqués dans l'app, donc disponibles hors ligne dès l'installation.
- Bandeau « 📴 Hors ligne » quand le réseau tombe.
- ⚠ Le service worker et le chiffrement exigent un **contexte sécurisé** : `http://localhost`, HTTPS, ou l'app mobile. Sur un téléphone via `http://192.168.x.x`, utiliser l'app ou un tunnel HTTPS (ex. `cloudflared tunnel --url http://localhost:8080`).

## Chat santé chiffré de bout en bout
- Chaque compte génère **sur son téléphone** une paire de clés ECDH P-256 (Web Crypto natif, aucune dépendance). La clé privée est **non exportable** et reste dans IndexedDB ; seule la clé publique part au serveur (`PUT /api/me/pubkey`).
- Envoi : clé AES-GCM 256 aléatoire par message ; cette clé est ré-chiffrée pour chaque destinataire (l'interlocuteur + tout le staff de la fonction) avec ECDH → HKDF-SHA256 → AES-GCM.
- **Conversations séparées** : chacune relie une fonction (infirmière, prévention, manager de proximité) à un compte, avec un **objet** (chiffré lui aussi) et une **date de suppression** choisie à la création (1 h, 24 h, 7 j, 30 j) et modifiable ensuite par les deux participants ; à l'échéance, la conversation et ses messages disparaissent pour tous. Plusieurs conversations peuvent exister entre les mêmes personnes. La **prochaine disponibilité** du staff (« Disponible dans 30 min (aujourd'hui à 9h00) ») est calculée à partir de ses horaires et absences. Les anciens fils sont regroupés au démarrage en une conversation sans objet.
- Les conducteurs écrivent aux fonctions rendues joignables par l'administration (et peuvent toujours répondre). L'administration écrit à **n'importe quel compte**, conducteur ou membre du staff d'une autre fonction : Discuter › « Nouveau message », un ou plusieurs destinataires (« Tous les conducteurs », recherche). Un envoi groupé crée un message chiffré séparé dans la conversation personnelle de chaque destinataire, qui peut répondre.
- Le serveur ne stocke qu'une enveloppe opaque `{v, iv, ct, spk, k:{userId:{iv,w}}}` ; il refuse le texte en clair et purge au démarrage les anciens messages non chiffrés. Aucun aperçu de message côté serveur.
- Le serveur désigne les destinataires légitimes (`GET /api/chat/keys`) : la prévention ne lit pas les fils de l'infirmière et inversement.
- Empreinte de la clé du téléphone affichée dans le chat (comparaison visuelle possible).
- Limites assumées : nouvel appareil = nouvelle clé (anciens messages illisibles sur ce nouvel appareil) ; les clés publiques sont distribuées par le serveur (pas de vérification hors bande imposée). Un correspondant doit avoir ouvert l'app une fois connecté pour être joignable.
- **Code de messagerie** (retrouver son historique sur un nouveau téléphone, même si l'ancien est perdu) : en plus des clés d'appareil, chaque compte a une clé de compte, déclarée comme un appareil `v-…` (chaque message est donc aussi chiffré pour elle). Sa clé privée est scellée sur le téléphone par le code choisi par l'agent (PBKDF2-SHA256 600 000 itérations + AES-GCM, 8 caractères minimum) ; le serveur ne garde que ce coffre (`/api/me/vault`, `src/messaging/vault.rs`). Sur un nouvel appareil, le code ouvre le coffre. Code oublié : nouveau coffre, l'ancien historique n'est plus récupérable par ce moyen. Chaque appareil rend aussi, en arrière-plan, l'historique qu'il sait lire lisible sur les autres appareils du compte. Limite : un code faible pourrait être deviné par quelqu'un qui obtient le coffre (accès au serveur) ; d'où la longueur minimale.
- **Alertes email du staff (démonstration)** : dans « Paramètres », un membre du staff (manager de proximité surtout) indique son adresse ; quand quelqu'un écrit à sa fonction, un email d'alerte est préparé (au plus un par conversation toutes les 30 min). Il ne contient ni l'objet ni le message (chiffrés), seulement qui a écrit. Aucun email ne part : ils sont visibles dans « Paramètres › Derniers emails » (`src/messaging/alerts.rs` ; brancher un envoi SMTP dans `on_message` pour la production).
- **Messages vocaux** : bouton micro, 60 s maximum (Opus/AAC ~24 kbit/s), chiffrés exactement comme un texte (même enveloppe, 512 Kio max). Le téléphone ne retélécharge pas les enveloppes déjà déchiffrées (`GET /api/chat?since=`). Code : `static/js/messagerie/voice.js`.
- **Appel vidéo** : « Proposer un appel vidéo » dans une conversation. La demande est **discrète** : ni sonnerie ni vibration, une petite carte en bas de l'appli de l'autre côté (« Rejoindre » / « Plus tard », rappel « uniquement à l'arrêt »). Sans réponse, elle expire au bout de 2 min ; la caméra ne s'allume qu'une fois l'appel accepté. Raccrocher termine l'appel tout de suite des deux côtés (canal direct entre les téléphones), y compris si l'appli est fermée en plein appel ou si la connexion est perdue. Image et son passent de téléphone à téléphone (WebRTC, chiffré DTLS-SRTP) ; le serveur ne relaie que la mise en relation, en mémoire (`/api/calls`, `src/messaging/calls/`, `static/js/messagerie/calls.js`). Sans relais, les deux téléphones doivent être sur le même réseau (Wi-Fi de l'entreprise).
- **Relais STUN/TURN (coturn), pour appeler entre réseaux différents (4G ↔ Wi-Fi)** : service `turn` de `docker-compose.yml`, lancé à la demande (`make turn`). Il faut que la machine soit **joignable depuis Internet**, ports 3478 UDP/TCP et 49160-49200 UDP ouverts. Dans `.env` : `ICE_URLS` (adresses `stun:`/`turn:` du serveur) et `TURN_SECRET` (`openssl rand -hex 32`), voir `.env.example`. L'appli remet à chaque compte connecté des identifiants temporaires valables 6 h (`GET /api/calls/ice`, format « TURN REST API » de coturn) : pas de mot de passe permanent sur les téléphones. Le relais transporte l'image sans pouvoir la lire (chiffrement DTLS-SRTP de bout en bout), refuse par défaut de joindre les réseaux privés (protection du réseau interne) et limite le nombre de relais par compte. Script de lancement : `turn/turn-start.sh`.
- Code : `static/js/messagerie/crypto.js` (front), `src/messaging/chat/` (routage).

## Comptes
- **Supprimer son compte** : Paramètres › « Supprimer mon compte » (mot de passe demandé). Efface sur le serveur les sessions, les conversations dont la personne est l'interlocuteur, ses messages, ses accusés de lecture et ses appels ; efface aussi son suivi sur le téléphone.
- **Administration › Comptes** : liste et suppression d'un compte (mêmes effacements). Le dernier compte d'administration ne peut pas être supprimé.
- La fonction « Manager de proximité » garde l'identifiant technique `chef_equipe` (comptes existants et variable `ADMIN_FUNCTION` inchangés).

## Mon suivi (Santé) : eau, sommeil, stress
Santé › Mon suivi (ex-Hydratation) : 2 gourdes du jour, remplies l'une après l'autre (un quart de gourde à chaque « J'ai bu », depuis l'écran ou le rappel), seule donnée saisie ici ; un trait rouge montre le niveau à atteindre selon l'heure. Le sommeil et le stress ne se modifient pas : ils viennent du bilan « Comment ça va ? » du jour (réponse « Cette nuit, j'ai dormi… » et score de stress). Historique des 7 derniers jours. Un **thème** au choix reflète la forme du jour : Jardin (la plante se fane si l'on ne boit pas, la fleur reste fermée après une courte nuit, l'orage gronde en cas de stress), Équipe de foot, Petit compagnon (Plouf, une goutte d'eau). Dessins originaux en SVG.

Rappels « Pensez à boire » vers 10 h, 13 h 30 et 16 h 30 (au moins 2 par jour), en plus de celui de fin d'éveil musculaire : affichés quand l'appli est ouverte, jamais pendant une séance, la respiration ou le bilan, et sautés si l'agent vient de boire. Ces données de santé restent sur le téléphone (par matricule) ; le serveur ne compte que des événements anonymes (« J'ai bu », rappels affichés).

## Manuel : guides créés depuis l'administration
Administration › Guides : créer, modifier, supprimer un guide, avec un pictogramme officiel, une **catégorie** (Technique, Bonnes pratiques, Administratif : un onglet chacune dans le Manuel) et une ou deux versions :
- **texte pas-à-pas** : instruction + image facultative par étape (30 étapes max), consultable hors ligne (images préchargées) ;
- **vidéo** (+ description) : MP4/WebM/MOV jusqu'à 500 Mo, compressée automatiquement après l'envoi (voir plus bas), envoi avec barre de progression, lecture en flux partiel (Range). La vidéo demande le réseau.

Avec les deux versions, le Manuel n'affiche qu'un bouton et le conducteur choisit au début : vidéo ou texte. Les anciens doublons « X » + « X (vidéo) » sont fusionnés automatiquement au démarrage du serveur.

**Quiz** : chaque guide peut avoir jusqu'à 10 questions à choix multiple (2 à 4 réponses, une bonne). Le quiz est proposé à la fin du guide (ou directement depuis l'écran de choix) ; les réponses sont mélangées, la correction s'affiche à chaque question et le meilleur score reste sur le téléphone. « Tester mes connaissances », en bas du Manuel, tire 10 questions parmi tous les guides.

Guides vidéo fournis (`ressources/` : sabrage d'aiguille, mode dégradé) : trop lourds pour git, ils s'ajoutent au Manuel d'un serveur lancé avec `make seed-videos` (relançable, sans doublon ; une vidéo rejoint le guide texte du même nom).

## Signalements (tickets Mobirecord)

Accueil › Tickets : chaque agent retrouve les signalements Mobirecord où il apparaît (colonne Agent ou Déclarant, repérée par le matricule), avec statut, historique et détails. Un ticket nouveau ou mis à jour (statut, date ou auteur de modification, conséquences, précisions…) déclenche une notification (cloche) pour l'agent concerné.

Confidentialité : une fois importé, un signalement n'est visible que par les agents concernés ; l'administration importe l'export mais ne peut pas consulter les signalements dans l'application.

Les données viennent de l'export CSV de Mobirecord (séparateur `;`) : Administration › Signalements › « Choisir l'export CSV », ou `make import-tickets CSV=export.csv` (script `scripts/import_tickets.py`, automatisable en tâche planifiée). Les imports successifs fusionnent : rien n'est dupliqué, les tickets absents d'un export sont conservés. Les exports ne sont pas versionnés (données de l'entreprise).

Les médias sont rangés dans `data/guide-media/` sous un nom aléatoire et servis par `/media/guides/`. Ceux qui ne servent plus sont supprimés au bout de 24 h.

## Pictogrammes
Les pictogrammes officiels Transdev (`ressources/_HABILLAGE GRAPHIQUE`, dont la planche transport) ont été convertis en masques monochromes dans `static/img/picto/`. Ils prennent la couleur du texte (`<i class="pi pi-bus">`, `picto("bus")` en JS). L'interface n'utilise plus d'emoji.

## App Android / iOS (Capacitor)
Le même `static/` est embarqué dans une app native (`mobile/`, Capacitor 9). Le backend Rust ne change pas (CORS ouvert aux origines de l'app : `capacitor://localhost`, `https://localhost`, surchargeable via `CORS_ORIGINS`).
```sh
make mobile-sync   # copie static/ -> mobile/www -> projets android/ et ios/
make apk           # mobile/android/app/build/outputs/apk/debug/app-debug.apk
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk
```
- **Adresse du serveur** : champ « Adresse du serveur » sur l'écran de connexion de l'app (mémorisé), valeur par défaut dans `static/js/core/config.js` (`DEFAULT_NATIVE_API`).
- Démo en réseau local : HTTP en clair autorisé (`cleartext`, `allowMixedContent` dans `mobile/capacitor.config.json`, `NSAllowsLocalNetworking` côté iOS). **À retirer en production** (HTTPS uniquement).
- iOS : projet prêt dans `mobile/ios` ; compilation sur un Mac avec Xcode (`npx cap open ios`). Non testé faute de Mac : sur iPhone, la PWA (Safari › Partager › Sur l'écran d'accueil) reste l'option de démo.
- Icônes et écran de démarrage générés depuis le symbole Transdev (`mobile/assets/`, `npm run assets`).

## HTTPS (proxy nginx)
Le chat chiffré a besoin de HTTPS dès qu'on sort de `localhost`. Le service `proxy` (`proxy/`) place nginx devant l'appli :
- `make dev` lance l'appli et le proxy : **https://localhost:8443** (http://…:8081 redirige vers HTTPS) ;
- en prod : `docker compose up -d app proxy` (le proxy vise `app:8080` par défaut, `UPSTREAM` dans `.env`).

Certificat : autosigné, généré au premier lancement (volume `mon-espace_certs`). Le proxy tourne sur le réseau du PC : il détecte lui-même ses IP et **régénère le certificat automatiquement si l'IP change** (Wi-Fi/DHCP) ; les adresses utilisables s'affichent dans ses logs (`docker compose logs proxy`). Chaque appareil affiche un avertissement à accepter (et à ré-accepter après un changement d'IP). Pour s'en passer : déposer un vrai `cert.pem` + `key.pem` dans le volume `mon-espace_certs`.

## Sécurité
- Mots de passe argon2 ; jetons de session aléatoires (OsRng, 256 bits), stockés sur le serveur sous forme d'empreinte SHA-256 seulement ; session fermée 12 h après la connexion ; déconnexion invalidant le jeton côté serveur.
- Essais de connexion : blocage de 30 s doublant jusqu'à 15 min après 3 échecs sur un matricule depuis une même adresse, 10 échecs depuis une adresse ou 20 échecs sur un matricule toutes adresses confondues (un tiers ne peut pas bloquer un collègue en trois essais) ; chaque échec est ralenti. Constantes en tête de `src/auth/`.
- L'appli n'écoute que sur la machine (`127.0.0.1:8080`) : le réseau passe par le proxy HTTPS. L'adresse transmise par le proxy (`X-Forwarded-For`) n'est crue que pour une connexion locale ou du réseau Docker.
- Politique de sécurité du contenu (CSP) stricte : scripts et styles de l'appli uniquement, aucun script ni style en ligne, page non intégrable dans un autre site.
- Conteneur de production exécuté avec un compte système dédié (pas root).
- Statistiques anonymes ; les événements qui font avancer les objectifs d'équipe exigent une session et sont plafonnés par compte et par jour (compteur en mémoire, jamais enregistré).
- Limites de taille appliquées pendant la lecture (photos 5 Mo, vidéos 500 Mo, actus 8 Mo) ; vidéos écrites sur disque au fil de l'envoi et servies en flux (lecture partielle).
- **Compression automatique des vidéos** (exercices et guides) : après l'envoi, ffmpeg ré-encode la vidéo en arrière-plan (H.264/AAC, 1280 px max sur le grand côté, démarrage rapide), une à la fois ; le fichier n'est remplacé que si le résultat est nettement plus petit (.mov/.webm deviennent .mp4, les guides sont mis à jour). ffmpeg est installé dans l'image (`Dockerfile`) et au premier lancement de `make dev` ; sans lui, les vidéos restent telles quelles (`src/infra/media.rs`).
- Photos, vidéos, likes, écoutes radio : réservés aux comptes connectés. Les vidéos du Manuel (`/media/guides/`) sont servies sans connexion, sous des noms aléatoires : ne pas y mettre de contenu confidentiel.
- Écritures en base transactionnelles (tout ou rien) : pas de données à moitié enregistrées en cas de crash.

## Stockage : base SQLite (conteneur `db`)
- Les données (comptes, sessions, messages chiffrés, signalements, actus, guides, objectifs, statistiques, lectures, likes, radios) sont dans une base **SQLite servie par rqlite** (image `rqlite/rqlite`, volume `mon-espace_db`). Elle n'est joignable que par l'appli, sur le réseau interne Docker (`DB_URL`, défaut `http://db:4001`) : aucun port publié.
- Une table par collection, une ligne par élément : colonnes `grp`, `id`, `pos` (ordre) et `data` (l'élément en JSON, interrogeable avec `json_extract`). Table `meta` : collections déjà enregistrées.
- L'appli garde les données en mémoire pour répondre vite ; à chaque modification, elle n'écrit en base que les lignes ajoutées, modifiées ou supprimées, dans une seule transaction (code : `src/infra/db.rs`). Si la base est momentanément injoignable, l'écriture est retentée à la modification suivante.
- Premier démarrage : les anciens fichiers `data/*.json` sont importés automatiquement puis renommés en `.json.migre` (gardés comme sauvegarde).
- Les fichiers (photos, vidéos, médias des guides) restent dans le volume `mon-espace_data`.
- Sauvegarde : `make db-backup` produit un fichier `.sqlite` cohérent dans `backups/` (non versionné, données réelles).
