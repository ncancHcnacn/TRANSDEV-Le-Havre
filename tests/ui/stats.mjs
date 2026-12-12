import { chromium } from "playwright";
const b = await chromium.launch();
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const ctx = await b.newContext({ ignoreHTTPSErrors: true });
const login = async (mat) => {
  const p = await ctx.newPage(); await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); /* aujourd'hui 8 h 30 : avant les rappels « Pensez à boire » (10 h) */
  await p.goto((process.env.URL || "https://localhost:8443") + "/"); await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit"); await p.waitForTimeout(1500);
  return p;
};
// Compteurs du jour (staff)
const staff = await (await b.newContext({ ignoreHTTPSErrors: true })).newPage(); await staff.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); /* aujourd'hui 8 h 30 : avant les rappels « Pensez à boire » (10 h) */
await staff.goto((process.env.URL || "https://localhost:8443") + "/"); await staff.fill("#auth-user", "8003"); await staff.fill("#auth-pass", "1234"); await staff.click("#auth-submit"); await staff.waitForTimeout(1500);
const count = (ev) => staff.evaluate(async (ev) => {
  const r = await fetch("/api/stats", { headers: { Authorization: "Bearer " + localStorage.getItem("monespace-token") } });
  const s = await r.json(); const days = Object.keys(s).sort(); const d = s[days[days.length - 1]] || {};
  return Object.entries(d).filter(([k]) => k.startsWith(ev + "|")).reduce((a, [, n]) => a + n, 0);
}, ev);
const p = await login("9007");
const stats = () => p.evaluate(() => import("./js/core/stats.js"));
await stats(); await p.evaluate(async () => { const s = await import("./js/core/stats.js"); await s.flush(); });
const q0 = await count("quiz_done"), n0 = await count("news_open");
// 1) un bilan + une actu lue, envoyes ; puis la file est remise comme si la reponse s'etait perdue
await p.evaluate(async () => {
  const s = await import("./js/core/stats.js");
  s.track("quiz_done"); s.track("news_open", "test");
  const saved = localStorage.getItem("monespace-stats-queue");
  await s.flush();
  localStorage.setItem("monespace-stats-queue", saved); // reponse perdue : la file revient
  await s.flush(); await s.flush();
});
ok(await count("quiz_done") === q0 + 1, `bilan renvoyé 3 fois → compté 1 fois (${q0} → ${await count("quiz_done")})`);
ok(await count("news_open") === n0 + 1, `actu renvoyée 3 fois → comptée 1 fois (${n0} → ${await count("news_open")})`);
ok(await p.evaluate(() => JSON.parse(localStorage.getItem("monespace-stats-queue") || "[]").length) === 0, "file vidée après envoi");
// 2) deux onglets ouverts en meme temps
const p2 = await ctx.newPage(); await p2.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); /* aujourd'hui 8 h 30 : avant les rappels « Pensez à boire » (10 h) */ await p2.goto((process.env.URL || "https://localhost:8443") + "/"); await p2.waitForTimeout(1200);
const q1 = await count("quiz_done");
await p.evaluate(async () => { (await import("./js/core/stats.js")).track("quiz_done"); });
await Promise.all([p, p2].map((x) => x.evaluate(async () => { await (await import("./js/core/stats.js")).flush(); })));
await p.waitForTimeout(500);
ok(await count("quiz_done") === q1 + 1, `deux onglets qui envoient ensemble → compté 1 fois (${q1} → ${await count("quiz_done")})`);
// 3) un vrai bilan dans l'appli
const q2 = await count("quiz_done");
await p.evaluate(() => import("./js/core/nav.js").then((n) => n.show("quiz"))); await p.waitForTimeout(300);
for (let i = 0; i < 10; i++) { const bs = p.locator(".quiz-a button"); if (!(await bs.count())) break; await bs.first().click(); await p.waitForTimeout(60); }
await p.evaluate(async () => { await (await import("./js/core/stats.js")).flush(); });
await p.evaluate(() => import("./js/core/nav.js").then((n) => n.show("home"))); await p.waitForTimeout(300);
await p.evaluate(async () => { await (await import("./js/core/stats.js")).flush(); });
ok(await count("quiz_done") === q2 + 1, `un bilan fait dans l'appli → +1 (${q2} → ${await count("quiz_done")})`);
await b.close(); process.exit(fails ? 1 : 0);
