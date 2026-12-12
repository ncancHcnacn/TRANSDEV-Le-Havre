// Conversation ouverte : messages, delai de suppression, suppression d'un message.
import { F, esc } from "../../core/util.js";
import { api, getUser } from "../../core/auth.js";
import { show } from "../../core/nav.js";
import { decryptMsg } from "../crypto.js";
import { isVoice, voiceOf, fmtSecs } from "../voice.js";
import { availText, fmtWhen } from "./dispo.js";
import { S, loadRoot, openConvById, plain, staffOf, syncHistory, ttlOptions } from "./index.js";
import { desk, isMember, markActive, refreshSide } from "./list.js";
import { clearTyping, loadTyping } from "./typing.js";
import { stopVoice } from "./vocal.js";

export function openThread(t) {
  S.COMPOSING = false;
  S.THREAD = t;
  S.lastSig = ""; // nouveau fil : toujours redessiner
  F("chat-msgs").innerHTML = "";
  F("chat-err").textContent = "";
  F("chat-pick").hidden = true;
  F("chat-thread").hidden = false;
  F("chat-title").textContent = t.subject;
  renderMeta();
  loadThread();
  startPoll();
  markActive();
  if (desk() && !F("chat-side").querySelector(`[data-id="${CSS.escape(t.id)}"]`)) refreshSide();
}

// Sous le titre : interlocuteur, sa disponibilite, date de suppression.
function renderMeta() {
  if (!S.THREAD) return;
  const me = getUser();
  const av = isMember(me, S.THREAD.role) ? "" : availText(staffOf(S.THREAD.role));
  F("chat-meta").innerHTML = `Avec <strong>${esc(S.THREAD.title)}</strong>${av ? ` · <span class="conv-av">${esc(av)}</span>` : ""}`;
  F("chat-ttl").innerHTML = `<option value="" selected>${esc(leftOf(S.THREAD.exp))}</option>${ttlOptions(-1)}`;
}

// Nouveau delai de suppression (compte a partir de maintenant).
export async function changeTtl(e) {
  const ttl = Number(e.target.value);
  if (!S.THREAD || !ttl) return;
  try {
    const r = await api(`/api/convs/${encodeURIComponent(S.THREAD.id)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ttl }) });
    if (r.status === 401) return show("auth");
    if (!r.ok) throw new Error("ttl");
    S.THREAD.exp = await r.json();
    S.lastSig = "";
  } catch {
    F("chat-err").textContent = "Modification impossible (hors ligne ?).";
  }
  renderMeta();
}

// Quitte la conversation ouverte (sans recharger la liste).
export function leaveThread() {
  if (S.recording) stopVoice(false);
  S.COMPOSING = false;
  clearTyping();
  S.THREAD = null;
  S.lastSig = "";
  stopPoll();
  F("chat-auto")?.remove();
  F("chat-thread").hidden = true;
  F("chat-pick").hidden = false;
  markActive();
}

export function closeThread() {
  leaveThread();
  F("chat-title").textContent = "Discuter";
  loadRoot();
}

function bubble(m, me, text) {
  const mine = m.from === me.id;
  const d = document.createElement("div");
  d.className = "msg" + (mine ? " mine" : "") + (text === null ? " locked" : "");
  const who = document.createElement("small");
  who.textContent = `${mine ? "Moi" : m.from_display} · ${fmtWhen(m.at)}`;
  d.appendChild(who);
  const v = isVoice(text) ? voiceOf(m.id, text) : null;
  if (v) {
    d.classList.add("voice");
    const a = document.createElement("audio");
    a.controls = true;
    a.preload = "metadata";
    a.src = v.url;
    a.setAttribute("aria-label", `Message vocal de ${fmtSecs(v.secs)}`);
    const lab = document.createElement("span");
    lab.className = "voice-lab";
    lab.textContent = `Message vocal · ${fmtSecs(v.secs)}`;
    d.append(lab, a);
  } else {
    const p = document.createElement("p");
    p.textContent = text === null ? "Message pas encore disponible sur cet appareil : il s'affichera dès que vous ouvrirez cette conversation sur votre autre appareil."
      : isVoice(text) ? "Message vocal illisible." : text;
    d.appendChild(p);
  }
  if (mine) {
    const del = document.createElement("button");
    del.className = "msg-del";
    del.textContent = "Supprimer";
    del.setAttribute("aria-label", "Supprimer ce message pour tout le monde");
    del.addEventListener("click", () => deleteMsg(m.id));
    d.appendChild(del);
  }
  return d;
}

// "dans 5 j" (suppression de la conversation).
export const leftOf = (exp) => fmtLeft(exp).replace("s'efface ", "");

// Temps restant avant effacement automatique.
function fmtLeft(exp) {
  const s = exp - Date.now() / 1000;
  if (s < 60) return "s'efface maintenant";
  if (s < 3600) return `s'efface dans ${Math.ceil(s / 60)} min`;
  if (s < 86400) return `s'efface dans ${Math.round(s / 3600)} h`;
  return `s'efface dans ${Math.round(s / 86400)} j`;
}

async function deleteMsg(id) {
  if (!confirm("Supprimer ce message pour tout le monde ?")) return;
  try {
    const r = await api(`/api/chat/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (r.status === 401) return show("auth");
    if (!r.ok && r.status !== 404) throw new Error("del");
    plain.delete(id);
    S.lastSig = "";
    loadThread();
  } catch {
    F("chat-err").textContent = "Suppression impossible (hors ligne ?).";
  }
}

export function threadQuery(t = S.THREAD) {
  const me = getUser();
  const q = `role=${encodeURIComponent(t.role)}`;
  return isMember(me, t.role) ? `${q}&user=${encodeURIComponent(t.user)}` : q;
}

export async function loadThread() {
  if (!S.THREAD) return;
  const me = getUser();
  const current = S.THREAD;
  try {
    // Les enveloppes deja dechiffrees ne sont pas retelechargees (messages vocaux).
    const r = await api(`/api/chat?conv=${encodeURIComponent(current.id)}&since=${sinceOf(current)}`);
    if (r.status === 401) return show("auth");
    if (r.status === 404 || r.status === 403) { if (S.THREAD === current) openConvById(current.id); return; }
    if (!r.ok) return;
    const msgs = await r.json();
    known.set(current.id, msgs.map((m) => ({ id: m.id, at: m.at })));
    if (S.THREAD !== current) return; // fil change pendant la requete
    // La minute fait partie de la signature : les durees restantes se mettent a jour.
    for (const m of msgs) {
      if (plain.get(m.id) == null) plain.set(m.id, await decryptMsg(me, m.payload));
    }
    if (S.THREAD !== current) return;
    const sig = msgs.map((m) => m.id + (plain.get(m.id) == null ? "?" : "")).join(",") + ":" + Math.floor(Date.now() / 60000);
    if (sig === S.lastSig) return;
    S.lastSig = sig;
    renderMeta();
    const box = F("chat-msgs");
    const auto = F("chat-auto"); // reponse automatique : conservee au redessin
    box.innerHTML = "";
    msgs.forEach((m) => box.appendChild(bubble(m, me, plain.get(m.id))));
    syncHistory(msgs);
    if (auto) box.appendChild(auto);
    box.scrollTop = box.scrollHeight;
  } catch { /* hors ligne : on garde l'existant */ }
}

function startPoll() {
  stopPoll();
  S.pollTimer = setInterval(() => loadThread(), 4000);
  S.typingTimer = setInterval(() => loadTyping(), 2000);
  loadTyping();
}

export function stopPoll() {
  if (S.pollTimer) clearInterval(S.pollTimer);
  if (S.typingTimer) clearInterval(S.typingTimer);
  S.pollTimer = S.typingTimer = null;
  F("chat-typing").hidden = true;
}

// Date a partir de laquelle le serveur doit renvoyer les enveloppes : tout ce
// qui precede est deja dechiffre ici (sinon on garde tout).
const known = new Map(); // fil -> [{id, at}] du dernier chargement

function sinceOf(t) {
  const list = known.get(t.id) || [];
  const missing = list.filter((m) => plain.get(m.id) == null).map((m) => m.at);
  if (!list.length) return 0;
  return missing.length ? Math.min(...missing) : Math.max(...list.map((m) => m.at));
}
