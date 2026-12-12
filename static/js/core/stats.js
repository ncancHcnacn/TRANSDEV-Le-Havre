// Statistiques d'usage ANONYMES : compteurs d'evenements (ex. affichage ou clic
// d'une banniere). Envoyes par lots SANS jeton ni identifiant, sauf les
// evenements d'objectif (voir GOAL_EVENTS). Jamais de contenu (messages, saisies).
//
// Chaque evenement porte un identifiant aleatoire `k` : si un lot est renvoye
// (appli fermee pendant l'envoi, coupure reseau, deux onglets ouverts), le
// serveur ne le compte qu'une fois. La file est relue dans le stockage a chaque
// operation, pour rester juste avec plusieurs onglets.
import { apiUrl } from "./config.js";
import { getToken } from "./auth.js";

const QKEY = "monespace-stats-queue";
const MAX_QUEUE = 300;
const clean = (r) => String(r || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
const newKey = () => Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36)).join("").slice(0, 24);

function load() {
  try {
    const q = JSON.parse(localStorage.getItem(QKEY) || "[]");
    return Array.isArray(q) ? q.map((x) => (x.k ? x : { ...x, k: newKey() })) : [];
  } catch { return []; }
}
const save = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q.slice(-MAX_QUEUE))); } catch { /* quota */ } };
// Retire de la file les evenements envoyes (par identifiant).
function drop(sent) {
  const ks = new Set(sent.map((x) => x.k));
  save(load().filter((x) => !ks.has(x.k)));
}

export function track(e, r = "") {
  const q = load();
  q.push({ e, r: clean(r), k: newKey() });
  save(q);
  if (q.length >= 50) flush();
}

// Evenements qui font avancer les objectifs d'equipe : envoyes avec la session
// (le serveur verifie et plafonne par compte, sans rien enregistrer de nominatif).
const GOAL_EVENTS = ["seance_done", "hydro_drank", "guide_done", "photo_shared", "quiz_done", "breath_done"];

let sending = false;
async function post(batch, token, keepalive) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  const r = await fetch(apiUrl("/api/stats"), { method: "POST", headers, body: JSON.stringify(batch), keepalive, credentials: "omit" });
  // 400 : lot invalide ; 401 : deconnecte -> abandon (sinon la file se bloque).
  return r.ok || r.status === 400 || r.status === 401;
}

// Envoie une partie du lot et ne retire de la file que ce qui a ete accepte.
async function send(part, token, keepalive) {
  if (!part.length) return;
  try { if (await post(part, token, keepalive)) drop(part); } catch { /* hors ligne : reessai plus tard */ }
}

export async function flush(keepalive = false) {
  if (sending || !navigator.onLine) return;
  const batch = load().slice(0, 100);
  if (!batch.length) return;
  sending = true;
  // Lot anonyme : fetch nu, surtout pas d'en-tete Authorization.
  await send(batch.filter((x) => !GOAL_EVENTS.includes(x.e)), null, keepalive);
  await send(batch.filter((x) => GOAL_EVENTS.includes(x.e)), getToken(), keepalive);
  sending = false;
}

export function initStats() {
  setInterval(() => flush(), 20000);
  document.addEventListener("visibilitychange", () => { if (document.hidden) flush(true); });
  window.addEventListener("online", () => flush());
}
