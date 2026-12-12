// Objectifs d'equipe : affichage (Sante) et gestion (admin).
// Progression collective calculee par le serveur a partir des compteurs anonymes.
import { F, esc, showToast, applyWidths } from "../core/util.js";
import { api } from "../core/auth.js";
import { onShow } from "../core/nav.js";
import { flush } from "../core/stats.js";

const UNITS = { radio_min: "min de radio", seance_done: "séances d'éveil", hydro_drank: "« J'ai bu » (gourdes)", guide_done: "guides terminés", quiz_done: "bilans faits", breath_done: "exercices de respiration", photo_shared: "photos partagées" };
const fmtN = (n) => n.toLocaleString("fr-FR");
const day = (d) => d.toISOString().slice(0, 10);
const today = () => day(new Date());
const fmtDay = (s) => new Date(s + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
let goals = [];

function status(g) {
  const t = today();
  if (t < g.start) return { k: "soon", label: `Commence le ${fmtDay(g.start)}` };
  const done = g.progress >= g.target;
  if (t > g.end) return { k: done ? "won" : "over", label: done ? "Objectif atteint !" : `Terminé le ${fmtDay(g.end)}` };
  // Jours restants, aujourd'hui compris.
  const left = Math.round((new Date(g.end + "T12:00:00") - new Date(t + "T12:00:00")) / 86400000) + 1;
  return { k: done ? "won" : "live", label: done ? "Objectif atteint !" : (left <= 1 ? "Dernier jour" : `Encore ${left} jours`) };
}

function goalCard(g, admin) {
  const pct = Math.min(100, Math.round((g.progress / g.target) * 100));
  const st = status(g);
  const el = document.createElement("div");
  el.className = `goal goal-${st.k}`;
  el.innerHTML = `<div class="goal-h"><strong>${esc(g.title)}</strong><span class="goal-st">${esc(st.label)}</span></div>
    <div class="goal-bar" role="progressbar" aria-label="Progression : ${esc(g.title)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i data-w="${pct}"></i></div>
    <div class="goal-n"><span><b>${fmtN(g.progress)}</b> / ${fmtN(g.target)} ${esc(UNITS[g.metric] || "")}</span><span>${pct} %</span></div>
    <small class="goal-d">Du ${fmtDay(g.start)} au ${fmtDay(g.end)} · tous ensemble</small>`;
  applyWidths(el);
  if (admin) {
    const row = document.createElement("div");
    row.className = "row";
    const ed = document.createElement("button"); ed.className = "mini"; ed.textContent = "Modifier";
    ed.addEventListener("click", () => edit(g));
    const del = document.createElement("button"); del.className = "mini danger"; del.textContent = "Supprimer";
    del.addEventListener("click", async () => {
      if (!confirm(`Supprimer l'objectif « ${g.title} » ?`)) return;
      const e = await save(goals.filter((x) => x.id !== g.id));
      showToast(e || "Objectif supprimé.");
    });
    row.append(ed, del);
    el.appendChild(row);
  }
  return el;
}

async function load() {
  await flush();
  try {
    const r = await api("/api/goals");
    if (r.ok) goals = await r.json();
  } catch { /* hors ligne : derniere liste */ }
}

function renderSante() {
  const box = F("goals-box");
  const visible = goals.filter((g) => status(g).k !== "over" || today() <= addDays(g.end, 7));
  box.innerHTML = "";
  box.previousElementSibling.hidden = box.hidden = !visible.length;
  visible.sort((a, b) => a.end.localeCompare(b.end)).forEach((g) => box.appendChild(goalCard(g, false)));
}

function renderAdmin() {
  const box = F("go-list");
  box.innerHTML = goals.length ? "" : '<p class="hint">Aucun objectif.</p>';
  [...goals].sort((a, b) => b.start.localeCompare(a.start)).forEach((g) => box.appendChild(goalCard(g, true)));
}

function addDays(s, n) { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return day(d); }

let editing = null;
function resetForm() {
  editing = null;
  F("go-heading").textContent = "Nouvel objectif";
  F("go-title").value = ""; F("go-metric").value = "radio_min"; F("go-target").value = 5000;
  F("go-start").value = today(); F("go-days").value = 30;
  F("go-cancel").hidden = true; F("go-err").textContent = "";
}
function edit(g) {
  editing = g.id;
  F("go-heading").textContent = "Modifier l'objectif";
  F("go-title").value = g.title; F("go-metric").value = g.metric; F("go-target").value = g.target;
  F("go-start").value = g.start;
  F("go-days").value = Math.round((new Date(g.end) - new Date(g.start)) / 86400000) + 1;
  F("go-cancel").hidden = false; F("go-err").textContent = "";
  F("go-title").focus();
}

async function save(list) {
  const plain = list.map(({ id, title, metric, target, start, end }) => ({ id, title, metric, target, start, end }));
  try {
    const r = await api("/api/goals", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(plain) });
    if (!r.ok) return r.status === 400 ? "Objectif refusé (champ manquant ou invalide)." : "Publication refusée.";
  } catch { return "Serveur injoignable."; }
  await load();
  renderAdmin();
  return null;
}

export function initGoals() {
  onShow("sante", () => { renderSante(); load().then(renderSante); });
  onShow("goadmin", () => { resetForm(); renderAdmin(); load().then(renderAdmin); });
  F("go-cancel").addEventListener("click", resetForm);
  F("go-save").addEventListener("click", async () => {
    const title = F("go-title").value.trim(), target = Math.floor(Number(F("go-target").value));
    const start = F("go-start").value, days = Math.floor(Number(F("go-days").value));
    if (!title) return (F("go-err").textContent = "Donnez un intitulé.");
    if (!(target >= 1)) return (F("go-err").textContent = "L'objectif doit être un nombre positif.");
    if (!start || !(days >= 1 && days <= 366)) return (F("go-err").textContent = "Vérifiez la date et la durée.");
    const g = { id: editing || "o" + Date.now().toString(36), title, metric: F("go-metric").value, target, start, end: addDays(start, days - 1) };
    const next = editing ? goals.map((x) => (x.id === editing ? g : x)) : [...goals, g];
    F("go-save").disabled = true;
    const e = await save(next);
    F("go-save").disabled = false;
    if (e) return (F("go-err").textContent = e);
    showToast("Objectif publié.");
    resetForm();
  });
}
