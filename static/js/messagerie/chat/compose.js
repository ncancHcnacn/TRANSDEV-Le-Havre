// Nouvelle conversation (objet, delai) et nouveau message du staff.
import { track } from "../../core/stats.js";
import { F, esc } from "../../core/util.js";
import { api, getUser } from "../../core/auth.js";
import { show } from "../../core/nav.js";
import { availText } from "./dispo.js";
import { FN_LABEL, S, autoReplyIfAway, openConvById, savedTtl, sendTo, staffOf, ttlOptions } from "./index.js";
import { isMember } from "./list.js";
import { leaveThread } from "./thread.js";

// --- Nouvelle conversation : objet, delai de suppression, premier message ---
export function openNewConv(t) {
  const me = getUser();
  leaveThread(); // PC : la liste reste a gauche, une conversation peut etre ouverte
  S.COMPOSING = true;
  F("chat-title").textContent = "Nouvelle conversation";
  const box = F("chat-pick");
  const av = isMember(me, t.role) ? "" : availText(staffOf(t.role));
  box.innerHTML = `<div class="cmp">
    <p class="hint">Avec <strong>${esc(t.title)}</strong>${av ? ` · <span class="conv-av">${esc(av)}</span>` : ""}</p>
    <label class="fld">Objet<input type="text" class="cmp-subj" maxlength="80" placeholder="Ex. : rendez-vous visite médicale" autocomplete="off"></label>
    <label class="fld">Message<textarea class="cmp-text" maxlength="2000" rows="4" placeholder="Votre message…"></textarea></label>
    <label class="ttl">Conversation supprimée pour tous <select class="cmp-ttl">${ttlOptions(savedTtl())}</select></label>
    <p class="err cmp-err" role="alert"></p>
    <div class="cmp-act"><button type="button" class="primary cmp-send">Envoyer</button></div>
  </div>`;
  const $ = (c) => box.querySelector(c);
  $(".cmp-subj").focus();
  $(".cmp-send").addEventListener("click", async () => {
    const subject = $(".cmp-subj").value.trim(), text = $(".cmp-text").value.trim();
    const err = $(".cmp-err");
    if (!subject) { err.textContent = "Indiquez l'objet de la conversation."; return; }
    if (!text) { err.textContent = "Écrivez un message."; return; }
    const ttl = Number($(".cmp-ttl").value);
    localStorage.setItem("monespace-chat-ttl", String(ttl));
    $(".cmp-send").disabled = true;
    err.textContent = "Envoi…";
    const msg = await sendTo(me, t, text, { subject, ttl });
    $(".cmp-send").disabled = false;
    if (!msg) { err.textContent = msg === false ? `${t.title} n'a pas encore activé la messagerie : message non envoyé.` : "Envoi impossible (hors ligne ?). Votre texte est conservé."; return; }
    track("chat_message", t.role);
    await openConvById(msg.conv);
    autoReplyIfAway();
  });
}

// --- Nouveau message (staff) : n'importe quel compte, un ou plusieurs ---
const ROLE_LABEL = (u) => (u.role === "staff" ? FN_LABEL[u.function] || "Administration" : "Conducteur");

export async function openComposer() {
  const me = getUser();
  leaveThread();
  S.COMPOSING = true;
  F("chat-title").textContent = "Nouveau message";
  const box = F("chat-pick");
  box.innerHTML = "<p>Chargement…</p>";
  let users = [];
  try {
    const r = await api("/api/users");
    if (r.status === 401) return show("auth");
    users = (await r.json()).filter((u) => !(u.role === "staff" && u.function === me.function));
  } catch { box.innerHTML = "<p>Connexion impossible (hors ligne ?).</p>"; return; }
  if (!S.COMPOSING) return;
  box.innerHTML = `<div class="cmp">
    <p class="hint">Message envoyé au nom de « ${esc(FN_LABEL[me.function] || "Administration")} » : chaque destinataire le reçoit dans une conversation personnelle, chiffrée, à laquelle il peut répondre.</p>
    <input type="search" class="searchbar cmp-q" placeholder="Rechercher un nom ou un matricule">
    <div class="cmp-tools"><button type="button" class="mini cmp-all">Tous les conducteurs</button><button type="button" class="mini cmp-none">Aucun</button><span class="cmp-n"></span></div>
    <div class="cmp-list"></div>
    <label class="fld">Objet<input type="text" class="cmp-subj" maxlength="80" placeholder="Ex. : point sur votre planning" autocomplete="off"></label>
    <label class="fld">Message<textarea class="cmp-text" maxlength="2000" rows="4" placeholder="Votre message…"></textarea></label>
    <label class="ttl">Conversation supprimée pour tous <select class="cmp-ttl">${ttlOptions(savedTtl())}</select></label>
    <p class="err cmp-err" role="alert"></p>
    <div class="cmp-act"><button type="button" class="primary cmp-send" disabled>Envoyer</button></div>
  </div>`;
  const $ = (c) => box.querySelector(c);
  const sel = new Set();
  const list = $(".cmp-list");
  users.forEach((u) => {
    const row = document.createElement("label");
    row.className = "cmp-row" + (u.reachable ? "" : " off");
    row.dataset.k = `${u.display} ${u.matricule}`.toLowerCase();
    row.innerHTML = `<input type="checkbox" ${u.reachable ? "" : "disabled"}><span>${esc(u.display)}<small>${esc(ROLE_LABEL(u))} · ${esc(u.matricule)}${u.reachable ? "" : " · messagerie pas encore activée"}</small></span>`;
    row.querySelector("input").addEventListener("change", (e) => { e.target.checked ? sel.add(u.id) : sel.delete(u.id); refresh(); });
    list.appendChild(row);
  });
  if (!users.length) list.innerHTML = "<p>Aucun autre compte.</p>";
  function refresh() {
    const n = sel.size;
    $(".cmp-n").textContent = n ? `${n} sélectionné${n > 1 ? "s" : ""}` : "";
    $(".cmp-send").disabled = !n;
    $(".cmp-send").textContent = n > 1 ? `Envoyer à ${n} personnes` : "Envoyer";
  }
  const setAll = (pred) => {
    users.forEach((u, i) => {
      const box2 = list.children[i]?.querySelector("input");
      if (!box2 || box2.disabled) return;
      box2.checked = pred(u) && !list.children[i].hidden;
      box2.checked ? sel.add(u.id) : sel.delete(u.id);
    });
    refresh();
  };
  $(".cmp-q").addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    [...list.children].forEach((row) => { row.hidden = !!q && !(row.dataset.k || "").includes(q); });
  });
  $(".cmp-all").addEventListener("click", () => setAll((u) => u.role !== "staff"));
  $(".cmp-none").addEventListener("click", () => setAll(() => false));
  $(".cmp-send").addEventListener("click", async () => {
    const subject = $(".cmp-subj").value.trim(), text = $(".cmp-text").value.trim();
    const err = $(".cmp-err");
    if (!subject) { err.textContent = "Indiquez l'objet de la conversation."; return; }
    if (!text) { err.textContent = "Écrivez un message."; return; }
    const ttl = Number($(".cmp-ttl").value);
    localStorage.setItem("monespace-chat-ttl", String(ttl));
    const targets = users.filter((u) => sel.has(u.id));
    $(".cmp-send").disabled = true;
    const failed = [];
    let last = null;
    // Une conversation separee par destinataire (chacun ne voit que la sienne).
    for (const [i, u] of targets.entries()) {
      err.textContent = `Envoi ${i + 1} / ${targets.length}…`;
      const m = await sendTo(me, { role: me.function, user: u.id }, text, { subject, ttl });
      if (m) last = m; else failed.push(u.display);
    }
    track("chat_message", me.function);
    if (targets.length === 1 && last) { openConvById(last.conv); return; }
    const ok = targets.length - failed.length;
    err.textContent = (ok ? `Envoyé à ${ok} personne${ok > 1 ? "s" : ""}.` : "") + (failed.length ? ` Échec pour : ${failed.join(", ")}.` : "");
    if (!failed.length) { $(".cmp-text").value = ""; setAll(() => false); }
    $(".cmp-send").disabled = !sel.size;
  });
}
