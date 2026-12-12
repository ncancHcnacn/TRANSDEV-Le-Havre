// Journal de bien-etre (eau, sommeil, stress) et theme choisi : donnees de
// sante, gardees uniquement sur ce telephone, une entree par jour et par agent.
import { getUser } from "../core/auth.js";

const KEEP = 30; // jours conserves
const key = () => `monespace-suivi-${getUser()?.matricule || "local"}`;

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function load() {
  try { return { theme: "", days: {}, ...JSON.parse(localStorage.getItem(key()) || "{}") }; }
  catch { return { theme: "", days: {} }; }
}

function save(j) {
  const ks = Object.keys(j.days).sort();
  ks.slice(0, Math.max(0, ks.length - KEEP)).forEach((k) => delete j.days[k]);
  try { localStorage.setItem(key(), JSON.stringify(j)); } catch { /* quota */ }
}

// Entree d'un jour : eau (verres), drinks (heures), pops (rappels vus) et
// bilan : dernier « Comment ca va ? » du jour (sommeil, fatigue, stress).
const EMPTY = () => ({ eau: 0, drinks: [], pops: [], bilan: null });
export function getDay(k = dayKey()) {
  return { ...EMPTY(), ...(load().days[k] || {}) };
}

function update(fn) {
  const j = load();
  const k = dayKey();
  const d = { ...EMPTY(), ...(j.days[k] || {}) };
  fn(d);
  j.days[k] = d;
  save(j);
  document.dispatchEvent(new CustomEvent("journal"));
  return d;
}

export const addDrink = () => update((d) => { d.eau++; d.drinks.push(Date.now()); });
export const removeDrink = () => update((d) => { if (d.eau > 0) { d.eau--; d.drinks.pop(); } });
// Seule source du sommeil et du stress : le bilan « Comment ca va ? ».
// sleep : reponse a « Cette nuit, j'ai dormi » (0 = plus de 7 h ... 3 = moins de 5 h) ;
// fatigue, stress : niveaux 0 a 2 ; fatiguePts, stressPts : points (0 a 9).
export const setBilan = (b) => update((d) => { d.bilan = { at: Date.now(), ...b }; });
export const markPop = (slot) => update((d) => { if (!d.pops.includes(slot)) d.pops.push(slot); });

export const getTheme = () => load().theme;
export function setTheme(t) { const j = load(); j.theme = t; save(j); document.dispatchEvent(new CustomEvent("journal")); }

// Les n derniers jours, du plus ancien au plus recent.
export function lastDays(n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    out.push({ date: d, ...getDay(dayKey(d)) });
  }
  return out;
}
