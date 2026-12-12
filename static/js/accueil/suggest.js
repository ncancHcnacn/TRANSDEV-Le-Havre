// Boite a suggestions anonyme : depot (tout compte) et lecture (staff).
import { F, esc, showToast } from "../core/util.js";
import { api } from "../core/auth.js";
import { show, onShow } from "../core/nav.js";

const day = (d) => new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long" });

async function loadAdmin() {
  F("sa-err").textContent = "";
  const box = F("sa-list");
  try {
    const r = await api("/api/suggestions");
    if (r.status === 401) return show("auth");
    if (!r.ok) throw new Error();
    const list = await r.json();
    box.innerHTML = list.length ? "" : '<p class="hint">Aucune suggestion pour le moment.</p>';
    list.forEach((s) => {
      const it = document.createElement("article");
      it.className = "sa-item";
      it.innerHTML = `<small>${esc(day(s.day))}</small><p>${esc(s.text)}</p><button class="mini">Traitée</button>`;
      it.querySelector("button").addEventListener("click", async () => {
        const d = await api(`/api/suggestions/${encodeURIComponent(s.id)}`, { method: "DELETE" }).catch(() => null);
        if (!d?.ok) return showToast("Action impossible.");
        it.classList.add("gone");
        setTimeout(loadAdmin, 250);
      });
      box.appendChild(it);
    });
  } catch { F("sa-err").textContent = "Serveur injoignable."; }
}

export function initSuggest() {
  const txt = F("sg-text");
  const count = () => { F("sg-count").textContent = `${txt.value.length} / 1000`; };
  txt.addEventListener("input", count);
  onShow("suggest", () => { F("sg-err").textContent = ""; count(); });
  onShow("sadmin", loadAdmin);
  F("sg-send").addEventListener("click", async () => {
    const text = txt.value.trim();
    F("sg-err").textContent = "";
    if (text.length < 3) return (F("sg-err").textContent = "Écrivez quelques mots.");
    F("sg-send").disabled = true;
    try {
      const r = await api("/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      if (r.status === 401) return show("auth");
      if (r.status === 429) F("sg-err").textContent = "Limite de 5 suggestions par jour atteinte. Merci !";
      else if (!r.ok) F("sg-err").textContent = "Envoi refusé.";
      else { txt.value = ""; count(); showToast("Merci ! Suggestion envoyée anonymement."); show("home"); }
    } catch { F("sg-err").textContent = "Hors ligne : réessayez plus tard."; }
    finally { F("sg-send").disabled = false; }
  });
}
