// Reglages d'affichage appliques avant le premier rendu (pas de flash clair
// en mode nuit). Script classique, charge dans <head> : la politique de
// securite interdit les scripts en ligne. Logique complete : a11y.js.
(function () {
  var p = {};
  try { p = JSON.parse(localStorage.getItem("monespace-a11y") || "{}") || {}; } catch (e) { /* defaut */ }
  var h = document.documentElement;
  var dark = p.theme === "dark" || (p.theme !== "light" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  if (dark) h.setAttribute("data-theme", "dark");
  if (p.cb) h.setAttribute("data-cb", "1");
  if (p.fs === 1 || p.fs === 2) h.setAttribute("data-fs", String(p.fs));
})();
