// Popups a usage unique : publiees par le staff (tout le monde ou une seule
// personne), affichees une fois en bas d'ecran puis plus jamais.
import { F, esc, showToast, popOpen, popClose, popupOff } from "../core/util.js";
import { api, isLogged, onSession } from "../core/auth.js";
import { show, onShow } from "../core/nav.js";
import { getBanners } from "../core/store.js";
import { showDetail } from "./banners.js";
import { soundBell } from "../core/sounds.js";

// Pas d'interruption pendant un exercice, une saisie ou la connexion.
const QUIET = new Set(["auth", "account", "seance", "souffle", "quiz", "guide", "chat", "create"]);
let view = "home", cur = null, timer = null, busy = false;

async function check() {
  if (busy || cur || popupOff("msg") || !isLogged() || document.hidden || QUIET.has(view) || !F("hydro-pop").hidden) return;
  busy = true;
  try {
    const r = await api("/api/popups/next");
    const p = r.ok ? await r.json() : null;
    if (p && !QUIET.has(view)) open(p);
  } catch { /* hors ligne : on reessaiera */ }
  busy = false;
}

function open(p, preview = false) {
  cur = preview ? null : p;
  F("msg-pop-title").textContent = p.title;
  F("msg-pop-text").textContent = p.text;
  const hasNews = p.news && getBanners().some((b) => b.id === p.news);
  F("msg-pop-open").hidden = !hasNews;
  F("msg-pop-open").dataset.news = hasNews ? p.news : "";
  popOpen(F("msg-pop"));
  if (!preview) soundBell();
}

// Fermee = vue : le serveur ne la renverra plus a ce compte.
function close(then) {
  const p = cur;
  cur = null;
  popClose(F("msg-pop"), then);
  if (p) api(`/api/popups/${encodeURIComponent(p.id)}/seen`, { method: "POST" }).catch(() => {});
}

// ---------- Administration ----------

function fmt(at) {
  return new Date(at * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

async function loadAdmin() {
  F("pa-err").textContent = "";
  // Actus disponibles pour le bouton « Voir l'actu ».
  F("pa-news").innerHTML = '<option value="">Aucun</option>' +
    getBanners().map((b) => `<option value="${esc(b.id)}">${esc(b.title)}${b.form ? " (sondage)" : ""}</option>`).join("");
  try {
    const [ru, rp] = await Promise.all([api("/api/users"), api("/api/popups")]);
    if (ru.status === 401 || rp.status === 401) return show("auth");
    const users = ru.ok ? await ru.json() : [];
    const keep = F("pa-target").value;
    F("pa-target").innerHTML = '<option value="">Tout le monde</option>' +
      users.map((u) => `<option value="${esc(u.id)}">${esc(u.display)} · ${esc(u.matricule)}</option>`).join("");
    F("pa-target").value = keep;
    renderList(rp.ok ? await rp.json() : []);
  } catch { F("pa-err").textContent = "Serveur injoignable."; }
}

function renderList(list) {
  const box = F("pa-list");
  box.innerHTML = list.length ? "" : '<p class="hint">Aucune popup publiée.</p>';
  list.forEach((p) => {
    const row = document.createElement("div");
    row.className = "mrow pa-row";
    const who = p.target ? `Pour ${esc(p.target)} · ${p.seen ? "vue" : "pas encore vue"}` : `Tout le monde · vue par ${p.seen}`;
    row.innerHTML = `<span><strong>${esc(p.title)}</strong><small>${who} · ${fmt(p.at)}</small></span><button class="mini danger">Retirer</button>`;
    row.querySelector("button").addEventListener("click", async () => {
      if (!confirm(`Retirer « ${p.title} » ? Elle ne s'affichera plus pour ceux qui ne l'ont pas encore vue.`)) return;
      const r = await api(`/api/popups/${encodeURIComponent(p.id)}`, { method: "DELETE" }).catch(() => null);
      if (!r?.ok) return showToast("Suppression impossible.");
      loadAdmin();
    });
    box.appendChild(row);
  });
}

function draft() {
  return { title: F("pa-title").value.trim(), text: F("pa-text").value.trim(), target: F("pa-target").value || null, news: F("pa-news").value || null };
}

export function initPopups() {
  F("msg-pop-ok").addEventListener("click", () => close());
  F("msg-pop-open").addEventListener("click", () => {
    const id = F("msg-pop-open").dataset.news;
    close(() => { if (id) showDetail(id); });
  });

  onShow("*", (name) => { view = name; setTimeout(check, 2500); });
  onShow("padmin", loadAdmin);
  onSession(() => { clearInterval(timer); if (isLogged()) { timer = setInterval(check, 60000); setTimeout(check, 3000); } });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(check, 2000); });

  F("pa-preview").addEventListener("click", () => {
    const d = draft();
    if (!d.title) return (F("pa-err").textContent = "Donnez un titre.");
    open(d, true);
  });
  F("pa-save").addEventListener("click", async () => {
    const d = draft();
    F("pa-err").textContent = "";
    if (!d.title) return (F("pa-err").textContent = "Donnez un titre.");
    const who = d.target ? F("pa-target").selectedOptions[0].textContent : "tout le monde";
    if (!confirm(`Publier cette popup pour ${who} ?`)) return;
    F("pa-save").disabled = true;
    try {
      const r = await api("/api/popups", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) });
      if (!r.ok) F("pa-err").textContent = r.status === 400 ? "Popup refusée (titre manquant ou texte trop long)." : "Publication refusée.";
      else {
        showToast("Popup publiée.");
        F("pa-title").value = F("pa-text").value = "";
        F("pa-target").value = F("pa-news").value = "";
        loadAdmin();
      }
    } catch { F("pa-err").textContent = "Serveur injoignable."; }
    F("pa-save").disabled = false;
  });
}
