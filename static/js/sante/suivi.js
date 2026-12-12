// Mon suivi : eau, sommeil et stress du jour, refletes par le theme choisi
// (jardin, equipe de foot, petit compagnon). Seule l'eau se saisit ici : le
// sommeil et le stress viennent du bilan « Comment ca va ? » du jour. Rappels "Pensez a boire" au
// moins 2 fois par jour quand l'appli est ouverte. Tout reste sur le telephone.
import { F, popupOff } from "../core/util.js";
import { onShow, show } from "../core/nav.js";
import { isLogged } from "../core/auth.js";
import { track } from "../core/stats.js";
import { THEMES } from "./scenes.js";
import { getDay, addDrink, removeDrink, getTheme, setTheme, lastDays, markPop, dayKey } from "./journal.js";
import { hydroShow } from "./hydro.js";

// Deux gourdes a remplir par jour, l'une apres l'autre : chaque « J'ai bu »
// remplit un quart de gourde.
const GOAL = 8;
const PER = GOAL / 2;
const SLOTS = [["matin", 10, 0], ["midi", 13, 30], ["aprem", 16, 30]];
// Vues pendant lesquelles on n'interrompt pas avec un rappel.
const QUIET = new Set(["auth", "account", "seance", "souffle", "quiz", "guide"]);

let view = "home";

// Eau : la gourde du jour se remplit a chaque « J'ai bu ». On la compare au
// niveau a atteindre a cette heure (journee 7 h - 20 h).
const dayFrac = (now = new Date()) => Math.min(1, Math.max(0, (now.getHours() + now.getMinutes() / 60 - 7) / 13));
function expectedEau(now = new Date()) {
  return now.getHours() < 9 ? 0 : Math.max(1, Math.round(GOAL * dayFrac(now)));
}
function scoreEau(d) {
  const e = expectedEau();
  return e ? Math.min(1, d.eau / e) : 1;
}
const pct = (n) => `${Math.min(100, Math.round((n / GOAL) * 100))}\u00a0%`;

// Gourde : le niveau d'eau monte a chaque « J'ai bu » ; un trait pointille
// montre le niveau a atteindre a cette heure.
// Gourde : l'eau remplit la forme exacte de la bouteille, et les reperes
// (quart, moitie, trois quarts) sont places a l'endroit exact du pourcentage.
const BODY = "M48 30 h24 v16 c 22 4 32 14 32 30 v136 a18 18 0 0 1 -18 18 h-52 a18 18 0 0 1 -18 -18 v-136 c 0 -16 10 -26 32 -30 z";
function gourde(n, level, target, mark) {
  const top = 52, bot = 228, h = bot - top; // du bas du goulot au fond
  const y = bot - h * Math.min(1, level);
  const ty = bot - h * Math.min(1, target);
  const wave = level > 0 && level < 1 ? `<path class="sv-wave" d="M-10 ${y} q13 -5 26 0 t26 0 t26 0 t26 0 t26 0 v8 h-130 z" fill="#5CC3CB"/>` : "";
  return `<svg viewBox="0 0 120 240" aria-hidden="true">
    <defs><clipPath id="gin${n}"><path d="${BODY}"/></clipPath>
      <linearGradient id="gw${n}" x1="0" x2="1"><stop offset="0" stop-color="#2E9AA3"/><stop offset=".5" stop-color="#44B4BC"/><stop offset="1" stop-color="#2E9AA3"/></linearGradient></defs>
    <rect x="44" y="8" width="32" height="18" rx="3" fill="#1E1E1E"/><rect x="40" y="22" width="40" height="8" rx="2" fill="#FF0000"/>
    <path d="${BODY}" fill="#F4FBFC"/>
    <g clip-path="url(#gin${n})">${level > 0 ? `<rect x="0" y="${y}" width="120" height="${bot - y + 6}" fill="url(#gw${n})"/>${wave}` : ""}</g>
    ${[0.25, 0.5, 0.75].map((f) => `<path d="M86 ${bot - h * f} h12" stroke="#1E1E1E" stroke-width="2" opacity=".35"/>`).join("")}
    <rect x="26" y="84" width="7" height="120" rx="3.5" fill="#fff" opacity=".55"/>
    <path d="${BODY}" fill="none" stroke="#1E1E1E" stroke-width="4"/>
    ${mark ? `<path d="M10 ${ty} h100" stroke="#FF0000" stroke-width="2" stroke-dasharray="5 4"/><path d="M104 ${ty} l10 -6 v12 z" fill="#FF0000"/>` : ""}
  </svg>`;
}

// « J'ai bu » (sous les gourdes) : une petite vue du personnage s'affiche par-
// dessus la page et le montre evoluer (plante qui pousse...), sans faire
// defiler jusqu'a la scene du haut. Elle disparait seule et laisse passer les
// touches (on peut appuyer plusieurs fois de suite sur « J'ai bu »).
let anim = 0, peekTimer = 0;
function hidePeek() {
  const peek = F("sv-peek");
  peek.classList.remove("on");
  clearTimeout(peekTimer);
  peekTimer = setTimeout(() => { peek.hidden = true; }, 250);
}
function growScene(from, to) {
  const peek = F("sv-peek"), scene = peek.querySelector(".sv-peek-scene");
  const th = THEMES[themeId()], { sc } = state();
  const rest = { som: sc.som ?? 0.6, str: sc.str ?? 0.6 };
  const id = ++anim, STEPS = 30, D = 1600;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  scene.innerHTML = th.draw({ ...(reduce ? to : from), ...rest });
  // Gouttes qui tombent dans la petite vue (relancees a chaque « J'ai bu »).
  peek.querySelectorAll(".sv-fx").forEach((x) => x.remove());
  if (!reduce) {
    const fx = document.createElement("div");
    fx.className = "sv-fx";
    fx.innerHTML = "<i></i><i></i><i></i>";
    scene.after(fx);
  }
  clearTimeout(peekTimer);
  peek.hidden = false;
  requestAnimationFrame(() => peek.classList.add("on"));
  peekTimer = setTimeout(hidePeek, D + 1700);
  if (reduce) return;
  const t0 = performance.now() + 300;
  let last = -1;
  const step = (now) => {
    if (id !== anim) return;
    const k = Math.min(1, Math.max(0, (now - t0) / D));
    const f = Math.round((1 - Math.pow(1 - k, 3)) * STEPS);
    const at = (key) => from[key] + ((to[key] - from[key]) * f) / STEPS;
    if (f !== last) { last = f; scene.innerHTML = th.draw({ eau: at("eau"), grow: at("grow"), ...rest }); }
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// Sommeil et stress : uniquement le bilan « Comment ca va ? » du jour.
// Sommeil : duree de la nuit, nuancee par la fatigue ressentie (points 0 a 9).
function scoreSommeil(b) {
  if (!b) return null;
  const nuit = [1, 0.66, 0.33, 0.05][b.sleep];
  return b.fatiguePts == null ? nuit : 0.6 * nuit + 0.4 * (1 - b.fatiguePts / 9);
}
const scoreStress = (b) => (b ? 1 - b.stressPts / 9 : null);
const level = (s) => (s == null ? "?" : s >= 0.67 ? "ok" : s >= 0.34 ? "mid" : "bad");
const SLEEP_T = ["Plus de 7 h", "6 à 7 h", "Moins de 6 h", "Moins de 5 h"];
const SLEEP_S = ["7 h+", "6-7 h", "< 6 h", "< 5 h"];
const STRESS_T = ["Faible", "Modéré", "Élevé"];

export function state() {
  const d = getDay();
  const sc = { eau: scoreEau(d), som: scoreSommeil(d.bilan), str: scoreStress(d.bilan) };
  return { d, sc, lv: { eau: level(sc.eau), som: level(sc.som), str: level(sc.str) } };
}

const themeId = () => (THEMES[getTheme()] ? getTheme() : "jardin");
const hm = (t) => { const x = new Date(t); return `${x.getHours()} h ${String(x.getMinutes()).padStart(2, "0")}`; };

function render() {
  const { d, sc, lv } = state();
  const th = THEMES[themeId()];
  // Le theme suit les scores en continu ; sans bilan : etat neutre.
  F("sv-scene").innerHTML = th.draw({ eau: sc.eau, som: sc.som ?? 0.6, str: sc.str ?? 0.6, grow: d.eau / GOAL });
  F("sv-theme-name").textContent = th.name;
  // Message : le point le plus faible d'abord, sinon bravo.
  const worst = ["eau", "som", "str"].filter((k) => lv[k] === "bad").sort((a, b) => sc[a] - sc[b])[0];
  F("sv-msg").textContent = worst ? th.msg[worst]
    : Object.values(lv).every((v) => v === "ok") ? th.msg.ok
    : !d.bilan ? "Faites votre bilan du jour."
    : "Pas mal ! Encore un petit effort pour être au top.";
  F("sv-act-souffle").hidden = worst !== "str";
  // Tuiles (lecture seule, sauf l'eau)
  const b = d.bilan;
  F("sv-t-eau").textContent = `Gourdes ${pct(d.eau)}`;
  F("sv-t-som").textContent = b ? SLEEP_T[b.sleep] : "—";
  F("sv-t-str").textContent = b ? STRESS_T[b.stress] : "—";
  ["eau", "som", "str"].forEach((k) => { F(`sv-l-${k}`).className = `sv-${lv[k] === "?" ? "none" : lv[k]}`; });
  F("sv-bilan-t").textContent = b
    ? `Sommeil et stress : bilan « Comment ça va ? » de ${hm(b.at)}.`
    : "Pas encore de bilan aujourd'hui.";
  F("sv-bilan-go").textContent = b ? "Refaire le bilan" : "Faire le bilan ›";
  F("sv-bilan-go").className = b ? "ghost" : "primary";
  // Eau
  const exp = expectedEau();
  F("sv-eau-n").textContent = pct(d.eau);
  const fill = (k, v) => Math.min(1, Math.max(0, v - k * PER) / PER);
  F("sv-gourde").innerHTML = [0, 1].map((k) => `<figure>${gourde(k, fill(k, d.eau), fill(k, exp), exp > 0 && exp < GOAL && k === (exp <= PER ? 0 : 1))}<figcaption>Gourde ${k + 1}<b>${Math.round(fill(k, d.eau) * 100)} %</b></figcaption></figure>`).join("");
  F("sv-gourde").setAttribute("aria-label", `Gourde 1 remplie à ${Math.round(fill(0, d.eau) * 100)} %, gourde 2 à ${Math.round(fill(1, d.eau) * 100)} %`);
  F("sv-eau-msg").textContent = d.eau >= GOAL ? "Les 2 gourdes sont remplies : bravo, continuez à boire selon votre soif."
    : d.eau >= exp ? "Vous êtes dans les temps."
    : "En dessous du trait rouge : buvez quelques gorgées pour rattraper.";
  F("sv-eau-minus").disabled = !d.eau;
  const now = new Date();
  const next = SLOTS.map(([id, h, m]) => ({ id, t: new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m) })).find((s) => s.t > now && !d.pops.includes(s.id));
  F("sv-next").textContent = next ? `Prochain rappel vers ${hm(next.t).replace(" h 00", " h")}.` : "Plus de rappel aujourd'hui : pensez-y tout seul !";
  // Semaine : barre d'eau + pastilles sommeil et stress.
  const J = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];
  F("sv-week").innerHTML = lastDays(7).map((x) => {
    const sl = level(scoreSommeil(x.bilan)), st = level(scoreStress(x.bilan));
    const cls = (l) => `sv-${l === "?" ? "none" : l}`;
    return `<div class="sv-day${dayKey(x.date) === dayKey() ? " today" : ""}">
      <small>${x.eau ? pct(x.eau).replace("\u00a0", "") : ""}</small><div class="sv-col"><i data-h="${Math.min(100, (x.eau / GOAL) * 100)}"></i></div>
      <span class="${cls(sl)}" title="Nuit : ${x.bilan ? SLEEP_T[x.bilan.sleep] : "pas de bilan"}">${x.bilan ? SLEEP_S[x.bilan.sleep] : "–"}</span>
      <span class="${cls(st)}" title="Stress : ${x.bilan ? STRESS_T[x.bilan.stress] : "pas de bilan"}">${x.bilan ? STRESS_T[x.bilan.stress].slice(0, 3) + "." : "–"}</span>
      <b>${J[x.date.getDay()]} ${x.date.getDate()}</b></div>`;
  }).join("");
  F("sv-week").querySelectorAll("[data-h]").forEach((el) => { el.style.height = `${el.dataset.h}%`; });
  // Choix du theme : apercus en pleine forme.
  F("sv-themes").innerHTML = Object.entries(THEMES).map(([id, t]) =>
    `<button class="sv-th" data-th="${id}" aria-pressed="${id === themeId()}">${t.draw({ eau: 1, som: 1, str: 1 })}<span>${t.name}</span></button>`).join("");
}

// ---------- Rappels « Pensez a boire » ----------
function checkReminder() {
  if (popupOff("eau") || !isLogged() || document.hidden || QUIET.has(view) || !F("hydro-pop").hidden) return;
  const d = getDay();
  const now = new Date();
  const due = SLOTS.filter(([id, h, m]) => !d.pops.includes(id) && now.getHours() * 60 + now.getMinutes() >= h * 60 + m);
  if (!due.length) return;
  due.forEach(([id]) => markPop(id)); // rattrapage : un seul rappel pour les creneaux passes
  // Inutile si l'agent vient de boire.
  if (d.drinks.length && Date.now() - d.drinks[d.drinks.length - 1] < 45 * 60000) return;
  track("hydro_reminder");
  hydroShow();
}

export function initSuivi() {
  onShow("hydro", render);
  onShow("*", (name) => { view = name; setTimeout(checkReminder, 2000); });
  document.addEventListener("journal", () => { if (!F("view-hydro").hidden) render(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(checkReminder, 1500); });
  setInterval(checkReminder, 60000);

  const drink = () => {
    const now = () => { const { d, sc } = state(); return { eau: sc.eau ?? 0, grow: Math.min(1, d.eau / GOAL) }; };
    const from = now();
    addDrink(); track("hydro_drank");
    growScene(from, now());
  };
  F("sv-eau-plus").addEventListener("click", drink);
  // « J'ai bu » de la popup : meme petite vue du personnage.
  F("hydro-drank").addEventListener("click", drink);
  F("sv-eau-minus").addEventListener("click", removeDrink);
  F("sv-bilan-go").addEventListener("click", () => show("quiz"));
  F("sv-themes").addEventListener("click", (e) => { const b = e.target.closest("[data-th]"); if (b) setTheme(b.dataset.th); F("sv-scene").scrollIntoView({ behavior: "smooth", block: "center" }); });
  F("sv-change").addEventListener("click", () => F("sv-themes").scrollIntoView({ behavior: "smooth", block: "center" }));
  F("sv-act-souffle").addEventListener("click", () => show("souffle"));
}
