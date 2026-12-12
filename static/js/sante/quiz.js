// "Comment ca va ?" : bilan express (fatigue, stress, tensions) et conseil adapte.
// Les reponses restent sur ce telephone : seul le fait d'avoir fait un bilan est
// compte anonymement (objectifs d'equipe), jamais les reponses.
import { F, esc, applyWidths } from "../core/util.js";
import { show, onShow } from "../core/nav.js";
import { track } from "../core/stats.js";
import { setBilan } from "./journal.js";

const LAST = "monespace-quiz-last";
const Q = [
  { d: "fatigue", q: "Cette nuit, j'ai dormi…", a: ["Plus de 7 h, bien", "Entre 6 et 7 h", "Moins de 6 h, ou mal", "Moins de 5 h"] },
  { d: "fatigue", q: "En ce moment, mes paupières sont lourdes ou je bâille", a: ["Pas du tout", "Un peu", "Souvent", "Je lutte pour rester éveillé·e"], alert: 3 },
  { d: "fatigue", q: "Mon niveau d'énergie", a: ["En forme", "Correct", "Bas", "Vidé·e"] },
  { d: "stress", q: "Je me sens tendu·e, sous pression", a: ["Pas du tout", "Un peu", "Assez", "Beaucoup"] },
  { d: "stress", q: "Je m'agace facilement (circulation, voyageurs…)", a: ["Pas du tout", "Un peu", "Assez", "Beaucoup"] },
  { d: "stress", q: "Des pensées tournent en boucle (travail ou perso)", a: ["Pas du tout", "Un peu", "Assez", "Beaucoup"] },
  { d: "corps", q: "Douleurs ou raideurs (nuque, dos, épaules)", a: ["Aucune", "Légères", "Gênantes", "Fortes"] },
];
const DIMS = { fatigue: "Fatigue", stress: "Stress", corps: "Tensions physiques" };
const MAX = { fatigue: 9, stress: 9, corps: 3 };

let answers = [], step = 0;

function level(d, v) {
  const r = v / MAX[d];
  return r >= 0.6 ? 2 : r >= 0.3 ? 1 : 0;
}
const LVL = ["Faible", "Modéré", "Élevé"];

function renderQuestion() {
  const q = Q[step];
  F("quiz-body").innerHTML = `<p class="quiz-step">Question ${step + 1} sur ${Q.length}</p>
    <div class="quiz-prog"><i data-w="${(step / Q.length) * 100}"></i></div>
    <h2 class="quiz-q">${esc(q.q)}</h2>
    <div class="quiz-a">${q.a.map((t, i) => `<button data-v="${i}"${answers[step] === i ? ' class="on"' : ""}>${esc(t)}</button>`).join("")}</div>
    ${step ? '<button class="quiz-prev ghost">‹ Question précédente</button>' : ""}`;
  applyWidths(F("quiz-body"));
  F("quiz-body").querySelectorAll(".quiz-a button").forEach((b) => b.addEventListener("click", () => {
    answers[step] = Number(b.dataset.v);
    step++;
    step < Q.length ? renderQuestion() : renderResult();
  }));
  F("quiz-body").querySelector(".quiz-prev")?.addEventListener("click", () => { step--; renderQuestion(); });
}

// Exercices proposes selon la dimension dominante.
const ADVICE = {
  stress: {
    title: "Respiration 4-6 : 1 minute pour faire redescendre la pression",
    text: "Inspirez 4 secondes par le nez, expirez 6 secondes par la bouche, épaules relâchées. Une expiration plus longue que l'inspiration calme le rythme cardiaque.",
    breath: true,
  },
  fatigue: {
    title: "Réveil express (2 min, à l'arrêt)",
    steps: ["Levez-vous et marchez quelques pas, ou ouvrez la fenêtre.", "Buvez un grand verre d'eau.", "Faites 10 rotations lentes des épaules et 10 de la tête.", "Fixez un point au loin 20 secondes pour reposer vos yeux."],
    text: "À la prochaine coupure, une sieste de 10 à 20 minutes (pas plus) est le meilleur remède. Le café met environ 20 minutes à agir.",
    seance: true,
  },
  corps: {
    title: "Étirements nuque et épaules (1 min, assis)",
    steps: ["Inclinez l'oreille droite vers l'épaule, 10 secondes, puis à gauche.", "Rentrez le menton (double menton), 5 secondes, 5 fois.", "Haussez les épaules vers les oreilles, relâchez d'un coup, 5 fois.", "Mains sur le volant, poussez le dos contre le siège, grandissez-vous."],
    text: "Vérifiez aussi le réglage de votre siège : dos bien en appui, bras légèrement fléchis.",
    seance: true,
  },
  ok: {
    title: "Tout va bien : continuez comme ça",
    text: "Pensez à boire régulièrement et à profiter de vos pauses pour vous lever et marcher un peu.",
  },
};

function renderResult() {
  const score = { fatigue: 0, stress: 0, corps: 0 };
  Q.forEach((q, i) => { score[q.d] += answers[i]; });
  const lv = Object.fromEntries(Object.keys(score).map((d) => [d, level(d, score[d])]));
  const alert = Q.some((q, i) => q.alert !== undefined && answers[i] >= q.alert);
  // Dimension prioritaire : niveau le plus haut, puis fatigue > stress > corps.
  const top = ["fatigue", "stress", "corps"].reduce((a, d) => (lv[d] > lv[a] ? d : a), "fatigue");
  const key = lv[top] === 0 ? "ok" : top;
  const second = ["fatigue", "stress", "corps"].find((d) => d !== top && lv[d] >= 1);
  const adv = ADVICE[key];
  // Resultat inquietant : somnolence, ou fatigue / stress / douleurs au plus haut.
  const worry = alert || Object.values(lv).some((l) => l === 2);
  const worst = Object.keys(DIMS).filter((d) => lv[d] === 2).map((d) => DIMS[d].toLowerCase());
  track("quiz_done");
  try { localStorage.setItem(LAST, JSON.stringify({ at: Date.now(), lv })); } catch { /* quota */ }
  setBilan({ sleep: answers[0], fatigue: lv.fatigue, fatiguePts: score.fatigue, stress: lv.stress, stressPts: score.stress }); // pour Mon suivi

  const bars = Object.keys(DIMS).map((d) => `<div class="qr-dim qr-l${lv[d]}"><span>${DIMS[d]}</span><div class="qr-bar"><i data-w="${Math.max(6, (score[d] / MAX[d]) * 100)}"></i></div><b>${LVL[lv[d]]}</b></div>`).join("");
  F("quiz-body").innerHTML = `
    ${alert ? `<div class="qr-alert"><strong>Vous luttez contre le sommeil.</strong> Ne prenez pas ou ne reprenez pas le volant dans cet état : prévenez le PCC ou votre responsable. Une sieste de 15 minutes peut suffire.</div>` : ""}
    ${worry ? `<section class="qr-nurse">
      <h3>Parlez-en à l'infirmière</h3>
      <p>${worst.length ? `Vos réponses montrent ${worst.length > 1 ? "des signes importants de " + worst.slice(0, -1).join(", de ") + " et de " + worst[worst.length - 1] : "un niveau élevé de " + worst[0]}.` : "Vos réponses montrent une somnolence importante."} Vous n'avez pas à gérer ça seul : l'infirmière peut vous écouter et vous conseiller, en toute confidentialité (secret médical).</p>
      <a class="qr-call" data-phone="infirmerie"><i class="pi pi-medical" aria-hidden="true"></i><span>Appeler l'infirmière<small data-num></small></span></a>
      <button class="ghost" data-go="chat">Lui écrire (messagerie chiffrée) ›</button>
    </section>` : ""}
    <h2>Votre état du moment</h2>
    <div class="qr-dims">${bars}</div>
    <section class="qr-adv">
      <small>Conseil pour maintenant</small>
      <h3>${esc(adv.title)}</h3>
      ${adv.steps ? `<ol>${adv.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
      <p>${esc(adv.text)}</p>
      ${adv.breath ? '<button class="primary" data-go="souffle">Lancer l\'exercice de respiration ›</button>' : ""}
      ${adv.seance ? '<button class="ghost" data-go="seance">Ouvrir l\'éveil musculaire guidé ›</button>' : ""}
    </section>
    ${second ? `<p class="qr-also">À surveiller aussi : <strong>${DIMS[second].toLowerCase()}</strong>. ${esc(second === "stress" ? "Quelques respirations lentes pendant la pause aident." : second === "fatigue" ? "Couchez-vous plus tôt si votre roulement le permet." : "Levez-vous et étirez-vous à chaque terminus.")}</p>` : ""}
    ${!worry && Object.values(lv).some((l) => l === 1) ? '<button class="talk-mini" data-go="chat">Ça dure ? Parlez-en à l\'infirmière ou à la prévention ›</button>' : ""}
    <p class="hint">Ce bilan n'est pas un diagnostic. Vos réponses restent sur ce téléphone.</p>
    <button class="ghost" data-go="hydro">Voir Mon suivi : votre thème est à jour ›</button>
    <button id="quiz-again" class="ghost">Refaire le bilan</button>`;
  applyWidths(F("quiz-body"));
  F("quiz-body").querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => show(b.dataset.go)));
  F("quiz-again").addEventListener("click", start);
  window.scrollTo(0, 0);
}

function start() {
  answers = []; step = 0;
  renderQuestion();
}

function lastLabel() {
  try {
    const l = JSON.parse(localStorage.getItem(LAST));
    if (!l) return "1 minute pour faire le point";
    const d = new Date(l.at);
    const today = new Date().toDateString() === d.toDateString();
    return `Dernier bilan : ${today ? "aujourd'hui" : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`;
  } catch { return "1 minute pour faire le point"; }
}

export function initQuiz() {
  onShow("quiz", start);
  onShow("sante", () => { F("quiz-last").textContent = lastLabel(); });
}
