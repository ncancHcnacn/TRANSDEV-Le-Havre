// Raccrocher (des deux cotes, appli fermee en plein appel), « J'ai bu » avec
// petite vue du personnage, alertes email des managers (demonstration).
import { chromium } from "playwright";
const U = process.env.URL || "https://localhost:8443";
const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--disable-features=WebRtcHideLocalIpsWithMdns"] });
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const errs = [];
async function login(mat) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, permissions: ["camera", "microphone"] });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(mat + ": " + e.message));
  await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); /* avant le rappel « Pensez a boire » (10 h) */
  await p.goto(U + "/"); await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit");
  await p.waitForSelector("#view-home:not([hidden])"); await p.waitForTimeout(1200);
  return p;
}
const go = (p, v) => p.evaluate((v) => import("./js/core/nav.js").then((n) => n.show(v)), v);
async function newConv(p, who, subject, text) {
  await go(p, "chat"); await p.waitForSelector("#chat-pick h2");
  await p.locator("#chat-pick .guide-btn", { hasText: who }).first().click();
  await p.fill(".cmp-subj", subject); await p.fill(".cmp-text", text); await p.click(".cmp-send");
  await p.waitForSelector("#chat-thread:not([hidden])"); await p.waitForTimeout(800);
}
// d appelle, m accepte ; renvoie quand les deux sont connectes.
async function call(d, m) {
  await d.click("#chat-call");
  await go(m, "home");
  await m.waitForSelector("#call-invite:not([hidden])", { timeout: 15000 });
  await m.click("#call-join");
  await m.waitForFunction(() => document.querySelector("#call-remote").srcObject, null, { timeout: 15000 });
  await d.waitForFunction(() => document.querySelector("#call-remote").srcObject, null, { timeout: 15000 });
  await m.waitForTimeout(1500);
}

const m = await login("8003"); // manager de proximite (cle publiee a la connexion)
const d = await login("9007");

// --- Alertes email (demo) ---
await go(m, "account"); await m.waitForSelector("#acc-alerts:not([hidden])");
await m.fill("#al-email", "pas-une-adresse"); await m.click("#al-save");
ok(/invalide/.test(await m.locator("#al-err").innerText()), "alertes : adresse invalide refusée");
await m.fill("#al-email", "manager@exemple.fr"); await m.click("#al-save"); await m.waitForTimeout(600);
ok(/Activées : manager@exemple.fr/.test(await m.locator("#al-state").innerText()), "alertes activées");
const n0 = await m.locator("#al-list .al-mail").count();
await go(d, "account"); await d.waitForTimeout(500);
ok(await d.locator("#acc-alerts").isHidden(), "conducteur : pas de réglage d'alertes");
await newConv(d, "Manager", "Retard prise de service", "Je serai en retard de 10 minutes demain.");
await d.fill("#chat-input", "Désolé."); await d.click("#chat-send"); await d.waitForTimeout(800);
await go(m, "home"); await go(m, "account"); await m.waitForTimeout(800);
const mails = (await m.locator("#al-list .al-mail").allInnerTexts()).slice(0, (await m.locator("#al-list .al-mail").count()) - n0);
console.log("   " + (mails[0] || "").replace(/\n/g, " | "));
ok(mails.length === 1, `un seul nouvel email pour 2 messages rapprochés (${mails.length})`);
ok(/Robin Martin a ouvert une nouvelle conversation/.test(mails[0] || "") && /manager@exemple.fr/.test(mails[0] || ""), "email : qui a écrit, à quelle adresse");
ok(!/retard|Désolé/i.test(mails[0] || ""), "email : ni l'objet ni le message (chiffrés)");
await m.screenshot({ path: "alertes.png", fullPage: true });

// --- Raccrocher : l'appelant raccroche, l'autre aussi ---
await go(m, "chat"); await m.waitForSelector("#chat-pick .conv-btn");
await call(d, m);
const t0 = Date.now();
await d.click("#call-hang");
await m.waitForFunction(() => /Appel terminé/.test(document.querySelector("#call-status").textContent), null, { timeout: 10000 });
const ms = Date.now() - t0;
ok(ms < 1500, `l'appelant raccroche : terminé chez l'autre en ${ms} ms`);
await m.waitForTimeout(4500);
ok(await m.locator("#call-view").isHidden(), "l'écran d'appel se ferme tout seul");
ok(await m.evaluate(() => !document.querySelector("#call-local").srcObject), "caméra coupée chez l'autre");
// --- Appli fermee en plein appel ---
await m.waitForTimeout(1000);
await call(d, m);
const t1 = Date.now();
await d.close({ runBeforeUnload: true });
await m.waitForFunction(() => /Appel terminé/.test(document.querySelector("#call-status").textContent), null, { timeout: 15000 });
ok(Date.now() - t1 < 6000, `appli fermée en plein appel : terminé chez l'autre en ${Date.now() - t1} ms`);

// --- « J'ai bu » sous la bouteille : petite vue du personnage, sans defiler ---
const s = await login("9007");
await go(s, "hydro"); await s.waitForSelector("#sv-eau-plus");
await s.locator("#sv-eau-plus").scrollIntoViewIfNeeded();
const y0 = await s.evaluate(() => window.scrollY);
const before = await s.locator("#sv-eau-n").innerText();
await s.click("#sv-eau-plus"); await s.waitForTimeout(900);
ok(await s.locator("#sv-peek").isVisible() && (await s.locator("#sv-peek svg").count()) === 1, "petite vue du personnage affichée");
const pk = await s.locator("#sv-peek").boundingBox();
ok(pk.y >= 0 && pk.y + pk.height <= 844, `vue entièrement à l'écran (${Math.round(pk.y)}-${Math.round(pk.y + pk.height)} px)`);
await s.screenshot({ path: "gourde-peek.png" });
await s.click("#sv-eau-plus"); // deuxieme appui : la vue ne bloque pas le bouton
await s.waitForTimeout(400);
ok(await s.evaluate(() => window.scrollY) === y0, "la page n'a pas défilé");
const after = await s.locator("#sv-eau-n").innerText();
ok(before !== after, `deux appuis comptés : ${before} → ${after}`);
ok(await s.waitForSelector("#sv-peek", { state: "hidden", timeout: 6000 }).then(() => true, () => false), "la vue disparaît toute seule");
ok(!errs.length, "aucune erreur JS " + errs.join(" | "));
await b.close(); process.exit(fails ? 1 : 0);
