// Navigation entre vues. Chaque ecran s'abonne via onShow() : pas de dependance
// circulaire entre ce module et les ecrans.
//
// Connexion obligatoire avant tout acces. Une fois connecte, la session reste
// memorisee sur le telephone : fiches, urgences, contacts et eveil restent
// accessibles hors ligne.
import { track } from "./stats.js";
import { isLogged, getUser } from "./auth.js";

const VIEWS = ["home", "list", "detail", "editor", "create", "sante", "seance", "videos", "hydro", "manuel", "guide", "auth", "chat", "urgences", "contacts", "admin", "photos", "tops", "hours", "gadmin", "gedit", "stats", "goadmin", "quiz", "chatadmin", "tickets", "ticket", "tadmin", "account", "souffle", "uadmin", "padmin", "sadmin", "suggest", "campaigns"];
const STAFF_VIEWS = ["admin", "editor", "create", "videos", "photos", "hours", "gadmin", "gedit", "stats", "goadmin", "chatadmin", "tadmin", "uadmin", "padmin", "sadmin", "campaigns"];

const hooks = {};
export function onShow(view, fn) {
  (hooks[view] = hooks[view] || []).push(fn);
}

// Vue a rouvrir apres connexion (ex. "chat" demande sans compte).
let afterLogin = "home";
export const takeAfterLogin = () => { const v = afterLogin; afterLogin = "home"; return v; };

// Garde-fous d'acces : vue inconnue, connexion, staff, mot de passe provisoire.
function resolve(name) {
  if (!VIEWS.includes(name)) name = "home";
  if (name !== "auth" && !isLogged()) { if (name !== "home") afterLogin = name; name = "auth"; }
  if (name === "auth" && isLogged()) name = "home";
  if (STAFF_VIEWS.includes(name) && getUser()?.role !== "staff") name = "home";
  // Mot de passe provisoire : rien d'autre tant qu'il n'est pas change.
  if (name !== "auth" && getUser()?.must_change) name = "account";
  return name;
}

// Historique : chaque ecran est une entree, pour que les boutons Retour et
// Avance du telephone ou du navigateur naviguent dans l'appli. Revenir a
// l'ecran precedent (bouton « ‹ Retour » de l'appli) recule dans l'historique
// au lieu d'empiler une entree. L'ecran de connexion n'est jamais empile.
const trail = [];
let cur = -1, skipPop = 0;
function record(name) {
  const st = history.state;
  if (cur < 0) {
    cur = st && Number.isInteger(st.i) ? st.i : 0;
    trail[cur] = name;
    history.replaceState({ v: name, i: cur }, "");
    return;
  }
  if (trail[cur] === name) return;
  if (name === "auth" || trail[cur] === "auth") { trail[cur] = name; history.replaceState({ v: name, i: cur }, ""); return; }
  if (cur > 0 && trail[cur - 1] === name) { skipPop++; cur--; history.back(); return; }
  cur++;
  trail.length = cur;
  trail[cur] = name;
  history.pushState({ v: name, i: cur }, "");
}
window.addEventListener("popstate", (e) => {
  if (skipPop) { skipPop--; return; }
  const st = e.state;
  if (!st || !Number.isInteger(st.i)) return;
  cur = st.i;
  const name = resolve(st.v);
  trail[cur] = name;
  if (name !== st.v) history.replaceState({ v: name, i: cur }, "");
  render(name);
});

export function show(name) {
  name = resolve(name);
  record(name);
  render(name);
}

function render(name) {
  const home = name === "home";
  VIEWS.forEach((v) => { document.getElementById("view-" + v).hidden = v !== name; });
  document.getElementById("carousel").hidden = !home;
  document.getElementById("dots-row").hidden = !home;
  document.body.classList.toggle("seance", name === "seance");
  document.body.classList.toggle("auth", name === "auth");
  document.querySelectorAll(".set-tabs button").forEach((b) => {
    if (b.dataset.go === name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  window.scrollTo(0, 0);
  track("page_view", name);
  (hooks[name] || []).forEach((fn) => fn());
  (hooks["*"] || []).forEach((fn) => fn(name));
}
