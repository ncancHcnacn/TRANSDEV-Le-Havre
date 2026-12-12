// Administration : lecture des statistiques anonymes.
import { F, esc } from "../core/util.js";
import { api } from "../core/auth.js";
import { onShow, show } from "../core/nav.js";
import { flush } from "../core/stats.js";
import { getBanners, getGuides } from "../core/store.js";

const PAGES = { home: "Accueil", list: "Toutes les actus", detail: "Article", sante: "Santé", seance: "Éveil musculaire", hydro: "Mon suivi",
  manuel: "Manuel", guide: "Guide", chat: "Discussion", urgences: "Guide d'urgence", contacts: "Contacts", tops: "Podiums", souffle: "Respiration" };
const OTHER = { chat_message: "Messages envoyés au chat", call_request: "Demandes d'appel vidéo", call_join: "Appels vidéo acceptés", hydro_drank: "« J'ai bu » (rappel ou Mon suivi)", hydro_reminder: "Rappels « Pensez à boire » affichés",
  seance_start: "Séances d'éveil commencées", seance_done: "Séances d'éveil terminées", notif_click: "Notifications ouvertes", notif_readall: "Notifications toutes marquées lues", quiz_done: "Bilans « Comment ça va ? » faits",
  breath_done: "Exercices de respiration terminés" };

function sum(data, days) {
  const keys = Object.keys(data).sort();
  const from = days ? keys.slice(-days) : keys;
  // Sur "N derniers jours" on garde les N jours calendaires, presents ou non.
  const limit = days ? new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10) : "";
  const tot = {};
  from.filter((d) => d >= limit).forEach((d) => {
    for (const [k, n] of Object.entries(data[d])) tot[k] = (tot[k] || 0) + n;
  });
  return tot;
}
const get = (tot, e, r = "") => tot[`${e}|${r}`] || 0;
const byEvent = (tot, e) => Object.entries(tot).filter(([k]) => k.startsWith(e + "|")).map(([k, n]) => [k.slice(e.length + 1), n]);

function table(title, head, rows, empty) {
  if (!rows.length) return `<section class="panel"><h2>${title}</h2><p class="hint">${empty}</p></section>`;
  return `<section class="panel"><h2>${title}</h2><table class="st"><thead><tr>${head.map((h, i) => `<th${i ? ' class="n"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${
    rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="n"' : ""}>${i ? c : esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></section>`;
}

async function render() {
  const body = F("st-body");
  body.innerHTML = "<p>Chargement…</p>";
  await flush();
  let data;
  try {
    const r = await api("/api/stats");
    if (r.status === 401) return show("auth");
    if (!r.ok) throw 0;
    data = await r.json();
  } catch { body.innerHTML = '<p class="err">Statistiques indisponibles (hors ligne ?).</p>'; return; }
  const tot = sum(data, Number(F("st-period").value));
  const bt = (id) => (getBanners().find((b) => b.id === id) || {}).title || `Actu supprimée (${id})`;
  const ids = new Set([...byEvent(tot, "banner_view"), ...byEvent(tot, "banner_click"), ...byEvent(tot, "news_open")].map(([id]) => id));
  const banners = [...ids].map((id) => {
    const v = get(tot, "banner_view", id), c = get(tot, "banner_click", id);
    return [bt(id), v, c, v ? `${Math.round((c / v) * 1000) / 10} %` : "–", get(tot, "news_open", id)];
  }).sort((a, b) => b[1] - a[1]);
  // "v-x" : ancienne version video d'un guide fusionne dans "x".
  const gt = (id) => (getGuides().find((g) => g.id === id || "v-" + g.id === id) || {}).name || `Guide supprimé (${id})`;
  const gids = new Set([...byEvent(tot, "guide_open"), ...byEvent(tot, "guide_done"), ...byEvent(tot, "guide_quiz")].map(([id]) => id));
  const guides = [...gids].map((id) => [id === "mix" ? "Quiz tous manuels" : gt(id), get(tot, "guide_open", id), get(tot, "guide_done", id), get(tot, "guide_quiz", id)]).sort((a, b) => b[1] - a[1]);
  const pages = byEvent(tot, "page_view").filter(([p]) => PAGES[p]).map(([p, n]) => [PAGES[p], n]).sort((a, b) => b[1] - a[1]);
  const other = Object.entries(OTHER).map(([e, label]) => [label, byEvent(tot, e).reduce((a, [, n]) => a + n, 0)]);
  body.innerHTML =
    table("Bannières", ["Actu", "Vues", "Clics", "Taux", "Lu"], banners, "Aucun affichage sur la période.") +
    '<p class="hint st-legend">Vues : affichages dans la bannière. Clics : touchée depuis la bannière. Lu : articles ouverts (bannière ou liste).</p>' +
    table("Pages vues", ["Page", "Vues"], pages, "Aucune visite sur la période.") +
    table("Guides", ["Guide", "Ouverts", "Terminés", "Quiz"], guides, "Aucun guide consulté sur la période.") +
    table("Autres actions", ["Action", "Nombre"], other, "");
}

export function initStatsView() {
  onShow("stats", render);
  F("st-period").addEventListener("change", render);
}
