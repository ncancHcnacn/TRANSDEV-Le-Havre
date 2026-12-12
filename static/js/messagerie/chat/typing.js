// Indicateur « en train d'ecrire ».
import { F, esc } from "../../core/util.js";
import { api } from "../../core/auth.js";
import { S } from "./index.js";

// "En train d'ecrire" : signal envoye au plus toutes les 2,5 s pendant la
// frappe, lu toutes les 2 s. Seul le nom circule, jamais le texte.
export function pingTyping() {
  if (!S.THREAD || Date.now() - S.lastTypingPing < 2500) return;
  S.lastTypingPing = Date.now();
  api(`/api/chat/typing?conv=${encodeURIComponent(S.THREAD.id)}`, { method: "POST" }).catch(() => {});
}

export function clearTyping() {
  S.lastTypingPing = 0;
  if (S.THREAD) api(`/api/chat/typing?conv=${encodeURIComponent(S.THREAD.id)}`, { method: "DELETE" }).catch(() => {});
}

export async function loadTyping() {
  const el = F("chat-typing");
  if (!S.THREAD) { el.hidden = true; return; }
  const current = S.THREAD;
  try {
    const r = await api(`/api/chat/typing?conv=${encodeURIComponent(S.THREAD.id)}`);
    if (!r.ok || S.THREAD !== current) return;
    const who = await r.json();
    el.hidden = !who.length;
    if (who.length) el.innerHTML = `<span class="dots3"><i></i><i></i><i></i></span> ${esc(who.join(", "))} ${who.length > 1 ? "écrivent" : "écrit"}…`;
  } catch { el.hidden = true; }
}
