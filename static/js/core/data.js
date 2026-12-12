// Constantes et donnees par defaut de l'application.

// Cles de stockage local.
export const BANNERS_KEY = "monespace-news-v3"; // copie locale des actus serveur
export const DONE_KEY = "monespace-guide-done";
export const SORT_KEY = "monespace-guide-sort";
export const RADIO_KEY = "monespace-radio";
export const HYDRO_MINE = "monespace-hydro-mine";

// Categories des actus : rubrique affichee et couleur (classes s1-s4, css/accueil/actus.css).
export const CATEGORIES = [
  { tag: "Sécurité", cls: "s1" },
  { tag: "Santé", cls: "s2" },
  { tag: "Éveil musculaire", cls: "s3" },
  { tag: "Guide", cls: "s4" },
];
export const catCls = (tag) => CATEGORIES.find((c) => c.tag === (tag || "").trim())?.cls || "";

// Radios populaires proposees pendant l'eveil.
export const RADIOS = {
  fip: "https://icecast.radiofrance.fr/fip-midfi.mp3",
  inter: "https://icecast.radiofrance.fr/franceinter-midfi.mp3",
  info: "https://icecast.radiofrance.fr/franceinfo-midfi.mp3",
  musique: "https://icecast.radiofrance.fr/francemusique-midfi.mp3",
  off: ""
};

// Exercices d'eveil musculaire (cles stables pour les videos).
export const EXERCISES = [
  { key: "cou", name: "Cou", hint: "Hochements oui-non, puis cercles lents.", anim: "a-tilt", cls: "s1", dur: 40 },
  { key: "epaules", name: "Épaules", hint: "Montez, puis rotations vers l'arrière.", anim: "a-shrug", cls: "s2", dur: 40 },
  { key: "poignets", name: "Poignets", hint: "Doigts entrelacés, cercles dans les deux sens.", anim: "a-circle", cls: "s4", dur: 40 },
  { key: "dos", name: "Dos", hint: "Mains aux hanches, étirements latéraux.", anim: "a-sway", cls: "s3", dur: 40 },
  { key: "hanches", name: "Hanches", hint: "Cercles du bassin, pieds bien stables.", anim: "a-circle", cls: "s5", dur: 40 },
  { key: "genoux", name: "Genoux", hint: "Demi-flexions douces, dos bien droit.", anim: "a-shrug", cls: "s2", dur: 40 },
  { key: "chevilles", name: "Chevilles", hint: "Flexions et cercles, un pied puis l'autre.", anim: "a-wiggle", cls: "s6", dur: 40 },
  { key: "respiration", name: "Respiration", hint: "Inspirez 4 secondes, soufflez 6 secondes.", anim: "a-breathe", cls: "s4", dur: 40 }
];

// Programmes d'eveil : exercices (par cle) et duree par exercice.
export const PROGRAMS = {
  express: { name: "Express", steps: ["cou", "epaules", "dos", "respiration"], dur: 25 },
  standard: { name: "Standard", steps: ["cou", "epaules", "dos", "hanches", "chevilles", "respiration"], dur: 40 },
  complet: { name: "Complet", steps: ["cou", "epaules", "poignets", "dos", "hanches", "genoux", "chevilles", "respiration"], dur: 40 }
};

// Pause entre exercices (secondes).
export const REST = 5;

// Actus embarquees (repli tant que le staff n'a rien publie, et hors ligne).
// Texte simple uniquement : jamais de HTML (rendu echappe).
export const DEFAULT_BANNERS = [
  {
    id: "securite", tag: "Sécurité", cls: "s1", pinned: true, img: "./img/actus/securite.jpg",
    title: "Angles morts : le réflexe",
    text: "Avant chaque départ, contrôlez rétros et angles morts.",
    detail: "À l'arrêt uniquement : mémorisez ce pas-à-pas.\n• Réglage rétros + contrôle direct avant départ.\n• Vigilance piétons, vélos et trottinettes côté droit.\n• En cas d'accident : sécurisez, alertez le PCC, ne repartez pas."
  },
  {
    id: "sante", tag: "Santé", cls: "s2", pinned: true, img: "./img/actus/sante.jpg",
    title: "Hydratation par temps humide",
    text: "Pluie et vent au Havre : pensez à boire pendant vos battements.",
    detail: "Profitez des terminus pour récupérer.\n• Une gorgée d'eau à chaque battement.\n• Micro-pauses respiratoires de 1 minute.\n• Signalez toute fatigue inhabituelle à l'exploitation."
  },
  {
    id: "eveil", tag: "Éveil musculaire", cls: "s3", pinned: false, img: "./img/actus/eveil.jpg",
    title: "2 minutes avant la PDS",
    text: "Épaules, dos, chevilles : le rituel avant de prendre le volant.",
    detail: "Rituel d'éveil de 2 minutes :\n• 10 rotations d'épaules lentes.\n• Étirement du dos, mains sur les hanches.\n• Flexions de chevilles assis au poste."
  },
  {
    id: "materiel", tag: "Guide", cls: "s4", pinned: false, img: "./img/actus/materiel.jpg",
    title: "Rampe UFR en 3 gestes",
    text: "Déploiement PMR sans stress : la fiche à revoir à l'arrêt.",
    detail: "Rampe UFR, pas-à-pas :\n• Immobilisez le véhicule, frein de parc.\n• Déployez la rampe, accompagnez l'usager.\n• Repliez et vérifiez le verrouillage."
  }
];

// Guides terrain du manuel.
export const DEFAULT_GUIDES = [
  { id: "rampe", kind: "steps", cat: "technique", name: "Rampe UFR", icon: "fauteuil", steps: [
    { t: "Immobilisez le bus et serrez le frein de parc.", img: "" },
    { t: "Déployez la rampe et accompagnez l'usager.", img: "" },
    { t: "Repliez la rampe et vérifiez le verrouillage.", img: "" }
  ], quiz: [
    { q: "Avant de déployer la rampe, que faites-vous ?", a: ["Immobiliser le bus et serrer le frein de parc", "Ouvrir toutes les portes", "Prévenir le PCC"], ok: 0 },
    { q: "Une fois l'usager à bord, que faites-vous ?", a: ["Replier la rampe et vérifier le verrouillage", "Repartir aussitôt", "Laisser la rampe sortie jusqu'au prochain arrêt"], ok: 0 }
  ] },
  { id: "sabrage", kind: "steps", cat: "technique", name: "Sabrage d'aiguille", icon: "tram", steps: [
    { t: "Arrêtez la rame immédiatement, sans reculer.", img: "" },
    { t: "Alertez le PCC et décrivez la situation.", img: "" },
    { t: "Sécurisez les voyageurs à bord.", img: "" },
    { t: "Appliquez les consignes du PCC, ne repartez pas seul.", img: "" }
  ], quiz: [
    { q: "Quelle est la première chose à faire ?", a: ["Arrêter la rame immédiatement, sans reculer", "Reculer pour dégager l'aiguille", "Continuer jusqu'à la station suivante"], ok: 0 },
    { q: "Qui alertez-vous ?", a: ["Le PCC", "Personne, je gère seul", "Les voyageurs"], ok: 0 },
    { q: "Quand pouvez-vous repartir ?", a: ["Quand le PCC vous le dit", "Dès que la voie semble libre", "Après 5 minutes d'attente"], ok: 0 }
  ] },
  { id: "pds-bus", kind: "steps", cat: "pratique", name: "Prise de service bus", icon: "bus", steps: [
    { t: "Effectuez le tour du véhicule (pneus, vitres, feux).", img: "" },
    { t: "Contrôlez niveaux, témoins et titres de transport.", img: "" },
    { t: "Réglez siège, rétros et poste de conduite.", img: "" },
    { t: "Testez portes, girouette et radio avant départ.", img: "" }
  ], quiz: [
    { q: "Pendant le tour du véhicule, que contrôlez-vous ?", a: ["Pneus, vitres et feux", "Uniquement la carrosserie", "Rien, le dépôt l'a déjà fait"], ok: 0 },
    { q: "Que testez-vous avant le départ ?", a: ["Portes, girouette et radio", "Seulement le klaxon", "La climatisation des passagers"], ok: 0 }
  ] },
  { id: "poste", kind: "steps", cat: "pratique", name: "Réglage du poste", icon: "manuel", steps: [
    { t: "Réglez la hauteur et la profondeur du siège.", img: "" },
    { t: "Ajustez le dossier pour soutenir les lombaires.", img: "" },
    { t: "Réglez les rétroviseurs depuis la position de conduite.", img: "" },
    { t: "Positionnez le volant, poignets cassés sur le haut.", img: "" }
  ], quiz: [
    { q: "D'où réglez-vous les rétroviseurs ?", a: ["Depuis la position de conduite", "Debout, à l'extérieur du bus", "Peu importe"], ok: 0 },
    { q: "Le dossier du siège doit…", a: ["Soutenir le bas du dos (lombaires)", "Être le plus incliné possible", "Être tout droit, sans appui"], ok: 0 }
  ] }
];
