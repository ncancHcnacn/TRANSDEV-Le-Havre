// Notifications internes : cloche + compteur, liste, clic = aller a la source.
// Sources : messages de chat non lus (serveur, metadonnees seulement),
// nouvelles actus et nouveaux guides (compares a ce que ce telephone a deja vu).
// Historique : chaque notification reste listee apres lecture (30 jours, 50 au
// plus), sur ce telephone seulement et par compte.
import { track } from "../core/stats.js";
import { F, esc, picto, replay } from "../core/util.js";
import { api, isLogged, onSession, getUser } from "../core/auth.js";
import { show, onShow } from "../core/nav.js";
import { getBanners, getGuides, syncBanners, syncGuides } from "../core/store.js";
import { showDetail } from "./banners.js";
import { openGuide } from "../manuel/guides/index.js";
import { openChatThread } from "../messagerie/chat/index.js";
import { openTicket } from "../manuel/tickets.js";

const SEEN_KEY = "monespace-notif-seen";
const HIST_MAX = 50, HIST_DAYS = 30;
let chat = [];
let timer = null;

function seenGet() {
  try { const s = JSON.parse(localStorage.getItem(SEEN_KEY) || "null"); if (s) return s; } catch { /* ignore */ }
  // Premier lancement : tout l'existant est considere comme deja vu.
  const s = { news: getBanners().map((b) => b.id), guides: getGuides().map((g) => g.id) };
  seenSet(s);
  return s;
}
function seenSet(s) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(s)); } catch { /* ignore */ } }
function markSeen(kind, id) {
  const s = seenGet();
  if (!s[kind].includes(id)) { s[kind].push(id); seenSet(s); render(); }
}

function items() {
  const s = seenGet();
  const list = chat.filter((c) => c.kind === "ticket").map((t) => ({
    key: "t" + t.ticket, kind: "ticket", id: t.ticket, ico: "ticket", at: t.at, title: t.title, sub: t.text,
    go: () => openTicket(t.ticket)
  }));
  chat.filter((c) => c.kind !== "ticket").forEach((c) => list.push({
    key: "c" + c.conv, kind: "chat", id: c.conv, ico: "bulle", at: c.at,
    title: `${c.count} nouveau${c.count > 1 ? "x" : ""} message${c.count > 1 ? "s" : ""}`,
    sub: c.title,
    go: () => openChatThread(c.conv)
  }));
  list.sort((a, b) => b.at - a.at);
  getBanners().filter((b) => !s.news.includes(b.id)).forEach((b) => list.push({
    key: "n" + b.id, kind: "news", id: b.id, ico: "hashtag", at: 0, title: "Nouvelle actu", sub: b.title,
    go: () => { markSeen("news", b.id); showDetail(b.id); }
  }));
  getGuides().filter((g) => !s.guides.includes(g.id)).forEach((g) => list.push({
    key: "g" + g.id, kind: "guide", id: g.id, ico: g.icon, at: 0, title: "Nouveau guide", sub: g.name,
    go: () => { markSeen("guides", g.id); show("manuel"); openGuide(g.id); }
  }));
  return list;
}

// ---------- Historique ----------
const histKey = () => { const u = getUser(); return u ? `monespace-notif-hist-${u.matricule}` : null; };
function histGet() {
  const k = histKey();
  if (!k) return [];
  try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch { return []; }
}
function histSet(h) {
  const k = histKey();
  if (k) try { localStorage.setItem(k, JSON.stringify(h)); } catch { /* quota */ }
}
// Les notifications actuelles entrent dans l'historique (ou le mettent a jour).
function remember(list) {
  const now = Math.floor(Date.now() / 1000);
  let h = histGet(), changed = false;
  for (const it of list) {
    const e = { key: it.key, kind: it.kind, id: it.id, ico: it.ico, title: it.title, sub: it.sub, at: it.at || now };
    const i = h.findIndex((x) => x.key === it.key);
    if (i < 0) { h.push(e); changed = true; }
    else if (h[i].title !== e.title || h[i].sub !== e.sub || (it.at && h[i].at !== it.at)) { h[i] = e; changed = true; }
  }
  const before = h.length;
  h = h.filter((x) => x.at > now - HIST_DAYS * 86400).sort((a, b) => b.at - a.at).slice(0, HIST_MAX);
  if (changed || h.length !== before) histSet(h);
  return h;
}
// Ouvrir la source d'une notification passee (si elle existe encore).
function openOld(e) {
  if (e.kind === "chat") return openChatThread(e.id);
  if (e.kind === "ticket") return openTicket(e.id);
  if (e.kind === "news" && getBanners().some((b) => b.id === e.id)) return showDetail(e.id);
  if (e.kind === "guide" && getGuides().some((g) => g.id === e.id)) { show("manuel"); return openGuide(e.id); }
  return null;
}
const gone = (e) => (e.kind === "news" && !getBanners().some((b) => b.id === e.id))
  || (e.kind === "guide" && !getGuides().some((g) => g.id === e.id));

function fmtAt(at) {
  if (!at) return "";
  const d = new Date(at * 1000), now = new Date();
  return d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

let lastN = 0;
function render() {
  const list = items();
  const n = list.length;
  const badge = F("notif-count");
  badge.hidden = !n;
  badge.textContent = n > 9 ? "9+" : String(n);
  if (n > lastN) replay(badge, "bump"); // nouvelle notification : le compteur rebondit
  lastN = n;
  F("notif-btn").setAttribute("aria-label", n ? `Notifications (${n})` : "Notifications");
  F("notif-readall").hidden = !n;
  const hist = remember(list);
  const box = F("notif-list");
  box.innerHTML = "";
  if (!n) box.innerHTML = '<p class="notif-empty">Aucune nouvelle notification.</p>';
  list.forEach((it) => {
    const b = document.createElement("button");
    b.className = "notif-item";
    b.innerHTML = `<span class="g-ico">${picto(it.ico)}</span><span class="g-txt">${esc(it.title)}<small>${esc(it.sub)}${it.at ? " · " + fmtAt(it.at) : ""}</small></span><span class="chev">›</span>`;
    b.addEventListener("click", () => { closePanel(); track("notif_click", it.kind); it.go(); setTimeout(refresh, 1500); });
    box.appendChild(b);
  });
  // Historique : notifications deja lues.
  const now = new Set(list.map((it) => it.key));
  const old = hist.filter((e) => !now.has(e.key));
  if (!old.length) return;
  const head = document.createElement("div");
  head.className = "notif-sec";
  head.innerHTML = `<strong>Historique</strong><button type="button" class="ghost small" id="notif-clear">Effacer</button>`;
  head.querySelector("button").addEventListener("click", (ev) => { ev.stopPropagation(); histSet([]); render(); });
  box.appendChild(head);
  old.forEach((e) => {
    const b = document.createElement("button");
    b.className = "notif-item old";
    const off = gone(e);
    b.disabled = off;
    b.innerHTML = `<span class="g-ico">${picto(e.ico)}</span><span class="g-txt">${esc(e.title)}<small>${esc(e.sub)} · ${fmtAt(e.at)}${off ? " · supprimé" : ""}</small></span>${off ? "" : '<span class="chev">›</span>'}`;
    if (!off) b.addEventListener("click", () => { closePanel(); track("notif_click", "old_" + e.kind); openOld(e); });
    box.appendChild(b);
  });
}

// Tout marquer comme lu : actus et guides vus sur ce telephone, fils et
// signalements lus cote serveur. Tout passe dans l'historique.
async function readAll() {
  const s = seenGet();
  s.news = [...new Set([...s.news, ...getBanners().map((b) => b.id)])];
  s.guides = [...new Set([...s.guides, ...getGuides().map((g) => g.id)])];
  seenSet(s);
  track("notif_readall");
  try {
    const r = await api("/api/notifs/read", { method: "POST" });
    if (r.ok) chat = [];
  } catch { /* hors ligne : les messages restent non lus */ }
  render();
}

async function refresh() {
  if (!isLogged()) return;
  try {
    const r = await api("/api/notifs");
    if (r.ok) chat = await r.json();
  } catch { /* hors ligne : on garde l'existant */ }
  render();
}

function openPanel() { render(); F("notif-panel").hidden = false; F("notif-btn").setAttribute("aria-expanded", "true"); }
function closePanel() { F("notif-panel").hidden = true; F("notif-btn").setAttribute("aria-expanded", "false"); }

function start() {
  clearInterval(timer);
  if (!isLogged()) { F("notif-btn").hidden = true; closePanel(); chat = []; return; }
  F("notif-btn").hidden = false;
  Promise.all([syncBanners(), syncGuides()].map((p) => Promise.resolve(p).catch(() => {}))).then(refresh);
  timer = setInterval(refresh, 15000);
}

export function initNotifs() {
  F("notif-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    F("notif-panel").hidden ? openPanel() : closePanel();
  });
  F("notif-close").addEventListener("click", closePanel);
  F("notif-readall").addEventListener("click", (e) => { e.stopPropagation(); readAll(); });
  document.addEventListener("click", (e) => {
    if (!F("notif-panel").hidden && !F("notif-panel").contains(e.target)) closePanel();
  });
  onShow("*", () => { closePanel(); if (isLogged()) render(); });
  onShow("chat", () => setTimeout(refresh, 1500));
  onShow("ticket", () => setTimeout(refresh, 1500));
  onSession(start);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  start();
}
