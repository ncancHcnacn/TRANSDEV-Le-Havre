import { chromium } from "playwright";
const b = await chromium.launch(); const errs = [];
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const p = await (await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } })).newPage(); await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); /* aujourd'hui 8 h 30 : avant les rappels « Pensez à boire » (10 h) */
p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => { if (m.type() === "error" && /Content Security/.test(m.text())) errs.push(m.text()); });
await p.goto((process.env.URL || "https://localhost:8443") + "/"); await p.fill("#auth-user", "9007"); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit"); await p.waitForTimeout(1500);
await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("monespace-suivi") || k === "monespace-quiz-last") localStorage.removeItem(k); });
const go = (v) => p.evaluate((v) => import("./js/core/nav.js").then((n) => n.show(v)), v);
await go("hydro"); await p.waitForTimeout(300);
ok(!(await p.locator("#view-hydro .sv-hero input, #view-hydro .sv-hero select, #sv-sleep, #sv-stress").count()), "plus aucune saisie de sommeil ou de stress");
ok((await p.locator("#sv-t-som").innerText()) === "—" && /Pas encore de bilan/.test(await p.locator("#sv-bilan-t").innerText()), "sans bilan : sommeil et stress vides, invitation au bilan");
await p.click("#sv-eau-plus"); await p.click("#sv-eau-plus");
await p.screenshot({ path: "sv3-empty.png", fullPage: true });
async function quiz(pick) {
  await p.click("#sv-bilan-go"); await p.waitForTimeout(300);
  for (let i = 0; i < 10; i++) { const bs = p.locator(".quiz-a button"); const c = await bs.count(); if (!c) break; await bs.nth(pick(c)).click(); await p.waitForTimeout(60); }
  await p.locator("#quiz-body [data-go='hydro']").click(); await p.waitForTimeout(400);
}
await quiz((c) => c - 1);
console.log("   tuiles :", await p.locator(".sv-tile b").allInnerTexts(), "|", await p.locator("#sv-msg").innerText());
ok((await p.locator("#sv-t-som").innerText()) === "Moins de 5 h" && (await p.locator("#sv-t-str").innerText()) === "Élevé", "bilan inquiétant repris : < 5 h, stress élevé");
ok(!(await p.locator("#sv-act-souffle").isHidden()), "stress au plus bas : bouton respiration");
for (const th of ["jardin", "foot", "compagnon"]) { await p.click(`[data-th="${th}"]`); await p.waitForTimeout(200); await p.locator("#sv-scene").screenshot({ path: `sv3-${th}-bad.png` }); }
await p.screenshot({ path: "sv3-bad.png", fullPage: true });
await quiz(() => 0);
for (let i = 0; i < 6; i++) await p.click("#sv-eau-plus");
console.log("   tuiles :", await p.locator(".sv-tile b").allInnerTexts(), "|", await p.locator("#sv-msg").innerText());
ok((await p.locator("#sv-t-som").innerText()) === "Plus de 7 h" && (await p.locator("#sv-t-str").innerText()) === "Faible", "nouveau bilan rassurant pris en compte");
for (const th of ["jardin", "foot", "compagnon"]) { await p.click(`[data-th="${th}"]`); await p.waitForTimeout(200); await p.locator("#sv-scene").screenshot({ path: `sv3-${th}-ok.png` }); }
await p.screenshot({ path: "sv3-ok.png", fullPage: true });
ok(!errs.length, "aucune erreur JS/CSP " + errs.join(" | "));
await b.close(); process.exit(fails ? 1 : 0);
