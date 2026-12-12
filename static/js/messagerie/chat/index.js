// Messagerie chiffree de bout en bout : conversations separees, chacune avec
// son objet (chiffre) et sa date de suppression ; prochaine disponibilite des
// interlocuteurs ; nouveau message du staff a un ou plusieurs comptes.
import { track } from "../../core/stats.js";
import { F, esc, picto } from "../../core/util.js";
import { api, getUser, setUser } from "../../core/auth.js";
import { show, onShow } from "../../core/nav.js";
import { cryptoAvailable, ensurePublished, encryptFor, fingerprint, myKeys, rewrapFor, vaultKey } from "../crypto.js";
import { canRecord } from "../voice.js";
import { requestCall } from "../calls.js";
import { changeCodePanel, vaultPanel } from "./code.js";
import { availText, currentOff, fmtDateFR, staffOpen } from "./dispo.js";
import { decryptSubjects, desk, isMember, renderList, toThread } from "./list.js";
import { changeTtl, closeThread, loadThread, openThread, stopPoll, threadQuery } from "./thread.js";
import { clearTyping, pingTyping } from "./typing.js";
import { startVoice, stopVoice } from "./vocal.js";

// Etat partage de la messagerie : conversation ouverte, interlocuteurs, minuteries.
export const S = {
  STAFF: [],
  THREAD: null, // conversation ouverte : {id, role, user, title, subject, env, exp}
  COMPOSING: false, // ecran "Nouveau message" ouvert
  pollTimer: null,
  lastSig: "", // signature du dernier rendu (evite de redessiner pour rien)
  myDevs: { at: 0, list: [], q: "" },
  VAULT: undefined, // coffre sur le serveur : {dev, vault} ou null
  synced: false,
  typingTimer: null,
  lastTypingPing: 0,
  recording: null,
};

export const FN_PICTO = { infirmiere: "sante", prevention: "oeil", chef_equipe: "bus" };

export const FN_LABEL = { infirmiere: "Infirmière", prevention: "Prévention", chef_equipe: "Manager de proximité" };

export const plain = new Map();    // id message -> texte dechiffre (memoire uniquement)

export const subj = new Map();     // id conversation -> objet dechiffre (memoire uniquement)

// Delais de suppression d'une conversation (secondes), comme le serveur.
const TTLS = [[3600, "1 heure"], [86400, "24 heures"], [604800, "7 jours"], [2592000, "30 jours"]];

export const ttlOptions = (sel) => TTLS.map(([v, l]) => `<option value="${v}"${v === sel ? " selected" : ""}>dans ${l}</option>`).join("");

export const savedTtl = () => { const v = Number(localStorage.getItem("monespace-chat-ttl")); return TTLS.some(([x]) => x === v) ? v : 86400; };

export const staffOf = (role) => S.STAFF.filter((x) => x.function === role);

function setStatus(text) {
  const box = F("chat-pick");
  box.innerHTML = "";
  const p = document.createElement("p");
  p.textContent = text;
  box.appendChild(p);
}

// Bandeau "chiffre de bout en bout" + mes appareils (PC, telephone...).
async function renderE2EBadge() {
  const me = getUser();
  const el = F("chat-e2e");
  try {
    const k = await myKeys(me.id);
    const devs = me.devices || [];
    el.innerHTML = `<details><summary>${picto("cadenas")} Privé et chiffré <span class="e2e-more">En savoir plus</span></summary>
      <ul class="e2e-pts"><li>Seuls vous et votre interlocuteur lisez les messages : ni le serveur, ni la hiérarchie.</li>
      <li>L'infirmière est tenue au secret médical.</li>
      <li>Chaque conversation s'efface à la date choisie.</li></ul>
      <p class="hint">Lisible sur ${devs.length} appareil${devs.length > 1 ? "s" : ""} · clé ${esc(await fingerprint(k.pub))}</p>
      <ul class="devs"></ul></details>`;
    const ul = el.querySelector(".devs");
    if (S.VAULT && (await vaultKey(me.id))?.dev === S.VAULT.dev) {
      const ch = document.createElement("button");
      ch.className = "mini";
      ch.textContent = "Changer mon code de messagerie";
      ch.addEventListener("click", () => { el.querySelector("details").open = false; F("chat-pick").prepend(changeCodePanel(me)); });
      el.querySelector("details").appendChild(ch);
    }
    devs.forEach((d) => {
      const li = document.createElement("li");
      const self = d.id === k.dev;
      li.innerHTML = `<span>${esc(d.label || "Appareil")}${self ? " <b>(cet appareil)</b>" : ""}<small>${d.at ? "ajouté le " + new Date(d.at * 1000).toLocaleDateString("fr-FR") : ""}</small></span>`;
      if (!self && !d.id.startsWith("v-")) {
        const rm = document.createElement("button");
        rm.className = "mini danger";
        rm.textContent = "Retirer";
        rm.addEventListener("click", async () => {
          if (!confirm(`Retirer « ${d.label || "Appareil"} » ? Il ne pourra plus lire les nouveaux messages.`)) return;
          const r = await api(`/api/me/devices/${encodeURIComponent(d.id)}`, { method: "DELETE" });
          if (r.ok) { setUser(await r.json()); renderE2EBadge(); }
        });
        li.appendChild(rm);
      }
      ul.appendChild(li);
    });
  } catch {
    el.innerHTML = `${picto("cadenas")} Privé et chiffré`;
  }
}

// Historique multi-appareils : les messages que CET appareil sait lire sont
// rendus lisibles sur mes autres appareils qui n'en ont pas la cle.
export async function syncHistory(msgs) {
  const me = getUser();
  try {
    if (S.myDevs.q !== threadQuery() || Date.now() - S.myDevs.at > 30000) {
      const r = await api(`/api/chat/keys?${threadQuery()}`);
      if (!r.ok) return;
      S.myDevs = { at: Date.now(), q: threadQuery(), list: (await r.json()).filter((d) => d.user === me.id) };
    }
    if (S.myDevs.list.length < 2) return;
    for (const m of msgs) {
      if (plain.get(m.id) == null) continue;
      const keys = await rewrapFor(me, m.payload, S.myDevs.list);
      if (keys) await api(`/api/chat/${encodeURIComponent(m.id)}/keys`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keys }) });
    }
    const t = S.THREAD;
    if (t?.env && subj.get(t.id) != null && !t.synced) {
      t.synced = true;
      const keys = await rewrapFor(me, t.env, S.myDevs.list);
      if (keys) await api(`/api/convs/${encodeURIComponent(t.id)}/keys`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keys }) });
    }
  } catch { /* reessai au prochain chargement */ }
}

export async function loadRoot() {
  const me = getUser();
  if (!me) return show("auth");
  if (!cryptoAvailable()) {
    setStatus("Chat indisponible : le chiffrement exige une connexion sécurisée (HTTPS) ou l'application mobile.");
    return;
  }
  setStatus("Chargement…");
  try {
    if (!(await ensurePublished(me, api, setUser))) { setStatus("Impossible d'activer le chiffrement (hors ligne ?)."); return; }
    const [rs, rt] = await Promise.all([api("/api/staff"), api("/api/threads")]);
    if (rs.status === 401 || rt.status === 401) return show("auth");
    S.STAFF = rs.ok ? await rs.json() : [];
    const threads = rt.ok ? await rt.json() : [];
    await decryptSubjects(me, threads);
    const vp = await vaultPanel(me);
    renderE2EBadge();
    syncAll(me);
    const box = F("chat-pick");
    box.innerHTML = "";
    if (vp) box.appendChild(vp);
    // PC : liste a gauche (toujours visible), conversation a droite.
    if (desk()) box.insertAdjacentHTML("beforeend", `<p class="chat-empty">${picto("bulle", "pi-lg")}<span>Choisissez une conversation ou un interlocuteur.</span></p>`);
    renderList(me, threads, desk() ? F("chat-side") : box);
  } catch {
    setStatus("Connexion impossible (hors ligne ?).");
  }
}

// Rend tout l'historique que CET appareil sait lire lisible aussi sur mes
// autres appareils et dans le coffre (une fois par session, en arriere-plan) :
// plus besoin de rouvrir chaque conversation sur l'ancien appareil.
export async function syncAll(me, force = false) {
  if ((S.synced && !force) || !getUser()) return;
  S.synced = true;
  try {
    const k = await myKeys(me.id);
    const others = (getUser().devices || []).filter((x) => x.id !== k.dev && x.pubkey);
    if (!others.length) return;
    const post = (url, keys) => api(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keys }) });
    const threads = await (await api("/api/threads")).json();
    for (const t of threads) {
      if (t.subject) {
        const keys = await rewrapFor(me, t.subject, others);
        if (keys) await post(`/api/convs/${encodeURIComponent(t.id)}/keys`, keys);
      }
      const r = await api(`/api/chat?conv=${encodeURIComponent(t.id)}&peek=true`);
      if (!r.ok) continue;
      for (const m of await r.json()) {
        const keys = await rewrapFor(me, m.payload, others);
        if (keys) await post(`/api/chat/${encodeURIComponent(m.id)}/keys`, keys);
      }
    }
  } catch { S.synced = false; /* reessai au prochain passage */ }
}

// Chiffre et envoie un message : dans la conversation t.id, ou dans une
// nouvelle conversation (neu = {subject, ttl}). Renvoie le message, false si
// personne ne peut le lire (messagerie pas activee), null en cas d'echec.
export async function sendTo(me, t, text, neu = null) {
  try {
    const rk = await api(`/api/chat/keys?${threadQuery(t)}`);
    if (rk.status === 401) { show("auth"); return null; }
    if (!rk.ok) return null;
    const recips = await rk.json();
    if (!recips.some((x) => x.user !== me.id && x.pubkey)) return false;
    const payload = await encryptFor(me, recips, text);
    const body = neu
      ? { role: t.role, ...(isMember(me, t.role) ? { to: t.user } : {}), payload, subject: await encryptFor(me, recips, neu.subject), ttl: neu.ttl }
      : { conv: t.id, payload };
    const r = await api("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) return null;
    const msg = await r.json();
    plain.set(msg.id, text);
    if (neu) subj.set(msg.conv, neu.subject);
    return msg;
  } catch { return null; }
}

// Ouvre une conversation d'apres son id (notification, conversation creee).
export async function openConvById(id) {
  const me = getUser();
  try {
    const [rs, rt] = await Promise.all([S.STAFF.length ? null : api("/api/staff"), api("/api/threads")]);
    if (rs?.ok) S.STAFF = await rs.json();
    const t = rt.ok ? (await rt.json()).find((x) => x.id === id) : null;
    if (!t) { closeThread(); setTimeout(() => { F("chat-pick").insertAdjacentHTML("afterbegin", "<p class=\"err\">Cette conversation a été supprimée.</p>"); }, 300); return; }
    await decryptSubjects(me, [t]);
    openThread(toThread(me, t));
  } catch { /* hors ligne */ }
}

async function sendText() {
  const input = F("chat-input");
  const text = input.value.trim();
  if (!text || !S.THREAD) return;
  clearTyping();
  F("chat-send").disabled = true;
  try {
    if (await sendPlain(text)) input.value = "";
    else if (!F("chat-err").textContent) F("chat-err").textContent = "Envoi impossible (hors ligne ?). Votre texte est conservé.";
  } finally {
    F("chat-send").disabled = false;
  }
}

// Chiffre et envoie un message (texte ou vocal) dans la conversation ouverte.
export async function sendPlain(text) {
  track("chat_message", S.THREAD.role);
  const me = getUser();
  F("chat-err").textContent = "";
  const msg = await sendTo(me, S.THREAD, text);
  if (msg === false) {
    F("chat-err").textContent = isMember(me, S.THREAD.role)
      ? `${S.THREAD.title} n'a pas encore activé la messagerie.`
      : `${S.THREAD.title} n'a pas encore activé le chiffrement : message non envoyé.`;
    return false;
  }
  if (!msg) return false;
  S.lastSig = "";
  await loadThread();
  autoReplyIfAway();
  return true;
}

// Interlocuteur absent : reponse automatique avec sa prochaine disponibilite.
export function autoReplyIfAway() {
  if (!S.THREAD || isMember(getUser(), S.THREAD.role)) return;
  const list = staffOf(S.THREAD.role);
  if (list.length && !list.some((x) => staffOpen(x.hours, x.timeoff))) showAutoReply(list[0], availText(list));
}

// Reponse auto hors horaires (affichage local) + lien urgences.
function showAutoReply(s, av) {
  const box = F("chat-msgs");
  let auto = F("chat-auto");
  if (!auto) {
    auto = document.createElement("div");
    auto.id = "chat-auto";
    auto.className = "msg sys";
  }
  auto.innerHTML = "";
  const off = currentOff(s);
  const why = off ? `${off.label}, retour le ${fmtDateFR(off.to)}` : (s.hours ? s.hours.label : "hors horaires");
  const p = document.createElement("p");
  p.textContent = `${s.display} n'est pas disponible (${why}). ${av ? av + " : v" : "V"}otre message l'attend, réponse à son retour. En attendant :`;
  const btn = document.createElement("button");
  btn.className = "mini";
  btn.textContent = "Guide d'urgence";
  btn.addEventListener("click", () => {
    F("urg-back").dataset.go = "chat";
    show("urgences");
  });
  auto.append(p, btn);
  box.appendChild(auto);
  box.scrollTop = box.scrollHeight;
}

export function initChat() {
  onShow("chat", closeThread);
  onShow("*", (name) => { if (name !== "chat") stopPoll(); });
  // Le bouton retour des urgences pointe vers le chat seulement si on en vient.
  onShow("sante", () => { F("urg-back").dataset.go = "sante"; });
  F("chat-back").addEventListener("click", () => {
    if (S.THREAD || S.COMPOSING) closeThread();
    else show("sante");
  });
  F("chat-send").addEventListener("click", sendText);
  F("chat-mic").hidden = !canRecord();
  F("chat-mic").addEventListener("click", startVoice);
  F("chat-rec-send").addEventListener("click", () => stopVoice(true));
  F("chat-rec-cancel").addEventListener("click", () => stopVoice(false));
  F("chat-call").addEventListener("click", () => { if (S.THREAD) requestCall(threadQuery(), S.THREAD.title); });
  F("chat-ttl").addEventListener("change", changeTtl);
  F("chat-input").addEventListener("input", (e) => { if (e.target.value.trim()) pingTyping(); else clearTyping(); });
  F("chat-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); sendText(); }
  });
}

// Publie la cle de ce telephone des la connexion, pour etre joignable.
export function publishKeyOnLogin(user) {
  if (user && cryptoAvailable()) ensurePublished(user, api, setUser).catch(() => {});
}

// Ouverture directe d'une conversation (depuis une notification).
export function openChatThread(id) {
  show("chat");
  openConvById(id);
}
