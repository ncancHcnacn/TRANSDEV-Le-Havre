// Eveil musculaire : programmes guides mains libres (video fond, radio, pauses).
import { track } from "../core/stats.js";
import { F, popupOff, safePos, likeFx } from "../core/util.js";
import { EXERCISES, PROGRAMS, REST } from "../core/data.js";
import { api, isLogged, isDemo } from "../core/auth.js";
import { show, onShow } from "../core/nav.js";
import { selectedRadio, accRadio, reportRadio } from "./radios.js";
import { hydroShow } from "./hydro.js";
import { soundStart, soundStop, soundTick, soundGo, soundDone } from "../core/sounds.js";

let SZ = null;
const audio = new Audio();
audio.preload = "none";
let wakeLock = null;
let currentVUrl = null;

async function lockScreen(on) {
  try {
    if (on && "wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
    else if (wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* ignore */ }
}

function seanceStart() {
  const { url, name } = selectedRadio();
  F("seance-setup").hidden = true;
  F("seance-player").hidden = false;
  F("p-end").hidden = true;
  F("p-paused").hidden = true;
  F("p-next").hidden = true;
  const prog = PROGRAMS[(document.querySelector('input[name="prog"]:checked') || {}).value] || PROGRAMS.standard;
  const steps = prog.steps.map((k) => ({ ...EXERCISES.find((e) => e.key === k), dur: prog.dur }));
  const total = steps.reduce((a, e) => a + e.dur, 0) + REST * (steps.length - 1);
  const now = performance.now();
  track("seance_start", prog.key || (document.querySelector('input[name="prog"]:checked') || {}).value);
  SZ = { i: 0, phase: "work", phaseEnd: now + steps[0].dur * 1000, endAll: now + total * 1000, total, steps, paused: false, pauseAt: 0, timer: null, radio: url, radioName: name, accFrom: now };
  setStep(0);
  soundStart();
  if (url) { audio.src = url; audio.play().catch(() => {}); }
  lockScreen(true);
  SZ.timer = setInterval(seanceTick, 250);
}

async function setStep(i) {
  const e = SZ.steps[i];
  F("seance-player").className = "player " + e.cls;
  F("p-count").textContent = `Exercice ${i + 1}/${SZ.steps.length}`;
  F("p-name").textContent = e.name;
  F("p-hint").textContent = e.hint;
  F("p-timer").textContent = e.dur;
  const vid = F("p-video");
  vid.pause();
  vid.removeAttribute("src");
  vid.hidden = true;
  if (currentVUrl) { URL.revokeObjectURL(currentVUrl); currentVUrl = null; }
  let pick = null;
  const run = SZ;
  // Videos de demo : bibliotheque serveur, uniquement connecte et en ligne.
  if (isLogged()) try {
    const r = await api(`/api/videos?exercise=${encodeURIComponent(e.key)}`);
    if (r.ok) {
      const list = await r.json();
      if (list.length) pick = list[Math.floor(Math.random() * list.length)];
    }
  } catch { /* pas de video */ }
  if (!SZ || SZ !== run) return; // seance arretee pendant le chargement
  SZ.videoId = pick ? pick.id : null;
  if (pick) {
    try {
      const rr = await api(`/api/videos/${encodeURIComponent(pick.id)}`);
      if (!rr.ok) throw new Error("novid");
      const blob = await rr.blob();
      if (SZ !== run || SZ.i !== i) return;
      currentVUrl = URL.createObjectURL(blob);
      vid.src = currentVUrl;
      vid.style.objectPosition = safePos(pick.pos);
      vid.hidden = false;
      vid.play().catch(() => {});
    } catch { if (SZ) SZ.videoId = null; }
  }
  if (!SZ) return;
  F("p-novideo").hidden = !!SZ.videoId;
  updateSeanceLike();
}

function seanceTick() {
  if (!SZ || SZ.paused) return;
  const now = performance.now();
  const remain = Math.max(0, Math.ceil((SZ.phaseEnd - now) / 1000));
  if (SZ.phase === "work") F("p-timer").textContent = remain;
  else F("p-next-count").textContent = remain;
  // 3, 2, 1 avant l'exercice suivant.
  if (SZ.phase === "rest" && remain !== SZ.lastBeep && remain >= 1 && remain <= 3) soundTick();
  SZ.lastBeep = remain;
  const totalMs = SZ.total * 1000;
  F("p-bar").style.width = (100 * Math.min(totalMs, totalMs - (SZ.endAll - now)) / totalMs) + "%";
  if (now >= SZ.phaseEnd) seanceNext();
}

function seanceNext() {
  if (SZ.phase === "work") {
    if (SZ.i >= SZ.steps.length - 1) return seanceEnd();
    soundStop();
    SZ.phase = "rest";
    SZ.phaseEnd = performance.now() + REST * 1000;
    const nx = SZ.steps[SZ.i + 1];
    F("p-next-name").textContent = nx.name;
    F("p-next-hint").textContent = nx.hint;
    F("p-next-count").textContent = REST;
    F("p-dots").innerHTML = "";
    SZ.steps.forEach((_, k) => {
      const d = document.createElement("i");
      if (k <= SZ.i) d.classList.add("on");
      F("p-dots").appendChild(d);
    });
    F("p-video").pause();
    F("seance-player").classList.add("resting");
    F("p-next").hidden = false;
  } else {
    F("p-next").hidden = true;
    F("seance-player").classList.remove("resting");
    SZ.i++;
    soundGo();
    setStep(SZ.i);
    SZ.phase = "work";
    SZ.phaseEnd = performance.now() + SZ.steps[SZ.i].dur * 1000;
  }
}

function seancePauseToggle() {
  if (!SZ || !F("p-end").hidden) return;
  if (!SZ.paused) accRadio(SZ);
  SZ.paused = !SZ.paused;
  if (SZ.paused) {
    SZ.pauseAt = performance.now();
    audio.pause();
    F("p-video").pause();
    F("p-paused").hidden = false;
  } else {
    const d = performance.now() - SZ.pauseAt;
    SZ.phaseEnd += d;
    SZ.endAll += d;
    SZ.accFrom = performance.now();
    if (SZ.radio) audio.play().catch(() => {});
    if (!F("p-video").hidden) F("p-video").play().catch(() => {});
    F("p-paused").hidden = true;
  }
}

function seanceStop(toView) {
  if (SZ) clearInterval(SZ.timer);
  accRadio(SZ);
  reportRadio(SZ);
  SZ = null;
  audio.pause();
  F("p-video").pause();
  lockScreen(false);
  F("seance-player").hidden = true;
  F("p-end").hidden = true;
  F("p-paused").hidden = true;
  F("p-next").hidden = true;
  F("seance-setup").hidden = false;
  if (toView) show(toView);
}

function seanceEnd() {
  clearInterval(SZ.timer);
  accRadio(SZ);
  reportRadio(SZ);
  audio.pause();
  F("p-video").pause();
  lockScreen(false);
  F("p-next").hidden = true;
  F("p-paused").hidden = true;
  F("p-end").hidden = false;
  soundDone();
  track("seance_done");
  F("p-bar").style.width = "100%";
  SZ = null;
  setTimeout(() => { if (F("hydro-pop").hidden && !popupOff("eau")) hydroShow(); }, 1500);
}

async function updateSeanceLike() {
  const btn = F("seance-like");
  if (!SZ || !SZ.videoId) { btn.hidden = true; return; }
  btn.hidden = false;
  try {
    const r = await api(`/api/videos/${encodeURIComponent(SZ.videoId)}/like`);
    if (!r.ok) { btn.hidden = true; return; }
    const s = await r.json();
    btn.textContent = `${s.liked ? "Aimé" : "J'aime"} · ${s.count}`;
    btn.classList.toggle("liked", s.liked);
  } catch { btn.hidden = true; }
}

export function initSeance() {
  F("seance-start").addEventListener("click", seanceStart);
  F("seance-like").addEventListener("click", async (e) => {
    e.stopPropagation();
    if (!SZ || !SZ.videoId) return;
    try {
      const r = await api(`/api/videos/${encodeURIComponent(SZ.videoId)}/like`, { method: "POST" });
      if (r.status === 401) return show("auth");
      const s = await r.json();
      F("seance-like").textContent = `${s.liked ? "Aimé" : "J'aime"} · ${s.count}`;
      F("seance-like").classList.toggle("liked", s.liked);
      likeFx(F("seance-like"), s.liked);
    } catch { /* ignore */ }
  });
  F("seance-player").addEventListener("click", seancePauseToggle);
  F("seance-quit").addEventListener("click", (e) => { e.stopPropagation(); seanceStop("sante"); });
  // Quitter l'ecran (bouton Retour du telephone ou du navigateur) arrete la seance.
  onShow("*", (name) => { if (name !== "seance" && (SZ || !F("seance-player").hidden)) seanceStop(null); });
  document.querySelectorAll("[data-quit]").forEach((b) =>
    b.addEventListener("click", (e) => { e.stopPropagation(); seanceStop("sante"); })
  );
  F("p-retry").addEventListener("click", (e) => { e.stopPropagation(); F("p-end").hidden = true; seanceStart(); });
  F("p-back").addEventListener("click", (e) => { e.stopPropagation(); seanceStop("sante"); });
  // Mode demo / dev : « Passer » saute l'exercice ou la pause en cours.
  isDemo().then((on) => document.querySelectorAll("[data-skip]").forEach((b) => {
    b.hidden = !on;
    b.addEventListener("click", (e) => { e.stopPropagation(); if (SZ && !SZ.paused) seanceSkip(); });
  }));
}

function seanceSkip() {
  const left = SZ.phaseEnd - performance.now();
  if (left <= 0) return;
  SZ.endAll -= left; // la barre de progression reste juste
  SZ.total -= left / 1000;
  seanceNext();
}
