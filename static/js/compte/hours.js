// Horaires et absences du staff (geres par chacun). Horaires par jour.
import { F } from "../core/util.js";
import { api } from "../core/auth.js";
import { show, onShow } from "../core/nav.js";

const DAYS = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // affichage Lun..Dim
let H = {}; // {"1": {start, end}, ...}

function fmtTime(t) {
  const [h, m] = t.split(":");
  return `${parseInt(h, 10)}h${m === "00" ? "" : m}`;
}
function fmtDateFR(d) {
  const [y, m, day] = d.split("-");
  return `${day}/${m}`;
}
// Regroupe les jours consecutifs aux memes horaires : "Lun–Ven 8h–16h · Sam 9h–12h".
function fmtLabel() {
  const keys = ORDER.filter((d) => H[String(d)]);
  if (!keys.length) return "";
  const parts = [];
  let run = [keys[0]];
  const idx = (d) => (d + 6) % 7;
  for (let i = 1; i <= keys.length; i++) {
    const cur = keys[i], prev = keys[i - 1];
    const same = cur !== undefined && idx(cur) === idx(prev) + 1
      && H[String(cur)].start === H[String(prev)].start
      && H[String(cur)].end === H[String(prev)].end;
    if (same) { run.push(cur); continue; }
    const h = H[String(run[0])];
    const span = run.length >= 3 ? `${DAYS[run[0]]}–${DAYS[run[run.length - 1]]}` : run.map((d) => DAYS[d]).join(", ");
    parts.push(`${span} ${fmtTime(h.start)}–${fmtTime(h.end)}`);
    run = cur !== undefined ? [cur] : [];
  }
  return parts.join(" · ");
}

function renderDayRows() {
  const box = F("h-days");
  box.innerHTML = "";
  ORDER.forEach((d) => {
    const k = String(d);
    const row = document.createElement("div");
    row.className = "dayrow2";
    const b = document.createElement("button");
    b.textContent = DAYS[d];
    b.className = H[k] ? "on" : "";
    b.addEventListener("click", () => {
      if (H[k]) delete H[k];
      else H[k] = { start: "09:00", end: "17:00" };
      renderDayRows();
      F("h-label-prev").textContent = fmtLabel();
    });
    const s = document.createElement("input");
    s.type = "time";
    s.value = (H[k] || {}).start || "09:00";
    s.disabled = !H[k];
    s.addEventListener("change", () => {
      if (H[k]) { H[k].start = s.value || H[k].start; F("h-label-prev").textContent = fmtLabel(); }
    });
    const e = document.createElement("input");
    e.type = "time";
    e.value = (H[k] || {}).end || "17:00";
    e.disabled = !H[k];
    e.addEventListener("change", () => {
      if (H[k]) { H[k].end = e.value || H[k].end; F("h-label-prev").textContent = fmtLabel(); }
    });
    row.append(b, s, e);
    box.appendChild(row);
  });
}

async function renderHours() {
  F("hours-err").textContent = "";
  try {
    const r = await api("/api/auth/me");
    if (r.status === 401) return show("auth");
    const me = await r.json();
    H = (me.hours && me.hours.days) || {};
    renderDayRows();
    F("h-label-prev").textContent = fmtLabel();
    const r2 = await api("/api/me/timeoff");
    const off = r2.ok ? await r2.json() : [];
    const box = F("off-list");
    box.innerHTML = "";
    if (!off.length) box.innerHTML = "<p>Aucune absence prévue.</p>";
    off.forEach((o) => {
      const row = document.createElement("div");
      row.className = "offrow";
      const sp = document.createElement("span");
      sp.textContent = `${fmtDateFR(o.from)} → ${fmtDateFR(o.to)} — ${o.label}`;
      const del = document.createElement("button");
      del.className = "mini danger";
      del.textContent = "Retirer";
      del.addEventListener("click", async () => {
        try { await api(`/api/me/timeoff/${encodeURIComponent(o.id)}`, { method: "DELETE" }); } catch { /* hors ligne */ }
        renderHours();
      });
      row.append(sp, del);
      box.appendChild(row);
    });
  } catch {
    F("hours-err").textContent = "Connexion impossible (hors ligne ?).";
  }
}

export function initHours() {
  onShow("hours", renderHours);
  F("h-save").addEventListener("click", async () => {
    F("hours-err").textContent = "";
    if (!Object.keys(H).length) { F("hours-err").textContent = "Choisissez au moins un jour."; return; }
    try {
      const r = await api("/api/me/hours", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days: H, label: fmtLabel() })
      });
      if (r.status === 401) return show("auth");
      if (!r.ok) { F("hours-err").textContent = "Horaires invalides."; return; }
      renderHours();
    } catch {
      F("hours-err").textContent = "Connexion impossible (hors ligne ?).";
    }
  });
  F("off-add").addEventListener("click", async () => {
    const from = F("off-from").value, to = F("off-to").value;
    const label = F("off-label").value.trim() || "Indisponible";
    if (!from || !to || from > to) { F("hours-err").textContent = "Dates d'absence invalides."; return; }
    try {
      const r = await api("/api/me/timeoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from, to, label })
      });
      if (r.status === 401) return show("auth");
      if (!r.ok) { F("hours-err").textContent = "Absence refusée (dates ou motif invalides)."; return; }
      F("off-from").value = "";
      F("off-to").value = "";
      F("off-label").value = "";
      renderHours();
    } catch {
      F("hours-err").textContent = "Connexion impossible (hors ligne ?).";
    }
  });
}
