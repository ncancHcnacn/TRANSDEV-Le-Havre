// Code de messagerie : l'historique chiffre se retrouve sur un nouvel appareil,
// meme quand l'ancien est perdu. Chaque contexte de navigateur = un appareil
// (sa propre IndexedDB, donc sa propre cle).
import { chromium } from "playwright";
const U = process.env.URL || "https://localhost:8443";
const b = await chromium.launch();
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const errs = [];
async function device(mat) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(mat + ": " + e.message));
  p.on("dialog", (d) => d.accept());
  await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); /* avant le rappel « Pensez a boire » (10 h) */
  await p.goto(U + "/"); await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit");
  await p.waitForSelector("#view-home:not([hidden])"); await p.waitForTimeout(1200);
  return { p, ctx };
}
const go = (p, v) => p.evaluate((v) => import("./js/core/nav.js").then((n) => n.show(v)), v);
const api = (p, path, opts) => p.evaluate(async ([path, opts]) => { const r = await fetch(path, { ...opts, headers: { "Content-Type": "application/json", Authorization: "Bearer " + localStorage.getItem("monespace-token") } }); return { status: r.status, body: await r.text() }; }, [path, opts || {}]);
async function root(p) { await go(p, "home"); await go(p, "chat"); await p.waitForSelector("#chat-pick h2"); await p.waitForTimeout(800); }
const convs = (p) => p.locator("#chat-pick .conv-btn").allInnerTexts().then((l) => l.join(" | "));
async function thread(p, subject) { await p.locator("#chat-pick .conv-btn", { hasText: subject }).first().click(); await p.waitForTimeout(1800); return p.locator("#chat-msgs").innerText(); }

const nurse = await device("8001");
const A = await device("9007");
// Conversation AVANT le code : elle doit quand meme se retrouver ensuite.
await root(A.p);
ok(/Code de messagerie/.test(await A.p.locator(".panel.vault").innerText()), "invitation à choisir un code");
await A.p.locator("#chat-pick .guide-btn", { hasText: "Infirmière" }).first().click();
await A.p.fill(".cmp-subj", "Douleurs au dos"); await A.p.fill(".cmp-text", "J'ai mal au dos depuis lundi.");
await A.p.click(".cmp-send"); await A.p.waitForSelector("#chat-thread:not([hidden])"); await A.p.waitForTimeout(800);
// L'infirmiere repond
await root(nurse.p); await thread(nurse.p, "Douleurs au dos");
await nurse.p.fill("#chat-input", "Passez me voir jeudi à 10h."); await nurse.p.click("#chat-send"); await nurse.p.waitForTimeout(1200);
// Choix du code sur l'appareil A
await root(A.p);
await A.p.fill(".v-code", "court"); await A.p.fill(".v-code2", "court"); await A.p.click(".v-save");
ok(/au moins 8/.test(await A.p.locator(".panel.vault .err").innerText()), "code trop court refusé");
await A.p.fill(".v-code", "bus vert 214"); await A.p.fill(".v-code2", "bus vert 215"); await A.p.click(".v-save");
ok(/différents/.test(await A.p.locator(".panel.vault .err").innerText()), "confirmation différente refusée");
await A.p.fill(".v-code2", "bus vert 214"); await A.p.click(".v-save");
await A.p.waitForFunction(() => !document.querySelector(".panel.vault"), null, { timeout: 15000 });
await A.p.waitForTimeout(2500); // synchronisation de l'historique vers le coffre
const v = JSON.parse((await api(A.p, "/api/me/vault")).body);
ok(v && v.dev.startsWith("v-") && JSON.parse(v.vault).iter === 600000 && !/bus vert/.test(v.vault), "coffre sur le serveur : scellé (600 000 itérations), code absent");
const del = await api(A.p, `/api/me/devices/${v.dev}`, { method: "DELETE" });
ok(del.status === 400, "le coffre ne peut pas être retiré comme un appareil");
// Appareil A perdu
await A.ctx.close();

// --- Nouveau telephone B ---
const B = await device("9007");
await root(B.p);
ok(/Retrouver mes anciens messages/.test(await B.p.locator(".panel.vault").innerText()), "nouvel appareil : on demande le code");
ok(/Objet illisible/.test(await convs(B.p)), "avant le code : conversation illisible");
await B.p.fill(".v-code", "mauvais code"); await B.p.click(".v-open"); await B.p.waitForTimeout(2500);
ok(/Code incorrect/.test(await B.p.locator(".panel.vault .err").innerText()), "mauvais code refusé");
await B.p.fill(".v-code", "bus vert 214"); await B.p.click(".v-open");
await B.p.waitForFunction(() => !document.querySelector(".panel.vault"), null, { timeout: 15000 }); await B.p.waitForTimeout(800);
ok(/Douleurs au dos/.test(await convs(B.p)), "bon code : objet de nouveau lisible");
const txt = await thread(B.p, "Douleurs au dos");
ok(/mal au dos depuis lundi/.test(txt) && /jeudi à 10h/.test(txt), "historique complet lisible (mon message et la réponse), ancien appareil perdu");
await B.p.screenshot({ path: "code-b.png", fullPage: true });
// Nouveau message : chiffre aussi pour le coffre
await B.p.fill("#chat-input", "Merci, à jeudi."); await B.p.click("#chat-send"); await B.p.waitForTimeout(1000);

// --- Changer de code (sur B) ---
await root(B.p);
await B.p.locator("#chat-e2e summary").click();
await B.p.locator("#chat-e2e button", { hasText: "Changer mon code" }).click();
await B.p.fill(".v-old", "faux code !"); await B.p.fill(".v-code", "tram rouge 42"); await B.p.fill(".v-code2", "tram rouge 42"); await B.p.click(".v-save");
await B.p.waitForTimeout(2500);
ok(/incorrect/.test(await B.p.locator(".panel.vault .err").innerText()), "changement : code actuel faux refusé");
await B.p.fill(".v-old", "bus vert 214"); await B.p.click(".v-save"); await B.p.waitForTimeout(4000);
ok(/changé/.test(await B.p.locator(".panel.vault").innerText().catch(() => "")) || !(await B.p.locator(".panel.vault").count()), "code changé");

// --- Troisieme appareil C : l'ancien code ne marche plus, le nouveau oui ---
const C = await device("9007");
await root(C.p);
await C.p.fill(".v-code", "bus vert 214"); await C.p.click(".v-open"); await C.p.waitForTimeout(2500);
ok(/Code incorrect/.test(await C.p.locator(".panel.vault .err").innerText()), "ancien code refusé après changement");
await C.p.fill(".v-code", "tram rouge 42"); await C.p.click(".v-open");
await C.p.waitForFunction(() => !document.querySelector(".panel.vault"), null, { timeout: 15000 }); await C.p.waitForTimeout(800);
const ct = await thread(C.p, "Douleurs au dos");
ok(/mal au dos/.test(ct) && /Merci, à jeudi/.test(ct), "nouveau code : historique lisible, y compris le message écrit depuis B");
// --- Code oublie (sur un 4e appareil) : nouveau coffre ---
const D = await device("9007");
await root(D.p);
await D.p.click(".v-forgot"); await D.p.fill(".v-code", "nouveau départ 1"); await D.p.fill(".v-code2", "nouveau départ 1"); await D.p.click(".v-save");
await D.p.waitForFunction(() => !document.querySelector(".panel.vault"), null, { timeout: 15000 });
const me = JSON.parse((await api(D.p, "/api/auth/me")).body);
const vd = me.devices.filter((x) => x.id.startsWith("v-"));
ok(vd.length === 1 && vd[0].id !== v.dev, "code oublié : un seul coffre, le nouveau remplace l'ancien");
ok(!errs.length, "aucune erreur JS " + errs.join(" | "));
await b.close(); process.exit(fails ? 1 : 0);
