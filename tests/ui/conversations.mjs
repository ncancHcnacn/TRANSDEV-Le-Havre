// Conversations separees : objet chiffre, prochaine disponibilite, delai de
// suppression choisi a la creation puis modifiable.
import { chromium } from "playwright";
const U = process.env.URL || "https://localhost:8443";
const b = await chromium.launch();
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const errs = [];
// Jeudi 10/12/2026 8 h 30 : infirmiere (8h-16h) et manager (7h-15h) disponibles,
// prevention (9h-17h) dans 30 min. Avant le rappel « Pensez a boire » de 10 h.
async function login(mat) {
  const p = await (await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } })).newPage();
  p.on("pageerror", (e) => errs.push(mat + ": " + e.message));
  p.on("dialog", (d) => d.accept());
  await p.clock.install({ time: new Date("2026-12-10T08:30:00") });
  await p.goto(U + "/"); await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit");
  await p.waitForSelector("#view-home:not([hidden])"); await p.waitForTimeout(1200);
  return p;
}
const go = (p, v) => p.evaluate((v) => import("./js/core/nav.js").then((n) => n.show(v)), v);
const api = (p, path) => p.evaluate(async (path) => (await fetch(path, { headers: { Authorization: "Bearer " + localStorage.getItem("monespace-token") } })).json(), path);
async function root(p) { await go(p, "chat"); await p.waitForSelector("#chat-pick h2"); await p.waitForTimeout(400); }
async function create(p, who, subject, text, ttl) {
  await root(p);
  await p.locator("#chat-pick .guide-btn", { hasText: who }).first().click();
  await p.fill(".cmp-subj", subject); await p.fill(".cmp-text", text);
  if (ttl) await p.selectOption(".cmp-ttl", String(ttl));
  await p.click(".cmp-send"); await p.waitForSelector("#chat-thread:not([hidden])"); await p.waitForTimeout(1200);
}

const a = await login("8002"); // cle de chiffrement publiee a la connexion
const d = await login("9007");
// --- Disponibilites ---
await root(d);
const cards = await d.locator("#chat-pick .guide-btn").allInnerTexts();
console.log("   " + cards.map((c) => c.replace(/\n/g, " ")).join(" | "));
const card = (re) => cards.find((c) => re.test(c)) || "";
ok(/Disponible maintenant/.test(card(/Infirmière/)), "infirmière : disponible maintenant");
ok(/Disponible dans 30 min \(aujourd'hui à 9h00\)/.test(card(/Prévention/)), "prévention : disponible dans 30 min (aujourd'hui à 9h00)");
await d.screenshot({ path: "conv-root.png", fullPage: true });
// --- Nouvelle conversation : objet obligatoire ---
await d.locator("#chat-pick .guide-btn", { hasText: "Prévention" }).first().click();
ok(/Disponible dans 30 min/.test(await d.locator(".cmp .hint").innerText()), "formulaire : disponibilité affichée");
await d.fill(".cmp-text", "Bonjour"); await d.click(".cmp-send");
ok(/objet/.test(await d.locator(".cmp-err").innerText()), "objet obligatoire");
// --- Deux conversations separees avec la meme personne ---
const before = (await api(d, "/api/threads")).length;
await create(d, "Prévention", "Siège du bus 214", "Le siège conducteur du 214 est cassé.", 604800);
ok((await d.locator("#chat-title").innerText()) === "Siège du bus 214", "objet en titre de la conversation");
ok(/Disponible dans 30 min/.test(await d.locator("#chat-meta").innerText()), "conversation : prochaine disponibilité");
ok(/7 j/.test(await d.locator("#chat-ttl option:checked").innerText()), "suppression choisie : dans 7 j (" + (await d.locator("#chat-ttl option:checked").innerText()) + ")");
ok(await d.locator("#chat-auto").count() === 1 && /Disponible dans 30 min/.test(await d.locator("#chat-auto").innerText()), "réponse auto : prochaine disponibilité");
await d.screenshot({ path: "conv-thread.png", fullPage: true });
await create(d, "Prévention", "Formation éco-conduite", "Je voudrais m'inscrire.", 3600);
ok(!/siège/i.test(await d.locator("#chat-msgs").innerText()), "deuxième conversation : séparée de la première");
let th = (await api(d, "/api/threads")).slice(0, 2); // les plus recentes d'abord
ok(before + 2 === (await api(d, "/api/threads")).length && th.every((t) => t.role === "prevention"), "2 nouvelles conversations avec la prévention");
ok(th.every((t) => t.subject && !/Siège|Formation/.test(t.subject)), "objet chiffré : illisible pour le serveur");
const h = (t) => (t.exp - t.at) / 3600; // horloge du serveur (celle du navigateur est figee)
const f = th.find((t) => h(t) < 2), s7 = th.find((t) => h(t) > 100);
ok(f && s7, `délais : ${th.map((t) => h(t).toFixed(1) + " h").join(", ")}`);
// --- Modifier le delai dans la conversation ---
await d.selectOption("#chat-ttl", "2592000"); await d.waitForTimeout(800);
ok(/30 j/.test(await d.locator("#chat-ttl option:checked").innerText()), "délai modifié : dans 30 j");
th = await api(d, "/api/threads");
ok(h(th.find((t) => t.id === f.id)) > 700, "serveur : conversation repoussée à 30 jours");
await root(d);
const list = await d.locator("#chat-pick .conv-btn").allInnerTexts();
ok(list.length === before + 2 && list.every((t) => /Supprimée dans \d+ (min|h|j)/.test(t)) && /Siège du bus 214/.test(list.join()), "liste : objet + date de suppression (" + list[0].replace(/\n/g, " ") + ")");
// --- Cote prevention ---
await root(a);
const al = (await a.locator("#chat-pick .conv-btn").allInnerTexts()).join(" | ");
ok(/Siège du bus 214/.test(al) && /Formation éco-conduite/.test(al) && /Robin Martin/.test(al), "prévention : deux conversations déchiffrées");
await a.locator("#chat-pick .conv-btn", { hasText: "Siège" }).click(); await a.waitForTimeout(1500);
ok(/siège conducteur/.test(await a.locator("#chat-msgs").innerText()) && !/inscrire/.test(await a.locator("#chat-msgs").innerText()), "prévention : bonne conversation ouverte");
await a.fill("#chat-input", "On s'en occupe."); await a.click("#chat-send"); await a.waitForTimeout(1200);
// --- Conversation supprimee : disparait pour tous ---
await a.selectOption("#chat-ttl", "3600"); await a.waitForTimeout(600);
const gone = await a.evaluate(async (id) => { const t = localStorage.getItem("monespace-token"); return (await fetch(`/api/chat?conv=${id}`, { headers: { Authorization: "Bearer " + t } })).status; }, "c-inexistante");
ok(gone === 404, "conversation inconnue : 404");
const other = await login("8001");
const st = await other.evaluate(async (id) => (await fetch(`/api/chat?conv=${id}`, { headers: { Authorization: "Bearer " + localStorage.getItem("monespace-token") } })).status, f.id);
ok(st === 403, "infirmière : pas d'accès à une conversation de la prévention (403)");
ok(!errs.length, "aucune erreur JS " + errs.join(" | "));
await b.close(); process.exit(fails ? 1 : 0);
