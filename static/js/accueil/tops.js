// Podiums : top 3 des videos et photos les plus likees.
import { F } from "../core/util.js";
import { api } from "../core/auth.js";
import { show, onShow } from "../core/nav.js";
import { chip, paintChips } from "../admin/campaigns.js";

let tUrls = [];

async function blobUrl(path) {
  try {
    const r = await api(path);
    if (r.ok) {
      const url = URL.createObjectURL(await r.blob());
      tUrls.push(url);
      return url;
    }
  } catch { /* ignore */ }
  return null;
}

async function renderTops() {
  tUrls.forEach((u) => URL.revokeObjectURL(u));
  tUrls = [];
  const bv = F("tops-videos"), bp = F("tops-photos");
  bv.innerHTML = "<p>Chargement…</p>";
  bp.innerHTML = "";
  try {
    const [rv, rp] = await Promise.all([api("/api/videos/top"), api("/api/drink-photos/top")]);
    if (rv.status === 401 || rp.status === 401) return show("auth");
    const tv = await rv.json(), tp = await rp.json();
    const medals = ["1er", "2e", "3e"];
    bv.innerHTML = tv.length ? "" : "<p>Pas encore de likes.</p>";
    tv.forEach((v, i) => {
      const cell = document.createElement("div");
      cell.className = "tcell";
      cell.innerHTML = `<span class="tmedal">${medals[i]}</span><video muted playsinline preload="metadata"></video><span class="tmeta"></span>`;
      cell.querySelector(".tmeta").textContent = `${v.name || v.exercise} · ${v.likes} j'aime`;
      const vid = cell.querySelector("video");
      vid.addEventListener("click", function () { this.paused ? this.play() : this.pause(); });
      bv.appendChild(cell);
      blobUrl(`/api/videos/${encodeURIComponent(v.id)}`).then((u) => { if (u) vid.src = u; });
    });
    bp.innerHTML = tp.length ? "" : "<p>Pas encore de likes.</p>";
    tp.forEach((p, i) => {
      const cell = document.createElement("div");
      cell.className = "tcell";
      cell.innerHTML = `<span class="tmedal">${medals[i]}</span><img alt=""><span class="tmeta"></span>`;
      cell.querySelector(".tmeta").textContent = `${p.likes} j'aime`;
      if (chip(p.theme)) { cell.querySelector(".tmeta").insertAdjacentHTML("beforeend", chip(p.theme)); paintChips(cell); }
      const img = cell.querySelector("img");
      bp.appendChild(cell);
      blobUrl(`/api/drink-photos/${encodeURIComponent(p.id)}`).then((u) => { if (u) img.src = u; });
    });
  } catch {
    bv.innerHTML = "<p>Connexion impossible (hors ligne ?).</p>";
  }
}

export function initTops() {
  onShow("tops", renderTops);
}
