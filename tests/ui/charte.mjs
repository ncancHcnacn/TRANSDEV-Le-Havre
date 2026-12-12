// Charte Transdev sur chaque ecran : Verdana partout, angles droits (hors
// decors ronds voulus), logo non deforme.
import { chromium } from "playwright";
const U = process.env.URL || "https://localhost:8443";
const b = await chromium.launch();
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
// Decors ronds voulus : point d'enregistrement, halo de respiration, gouttes.
const ROUND_OK = ".rec-dot, .sf-halo, .sv-fx i, input[type=checkbox], input[type=radio], input[type=range], input[type=color]";
const VIEWS = {
  9007: ["home", "sante", "hydro", "manuel", "tickets", "quiz", "souffle", "contacts", "urgences", "chat", "account", "seance", "tops", "list", "suggest", "suivi"],
  8003: ["admin", "editor", "create", "videos", "gadmin", "stats", "goadmin", "chatadmin", "tadmin", "uadmin", "padmin", "sadmin", "photos", "campaigns"],
};
const bad = { font: new Map(), round: new Map() };
for (const [mat, views] of Object.entries(VIEWS)) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) });
  await p.goto(U + "/"); await p.waitForSelector("#auth-user"); await p.waitForTimeout(300);
  if (mat === "9007") {
    const img = await p.evaluate(() => { const l = document.querySelector(".auth-logo"); const s = getComputedStyle(l); const w = l.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), h = l.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom); return [w / h, l.naturalWidth / l.naturalHeight, s.backgroundColor]; });
    ok(Math.abs(img[0] - img[1]) < 0.02, "logo de connexion : proportions d'origine");
    ok(img[2] === "rgb(255, 0, 0)", "logo blanc sur le rouge officiel #FF0000");
  }
  await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit");
  await p.waitForSelector("#view-home:not([hidden])"); await p.waitForTimeout(800);
  if (mat === "9007") {
    const lg = await p.evaluate(() => { const l = document.querySelector(".topbar .logo"); return [l.clientWidth / l.clientHeight, l.naturalWidth / l.naturalHeight]; });
    ok(Math.abs(lg[0] - lg[1]) < 0.02, "logo du bandeau : proportions d'origine");
    // Pictogrammes et images du CSS : chaque url() se charge (chemins relatifs au fichier CSS).
    const missing = await p.evaluate(async () => {
      const urls = new Set();
      for (const sh of document.styleSheets) for (const r of sh.cssRules) {
        for (const m of (r.cssText || "").matchAll(/url\("?([^")]+)"?\)/g)) if (!m[1].startsWith("data:")) urls.add(new URL(m[1], sh.href).href);
      }
      const bad = [];
      for (const u of urls) { const res = await fetch(u); if (!res.ok) bad.push(u); }
      return { n: urls.size, bad };
    });
    ok(missing.n > 30 && missing.bad.length === 0, `images du CSS chargées (${missing.n})` + (missing.bad.length ? " manquantes : " + missing.bad.slice(0, 3).join(", ") : ""));
  }
  for (const v of views) {
    await p.evaluate((v) => import("./js/core/nav.js").then((n) => n.show(v)), v); await p.waitForTimeout(400);
    const r = await p.evaluate((ROUND_OK) => {
      const out = { font: [], round: [] };
      const name = (e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (e.classList.length ? "." + [...e.classList].join(".") : "");
      for (const e of document.querySelectorAll("body *")) {
        if (e.closest("svg") || !e.getClientRects().length) continue;
        const s = getComputedStyle(e);
        if (s.visibility === "hidden" || s.display === "none") continue;
        if (!/^"?Verdana/i.test(s.fontFamily)) out.font.push(name(e) + " (" + s.fontFamily + ")");
        if (!e.matches(ROUND_OK) && ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomLeftRadius", "borderBottomRightRadius"].some((k) => parseFloat(s[k]) > 0)) out.round.push(name(e));
      }
      return out;
    }, ROUND_OK);
    for (const k of ["font", "round"]) r[k].forEach((x) => { if (!bad[k].has(x)) bad[k].set(x, new Set()); bad[k].get(x).add(v); });
  }
  await ctx.close();
}
for (const [x, vs] of bad.font) console.log(`   police : ${x} @${[...vs].join(",")}`);
for (const [x, vs] of bad.round) console.log(`   arrondi : ${x} @${[...vs].join(",")}`);
ok(bad.font.size === 0, "Verdana sur tous les éléments visibles");
ok(bad.round.size === 0, "angles droits partout (hors décors ronds voulus)");
await b.close();
process.exit(fails ? 1 : 0);
