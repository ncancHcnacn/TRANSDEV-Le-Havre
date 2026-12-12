// Historique des notifications : une notification lue reste listee (sur ce
// telephone, par compte), cliquable vers sa source, effacable.
import { chromium } from "playwright";
const U = process.env.URL || "https://localhost:8443";
const b = await chromium.launch();
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const errs = [];
async function login(mat, ctx) {
  ctx = ctx || await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(mat + ": " + e.message));
  await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) });
  await p.goto(U + "/"); await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit");
  await p.waitForSelector("#view-home:not([hidden])"); await p.waitForTimeout(1000);
  return p;
}
const title = "Actu notif " + Date.now().toString(36);

// Le conducteur se connecte une premiere fois (l'existant compte comme deja vu).
const ctx = await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
let d = await login("9007", ctx);
// Le staff publie une actu.
const s = await login("8003");
await s.evaluate(async (title) => {
  const { getBanners, addBanner } = await import("./js/core/store.js");
  await addBanner({ id: "c" + Date.now(), tag: "Test", title, text: "Texte", detail: "", img: "", pos: "", cls: "s1", pinned: false });
  return getBanners().length;
}, title);
// Le conducteur la voit dans les notifications.
await d.reload(); await d.waitForSelector("#view-home:not([hidden])"); await d.waitForTimeout(1500);
await d.click("#notif-btn");
const fresh = d.locator("#notif-list .notif-item:not(.old)", { hasText: title });
ok(await fresh.count() === 1, "nouvelle actu dans les notifications");
await fresh.click(); await d.waitForTimeout(600);
ok(await d.locator("#view-detail").isVisible(), "clic : ouvre l'article");
await d.click("#notif-btn"); await d.waitForTimeout(300);
ok(await d.locator("#notif-list .notif-item:not(.old)", { hasText: title }).count() === 0, "lue : plus dans les nouvelles");
const old = d.locator("#notif-list .notif-item.old", { hasText: title });
ok(await old.count() === 1 && await d.locator("#notif-list .notif-sec", { hasText: "Historique" }).isVisible(), "lue : gardée dans l'historique");
// Toujours la apres rechargement, et cliquable.
await d.reload(); await d.waitForSelector("#view-home:not([hidden])"); await d.waitForTimeout(1200);
await d.click("#notif-btn"); await d.waitForTimeout(300);
ok(await old.count() === 1, "historique conservé après rechargement");
await old.click(); await d.waitForTimeout(500);
ok(await d.locator("#view-detail").isVisible() && (await d.locator("#detail").innerText()).includes(title), "clic dans l'historique : rouvre l'article");
// Un autre compte sur le meme telephone ne voit pas cet historique.
const other = await d.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("monespace-notif-hist-")));
ok(other.length === 1 && other[0].endsWith("9007"), "historique propre au compte (clé par matricule)");
// Effacer.
await d.click("#notif-btn"); await d.waitForTimeout(300);
await d.click("#notif-clear"); await d.waitForTimeout(300);
ok(await d.locator("#notif-list .notif-item.old").count() === 0 && await d.locator("#notif-panel").isVisible(), "Effacer vide l'historique (panneau resté ouvert)");
// Actu supprimee : l'entree reste mais n'est plus cliquable.
await d.evaluate(() => localStorage.setItem("monespace-notif-hist-9007", JSON.stringify([{ key: "nX", kind: "news", id: "disparue", ico: "hashtag", title: "Nouvelle actu", sub: "Ancienne", at: Math.floor(Date.now() / 1000) - 3600 }])));
await d.click("#notif-close"); await d.click("#notif-btn"); await d.waitForTimeout(300);
const gone = d.locator("#notif-list .notif-item.old", { hasText: "Ancienne" });
ok(await gone.isDisabled() && (await gone.innerText()).includes("supprimé"), "source supprimée : entrée grisée, non cliquable");
// Tout marquer comme lu : deux nouvelles actus, un clic.
const titles = [title + " A", title + " B"];
await s.evaluate(async (ts) => {
  const { addBanner } = await import("./js/core/store.js");
  for (const [i, t] of ts.entries()) await addBanner({ id: "c" + Date.now() + i, tag: "Test", title: t, text: "Texte", detail: "", img: "", pos: "", cls: "s1", pinned: false });
}, titles);
await d.reload(); await d.waitForSelector("#view-home:not([hidden])"); await d.waitForTimeout(1500);
await d.click("#notif-btn"); await d.waitForTimeout(300);
ok(await d.locator("#notif-list .notif-item:not(.old)", { hasText: title + " " }).count() === 2 && await d.locator("#notif-readall").isVisible(), "deux nouvelles notifications, bouton « Tout marquer comme lu »");
await d.click("#notif-readall"); await d.waitForTimeout(800);
ok(await d.locator("#notif-count").isHidden() && await d.locator("#notif-readall").isHidden()
  && await d.locator("#notif-list .notif-item:not(.old)").count() === 0 && await d.locator("#notif-panel").isVisible(), "« Tout marquer comme lu » : compteur à zéro, panneau resté ouvert");
ok(await d.locator("#notif-list .notif-item.old", { hasText: title + " A" }).count() === 1, "les notifications lues passent dans l'historique");
ok(await d.evaluate(async () => { const { api } = await import("./js/core/auth.js"); const r = await api("/api/notifs/read", { method: "POST" }); return r.status === 204 && (await (await api("/api/notifs")).json()).length === 0; }), "serveur : messages et signalements marqués lus");
// Menage : retire les actus de test.
await s.evaluate(async (title) => {
  const { getBanners, deleteBanner } = await import("./js/core/store.js");
  for (const b of getBanners().filter((x) => x.title.startsWith(title))) await deleteBanner(b.id);
}, title);

ok(errs.length === 0, "aucune erreur JS" + (errs.length ? " : " + errs.join(" | ") : ""));
await b.close();
process.exit(fails ? 1 : 0);
