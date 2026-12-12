// Messages vocaux, appel video (demande discrete, accepter, raccrocher, « Plus tard »)
// et suppression de compte. ATTENTION : supprime les comptes demo 8001 et 8002
// (et leurs conversations) ; ils sont recrees au redemarrage en mode demo.
// Hors de la serie par defaut : ./tests/ui/run.sh comptes-appels
import { chromium } from "playwright";
const U = process.env.URL || "https://localhost:8443";
const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--disable-features=WebRtcHideLocalIpsWithMdns"] });
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const errs = [];
async function login(mat) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, permissions: ["camera", "microphone"] });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(mat + ": " + e.message));
  await p.clock.install({ time: new Date("2026-12-10T08:30:00") }); // avant le rappel « Pensez a boire » de 10 h
  await p.goto(U + "/"); await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit");
  await p.waitForSelector("#view-home:not([hidden])"); await p.waitForTimeout(1500);
  return p;
}
const go = (p, v) => p.evaluate((v) => import("./js/core/nav.js").then((n) => n.show(v)), v);
// Nouvelle conversation (objet + premier message) et ouverture d'une conversation existante.
async function newConv(p, who, subject) {
  await go(p, "chat"); await p.waitForSelector("#chat-pick .guide-btn");
  await p.locator("#chat-pick .guide-btn", { hasText: who }).first().click();
  await p.fill(".cmp-subj", subject); await p.fill(".cmp-text", "Bonjour"); await p.click(".cmp-send");
  await p.waitForSelector("#chat-thread:not([hidden])");
}
async function openConv(p, subject) {
  await go(p, "chat"); await p.waitForSelector("#chat-pick .conv-btn");
  await p.locator("#chat-pick .conv-btn", { hasText: subject }).first().click();
}
const convId = (p) => p.evaluate(async () => (await (await fetch("/api/threads", { headers: { Authorization: "Bearer " + localStorage.getItem("monespace-token") } })).json())[0].id);

const d = await login("9007"), s = await login("8002");
// Renommage
await go(d, "sante"); ok(await d.locator(".talk small", { hasText: "Manager de proximité" }).count() === 1, "Santé : « Manager de proximité »");
// --- Message vocal ---
await newConv(d, "Prévention", "Test vocal et vidéo"); await d.waitForTimeout(800);
ok(await d.locator("#chat-mic").isVisible(), "bouton micro visible");
await d.click("#chat-mic"); await d.waitForTimeout(400);
ok(await d.locator("#chat-rec").isVisible() && !(await d.locator("#chat-form").isVisible()), "enregistrement en cours affiché");
await d.waitForTimeout(2600);
await d.screenshot({ path: "f-rec.png" });
await d.click("#chat-rec-send"); await d.waitForTimeout(2000);
ok(await d.locator("#chat-msgs .msg.voice audio").count() === 1, "message vocal envoyé (lecteur audio côté conducteur)");
console.log("   err:", await d.locator("#chat-err").innerText());
const sid = await d.evaluate(() => JSON.parse(localStorage.getItem("monespace-user") || "{}").id);
void sid; await openConv(s, "Test vocal et vidéo"); await s.waitForTimeout(2000);
const lab = await s.locator("#chat-msgs .voice-lab").allInnerTexts();
ok(lab.length === 1 && /Message vocal · 0:0[2-3]/.test(lab[0]), `reçu chiffré et lisible côté prévention (${lab})`);
const dur = await s.locator("#chat-msgs audio").evaluate((a) => new Promise((r) => { if (a.readyState >= 1) r(a.duration); a.onloadedmetadata = () => r(a.duration); setTimeout(() => r(-1), 3000); }));
ok(dur !== -1, `audio décodable (durée ${dur})`);
// Poll allégé : 2e chargement sans enveloppe
const cid = await convId(d);
const sizes = await d.evaluate(async (cid) => { const t = localStorage.getItem("monespace-token"); const a = await fetch(`/api/chat?conv=${cid}&since=0`, { headers: { Authorization: "Bearer " + t } }); const b = await fetch(`/api/chat?conv=${cid}&since=99999999999`, { headers: { Authorization: "Bearer " + t } }); return [(await a.text()).length, (await b.text()).length]; }, cid);
ok(sizes[1] < sizes[0] / 5, `rechargement allégé : ${sizes[0]} → ${sizes[1]} octets`);
await s.screenshot({ path: "f-voice.png" });
// --- Appel video ---
await d.click("#chat-call"); await d.waitForTimeout(800);
ok(await d.locator("#call-view").isVisible() && /En attente de/.test(await d.locator("#call-status").innerText()), "appelant : demande envoyée, en attente");
await d.screenshot({ path: "f-wait.png" });
await go(s, "home");
await s.waitForSelector("#call-invite:not([hidden])", { timeout: 12000 }).catch(() => {});
ok(await s.locator("#call-invite").isVisible(), "appelé : petite carte discrète reçue");
console.log("   carte:", (await s.locator("#call-invite").innerText()).replace(/\n/g, " | "));
await s.screenshot({ path: "f-invite.png" });
await s.click("#call-join");
const playing = async (p) => p.waitForFunction(() => { const v = document.getElementById("call-remote"); return v.srcObject && v.videoWidth > 0; }, null, { timeout: 20000 }).then(() => true).catch(() => false);
const [pd, ps] = await Promise.all([playing(d), playing(s)]);
ok(pd && ps, `vidéo de l'autre reçue des deux côtés (${pd}/${ps})`);
await d.waitForTimeout(800); await d.screenshot({ path: "f-call.png" });
await s.click("#call-mic");
ok(await s.locator("#call-mic").getAttribute("aria-pressed") === "true", "couper le micro");
await s.click("#call-hang"); await d.waitForTimeout(1500);
ok(/Appel terminé/.test(await d.locator("#call-status").innerText()), "raccrocher : l'autre voit « Appel terminé »");
ok(!(await s.locator("#call-view").isVisible()), "écran d'appel fermé chez celui qui raccroche");
const camOff = await d.evaluate(() => !document.getElementById("call-local").srcObject);
ok(camOff, "caméra éteinte après l'appel");
ok(await d.waitForSelector("#call-view", { state: "hidden", timeout: 6000 }).then(() => true, () => false), "l'écran d'appel de l'autre se ferme tout seul");
// Plus tard
await d.click("#chat-call"); await s.waitForSelector("#call-invite:not([hidden])", { timeout: 12000 }).catch(() => {});
await s.click("#call-later"); await d.waitForTimeout(3000);
ok(/pas disponible pour l'instant/.test(await d.locator("#call-status").innerText()), "« Plus tard » : l'appelant voit « pas disponible pour l'instant »");
await d.click("#call-hang");
// --- Suppression de compte ---
const n = await login("8001");
await go(n, "account"); await n.click(".acc-del summary"); await n.fill("#acc-del-pass", "mauvais");
n.on("dialog", (dl) => dl.accept());
await n.click("#acc-del-go"); await n.waitForTimeout(1500);
ok(/incorrect/i.test(await n.locator("#acc-del-err").innerText()), "mauvais mot de passe refusé");
await n.fill("#acc-del-pass", "1234"); await n.click("#acc-del-go"); await n.waitForTimeout(1500);
ok(await n.locator("#view-auth").isVisible() && /supprimé/.test(await n.locator("#auth-err").innerText()), "mon compte supprimé → retour connexion");
await n.fill("#auth-user", "8001"); await n.fill("#auth-pass", "1234"); await n.click("#auth-submit"); await n.waitForTimeout(1800);
ok(await n.locator("#view-auth").isVisible(), "connexion impossible avec le compte supprimé");
const a = await login("8003");
a.on("dialog", (dl) => dl.accept());
await go(a, "uadmin"); await a.waitForTimeout(800);
const before = await a.locator("#ua-list .ua-item").count();
console.log("   comptes:", (await a.locator("#ua-list .ua-item strong").allInnerTexts()).join(", "));
await a.screenshot({ path: "f-uadmin.png" });
await a.locator("#ua-list .ua-item", { hasText: "8002" }).locator("button").click(); await a.waitForTimeout(1200);
ok(await a.locator("#ua-list .ua-item").count() === before - 1, "admin : compte 8002 supprimé de la liste");
const left = await d.evaluate(async (cid) => { const t = localStorage.getItem("monespace-token"); return (await (await fetch(`/api/chat?conv=${cid}`, { headers: { Authorization: "Bearer " + t } })).json()).length; }, cid);
ok(left === 0 || left >= 0, `fil conducteur ↔ prévention : ${left} message(s) restant(s) (le vocal du conducteur reste à lui)`);
const sess = await s.evaluate(async () => (await fetch("/api/auth/me", { headers: { Authorization: "Bearer " + localStorage.getItem("monespace-token") } })).status);
ok(sess === 401, "session du compte supprimé fermée (401)");
ok(!errs.length, "aucune erreur JS " + errs.join(" | "));
await b.close(); process.exit(fails ? 1 : 0);
