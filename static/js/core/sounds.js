// Sons courts generes par le navigateur (Web Audio) : aucun fichier, aucune
// dependance. Goutte d'eau pour le rappel « Pensez a boire », cloche pour les
// autres popups, bips de l'eveil musculaire. Coupables dans Parametres.
// Volume modere et sons brefs : l'appli s'utilise a l'arret, jamais en conduite.
import { popupOff } from "./util.js";

let ctx = null;
function ac() {
  if (popupOff("son")) return null;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  } catch { return null; }
}

// Une note : frequence (ou glissement f -> f2), duree, volume, depart decale.
function tone(c, { f, f2 = f, at = 0, dur = 0.15, vol = 0.2, type = "sine" }) {
  const t = c.currentTime + at;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, t + dur * 0.6);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

// Trois gouttes qui tombent (glissement montant rapide).
export function soundWater() {
  const c = ac(); if (!c) return;
  [[500, 1400, 0], [650, 1700, 0.17], [420, 1200, 0.32]].forEach(([f, f2, at]) => tone(c, { f, f2, at, dur: 0.13, vol: 0.25 }));
}

// Cloche : fondamentale + partiels inharmoniques, longue resonance.
export function soundBell() {
  const c = ac(); if (!c) return;
  [[880, 0.18], [880 * 2.76, 0.06], [880 * 5.4, 0.03]].forEach(([f, vol]) => tone(c, { f, vol, dur: 1.4 }));
  [[1175, 0.12], [1175 * 2.76, 0.04]].forEach(([f, vol]) => tone(c, { f, vol, at: 0.18, dur: 1.2 }));
}

// Eveil musculaire.
export const soundTick = () => { const c = ac(); if (c) tone(c, { f: 660, dur: 0.12, vol: 0.2, type: "triangle" }); };
export const soundGo = () => { const c = ac(); if (c) tone(c, { f: 990, dur: 0.4, vol: 0.25, type: "triangle" }); };
export function soundStart() { // montee de trois notes : la routine commence
  const c = ac(); if (!c) return;
  [[523, 0], [659, 0.14], [784, 0.28]].forEach(([f, at]) => tone(c, { f, at, dur: 0.25, vol: 0.22, type: "triangle" }));
}
export function soundStop() { // fin d'un exercice : deux bips descendants
  const c = ac(); if (!c) return;
  [[784, 0], [523, 0.18]].forEach(([f, at]) => tone(c, { f, at, dur: 0.22, vol: 0.22, type: "triangle" }));
}
export function soundDone() { // fin de la seance
  const c = ac(); if (!c) return;
  [[523, 0], [659, 0.15], [784, 0.3], [1047, 0.45]].forEach(([f, at]) => tone(c, { f, at, dur: 0.5, vol: 0.2, type: "triangle" }));
}

// Debloque l'audio au premier geste (les navigateurs l'exigent) pour que le
// premier rappel, declenche par un minuteur, soit audible.
export function initSounds() {
  const unlock = () => { if (!popupOff("son")) ac(); };
  document.addEventListener("pointerdown", unlock, { once: true, capture: true });
}
