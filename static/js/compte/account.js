// Mon compte : identite, deconnexion, changement de mot de passe (impose a la
// premiere connexion quand le mot de passe est provisoire).
import { F, popupOff, setPopupOff } from "../core/util.js";
import { api, getUser, setUser, logout } from "../core/auth.js";
import { show, onShow } from "../core/nav.js";

function render() {
  const u = getUser();
  if (!u) return;
  F("acc-who").textContent = `${u.display} · matricule ${u.matricule}`;
  F("acc-force").hidden = !u.must_change;
  F("acc-back").hidden = !!u.must_change;
  ["acc-old", "acc-new", "acc-new2"].forEach((id) => { F(id).value = ""; });
  F("acc-err").textContent = "";
}

async function save() {
  const old = F("acc-old").value, nw = F("acc-new").value;
  const err = F("acc-err");
  err.textContent = "";
  if (!old || !nw) { err.textContent = "Remplissez les trois champs."; return; }
  if (nw !== F("acc-new2").value) { err.textContent = "Les deux nouveaux mots de passe sont différents."; return; }
  if (nw.length < 8 || /^\d+$/.test(nw)) { err.textContent = "8 caractères minimum, pas uniquement des chiffres."; return; }
  F("acc-save").disabled = true;
  try {
    const r = await api("/api/me/password", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ old, new: nw }) });
    if (r.status === 401) return;
    if (!r.ok) { err.textContent = (await r.text()) || "Changement refusé."; return; }
    setUser(await r.json());
    render();
    err.textContent = "";
    F("acc-who").textContent += " — mot de passe changé.";
    setTimeout(() => show("home"), 900);
  } catch {
    err.textContent = "Serveur injoignable (hors ligne ?).";
  } finally {
    F("acc-save").disabled = false;
  }
}

// Suppression definitive du compte (mot de passe exige), puis nettoyage des
// donnees de suivi gardees sur ce telephone.
async function removeAccount() {
  const u = getUser();
  const pw = F("acc-del-pass").value;
  const err = F("acc-del-err");
  err.textContent = "";
  if (!pw) { err.textContent = "Entrez votre mot de passe pour confirmer."; return; }
  if (!confirm("Supprimer définitivement votre compte ? Cette action est irréversible.")) return;
  F("acc-del-go").disabled = true;
  try {
    const r = await api("/api/me", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pw }) });
    if (r.status === 401) return;
    if (!r.ok) { err.textContent = (await r.text()) || "Suppression refusée."; return; }
    try { localStorage.removeItem(`monespace-suivi-${u.matricule}`); localStorage.removeItem(`monespace-notif-hist-${u.matricule}`); } catch { /* ignore */ }
    logout();
    show("auth");
    F("auth-err").textContent = "Votre compte a été supprimé.";
  } catch {
    err.textContent = "Serveur injoignable (hors ligne ?).";
  } finally {
    F("acc-del-go").disabled = false;
    F("acc-del-pass").value = "";
  }
}

export function initAccount() {
  for (const k of ["eau", "msg", "son"]) {
    const box = F("pop-" + k);
    box.checked = !popupOff(k);
    box.addEventListener("change", () => setPopupOff(k, !box.checked));
  }
  F("acc-del-go").addEventListener("click", removeAccount);
  onShow("account", render);
  F("acc-save").addEventListener("click", save);
  F("acc-new2").addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
  F("acc-logout").addEventListener("click", () => { logout(); show("auth"); });
}
