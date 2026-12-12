import { chromium } from "playwright";
const b = await chromium.launch(); const errs = [];
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
async function login(mat) {
  const p = await (await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } })).newPage(); await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); /* aujourd'hui 8 h 30 : avant les rappels « Pensez à boire » (10 h) */
  p.on("pageerror", (e) => errs.push(e.message)); p.on("dialog", (d) => d.accept());
  await p.goto((process.env.URL || "https://localhost:8443") + "/"); await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit");
  await p.waitForTimeout(1500); return p;
}
const go = (p, v) => p.evaluate((v) => import("./js/core/nav.js").then((n) => n.show(v)), v);
// --- Admin : ajouter un quiz au Sabrage, classer le mode degrade en bonnes pratiques
const a = await login("8003");
await go(a, "gadmin"); await a.waitForTimeout(800);
const subs = await a.locator("#ga-list .guide-btn small").allInnerTexts(); console.log("   admin:", subs.join(" | "));
ok(subs.some((s) => /Vidéo \+ Texte/.test(s)), "liste admin : un guide texte + vidéo");
await a.locator("#ga-list .guide-btn", { hasText: "Sabrage" }).click(); await a.waitForTimeout(300);
ok(await a.locator("#ge-has-steps").isChecked() && await a.locator("#ge-has-video").isChecked(), "éditeur : les deux versions cochées");
while (await a.locator('#ge-quiz .ge-q [data-a="del"]').count()) await a.locator('#ge-quiz .ge-q [data-a="del"]').first().click();
for (const [q, ans, good] of [["Première action en cas de sabrage ?", ["Reculer", "Arrêter la rame sans reculer", "Continuer"], 1], ["Qui prévenir ?", ["Le PCC", "Personne"], 0]]) {
  await a.click("#ge-add-q"); const row = a.locator("#ge-quiz .ge-q").last();
  await row.locator("textarea").fill(q);
  if (ans.length > 2) await row.locator('[data-a="add"]').click();
  const r2 = a.locator("#ge-quiz .ge-q").last();
  for (let k = 0; k < ans.length; k++) await r2.locator('.ge-ans input[type="text"]').nth(k).fill(ans[k]);
  await r2.locator('.ge-ans input[type="radio"]').nth(good).check();
}
await a.click("#ge-save"); await a.waitForTimeout(800);
ok(await a.locator("#view-gadmin").isVisible(), "guide avec quiz publié : " + (await a.locator("#ge-err").innerText()));
await a.locator("#ga-list .guide-btn", { hasText: "Mode dégradé" }).click(); await a.waitForTimeout(300);
await a.check('input[name="ge-cat"][value="pratique"]'); await a.click("#ge-save"); await a.waitForTimeout(800);
// refus : aucune version
await a.locator("#ga-list .guide-btn", { hasText: "Rampe" }).click(); await a.uncheck("#ge-has-steps"); await a.click("#ge-save"); await a.waitForTimeout(300);
ok(/au moins une version/.test(await a.locator("#ge-err").innerText()), "refus si aucune version");
await a.screenshot({ path: "gq-editor.png", fullPage: true });
// --- Conducteur
const p = await login("9007");
await go(p, "manuel"); await p.waitForTimeout(800);
const names = async () => (await p.locator("#guide-list .guide-btn .g-txt").allInnerTexts()).map((t) => t.split("\n")[0]);
const tech = await names(); console.log("   Technique:", tech.join(", "));
ok(tech.includes("Sabrage d'aiguille") && !tech.some((n) => /vidéo/i.test(n)), "un seul bouton Sabrage (plus de doublon vidéo)");
await p.click('#guide-cats [data-cat="pratique"]'); await p.waitForTimeout(200); const prat = await names(); console.log("   Bonnes pratiques:", prat.join(", "));
ok(prat.includes("Mode dégradé (vidéo)"), "onglet Bonnes pratiques");
await p.click('#guide-cats [data-cat="admin"]'); await p.waitForTimeout(200);
ok(/Aucun manuel dans cette catégorie/.test(await p.locator("#guide-list").innerText()), "onglet Administratif vide : message");
await p.fill("#guide-search", "aiguille"); await p.waitForTimeout(200); ok((await names()).includes("Sabrage d'aiguille"), "la recherche couvre toutes les catégories");
await p.fill("#guide-search", ""); await p.click('#guide-cats [data-cat="technique"]');
await p.screenshot({ path: "gq-manuel.png", fullPage: true });
await p.locator("#guide-list .guide-btn", { hasText: "Sabrage" }).click(); await p.waitForTimeout(300);
ok(await p.locator("#g-choice").isVisible() && !(await p.locator("#g-steps-box").isVisible()) && !(await p.locator("#g-video-box").isVisible()), "choix Vidéo / Texte au début");
await p.screenshot({ path: "gq-choice.png", fullPage: true });
await p.click("#g-pick-video"); ok(await p.locator("#g-video-box").isVisible(), "choix Vidéo → lecteur");
await p.click("#view-guide .back"); await p.locator("#guide-list .guide-btn", { hasText: "Sabrage" }).click();
await p.click("#g-pick-text"); ok(await p.locator("#g-steps-box").isVisible() && (await p.locator("#g-count").innerText()) === "1/4", "choix Texte → pas à pas");
for (let i = 0; i < 4; i++) await p.click("#g-next");
ok(await p.locator("#g-end").isVisible(), "fin du manuel → proposition du quiz");
await p.click("#g-end-quiz");
await p.screenshot({ path: "gq-q1.png", fullPage: true });
// Q1 : bonne reponse, Q2 : mauvaise
const pick = async (txt) => { await p.locator(".gq-a", { hasText: txt }).click(); };
const q1 = await p.locator("#gq-q").innerText();
await pick(q1.startsWith("Première") ? "Arrêter la rame" : "Le PCC");
ok(/Bonne réponse/.test(await p.locator("#gq-feedback").innerText()) && await p.locator(".gq-a.ok").count() === 1, "bonne réponse en vert");
await p.click("#gq-next");
const q2 = await p.locator("#gq-q").innerText();
await pick(q2.startsWith("Première") ? "Reculer" : "Personne");
ok(/La bonne réponse/.test(await p.locator("#gq-feedback").innerText()) && await p.locator(".gq-a.ko").count() === 1, "mauvaise réponse en rouge + correction");
await p.screenshot({ path: "gq-wrong.png", fullPage: true });
await p.click("#gq-next");
ok((await p.locator("#gq-score").innerText()) === "1 / 2", "score 1 / 2");
await p.click("#gq-back"); await p.waitForTimeout(200);
ok(/Quiz 1\/2/.test(await p.locator("#guide-list .guide-btn", { hasText: "Sabrage" }).innerText()), "meilleur score affiché dans la liste");
await p.click("#guide-quiz-all"); await p.waitForTimeout(200);
ok(/Question 1 sur 2 · Sabrage/.test(await p.locator("#gq-count").innerText()), "quiz général depuis le Manuel");
ok(!errs.length, "aucune erreur JS " + errs.join(" | "));
await b.close(); process.exit(fails ? 1 : 0);
