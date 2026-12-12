// Disponibilite du staff : horaires, absences, prochaine ouverture.


function todayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function currentOff(s) {
  const t = todayISO();
  return (s.timeoff || []).find((o) => t >= o.from && t <= o.to) || null;
}

export function staffOpen(h, off = []) {
  const t = todayISO();
  if (off.some((o) => t >= o.from && t <= o.to)) return false;
  if (!h || !h.days) return true;
  const dh = h.days[String(new Date().getDay())];
  if (!dh) return false;
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = (dh.start || "00:00").split(":").map(Number);
  const [eh, em] = (dh.end || "23:59").split(":").map(Number);
  return mins >= sh * 60 + sm && mins < eh * 60 + em;
}

export function fmtDateFR(d) {
  const [, m, day] = d.split("-");
  return `${day}/${m}`;
}

export function fmtWhen(sec) {
  const d = new Date(sec * 1000);
  const same = d.toDateString() === new Date().toDateString();
  const hm = `${d.getHours()}h${String(d.getMinutes()).padStart(2, "0")}`;
  return same ? hm : `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${hm}`;
}

// ---------- Prochaine disponibilite ----------
const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const minsOf = (hm) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };

const WEEKDAY = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

// Debut de la prochaine plage de disponibilite (Date) ; null = disponible
// maintenant ; undefined = rien dans les 60 prochains jours.
function nextOpen(s, now = new Date()) {
  if (staffOpen(s.hours, s.timeoff)) return null;
  for (let i = 0; i < 60; i++) {
    const d = new Date(now);
    d.setDate(now.getDate() + i);
    const iso = isoOf(d);
    if ((s.timeoff || []).some((o) => iso >= o.from && iso <= o.to)) continue;
    if (!s.hours || !s.hours.days) { d.setHours(0, 0, 0, 0); return d; } // fin d'absence, horaires libres
    const dh = s.hours.days[String(d.getDay())];
    if (!dh) continue;
    const start = minsOf(dh.start || "00:00"), end = minsOf(dh.end || "23:59");
    const cur = i === 0 ? now.getHours() * 60 + now.getMinutes() : -1;
    if (cur >= end) continue;
    const at = Math.max(start, cur);
    d.setHours(Math.floor(at / 60), at % 60, 0, 0);
    return d;
  }
  return undefined;
}

// "dans 25 min", "dans 2 h 10", "dans 3 jours"
function fmtIn(d, now = new Date()) {
  const m = Math.max(1, Math.ceil((d - now) / 60000));
  if (m < 60) return `dans ${m} min`;
  if (m < 24 * 60) { const h = Math.floor(m / 60), r = m % 60; return `dans ${h} h${r ? " " + String(r).padStart(2, "0") : ""}`; }
  const j = Math.round(m / 1440);
  return `dans ${j} jour${j > 1 ? "s" : ""}`;
}

// "aujourd'hui à 14h00", "demain à 8h00", "lundi à 8h00", "le 12/01 à 8h00"
export function fmtAt(d, now = new Date()) {
  const hm = `${d.getHours()}h${String(d.getMinutes()).padStart(2, "0")}`;
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  const n = Math.round((new Date(d).setHours(0, 0, 0, 0) - day0) / 86400000);
  if (n === 0) return `aujourd'hui à ${hm}`;
  if (n === 1) return `demain à ${hm}`;
  if (n < 7) return `${WEEKDAY[d.getDay()]} à ${hm}`;
  return `le ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} à ${hm}`;
}

// Disponibilite d'un ou plusieurs membres (le plus tot disponible compte).
export function availText(list) {
  if (!list.length) return "";
  const next = list.map((x) => nextOpen(x));
  if (next.some((n) => n === null)) return "Disponible maintenant";
  const ds = next.filter(Boolean);
  if (!ds.length) return "Indisponible pour le moment";
  const d = new Date(Math.min(...ds));
  return `Disponible ${fmtIn(d)} (${fmtAt(d)})`;
}
