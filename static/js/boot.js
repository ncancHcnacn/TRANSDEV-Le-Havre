// Demarrage : insere les ecrans (views/*.html, un fichier par domaine) dans la
// page, puis charge l'application (app.js et ses modules lisent le DOM au
// chargement). Hors ligne, les ecrans viennent du cache du service worker.
const VIEWS = ["accueil", "sante", "messagerie", "manuel", "compte", "admin"];

const html = await Promise.all(VIEWS.map((v) => fetch(`views/${v}.html`).then((r) => {
  if (!r.ok) throw new Error(`views/${v}.html : ${r.status}`);
  return r.text();
})));
const slot = document.getElementById("views");
slot.insertAdjacentHTML("beforebegin", html.join("\n"));
slot.remove();
await import("./app.js");
