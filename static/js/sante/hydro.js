// Hydratation : photo boisson partagee, popup communautaire et compteur.
import { F, picto, popOpen, popClose, likeFx } from "../core/util.js";
import { HYDRO_MINE } from "../core/data.js";
import { api, isLogged } from "../core/auth.js";
import { show } from "../core/nav.js";
import { getDay } from "./journal.js";
import { soundWater } from "../core/sounds.js";
import { chip, paintChips } from "../admin/campaigns.js";

let hydroUrls = [];

// Photo du rappel : tirage communautaire, repli sur mes photos locales.
async function hydroPhoto() {
  if (isLogged()) try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 2500);
    const r = await api("/api/drink-photos/random", { signal: ctl.signal });
    clearTimeout(t);
    if (r.ok) {
      const blob = await r.blob();
      if (blob.size > 0) return { url: URL.createObjectURL(blob), id: r.headers.get("x-photo-id"), theme: r.headers.get("x-photo-theme") || "" };
    }
  } catch { /* repli local */ }
  try {
    const mine = JSON.parse(localStorage.getItem(HYDRO_MINE) || "[]");
    if (mine.length) return { url: mine[Math.floor(Math.random() * mine.length)], id: null };
  } catch { /* ignore */ }
  return { url: null, id: null };
}

let hydroPhotoId = null;
export async function hydroShow() {
  const box = F("hydro-media");
  box.innerHTML = "";
  const { url, id, theme } = await hydroPhoto();
  hydroPhotoId = id;
  if (url) {
    if (url.startsWith("blob:")) hydroUrls.push(url);
    const img = document.createElement("img");
    img.src = url;
    img.alt = "Un conducteur qui boit";
    // Filigrane au nom du compte sur la photo elle-meme (core/protect.js).
    const frame = document.createElement("div");
    frame.className = "wm photo-frame";
    frame.appendChild(img);
    box.appendChild(frame);
    // Photo d'un theme photo : le theme est indique sur la photo.
    if (chip(theme)) { box.insertAdjacentHTML("beforeend", `<p class="photo-theme">Thème photo ${chip(theme)}</p>`); paintChips(box); }
  } else {
    box.innerHTML = `<div class="hdrop">${picto("smiley", "pi-lg")}</div>`;
  }
  const n = getDay().eau;
  F("hydro-today").textContent = n ? `Vos 2 gourdes du jour sont remplies à ${Math.min(100, Math.round((n / 8) * 100))} %.` : "Vos 2 gourdes du jour sont encore vides.";
  popOpen(F("hydro-pop"));
  soundWater();
  updateHydroLike();
}
async function updateHydroLike() {
  const btn = F("hydro-like");
  if (!hydroPhotoId || !isLogged()) { btn.hidden = true; return; }
  btn.hidden = false;
  try {
    const r = await api(`/api/drink-photos/${encodeURIComponent(hydroPhotoId)}/like`);
    if (r.status === 401) return show("auth");
    const s = await r.json();
    btn.textContent = `${s.liked ? "Aimé" : "J'aime"} · ${s.count}`;
  } catch { btn.hidden = true; }
}

function hydroHide() {
  popClose(F("hydro-pop"), () => {
    F("hydro-media").innerHTML = "";
    hydroUrls.forEach((u) => URL.revokeObjectURL(u));
    hydroUrls = [];
  });
}

export function initHydro() {
  // La boisson est comptee dans suivi.js (avec la petite vue du personnage).
  F("hydro-drank").addEventListener("click", hydroHide);
  F("hydro-close").addEventListener("click", () => {
    hydroHide();
  });
  F("hydro-like").addEventListener("click", async () => {
    if (!hydroPhotoId) return;
    try {
      const r = await api(`/api/drink-photos/${encodeURIComponent(hydroPhotoId)}/like`, { method: "POST" });
      if (r.status === 401) return show("auth");
      const s = await r.json();
      F("hydro-like").textContent = `${s.liked ? "Aimé" : "J'aime"} · ${s.count}`;
      likeFx(F("hydro-like"), s.liked);
    } catch { /* ignore */ }
  });
}
