// Themes du suivi : chaque scene (dessin original, SVG) reflete l'etat du jour,
// de facon progressive. Valeurs de 0 (mauvais) a 1 (tres bien) :
//   eau : hydratation, som : sommeil / fatigue, str : calme (1 = pas de stress).

const clamp = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * clamp(t);
// Melange de deux couleurs "#rrggbb".
function mix(c1, c2, t) {
  const a = c1.match(/\w\w/g).map((h) => parseInt(h, 16)), b = c2.match(/\w\w/g).map((h) => parseInt(h, 16));
  return "#" + a.map((v, i) => Math.round(lerp(v, b[i], t)).toString(16).padStart(2, "0")).join("");
}
// Interpolation sur trois paliers (valeurs pour t = 0, 0.5, 1).
const steps3 = (t, a, b, c) => (t < 0.5 ? lerp(a, b, t * 2) : lerp(b, c, (t - 0.5) * 2));
const mix3 = (t, a, b, c) => (t < 0.5 ? mix(a, b, t * 2) : mix(b, c, (t - 0.5) * 2));
const r1 = (x) => Math.round(x * 10) / 10;
// Apparition progressive sous un seuil : 0 au-dessus de `from`, 1 a `to`.
const fadeBelow = (v, from, to) => clamp((from - v) / (from - to));

let seq = 0; // identifiants uniques des degrades (plusieurs scenes sur la page)

function zzz(x, y, op, color = "#1E1E1E") {
  if (op <= 0.02) return "";
  return `<g class="th-z" fill="${color}" font-family="Verdana" font-weight="bold" opacity="${r1(op * 0.85)}">
    <text x="${r1(x)}" y="${r1(y)}" font-size="13">z</text><text x="${r1(x + 11)}" y="${r1(y - 12)}" font-size="17">z</text>${op > 0.5 ? `<text x="${r1(x + 25)}" y="${r1(y - 28)}" font-size="22">Z</text>` : ""}</g>`;
}

// Ciel commun : du grand soleil (calme) a l'orage (stress), par degres.
function sky(id, t) {
  const top = mix3(t, "#5A6470", "#A9BCCB", "#7CC8F2"), bot = mix3(t, "#98A2AD", "#E4EBF0", "#D8F0FF");
  const cloud = mix3(t, "#3E454D", "#C7CDD3", "#FFFFFF");
  const big = r1(lerp(1.25, 0.55, t)); // nuages plus gros quand le stress monte
  const rain = fadeBelow(t, 0.45, 0.1);
  return `<defs><linearGradient id="sky${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bot}"/></linearGradient></defs>
    <rect width="320" height="220" fill="url(#sky${id})"/>
    <g opacity="${r1(clamp(t * 1.4 - 0.2))}"><circle class="th-sun" cx="266" cy="44" r="22" fill="#FFD23F"/><circle cx="266" cy="44" r="32" fill="#FFD23F" opacity=".25"/></g>
    <g fill="${cloud}">
      <g transform="translate(96 38) scale(${big})"><ellipse rx="44" ry="16"/><ellipse cx="26" cy="-8" rx="28" ry="16"/></g>
      <g transform="translate(236 46) scale(${big})"><ellipse rx="50" ry="18"/><ellipse cx="-24" cy="-8" rx="26" ry="14"/></g></g>
    ${rain ? `<g stroke="#C9D3DC" stroke-width="2" opacity="${r1(rain * 0.8)}">${Array.from({ length: Math.round(4 + rain * 10) }, (_, i) => `<path d="M${30 + i * 22} ${66 + (i % 3) * 14} l-5 13"/>`).join("")}</g>` : ""}
    ${t < 0.15 ? `<path class="th-bolt" d="M238 62 l-12 26 h12 l-8 24 l24 -32 h-13 l9 -18z" fill="#FFD23F"/>` : ""}`;
}

// ---------- Jardin ----------
// grow (0 a 1, part de l'objectif d'eau du jour) : la plante grandit a chaque
// gorgee ; eau (sante : en avance ou en retard sur l'heure) : couleur, port.
function jardin({ eau, som, str, grow = 1 }) {
  const id = ++seq;
  const g = r1(lerp(0.55, 1, clamp(grow)) * 1000) / 1000;
  const leaf = mix3(eau, "#B59545", "#8BAA3E", "#3E9B43");
  const leafDark = mix3(eau, "#8E7232", "#6E8A2C", "#2C7A32");
  const soil = mix3(eau, "#A8865A", "#7A5230", "#5E3B1E");
  const hill0 = mix3(eau, "#D6C690", "#B8CF86", "#9BD08B"), hill1 = mix3(eau, "#C7B47A", "#A2BC6E", "#7FBF6E");
  // Tige : se redresse au fur et a mesure qu'on boit.
  const cx = steps3(eau, 178, 170, 160), cy = steps3(eau, 116, 120, 120);
  const hx = steps3(eau, 210, 182, 160), hy = steps3(eau, 124, 92, 78);
  const lr = steps3(eau, 38, 0, -30);
  const leafShape = (x, y, rot, flip) => `<g transform="translate(${r1(x)} ${r1(y)}) rotate(${r1(rot)}) scale(${flip} 1)">
    <path d="M0 0 C -14 -22 -44 -22 -54 2 C -36 16 -12 14 0 0 Z" fill="${leaf}"/><path d="M0 0 Q -26 -6 -50 2" stroke="${leafDark}" stroke-width="2" fill="none"/></g>`;
  // Fleur : les petales s'ouvrent progressivement avec le sommeil (bouton -> fleur).
  const o = clamp(som);
  const petals = [-154, -103, -51, 0, 51, 103, 154].map((a) =>
    `<ellipse cy="${r1(-lerp(10, 18, o))}" rx="${r1(lerp(5, 10, o))}" ry="${r1(lerp(14, 17, o))}" fill="url(#pet${id})" transform="rotate(${r1(a * lerp(0.12, 1, o))})"/>`).join("");
  const tilt = r1(steps3(eau, 60, 20, 0) * (1 - o * 0.6));
  const sepal = r1(1 - o * 0.8);
  const flower = `<g transform="translate(${r1(hx)} ${r1(hy)}) rotate(${tilt})"><g class="${o > 0.75 ? "th-sway" : ""}">${petals}
    <circle r="${r1(lerp(3, 11, o))}" fill="#FFC21A"/><circle r="${r1(lerp(1, 5, o))}" fill="#F09A00"/>
    <path d="M${-r1(lerp(10, 5, o))} 4 Q0 ${r1(lerp(-10, 2, o))} ${r1(lerp(10, 5, o))} 4 Q0 10 ${-r1(lerp(10, 5, o))} 4 Z" fill="${leaf}" opacity="${sepal}"/></g></g>
    ${zzz(hx + 14, hy - 14, fadeBelow(som, 0.45, 0.1))}`;
  const crack = fadeBelow(eau, 0.5, 0.15);
  const cracks = crack ? `<g stroke="#7E5E36" stroke-width="2" fill="none" opacity="${r1(crack)}"><path d="M24 200 l12 6 l9 -5 l8 7"/><path d="M234 206 l10 -5 l14 6"/><path d="M286 198 l6 8"/></g>` : "";
  const dew = clamp((eau - 0.6) / 0.3);
  const drops = dew ? `<g fill="#5BB8EA" opacity="${r1(dew)}"><path d="M118 132 q5 7 0 10 q-5 -3 0 -10z"/><path d="M208 142 q5 7 0 10 q-5 -3 0 -10z"/></g>` : "";
  const grass = [18, 48, 92, 236, 268, 300].map((x) => `<path d="M${x} 190 q2 -14 6 -18 q-1 10 2 18 q3 -12 8 -14 q-3 8 -2 14z" fill="${leaf}"/>`).join("");
  const fence = Array.from({ length: 11 }, (_, i) => `<path d="M${6 + i * 30} 176 v-38 l6 -7 l6 7 v38z" fill="#FFFFFF" stroke="#D9D2C5"/>`).join("");
  return `<svg viewBox="0 0 320 220" class="th th-jardin" role="img" aria-label="Le jardin">
    ${sky(id, str)}
    <defs><radialGradient id="pet${id}" cx=".5" cy=".8" r=".9"><stop offset="0" stop-color="#FF6B6B"/><stop offset="1" stop-color="#E00000"/></radialGradient>
      <linearGradient id="pot${id}" x1="0" x2="1"><stop offset="0" stop-color="#C8643A"/><stop offset=".6" stop-color="#B4532C"/><stop offset="1" stop-color="#93421F"/></linearGradient></defs>
    <ellipse cx="60" cy="190" rx="140" ry="46" fill="${hill0}"/><ellipse cx="270" cy="194" rx="150" ry="50" fill="${hill1}"/>
    <path d="M0 150 h320" stroke="#D9D2C5" stroke-width="3"/><path d="M0 162 h320" stroke="#D9D2C5" stroke-width="3"/>${fence}
    <path d="M0 186 Q80 178 160 184 T320 182 V220 H0 Z" fill="${soil}"/>${cracks}${grass}
    <g transform="translate(160 186) scale(${g}) translate(-160 -186)">
    <path d="M160 186 Q${r1(cx)} ${r1(cy)} ${r1(hx)} ${r1(hy)}" stroke="#2F7A32" stroke-width="6" fill="none" stroke-linecap="round"/>
    ${leafShape(159, 158, lr, 1)}${leafShape((160 + cx) / 2 + 3, (186 + cy) / 2 - 8, -lr, -1)}
    ${drops}${flower}</g>
    <path d="M128 184 h64 l-7 34 h-50 z" fill="url(#pot${id})"/><rect x="122" y="178" width="76" height="11" fill="#A94A25"/><rect x="122" y="178" width="76" height="3" fill="#D27A50"/>
  </svg>`;
}

// ---------- Equipe de foot ----------
// Joueur articule : angles du buste, des bras et des jambes (en degres).
// Genou : un angle positif ramene le talon vers l'arriere.
function player({ torso, armL, armR, legL, legR, kneeL, kneeR }, face, nod = 0) {
  const skin = "#E8B48A";
  const leg = (a, k, back) => `<g transform="rotate(${r1(a)})">
    <rect x="-5" y="0" width="10" height="22" rx="5" fill="${skin}"/>
    <g transform="translate(0 20) rotate(${r1(k)})"><rect x="-5" y="0" width="10" height="20" rx="4" fill="${back ? "#C40000" : "#FF0000"}"/><rect x="-4" y="16" width="10" height="2" fill="#fff"/><path d="M-6 19 h14 a4 4 0 0 1 0 7 h-14z" fill="#1E1E1E"/></g></g>`;
  const arm = (a) => `<g transform="translate(0 -36) rotate(${r1(a)})"><rect x="-4.5" y="0" width="9" height="12" rx="4" fill="#FF0000"/><rect x="-4" y="10" width="8" height="16" rx="4" fill="${skin}"/></g>`;
  return `${leg(legL, kneeL, true)}
    <g transform="rotate(${r1(torso)})">${arm(armL)}
      <path d="M-13 -40 q13 -6 26 0 l-2 34 h-22 z" fill="#FF0000"/><path d="M-11 -8 h22 l2 12 h-26 z" fill="#1E1E1E"/>
      <text x="0" y="-18" font-family="Verdana" font-weight="bold" font-size="12" fill="#fff" text-anchor="middle">10</text>
      <g transform="translate(0 -52) rotate(${r1(nod)} 0 10)"><circle r="12" fill="${skin}"/><path d="M-12 -2 q2 -14 14 -12 q10 1 10 10 q-6 -6 -14 -3 q-6 2 -10 5z" fill="#3B2A1E"/>${face}</g>
      ${arm(armR)}</g>${leg(legR, kneeR, false)}`;
}

// Poses : plie en deux (0), debout (0.5), course balle au pied (1).
const POSES = [
  { torso: 70, armL: -50, armR: -64, legL: 12, legR: -10, kneeL: 4, kneeR: 4 },
  { torso: 0, armL: 14, armR: -14, legL: 6, legR: -6, kneeL: 0, kneeR: 0 },
  { torso: 14, armL: 50, armR: -55, legL: 30, legR: -38, kneeL: 55, kneeR: 12 },
];
const poseAt = (t) => Object.fromEntries(Object.keys(POSES[0]).map((k) => [k, steps3(t, POSES[0][k], POSES[1][k], POSES[2][k])]));

function foot({ eau, som, str }) {
  const id = ++seq;
  const crowdOn = lerp(0.2, 1, str);
  let crowd = "";
  for (let row = 0; row < 3; row++) for (let i = 0; i < 26; i++) {
    if (((i * 7 + row * 11) % 20) / 20 >= crowdOn) continue;
    const c = ["#FF0000", "#FFFFFF", "#FF0000", "#FFD23F", "#1E1E1E"][(i + row) % 5];
    crowd += `<circle class="${str > 0.7 ? "th-fan" : ""}" cx="${8 + i * 12 + (row % 2) * 6}" cy="${74 + row * 10}" r="4.5" fill="${c}"/>`;
  }
  // Yeux : les paupieres se ferment peu a peu, les cernes se creusent.
  const eyeH = r1(lerp(0.25, 2, clamp((som - 0.1) / 0.8)));
  const smile = r1(lerp(-1.5, 4, som));
  const eyes = `<ellipse cx="3" cy="-1" rx="1.9" ry="${eyeH}" fill="#1E1E1E"/><ellipse cx="9" cy="-1" rx="1.9" ry="${eyeH}" fill="#1E1E1E"/>
    <path d="M1 2.5 q2.5 2 5 0 M7 2.5 q2.5 2 5 0" stroke="#8E6E8E" stroke-width="1.4" fill="none" opacity="${r1(fadeBelow(som, 0.6, 0.15))}"/>
    ${som < 0.25 ? `<ellipse cx="7" cy="6.5" rx="2.5" ry="2.2" fill="#1E1E1E"/>` : `<path d="M3 5.5 q3 ${smile} 6 0" stroke="#1E1E1E" stroke-width="1.8" fill="none"/>`}`;
  const px = steps3(eau, 150, 150, 136), py = steps3(eau, 162, 162, 160);
  const bx = steps3(eau, 104, 184, 196);
  const ball = `<g class="${eau > 0.75 ? "th-ball" : ""}"><circle cx="${r1(bx)}" cy="198" r="10" fill="#fff" stroke="#1E1E1E" stroke-width="1.5"/><path d="M${r1(bx)} 192 l5 4 l-2 6 h-6 l-2 -6z" fill="#1E1E1E"/></g>`;
  const bottle = eau < 0.35 ? `<g transform="translate(214 196) rotate(84)" opacity="${r1(fadeBelow(eau, 0.35, 0.15))}"><rect x="-5" y="-12" width="11" height="24" rx="3" fill="#CFE8F5" stroke="#7A8A96" stroke-width="1.5"/><rect x="-2" y="-16" width="5" height="4" fill="#7A8A96"/></g>` : "";
  // Tete du joueur selon la pose (pour placer sueur et « zzz »).
  const headX = px + steps3(eau, 52, 0, 13), headY = py + steps3(eau, -18, -52, -50);
  const sw = fadeBelow(eau, 0.55, 0.15);
  const sweat = sw ? `<g fill="#5BB8EA" opacity="${r1(sw)}"><path d="M${r1(headX + 16)} ${r1(headY - 8)} q5 7 0 10 q-5 -3 0 -10z"/>${sw > 0.5 ? `<path d="M${r1(headX + 24)} ${r1(headY + 6)} q4 6 0 8 q-4 -2 0 -8z"/>` : ""}</g>` : "";
  const zz = zzz(headX + 14, headY - 16, fadeBelow(som, 0.45, 0.1), "#fff");
  return `<svg viewBox="0 0 320 220" class="th th-foot" role="img" aria-label="L'équipe de foot">
    ${sky(id, str)}
    <defs><linearGradient id="pitch${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3B9A45"/><stop offset="1" stop-color="#2E8238"/></linearGradient></defs>
    <path d="M0 60 L320 60 L320 104 L0 104 Z" fill="#2B2B2B"/><path d="M0 60 h320" stroke="#FF0000" stroke-width="4"/>
    ${crowd}
    <rect y="104" width="320" height="116" fill="url(#pitch${id})"/>
    ${[0, 1, 2, 3].map((i) => `<path d="M${i * 90 - 20} 104 h45 l-20 116 h-45 z" fill="#fff" opacity=".05"/>`).join("")}
    <g stroke="#fff" stroke-width="2" fill="none" opacity=".75"><path d="M0 114 h320"/><ellipse cx="60" cy="160" rx="70" ry="22"/><path d="M60 114 v106"/></g>
    <g stroke="#fff" stroke-width="4" fill="none"><path d="M262 194 v-62 h52 v62"/></g>
    <g stroke="#fff" stroke-width="1" opacity=".5">${[0, 1, 2, 3, 4].map((i) => `<path d="M${270 + i * 10} 134 v58"/>`).join("")}<path d="M264 150 h48 M264 168 h48"/></g>
    <ellipse cx="${r1(px + 6)}" cy="206" rx="34" ry="5" fill="#000" opacity=".18"/>
    <g transform="translate(${r1(px)} ${r1(py)})"><g class="${eau > 0.75 ? "th-run" : ""}">${player(poseAt(eau), eyes, lerp(28, 0, som / 0.8))}</g></g>
    ${ball}${bottle}${sweat}${zz}
  </svg>`;
}

// ---------- Petit compagnon (Plouf, une goutte d'eau) ----------
function compagnon({ eau, som, str }) {
  const id = ++seq;
  const c1 = mix3(eau, "#E9DEC4", "#B5D8EA", "#8AD3FF"), c2 = mix3(eau, "#BBA77C", "#6FA8C6", "#2F95D6");
  const dark = mix3(eau, "#9C8858", "#5B8FAA", "#1F78B4");
  const crack = fadeBelow(eau, 0.45, 0.1);
  const cracks = crack ? `<g stroke="${dark}" stroke-width="2.5" fill="none" stroke-linecap="round" opacity="${r1(crack)}"><path d="M136 152 l10 8 l-4 10"/><path d="M186 136 l-8 10 l6 8"/></g>` : "";
  const shine = `<ellipse cx="134" cy="116" rx="8" ry="16" fill="#fff" opacity="${r1(lerp(0, 0.75, eau))}" transform="rotate(22 134 116)"/><circle cx="142" cy="96" r="3.5" fill="#fff" opacity="${r1(lerp(0, 0.6, eau))}"/>`;
  // Paupieres : descendent progressivement quand le sommeil manque.
  const lid = clamp(1 - (som - 0.08) / 0.8); // 0 = ouvert, 1 = ferme
  let eyes;
  if (lid > 0.92) eyes = `<g stroke="#1E1E1E" stroke-width="3" fill="none" stroke-linecap="round"><path d="M134 142 q10 6 20 0 M168 142 q10 6 20 0"/></g>`;
  else {
    const lidY = r1(128 + 24 * lid);
    eyes = `<defs><clipPath id="eye${id}"><ellipse cx="144" cy="140" rx="11" ry="12"/><ellipse cx="178" cy="140" rx="11" ry="12"/></clipPath></defs>
      <g clip-path="url(#eye${id})"><rect x="120" y="120" width="80" height="40" fill="#fff"/>
        <g class="${lid < 0.2 ? "th-blink" : ""}"><circle cx="146" cy="143" r="6" fill="#1E1E1E"/><circle cx="180" cy="143" r="6" fill="#1E1E1E"/><circle cx="148" cy="140" r="2" fill="#fff"/><circle cx="182" cy="140" r="2" fill="#fff"/></g>
        <rect x="120" y="${r1(lidY - 24)}" width="80" height="24" fill="${c2}"/><path d="M120 ${lidY} h80" stroke="${dark}" stroke-width="2"/></g>`;
  }
  const bags = `<g stroke="#7E6A8E" stroke-width="2" fill="none" opacity="${r1(fadeBelow(som, 0.6, 0.1) * 0.7)}"><path d="M135 154 q9 4 18 0 M169 154 q9 4 18 0"/></g>`;
  // Bouche : du grand sourire a la grimace, en continu.
  const curve = r1(lerp(-7, 12, str));
  const mouth = str < 0.2
    ? `<path d="M148 170 q4 -6 8 0 q4 6 8 0 q4 -6 8 0" stroke="#1E1E1E" stroke-width="3" fill="none" stroke-linecap="round"/>`
    : `<path d="M150 ${r1(166 - curve / 3)} q11 ${curve} 22 0" stroke="#1E1E1E" stroke-width="3" fill="${curve > 6 ? "#8E2A2A" : "none"}" stroke-linecap="round"/>`;
  const sw = fadeBelow(str, 0.5, 0.15);
  const sweat = sw ? `<path d="M204 112 q6 9 0 13 q-6 -4 0 -13z" fill="#5BB8EA" stroke="#2F8CC4" opacity="${r1(sw)}"/>` : "";
  const cheeks = `<g fill="#FF7E9A" opacity="${r1(0.5 * clamp(Math.min(eau, str) * 1.4 - 0.3))}"><ellipse cx="131" cy="158" rx="7" ry="4"/><ellipse cx="191" cy="158" rx="7" ry="4"/></g>`;
  const glow = clamp((Math.min(eau, som, str) - 0.7) / 0.25);
  const sparkles = glow ? `<g fill="#FFC21A" class="th-sparkle" opacity="${r1(glow)}"><path d="M88 92 l3 9 l9 3 l-9 3 l-3 9 l-3 -9 l-9 -3 l9 -3z"/><path d="M232 74 l2 6 l6 2 l-6 2 l-2 6 l-2 -6 l-6 -2 l6 -2z"/><path d="M240 150 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 l5 -2z"/></g>` : "";
  const anim = glow > 0.5 ? "th-bounce" : str < 0.25 ? "th-shake" : som < 0.3 ? "th-droop" : "";
  const bgIn = mix3(str, "#EEF0F2", "#FFFFFF", "#FFFFFF"), bgOut = mix3(str, "#D3D8DE", "#EEF2F5", "#E6F6FF");
  return `<svg viewBox="0 0 320 220" class="th th-compagnon" role="img" aria-label="Plouf, le petit compagnon">
    <defs><radialGradient id="bg${id}" cx=".5" cy=".4" r=".8"><stop offset="0" stop-color="${bgIn}"/><stop offset="1" stop-color="${bgOut}"/></radialGradient>
      <radialGradient id="body${id}" cx=".38" cy=".35" r=".8"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></radialGradient></defs>
    <rect width="320" height="220" fill="url(#bg${id})"/>
    <path d="M0 196 Q160 184 320 196 V220 H0 Z" fill="${mix3(eau, "#E6DCC2", "#D7E2C8", "#BFE3C2")}"/>
    <ellipse cx="161" cy="203" rx="54" ry="7" fill="#000" opacity=".14"/>
    <g class="${anim}">
      <path d="M161 50 C 150 86 106 112 106 152 C 106 185 131 203 161 203 C 191 203 216 185 216 152 C 216 112 172 86 161 50 Z" fill="url(#body${id})" stroke="${dark}" stroke-width="3"/>
      ${shine}${cracks}${eyes}${bags}${cheeks}${mouth}${sweat}
    </g>${sparkles}${zzz(206, 94, fadeBelow(som, 0.45, 0.1))}
  </svg>`;
}

export const THEMES = {
  jardin: { name: "Jardin", draw: jardin, msg: {
    eau: "Votre jardin a soif : buvez un peu d'eau pour le faire reverdir.",
    som: "La fleur reste fermée : une nuit plus longue l'aiderait à s'ouvrir.",
    str: "L'orage gronde sur le jardin : prenez 2 minutes pour respirer.",
    ok: "Votre jardin est en pleine forme, bravo !" } },
  foot: { name: "Équipe de foot", draw: foot, msg: {
    eau: "Votre joueur est à bout de souffle : hydratez-le !",
    som: "Le joueur bâille sur le terrain : il lui faut plus de récupération.",
    str: "La pluie tombe sur le stade : un exercice de respiration calmera le jeu.",
    ok: "L'équipe est au top et les tribunes chantent, continuez comme ça !" } },
  compagnon: { name: "Petit compagnon", draw: compagnon, msg: {
    eau: "Plouf se dessèche : buvez un peu d'eau avec lui.",
    som: "Plouf tombe de sommeil : une bonne nuit lui ferait du bien.",
    str: "Plouf est tout tendu : respirez ensemble 2 minutes.",
    ok: "Plouf rayonne : il est en pleine forme !" } },
};
