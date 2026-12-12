// Alertes par email du staff (demonstration) : adresse dans « Mon compte » et
// apercu des derniers emails prepares. Le contenu des messages n'y figure
// jamais (chiffre de bout en bout) : seulement qui a ecrit.
import { F, esc } from "../core/util.js";
import { api, getUser } from "../core/auth.js";
import { onShow } from "../core/nav.js";

const when = (s) => new Date(s * 1000).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

async function render() {
  const box = F("acc-alerts");
  const me = getUser();
  box.hidden = !me || me.role !== "staff";
  if (box.hidden) return;
  try {
    const r = await api("/api/me/alerts");
    if (!r.ok) return;
    const a = await r.json();
    F("al-email").value = a.email || "";
    F("al-state").textContent = a.email ? `Activées : ${a.email}` : "Désactivées";
    F("al-off").hidden = !a.email;
    const list = F("al-list");
    list.innerHTML = a.emails.length ? "" : "<p class=\"hint\">Aucun email pour l'instant. Il en arrive un quand quelqu'un écrit à votre service.</p>";
    a.emails.forEach((e) => {
      const d = document.createElement("article");
      d.className = "al-mail";
      d.innerHTML = `<small>À ${esc(e.to)} · ${esc(when(e.at))}</small><strong>${esc(e.subject)}</strong><p>${esc(e.body)}</p>`;
      list.appendChild(d);
    });
  } catch { /* hors ligne */ }
}

async function save(email) {
  const err = F("al-err");
  err.textContent = "";
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err.textContent = "Adresse email invalide."; return; }
  try {
    const r = await api("/api/me/alerts", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
    if (!r.ok) { err.textContent = r.status === 400 ? "Adresse email invalide." : "Enregistrement impossible."; return; }
    render();
  } catch { err.textContent = "Serveur injoignable (hors ligne ?)."; }
}

export function initAlerts() {
  onShow("account", render);
  F("al-save").addEventListener("click", () => save(F("al-email").value.trim()));
  F("al-off").addEventListener("click", () => save(""));
}
