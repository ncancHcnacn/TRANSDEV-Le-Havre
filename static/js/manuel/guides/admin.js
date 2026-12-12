// Administration des guides : editeur (texte pas-a-pas, video, quiz, picto).
import { F, showToast, picto, PICTOS } from "../../core/util.js";
import { getGuides, mediaUrl, saveGuide, uploadGuideMedia } from "../../core/store.js";
import { show } from "../../core/nav.js";
import { CATS, formats, guideCat, guideRow, hasText, hasVideo } from "./index.js";

// ---------- Administration ----------
export function renderAdmin() {
  const box = F("ga-list");
  box.innerHTML = "";
  const list = [...getGuides()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
  if (!list.length) box.innerHTML = "<p>Aucun guide.</p>";
  list.forEach((g) => {
    const b = guideRow(g, `${CATS[g.cat] || CATS.technique} · ${formats(g)}${g.quiz.length ? ` · Quiz ${g.quiz.length} q.` : ""}`);
    b.addEventListener("click", () => openEditor(g));
    box.appendChild(b);
  });
}

// Brouillon en cours d'edition.
export let E = null;

export function openEditor(g) {
  E = g
    ? { id: g.id, isNew: false, name: g.name, icon: g.icon, cat: g.cat || "technique", hasSteps: hasText(g), hasVideo: hasVideo(g),
      steps: hasText(g) ? g.steps.map((s) => ({ ...s })) : [{ t: "", img: "" }], video: g.video || "", text: g.text || "",
      quiz: g.quiz.map((q) => ({ ...q, a: [...q.a] })) }
    : { id: "g" + Date.now().toString(36), isNew: true, name: "", icon: "manuel", cat: guideCat, hasSteps: true, hasVideo: false,
      steps: [{ t: "", img: "" }], video: "", text: "", quiz: [] };
  F("ge-heading").textContent = E.isNew ? "Nouveau guide" : "Modifier le guide";
  F("ge-name").value = E.name;
  F("ge-text").value = E.text;
  document.querySelector(`input[name="ge-cat"][value="${E.cat}"]`).checked = true;
  F("ge-has-steps").checked = E.hasSteps;
  F("ge-has-video").checked = E.hasVideo;
  F("ge-del").hidden = E.isNew;
  F("ge-err").textContent = "";
  F("ge-prog").hidden = true;
  renderIcons();
  renderKind();
  renderSteps();
  renderVideoPv();
  renderQuiz();
  show("gedit");
}

function renderIcons() {
  const box = F("ge-icons");
  box.innerHTML = "";
  PICTOS.forEach((k) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "picto-btn" + (k === E.icon ? " on" : "");
    b.title = k;
    b.setAttribute("aria-label", k);
    b.innerHTML = picto(k);
    b.addEventListener("click", () => { E.icon = k; renderIcons(); });
    box.appendChild(b);
  });
}

export function renderKind() {
  F("ge-steps-box").hidden = !E.hasSteps;
  F("ge-video-box").hidden = !E.hasVideo;
}

export function renderQuiz() {
  const box = F("ge-quiz");
  box.innerHTML = "";
  E.quiz.forEach((q, i) => {
    const row = document.createElement("div");
    row.className = "ge-step ge-q";
    row.innerHTML = `<div class="ge-step-h"><strong>Question ${i + 1}</strong><span><button type="button" class="mini danger" data-a="del">Retirer</button></span></div>
      <textarea maxlength="300" placeholder="Question"></textarea>
      <div class="ge-answers"></div>
      <button type="button" class="ghost" data-a="add">Ajouter une réponse</button>`;
    const ta = row.querySelector("textarea");
    ta.value = q.q;
    ta.addEventListener("input", () => { q.q = ta.value; });
    const ans = row.querySelector(".ge-answers");
    q.a.forEach((t, k) => {
      const line = document.createElement("div");
      line.className = "ge-ans";
      line.innerHTML = `<input type="radio" name="ge-ok-${i}" aria-label="Bonne réponse"><input type="text" maxlength="150" placeholder="Réponse ${k + 1}"><button type="button" class="mini" aria-label="Retirer la réponse" ${q.a.length <= 2 ? "disabled" : ""}>×</button>`;
      const [radio, input, del] = line.children;
      radio.checked = q.ok === k;
      radio.addEventListener("change", () => { q.ok = k; });
      input.value = t;
      input.addEventListener("input", () => { q.a[k] = input.value; });
      del.addEventListener("click", () => {
        q.a.splice(k, 1);
        if (q.ok === k) q.ok = 0; else if (q.ok > k) q.ok--;
        renderQuiz();
      });
      ans.appendChild(line);
    });
    const add = row.querySelector('[data-a="add"]');
    add.hidden = q.a.length >= 4;
    add.addEventListener("click", () => { q.a.push(""); renderQuiz(); });
    row.querySelector('[data-a="del"]').addEventListener("click", () => { E.quiz.splice(i, 1); renderQuiz(); });
    box.appendChild(row);
  });
  F("ge-add-q").hidden = E.quiz.length >= 10;
}

export function renderVideoPv() {
  const v = F("ge-video-pv");
  const url = mediaUrl(E.video);
  v.hidden = !url;
  if (url) { if (v.getAttribute("src") !== url) v.src = url; } else v.removeAttribute("src");
  F("ge-video-pick").querySelector("span").textContent = url ? "Remplacer la vidéo" : "Choisir la vidéo (500 Mo max, compressée automatiquement)";
}

export function renderSteps() {
  const box = F("ge-steps");
  box.innerHTML = "";
  E.steps.forEach((s, i) => {
    const row = document.createElement("div");
    row.className = "ge-step";
    row.innerHTML = `<div class="ge-step-h"><strong>Étape ${i + 1}</strong><span>
      <button type="button" class="mini" data-a="up" ${i === 0 ? "disabled" : ""} aria-label="Monter">‹</button>
      <button type="button" class="mini" data-a="down" ${i === E.steps.length - 1 ? "disabled" : ""} aria-label="Descendre">›</button>
      <button type="button" class="mini danger" data-a="del" ${E.steps.length === 1 ? "disabled" : ""}>Retirer</button></span></div>
      <textarea maxlength="500" placeholder="Instruction"></textarea>
      <div class="throw"><img alt="" hidden><label class="imgpick"><span>Ajouter une image</span><input type="file" accept="image/jpeg,image/png,image/webp" hidden></label><button type="button" class="ghost" data-a="noimg" hidden>Retirer l'image</button></div>`;
    const ta = row.querySelector("textarea");
    ta.value = s.t;
    ta.addEventListener("input", () => { s.t = ta.value; });
    const img = row.querySelector("img"), lab = row.querySelector("label"), noimg = row.querySelector('[data-a="noimg"]');
    const url = mediaUrl(s.img);
    if (url) { img.src = url; img.hidden = false; noimg.hidden = false; lab.querySelector("span").textContent = "Changer l'image"; }
    lab.querySelector("input").addEventListener("change", async (ev) => {
      const file = ev.target.files[0];
      if (!file) return;
      lab.querySelector("span").textContent = "Envoi…";
      const r = await uploadGuideMedia(file);
      if (r.err) { showToast(r.err); lab.querySelector("span").textContent = "Ajouter une image"; return; }
      s.img = r.name;
      renderSteps();
    });
    row.querySelector('[data-a="up"]').addEventListener("click", () => { [E.steps[i - 1], E.steps[i]] = [E.steps[i], E.steps[i - 1]]; renderSteps(); });
    row.querySelector('[data-a="down"]').addEventListener("click", () => { [E.steps[i + 1], E.steps[i]] = [E.steps[i], E.steps[i + 1]]; renderSteps(); });
    row.querySelector('[data-a="del"]').addEventListener("click", () => { E.steps.splice(i, 1); renderSteps(); });
    noimg.addEventListener("click", () => { s.img = ""; renderSteps(); });
    box.appendChild(row);
  });
}

export async function saveEditor() {
  const err = F("ge-err");
  E.name = F("ge-name").value.trim();
  E.text = F("ge-text").value.trim();
  if (!E.name) { err.textContent = "Donnez un nom au guide."; return; }
  if (!E.hasSteps && !E.hasVideo) { err.textContent = "Cochez au moins une version : texte ou vidéo."; return; }
  const g = { id: E.id, name: E.name, icon: E.icon, cat: E.cat, kind: "", steps: [], video: "", text: "", quiz: [] };
  if (E.hasSteps) {
    g.steps = E.steps.map((s) => ({ t: s.t.trim(), img: s.img })).filter((s) => s.t || s.img);
    if (!g.steps.length) { err.textContent = "Ajoutez au moins une étape à la version texte."; return; }
    if (g.steps.some((s) => !s.t)) { err.textContent = "Chaque étape doit avoir une instruction."; return; }
  }
  if (E.hasVideo) {
    if (!E.video) { err.textContent = "Choisissez la vidéo."; return; }
    g.video = E.video;
    g.text = E.text;
  }
  for (const [i, q] of E.quiz.entries()) {
    const a = q.a.map((t) => t.trim());
    if (!q.q.trim()) { err.textContent = `Question ${i + 1} : écrivez la question.`; return; }
    if (a.some((t) => !t)) { err.textContent = `Question ${i + 1} : une réponse est vide.`; return; }
    g.quiz.push({ q: q.q.trim(), a, ok: q.ok });
  }
  g.kind = g.steps.length && g.video ? "both" : g.video ? "video" : "steps";
  F("ge-save").disabled = true;
  const e = await saveGuide(g);
  F("ge-save").disabled = false;
  if (e) { err.textContent = e; return; }
  showToast("Guide publié.");
  renderAdmin();
  show("gadmin");
}
