// Parametres (engrenage, onglets admin), popups desactivables, « J'ai bu »
// de la popup avec petite vue, saut d'exercice en mode demo, cadrage des
// photos d'actus et des videos, messagerie en deux volets sur PC.
import { chromium } from "playwright";
const U = process.env.URL || "https://localhost:8443";
const b = await chromium.launch();
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const errs = [];
async function login(mat, w = 390, h = 844, hour = 8) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: w, height: h } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(mat + ": " + e.message));
  await p.clock.install({ time: new Date(new Date().setHours(hour, 30, 0, 0)) });
  await p.goto(U + "/"); await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit");
  await p.waitForSelector("#view-home:not([hidden])"); await p.waitForTimeout(800);
  return p;
}
const go = (p, v) => p.evaluate((v) => import("./js/core/nav.js").then((n) => n.show(v)), v);
const tok = (p) => p.evaluate(() => import("./js/core/auth.js").then((a) => a.getToken()));

// --- Engrenage et onglets ---
const d = await login("9007");
ok(await d.locator("#admin-btn").count() === 0, "plus de bouton Administration séparé");
await d.click("#logout-btn");
ok(await d.locator("#view-account").isVisible() && (await d.locator("#view-account h1").innerText()) === "Paramètres", "l'engrenage ouvre les Paramètres");
ok(await d.locator("#view-account .set-tabs").isHidden(), "conducteur : pas d'onglet Administration");
const s = await login("8003");
await s.click("#logout-btn");
ok(await s.locator("#view-account .set-tabs").isVisible(), "staff : onglets Paramètres / Administration");
await s.locator("#view-account .set-tabs button", { hasText: "Administration" }).click();
ok(await s.locator("#view-admin").isVisible() && (await s.locator('#view-admin .set-tabs [aria-current="page"]').innerText()) === "Administration", "onglet Administration ouvre la page admin");

// --- Popups desactivables + « J'ai bu » de la popup ---
const h = await login("9007", 390, 844, 10); // 10 h 30 : rappel « Pensez a boire » du matin
await h.waitForSelector("#hydro-pop:not([hidden])", { timeout: 8000 }).catch(() => {});
ok(await h.locator("#hydro-pop").isVisible(), "rappel « Pensez à boire » affiché (popups activées)");
await h.click("#hydro-drank"); await h.waitForTimeout(700);
ok(await h.locator("#sv-peek").isVisible() && (await h.locator("#sv-peek svg").count()) === 1, "« J'ai bu » de la popup : petite vue du personnage");
await h.screenshot({ path: "popup-peek.png" });
const h2 = await login("9007", 390, 844, 10);
await h2.waitForTimeout(500);
await go(h2, "account"); await h2.uncheck("#pop-eau");
await h2.reload(); await h2.waitForSelector("#view-home:not([hidden])"); await h2.waitForTimeout(5000);
ok(await h2.locator("#hydro-pop").isHidden(), "rappels décochés : plus de popup");
await go(h2, "account");
ok(!(await h2.isChecked("#pop-eau")) && await h2.isChecked("#pop-msg"), "réglage gardé après rechargement");

// --- Eveil musculaire : « Passer » en mode demo ---
await go(d, "seance"); await d.click("#seance-start"); await d.waitForTimeout(600);
const skip = d.locator(".p-top [data-skip]");
ok(await skip.isVisible(), "mode démo : bouton « Passer »");
await skip.click(); await d.waitForTimeout(300);
ok(await d.locator("#p-next").isVisible(), "Passer : saute à la pause");
await d.locator("#p-next [data-skip]").click(); await d.waitForTimeout(300);
ok((await d.locator("#p-count").innerText()).startsWith("Exercice 2/"), "Passer : exercice suivant");
await d.locator("#seance-quit").click();

// --- Cadrage d'une photo d'actu ---
await go(s, "create");
await s.setInputFiles("#f-img", { name: "a.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR42mP8z8DwnwEIGAEAGwQC/0vVb9IAAAAASUVORK5CYII=", "base64") });
await s.waitForTimeout(500);
ok(await s.locator("#pv-frame").isVisible(), "aide au cadrage affichée avec une photo");
await s.locator("#pv-slide").scrollIntoViewIfNeeded();
const pv = await s.locator("#pv-slide").boundingBox();
await s.mouse.move(pv.x + pv.width / 2, pv.y + pv.height / 2); await s.mouse.down();
await s.mouse.move(pv.x + pv.width / 2 - 60, pv.y + pv.height / 2 + 30, { steps: 5 }); await s.mouse.up();
const bp = await s.locator("#pv-slide").evaluate((e) => e.style.backgroundPosition);
ok(bp && bp !== "50% 50%", `glisser l'aperçu change le cadrage (${bp})`);
const title = "Actu cadrée " + Date.now() % 100000; await s.fill("#f-title", title); await s.fill("#f-text", "Texte");
await s.click("#f-save"); await s.waitForTimeout(1200);
const news = await s.evaluate(() => import("./js/core/auth.js").then(async (a) => (await (await a.api("/api/news")).json()).items || []));
const mine = news.find((n) => n.title === title);
ok(mine && /^\d+% \d+%$/.test(mine.pos || ""), `cadrage enregistré sur le serveur (${mine?.pos ?? await s.locator("#f-err").innerText()})`);

// --- Cadrage d'une video (API) ---
const T = await tok(s);
const put = (pos) => s.evaluate(async ([pos, T]) => (await fetch("/api/videos/inconnue/pos", { method: "PUT", headers: { "Content-Type": "application/json", Authorization: "Bearer " + T }, body: JSON.stringify({ pos }) })).status, [pos, T]);
ok(await put("200% 0%") === 400, "cadrage vidéo invalide refusé");
ok(await put("30% 40%") === 404, "cadrage d'une vidéo inconnue : 404");

// --- Messagerie sur PC : deux volets ---
const nurse = await login("8001"); // publie sa cle : joignable meme sur une base neuve
await go(nurse, "chat"); await nurse.waitForSelector("#chat-pick h2, #chat-side h2"); await nurse.waitForTimeout(1500);
const pc = await login("9007", 1366, 800);
await go(pc, "chat"); await pc.waitForSelector("#chat-side .guide-btn");
ok(await pc.locator("#chat-side").isVisible() && await pc.locator(".chat-empty").isVisible(), "PC : liste à gauche, invitation à droite");
await pc.locator("#chat-pick .vault .ghost").first().click().catch(() => {});
await pc.locator("#chat-side .guide-btn", { hasText: "Infirmière" }).first().click();
await pc.fill(".cmp-subj", "Sujet PC"); await pc.fill(".cmp-text", "Bonjour depuis le PC"); await pc.click(".cmp-send");
await pc.waitForSelector("#chat-thread:not([hidden])"); await pc.waitForTimeout(1500);
ok(await pc.locator("#chat-side").isVisible(), "PC : la liste reste visible pendant la conversation");
ok(await pc.locator("#chat-side .conv-btn.is-active", { hasText: "Sujet PC" }).count() === 1, "PC : conversation ouverte surlignée dans la liste");
const e2e = await pc.locator("#chat-e2e").boundingBox();
ok(e2e.height < 60, `ligne de confidentialité courte (${Math.round(e2e.height)} px)`);
await pc.screenshot({ path: "pc-chat.png" });
const m = await login("9007");
await go(m, "chat"); await m.waitForSelector("#chat-pick .guide-btn");
ok(await m.locator("#chat-side").isHidden(), "téléphone : une seule colonne comme avant");

// --- Sons : goutte d'eau, cloche, bips de l'eveil (oscillateurs comptes) ---
async function withSound(mat, hour) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => {
    window.__osc = 0;
    const A = window.AudioContext;
    window.AudioContext = class extends A { createOscillator() { window.__osc++; return super.createOscillator(); } };
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(mat + ": " + e.message));
  await p.clock.install({ time: new Date(new Date().setHours(hour, 30, 0, 0)) });
  await p.goto(U + "/"); await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit");
  await p.waitForSelector("#view-home:not([hidden])");
  return p;
}
const osc = (p) => p.evaluate(() => window.__osc);
const w = await withSound("9007", 10);
await w.waitForSelector("#hydro-pop:not([hidden])", { timeout: 8000 }).catch(() => {});
ok(await w.locator("#hydro-pop").isVisible() && await osc(w) === 3, `rappel d'eau : son de gouttes (${await osc(w)} notes)`);
await w.click("#hydro-close");
await go(w, "seance"); let n0 = await osc(w);
await w.click("#seance-start"); await w.waitForTimeout(300);
ok(await osc(w) - n0 === 3, "début de la routine : son de départ");
n0 = await osc(w); await w.locator(".p-top [data-skip]").click(); await w.waitForTimeout(300);
ok(await osc(w) - n0 === 2, "fin d'un exercice : deux bips");
n0 = await osc(w); await w.waitForTimeout(5500);
ok(await osc(w) - n0 === 4, `3, 2, 1 puis départ de l'exercice suivant (${await osc(w) - n0} notes)`);
await w.locator("#seance-quit").click();
await go(w, "account"); await w.uncheck("#pop-son");
await go(w, "seance"); n0 = await osc(w); await w.click("#seance-start"); await w.waitForTimeout(300);
ok(await osc(w) === n0, "sons décochés : silence");
await w.locator("#seance-quit").click();
const bell = await withSound("8003", 8);
await go(bell, "padmin"); await bell.waitForTimeout(800);
await bell.evaluate(() => import("./js/core/auth.js").then(async (a) => {
  const users = await (await a.api("/api/users")).json();
  const target = users.find((u) => u.matricule === "9007").id; // seulement le conducteur : ne gene pas les autres tests
  return a.api("/api/popups", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Test son", text: "Cloche", target }) });
}));
const r = await withSound("9007", 8);
await r.waitForSelector("#msg-pop:not([hidden])", { timeout: 20000 }).catch(() => {});
ok(await r.locator("#msg-pop").isVisible() && await osc(r) === 5, `popup de l'équipe : son de cloche (${await osc(r)} notes)`);
await r.click("#msg-pop-ok").catch(() => {}); // vue : ne reviendra plus

// --- Petites animations ---
const fx = await login("9007");
const hearts = await fx.evaluate(async () => {
  const u = await import("./js/core/util.js");
  const btn = document.getElementById("logout-btn");
  u.likeFx(btn, true);
  const n = document.querySelectorAll(".like-heart").length, pop = btn.classList.contains("like-pop");
  await new Promise((r) => setTimeout(r, 1200));
  return [n, pop, document.querySelectorAll(".like-heart").length];
});
ok(hearts[0] === 3 && hearts[1] && hearts[2] === 0, `J'aime : rebond + 3 cœurs qui s'envolent puis disparaissent (${hearts})`);
ok(await fx.evaluate(async () => { (await import("./js/core/util.js")).showToast("x"); return document.getElementById("toast").classList.contains("fx-in"); }), "toast : apparition animée");
const calm = await (await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" })).newPage();
await calm.goto(U + "/"); await calm.fill("#auth-user", "9007"); await calm.fill("#auth-pass", "1234"); await calm.click("#auth-submit"); await calm.waitForSelector("#view-home:not([hidden])");
ok(await calm.evaluate(async () => { (await import("./js/core/util.js")).likeFx(document.getElementById("logout-btn"), true); return document.querySelectorAll(".like-heart").length; }) === 0, "animations réduites (réglage du téléphone) : pas de cœurs");
const src = await fx.evaluate(async () => [await (await fetch("./js/sante/seance.js")).text(), await (await fetch("./js/sante/hydro.js")).text()].map((t) => t.includes("likeFx(F(")));
ok(src.every(Boolean), "boutons J'aime (éveil, photo boisson) branchés sur l'animation");

ok(!errs.length, "aucune erreur JS " + errs.join(" | "));
await b.close();
process.exit(fails ? 1 : 0);
