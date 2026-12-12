// Respiration guidee, entierement automatique : une plume monte pendant
// l'inspiration (4 s) et redescend pendant l'expiration (6 s), pendant 2 min.
// Il suffit de la suivre du regard et de respirer avec elle.
// Rien n'est envoye au serveur, sauf le compteur anonyme "exercice termine".
import { F } from "../core/util.js";
import { onShow } from "../core/nav.js";
import { track } from "../core/stats.js";

const IN = 4, OUT = 6, CYCLE = IN + OUT;
const CYCLES = 12; // 2 minutes
const READY = 3;   // secondes avant le premier souffle
const AMP = 1;     // part du trajet disponible utilisee (1 = tout)

let run = null;
const ease = (x) => (1 - Math.cos(Math.PI * x)) / 2;

// Hauteur de la plume (0 = bas, 1 = haut), phase et secondes restantes.
function at(t) {
  const x = ((t % CYCLE) + CYCLE) % CYCLE;
  if (x < IN) return { h: ease(x / IN), kind: "in", left: Math.ceil(IN - x) };
  return { h: 1 - ease((x - IN) / OUT), kind: "out", left: Math.ceil(CYCLE - x) };
}

function place(h, t) {
  const sky = F("sf-sky").clientHeight;
  // Grande amplitude : du bas au haut du ciel (sans sortir du cadre), avec une
  // derive laterale et un balancement, comme une plume portee par l'air.
  const range = Math.max(40, (sky - F("sf-plume").offsetHeight) / 2 - 8);
  const y = (0.5 - h) * 2 * range * AMP + Math.sin(t * 2.7) * 3;
  const x = Math.sin(t * 0.7) * 26 + Math.sin(t * 1.9) * 6;
  const rot = -6 + Math.sin(t * 1.1) * 9 + (0.5 - h) * 8;
  F("sf-frame").style.transform = `translate(${x}px, ${y}px)`;
  F("sf-plume").style.transform = `rotate(${rot}deg)`;
  F("sf-halo").style.transform = `scale(${0.8 + h * 0.6})`;
  F("sf-halo").style.opacity = String(0.35 + h * 0.55);
}

// Petites etincelles qui montent lentement (decor).
function sparkles() {
  const sky = F("sf-sky");
  if (sky.querySelector(".sf-spark")) return;
  for (let i = 0; i < 14; i++) {
    const s = document.createElement("i");
    s.className = "sf-spark";
    s.style.left = `${5 + Math.random() * 90}%`;
    s.style.animationDuration = `${7 + Math.random() * 8}s`;
    s.style.animationDelay = `${-Math.random() * 15}s`;
    s.style.setProperty("--s", String(0.5 + Math.random()));
    sky.appendChild(s);
  }
}

function frame(now) {
  if (!run) return;
  const t = (now - run.start) / 1000;
  if (t < 0) {
    F("sf-phase").textContent = `On commence dans ${Math.ceil(-t)}…`;
    place(0, now / 1000);
  } else if (t >= CYCLES * CYCLE) {
    return finish();
  } else {
    const p = at(t);
    if (p.kind !== run.kind) {
      run.kind = p.kind;
      if (navigator.vibrate) navigator.vibrate(15); // repere sans regarder
    }
    F("sf-phase").textContent = `${p.kind === "in" ? "Inspirez" : "Expirez"} · ${p.left}`;
    F("sf-prog").style.width = `${(t / (CYCLES * CYCLE)) * 100}%`;
    place(p.h, t);
  }
  run.raf = requestAnimationFrame(frame);
}

// Au repos : la plume flotte doucement.
function idle(now) {
  if (run) return;
  const t = now / 1000;
  place(0.5 + Math.sin(t * 0.8) * 0.08, t);
  idleRaf = requestAnimationFrame(idle);
}
let idleRaf = null;

function start() {
  stop();
  cancelAnimationFrame(idleRaf);
  run = { start: performance.now() + READY * 1000, kind: "" };
  F("sf-stage").classList.add("on");
  F("sf-go").textContent = "Arrêter";
  F("sf-help").textContent = "Suivez la plume des yeux. Inspirez par le nez, expirez lentement par la bouche.";
  F("sf-prog").style.width = "0%";
  run.raf = requestAnimationFrame(frame);
}

function stop() {
  if (run?.raf) cancelAnimationFrame(run.raf);
  run = null;
  F("sf-stage").classList.remove("on");
}

function finish() {
  stop();
  track("breath_done");
  F("sf-phase").textContent = "Bien joué";
  F("sf-help").textContent = "Prenez quelques secondes avant de reprendre : relâchez les épaules, desserrez la mâchoire.";
  F("sf-go").textContent = "Recommencer";
  F("sf-prog").style.width = "100%";
  idleRaf = requestAnimationFrame(idle);
}

function reset() {
  stop();
  F("sf-phase").textContent = "Respirez avec la plume";
  F("sf-help").textContent = "Inspirez quand la plume monte, expirez quand elle descend. 2 minutes.";
  F("sf-go").textContent = "Commencer";
  F("sf-prog").style.width = "0%";
  cancelAnimationFrame(idleRaf);
  idleRaf = requestAnimationFrame(idle);
}

export function initSouffle() {
  onShow("souffle", () => { sparkles(); reset(); });
  onShow("*", (name) => { if (name !== "souffle") { stop(); cancelAnimationFrame(idleRaf); } });
  F("sf-go").addEventListener("click", () => (run ? reset() : start()));
  // Ecran masque (appel, verrouillage) : on arrete proprement.
  document.addEventListener("visibilitychange", () => { if (document.hidden && run) reset(); });
}
