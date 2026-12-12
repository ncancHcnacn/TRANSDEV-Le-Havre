// Quiz des guides (par guide ou general, meilleur score garde sur le telephone).
import { track } from "../../core/stats.js";
import { F, replay } from "../../core/util.js";
import { getGuides } from "../../core/store.js";
import { show } from "../../core/nav.js";
import { S, pane } from "./index.js";

const QUIZ_KEY = "monespace-quiz-best";

export const MIX = 10; // questions du quiz general

export const bestGet = () => { try { return JSON.parse(localStorage.getItem(QUIZ_KEY) || "{}"); } catch { return {}; } };

function bestSet(id, score, total) {
  try {
    const b = bestGet();
    if (!b[id] || score / total >= b[id][0] / b[id][1]) b[id] = [score, total];
    localStorage.setItem(QUIZ_KEY, JSON.stringify(b));
  } catch { /* quota */ }
}

// ---------- Quiz ----------
const shuffle = (l) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// Les reponses sont melangees a chaque fois : la bonne n'est jamais au meme endroit.
export function startQuiz(id, title, questions) {
  S.Q = { id, title, i: 0, score: 0, items: questions.map((x) => {
    const a = shuffle(x.a.map((t, k) => ({ t, ok: k === x.ok })));
    return { q: x.q, a, from: x.from };
  }) };
  F("guide-title").textContent = title;
  renderQuestion();
  pane("g-quiz");
}

export function startGuideQuiz() { startQuiz(S.G.guide.id, S.G.guide.name, S.G.guide.quiz); }

export function startMixQuiz() {
  const all = getGuides().flatMap((g) => g.quiz.map((x) => ({ ...x, from: g.name })));
  if (!all.length) return;
  S.G = null;
  startQuiz("mix", "Quiz", shuffle(all).slice(0, MIX));
  show("guide");
}

function renderQuestion() {
  const it = S.Q.items[S.Q.i];
  F("gq-count").textContent = `Question ${S.Q.i + 1} sur ${S.Q.items.length}${it.from ? ` · ${it.from}` : ""}`;
  F("gq-bar").style.width = `${(S.Q.i / S.Q.items.length) * 100}%`;
  F("gq-q").textContent = it.q;
  F("gq-feedback").textContent = "";
  F("gq-feedback").className = "gq-feedback";
  F("gq-next").hidden = true;
  const box = F("gq-answers");
  box.innerHTML = "";
  it.a.forEach((ans) => {
    const b = document.createElement("button");
    b.className = "gq-a";
    b.textContent = ans.t;
    b.addEventListener("click", () => answer(b, ans));
    box.appendChild(b);
  });
}

function answer(btn, ans) {
  const box = F("gq-answers");
  box.querySelectorAll("button").forEach((b, k) => {
    b.disabled = true;
    if (S.Q.items[S.Q.i].a[k].ok) b.classList.add("ok");
  });
  if (ans.ok) { S.Q.score++; replay(btn, "fx-yes"); }
  else { btn.classList.add("ko"); replay(btn, "fx-no"); }
  const fb = F("gq-feedback");
  fb.textContent = ans.ok ? "Bonne réponse !" : `Pas tout à fait. La bonne réponse : ${S.Q.items[S.Q.i].a.find((a) => a.ok).t}`;
  fb.className = "gq-feedback " + (ans.ok ? "ok" : "ko");
  F("gq-next").textContent = S.Q.i === S.Q.items.length - 1 ? "Voir mon score" : "Question suivante";
  F("gq-next").hidden = false;
  F("gq-next").focus();
}

export function nextQuestion() {
  if (++S.Q.i < S.Q.items.length) return renderQuestion();
  const n = S.Q.items.length, sc = S.Q.score;
  bestSet(S.Q.id, sc, n);
  track("guide_quiz", S.Q.id);
  F("gq-score").textContent = `${sc} / ${n}`;
  F("gq-score-text").textContent = sc === n ? "Parfait, tout est bon !"
    : sc / n >= 0.6 ? "Bien joué ! Revoyez les points manqués pour être au top."
    : "Pensez à revoir le manuel, puis retentez le quiz.";
  F("gq-review").hidden = S.Q.id === "mix" || sc === n;
  pane("g-score");
}
