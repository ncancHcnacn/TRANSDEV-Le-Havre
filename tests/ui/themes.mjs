// Themes temporaires : creation (formulaire, modeles), photos et videos
// rattachees (visibles seulement pendant la periode), archive .tar,
// theme indique sur les photos, categories des actus, suppression avec les medias.
import { chromium } from "playwright";
const U = process.env.URL || "https://localhost:8443";
const b = await chromium.launch();
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const errs = [];
async function login(mat) {
  const ctx = await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(mat + ": " + e.message));
  await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) }); // avant les rappels « Pensez à boire »
  await p.goto(U + "/"); await p.fill("#auth-user", mat); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit");
  await p.waitForSelector("#view-home:not([hidden])"); await p.waitForTimeout(800);
  return p;
}
const go = (p, v) => p.evaluate((v) => import("./js/core/nav.js").then((n) => n.show(v)), v);
// Appel API depuis la page (jeton de la session).
const call = (p, path, opts = {}) => p.evaluate(async ([path, opts]) => {
  const { api } = await import("./js/core/auth.js");
  if (opts.form) { const fd = new FormData(); for (const [k, v, t, n] of opts.form) if (t) fd.append(k, new Blob([v], { type: t }), n); else fd.append(k, v); opts = { method: "POST", body: fd }; }
  if (opts.json) opts = { method: opts.method || "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(opts.json) };
  const r = await api(path, opts);
  const buf = new Uint8Array(await r.arrayBuffer());
  let json = null; try { json = JSON.parse(new TextDecoder().decode(buf)); } catch { /* binaire */ }
  return { status: r.status, json, magic: new TextDecoder().decode(buf.slice(257, 262)), size: buf.length };
}, [path, opts]);
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const RUN = Date.now().toString(36);
const name = "Noël " + RUN, soonName = "Novembre bleu " + RUN, pastName = "Passé " + RUN;

// --- Administration des themes ---
const s = await login("8003");
await go(s, "admin");
ok(await s.locator('#view-admin [data-go="campaigns"]').isVisible(), "carte « Thèmes temporaires » dans l'administration");
await go(s, "campaigns"); await s.waitForTimeout(500);
await s.locator("#cp-presets button", { hasText: "Octobre rose" }).click();
ok(await s.inputValue("#cp-name") === "Octobre rose" && (await s.inputValue("#cp-color")).toLowerCase() === "#e4007c"
  && /-10-01$/.test(await s.inputValue("#cp-start")) && /-10-31$/.test(await s.inputValue("#cp-end")), "modèle Octobre rose : nom, couleur, 1er au 31 octobre");
await s.click("#cp-save"); await s.waitForTimeout(600);
ok((await s.locator("#cp-list .cp-item").filter({ hasText: "Octobre rose" }).count()) >= 1, "thème créé depuis un modèle");
// Theme en cours : du jour au surlendemain.
await s.fill("#cp-name", name); await s.fill("#cp-color", "#1b7f3b");
await s.fill("#cp-start", day(0)); await s.fill("#cp-end", day(-1));
await s.click("#cp-save");
ok((await s.textContent("#cp-err")).includes("après"), "fin avant le début refusée");
await s.fill("#cp-end", day(2)); await s.click("#cp-save"); await s.waitForTimeout(600);
const item = s.locator("#cp-list .cp-item").filter({ hasText: name });
ok(await item.count() === 1 && (await item.locator(".cp-st").innerText()).includes("En cours"), "thème en cours listé avec son statut");
ok(await item.locator(".th-chip").evaluate((e) => getComputedStyle(e).backgroundColor) === "rgb(27, 127, 59)", "pastille à la couleur du thème");
const list = (await call(s, "/api/campaigns")).json;
const live = list.items.find((c) => c.name === name);
ok(live && list.media && list.grace_days === 14, "liste staff : thèmes, médias, délai de 14 jours");
// Theme a venir (API) et theme termine.
const soon = (await call(s, "/api/campaigns", { json: { name: soonName, color: "#1F5FAD", start: Math.floor(Date.now() / 1000) + 30 * 86400, end: Math.floor(Date.now() / 1000) + 40 * 86400 } })).json;
const past = (await call(s, "/api/campaigns", { json: { name: pastName, color: "#123456", start: 1000, end: 2000 } })).json;
ok(soon?.id && past?.id, "thèmes à venir et terminé créés");
ok((await call(s, "/api/campaigns", { json: { name: "x", color: "rouge", start: 1, end: 2 } })).status === 400, "couleur invalide refusée");

// --- Photos des rappels ---
await go(s, "photos"); await s.waitForTimeout(800);
const opts = await s.locator("#ph-theme option").allInnerTexts();
ok(opts.some((t) => t.startsWith(name)) && !opts.some((t) => t.startsWith(pastName)), "sélecteur photos : thèmes ouverts seulement");
ok((await s.locator("#ph-now").innerText()).startsWith("Thème photo en cours") && await s.locator("#ph-now .th-chip").count() === 1, "photos : thème en cours indiqué");
await s.selectOption("#ph-theme", live.id);
await s.setInputFiles("#photo-add", { name: "p.png", mimeType: "image/png", buffer: PNG });
await s.waitForFunction(() => document.querySelector("#photo-status").textContent.includes("publiée"), null, { timeout: 10000 });
await s.waitForTimeout(800);
ok(await s.locator("#photo-grid .pcell .th-chip", { hasText: name }).count() === 1, "photo envoyée avec la pastille du thème");
ok((await call(s, "/api/drink-photos", { form: [["theme", past.id], ["photo", PNG.toString("latin1"), "image/png", "p.png"]] })).status === 400, "envoi pour un thème terminé refusé");
const ph2 = (await call(s, "/api/drink-photos", { form: [["theme", soon.id], ["photo", "\x89PNG", "image/png", "p.png"]] })).json?.id;
ok(!!ph2, "photo rattachée au thème à venir");

// --- Videos d'exercices ---
const v = (await call(s, "/api/videos", { form: [["exercise", "cou"], ["theme", soon.id], ["file", "fake-video", "video/mp4", "v.mp4"]] })).json;
ok(v?.id, "vidéo envoyée pour le thème à venir");
const d = await login("9007");
const dv = (await call(d, "/api/videos")).json;
ok(!dv.some((x) => x.id === v.id), "conducteur : vidéo d'un thème à venir masquée");
const sv = (await call(s, "/api/videos?all=true")).json;
ok(sv.some((x) => x.id === v.id && x.theme === soon.id), "admin : vidéo visible avec son thème");
const dl = (await call(d, "/api/campaigns")).json;
ok(dl.items.length >= 3 && dl.media === undefined, "conducteur : thèmes sans la liste des médias");
ok((await call(d, "/api/campaigns", { json: { name: "x", color: "#000000", start: 1, end: 2 } })).status === 403, "conducteur : création interdite");
let seen = false;
for (let i = 0; i < 30 && !seen; i++) seen = (await d.evaluate(async () => { const { api } = await import("./js/core/auth.js"); return (await api("/api/drink-photos/random")).headers.get("x-photo-id"); })) === ph2;
ok(!seen, "conducteur : photo d'un thème à venir jamais tirée");

// --- Archive ---
const ar = await call(s, `/api/campaigns/${soon.id}/archive`);
ok(ar.status === 200 && ar.magic === "ustar" && ar.size >= 2048, "archive .tar des photos et vidéos du thème");
ok((await call(s, `/api/campaigns/${past.id}/archive`)).status === 404, "archive vide : 404");
ok((await call(d, `/api/campaigns/${soon.id}/archive`)).status === 403, "conducteur : archive interdite");

// --- Theme indique sur les photos tirees par le conducteur ---
let shown = "";
for (let i = 0; i < 40 && shown !== live.id; i++) shown = await d.evaluate(async () => { const { api } = await import("./js/core/auth.js"); return (await api("/api/drink-photos/random")).headers.get("x-photo-theme"); });
ok(shown === live.id, "conducteur : la photo tirée indique son thème photo");

// --- Actus : categories (rubrique et couleur), sans theme photo ---
await go(s, "create"); await s.waitForTimeout(400);
const cats = await s.locator("#f-tag option").allInnerTexts();
ok(JSON.stringify(cats) === JSON.stringify(["Sécurité", "Santé", "Éveil musculaire", "Guide"]) && await s.locator("#f-theme").count() === 0, "éditeur d'actus : catégories, pas de thème photo");
const title = "Actu catégorie " + Date.now().toString(36);
await s.selectOption("#f-tag", "Santé"); await s.fill("#f-title", title); await s.fill("#f-text", "Pensez à boire");
ok(await s.locator("#pv-slide").evaluate((e) => e.classList.contains("s2")), "aperçu : couleur de la catégorie");
await s.click("#f-save"); await s.waitForTimeout(800);
await go(d, "list"); await d.waitForTimeout(1200);
const card = d.locator("#cards .card").filter({ hasText: title });
ok(await card.count() === 1 && await card.evaluate((e) => getComputedStyle(e).borderColor) === "rgb(0, 119, 163)", "carte : bordure à la couleur de la catégorie Santé");

// --- Suppression : le theme et ses medias ---
await go(s, "campaigns"); await s.waitForTimeout(800);
const soonItem = s.locator("#cp-list .cp-item").filter({ hasText: soonName });
ok((await soonItem.locator(".cp-when").innerText()).includes("1 photo, 1 vidéo"), "compteurs de médias du thème");
s.once("dialog", (dg) => dg.accept());
await soonItem.locator("button", { hasText: "Supprimer" }).click(); await s.waitForTimeout(800);
ok(await soonItem.count() === 0, "thème supprimé");
const after = (await call(s, "/api/videos?all=true")).json;
const photos = (await call(s, "/api/drink-photos")).json;
ok(!after.some((x) => x.id === v.id) && !photos.includes(ph2), "ses photos et vidéos sont supprimées");
// Menage : themes de test et actu.
for (const c of (await call(s, "/api/campaigns")).json.items.filter((c) => [name, pastName, "Octobre rose"].includes(c.name))) await call(s, `/api/campaigns/${c.id}`, { method: "DELETE" });
const news = (await call(s, "/api/news")).json?.items;
if (Array.isArray(news)) await call(s, "/api/news", { method: "PUT", json: news.filter((n) => n.title !== title) });

ok(errs.length === 0, "aucune erreur JS" + (errs.length ? " : " + errs.join(" | ") : ""));
await b.close();
console.log(fails ? `${fails} échec(s)` : "Tout est vert.");
process.exit(fails ? 1 : 0);
