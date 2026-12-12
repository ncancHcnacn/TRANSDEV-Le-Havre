// Point d'entree : auth, navigation generale + initialisation de chaque module.
import { show, takeAfterLogin } from "./core/nav.js";
import { F } from "./core/util.js";
import { initProtect, watermark } from "./core/protect.js";
import { isNative, apiBase, setApiBase } from "./core/config.js";
import { login, logout, checkMe, getToken, isLogged, onSession, refreshAuthUI } from "./core/auth.js";
import { initBanners } from "./accueil/banners.js";
import { initVideos } from "./admin/videos.js";
import { initSeance } from "./sante/seance.js";
import { initRadios } from "./sante/radios.js";
import { initHydro } from "./sante/hydro.js";
import { initSuivi } from "./sante/suivi.js";
import { initGuides } from "./manuel/guides/index.js";
import { initNotifs } from "./accueil/notifs.js";
import { initStats } from "./core/stats.js";
import { initStatsView } from "./admin/statsview.js";
import { initGoals } from "./sante/goals.js";
import { initQuiz } from "./sante/quiz.js";
import { initChatAdmin } from "./admin/chatadmin.js";
import { initUserAdmin } from "./admin/uadmin.js";
import { initAlerts } from "./compte/alerts.js";
import { initCalls } from "./messagerie/calls.js";
import { initPhones } from "./core/phones.js";
import { initTickets } from "./manuel/tickets.js";
import { initAccount } from "./compte/account.js";
import { initSounds } from "./core/sounds.js";
import { initCampaigns } from "./admin/campaigns.js";
import { initSouffle } from "./sante/souffle.js";
import { initChat, publishKeyOnLogin } from "./messagerie/chat/index.js";
import { initPhotos } from "./admin/photos.js";
import { initTops } from "./accueil/tops.js";
import { initHours } from "./compte/hours.js";
import { initPopups } from "./accueil/popups.js";
import { initA11y } from "./core/a11y.js";
import { initSuggest } from "./accueil/suggest.js";

// Hors ligne (web) : le service worker garde l'application en cache.
// Dans l'app native, les fichiers sont deja embarques : inutile.
if ("serviceWorker" in navigator && !isNative) {
  // Les vues sont chargees avant ce code : l'evenement « load » peut deja
  // etre passe, d'ou l'enregistrement immediat dans ce cas.
  const reg = () => navigator.serviceWorker.register("sw.js").catch(() => { /* http non local : pas de SW */ });
  if (document.readyState === "complete") reg(); else window.addEventListener("load", reg);
}

// Indicateur reseau : rassure sur ce qui reste disponible hors ligne.
function refreshOnline() {
  F("offline-note").hidden = navigator.onLine;
}
window.addEventListener("online", refreshOnline);
window.addEventListener("offline", refreshOnline);
refreshOnline();

document.querySelectorAll("[data-go]").forEach((b) =>
  b.addEventListener("click", () => show(b.dataset.go))
);
document.querySelectorAll("[data-soon]").forEach((b) =>
  b.addEventListener("click", () => {
    F("soon").textContent = `${b.dataset.soon} : rubrique en préparation pour la suite du hackathon.`;
  })
);


// App native : adresse du serveur reglable depuis l'ecran de connexion.
if (isNative) {
  F("auth-server-row").hidden = false;
  F("auth-server").value = apiBase();
}

// Blocage apres trop d'essais : compte a rebours, bouton desactive.
let lockTimer = null, lockedUntil = 0;
function lockLogin(sec) {
  lockedUntil = Date.now() + sec * 1000;
  clearInterval(lockTimer);
  const tick = () => {
    const left = Math.ceil((lockedUntil - Date.now()) / 1000);
    if (left <= 0) {
      clearInterval(lockTimer);
      F("auth-submit").disabled = false;
      F("auth-err").textContent = "Vous pouvez réessayer.";
      return;
    }
    F("auth-submit").disabled = true;
    const t = left >= 60 ? `${Math.floor(left / 60)} min ${String(left % 60).padStart(2, "0")} s` : `${left} s`;
    F("auth-err").textContent = `Trop d'essais incorrects. Réessayez dans ${t}.`;
  };
  tick();
  lockTimer = setInterval(tick, 1000);
}

async function authSubmit() {
  if (Date.now() < lockedUntil) return;
  const u = F("auth-user").value.trim();
  const p = F("auth-pass").value;
  F("auth-err").textContent = "";
  if (isNative) setApiBase(F("auth-server").value);
  if (!u || !p) { F("auth-err").textContent = "Matricule et mot de passe requis."; return; }
  if (!/^\d{4}$/.test(u)) { F("auth-err").textContent = "Le matricule fait 4 chiffres."; return; }
  F("auth-submit").disabled = true;
  try {
    const { code, retry } = await login(u, p);
    if (code === 0) { F("auth-err").textContent = "Serveur injoignable (hors ligne ?). Réessayez une fois connecté au réseau."; return; }
    if (code === 429) { lockLogin(retry); return; }
    if (code !== 200) { F("auth-err").textContent = "Matricule ou mot de passe incorrect."; return; }
    F("auth-pass").value = "";
    show(takeAfterLogin());
  } catch {
    F("auth-err").textContent = "Serveur injoignable.";
  } finally {
    if (Date.now() >= lockedUntil) F("auth-submit").disabled = false;
  }
}
F("auth-submit").addEventListener("click", authSubmit);
// Session expiree (serveur) ou inactivite : retour a la connexion.
window.addEventListener("monespace-expired", (e) => {
  show("auth");
  F("auth-err").textContent = e.detail;
});
// Matricule : chiffres uniquement.
F("auth-user").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 4); });
["auth-user", "auth-pass"].forEach((id) =>
  F(id).addEventListener("keydown", (e) => { if (e.key === "Enter") authSubmit(); })
);
F("logout-btn").addEventListener("click", () => show("account"));

// Des la connexion : publie la cle de chiffrement du chat de ce telephone.
// Session perdue (expiree, deconnexion) : retour a l'ecran de connexion.
onSession((user) => { watermark(); if (user) publishKeyOnLogin(user); else show("auth"); });
initProtect();

initBanners();
initVideos();
initSeance();
initRadios();
initHydro();
initSuivi();
initGuides();
initNotifs();
initStats();
initStatsView();
initGoals();
initQuiz();
initChatAdmin();
initUserAdmin();
initCalls();
initAlerts();
initPhones();
initTickets();
initAccount();
initSounds();
initCampaigns();
initSouffle();
F("home-link").addEventListener("click", () => show(isLogged() ? "home" : "auth"));
initChat();
initPhotos();
initTops();
initHours();
initPopups();
initA11y();
initSuggest();
refreshAuthUI();
show(isLogged() ? "home" : "auth");
if (getToken()) checkMe().then((ok) => { if (!ok) logout(); });
