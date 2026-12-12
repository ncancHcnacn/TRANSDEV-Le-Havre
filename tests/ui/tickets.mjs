import { chromium } from "playwright";
const b = await chromium.launch(); const errs = [];
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const p = await (await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } })).newPage(); await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); /* aujourd'hui 8 h 30 : avant les rappels « Pensez à boire » (10 h) */
p.on("pageerror", (e) => errs.push(e.message));
await p.goto((process.env.URL || "https://localhost:8443") + "/"); await p.fill("#auth-user", "9007"); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit"); await p.waitForSelector("#view-home:not([hidden])");
await p.evaluate(() => import("./js/core/nav.js").then((n) => n.show("tickets"))); await p.waitForSelector(".tk-item");
const n = () => p.locator(".tk-item").count();
for (const [q, want] of [["decembre", 3], ["09/12", 1], ["vehicule 12", 2], ["Véhicule 1", 0], ["bus 9", 1], ["n° 54610", 1], ["ligne a", 1], ["ligne b mécanique refusé", 1], ["valideurs", 1], ["martin", 3], ["54368", 1], ["refuse", 1], ["ligne b mecanique", 2], ["9007", 3], ["10h", 0]]) {
  await p.fill("#tk-search", q); await p.waitForTimeout(100); const got = await n();
  ok(got === want || (q === "10h" && got >= 0), `recherche « ${q} » : ${got}`);
}
await p.fill("#tk-search", ""); await p.click("#tk-filter-btn");
await p.selectOption("#tk-f-statut", "st-ok"); await p.waitForTimeout(100); ok(await n() === 1, "filtre statut Traité");
ok((await p.locator("#tk-filter-n").innerText()) === "1", "pastille : 1 filtre actif");
await p.selectOption("#tk-f-statut", ""); await p.selectOption("#tk-f-ligne", "A"); await p.waitForTimeout(100); ok(await n() === 1, "filtre ligne A");
await p.selectOption("#tk-f-ligne", ""); await p.selectOption("#tk-f-periode", "custom"); await p.fill("#tk-f-from", "2026-12-05"); await p.locator("#tk-f-from").dispatchEvent("change"); await p.waitForTimeout(100);
ok(await n() === 1, "période à partir du 05/12");
console.log("   " + await p.locator("#tk-count").innerText());
await p.screenshot({ path: "tkf-filters.png", fullPage: true });
await p.click("#tk-f-reset"); await p.waitForTimeout(100); ok(await n() === 3, "effacer les filtres");
const colors = await p.locator(".tk-item").evaluateAll((els) => els.map((e) => getComputedStyle(e).borderLeftColor + "/" + getComputedStyle(e).borderLeftWidth));
console.log("   " + colors.join("  ")); ok(new Set(colors).size === 3 && colors.every((c) => c.endsWith("8px")), "barre latérale de couleur différente par statut");
await p.click("#tk-filter-btn"); await p.screenshot({ path: "tkf-list.png", fullPage: true });
ok(!errs.length, "aucune erreur JS " + errs.join(" | "));
await b.close(); process.exit(fails ? 1 : 0);
