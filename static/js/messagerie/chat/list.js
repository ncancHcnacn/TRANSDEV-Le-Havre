// Liste des conversations (et volet gauche sur PC).
import { F, esc, picto } from "../../core/util.js";
import { api, getUser } from "../../core/auth.js";
import { show } from "../../core/nav.js";
import { decryptMsg } from "../crypto.js";
import { openComposer, openNewConv } from "./compose.js";
import { availText, currentOff, fmtWhen, staffOpen } from "./dispo.js";
import { FN_LABEL, FN_PICTO, S, subj } from "./index.js";
import { leftOf, openThread } from "./thread.js";

export const desk = () => matchMedia("(min-width: 1024px)").matches;

// Liste : nouveaux interlocuteurs (ou outils du staff) puis mes conversations.
export function renderList(me, threads, box) {
  F("chat-side").hidden = !desk();
  if (box === F("chat-side")) box.innerHTML = "";
  const head = (t) => { const h = document.createElement("h2"); h.className = "chat-sec"; h.textContent = t; box.appendChild(h); };
  if (me.role === "staff") {
    const nb = document.createElement("button");
    nb.className = "guide-btn";
    nb.innerHTML = `<span class="g-ico">${picto("envoi")}</span><span class="g-txt">Nouveau message<small>À un compte ou à plusieurs en même temps</small></span><span class="chev">›</span>`;
    nb.addEventListener("click", openComposer);
    const hb = document.createElement("button");
    hb.className = "guide-btn";
    hb.innerHTML = `<span class="g-ico">${picto("calendrier")}</span><span class="g-txt">Mes horaires et absences<small>Disponibilités affichées aux conducteurs</small></span><span class="chev">›</span>`;
    hb.addEventListener("click", () => show("hours"));
    box.append(nb, hb);
  } else {
    const reach = S.STAFF.filter((x) => x.function);
    head("Nouvelle conversation");
    if (!reach.length) box.insertAdjacentHTML("beforeend", "<p>Aucun interlocuteur joignable pour l'instant.</p>");
    reach.forEach((x) => {
      const off = currentOff(x);
      const av = availText([x]);
      const sub = [off && !staffOpen(x.hours, x.timeoff) ? off.label : "", av, x.hours ? x.hours.label : ""].filter(Boolean).join(" · ");
      const b = document.createElement("button");
      b.className = "guide-btn" + (av.startsWith("Disponible maintenant") ? " is-open" : "");
      b.innerHTML = `<span class="g-ico">${picto(FN_PICTO[x.function] || "bulle")}</span><span class="g-txt">${esc(x.display)} · ${esc(FN_LABEL[x.function] || "")}<small>${esc(sub)}</small></span><span class="chev">›</span>`;
      b.addEventListener("click", () => openNewConv({ role: x.function, user: null, title: `${x.display} · ${FN_LABEL[x.function] || ""}` }));
      box.appendChild(b);
    });
  }
  head("Mes conversations");
  if (!threads.length) box.insertAdjacentHTML("beforeend", "<p>Aucune conversation pour l'instant.</p>");
  threads.forEach((t) => box.appendChild(threadBtn(me, t)));
  markActive();
}

// PC : conversation ouverte surlignee dans la liste.
export function markActive() {
  F("chat-side").querySelectorAll(".conv-btn").forEach((b) => b.classList.toggle("is-active", b.dataset.id === S.THREAD?.id));
}

// PC : liste a jour (nouvelle conversation, compteur) sans recharger la page.
export async function refreshSide() {
  if (!desk()) return;
  const me = getUser();
  try {
    const r = await api("/api/threads");
    if (!r.ok) return;
    const threads = await r.json();
    await decryptSubjects(me, threads);
    renderList(me, threads, F("chat-side"));
  } catch { /* hors ligne */ }
}

// Objets des conversations, dechiffres sur cet appareil.
export async function decryptSubjects(me, threads) {
  for (const t of threads) {
    if (!t.subject) subj.set(t.id, "");
    else if (subj.get(t.id) == null) subj.set(t.id, await decryptMsg(me, t.subject));
  }
}

const subjectOf = (id) => {
  const v = subj.get(id);
  return v === "" ? "Conversation" : v == null ? "Objet illisible sur cet appareil" : v;
};

function threadBtn(me, t) {
  const b = document.createElement("button");
  b.className = "guide-btn conv-btn";
  const who = threadTitle(me, t);
  const n = `${t.count} message${t.count > 1 ? "s" : ""}`;
  b.innerHTML = `<span class="g-ico">${picto(isMember(me, t.role) ? "bulle" : FN_PICTO[t.role] || "bulle")}</span><span class="g-txt">${esc(subjectOf(t.id))}<small>${esc(who)} · ${n} · ${esc(fmtWhen(t.last_at))}</small><small class="conv-exp">Supprimée ${esc(leftOf(t.exp))}</small></span><span class="chev">›</span>`;
  b.dataset.id = t.id;
  b.addEventListener("click", () => openThread(toThread(me, t)));
  return b;
}

export const toThread = (me, t) => ({ id: t.id, role: t.role, user: t.user_id, title: threadTitle(me, t), subject: subjectOf(t.id), env: t.subject, exp: t.exp });

// Je suis du cote de la fonction du fil (je designe l'interlocuteur).
export const isMember = (me, role) => me.role === "staff" && me.function === role;

const threadTitle = (me, t) => (t.role === me.function && me.role === "staff" ? t.display : `${t.display} · ${FN_LABEL[t.role] || ""}`);
