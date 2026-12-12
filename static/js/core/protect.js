// Protection des photos et videos des collegues (dissuasion : une capture
// d'ecran reste possible, mais elle porte le nom de celui qui l'a prise).
// - pas de menu « Enregistrer l'image / la video » ni de glisser-deposer ;
// - pas de bouton de telechargement ni d'image dans l'image sur les videos ;
// - filigrane avec le nom et le matricule du compte connecte (classe .wm).
import { getUser } from "./auth.js";

const MEDIA = "img, video";
const isMedia = (t) => t instanceof Element && t.closest(MEDIA) && !t.closest(".auth-logo, .logo, .pi");

function lockVideo(v) {
  v.setAttribute("controlslist", "nodownload noremoteplayback noplaybackrate");
  v.setAttribute("disablepictureinpicture", "");
  v.setAttribute("disableremoteplayback", "");
}

export function watermark(root = document) {
  const u = getUser();
  const txt = u ? `${u.display || ""} · ${u.matricule || ""}` : "";
  root.querySelectorAll(".wm").forEach((el) => {
    el.dataset.wm = txt;
    let tag = el.querySelector(":scope > .wm-tag");
    if (!tag) { tag = document.createElement("span"); tag.className = "wm-tag"; tag.setAttribute("aria-hidden", "true"); }
    if (el.lastElementChild !== tag) el.appendChild(tag); // toujours au premier plan
    tag.textContent = txt;
    tag.hidden = !txt;
  });
}

export function initProtect() {
  document.addEventListener("contextmenu", (e) => { if (isMedia(e.target)) e.preventDefault(); }, true);
  document.addEventListener("dragstart", (e) => { if (isMedia(e.target)) e.preventDefault(); }, true);
  document.querySelectorAll("video").forEach(lockVideo);
  new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) {
      if (!(n instanceof Element)) continue;
      if (n.matches("video")) lockVideo(n);
      n.querySelectorAll?.("video").forEach(lockVideo);
      if (n.classList.contains("wm-tag")) continue;
      const host = n.parentElement?.closest(".wm");
      if (host) watermark(host.parentNode || document);
      else if (n.matches(".wm") || n.querySelector?.(".wm")) watermark(n.parentNode || document);
    }
  }).observe(document.body, { childList: true, subtree: true });
  watermark();
}
