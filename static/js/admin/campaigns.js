// Themes photo (Noel, Octobre rose, Novembre bleu...) : sujet des photos des
// rappels et des videos pendant une periode. Liste partagee (pastille sur les
// photos et videos) et administration (nom, couleur, periode, telechargement
// des medias, suppression). Serveur : src/gallery/campaigns/.
import { F, esc, showToast } from "../core/util.js";
import { api, isLogged, onSession } from "../core/auth.js";
import { show, onShow } from "../core/nav.js";

const KEY = "campaigns";
let LIST = (() => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } })();
let MEDIA = {}; // staff : "photo:<fichier>" / "video:<id>" -> id du theme
let GRACE = 14;
let editing = null;

export const campaigns = () => LIST;
export const mediaTheme = (key) => MEDIA[key] || "";
export const campaignOf = (id) => (id && LIST.find((c) => c.id === id)) || null;

export async function loadCampaigns() {
  if (!isLogged()) return;
  try {
    const r = await api("/api/campaigns");
    if (!r.ok) return;
    const d = await r.json();
    LIST = d.items || [];
    MEDIA = d.media || {};
    GRACE = d.grace_days || GRACE;
    try { localStorage.setItem(KEY, JSON.stringify(LIST)); } catch { /* quota */ }
    document.dispatchEvent(new Event("campaigns"));
  } catch { /* hors ligne : derniere copie */ }
}

const nowS = () => Date.now() / 1000;
export const isOpen = (c) => !c.purged && nowS() < c.end;
const fmt = (s) => new Date(s * 1000).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
export const period = (c) => `${fmt(c.start)} – ${fmt(c.end - 1)}`;
export const until = (c) => fmt(c.end - 1);
// Theme photo en cours (le premier commence).
export const currentTheme = () => LIST.filter((c) => !c.purged && c.start <= nowS() && nowS() < c.end).sort((a, b) => a.start - b.start)[0] || null;

// Texte lisible (noir ou blanc) sur la couleur du theme.
function ink(hex) {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150 ? "#1E1E1E" : "#FFFFFF";
}

// Pastille coloree du theme. La couleur est posee par paintChips (CSP : pas
// de style en ligne dans le HTML).
export function chip(id) {
  const c = campaignOf(id);
  return c ? `<b class="th-chip" data-th="${esc(c.id)}">${esc(c.name)}</b>` : "";
}
export function paintChips(root = document) {
  root.querySelectorAll(".th-chip[data-th]").forEach((el) => {
    const c = campaignOf(el.dataset.th);
    if (c) { el.style.background = c.color; el.style.color = ink(c.color); }
  });
}

// Selecteur de theme ("Aucun" + themes ; seulement ceux pas termines si onlyOpen).
export function fillSelect(sel, { onlyOpen = false, none = "Aucun" } = {}) {
  const keep = sel.value;
  sel.innerHTML = `<option value="">${esc(none)}</option>` + LIST.filter((c) => !onlyOpen || isOpen(c))
    .map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
  if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;
}

// ---------- Administration ----------

// Themes proposes : nom, couleur, mois et jours (debut, fin inclus).
const PRESETS = [
  ["Noël", "#1B7F3B", 11, 1, 11, 31],
  ["Octobre rose", "#E4007C", 9, 1, 9, 31],
  ["Novembre bleu", "#0077A3", 10, 1, 10, 30],
];
const toInput = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromInput = (s, plus = 0) => { const [y, m, d] = s.split("-").map(Number); return Math.floor(new Date(y, m - 1, d + plus).getTime() / 1000); };

function status(c) {
  const t = nowS();
  if (c.purged) return ["Terminé · photos et vidéos supprimées", "off"];
  if (t < c.start) return [`À venir · dans ${Math.ceil((c.start - t) / 86400)} j`, "soon"];
  if (t < c.end) return ["En cours", "on"];
  return [`Terminé · photos et vidéos supprimées dans ${Math.max(0, Math.ceil((c.end + GRACE * 86400 - t) / 86400))} j`, "end"];
}

function counts(id) {
  let p = 0, v = 0;
  Object.entries(MEDIA).forEach(([k, t]) => { if (t === id) { if (k.startsWith("photo:")) p++; else v++; } });
  return [p, v];
}
const plural = (n, w) => `${n} ${w}${n > 1 ? "s" : ""}`;

function resetForm() {
  editing = null;
  F("cp-heading").textContent = "Nouveau thème";
  F("cp-save").textContent = "Créer le thème";
  F("cp-cancel").hidden = true;
  F("cp-name").value = "";
  F("cp-color").value = "#0077A3";
  F("cp-start").value = "";
  F("cp-end").value = "";
  F("cp-err").textContent = "";
}

function editForm(c) {
  editing = c.id;
  F("cp-heading").textContent = `Modifier « ${c.name} »`;
  F("cp-save").textContent = "Enregistrer";
  F("cp-cancel").hidden = false;
  F("cp-name").value = c.name;
  F("cp-color").value = c.color;
  F("cp-start").value = toInput(new Date(c.start * 1000));
  F("cp-end").value = toInput(new Date((c.end - 1) * 1000));
  F("cp-name").focus();
}

async function download(c) {
  showToast("Préparation de l'archive…");
  try {
    const r = await api(`/api/campaigns/${encodeURIComponent(c.id)}/archive`);
    if (!r.ok) return showToast(r.status === 404 ? "Rien à télécharger." : "Téléchargement impossible.");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await r.blob());
    a.download = `theme-${c.name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-")}.tar`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  } catch { showToast("Serveur injoignable."); }
}

function renderAdmin() {
  F("cp-grace").textContent = GRACE;
  const box = F("cp-list");
  box.innerHTML = LIST.length ? "" : "<p>Aucun thème pour l'instant.</p>";
  [...LIST].sort((a, b) => b.start - a.start).forEach((c) => {
    const [st, cls] = status(c);
    const [p, v] = counts(c.id);
    const el = document.createElement("div");
    el.className = "cp-item";
    el.style.borderLeftColor = c.color;
    el.innerHTML = `<div class="cp-head">${chip(c.id)}<span class="cp-st cp-${cls}">${esc(st)}</span></div>
      <p class="cp-when">${esc(period(c))} · ${plural(p, "photo")}, ${plural(v, "vidéo")}</p>
      <div class="row cp-act"></div>`;
    const act = el.querySelector(".cp-act");
    const btn = (label, cl, fn) => { const b = document.createElement("button"); b.className = cl; b.textContent = label; b.addEventListener("click", fn); act.appendChild(b); };
    if (p + v && !c.purged) btn("Télécharger", "mini", () => download(c));
    if (!c.purged) btn("Modifier", "mini", () => editForm(c));
    btn("Supprimer", "mini danger", async () => {
      if (!confirm(`Supprimer le thème « ${c.name} »${p + v ? ` et ses ${plural(p + v, "photo ou vidéo")}` : ""} ?`)) return;
      const r = await api(`/api/campaigns/${encodeURIComponent(c.id)}`, { method: "DELETE" }).catch(() => null);
      if (!r?.ok) return showToast("Suppression impossible.");
      if (editing === c.id) resetForm();
      await loadCampaigns();
      renderAdmin();
    });
    box.appendChild(el);
  });
  paintChips(box);
}

async function save() {
  const name = F("cp-name").value.trim();
  const s = F("cp-start").value, e = F("cp-end").value;
  const err = F("cp-err");
  if (!name) return (err.textContent = "Donnez un nom au thème.");
  if (!s || !e) return (err.textContent = "Choisissez les dates de début et de fin.");
  const start = fromInput(s), end = fromInput(e, 1);
  if (end <= start) return (err.textContent = "La fin doit être après le début.");
  if (end - start > 366 * 86400) return (err.textContent = "Un thème dure un an au plus.");
  err.textContent = "";
  const body = { id: editing || "", name, color: F("cp-color").value.toUpperCase(), start, end };
  try {
    const r = await api("/api/campaigns", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (r.status === 401) return show("auth");
    if (!r.ok) return (err.textContent = r.status === 409 ? "Trop de thèmes : supprimez-en d'anciens." : "Thème refusé (nom, couleur ou dates).");
    showToast(editing ? "Thème enregistré." : "Thème créé.");
    resetForm();
    await loadCampaigns();
    renderAdmin();
  } catch { err.textContent = "Serveur injoignable."; }
}

export function initCampaigns() {
  onSession(() => { if (isLogged()) loadCampaigns(); });
  if (isLogged()) loadCampaigns();
  onShow("campaigns", async () => { renderAdmin(); await loadCampaigns(); renderAdmin(); });
  F("cp-presets").innerHTML = PRESETS.map(([n], i) => `<button type="button" class="mini" data-p="${i}">${esc(n)}</button>`).join("");
  F("cp-presets").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-p]");
    if (!b) return;
    const [n, col, m1, d1, m2, d2] = PRESETS[b.dataset.p];
    const now = new Date();
    let y = now.getFullYear();
    if (new Date(y, m2, d2 + 1) <= now) y++; // deja passe cette annee : l'an prochain
    F("cp-name").value = n;
    F("cp-color").value = col;
    F("cp-start").value = toInput(new Date(y, m1, d1));
    F("cp-end").value = toInput(new Date(y, m2, d2));
  });
  F("cp-save").addEventListener("click", save);
  F("cp-cancel").addEventListener("click", resetForm);
}
