// Administration des comptes : liste et suppression definitive.
import { F, esc } from "../core/util.js";
import { api, getUser } from "../core/auth.js";
import { show, onShow } from "../core/nav.js";

const FN = { infirmiere: "Infirmière", prevention: "Prévention", chef_equipe: "Manager de proximité" };
let users = [];
const norm = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function paint() {
  const box = F("ua-list");
  const q = norm(F("ua-search").value.trim());
  const list = users.filter((u) => !q || norm(`${u.display} ${u.matricule}`).includes(q));
  box.innerHTML = list.length ? "" : "<p>Aucun compte.</p>";
  list.forEach((u) => {
    const row = document.createElement("div");
    row.className = "ca-item ua-item";
    const what = u.role === "staff" ? `Staff${u.function ? " · " + (FN[u.function] || u.function) : ""}` : "Conducteur";
    row.innerHTML = `<span><strong>${esc(u.display)}</strong><small>Matricule ${esc(u.matricule)} · ${esc(what)}</small></span><button type="button" class="mini danger">Supprimer</button>`;
    row.querySelector("button").addEventListener("click", () => removeUser(u));
    box.appendChild(row);
  });
}

async function removeUser(u) {
  if (!confirm(`Supprimer définitivement le compte de ${u.display} (matricule ${u.matricule}) ?\n\nSes conversations, ses messages et ses sessions seront effacés. Cette action est irréversible.`)) return;
  F("ua-err").textContent = "";
  try {
    const r = await api(`/api/users/${encodeURIComponent(u.id)}`, { method: "DELETE" });
    if (r.status === 401) return show("auth");
    if (r.status === 409) { F("ua-err").textContent = "C'est le dernier compte d'administration : il ne peut pas être supprimé."; return; }
    if (!r.ok && r.status !== 404) throw new Error();
    users = users.filter((x) => x.id !== u.id);
    paint();
  } catch {
    F("ua-err").textContent = "Suppression impossible (hors ligne ?).";
  }
}

async function render() {
  F("ua-err").textContent = "";
  F("ua-list").innerHTML = "<p>Chargement…</p>";
  try {
    const r = await api("/api/users");
    if (r.status === 401) return show("auth");
    if (!r.ok) throw new Error();
    users = (await r.json()).filter((u) => u.id !== getUser()?.id);
    paint();
  } catch {
    F("ua-list").innerHTML = "<p>Connexion impossible (hors ligne ?).</p>";
  }
}

export function initUserAdmin() {
  onShow("uadmin", render);
  F("ua-search").addEventListener("input", paint);
}
