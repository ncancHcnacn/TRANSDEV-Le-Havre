// Appel video dans une conversation.
//
// Discret par conception : la demande n'emet ni son ni vibration ; l'autre
// personne voit seulement une petite carte dans l'appli et rejoint quand elle
// peut (jamais en conduite), ou repond « Plus tard ». La camera ne s'allume
// qu'une fois l'appel accepte. Image et son passent en pair-a-pair (WebRTC,
// chiffre) ; le serveur ne relaie que la mise en relation.
import { F, esc } from "../core/util.js";
import { api, isLogged } from "../core/auth.js";
import { onShow } from "../core/nav.js";
import { track } from "../core/stats.js";

const FN = { infirmiere: "Infirmière", prevention: "Prévention", chef_equipe: "Manager de proximité" };
// Serveurs STUN/TURN donnes par le serveur (identifiants temporaires) : sans
// eux, seuls les telephones du meme reseau se joignent. Voir src/calls.rs.
async function iceServers() {
  try {
    const r = await api("/api/calls/ice");
    if (r.ok) return await r.json();
  } catch { /* hors ligne */ }
  return [];
}

let cur = null;      // appel en cours : {id, mine, with, pc, local, after, started, pending}
let invite = null;   // demande recue affichee
const dismissed = new Set();
let view = "";
let pollTimer = null;

const status = (t) => { F("call-status").textContent = t; };
const post = (url, body) => api(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

// ---------- Demande ----------
export async function requestCall(query, title) {
  if (cur) { openOverlay(); return; }
  try {
    const r = await api(`/api/calls?${query}`, { method: "POST" });
    if (!r.ok) throw new Error();
    const c = await r.json();
    cur = { id: c.id, mine: true, with: title, after: 0, pending: [] };
    track("call_request");
    openOverlay();
    F("call-view").classList.add("waiting");
    status(`En attente de ${title}…`);
    F("call-hang").textContent = "Annuler la demande";
    schedule(1500);
  } catch {
    alert("Impossible d'envoyer la demande d'appel (hors ligne ?).");
  }
}

// ---------- Carte discrete de demande recue ----------
function showInvite(c) {
  invite = c;
  F("call-invite-t").innerHTML = `<b>${esc(c.from_display)}</b> vous propose un appel vidéo${FN[c.role] ? ` <small>(${esc(FN[c.role])})</small>` : ""}.`;
  F("call-invite").hidden = false;
}
function hideInvite() { invite = null; F("call-invite").hidden = true; }

async function join() {
  const c = invite;
  hideInvite();
  if (!c || cur) return;
  try {
    const r = await post(`/api/calls/${encodeURIComponent(c.id)}/accept`);
    if (r.status === 409) { alert("Cette demande n'est plus disponible (annulée ou déjà prise)."); return; }
    if (!r.ok) throw new Error();
    cur = { id: c.id, mine: false, with: c.from_display, after: 0, pending: [] };
    track("call_join");
    openOverlay();
    status("Connexion…");
    await startMedia();
    schedule(800);
  } catch {
    alert("Impossible de rejoindre l'appel (hors ligne ?).");
  }
}

async function later() {
  const c = invite;
  hideInvite();
  if (!c) return;
  dismissed.add(c.id);
  post(`/api/calls/${encodeURIComponent(c.id)}/end`).catch(() => {});
}

// ---------- Ecran d'appel ----------
function openOverlay() {
  F("call-view").classList.remove("ended", "waiting");
  F("call-with").textContent = cur?.with || "";
  F("call-view").hidden = false;
  document.body.classList.add("in-call");
}

async function startMedia() {
  try {
    cur.local = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 } }, audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    status("Caméra ou micro indisponible : autorisez-les pour l'appel vidéo.");
    throw new Error("media");
  }
  F("call-local").srcObject = cur.local;
  const c = cur;
  const ice = await iceServers();
  if (cur !== c) { c.local?.getTracks().forEach((t) => t.stop()); throw new Error("ended"); } // raccroche entre-temps
  cur.relay = ice.some((x) => x.username);
  const pc = new RTCPeerConnection({ iceServers: ice });
  cur.pc = pc;
  cur.local.getTracks().forEach((t) => pc.addTrack(t, cur.local));
  pc.ontrack = (e) => { F("call-remote").srcObject = e.streams[0]; };
  // Canal de controle direct entre les deux telephones : « raccroche » arrive
  // tout de suite chez l'autre, sans attendre l'interrogation du serveur.
  if (cur.mine) ctl(pc.createDataChannel("ctl"));
  else pc.ondatachannel = (e) => { if (e.channel.label === "ctl") ctl(e.channel); };
  pc.onicecandidate = (e) => { if (e.candidate) signal("ice", JSON.stringify(e.candidate)); };
  pc.onconnectionstatechange = () => {
    const s = pc.connectionState;
    if (!cur || cur.pc !== pc) return;
    clearTimeout(cur.lost);
    if (s === "connected") { F("call-view").classList.remove("waiting"); status(""); cur.started = Date.now(); }
    else if (s === "failed" && cur.started) lost();
    else if (s === "failed") status(cur?.relay ? "Connexion impossible. Réessayez plus tard." : "Connexion impossible. Réessayez depuis le même réseau Wi-Fi.");
    else if (s === "disconnected") {
      status("Connexion instable…");
      // L'autre a quitte sans raccrocher (appli fermee, plus de reseau).
      cur.lost = setTimeout(lost, 8000);
    }
  };
  F("call-hang").textContent = "Raccrocher";
  syncButtons();
}

function ctl(ch) {
  cur.ch = ch;
  ch.onmessage = (e) => { if (e.data === "bye" && cur) teardown(REASONS.ended()); };
}
// Connexion perdue pendant l'appel : fin pour les deux.
function lost() {
  if (!cur) return;
  const id = cur.id;
  teardown("Appel terminé : connexion perdue.");
  post(`/api/calls/${encodeURIComponent(id)}/end`).catch(() => {});
}

function signal(kind, data) {
  if (!cur) return;
  post(`/api/calls/${encodeURIComponent(cur.id)}/signal`, { kind, data }).catch(() => {});
}

async function onSignal(s) {
  const pc = cur.pc;
  if (!pc) return;
  if (s.kind === "offer") {
    await pc.setRemoteDescription(JSON.parse(s.data));
    const ans = await pc.createAnswer();
    await pc.setLocalDescription(ans);
    signal("answer", JSON.stringify(pc.localDescription));
    flushIce();
  } else if (s.kind === "answer") {
    await pc.setRemoteDescription(JSON.parse(s.data));
    flushIce();
  } else if (s.kind === "ice") {
    if (pc.remoteDescription) await pc.addIceCandidate(JSON.parse(s.data)).catch(() => {});
    else cur.pending.push(JSON.parse(s.data));
  }
}
function flushIce() {
  const list = cur.pending.splice(0);
  list.forEach((c) => cur.pc.addIceCandidate(c).catch(() => {}));
}

const REASONS = {
  declined: (w) => `${w} n'est pas disponible pour l'instant. Vous pouvez lui écrire ou réessayer plus tard.`,
  missed: (w) => `${w} n'a pas pu répondre à temps. Vous pouvez lui écrire ou réessayer plus tard.`,
  cancelled: () => "Demande annulée.",
  ended: () => "Appel terminé.",
};

function teardown(msg) {
  if (!cur) return;
  cur.pc?.close();
  cur.local?.getTracks().forEach((t) => t.stop());
  F("call-local").srcObject = null;
  F("call-remote").srcObject = null;
  clearTimeout(cur.lost);
  cur = null;
  clearTimeout(closeTimer);
  if (msg) {
    status(msg);
    F("call-view").classList.add("ended");
    F("call-hang").textContent = "Fermer";
    // L'ecran d'appel se ferme seul : l'appel est bien termine des deux cotes.
    closeTimer = setTimeout(() => { if (!cur) closeOverlay(); }, 4000);
  } else closeOverlay();
}
let closeTimer = null;
function closeOverlay() {
  F("call-view").hidden = true;
  F("call-view").classList.remove("waiting", "ended");
  document.body.classList.remove("in-call");
  status("");
}

async function hang() {
  if (!cur) { closeOverlay(); return; }
  const id = cur.id;
  try { if (cur.ch?.readyState === "open") cur.ch.send("bye"); } catch { /* serveur en secours */ }
  teardown("");
  post(`/api/calls/${encodeURIComponent(id)}/end`).catch(() => {});
}

// Appli fermee ou rechargee en plein appel : on previent l'autre quand meme.
function hangOnExit() {
  if (!cur) return;
  try { if (cur.ch?.readyState === "open") cur.ch.send("bye"); } catch { /* ignore */ }
  api(`/api/calls/${encodeURIComponent(cur.id)}/end`, { method: "POST", keepalive: true }).catch(() => {});
}

function syncButtons() {
  const a = cur?.local?.getAudioTracks()[0], v = cur?.local?.getVideoTracks()[0];
  F("call-mic").setAttribute("aria-pressed", String(!!a && !a.enabled));
  F("call-mic").textContent = a && !a.enabled ? "Micro coupé" : "Micro";
  F("call-cam").setAttribute("aria-pressed", String(!!v && !v.enabled));
  F("call-cam").textContent = v && !v.enabled ? "Caméra coupée" : "Caméra";
  F("call-mic").disabled = F("call-cam").disabled = !cur?.local;
}

// ---------- Suivi (interrogation du serveur) ----------
function schedule(ms) {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(tick, ms);
}

async function tick() {
  if (!isLogged() || view === "auth") { schedule(5000); return; }
  try {
    if (cur) {
      const c = cur;
      const r = await api(`/api/calls/${encodeURIComponent(c.id)}?after=${c.after}`);
      if (c !== cur) return schedule(500);
      if (r.status === 404) { teardown(REASONS.ended()); return schedule(5000); }
      if (r.ok) {
        const st = await r.json();
        if (st.state === "ended") { teardown((REASONS[st.reason] || REASONS.ended)(c.with)); return schedule(5000); }
        // Appelant : l'autre a accepte -> camera, puis offre.
        if (c.mine && st.state === "active" && !c.pc) {
          c.with = st.with || c.with;
          F("call-with").textContent = c.with;
          status("Connexion…");
          await startMedia();
          const offer = await c.pc.createOffer();
          await c.pc.setLocalDescription(offer);
          signal("offer", JSON.stringify(c.pc.localDescription));
        }
        for (const s of st.signals) { c.after = Math.max(c.after, s.n); await onSignal(s); }
      }
      return schedule(cur?.started ? 3000 : 1000);
    }
    if (document.hidden) return schedule(10000);
    const r = await api("/api/calls");
    if (r.ok) {
      const list = await r.json();
      const inc = list.find((c) => !c.mine && c.state === "ringing" && !dismissed.has(c.id));
      if (inc && invite?.id !== inc.id) showInvite(inc);
      if (!inc && invite) hideInvite();
    }
  } catch { /* hors ligne : on reessaie */ }
  schedule(cur ? 1000 : 5000);
}

export function initCalls() {
  if (!window.RTCPeerConnection || !navigator.mediaDevices?.getUserMedia) {
    F("chat-call").hidden = true;
    return;
  }
  onShow("*", (name) => { view = name; if (name === "auth") { hideInvite(); if (cur) hang(); } });
  F("call-join").addEventListener("click", join);
  F("call-later").addEventListener("click", later);
  F("call-hang").addEventListener("click", hang);
  window.addEventListener("pagehide", hangOnExit);
  F("call-mic").addEventListener("click", () => { const t = cur?.local?.getAudioTracks()[0]; if (t) { t.enabled = !t.enabled; syncButtons(); } });
  F("call-cam").addEventListener("click", () => { const t = cur?.local?.getVideoTracks()[0]; if (t) { t.enabled = !t.enabled; syncButtons(); } });
  schedule(3000);
}
