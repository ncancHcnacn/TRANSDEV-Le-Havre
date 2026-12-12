// Etat partage : actus et guides (serveur + copie locale hors ligne).
import { BANNERS_KEY, DEFAULT_BANNERS, DEFAULT_GUIDES, DONE_KEY } from "./data.js";
import { api, getToken } from "./auth.js";
import { apiUrl } from "./config.js";

const clone = (list) => list.map((b) => ({ img: "", ...b }));

// Au demarrage : derniere copie recue du serveur, sinon actus embarquees.
function loadBanners() {
  try {
    localStorage.removeItem("monespace-banners-v1"); // ancien stockage purement local
    localStorage.removeItem("monespace-news-v2"); // copie sans photos par defaut
    const raw = localStorage.getItem(BANNERS_KEY);
    if (raw) return clone(JSON.parse(raw));
  } catch { /* ignore */ }
  return clone(DEFAULT_BANNERS);
}
let banners = loadBanners();
function cache() {
  try { localStorage.setItem(BANNERS_KEY, JSON.stringify(banners)); } catch { /* quota */ }
}

export const getBanners = () => banners;

// Recupere les actus publiees (public, sans compte). true si la liste a change.
export async function syncBanners() {
  try {
    const r = await fetch(apiUrl("/api/news"), { cache: "no-store" });
    if (!r.ok) return false;
    const { items } = await r.json();
    if (!Array.isArray(items)) return false; // rien de publie : garde l'existant
    const next = clone(items);
    if (JSON.stringify(next) === JSON.stringify(banners)) return false;
    banners = next;
    cache();
    return true;
  } catch { return false; } // hors ligne
}

// Publication staff : la liste complete est envoyee au serveur.
async function publish(next) {
  try {
    const r = await api("/api/news", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next)
    });
    if (r.status === 413) return "Image trop lourde.";
    if (!r.ok) return r.status === 400 ? "Contenu refusé (champ trop long ou image invalide)." : "Publication refusée.";
    banners = next;
    cache();
    return null;
  } catch { return "Serveur injoignable : publication impossible hors ligne."; }
}

export const addBanner = (b) => publish([...banners, b]);
export const updateBanner = (id, patch) => publish(banners.map((b) => (b.id === id ? { ...b, ...patch } : b)));
export const deleteBanner = (id) => publish(banners.filter((b) => b.id !== id));
export const toggleBannerPin = (id) => publish(banners.map((b) => (b.id === id ? { ...b, pinned: !b.pinned } : b)));
export const resetBanners = () => publish(clone(DEFAULT_BANNERS));

// Guides : publies par le staff sur le serveur, copie locale pour le hors ligne.
// Format : { id, name, icon (cle de pictogramme), kind: "steps"|"video",
//            steps: [{ t, img }], video, text }
const GUIDES_KEY = "monespace-guides-v1";
const MEDIA_RE = /^[0-9a-f]{1,40}\.(jpg|png|webp|mp4|webm|mov)$/;
const cloneGuides = (l) => l.map((g) => ({ kind: "steps", cat: "technique", video: "", text: "", ...g,
  steps: (g.steps || []).map((x) => ({ ...x })), quiz: (g.quiz || []).map((q) => ({ ...q, a: [...q.a] })) }));
let guides = (() => {
  try { const c = JSON.parse(localStorage.getItem(GUIDES_KEY) || "null"); if (Array.isArray(c)) return c; } catch { /* ignore */ }
  return cloneGuides(DEFAULT_GUIDES);
})();
const cacheGuides = () => { try { localStorage.setItem(GUIDES_KEY, JSON.stringify(guides)); } catch { /* quota */ } };
export const getGuides = () => guides;
export const mediaUrl = (name) => (name && MEDIA_RE.test(name) ? apiUrl("/media/guides/" + name) : "");

export async function syncGuides() {
  try {
    const r = await api("/api/guides");
    if (!r.ok) return;
    const { items } = await r.json();
    guides = items ? cloneGuides(items) : cloneGuides(DEFAULT_GUIDES);
    cacheGuides();
    // Les images d'etapes passent par le service worker : on les precharge
    // pour que les fiches restent lisibles hors ligne (pas les videos).
    guides.forEach((g) => g.steps.forEach((x) => { const u = mediaUrl(x.img); if (u) fetch(u).catch(() => {}); }));
  } catch { /* hors ligne : copie locale */ }
}

async function publishGuides(next) {
  try {
    const r = await api("/api/guides", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
    if (!r.ok) return r.status === 400 ? "Guide refusé (champ vide ou trop long, média manquant)." : "Publication refusée.";
    guides = cloneGuides(next);
    cacheGuides();
    return null;
  } catch { return "Serveur injoignable : publication impossible hors ligne."; }
}
export const saveGuide = (g) => publishGuides(guides.some((x) => x.id === g.id) ? guides.map((x) => (x.id === g.id ? g : x)) : [...guides, g]);
export const deleteGuide = (id) => publishGuides(guides.filter((g) => g.id !== id));
export const resetGuides = () => publishGuides(cloneGuides(DEFAULT_GUIDES));

// Envoi d'un media (image d'etape ou video) avec progression : XHR, car fetch
// ne donne pas l'avancement de l'envoi (une video peut faire 100 Mo+).
export function uploadGuideMedia(file, onProgress) {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl("/api/guides/media"));
    const t = getToken();
    if (t) xhr.setRequestHeader("Authorization", "Bearer " + t);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status === 200) { try { return resolve({ name: JSON.parse(xhr.responseText).name }); } catch { /* ignore */ } }
      resolve({ err: xhr.status === 413 ? "Fichier trop lourd (image 5 Mo, vidéo 500 Mo max)." : xhr.status === 415 ? "Format non reconnu (JPEG/PNG/WebP, MP4/WebM/MOV)." : "Envoi refusé." });
    };
    xhr.onerror = () => resolve({ err: "Serveur injoignable." });
    const fd = new FormData();
    fd.append("file", file);
    xhr.send(fd);
  });
}

export function doneGet() {
  try { return JSON.parse(localStorage.getItem(DONE_KEY) || "{}"); }
  catch { return {}; }
}
export function markGuideDone(id) {
  try { const d = doneGet(); d[id] = Date.now(); localStorage.setItem(DONE_KEY, JSON.stringify(d)); } catch { /* ignore */ }
}
