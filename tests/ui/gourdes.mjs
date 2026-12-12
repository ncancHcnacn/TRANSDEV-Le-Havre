import { chromium } from "playwright";
const b = await chromium.launch(); const errs = [];
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
for (const w of [320, 390]) {
  const p = await (await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: w, height: 800 } })).newPage();
  p.on("pageerror", (e) => errs.push(e.message));
  await p.clock.install({ time: new Date("2026-12-10T14:00:00") });
  await p.goto((process.env.URL || "https://localhost:8443") + "/"); await p.fill("#auth-user", "9007"); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit"); await p.waitForTimeout(1500);
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("monespace-suivi")) localStorage.removeItem(k); });
  await p.evaluate(() => import("./js/core/nav.js").then((n) => n.show("hydro"))); await p.waitForTimeout(400);
  await p.waitForTimeout(2600); // le rappel « Pensez à boire » peut s'ouvrir après 2 s
  if (await p.locator("#hydro-pop").isVisible()) await p.click("#hydro-close");
  // Niveau d'eau (y du haut de l'eau) ; gourde vide : pas d'eau dessinee = fond (228).
  const lv = async (k) => { const r = p.locator(`#sv-gourde rect[fill='url(#gw${k})']`); return (await r.count()) ? Number(await r.getAttribute("y")) : 228; };
  const e0 = [await lv(0), await lv(1)];
  for (let i = 0; i < 5; i++) await p.click("#sv-eau-plus");
  const e1 = [await lv(0), await lv(1)];
  console.log("   niveaux (y) vides", e0, "après 5 « J'ai bu »", e1, await p.locator("#sv-eau-n").innerText());
  ok(e1[0] < e0[0] && e1[1] < e0[1] && e1[0] < e1[1], `${w}px : gourde 1 pleine, gourde 2 entamée`);
  ok(await p.locator("#sv-gourde path[stroke-dasharray]").count() === 1, `${w}px : un seul trait « niveau à atteindre »`);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${w}px : pas de débordement`);
  await p.locator(".sv-water").screenshot({ path: `gd2-${w}.png` });
  await p.click('[data-th="foot"]'); await p.waitForTimeout(300);
  if (w === 390) await p.locator("#sv-scene").screenshot({ path: "gd2-foot.png" });
}
ok(!errs.length, "aucune erreur JS " + errs.join(" | "));
await b.close(); process.exit(fails ? 1 : 0);
