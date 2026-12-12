// Service worker : application disponible hors ligne (fiches, urgences,
// contacts, eveil). Pas de numero de version a maintenir : le cache est mis a
// jour a chaque reponse reseau (reseau d'abord), et la liste SHELL est
// rechargee a chaque demarrage du service worker.
const CACHE = "coach";
const SHELL = [
  "./", "./index.html", "./js/app.js", "./css/accueil/actus.css", "./css/accueil/popups.css", "./css/admin.css",
  "./css/animations.css", "./css/base/cartes-entete.css", "./css/base/charte.css", "./css/base/composants.css", "./css/base/pictos.css", "./css/compte.css",
  "./css/manuel/guides.css", "./css/manuel/signalements.css", "./css/manuel/urgences.css", "./css/messagerie/appel.css", "./css/messagerie/chat.css", "./css/responsive/pc.css",
  "./css/responsive/telephone.css", "./css/sante/eveil.css", "./css/sante/menu.css", "./css/sante/objectifs-bilan.css", "./css/sante/souffle.css", "./css/sante/suivi.css",
  "./img/actus/eveil.jpg", "./img/actus/materiel.jpg", "./img/actus/sante.jpg", "./img/actus/securite.jpg", "./img/apple-touch-icon.png", "./img/icon-192.png",
  "./img/icon-512.png", "./img/icon-maskable-512.png", "./img/logo-white.png", "./img/picto/admin.png", "./img/picto/ampoule.png", "./img/picto/boussole.png",
  "./img/picto/bulle.png", "./img/picto/bus-articule.png", "./img/picto/bus-elec.png", "./img/picto/bus.png", "./img/picto/cadenas.png", "./img/picto/calendrier.png",
  "./img/picto/chrono.png", "./img/picto/cible.png", "./img/picto/cloche.svg", "./img/picto/contacts.png", "./img/picto/envoi.png", "./img/picto/fauteuil.png",
  "./img/picto/feuille.png", "./img/picto/funiculaire.png", "./img/picto/hashtag.png", "./img/picto/lieu.png", "./img/picto/loupe.png", "./img/picto/lune.png",
  "./img/picto/manuel.png", "./img/picto/medical.png", "./img/picto/musique.png", "./img/picto/nuage.png", "./img/picto/oeil.png", "./img/picto/ordinateur.png",
  "./img/picto/parking.png", "./img/picto/phare.png", "./img/picto/pmr.png", "./img/picto/prise.png", "./img/picto/sante.png", "./img/picto/smiley.png",
  "./img/picto/soleil.png", "./img/picto/sortie.png", "./img/picto/tad.png", "./img/picto/ticket.png", "./img/picto/train.png", "./img/picto/tram.png",
  "./img/picto/trottinette.png", "./img/picto/usine.png", "./img/picto/velo.png", "./img/picto/ville.png", "./img/picto/voiture.png", "./img/picto/wifi.png",
  "./img/plume.svg", "./js/accueil/banners.js", "./js/accueil/notifs.js", "./js/accueil/pollview.js", "./js/accueil/popups.js", "./js/accueil/suggest.js",
  "./js/accueil/tops.js", "./js/admin/campaigns.js", "./js/admin/chatadmin.js", "./js/admin/photos.js", "./js/admin/statsview.js", "./js/admin/uadmin.js",
  "./js/admin/videos.js", "./js/boot.js", "./js/compte/account.js", "./js/compte/alerts.js", "./js/compte/hours.js", "./js/core/a11y-boot.js",
  "./js/core/a11y.js", "./js/core/auth.js", "./js/core/config.js", "./js/core/data.js", "./js/core/nav.js", "./js/core/phones.js",
  "./js/core/protect.js", "./js/core/sounds.js", "./js/core/stats.js", "./js/core/store.js", "./js/core/util.js", "./js/manuel/guides/admin.js",
  "./js/manuel/guides/index.js", "./js/manuel/guides/quiz.js", "./js/manuel/tickets.js", "./js/messagerie/calls.js", "./js/messagerie/chat/code.js", "./js/messagerie/chat/compose.js",
  "./js/messagerie/chat/dispo.js", "./js/messagerie/chat/index.js", "./js/messagerie/chat/list.js", "./js/messagerie/chat/thread.js", "./js/messagerie/chat/typing.js", "./js/messagerie/chat/vocal.js",
  "./js/messagerie/crypto.js", "./js/messagerie/voice.js", "./js/sante/goals.js", "./js/sante/hydro.js", "./js/sante/journal.js", "./js/sante/quiz.js",
  "./js/sante/radios.js", "./js/sante/scenes.js", "./js/sante/seance.js", "./js/sante/souffle.js", "./js/sante/suivi.js", "./views/accueil.html",
  "./views/admin.html", "./views/compte.html", "./views/manuel.html", "./views/messagerie.html", "./views/sante.html", "./manifest.webmanifest"
];
const NET_TIMEOUT = 3000; // reseau lent en cabine : on bascule vite sur le cache

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Reseau d'abord (les mises a jour se voient au simple rechargement), avec
// delai max puis repli sur le cache.
function networkFirst(req) {
  return new Promise((resolve) => {
    let done = false;
    const fallback = () => caches.match(req, { ignoreSearch: true })
      .then((hit) => hit || (req.mode === "navigate" ? caches.match("./index.html") : undefined))
      .then((hit) => hit || new Response("Hors ligne", { status: 503, statusText: "Hors ligne" }));
    const timer = setTimeout(() => { if (!done) { done = true; resolve(fallback()); } }, NET_TIMEOUT);
    fetch(req, { cache: "no-cache" })
      .then((res) => {
        // Seules les reponses valides de notre origine entrent dans le cache.
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        if (!done) { done = true; clearTimeout(timer); resolve(res); }
      })
      .catch(() => { if (!done) { done = true; clearTimeout(timer); resolve(fallback()); } });
  });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Jamais de cache pour l'API (messages, photos, sessions : donnees privees ou
  // vivantes) ni pour les ressources externes (radios, annuaire).
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  // Videos des guides : lecture partielle (Range, reponses 206 non cachables)
  // et trop lourdes pour le cache : toujours le reseau.
  if (/\/media\/.*\.(mp4|webm|mov)$/.test(url.pathname) || req.headers.has("range")) return;
  e.respondWith(networkFirst(req));
});
