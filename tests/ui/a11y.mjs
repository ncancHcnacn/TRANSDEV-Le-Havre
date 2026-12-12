import { chromium } from "playwright";
import fs from "fs";
const axe = fs.readFileSync("/tmp/node_modules/axe-core/axe.min.js", "utf8");
const b = await chromium.launch();
const agg = new Map();
// Chaque mode d'affichage (Mon compte › Affichage) est controle : contrastes compris.
const MODES = [["jour", {}], ["nuit", { theme: "dark" }], ["daltonien", { cb: true }], ["nuit+daltonien", { theme: "dark", cb: true }], ["texte très grand", { fs: 2 }]];
for (const [mode, prefs] of MODES) { console.log("mode " + mode);
for (const [mat, views] of [["9007", ["home", "sante", "hydro", "manuel", "tickets", "quiz", "souffle", "contacts", "urgences", "chat", "account", "seance", "tops", "list", "suggest"]], ["8003", ["admin", "gadmin", "stats", "goadmin", "chatadmin", "tadmin", "padmin", "sadmin", "editor", "create"]]]) {
  const p = await (await b.newContext({ ignoreHTTPSErrors: true, bypassCSP: true, viewport: { width: 390, height: 844 } })).newPage(); await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); /* aujourd'hui 8 h 30 : avant les rappels « Pensez à boire » (10 h) */
  await p.addInitScript((v) => localStorage.setItem("monespace-a11y", v), JSON.stringify(prefs));
  await p.goto((process.env.URL || "https://localhost:8443") + "/");
  if (mat === "9007") { await p.addScriptTag({ content: axe }); const r = await p.evaluate(() => axe.run(document.querySelector("#view-auth") || document, { runOnly: ["wcag2a", "wcag2aa"] })); r.violations.forEach((v) => { const k = `[${mode}] ${v.id} (${v.impact}) — ${v.help}`; if (!agg.has(k)) agg.set(k, new Set()); agg.get(k).add("auth"); }); }
  await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit"); await p.waitForTimeout(1500);
  for (const v of views) {
    await p.evaluate((v) => import("./js/core/nav.js").then((n) => n.show(v)), v); await p.waitForTimeout(500);
    await p.addScriptTag({ content: axe });
    const r = await p.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa"], exclude: [["main[hidden]"], ["[hidden]"]] }));
    for (const x of r.violations) {
      const k = `[${mode}] ${x.id} (${x.impact}) — ${x.help}`;
      if (!agg.has(k)) agg.set(k, new Set());
      agg.get(k).add(`${v}:${x.nodes.length}[${x.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}]`);
    }
  }
  await p.context().close();
}
}
for (const [k, s] of agg) console.log("FAIL " + k + "\n   " + [...s].join("\n   "));
if (!agg.size) console.log("PASS accessibilité : aucune violation WCAG A/AA (" + MODES.map((m) => m[0]).join(", ") + ")");
await b.close(); process.exit(agg.size ? 1 : 0);
