// Administration de la messagerie : comptes que les conducteurs peuvent contacter.
import { F, esc } from "../core/util.js";
import { api } from "../core/auth.js";
import { show, onShow } from "../core/nav.js";

const FN = { infirmiere: "Infirmière", prevention: "Prévention", chef_equipe: "Manager de proximité" };

async function render() {
  const box = F("ca-list");
  F("ca-err").textContent = "";
  box.innerHTML = "<p>Chargement…</p>";
  try {
    const r = await api("/api/staff");
    if (r.status === 401) return show("auth");
    const staff = (await r.json()).filter((s) => s.function);
    box.innerHTML = "";
    staff.forEach((s) => {
      const row = document.createElement("label");
      row.className = "ca-item" + (s.contactable ? "" : " off");
      row.innerHTML = `<input type="checkbox"${s.contactable ? " checked" : ""}><span><strong>${esc(s.display)}</strong><small>${esc(FN[s.function] || s.function)} · ${esc(s.hours ? s.hours.label : "horaires non renseignés")} · ${s.contactable ? "joignable" : "non joignable"}</small></span>`;
      const cb = row.querySelector("input");
      cb.addEventListener("change", async () => {
        cb.disabled = true;
        try {
          const rr = await api(`/api/staff/${encodeURIComponent(s.id)}/contact`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contactable: cb.checked }) });
          if (!rr.ok) throw new Error();
        } catch {
          F("ca-err").textContent = "Modification impossible (hors ligne ?).";
        }
        render();
      });
      box.appendChild(row);
    });
  } catch {
    box.innerHTML = "<p>Connexion impossible (hors ligne ?).</p>";
  }
}

export function initChatAdmin() {
  onShow("chatadmin", render);
}
