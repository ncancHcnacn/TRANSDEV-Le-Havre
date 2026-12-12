import { chromium } from "playwright";
const B = (process.env.URL || "https://localhost:8443") + "/"; const b = await chromium.launch(); const errs = [];
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
async function ph(u, w = 390) { const p = await (await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: w, height: 844 } })).newPage(); await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); /* aujourd'hui 8 h 30 : avant les rappels « Pensez à boire » (10 h) */
  p.on("pageerror", (e) => errs.push(u + ": " + e.message)); p.on("dialog", (d) => d.accept());
  p.on("console", (m) => { if (m.type() === "error" && /Content Security Policy|Refused/.test(m.text())) errs.push(u + " CSP: " + m.text()); });
  await p.goto(B); await p.fill("#auth-user", u); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit"); await p.waitForSelector("#view-home:not([hidden])"); return p; }
async function openChat(p) { await p.evaluate(() => import("./js/core/nav.js").then((n) => n.show("chat"))); await p.waitForSelector("#chat-pick .guide-btn"); }
const D = await ph("9007"); const N = await ph("8001"); await D.waitForTimeout(1500);
const A = await ph("8002"); await openChat(A);
await A.locator("#chat-pick .guide-btn", { hasText: "Nouveau message" }).click();
await A.waitForSelector(".cmp-row");
const rows = await A.locator(".cmp-row").allInnerTexts(); console.log(rows.map((r) => r.replace(/\n/g, " ")).join(" | "));
ok(rows.length === 3 && !rows.some((r) => /Karim/.test(r)), "annuaire : tous les comptes sauf moi");
await A.click(".cmp-all"); ok(/1 sélectionné/.test(await A.locator(".cmp-n").innerText()), "« Tous les conducteurs » coche le conducteur");
await A.locator(".cmp-row", { hasText: "Claire" }).locator("input").check();
ok((await A.locator(".cmp-send").innerText()) === "Envoyer à 2 personnes", "bouton : Envoyer à 2 personnes");
await A.screenshot({ path: "msg-compose.png", fullPage: true });
await A.fill(".cmp-text", "Rappel : réunion sécurité jeudi 14h au dépôt.");
await A.click(".cmp-send"); ok(/objet/.test(await A.locator(".cmp-err").innerText()), "objet obligatoire");
await A.fill(".cmp-subj", "Réunion sécurité");
await A.click(".cmp-send"); await A.waitForFunction(() => /Envoyé|Échec/.test(document.querySelector(".cmp-err").textContent));
const res = await A.locator(".cmp-err").innerText(); ok(/Envoyé à 2 personnes/.test(res) && !/Échec/.test(res), "envoi groupé : " + res);
// conducteur
await D.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await D.waitForTimeout(2500);
await D.click("#notif-btn"); ok(/Karim Benali/.test(await D.locator("#notif-list").innerText()), "conducteur notifié");
await D.locator("#notif-list .notif-item", { hasText: "Karim" }).first().click(); await D.waitForTimeout(2500);
ok(/réunion sécurité/.test(await D.locator("#chat-msgs").innerText()), "conducteur lit le message (déchiffré)");
await D.fill("#chat-input", "Bien reçu, merci"); await D.click("#chat-send"); await D.waitForTimeout(1500);
// infirmiere (autre admin)
await openChat(N); await N.waitForTimeout(800);
const nt = await N.locator("#chat-pick").innerText(); ok(/Réunion sécurité/.test(nt) && /Karim Benali · Prévention/.test(nt), "l'infirmière voit la conversation (objet + interlocuteur)");
await N.locator("#chat-pick .guide-btn", { hasText: "Karim" }).click(); await N.waitForTimeout(2500);
ok(/réunion sécurité/.test(await N.locator("#chat-msgs").innerText()), "l'infirmière lit le message");
await N.fill("#chat-input", "Je serai là"); await N.click("#chat-send"); await N.waitForTimeout(1500);
await N.screenshot({ path: "msg-staff.png", fullPage: true });
// retour prevention
await A.click("#chat-back"); await A.waitForTimeout(1200);
const at = await A.locator("#chat-pick").innerText(); ok(/Robin Martin/.test(at) && /Claire Petit/.test(at), "la prévention voit les deux fils");
await A.locator("#chat-pick .guide-btn", { hasText: "Claire" }).click(); await A.waitForTimeout(2500);
ok(/Je serai là/.test(await A.locator("#chat-msgs").innerText()), "réponse de l'infirmière reçue");
await A.click("#chat-back"); await A.waitForTimeout(800);
await A.locator("#chat-pick .guide-btn", { hasText: "Robin" }).click(); await A.waitForTimeout(2500);
ok(/Bien reçu/.test(await A.locator("#chat-msgs").innerText()), "réponse du conducteur reçue");
// un seul destinataire : nouvelle conversation separee, ouverte apres l'envoi
await A.click("#chat-back"); await A.waitForTimeout(800);
await A.locator("#chat-pick .guide-btn", { hasText: "Nouveau message" }).click(); await A.waitForSelector(".cmp-row");
await A.locator(".cmp-row", { hasText: "Robin" }).locator("input").check();
await A.fill(".cmp-subj", "Planning de janvier"); await A.fill(".cmp-text", "Votre planning est prêt.");
await A.click(".cmp-send"); await A.waitForSelector("#chat-thread:not([hidden])"); await A.waitForTimeout(1500);
ok((await A.locator("#chat-title").innerText()) === "Planning de janvier" && /Robin Martin/.test(await A.locator("#chat-meta").innerText()), "un destinataire : conversation ouverte (objet en titre)");
ok(!/réunion sécurité/.test(await A.locator("#chat-msgs").innerText()), "conversations séparées : l'autre conversation n'y apparaît pas");
// compte
await D.click("#logout-btn"); await D.waitForSelector("#view-account:not([hidden])");
ok(/Robin Martin · matricule 9007/.test(await D.locator("#acc-who").innerText()), "page Mon compte");
await D.screenshot({ path: "account.png", fullPage: true });
await D.click("#acc-logout"); await D.waitForSelector("#view-auth:not([hidden])");
ok(await D.locator("#auth-demo").count() === 0, "écran de connexion : pas de liste des comptes démo");
// quiz + objectifs sous CSP
const Q = await ph("9007"); await Q.evaluate(() => import("./js/core/nav.js").then((n) => n.show("quiz")));
for (let i = 0; i < 12; i++) { const bt = Q.locator(".quiz-a button").first(); if (!(await bt.count())) break; await bt.click(); await Q.waitForTimeout(100); }
const w = await Q.locator(".qr-bar i").first().evaluate((e) => e.style.width); ok(/%$/.test(w), "barres du bilan dessinées sous CSP (" + w + ")");
ok(!errs.length, "aucune erreur JS ni CSP " + errs.join(" | "));
await b.close(); process.exit(fails ? 1 : 0);
