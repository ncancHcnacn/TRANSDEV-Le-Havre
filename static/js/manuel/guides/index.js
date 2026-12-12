// Manuel : trois categories, recherche, tri, lecture des guides (texte
// pas-a-pas et/ou video : au choix si les deux existent), quiz, et edition
// des guides par le staff (panel admin).
import { track } from "../../core/stats.js";
import { F, esc, showToast, picto } from "../../core/util.js";
import { SORT_KEY } from "../../core/data.js";
import { getGuides, doneGet, markGuideDone, syncGuides, mediaUrl, deleteGuide, resetGuides, uploadGuideMedia } from "../../core/store.js";
import { show, onShow } from "../../core/nav.js";
import { isLogged } from "../../core/auth.js";
import { E, openEditor, renderAdmin, renderKind, renderQuiz, renderSteps, renderVideoPv, saveEditor } from "./admin.js";
import { MIX, bestGet, nextQuestion, startGuideQuiz, startMixQuiz, startQuiz } from "./quiz.js";

// Etat partage du Manuel : guide ouvert, quiz en cours.
export const S = {
  G: null, // guide ouvert
  Q: null, // quiz en cours
};

const PH_CLS = ["s1", "s2", "s3", "s4", "s5", "s6"];

const phCls = (g) => PH_CLS[[...g.id].reduce((a, c) => a + c.charCodeAt(0), 0) % PH_CLS.length];

export const hasText = (g) => g.steps.length > 0;

export const hasVideo = (g) => !!g.video;

export const CATS = { technique: "Technique", pratique: "Bonnes pratiques", admin: "Administratif" };

export function formats(g) {
  const f = [];
  if (hasVideo(g)) f.push("Vidéo");
  if (hasText(g)) f.push(`Texte · ${g.steps.length} étapes`);
  return f.join(" + ");
}

function fmtAgo(ts) {
  if (!ts) return "Jamais vu";
  const m = Math.floor((Date.now() - ts) / 60000);
  if (m < 1) return "Vu à l'instant";
  if (m < 60) return `Vu il y a ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `Vu il y a ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `Vu il y a ${d} j`;
  if (d < 30) return `Vu il y a ${Math.floor(d / 7)} sem.`;
  return `Vu il y a ${Math.floor(d / 30)} mois`;
}

let guideSort = "alpha";

export let guideCat = "technique";

try { guideSort = localStorage.getItem(SORT_KEY) || "alpha"; } catch { /* ignore */ }

const norm = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const matches = (g, q) => !q || [g.name, g.text, CATS[g.cat], ...g.steps.map((s) => s.t), ...g.quiz.map((x) => x.q)].some((v) => norm(v).includes(q));

export function guideRow(g, sub) {
  const b = document.createElement("button");
  b.className = "guide-btn";
  b.innerHTML = `<span class="g-ico">${picto(g.icon)}</span><span class="g-txt">${esc(g.name)}<small>${esc(sub)}</small></span><span class="chev">›</span>`;
  return b;
}

function renderGuides() {
  // La recherche porte sur toutes les categories ; sinon, celle de l'onglet.
  const q = norm(F("guide-search").value.trim());
  const done = doneGet(), best = bestGet();
  document.querySelectorAll("#guide-cats [data-cat]").forEach((b) => b.setAttribute("aria-selected", String(!q && b.dataset.cat === guideCat)));
  const list = getGuides().filter((g) => (q ? matches(g, q) : (g.cat || "technique") === guideCat));
  if (guideSort === "old") list.sort((a, b) => (done[a.id] || 0) - (done[b.id] || 0));
  else list.sort((a, b) => a.name.localeCompare(b.name, "fr"));
  F("guide-sort").textContent = guideSort === "alpha" ? "Trier : A à Z" : "Trier : ancienneté";
  const box = F("guide-list");
  box.innerHTML = "";
  const nq = getGuides().reduce((a, g) => a + g.quiz.length, 0);
  F("guide-quiz-all").hidden = !nq;
  F("guide-quiz-sub").textContent = `${Math.min(MIX, nq)} questions tirées de tous les manuels`;
  if (!list.length) { box.innerHTML = `<p>${q ? "Aucun manuel trouvé." : "Aucun manuel dans cette catégorie pour l'instant."}</p>`; return; }
  list.forEach((g) => {
    const b2 = best[g.id];
    const quiz = g.quiz.length ? ` · Quiz${b2 ? ` ${b2[0]}/${b2[1]}` : ""}` : "";
    const b = guideRow(g, `${q ? CATS[g.cat] + " · " : ""}${formats(g)}${quiz} · ${fmtAgo(done[g.id])}`);
    b.addEventListener("click", () => openGuide(g.id));
    box.appendChild(b);
  });
}

function guideRandom() {
  const done = doneGet();
  const sorted = [...getGuides()].sort((a, b) => (done[a.id] || 0) - (done[b.id] || 0));
  if (!sorted.length) return;
  const never = sorted.filter((g) => !done[g.id]);
  const pool = never.length ? never : sorted.slice(0, Math.min(3, sorted.length));
  openGuide(pool[Math.floor(Math.random() * pool.length)].id);
}

const PANES = ["g-choice", "g-steps-box", "g-nav", "g-video-box", "g-end", "g-quiz", "g-score"];

export function pane(...on) { PANES.forEach((id) => { F(id).hidden = !on.includes(id); }); }

export function openGuide(id) {
  const g = getGuides().find((x) => x.id === id);
  if (!g) return;
  S.G = { guide: g, step: 0 };
  track("guide_open", g.id);
  F("guide-title").textContent = g.name;
  if (hasText(g) && hasVideo(g)) {
    F("g-pick-text-sub").textContent = `Pas à pas · ${g.steps.length} étapes`;
    F("g-pick-quiz").hidden = !g.quiz.length;
    pane("g-choice");
  } else if (hasVideo(g)) playVideo();
  else readText();
  show("guide");
}

function playVideo() {
  const g = S.G.guide;
  F("g-video").src = mediaUrl(g.video);
  F("g-video-off").hidden = navigator.onLine;
  F("g-video-text").textContent = g.text || "";
  pane("g-video-box");
}

function readText() {
  S.G.step = 0;
  renderStep();
  pane("g-steps-box", "g-nav");
}

function stopVideo() {
  const v = F("g-video");
  if (v.src) { v.pause(); v.removeAttribute("src"); v.load(); }
}

function backToList() {
  stopVideo();
  renderGuides();
  show("manuel");
}

function finishGuide() {
  stopVideo();
  markGuideDone(S.G.guide.id);
  track("guide_done", S.G.guide.id);
  if (!S.G.guide.quiz.length) {
    backToList();
    showToast(`${S.G.guide.name} : validé !`);
    return;
  }
  F("g-end-text").textContent = `Vérifiez que tout est bien retenu : ${S.G.guide.quiz.length} question${S.G.guide.quiz.length > 1 ? "s" : ""}.`;
  pane("g-end");
}

function renderStep() {
  const s = S.G.guide.steps[S.G.step];
  F("g-step-text").textContent = s.t;
  const img = F("g-step-img"), ph = F("g-step-ph");
  const url = mediaUrl(s.img);
  if (url) { img.src = url; img.hidden = false; ph.hidden = true; }
  else { img.hidden = true; ph.hidden = false; ph.innerHTML = picto(S.G.guide.icon, "pi-lg"); ph.className = "g-ph " + phCls(S.G.guide); }
  F("g-count").textContent = `${S.G.step + 1}/${S.G.guide.steps.length}`;
  F("g-prev").disabled = S.G.step === 0;
  F("g-next").textContent = S.G.step === S.G.guide.steps.length - 1 ? "OK" : "›";
}

export function initGuides() {
  onShow("manuel", () => { renderGuides(); if (isLogged()) syncGuides().then(renderGuides); });
  onShow("gadmin", () => { renderAdmin(); syncGuides().then(renderAdmin); });
  F("g-prev").addEventListener("click", () => { if (S.G.step > 0) { S.G.step--; renderStep(); } });
  F("g-next").addEventListener("click", () => {
    if (S.G.step < S.G.guide.steps.length - 1) { S.G.step++; renderStep(); } else finishGuide();
  });
  F("g-video-done").addEventListener("click", finishGuide);
  F("g-pick-video").addEventListener("click", playVideo);
  F("g-pick-text").addEventListener("click", readText);
  F("g-pick-quiz").addEventListener("click", startGuideQuiz);
  F("g-end-quiz").addEventListener("click", startGuideQuiz);
  F("g-end-back").addEventListener("click", backToList);
  F("gq-next").addEventListener("click", nextQuestion);
  F("gq-again").addEventListener("click", () => startQuiz(S.Q.id, S.Q.title, S.Q.items.map((it) => ({ q: it.q, a: it.a.map((x) => x.t), ok: it.a.findIndex((x) => x.ok), from: it.from }))));
  F("gq-review").addEventListener("click", () => { const g = getGuides().find((x) => x.id === S.Q.id); if (g) openGuide(g.id); });
  F("gq-back").addEventListener("click", backToList);
  F("guide-quiz-all").addEventListener("click", startMixQuiz);
  document.querySelectorAll("#guide-cats [data-cat]").forEach((b) => b.addEventListener("click", () => {
    guideCat = b.dataset.cat;
    F("guide-search").value = "";
    renderGuides();
  }));
  F("g-video").addEventListener("error", () => { if (F("g-video").getAttribute("src")) F("g-video-off").hidden = false; });
  document.querySelector('#view-guide .back').addEventListener("click", stopVideo);
  F("guide-search").addEventListener("input", renderGuides);
  F("guide-sort").addEventListener("click", () => {
    guideSort = guideSort === "alpha" ? "old" : "alpha";
    try { localStorage.setItem(SORT_KEY, guideSort); } catch { /* ignore */ }
    renderGuides();
  });
  F("guide-random").addEventListener("click", guideRandom);

  F("ga-new").addEventListener("click", () => openEditor(null));
  F("ga-reset").addEventListener("click", async () => {
    if (!confirm("Remplacer tous les guides par les guides d'origine ?")) return;
    const e = await resetGuides();
    showToast(e || "Guides réinitialisés.");
    renderAdmin();
  });
  document.querySelectorAll('input[name="ge-cat"]').forEach((r) => r.addEventListener("change", () => { E.cat = r.value; }));
  F("ge-has-steps").addEventListener("change", (ev) => { E.hasSteps = ev.target.checked; renderKind(); });
  F("ge-has-video").addEventListener("change", (ev) => { E.hasVideo = ev.target.checked; renderKind(); });
  F("ge-add-q").addEventListener("click", () => {
    if (E.quiz.length >= 10) return;
    E.quiz.push({ q: "", a: ["", ""], ok: 0 });
    renderQuiz();
  });
  F("ge-add-step").addEventListener("click", () => {
    if (E.steps.length >= 30) return showToast("30 étapes maximum.");
    E.steps.push({ t: "", img: "" });
    renderSteps();
  });
  F("ge-video").addEventListener("change", async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = "";
    if (!file) return;
    const prog = F("ge-prog");
    prog.hidden = false; prog.value = 0;
    F("ge-save").disabled = true;
    F("ge-video-pick").querySelector("span").textContent = "Envoi en cours…";
    const r = await uploadGuideMedia(file, (p) => { prog.value = p; });
    prog.hidden = true;
    F("ge-save").disabled = false;
    if (r.err) { showToast(r.err); renderVideoPv(); return; }
    E.video = r.name;
    renderVideoPv();
  });
  F("ge-save").addEventListener("click", saveEditor);
  F("ge-del").addEventListener("click", async () => {
    if (!confirm(`Supprimer le guide « ${E.name} » ?`)) return;
    const e = await deleteGuide(E.id);
    if (e) { F("ge-err").textContent = e; return; }
    showToast("Guide supprimé.");
    renderAdmin();
    show("gadmin");
  });
}
