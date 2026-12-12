import { chromium } from "playwright";
const b = await chromium.launch();
const VIEWS = ["home", "list", "sante", "seance", "hydro", "manuel", "chat", "urgences", "contacts", "tops", "quiz", "tickets", "account", "souffle", "guide"];
const STAFF = ["admin", "videos", "photos", "hours", "gadmin", "stats", "goadmin", "chatadmin", "tadmin", "list", "editor"];
const found = new Map();
for (const [mat, views] of [["9007", VIEWS], ["8003", STAFF]]) for (const w of [320, 360, 390]) {
  const p = await (await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: w, height: 800 } })).newPage(); await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); /* aujourd'hui 8 h 30 : avant les rappels « Pensez à boire » (10 h) */
  await p.goto((process.env.URL || "https://localhost:8443") + "/"); await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit"); await p.waitForTimeout(1500);
  for (const v of views) {
    await p.evaluate((v) => import("./js/core/nav.js").then((n) => n.show(v)), v); await p.waitForTimeout(500);
    const res = await p.evaluate(() => {
      const out = [];
      const vw = document.documentElement.clientWidth;
      const name = (e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).join(".") : "");
      for (const e of document.querySelectorAll("main:not([hidden]) *, header *")) {
        if (!e.offsetParent && getComputedStyle(e).position !== "fixed") continue;
        const r = e.getBoundingClientRect(); if (!r.width) continue;
        const txt = (e.innerText || "").trim().slice(0, 30).replace(/\n/g, " ");
        // Bandeaux qui defilent volontairement (puces de filtres, legende).
        const inScroller = (() => { for (let a = e.parentElement; a; a = a.parentElement) { if (/(auto|scroll)/.test(getComputedStyle(a).overflowX)) return true; } return false; })();
        if (!inScroller && (r.right > vw + 1 || r.left < -1)) out.push(`hors écran ${name(e)} "${txt}" [${Math.round(r.left)}-${Math.round(r.right)}]`);
        if (["BUTTON", "A", "LABEL", "SPAN", "B", "STRONG", "SMALL", "P", "H1", "H2", "H3"].includes(e.tagName) && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== "visible")
          out.push(`texte coupé ${name(e)} "${txt}"`);
        const par = e.parentElement;
        if (["BUTTON", "A", "INPUT", "SELECT"].includes(e.tagName) && par) {
          const pr = par.getBoundingClientRect(), cs = getComputedStyle(par);
          if (r.right > pr.right + 1 + parseFloat(cs.borderRightWidth) && cs.overflowX === "visible") out.push(`dépasse du parent ${name(e)} "${txt}" (+${Math.round(r.right - pr.right)}px) dans ${name(par)}`);
        }
        if (e.tagName === "BUTTON" && e.id !== "notif-btn" && e.scrollWidth > e.clientWidth + 2) out.push(`bouton trop étroit ${name(e)} "${txt}" (${e.scrollWidth}>${e.clientWidth})`);
      }
      return out;
    });
    for (const r of res) { const k = `${v}: ${r}`; if (!found.has(k)) found.set(k, []); found.get(k).push(w); }
  }
}
for (const [k, ws] of found) console.log(`${k}  @${ws.join(",")}`);
// Les textes coupés avec « … » sont voulus (titres longs) : seuls les autres comptent.
const real = [...found.keys()].filter((k) => !/texte coupé/.test(k));
console.log(real.length ? `FAIL ${real.length} débordement(s)` : `PASS aucun débordement (${found.size - real.length} texte(s) coupé(s) volontairement)`);
await b.close(); process.exit(real.length ? 1 : 0);
