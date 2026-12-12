// Sondages / questionnaires anonymes dans les actus : reponse et resultats
// (page detail), et construction des questions (editeur staff).
import { F, esc, showToast, applyWidths } from "../core/util.js";
import { api, getUser } from "../core/auth.js";

// ---------- Page detail ----------

let shown = null; // actu affichee (ignore une reponse arrivee apres navigation)

export async function renderPoll(b) {
  const box = F("poll");
  shown = b.id;
  box.hidden = true;
  box.innerHTML = "";
  if (!b.form?.questions?.length) return;
  let st;
  try {
    const r = await api(`/api/news/${encodeURIComponent(b.id)}/poll`);
    if (!r.ok) return; // actu non publiee sur le serveur, ou hors ligne
    st = await r.json();
  } catch { return; }
  if (shown !== b.id) return;
  paint(b, st);
}

function paint(b, st) {
  const box = F("poll");
  const qs = b.form.questions;
  const staff = getUser()?.role === "staff";
  const kind = qs.length === 1 && qs[0].kind === "one" ? "Sondage anonyme" : "Questionnaire anonyme";
  const n = st.total;
  let html = `<small class="poll-tag">${kind}</small>`;
  if (!st.answered) {
    html += `<p class="hint">Personne ne saura ce que vous avez répondu, pas même l'encadrement.</p>`;
    html += qs.map((q, i) => `<fieldset class="pq"><legend>${esc(q.q)}</legend>${q.kind === "one"
      ? q.options.map((o) => `<label class="popt"><input type="radio" name="pq${i}" value="${esc(o)}"><span>${esc(o)}</span></label>`).join("")
      : `<textarea data-q="${i}" maxlength="1000" placeholder="Votre réponse (facultatif)"></textarea>`}</fieldset>`).join("");
    html += `<div class="row"><button class="primary" id="poll-send">Envoyer anonymement</button></div><p class="err" id="poll-err" role="alert"></p>`;
  } else {
    html += `<p class="poll-done">Merci, votre réponse est enregistrée.</p>`;
  }
  if (st.results) {
    html += `<h3 class="poll-res">Résultats · ${n} réponse${n > 1 ? "s" : ""}</h3>`;
    html += qs.map((q, i) => {
      const r = st.results[i] || {};
      if (q.kind === "one") {
        const tot = (r.counts || []).reduce((a, c) => a + c, 0) || 1;
        return `<div class="pr"><strong>${esc(q.q)}</strong>${q.options.map((o, k) => {
          const c = r.counts?.[k] || 0, pc = Math.round((c / tot) * 100);
          return `<div class="pl-bar"><span class="pl-bar-l">${esc(o)}</span><span class="pl-bar-v">${pc} %</span><i data-w="${pc}"></i></div>`;
        }).join("")}</div>`;
      }
      if (!staff) return "";
      const t = r.texts || [];
      return `<div class="pr"><strong>${esc(q.q)}</strong>${t.length ? `<ul class="ptexts">${t.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : '<p class="hint">Aucune réponse libre.</p>'}</div>`;
    }).join("");
  }
  box.innerHTML = html;
  requestAnimationFrame(() => requestAnimationFrame(() => applyWidths(box))); // barres animees depuis 0
  box.hidden = false;
  if (!st.answered) F("poll-send").addEventListener("click", () => send(b));
}

async function send(b) {
  const box = F("poll");
  const answers = b.form.questions.map((q, i) => q.kind === "one"
    ? box.querySelector(`input[name="pq${i}"]:checked`)?.value || ""
    : box.querySelector(`textarea[data-q="${i}"]`).value.trim());
  const missing = b.form.questions.some((q, i) => q.kind === "one" && !answers[i]);
  if (missing) return (F("poll-err").textContent = "Choisissez une réponse à chaque question à choix.");
  if (!answers.some((a) => a)) return (F("poll-err").textContent = "Répondez à au moins une question.");
  F("poll-send").disabled = true;
  try {
    const r = await api(`/api/news/${encodeURIComponent(b.id)}/poll`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers }) });
    if (r.status === 409) { showToast("Vous avez déjà répondu."); return renderPoll(b); }
    if (!r.ok) { F("poll-err").textContent = "Réponse refusée (le questionnaire a peut-être changé)."; F("poll-send").disabled = false; return; }
    showToast("Merci pour votre réponse !");
    paint(b, await r.json());
  } catch { F("poll-err").textContent = "Hors ligne : réessayez plus tard."; F("poll-send").disabled = false; }
}

// ---------- Editeur (staff) ----------

let draft = [];

function renderEditor() {
  const box = F("fq-list");
  box.innerHTML = "";
  draft.forEach((q, i) => {
    const el = document.createElement("div");
    el.className = "fq-item";
    el.innerHTML = `<div class="fq-head"><small>Question ${i + 1} · ${q.kind === "one" ? "choix unique" : "réponse libre"}</small><button type="button" class="mini danger">Retirer</button></div>
      <input class="fq-q" maxlength="200" placeholder="Intitulé de la question">
      ${q.kind === "one" ? '<textarea class="fq-o" placeholder="Une réponse possible par ligne (2 à 8)"></textarea>' : ""}`;
    const qi = el.querySelector(".fq-q");
    qi.value = q.q;
    qi.addEventListener("input", () => { q.q = qi.value; });
    const oi = el.querySelector(".fq-o");
    if (oi) {
      oi.value = q.options.join("\n");
      oi.addEventListener("input", () => { q.options = oi.value.split("\n"); });
    }
    el.querySelector("button").addEventListener("click", () => { draft.splice(i, 1); renderEditor(); });
    box.appendChild(el);
  });
}

export function setFormDraft(form) {
  draft = (form?.questions || []).map((q) => ({ q: q.q, kind: q.kind, options: [...(q.options || [])] }));
  renderEditor();
}

// { form } (null = pas de sondage) ou { err }.
export function getFormDraft() {
  const questions = draft
    .map((q) => ({ q: q.q.trim(), kind: q.kind, options: q.kind === "one" ? q.options.map((o) => o.trim()).filter(Boolean) : [] }))
    .filter((q) => q.q || q.options.length);
  if (!questions.length) return { form: null };
  for (const [i, q] of questions.entries()) {
    if (!q.q) return { err: `Question ${i + 1} : intitulé manquant.` };
    if (q.kind === "one" && (q.options.length < 2 || q.options.length > 8)) return { err: `Question ${i + 1} : de 2 à 8 réponses possibles.` };
    if (q.kind === "one" && new Set(q.options).size !== q.options.length) return { err: `Question ${i + 1} : réponses en double.` };
  }
  if (questions.length > 10) return { err: "10 questions maximum." };
  return { form: { questions } };
}

export function initPollEditor() {
  const add = (kind) => () => {
    if (draft.length >= 10) return showToast("10 questions maximum.");
    draft.push({ q: "", kind, options: kind === "one" ? ["", ""] : [] });
    renderEditor();
    F("fq-list").lastElementChild?.querySelector(".fq-q").focus();
  };
  F("fq-add-one").addEventListener("click", add("one"));
  F("fq-add-text").addEventListener("click", add("text"));
}
