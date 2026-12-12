// Actus : banniere des epinglees, menu complet, fiches et editeur reserve.
import { track } from "../core/stats.js";
import { F, esc, fileToDataUrl, showToast, safePos, dragFrame } from "../core/util.js";
import { CATEGORIES, catCls } from "../core/data.js";
import { getBanners, syncBanners, addBanner, updateBanner, deleteBanner, toggleBannerPin, resetBanners } from "../core/store.js";
import { show, onShow } from "../core/nav.js";
import { renderPoll, setFormDraft, getFormDraft, initPollEditor } from "./pollview.js";

const slides = F("slides");
const dots = F("dots");
const cards = F("cards");
let index = 0, timer = null, swipedAt = 0;
let editingId = null, draftImg = "", draftPos = "";

// Tout est echappe : une actu ne peut pas injecter de HTML ou de script.
// Photos embarquees des actus par defaut : chemin local fixe, rien d'autre.
const safeImg = (img) => (/^(data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+|\.\/img\/actus\/[a-z0-9-]+\.jpg)$/.test(img || "") ? img : "");
// Couleur : celle de la categorie (repli sur la couleur enregistree).
const safeCls = (b) => catCls(b.tag) || (/^s[1-6]$/.test(b.cls) ? b.cls : "s1");
function detailHtml(b) {
  const img = safeImg(b.img);
  const hero = img ? `<img class="hero" src="${img}" alt="">` : "";
  return `${hero}<h2>${esc(b.title)}</h2><p>${esc(b.detail || b.text).replace(/\n/g, "<br>")}</p>`;
}
function paintSlide(el, b) {
  const img = safeImg(b.img);
  if (img) el.style.backgroundImage = `linear-gradient(rgba(0,0,0,.15), rgba(0,0,0,.15)), url("${img}")`;
  else el.style.backgroundImage = "";
  el.style.backgroundPosition = safePos(b.pos);
}
// Cadrage choisi par le staff (photos recadrees).
function framePos(root, b) {
  root.querySelectorAll(".hero, .thumb").forEach((i) => { i.style.objectPosition = safePos(b.pos); });
}

// Banniere : uniquement les epinglees (repli sur tout si aucune).
function pinned() {
  const p = getBanners().filter((b) => b.pinned);
  return p.length ? p : getBanners();
}

function renderCarousel() {
  const list = pinned();
  slides.innerHTML = "";
  dots.innerHTML = "";
  list.forEach((b, i) => {
    const btn = document.createElement("button");
    btn.className = "slide " + safeCls(b);
    paintSlide(btn, b);
    btn.innerHTML = `<small>${esc(b.tag)}</small><strong>${esc(b.title)}</strong><p>${esc(b.text)}</p>`;
    btn.setAttribute("aria-label", `${b.title} — lire l'article`);
    // Un balayage ne doit pas ouvrir l'article (le "click" suit le touchend).
    btn.addEventListener("click", () => { if (Date.now() - swipedAt > 400) { track("banner_click", b.id); showDetail(b.id, "home"); } });
    slides.appendChild(btn);
    const d = document.createElement("i");
    if (i === 0) d.classList.add("on");
    dots.appendChild(d);
  });
  go(0);
}

// Menu : toutes les actus, epinglees en premier avec badge. Filtres : rubrique
// (« Toutes », « Épinglées » puis chaque rubrique existante) et recherche texte.
let newsTag = "";
const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function renderTags() {
  const tags = [...new Set(getBanners().map((b) => (b.tag || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  if (newsTag && newsTag !== "*pin" && !tags.includes(newsTag)) newsTag = "";
  const box = F("news-tags");
  box.innerHTML = "";
  [["", "Toutes"], ["*pin", "Épinglées"], ...tags.map((t) => [t, t])].forEach(([v, label]) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = label;
    btn.setAttribute("aria-pressed", String(v === newsTag));
    btn.addEventListener("click", () => { newsTag = v; renderCards(); });
    box.appendChild(btn);
  });
}
function renderCards() {
  renderTags();
  cards.innerHTML = "";
  const q = norm(F("news-q").value.trim());
  const sorted = [...getBanners()].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0))
    .filter((b) => (!newsTag || (newsTag === "*pin" ? b.pinned : (b.tag || "").trim() === newsTag))
      && (!q || norm(`${b.tag} ${b.title} ${b.text} ${b.detail}`).includes(q)));
  F("news-empty").hidden = sorted.length > 0;
  sorted.forEach((b) => {
    const card = document.createElement("button");
    card.className = "card " + safeCls(b);
    card.innerHTML = `${safeImg(b.img) ? `<img class="thumb" src="${safeImg(b.img)}" alt="">` : ""}<span class="ctxt"><small>${esc(b.tag)}${b.pinned ? " · Épinglé" : ""}${b.form ? " · Sondage" : ""}</small><strong>${esc(b.title)}</strong><span>${esc(b.text)}</span></span>`;
    framePos(card, b);
    card.addEventListener("click", () => showDetail(b.id));
    cards.appendChild(card);
  });
}

function renderAll() { renderCarousel(); renderCards(); renderManage(); }

function go(i) {
  const n = pinned().length || 1;
  index = (i + n) % n;
  slides.style.transform = `translateX(-${index * 100}%)`;
  // Affichage compte seulement si la banniere est vraiment a l'ecran.
  const cur = pinned()[index];
  if (cur && !document.hidden && !F("carousel").hidden) track("banner_view", cur.id);
  dots.querySelectorAll("i").forEach((d, k) => d.classList.toggle("on", k === index));
}

function auto() {
  clearInterval(timer);
  timer = setInterval(() => go(index + 1), 5000);
}

// from : vue de retour ("home" depuis la banniere, "list" depuis la liste).
export function showDetail(id, from = "list") {
  const b = getBanners().find((x) => x.id === id);
  if (!b) return;
  const back = document.querySelector("#view-detail .back");
  back.dataset.go = from;
  track("news_open", b.id);
  back.textContent = from === "home" ? "‹ Accueil" : "‹ Infos";
  F("detail-tag").textContent = b.tag;
  F("detail").innerHTML = detailHtml(b);
  framePos(F("detail"), b);
  show("detail");
  renderPoll(b);
}

// --- Editeur (reserve au staff, voir nav.js) ---

function updatePreview() {
  const pv = F("pv-slide");
  pv.className = "slide " + safeCls({ tag: F("f-tag").value });
  paintSlide(pv, { img: draftImg, pos: draftPos });
  pv.classList.toggle("framing", !!draftImg);
  F("pv-frame").hidden = !draftImg;
  F("pv-tag").textContent = F("f-tag").value;
  F("pv-title").textContent = F("f-title").value.trim() || "Titre";
  F("pv-text").textContent = F("f-text").value.trim() || "Texte court…";
}

function clearForm() {
  editingId = null;
  draftImg = "";
  draftPos = "";
  F("f-tag").value = CATEGORIES[0].tag;
  ["f-title", "f-text", "f-detail"].forEach((id) => { F(id).value = ""; });
  F("f-img").value = "";
  F("f-thumb").hidden = true;
  F("f-img-clear").hidden = true;
  F("f-pinned").checked = true;
  setFormDraft(null);
  F("f-save").textContent = "Publier";
  F("f-cancel").hidden = true;
  F("f-heading").textContent = "Nouvelle bannière";
  F("f-err").textContent = "";
  updatePreview();
}

function renderManage() {
  const box = F("manage-list");
  if (!box) return;
  box.innerHTML = "";
  getBanners().forEach((b) => {
    const row = document.createElement("div");
    row.className = "mrow";
    row.innerHTML = `<span>${esc(b.pinned ? "Épinglé · " : "")}${esc(b.title)}</span>`;
    const edit = document.createElement("button");
    edit.className = "mini";
    edit.textContent = "Modifier";
    edit.addEventListener("click", () => {
      clearForm();
      editingId = b.id;
      draftImg = b.img || "";
      draftPos = b.pos || "";
      // Ancienne rubrique libre : gardee dans la liste pour ne pas la perdre.
      if (!catCls(b.tag) && b.tag && ![...F("f-tag").options].some((o) => o.value === b.tag)) F("f-tag").add(new Option(b.tag, b.tag));
      F("f-tag").value = b.tag || CATEGORIES[0].tag;
      F("f-title").value = b.title;
      F("f-text").value = b.text;
      F("f-detail").value = b.detail || "";
      F("f-pinned").checked = b.pinned;
      setFormDraft(b.form);
      F("f-thumb").src = draftImg;
      F("f-thumb").hidden = !draftImg;
      F("f-img-clear").hidden = !draftImg;
      F("f-save").textContent = "Enregistrer";
      F("f-cancel").hidden = false;
      F("f-heading").textContent = "Modifier";
      updatePreview();
      show("create");
    });
    const pin = document.createElement("button");
    pin.className = "mini";
    pin.textContent = b.pinned ? "Désépingler" : "Épingler";
    pin.addEventListener("click", () => run(toggleBannerPin(b.id)));
    const del = document.createElement("button");
    del.className = "mini danger";
    del.textContent = "Supprimer";
    del.addEventListener("click", () => {
      if (confirm(`Supprimer « ${b.title} » pour tous les conducteurs ?`)) run(deleteBanner(b.id));
    });
    row.append(edit, pin, del);
    box.appendChild(row);
  });
}

// Applique une publication serveur et affiche l'erreur eventuelle.
async function run(p) {
  const err = await p;
  if (err) showToast(err);
  renderAll();
  return err;
}

export function initBanners() {
  onShow("editor", renderManage);
  onShow("*", (name) => {
    if (name !== "home") return clearInterval(timer);
    auto();
    const cur = pinned()[index];
    if (cur) track("banner_view", cur.id);
  });

  const zone = F("carousel");
  // Balayage au doigt (et a la souris) : la banniere suit le geste, puis se
  // cale sur la suivante/precedente au-dela de 15 % de largeur.
  let dragX = null, dragDx = 0, dragging = false;
  zone.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    dragX = e.clientX; dragDx = 0; dragging = false;
    clearInterval(timer);
  });
  zone.addEventListener("pointermove", (e) => {
    if (dragX === null) return;
    dragDx = e.clientX - dragX;
    if (!dragging && Math.abs(dragDx) > 8) {
      dragging = true;
      slides.style.transition = "none";
      try { zone.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    if (dragging) slides.style.transform = `translateX(calc(-${index * 100}% + ${dragDx}px))`;
  });
  const endDrag = () => {
    if (dragX === null) return;
    slides.style.transition = "";
    if (dragging) {
      swipedAt = Date.now();
      const n = pinned().length;
      if (n > 1 && Math.abs(dragDx) > zone.clientWidth * 0.15) go(index + (dragDx < 0 ? 1 : -1));
      else go(index);
    }
    dragX = null; dragging = false;
    auto();
  };
  zone.addEventListener("pointerup", endDrag);
  zone.addEventListener("pointercancel", endDrag);
  zone.addEventListener("dragstart", (e) => e.preventDefault());

  F("go-create").addEventListener("click", () => { clearForm(); show("create"); });
  initPollEditor();

  F("f-tag").innerHTML = CATEGORIES.map((c) => `<option value="${esc(c.tag)}">${esc(c.tag)}</option>`).join("");
  F("f-tag").addEventListener("change", updatePreview);
  ["f-title", "f-text"].forEach((id) => F(id).addEventListener("input", updatePreview));
  F("news-q").addEventListener("input", renderCards);
  F("f-img").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      draftImg = await fileToDataUrl(file, 900);
      draftPos = "";
      F("f-thumb").src = draftImg;
      F("f-thumb").hidden = false;
      F("f-img-clear").hidden = false;
      updatePreview();
    } catch { F("f-err").textContent = "Image illisible."; }
  });
  // Cadrage : on fait glisser l'apercu de la banniere.
  dragFrame(F("pv-slide"), () => draftPos, (p) => { if (draftImg) { draftPos = p; updatePreview(); } });
  F("pv-center").addEventListener("click", () => { draftPos = ""; updatePreview(); });
  F("f-img-clear").addEventListener("click", () => {
    draftImg = "";
    draftPos = "";
    F("f-img").value = "";
    F("f-thumb").hidden = true;
    F("f-img-clear").hidden = true;
    updatePreview();
  });
  F("f-cancel").addEventListener("click", clearForm);
  F("f-save").addEventListener("click", async () => {
    const tag = F("f-tag").value;
    const cls = safeCls({ tag });
    const title = F("f-title").value.trim();
    const text = F("f-text").value.trim();
    const detail = F("f-detail").value.trim() || text;
    F("f-err").textContent = "";
    if (!title || !text) { F("f-err").textContent = "Titre et texte court requis."; return; }
    const fd = getFormDraft();
    if (fd.err) { F("f-err").textContent = fd.err; return; }
    const form = fd.form || undefined; // undefined : retire le sondage (absent du JSON)
    const prev = editingId && getBanners().find((x) => x.id === editingId);
    if (prev?.form && JSON.stringify(prev.form) !== JSON.stringify(form || null)
      && !confirm("Les questions ont changé : les réponses déjà reçues seront effacées. Continuer ?")) return;
    F("f-save").disabled = true;
    const err = editingId
      ? await updateBanner(editingId, { tag, title, text, detail, img: draftImg, pos: draftImg ? draftPos : "", cls, pinned: F("f-pinned").checked, form })
      : await addBanner({ id: "c" + Date.now(), tag, title, text, detail, img: draftImg, pos: draftImg ? draftPos : "", cls, pinned: F("f-pinned").checked, form });
    F("f-save").disabled = false;
    if (err) { F("f-err").textContent = err; return; }
    clearForm();
    renderAll();
    show("list");
  });
  F("f-reset").addEventListener("click", () => {
    if (!confirm("Remplacer toutes les actus par celles d'origine ?")) return;
    clearForm();
    run(resetBanners());
  });

  clearForm();
  renderAll();
  auto();
  // Actus publiees par le staff : a l'ouverture puis a chaque retour a l'accueil.
  const refresh = () => syncBanners().then((changed) => { if (changed) renderAll(); });
  onShow("home", refresh);
  onShow("list", refresh);
  refresh();
}
