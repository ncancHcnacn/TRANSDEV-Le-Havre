// Accessibilite : mode jour / nuit (ou celui du telephone), taille du texte,
// mode daltonien. Reglages propres a ce telephone (localStorage), appliques
// tout de suite ; a11y-boot.js les reapplique avant l'affichage au demarrage.
const KEY = "monespace-a11y";
const THEMES = [["auto", "Auto"], ["light", "Jour"], ["dark", "Nuit"]];
const SIZES = [[0, "A", "Normal"], [1, "A+", "Grand"], [2, "A++", "Très grand"]];

function getPrefs() {
  try { return { theme: "auto", fs: 0, cb: false, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; }
  catch { return { theme: "auto", fs: 0, cb: false }; }
}
const sysDark = window.matchMedia?.("(prefers-color-scheme: dark)");

function applyPrefs(p = getPrefs()) {
  const h = document.documentElement;
  const dark = p.theme === "dark" || (p.theme === "auto" && sysDark?.matches);
  if (dark) h.dataset.theme = "dark"; else delete h.dataset.theme;
  if (p.cb) h.dataset.cb = "1"; else delete h.dataset.cb;
  if (p.fs) h.dataset.fs = String(p.fs); else delete h.dataset.fs;
}

function save(patch) {
  const p = { ...getPrefs(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* quota */ }
  applyPrefs(p);
  renderAll();
}

// Les reglages peuvent apparaitre a plusieurs endroits (connexion, Mon compte).
function render(box) {
  const p = getPrefs();
  const seg = (name, list, cur, label) => `<fieldset class="a11y-seg"><legend>${label}</legend><div class="a11y-opts">${
    list.map(([v, t, aria]) => `<button type="button" data-k="${name}" data-v="${v}" aria-pressed="${String(v) === String(cur)}"${aria ? ` aria-label="${aria}"` : ""}>${t}</button>`).join("")
  }</div></fieldset>`;
  box.innerHTML =
    seg("theme", THEMES, p.theme, "Mode jour / nuit") +
    seg("fs", SIZES, p.fs, "Taille du texte") +
    `<label class="a11y-cb"><input type="checkbox" data-k="cb"${p.cb ? " checked" : ""}><span><strong>Mode daltonien</strong><small>Couleurs distinctes pour tous : le vert devient bleu.</small></span></label>`;
}
function renderAll() { document.querySelectorAll(".a11y-box").forEach(render); }

export function initA11y() {
  applyPrefs();
  sysDark?.addEventListener?.("change", () => { if (getPrefs().theme === "auto") applyPrefs(); });
  renderAll();
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".a11y-box button[data-k]");
    if (!b) return;
    const i = [...document.querySelectorAll(".a11y-box")].indexOf(b.closest(".a11y-box"));
    save({ [b.dataset.k]: b.dataset.k === "fs" ? Number(b.dataset.v) : b.dataset.v });
    // Re-rendu : le focus clavier revient sur le bouton choisi.
    document.querySelectorAll(".a11y-box")[i]?.querySelector(`button[data-k="${b.dataset.k}"][data-v="${b.dataset.v}"]`)?.focus();
  });
  document.addEventListener("change", (e) => {
    if (e.target.matches(".a11y-box input[data-k=cb]")) save({ cb: e.target.checked });
  });
}
