// Moderation des photos boisson partagees (staff).
import { F, esc, fileToDataUrl, dataURLtoBlob } from "../core/util.js";
import { api } from "../core/auth.js";
import { show, onShow } from "../core/nav.js";
import { chip, paintChips, fillSelect, loadCampaigns, mediaTheme, currentTheme, until } from "./campaigns.js";

let pUrls = [];

async function renderPhotos() {
  pUrls.forEach((u) => URL.revokeObjectURL(u));
  pUrls = [];
  const box = F("photo-grid");
  box.innerHTML = "<p>Chargement…</p>";
  await loadCampaigns();
  fillSelect(F("ph-theme"), { onlyOpen: true, none: "Aucun (toute l'année)" });
  // Theme photo en cours : rappele en haut et propose pour les envois.
  const cur = currentTheme();
  F("ph-now").innerHTML = cur ? `Thème photo en cours : ${chip(cur.id)} jusqu'au ${esc(until(cur))}` : "Aucun thème photo en cours.";
  paintChips(F("ph-now"));
  if (cur && !F("ph-theme").dataset.touched) F("ph-theme").value = cur.id;
  try {
    const r = await api("/api/drink-photos");
    if (r.status === 401) return show("auth");
    if (r.status === 403) { box.innerHTML = "<p>Réservé au staff.</p>"; return; }
    const list = await r.json();
    F("photo-count").textContent = list.length ? `${list.length} photo${list.length > 1 ? "s" : ""}` : "Aucune photo partagée.";
    box.innerHTML = "";
    for (const id of list) {
      const cell = document.createElement("div");
      cell.className = "pcell";
      const img = document.createElement("img");
      img.alt = "";
      const del = document.createElement("button");
      del.className = "mini danger";
      del.textContent = "Retirer";
      del.title = "Supprimer";
      del.addEventListener("click", async () => {
        await api(`/api/drink-photos/${encodeURIComponent(id)}`, { method: "DELETE" });
        renderPhotos();
      });
      cell.append(img, del);
      const th = mediaTheme("photo:" + id);
      if (th) { cell.insertAdjacentHTML("beforeend", chip(th)); paintChips(cell); }
      box.appendChild(cell);
      try {
        const rr = await api(`/api/drink-photos/${encodeURIComponent(id)}`);
        if (rr.ok) {
          const url = URL.createObjectURL(await rr.blob());
          pUrls.push(url);
          img.src = url;
        }
      } catch { /* ignore */ }
    }
  } catch {
    box.innerHTML = "<p>Connexion impossible (hors ligne ?).</p>";
  }
}

export function initPhotos() {
  onShow("photos", renderPhotos);
  F("ph-theme").addEventListener("change", (e) => { e.target.dataset.touched = "1"; });
  F("photo-add").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    F("photo-status").textContent = "Envoi…";
    try {
      const fd = new FormData();
      fd.append("theme", F("ph-theme").value); // avant la photo
      fd.append("photo", dataURLtoBlob(await fileToDataUrl(file, 1000)), "boisson.jpg");
      const r = await api("/api/drink-photos", { method: "POST", body: fd });
      F("photo-status").textContent = r.ok ? "Photo publiée dans les rappels." : "Envoi refusé.";
      if (r.ok) renderPhotos();
    } catch { F("photo-status").textContent = "Envoi impossible (hors ligne ?)."; }
    e.target.value = "";
  });
}
