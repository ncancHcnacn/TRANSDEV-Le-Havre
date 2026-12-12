import { chromium } from "playwright";
const b = await chromium.launch(); const errs = [];
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const p = await (await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } })).newPage(); await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); /* aujourd'hui 8 h 30 : avant les rappels « Pensez à boire » (10 h) */
p.on("pageerror", (e) => errs.push(e.message));
await p.goto((process.env.URL || "https://localhost:8443") + "/"); await p.fill("#auth-user", "9007"); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit"); await p.waitForSelector("#view-home:not([hidden])");
async function quiz(pick) {
  await p.evaluate(() => import("./js/core/nav.js").then((n) => n.show("quiz"))); await p.waitForTimeout(300);
  for (let i = 0; i < 20; i++) { const bs = p.locator(".quiz-a button"); const c = await bs.count(); if (!c) break; await bs.nth(pick(c)).click(); await p.waitForTimeout(80); }
  await p.waitForTimeout(400);
}
await quiz((c) => c - 1);
ok(await p.locator(".qr-nurse").isVisible(), "résultat inquiétant : encadré infirmière");
const href = await p.locator(".qr-call").getAttribute("href"); const txt = await p.locator(".qr-call").innerText();
ok(href === "tel:+33235223456" && /02 35 22 34 56/.test(txt), `bouton d'appel : ${txt} → ${href}`);
console.log("   " + (await p.locator(".qr-nurse p").innerText()));
await p.locator(".qr-nurse").screenshot({ path: "quiz-nurse.png" });
await quiz(() => 0);
ok(!(await p.locator(".qr-nurse").count()), "résultat rassurant : pas d'encadré");
await p.evaluate(() => import("./js/core/nav.js").then((n) => n.show("contacts"))); await p.waitForTimeout(400);
const card = p.locator('#view-contacts [data-phone="infirmerie"]');
ok((await card.getAttribute("href")) === "tel:+33235223456" && /02 35 22 34 56/.test(await card.innerText()), "carte Contacts infirmerie inchangée");
ok(!errs.length, "aucune erreur JS " + errs.join(" | "));
await b.close(); process.exit(fails ? 1 : 0);
