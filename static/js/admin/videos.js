// Videos d'exercices (bibliotheque serveur) : ajout, apercu, suppression.
import { F, esc, showToast, safePos, dragFrame } from "../core/util.js";
import { EXERCISES } from "../core/data.js";
import { api } from "../core/auth.js";
import { chip, paintChips, fillSelect, loadCampaigns } from "./campaigns.js";
import { show, onShow } from "../core/nav.js";

let vUrls = [];

async function renderVideos() {
  vUrls.forEach((u) => URL.revokeObjectURL(u));
  vUrls = [];
  const box = F("video-groups");
  box.innerHTML = "<p>Chargement…</p>";
  await loadCampaigns();
  fillSelect(F("v-theme"), { onlyOpen: true, none: "Aucun (toute l'année)" });
  try {
    const r = await api("/api/videos?all=true");
    if (r.status === 401) return show("auth");
    const all = await r.json();
    box.innerHTML = "";
    for (const e of EXERCISES) {
      const list = all.filter((v) => v.exercise === e.key);
      const g = document.createElement("div");
      g.className = "vgroup";
      g.innerHTML = `<h3>${esc(e.name)} (${list.length})</h3>`;
      const lab = document.createElement("label");
      lab.className = "imgpick";
      lab.innerHTML = `Ajouter une vidéo<input type="file" accept="video/*" hidden>`;
      lab.querySelector("input").addEventListener("change", async (ev) => {
        const file = ev.target.files[0];
        if (!file) return;
        lab.firstChild.textContent = "Envoi… ";
        try {
          const fd = new FormData();
          fd.append("exercise", e.key);
          fd.append("theme", F("v-theme").value); // avant le fichier
          fd.append("file", file);
          const r = await api("/api/videos", { method: "POST", body: fd });
          if (r.status === 413) showToast("Vidéo trop lourde (500 Mo max).");
          else if (r.ok) showToast("Vidéo envoyée : elle sera compressée automatiquement.");
          else if (r.status === 415) showToast("Format vidéo non reconnu.");
          else if (!r.ok) showToast("Envoi refusé.");
        } catch { showToast("Serveur injoignable."); }
        renderVideos();
      });
      g.appendChild(lab);
      for (const v of list) {
        const row = document.createElement("div");
        row.className = "vrow";
        const vid = document.createElement("video");
        vid.preload = "metadata";
        vid.muted = true;
        vid.playsInline = true;
        vid.addEventListener("click", function () { this.paused ? this.play() : this.pause(); });
        const nm = document.createElement("span");
        nm.textContent = `${v.name} · ${v.likes} j'aime`;
        if (v.theme) { nm.insertAdjacentHTML("beforeend", chip(v.theme)); paintChips(nm); }
        const del = document.createElement("button");
        del.className = "mini danger";
        del.textContent = "Supprimer";
        del.addEventListener("click", async () => {
          await api(`/api/videos/${encodeURIComponent(v.id)}`, { method: "DELETE" });
          renderVideos();
        });
        const fr = document.createElement("button");
        fr.className = "mini";
        fr.textContent = "Cadrer";
        fr.addEventListener("click", () => openFrame(row, vid, v));
        vid.style.objectPosition = safePos(v.pos);
        row.append(vid, nm, fr, del);
        g.appendChild(row);
        try {
          const rr = await api(`/api/videos/${encodeURIComponent(v.id)}`);
          if (rr.ok) {
            const url = URL.createObjectURL(await rr.blob());
            vUrls.push(url);
            vid.src = url;
          }
        } catch { /* ignore */ }
      }
      box.appendChild(g);
    }
  } catch {
    box.innerHTML = "<p>Connexion impossible (hors ligne ?).</p>";
  }
}

export function initVideos() {
  onShow("videos", renderVideos);
}

// Cadrage : la video remplit l'ecran du telephone pendant la seance ; on
// choisit la partie gardee en faisant glisser un apercu au format portrait.
function openFrame(row, vid, v) {
  row.parentElement.querySelector(".vframe")?.remove();
  let pos = safePos(v.pos);
  const box = document.createElement("div");
  box.className = "vframe";
  box.innerHTML = `<p class="hint">Faites glisser la vidéo : la zone visible ici est celle de l'écran du téléphone.</p>
    <div class="vframe-phone"><video muted loop playsinline autoplay></video></div>
    <div class="row"><button class="primary" type="button">Enregistrer</button><button class="ghost" type="button">Recentrer</button><button class="ghost" type="button">Annuler</button></div>`;
  const pv = box.querySelector("video");
  pv.src = vid.src;
  const apply = () => { pv.style.objectPosition = pos; };
  apply();
  dragFrame(box.querySelector(".vframe-phone"), () => pos, (p) => { pos = p; apply(); });
  const [save, center, cancel] = box.querySelectorAll(".row button");
  center.addEventListener("click", () => { pos = ""; apply(); });
  cancel.addEventListener("click", () => box.remove());
  save.addEventListener("click", async () => {
    const r = await api(`/api/videos/${encodeURIComponent(v.id)}/pos`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pos }) }).catch(() => null);
    if (!r?.ok) return showToast("Cadrage non enregistré.");
    v.pos = pos;
    vid.style.objectPosition = pos;
    box.remove();
    showToast("Cadrage enregistré.");
  });
  row.after(box);
}
