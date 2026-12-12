// Numeros internes : A RENSEIGNER ICI (un seul endroit pour toute l'appli).
// Tant que `tel` contient des X, le numero est un emplacement provisoire.
const PHONES = {
  pcc: { display: "02 XX XX XX XX", tel: "02XXXXXXXX", label: "PCC" },
  capa: { display: "02 XX XX XX XX", tel: "02XXXXXXXX", label: "CAPA" },
  // Source : livret d'accueil Transdev Le Havre.
  infirmerie: { display: "02 35 22 34 56", tel: "+33235223456", label: "Infirmerie" },
  // Sites d'exploitation (standard du siege : livret d'accueil ; autres a renseigner).
  "site-gh": { display: "02 35 22 35 35", tel: "+33235223535", label: "Grand Hameau" },
  "site-toulouzan": { display: "02 XX XX XX XX", tel: "02XXXXXXXX", label: "Toulouzan" },
  "site-gare": { display: "02 XX XX XX XX", tel: "02XXXXXXXX", label: "La Station" },
  "site-hdv": { display: "02 XX XX XX XX", tel: "02XXXXXXXX", label: "La Boutique" },
  "site-funi": { display: "02 XX XX XX XX", tel: "02XXXXXXXX", label: "Funiculaire" },
  "site-plage": { display: "02 XX XX XX XX", tel: "02XXXXXXXX", label: "La Plage" },
};
// Numero provisoire (avec des X) : affiche, mais pas de lien d'appel inutile.
const todo = (k) => /X/i.test(PHONES[k].tel);

const href = (k) => "tel:" + PHONES[k].tel.replace(/\s/g, "");

// Boutons/cartes : <a data-phone="pcc"> recoit le lien, [data-num] le numero.
function fillPhones(root = document) {
  root.querySelectorAll("[data-phone]").forEach((el) => {
    const k = el.dataset.phone;
    if (!PHONES[k]) return;
    if (el.tagName === "A" && el.classList.contains("site") && todo(k)) { el.removeAttribute("href"); el.classList.add("todo"); }
    else if (el.tagName === "A") el.href = href(k);
    el.querySelectorAll("[data-num]").forEach((n) => { n.textContent = PHONES[k].display; });
  });
}

// Partout ou le texte parle du PCC (pages, guides, actus, bilan...), le mot
// devient un lien d'appel avec le numero. Ignore les champs, boutons, liens
// existants et les zones marquees data-nopcc.
const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "SELECT", "OPTION", "A", "BUTTON", "TITLE"]);
function linkPCC(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (!/\bPCC\b/.test(n.nodeValue)) return NodeFilter.FILTER_REJECT;
      for (let p = n.parentElement; p; p = p.parentElement) {
        if (SKIP.has(p.tagName) || p.isContentEditable || p.hasAttribute("data-nopcc") || p.hasAttribute("data-phone")) return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const frag = document.createDocumentFragment();
    n.nodeValue.split(/\b(PCC)\b/).forEach((part) => {
      if (part !== "PCC") { if (part) frag.appendChild(document.createTextNode(part)); return; }
      const a = document.createElement("a");
      a.className = "pcc-link";
      a.href = href("pcc");
      a.textContent = `PCC (${PHONES.pcc.display})`;
      frag.appendChild(a);
    });
    n.replaceWith(frag);
  }
}

export function initPhones() {
  fillPhones();
  linkPCC(document.body);
  // Contenus affiches plus tard (guides, actus, bilan, chat...).
  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; fillPhones(); linkPCC(document.body); });
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
