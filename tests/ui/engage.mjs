// Popups a usage unique (ciblee), sondage anonyme dans une actu, boite a suggestions.
import { chromium } from "playwright";
const b = await chromium.launch();
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const URL = (process.env.URL || "https://localhost:8443") + "/";
const login = async (mat) => {
  const p = await (await b.newContext({ ignoreHTTPSErrors: true })).newPage();
  await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); /* avant les rappels « Pensez à boire » */
  p.on("dialog", (d) => d.accept());
  await p.goto(URL); await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit"); await p.waitForTimeout(1500);
  return p;
};
const go = (p, v) => p.evaluate((v) => import("./js/core/nav.js").then((n) => n.show(v)), v);
const api = (p, m, path, body) => p.evaluate(async ([m, path, body]) => {
  const r = await fetch(path, { method: m, headers: { "Content-Type": "application/json", Authorization: "Bearer " + localStorage.getItem("monespace-token") }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); return t ? JSON.parse(t) : null;
}, [m, path, body]);

const staff = await login("8003");
const newsBefore = (await api(staff, "GET", "/api/news")).items;

// 1) Popup ciblee : seul le conducteur la voit, une seule fois.
await go(staff, "padmin"); await staff.waitForTimeout(800);
await staff.fill("#pa-title", "Test popup UI");
await staff.fill("#pa-text", "Bonjour, ceci est pour vous.");
await staff.selectOption("#pa-target", "u-conducteur");
await staff.click("#pa-save"); await staff.waitForTimeout(800);
ok((await staff.locator("#pa-list").textContent()).includes("pas encore vue"), "popup listée « pas encore vue »");

const drv = await login("9007");
await drv.waitForTimeout(4500);
ok(await drv.locator("#msg-pop").isVisible(), "popup affichée au conducteur");
ok((await drv.locator("#msg-pop-title").textContent()) === "Test popup UI", "titre de la popup");
ok(await drv.evaluate(() => getComputedStyle(document.getElementById("msg-pop")).pointerEvents === "none"), "popup non bloquante (pas de voile)");
ok(await drv.evaluate(() => getComputedStyle(document.querySelector("#msg-pop .hcard")).animationName === "pop-in"), "animation d'entrée");
await drv.click("#msg-pop-ok"); await drv.waitForTimeout(500);
ok(!(await drv.locator("#msg-pop").isVisible()), "fermée après « Compris »");
await drv.reload(); await drv.waitForTimeout(4500);
ok(!(await drv.locator("#msg-pop").isVisible()), "plus jamais réaffichée");
await go(staff, "padmin"); await staff.waitForTimeout(800);
ok((await staff.locator("#pa-list").textContent()).includes("· vue"), "staff voit qu'elle a été vue");
await staff.waitForTimeout(3500);
ok(!(await staff.locator("#msg-pop").isVisible()), "popup ciblée invisible pour les autres");

// 2) Sondage anonyme dans une actu.
await go(staff, "create"); await staff.waitForTimeout(300);
await staff.fill("#f-title", "Sondage UI test");
await staff.fill("#f-text", "Votre avis compte");
await staff.uncheck("#f-pinned");
await staff.click("#fq-add-one");
await staff.fill("#fq-list .fq-q", "Pause préférée ?");
await staff.fill("#fq-list .fq-o", "Café\nThé");
await staff.click("#fq-add-text");
await staff.locator("#fq-list .fq-q").nth(1).fill("Une remarque ?");
await staff.click("#f-save"); await staff.waitForTimeout(800);
const id = (await api(staff, "GET", "/api/news")).items.find((n) => n.title === "Sondage UI test")?.id;
ok(!!id, "actu avec sondage publiée");

await drv.evaluate(async () => { await (await import("./js/core/store.js")).syncBanners(); });
await drv.evaluate((id) => import("./js/accueil/banners.js").then((m) => m.showDetail(id)), id); await drv.waitForTimeout(800);
ok(await drv.locator("#poll").isVisible(), "questionnaire visible sous l'article");
await drv.click("#poll label.popt:has-text('Thé')");
await drv.fill("#poll textarea", "Plus de micro-ondes");
await drv.click("#poll-send"); await drv.waitForTimeout(800);
ok((await drv.locator("#poll").textContent()).includes("100 %"), "résultats affichés après réponse");
ok(!(await drv.locator("#poll").textContent()).includes("micro-ondes"), "réponses libres cachées aux conducteurs");
await drv.evaluate((id) => import("./js/accueil/banners.js").then((m) => m.showDetail(id)), id); await drv.waitForTimeout(800);
ok(!(await drv.locator("#poll-send").count()), "impossible de répondre deux fois");
await staff.evaluate(async () => { await (await import("./js/core/store.js")).syncBanners(); });
await staff.evaluate((id) => import("./js/accueil/banners.js").then((m) => m.showDetail(id)), id); await staff.waitForTimeout(800);
ok((await staff.locator("#poll").textContent()).includes("micro-ondes"), "staff lit les réponses libres (sans auteur)");

// 3) Boite a suggestions.
await go(drv, "suggest"); await drv.waitForTimeout(300);
await drv.fill("#sg-text", "Suggestion UI test : un abri au terminus");
await drv.click("#sg-send"); await drv.waitForTimeout(800);
ok(await drv.locator("#view-home").isVisible(), "retour à l'accueil après envoi");
await go(staff, "sadmin"); await staff.waitForTimeout(800);
const item = staff.locator(".sa-item", { hasText: "Suggestion UI test" });
ok(await item.count() === 1, "suggestion reçue par le staff");
ok(!(await item.textContent()).includes("Robin"), "aucun nom affiché");
await item.locator("button").click(); await staff.waitForTimeout(800);
ok(await staff.locator(".sa-item", { hasText: "Suggestion UI test" }).count() === 0, "suggestion classée « traitée »");

// Nettoyage.
await api(staff, "PUT", "/api/news", newsBefore);
for (const p of await api(staff, "GET", "/api/popups")) if (p.title === "Test popup UI") await api(staff, "DELETE", `/api/popups/${p.id}`);
await b.close(); process.exit(fails ? 1 : 0);
