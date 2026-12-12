// Comptes : inscription, connexion, session a jeton.
import { apiUrl } from "./config.js";

const TOKEN_KEY = "monespace-token", USER_KEY = "monespace-user";

export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
export function getUser() {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || "null"); }
  catch { return null; }
}
export const isLogged = () => !!(getToken() && getUser());

// Abonnements aux changements de session (ex. publication de la cle de chat).
const listeners = [];
export function onSession(fn) { listeners.push(fn); }
function emit() { listeners.forEach((fn) => { try { fn(getUser()); } catch { /* ignore */ } }); }

// Appel API (adresse du serveur + jeton). Un 401 ferme la session locale.
export async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  const t = getToken();
  if (t) headers["Authorization"] = "Bearer " + t;
  const r = await fetch(apiUrl(path), { ...opts, headers });
  if (r.status === 401 && t) expire("Votre session a expiré : reconnectez-vous.");
  return r;
}

// Session terminee (expiree cote serveur) : l'appli revient a
// l'ecran de connexion avec ce message.
function expire(msg) {
  clearSession();
  window.dispatchEvent(new CustomEvent("monespace-expired", { detail: msg }));
}

function saveSession(token, user) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch { /* ignore */ }
  refreshAuthUI();
  emit();
}

export function setUser(user) {
  try { localStorage.setItem(USER_KEY, JSON.stringify(user)); } catch { /* ignore */ }
  refreshAuthUI();
}

export async function login(matricule, password) {
  try {
    const r = await fetch(apiUrl("/api/auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ matricule, password })
    });
    // Trop d'essais : le serveur indique l'attente (secondes).
    if (r.status === 429) {
      let retry = Number(r.headers.get("Retry-After")) || 30;
      try { retry = (await r.json()).retry || retry; } catch { /* ignore */ }
      return { code: 429, retry };
    }
    if (!r.ok) return { code: r.status };
    const { token, user } = await r.json();
    saveSession(token, user);
    return { code: 200 };
  } catch {
    return { code: 0 };
  }
}

export async function checkMe() {
  if (!getToken()) return false;
  try {
    const r = await api("/api/auth/me");
    if (!r.ok) return false;
    setUser(await r.json());
    emit();
    return true;
  } catch { return !!getUser(); } // hors ligne : session locale supposee valide
}

function clearSession() {
  try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); } catch { /* ignore */ }
  refreshAuthUI();
  emit();
}

// Deconnexion : invalide aussi le jeton cote serveur (si joignable).
export function logout() {
  const t = getToken();
  if (t) {
    fetch(apiUrl("/api/auth/logout"), { method: "POST", headers: { Authorization: "Bearer " + t }, keepalive: true }).catch(() => {});
  }
  clearSession();
}

export function refreshAuthUI() {
  const u = getUser();
  const btn = document.getElementById("logout-btn");
  const chip = document.getElementById("user-chip");
  if (btn) {
    btn.hidden = !u;
    btn.title = u ? `Paramètres (${u.display})` : "";
  }
  if (chip) {
    chip.hidden = !u;
    if (u) chip.textContent = u.display;
  }
  // Onglets Parametres / Administration : staff seulement.
  document.querySelectorAll(".set-tabs[data-staff]").forEach((n) => { n.hidden = !(u && u.role === "staff"); });
}

// Serveur en mode demonstration (comptes de demo, raccourcis de test).
let demo = null;
export function isDemo() {
  if (!demo) demo = fetch(apiUrl("/api/auth/demo")).then((r) => r.ok && r.json()).then((j) => !!(j && j.demo)).catch(() => { demo = null; return false; });
  return demo;
}
