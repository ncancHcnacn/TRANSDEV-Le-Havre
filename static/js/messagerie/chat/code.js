// Code de messagerie : coffre de la cle de compte (creation, ouverture, changement).
import { api, setUser } from "../../core/auth.js";
import { vaultKey, createVault, openVault, resealVault } from "../crypto.js";
import { S, loadRoot, plain, subj, syncAll } from "./index.js";

// ---------- Code de messagerie (coffre de la cle de compte) ----------
const refreshUser = async () => { const r = await api("/api/auth/me"); if (r.ok) setUser(await r.json()); };

const CODE_MIN = 8;

function codeError(a, b) {
  if (a.length < CODE_MIN) return `Le code doit faire au moins ${CODE_MIN} caractères (une courte phrase convient).`;
  if (a !== b) return "Les deux codes sont différents.";
  return "";
}

// Panneau en tete de la messagerie : choisir son code, ou l'entrer sur un
// nouvel appareil. Rien si le coffre est deja ouvert ici.
export async function vaultPanel(me) {
  try {
    const r = await api("/api/me/vault");
    if (!r.ok) return null;
    S.VAULT = await r.json();
  } catch { return null; }
  const local = await vaultKey(me.id);
  if (S.VAULT && local?.dev === S.VAULT.dev) return null;
  if (!S.VAULT && sessionStorage.getItem("monespace-vault-later")) return null;
  return S.VAULT ? openPanel(me) : createPanel(me, false);
}

function createPanel(me, reset) {
  const d = document.createElement("section");
  d.className = "panel vault";
  d.innerHTML = `<h2>${reset ? "Nouveau code de messagerie" : "Code de messagerie"}</h2>
    <p>${reset ? "Les messages que seul l'ancien code permettait de lire resteront illisibles sur vos nouveaux appareils. Ceux de cet appareil restent lisibles ici." : "Ce code vous permettra de relire vos conversations sur un nouveau téléphone."}</p>
    <label>Code (${CODE_MIN} caractères minimum)<input type="password" class="v-code" autocomplete="new-password"></label>
    <label>Confirmer le code<input type="password" class="v-code2" autocomplete="new-password"></label>
    <p class="hint">Notez-le bien : sans lui, l'historique ne peut pas être récupéré. Choisissez-le différent de votre mot de passe.</p>
    <p class="err" role="alert"></p>
    <div class="row"><button class="primary v-save">Enregistrer</button>${reset ? "" : "<button class=\"ghost v-later\">Plus tard</button>"}</div>`;
  const $ = (c) => d.querySelector(c);
  $(".v-later")?.addEventListener("click", () => { sessionStorage.setItem("monespace-vault-later", "1"); d.remove(); });
  $(".v-save").addEventListener("click", async () => {
    const code = $(".v-code").value, err = $(".err");
    err.textContent = codeError(code, $(".v-code2").value);
    if (err.textContent) return;
    $(".v-save").disabled = true;
    err.textContent = "Chiffrement…";
    try {
      const { body, keep } = await createVault(me, code);
      const r = await api("/api/me/vault", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error("vault");
      await keep();
      await refreshUser();
      syncAll(me, true);
      loadRoot();
    } catch {
      err.textContent = "Enregistrement impossible (hors ligne ?).";
      $(".v-save").disabled = false;
    }
  });
  return d;
}

function openPanel(me) {
  const d = document.createElement("section");
  d.className = "panel vault";
  d.innerHTML = `<h2>Retrouver mes anciens messages</h2>
    <p>Entrez votre code de messagerie pour lire sur cet appareil les conversations commencées sur un autre.</p>
    <label>Code de messagerie<input type="password" class="v-code" autocomplete="current-password"></label>
    <p class="err" role="alert"></p>
    <div class="row"><button class="primary v-open">Valider</button><button class="ghost v-forgot">Code oublié ?</button></div>`;
  const $ = (c) => d.querySelector(c);
  $(".v-open").addEventListener("click", async () => {
    const err = $(".err");
    $(".v-open").disabled = true;
    err.textContent = "Vérification…";
    const ok = await openVault(me, S.VAULT, $(".v-code").value).catch(() => false);
    $(".v-open").disabled = false;
    if (!ok) { err.textContent = "Code incorrect."; return; }
    plain.clear(); subj.clear(); S.lastSig = "";
    syncAll(me, true);
    loadRoot();
  });
  $(".v-forgot").addEventListener("click", () => {
    if (!confirm("Créer un nouveau code ? Les messages que seul l'ancien code permettait de lire resteront illisibles sur vos nouveaux appareils.")) return;
    d.replaceWith(createPanel(me, true));
  });
  return d;
}

export function changeCodePanel(me) {
  const d = document.createElement("section");
  d.className = "panel vault";
  d.innerHTML = `<h2>Changer mon code de messagerie</h2>
    <label>Code actuel<input type="password" class="v-old" autocomplete="current-password"></label>
    <label>Nouveau code (${CODE_MIN} caractères minimum)<input type="password" class="v-code" autocomplete="new-password"></label>
    <label>Confirmer le nouveau code<input type="password" class="v-code2" autocomplete="new-password"></label>
    <p class="err" role="alert"></p>
    <div class="row"><button class="primary v-save">Enregistrer</button><button class="ghost v-cancel">Annuler</button></div>`;
  const $ = (c) => d.querySelector(c);
  $(".v-cancel").addEventListener("click", () => d.remove());
  $(".v-save").addEventListener("click", async () => {
    const err = $(".err");
    err.textContent = codeError($(".v-code").value, $(".v-code2").value);
    if (err.textContent) return;
    err.textContent = "Vérification…";
    try {
      const body = await resealVault(S.VAULT, $(".v-old").value, $(".v-code").value);
      if (!body) { err.textContent = "Code actuel incorrect."; return; }
      const r = await api("/api/me/vault", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error("vault");
      S.VAULT = { dev: body.dev, vault: body.vault };
      d.innerHTML = "<p><strong>Code de messagerie changé.</strong></p>";
      setTimeout(() => d.remove(), 2500);
    } catch { err.textContent = "Enregistrement impossible (hors ligne ?)."; }
  });
  return d;
}
