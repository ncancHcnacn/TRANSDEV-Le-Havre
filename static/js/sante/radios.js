// Radios : populaires, recherche, memoire et top par temps d'ecoute.
import { F, esc } from "../core/util.js";
import { RADIOS, RADIO_KEY } from "../core/data.js";
import { onShow } from "../core/nav.js";
import { api, isLogged } from "../core/auth.js";
import { apiUrl } from "../core/config.js";

let searchTimer = null;

// Radio cochee : URL directe (cle connue ou resultat de recherche).
export function selectedRadio() {
  let el = document.querySelector('input[name="radio"]:checked');
  if (!el) { el = document.querySelector('input[name="radio"]'); el.checked = true; }
  const v = el.value;
  const lab = el.parentElement.querySelector("span");
  const raw = el.dataset.name || (lab ? lab.textContent : v);
  return { url: RADIOS[v] !== undefined ? RADIOS[v] : v, name: cleanRadioName(raw) };
}
// Noms parasités par d'anciennes médailles/durées : on nettoie.
function cleanRadioName(n) {
  return String(n || "")
    .replace(/^([🥇🥈🥉]|[1-3]\.)\s*/, "")
    .replace(/\s*(🕘|· récente)\s*$/, "")
    .replace(/\s*·\s*\d+\s*(s|min|h\s*\d{1,2})\s*$/, "");
}

// Cumul du temps d'ecoute (local + duree de seance pour l'envoi serveur).
export function accRadio(SZ) {
  if (!SZ || SZ.paused || !SZ.radio) return;
  const now = performance.now();
  const ds = Math.max(0, (now - SZ.accFrom) / 1000);
  SZ.accFrom = now;
  SZ.sessionSecs = (SZ.sessionSecs || 0) + ds;
  if (ds < 1) return;
  try {
    const all = JSON.parse(localStorage.getItem("monespace-radio-time") || "{}");
    const e = all[SZ.radio] || { n: SZ.radioName || SZ.radio, s: 0 };
    e.n = SZ.radioName || e.n;
    e.s = Math.round((e.s || 0) + ds);
    all[SZ.radio] = e;
    localStorage.setItem("monespace-radio-time", JSON.stringify(all));
  } catch { /* ignore */ }
}

export function reportRadio(SZ) {
  if (!SZ || !SZ.radio || !SZ.sessionSecs || !isLogged()) return;
  try {
    api("/api/radio-listen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: SZ.radio, name: SZ.radioName || SZ.radio, seconds: Math.round(SZ.sessionSecs) }),
      keepalive: true
    }).catch(() => {});
  } catch { /* hors ligne */ }
}

function fmtDur(s) {
  s = Math.round(s);
  if (s < 60) return s + " s";
  if (s < 3600) return Math.round(s / 60) + " min";
  return Math.floor(s / 3600) + " h " + String(Math.round((s % 3600) / 60)).padStart(2, "0");
}

// Top 3 : serveur quand il repond, repli local sinon.
async function renderTop() {
  const box = F("radio-top");
  const prev = document.querySelector('input[name="radio"]:checked');
  const prevV = prev ? prev.value : null;
  let top = [];
  let shared = false;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 2500);
    const r = await fetch(apiUrl("/api/radio-top"), { signal: ctl.signal });
    clearTimeout(t);
    if (r.ok) {
      const g = await r.json();
      if (Array.isArray(g) && g.length) {
        top = g.slice(0, 3).map((e) => [e.url, { n: e.name, s: e.seconds }]);
        shared = true;
      }
    }
  } catch { /* repli local */ }
  if (!shared) {
    let all = {};
    try { all = JSON.parse(localStorage.getItem("monespace-radio-time") || "{}"); } catch { /* ignore */ }
    top = Object.entries(all).sort((a, b) => b[1].s - a[1].s).slice(0, 3);
  }
  F("radio-top-src").textContent = shared ? "· partagé" : "· sur ce téléphone";
  box.innerHTML = "";
  if (!top.length) { box.innerHTML = "<p>Pas encore d'écoutes.</p>"; return; }
  top.forEach(([url, e], i) => {
    const lab = document.createElement("label");
    lab.className = "radio";
    lab.innerHTML = '<input type="radio" name="radio"><span></span>';
    lab.querySelector("input").value = url;
    lab.querySelector("input").dataset.name = cleanRadioName(e.n);
    lab.querySelector("span").textContent = `${i + 1}. ${cleanRadioName(e.n)} · ${fmtDur(e.s)}`;
    box.appendChild(lab);
  });
  if (prevV) {
    const m = [...box.querySelectorAll("input")].find((x) => x.value === prevV);
    if (m) m.checked = true;
  }
}

function saveRadio() {
  const sel = document.querySelector('input[name="radio"]:checked');
  if (!sel) return;
  try {
    const label = sel.parentElement.querySelector("span");
    const raw = sel.dataset.name || (label ? label.textContent : sel.value);
    localStorage.setItem(RADIO_KEY, JSON.stringify({ v: sel.value, n: cleanRadioName(raw) }));
  } catch { /* ignore */ }
}

function restoreRadio() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(RADIO_KEY) || "null"); } catch { /* ignore */ }
  if (saved && saved.v) {
    const existing = [...document.querySelectorAll('input[name="radio"]')].find((i) => i.value === saved.v);
    if (existing) { existing.checked = true; return; }
    if (/^https?:\/\//.test(saved.v)) {
      const clean = cleanRadioName(saved.n || saved.v);
      const lab = document.createElement("label");
      lab.className = "radio";
      lab.innerHTML = '<input type="radio" name="radio" checked><span></span>';
      lab.querySelector("input").value = saved.v;
      lab.querySelector("input").dataset.name = clean;
      lab.querySelector("span").textContent = clean + " · récente";
      F("radio-results").prepend(lab);
      return;
    }
  }
  if (!document.querySelector('input[name="radio"]:checked')) {
    document.querySelector('input[name="radio"]').checked = true;
  }
}

// Recherche limitee aux grosses radios francaises (annuaire ouvert radio-browser).
async function searchRadios(q) {
  const box = F("radio-results");
  box.innerHTML = "<p>Recherche…</p>";
  for (const m of ["https://de1.api.radio-browser.info", "https://de2.api.radio-browser.info"]) {
    try {
      const r = await fetch(`${m}/json/stations/search?name=${encodeURIComponent(q)}&countrycode=FR&limit=20&hidebroken=true&order=votes&reverse=true`);
      if (!r.ok) continue;
      const list = (await r.json())
        .filter((s) => s.url && (s.votes >= 10 || s.clickcount >= 1000))
        .slice(0, 8);
      if (!list.length) { box.innerHTML = "<p>Aucune grande radio trouvée, essayez un autre mot.</p>"; return; }
      box.innerHTML = "";
      list.forEach((s) => {
        const lab = document.createElement("label");
        lab.className = "radio";
        lab.innerHTML = `<input type="radio" name="radio" value="${esc(s.url)}"><span>${esc(s.name)}</span>`;
        box.appendChild(lab);
      });
      return;
    } catch { /* miroir suivant */ }
  }
  box.innerHTML = "<p>Recherche indisponible (hors ligne ?).</p>";
}

export function initRadios() {
  F("radio-search").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    const q = e.target.value.trim();
    if (q.length < 2) { F("radio-results").innerHTML = ""; return; }
    searchTimer = setTimeout(() => searchRadios(q), 400);
  });
  F("seance-setup").addEventListener("change", (e) => {
    if (e.target.name === "radio") saveRadio();
  });
  onShow("seance", renderTop);
  renderTop();
  restoreRadio();
}
