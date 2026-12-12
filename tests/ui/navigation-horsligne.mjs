// Boutons Retour / Avance du telephone ou du navigateur, fonctionnement hors
// ligne une fois connecte, protection des photos et videos.
import { chromium } from "playwright";
const U = process.env.URL || "https://localhost:8443";
const b = await chromium.launch();
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const errs = [];
const ctx = await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => errs.push(e.message));
p.on("dialog", (d) => d.accept());
await p.clock.install({ time: new Date("2026-12-10T08:30:00") }); // avant le rappel de 10 h
await p.goto(U + "/"); await p.fill("#auth-user", "9007"); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit");
await p.waitForSelector("#view-home:not([hidden])"); await p.waitForTimeout(1500);
const pop = p.locator("#msg-pop-ok"); await pop.waitFor({ state: "visible", timeout: 6000 }).catch(() => {}); if (await pop.isVisible()) await pop.click();
const visible = (v) => p.locator("#view-" + v).isVisible();
const go = async (v) => { await p.evaluate((v) => import("./js/core/nav.js").then((n) => n.show(v)), v); await p.waitForTimeout(400); };

// --- Retour / Avance ---
await go("sante"); await go("souffle");
await p.goBack(); await p.waitForTimeout(400);
ok(await visible("sante"), "Retour : souffle -> santé");
await p.goBack(); await p.waitForTimeout(400);
ok(await visible("home"), "Retour : santé -> accueil");
await p.goForward(); await p.waitForTimeout(400);
ok(await visible("sante"), "Avance : accueil -> santé");
await go("souffle");
await p.click("#view-souffle .back"); await p.waitForTimeout(400);
ok(await visible("sante"), "bouton « ‹ Santé » de l'appli : retour à santé");
await p.goBack(); await p.waitForTimeout(400);
ok(await visible("home"), "puis Retour du navigateur : accueil (pas de boucle souffle/santé)");
await go("sante"); await go("seance"); await p.click("#seance-start"); await p.waitForTimeout(1500);
ok(await p.locator("#seance-player").isVisible(), "séance lancée");
await p.goBack(); await p.waitForTimeout(600);
ok(await visible("sante") && await p.locator("#seance-player").isHidden(), "Retour pendant la séance : séance arrêtée, retour à santé");
await go("auth"); await p.waitForTimeout(300);
ok(await visible("home"), "connecté : l'écran de connexion n'est plus atteignable");

// --- Protection des photos et videos ---
await p.evaluate(() => import("./js/sante/hydro.js").then((m) => m.hydroShow())); await p.waitForTimeout(1500);
ok(/Robin Martin · 9007/.test(await p.locator("#hydro-media .wm-tag").innerText().catch(() => "")), "photo des rappels : filigrane au nom du compte");
const blocked = await p.evaluate(() => {
  const img = document.querySelector("#hydro-media img"); if (!img) return null;
  const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true }); img.dispatchEvent(e); return e.defaultPrevented;
});
ok(blocked === true, "photo : pas de menu « Enregistrer l'image »");
await p.click("#hydro-close");
await go("seance");
ok(/nodownload/.test(await p.locator("#p-video").getAttribute("controlslist") || "") && (await p.locator("#p-video").getAttribute("disablepictureinpicture")) !== null, "vidéo : ni téléchargement ni image dans l'image");
const vh = await p.evaluate(async () => {
  const t = localStorage.getItem("monespace-token");
  const l = await (await fetch("/api/videos", { headers: { Authorization: "Bearer " + t } })).json();
  if (!l.length) return "aucune";
  const r = await fetch(`/api/videos/${l[0].id}`, { headers: { Authorization: "Bearer " + t, Range: "bytes=0-99" } });
  return r.headers.get("cache-control");
});
ok(vh === "aucune" || /no-store/.test(vh || ""), `vidéo servie sans cache (${vh})`);

// --- Hors ligne ---
await go("home");
await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.waitForSelector("#view-home:not([hidden])");
await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(1500);
await go("manuel"); await p.waitForTimeout(800); // garde la copie locale des guides
await ctx.setOffline(true);
await p.reload(); await p.waitForTimeout(2000);
ok(await visible("home"), "hors ligne : l'appli s'ouvre, toujours connecté");
ok(await p.locator("#offline-note").isVisible(), "hors ligne : bandeau affiché");
ok(await p.locator("#carousel .slide, #carousel [data-id]").count() > 0, "hors ligne : actus (copie locale)");
await go("manuel"); await p.waitForTimeout(600);
const nGuides = await p.locator("#view-manuel .guide-btn").count();
ok(nGuides > 0, `hors ligne : Manuel (${nGuides} fiches)`);
await go("urgences"); ok(await visible("urgences") && (await p.locator("#view-urgences").innerText()).includes("112"), "hors ligne : Urgences");
await go("contacts"); ok(await visible("contacts") && (await p.locator("#view-contacts").innerText()).includes("Grand Hameau"), "hors ligne : Contacts");
await go("sante"); ok(await p.locator("#view-sante .tile").count() === 6, "hors ligne : menu Santé");
await go("hydro"); ok(await visible("hydro") && (await p.locator("#sv-gourde figure").count()) === 2, "hors ligne : Mon suivi");
await go("quiz"); ok(await visible("quiz"), "hors ligne : Comment ça va ?");
await go("souffle"); ok(await visible("souffle"), "hors ligne : Respiration");
await go("seance"); await p.click("#seance-start"); await p.waitForTimeout(1500);
ok(await p.locator("#seance-player").isVisible(), "hors ligne : éveil musculaire lancé");
await p.goBack(); await p.waitForTimeout(500);
await ctx.setOffline(false);

ok(errs.length === 0, "aucune erreur JS" + (errs.length ? " : " + errs.join(" | ") : ""));
await b.close();
process.exit(fails ? 1 : 0);
