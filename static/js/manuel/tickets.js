// Signalements Mobirecord : l'agent suit les tickets qu'il a fait remonter
// (statut, historique) ; le staff importe l'export CSV sans pouvoir le consulter.
import { F, esc } from "../core/util.js";
import { api } from "../core/auth.js";
import { show, onShow } from "../core/nav.js";

let list = [];
let current = null;

// Statut Mobirecord -> classe de couleur.
function stClass(s) {
  const v = (s || "").toLowerCase();
  if (v.startsWith("traité")) return "st-ok";
  if (v.startsWith("refusé")) return "st-ko";
  if (v.includes("pris en compte") || v.startsWith("en cours")) return "st-run";
  if (v.startsWith("non transmis")) return "st-off";
  return "st-wait";
}
const pill = (s) => `<span class="tpill ${stClass(s)}">${esc(s || "—")}</span>`;
const fmtDate = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})\s*(\d{2}:\d{2})?/.exec(s || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? " à " + m[4].replace(":", "h") : ""}` : (s || "");
};
const what = (t) => t.precisions || t.categorie || t.type || "Signalement";
const where = (t) => [t.materiel && `Véhicule ${t.materiel}`, t.ligne && `Ligne ${t.ligne}`, t.direction && `vers ${t.direction}`].filter(Boolean).join(" · ");

// --- Recherche et filtres ---
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const STATUS_LABEL = { "st-wait": "Non traité", "st-run": "En cours", "st-ok": "Traité", "st-ko": "Refusé", "st-off": "Non transmis" };
// Minuscules sans accents : « Vehicule » trouve « Véhicule ».
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const when = (t) => t.event || t.created || "";
const dateOf = (t) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(when(t)); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
const typeOf = (t) => t.categorie || t.type || "";

// Tout ce qu'on peut chercher dans un ticket : n°, dates sous plusieurs formes,
// statut, type, noms et matricules, vehicule, ligne, direction, details.
function haystack(t) {
  const parts = [t.id, t.num, t.statut, STATUS_LABEL[stClass(t.statut)], t.type, t.categorie, t.sous_categorie,
    t.consequences, t.precisions, t.agent, t.agent_mat, t.declarant, t.declarant_mat, t.modified_by,
    t.materiel && `vehicule ${t.materiel}`, t.ligne && `ligne ${t.ligne}`, t.direction, `n ${t.num}`];
  for (const d of [t.event, t.created, t.modified]) {
    const m = /^(\d{4})-(\d{2})-(\d{2})\s*(\d{2}):?(\d{2})?/.exec(d || "");
    if (!m) continue;
    const [, y, mo, da, h, mi] = m;
    parts.push(d, `${da}/${mo}/${y}`, `${da}/${mo}`, `${+da} ${MOIS[mo - 1]} ${y}`, `${MOIS[mo - 1]} ${y}`, h && `${h}h${mi || "00"}`, h && `${h}:${mi || "00"}`);
  }
  return norm(parts.filter(Boolean).join(" | "));
}

// Mots-cles suivis d'une valeur, cherches ensemble et exactement :
// « vehicule 12 » ne trouve ni le vehicule 120 ni les dates en 12/2026.
const KEYS = { vehicule: "vehicule", vehicules: "vehicule", bus: "vehicule", car: "vehicule", ligne: "ligne", lignes: "ligne", n: "n", no: "n", numero: "n" };
function terms(raw) {
  const words = norm(raw).replace(/n°/g, "n ").split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const k = KEYS[words[i]];
    if (k && words[i + 1]) {
      const v = words[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      out.push(new RegExp(`(^|[^a-z0-9])${k} ${v}($|[^a-z0-9])`));
    } else out.push(words[i]);
  }
  return out;
}

function filters() {
  return {
    q: terms(F("tk-search").value),
    statut: F("tk-f-statut").value,
    periode: F("tk-f-periode").value,
    from: F("tk-f-from").value, to: F("tk-f-to").value,
    ligne: F("tk-f-ligne").value,
    type: F("tk-f-type").value,
    unread: F("tk-f-unread").checked,
  };
}

function matches(t, f) {
  if (f.q.length) {
    const h = t._h || (t._h = haystack(t));
    if (!f.q.every((w) => (typeof w === "string" ? h.includes(w) : w.test(h)))) return false; // tous les mots
  }
  if (f.statut && stClass(t.statut) !== f.statut) return false;
  if (f.ligne && t.ligne !== f.ligne) return false;
  if (f.type && typeOf(t) !== f.type) return false;
  if (f.unread && !t.unread) return false;
  if (f.periode) {
    const d = dateOf(t);
    if (!d) return false;
    if (f.periode === "custom") {
      if (f.from && d < new Date(f.from + "T00:00:00")) return false;
      if (f.to && d > new Date(f.to + "T00:00:00")) return false;
    } else {
      const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - Number(f.periode));
      if (d < since) return false;
    }
  }
  return true;
}

// Listes deroulantes remplies avec les valeurs presentes dans mes tickets.
function fillSelect(id, values, label = (v) => v) {
  const sel = F(id);
  const keep = sel.value;
  sel.length = 1;
  [...new Set(values.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), "fr", { numeric: true })).forEach((v) => sel.add(new Option(label(v), v)));
  sel.value = [...sel.options].some((o) => o.value === keep) ? keep : "";
}
function fillFilters() {
  fillSelect("tk-f-statut", list.map((t) => stClass(t.statut)), (c) => STATUS_LABEL[c]);
  fillSelect("tk-f-ligne", list.map((t) => t.ligne), (l) => `Ligne ${l}`);
  fillSelect("tk-f-type", list.map(typeOf));
}

function activeCount(f) {
  return [f.statut, f.periode, f.ligne, f.type, f.unread].filter(Boolean).length;
}

function renderList() {
  const f = filters();
  const items = list.filter((t) => matches(t, f));
  const n = activeCount(f);
  F("tk-filter-n").hidden = !n;
  F("tk-filter-n").textContent = n;
  F("tk-f-dates").hidden = f.periode !== "custom";
  const box = F("tk-list");
  box.innerHTML = "";
  F("tk-intro").textContent = "Vos signalements Mobirecord et leur suivi.";
  F("tk-count").textContent = list.length
    ? (items.length === list.length ? `${list.length} signalement${list.length > 1 ? "s" : ""}` : `${items.length} sur ${list.length} signalement${list.length > 1 ? "s" : ""}`)
    : "";
  if (!items.length) {
    box.innerHTML = `<p class="hint">${list.length ? "Aucun signalement ne correspond à la recherche ou aux filtres." : "Aucun signalement à votre nom pour l'instant."}</p>`;
    return;
  }
  items.forEach((t) => {
    const b = document.createElement("button");
    b.className = `tk-item ${stClass(t.statut)}` + (t.unread ? " unread" : "");
    b.innerHTML = `<span class="tk-top"><strong>${esc(what(t))}</strong>${pill(t.statut)}</span>
      <small>N°${esc(t.num)} · ${esc(fmtDate(when(t)))}${typeOf(t) && typeOf(t) !== what(t) ? " · " + esc(typeOf(t)) : ""}</small>
      <small>${esc(where(t))}</small>
      ${t.unread ? `<span class="tk-new">${t.change === "update" ? "Mis à jour" : "Nouveau"}</span>` : ""}`;
    b.addEventListener("click", () => openTicket(t.id));
    box.appendChild(b);
  });
}

async function loadList() {
  F("tk-list").innerHTML = "<p>Chargement…</p>";
  try {
    const r = await api("/api/tickets");
    if (r.status === 401) return show("auth");
    list = await r.json();
  } catch {
    F("tk-list").innerHTML = "<p>Connexion impossible (hors ligne ?).</p>";
    return;
  }
  fillFilters();
  renderList();
}

const row = (k, v) => (v ? `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>` : "");

export async function openTicket(num) {
  current = num;
  show("ticket");
  const box = F("tk-detail");
  box.innerHTML = "<p>Chargement…</p>";
  try {
    const r = await api(`/api/tickets/${encodeURIComponent(num)}`);
    if (r.status === 401) return show("auth");
    if (!r.ok) { box.innerHTML = "<p>Signalement introuvable.</p>"; return; }
    const t = await r.json();
    if (current !== num) return;
    F("tk-title").textContent = `Signalement n°${t.num}`;
    const steps = (t.history || []).map((h, i, a) => `<li class="${i === a.length - 1 ? "now" : ""}">${pill(h.statut)}<small>${esc(fmtDate(h.modified))}${h.by ? " · " + esc(h.by) : ""}</small></li>`).join("");
    box.innerHTML = `
      <section class="panel tk-head">
        <small>${esc(t.type || "")}${t.categorie ? " · " + esc(t.categorie) : ""}</small>
        <h2>${esc(what(t))}</h2>
        <p>${pill(t.statut)}</p>
        ${t.sous_categorie ? `<p class="tk-sub ${/^bloquant/i.test(t.sous_categorie) ? "bad" : ""}">${esc(t.sous_categorie)}</p>` : ""}
      </section>
      <section class="panel">
        <h2>Suivi</h2>
        <ol class="tk-steps">${steps}</ol>
        <p class="hint">Dernière modification : ${esc(fmtDate(t.modified))}${t.modified_by ? " par " + esc(t.modified_by) : ""}.</p>
      </section>
      <section class="panel">
        <h2>Détails</h2>
        <table class="tk-table">
          ${row("Événement", fmtDate(t.event) + (t.end ? " – " + t.end.replace(":", "h") : ""))}
          ${row("Créé le", fmtDate(t.created))}
          ${row("Véhicule", t.materiel)}
          ${row("Ligne", t.ligne)}
          ${row("Direction", t.direction)}
          ${row("Précisions", t.precisions)}
          ${row("Conséquences", t.consequences)}
          ${row("Agent", t.agent)}
          ${row("Déclaré par", t.declarant)}
        </table>
      </section>
      <p class="hint">Informations issues de Mobirecord, mises à jour à chaque import. Une question sur ce signalement ? Contactez le PCC.</p>`;
  } catch {
    box.innerHTML = "<p>Connexion impossible (hors ligne ?).</p>";
  }
}

// --- Administration : import de l'export CSV Mobirecord ---
async function importFile(file) {
  const out = F("ti-result");
  out.textContent = "Import en cours…";
  try {
    const text = await file.text();
    const r = await api("/api/tickets/import", { method: "POST", headers: { "Content-Type": "text/csv; charset=utf-8" }, body: text });
    if (!r.ok) { out.textContent = r.status === 400 ? "Fichier refusé : " + (await r.text()) : r.status === 413 ? "Fichier trop lourd (10 Mo max)." : "Import refusé."; return; }
    const s = await r.json();
    out.innerHTML = `<strong>${s.total} signalements lus</strong> : ${s.new} nouveau${s.new > 1 ? "x" : ""}, ${s.updated} mis à jour, ${s.unchanged} inchangé${s.unchanged > 1 ? "s" : ""}. Les agents concernés par les nouveautés sont notifiés.`;
  } catch {
    out.textContent = "Import impossible (hors ligne ?).";
  }
}

export function initTickets() {
  onShow("tickets", loadList);
  F("tk-search").addEventListener("input", renderList);
  ["tk-f-statut", "tk-f-periode", "tk-f-from", "tk-f-to", "tk-f-ligne", "tk-f-type", "tk-f-unread"].forEach((id) => F(id).addEventListener("change", renderList));
  F("tk-filter-btn").addEventListener("click", () => {
    const open = F("tk-filters").hidden;
    F("tk-filters").hidden = !open;
    F("tk-filter-btn").setAttribute("aria-expanded", String(open));
  });
  F("tk-f-reset").addEventListener("click", () => {
    ["tk-f-statut", "tk-f-periode", "tk-f-from", "tk-f-to", "tk-f-ligne", "tk-f-type"].forEach((id) => { F(id).value = ""; });
    F("tk-f-unread").checked = false;
    renderList();
  });
  F("ti-file").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) importFile(f); e.target.value = ""; });
  F("tk-back").addEventListener("click", () => show("tickets"));

}
