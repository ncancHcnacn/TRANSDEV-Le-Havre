// Helpers partages : DOM, texte, images, toast.
export const F = (id) => document.getElementById(id);

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Reduit/compresse une image en dataURL (JPEG leger sauf petit fichier).
export function fileToDataUrl(file, maxSize = 1000) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      if (file.size < 300 * 1024 && scale === 1) {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = reject;
        r.readAsDataURL(file);
      } else {
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      }
    };
    img.onerror = reject;
    img.src = url;
  });
}

export function dataURLtoBlob(dataUrl) {
  const [head, b64] = dataUrl.split(",");
  const mime = (head.match(/data:(.*?);/) || [])[1] || "image/jpeg";
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

let toastTimer = null;
export function showToast(msg) {
  const t = F("toast");
  t.textContent = msg;
  t.hidden = false;
  replay(t, "fx-in");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2500);
}

// Pictogrammes officiels Transdev (static/img/picto) : masques monochromes,
// ils prennent la couleur du texte (blanc sur rouge, noir sur blanc...).
export const PICTOS = ["admin", "ampoule", "boussole", "bulle", "bus", "bus-articule", "bus-elec", "cadenas", "calendrier", "chrono", "cible", "contacts", "envoi", "fauteuil", "feuille", "funiculaire", "hashtag", "lieu", "loupe", "lune", "manuel", "medical", "musique", "nuage", "oeil", "ordinateur", "parking", "phare", "pmr", "prise", "sante", "smiley", "soleil", "sortie", "tad", "ticket", "train", "tram", "trottinette", "usine", "velo", "ville", "voiture", "wifi"];
export function picto(key, cls = "") {
  const k = PICTOS.includes(key) ? key : "manuel";
  return `<i class="pi pi-${k}${cls ? " " + cls : ""}" aria-hidden="true"></i>`;
}

// Largeurs de barres (data-w="42" -> 42 %) : posees en JS car la politique de
// securite (CSP) interdit les attributs style dans le HTML genere.
export function applyWidths(root) {
  root.querySelectorAll("[data-w]").forEach((e) => { e.style.width = `${Number(e.dataset.w) || 0}%`; });
}

// Popups desactivables (reglage de ce telephone) :
// "eau" = rappels pour boire, "msg" = messages de l'equipe.
const POPS_OFF = "popups-off";
export function popupOff(kind) {
  try { return JSON.parse(localStorage.getItem(POPS_OFF) || "{}")[kind] === true; } catch { return false; }
}
export function setPopupOff(kind, off) {
  try {
    const p = JSON.parse(localStorage.getItem(POPS_OFF) || "{}");
    p[kind] = off;
    localStorage.setItem(POPS_OFF, JSON.stringify(p));
  } catch { /* quota */ }
}

// Popups douces : entree animee (CSS), sortie animee puis masquee.
export function popOpen(el) {
  el.classList.remove("out");
  el.hidden = false;
}
export function popClose(el, done) {
  if (el.hidden) return done?.();
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.classList.add("out");
  setTimeout(() => { el.hidden = true; el.classList.remove("out"); done?.(); }, reduce ? 0 : 220);
}

// Cadrage d'une image ou video recadree (cover) : point focal "x% y%".
// Faire glisser l'element (ou fleches du clavier) deplace la zone visible.
export const safePos = (p) => (/^(100|\d{1,2})% (100|\d{1,2})%$/.test(p || "") ? p : "");
export function dragFrame(el, get, set) {
  const xy = () => (safePos(get()) || "50% 50%").split(" ").map(parseFloat);
  const clamp = (v) => Math.round(Math.max(0, Math.min(100, v)));
  let start = null;
  el.tabIndex = 0;
  el.style.touchAction = "none";
  el.classList.add("framing");
  el.addEventListener("pointerdown", (e) => { start = { x: e.clientX, y: e.clientY, p: xy() }; el.setPointerCapture(e.pointerId); });
  el.addEventListener("pointermove", (e) => {
    if (!start) return;
    const r = el.getBoundingClientRect();
    set(`${clamp(start.p[0] - ((e.clientX - start.x) / r.width) * 150)}% ${clamp(start.p[1] - ((e.clientY - start.y) / r.height) * 150)}%`);
  });
  const end = () => { start = null; };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key];
    if (!d) return;
    e.preventDefault();
    const [x, y] = xy();
    set(`${clamp(x + d[0])}% ${clamp(y + d[1])}%`);
  });
}

// Petite animation : rejoue une classe CSS d'animation sur un element.
export function replay(el, cls) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth; // force le navigateur a repartir de zero
  el.classList.add(cls);
  el.addEventListener("animationend", () => el.classList.remove(cls), { once: true });
}

// « J'aime » : le bouton rebondit et trois petits coeurs s'envolent.
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z"/></svg>';
export function likeFx(btn, liked) {
  replay(btn, "like-pop");
  if (!liked || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = btn.getBoundingClientRect();
  [-14, 0, 14].forEach((dx, k) => {
    const h = document.createElement("i");
    h.className = "like-heart";
    h.innerHTML = HEART;
    h.style.left = `${r.left + r.width / 2 - 8}px`;
    h.style.top = `${r.top - 4}px`;
    h.style.setProperty("--dx", `${dx}px`);
    h.style.animationDelay = `${k * 70}ms`;
    h.addEventListener("animationend", () => h.remove(), { once: true });
    document.body.appendChild(h);
  });
}
