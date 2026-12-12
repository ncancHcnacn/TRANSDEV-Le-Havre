// Relais TURN : identifiants temporaires, connexion forcee a passer par le relais,
// identifiants falsifies refuses. Necessite ICE_URLS/TURN_SECRET et `make turn`
// (TURN_ALLOW_LAN=1 pour un essai local). Hors serie : ./tests/ui/run.sh relais-turn
import { chromium } from "playwright";
const U = process.env.URL || "https://localhost:8443";
const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const p = await (await b.newContext({ ignoreHTTPSErrors: true })).newPage();
await p.clock.install({ time: new Date(new Date().setHours(8, 30, 0, 0)) });
await p.goto(U + "/"); await p.fill("#auth-user", "9007"); await p.fill("#auth-pass", "1234"); await p.click("#auth-submit"); await p.waitForSelector("#view-home:not([hidden])");
ok(await p.evaluate(async () => (await fetch("/api/calls/ice")).status) === 401, "sans session : pas d'identifiants TURN (401)");
const ice = await p.evaluate(async () => (await fetch("/api/calls/ice", { headers: { Authorization: "Bearer " + localStorage.getItem("monespace-token") } })).json());
console.log("   ice:", JSON.stringify(ice).replace(/"credential":"[^"]+"/, '"credential":"…"').replace(/\d+\.\d+\.\d+\.\d+/g, "IP"));
ok(ice.length === 2 && ice[1].username && ice[1].credential, "identifiants TURN temporaires fournis à un compte connecté");
// Deux connexions forcees a passer UNIQUEMENT par le relais (comme en 4G).
const res = await p.evaluate(async (ice) => {
  const cfg = { iceServers: ice, iceTransportPolicy: "relay" };
  const a = new RTCPeerConnection(cfg), z = new RTCPeerConnection(cfg);
  const types = [];
  a.onicecandidate = (e) => { if (e.candidate) { types.push(e.candidate.type); z.addIceCandidate(e.candidate); } };
  z.onicecandidate = (e) => { if (e.candidate) a.addIceCandidate(e.candidate); };
  const got = new Promise((r) => { z.ondatachannel = (e) => { e.channel.onmessage = (m) => r(m.data); }; setTimeout(() => r(null), 15000); });
  const ch = a.createDataChannel("t");
  ch.onopen = () => ch.send("bonjour via le relais");
  await a.setLocalDescription(await a.createOffer()); await z.setRemoteDescription(a.localDescription);
  await z.setLocalDescription(await z.createAnswer()); await a.setRemoteDescription(z.localDescription);
  const msg = await got;
  const stats = await a.getStats(); let pair = null;
  stats.forEach((s) => { if (s.type === "candidate-pair" && s.state === "succeeded" && s.nominated) pair = s; });
  let local = null; if (pair) stats.forEach((s) => { if (s.id === pair.localCandidateId) local = s.candidateType; });
  return { msg, types: [...new Set(types)], local };
}, ice);
ok(res.types.includes("relay"), `candidats « relay » obtenus du serveur TURN (${res.types})`);
ok(res.msg === "bonjour via le relais" && res.local === "relay", `données passées par le relais (${res.msg} / ${res.local})`);
// Mauvais mot de passe : refuse par coturn
const bad = await p.evaluate(async (ice) => {
  const t = { ...ice[1], credential: "faux" };
  const a = new RTCPeerConnection({ iceServers: [t], iceTransportPolicy: "relay" }); const types = [];
  a.onicecandidate = (e) => { if (e.candidate) types.push(e.candidate.type); };
  a.createDataChannel("x"); await a.setLocalDescription(await a.createOffer());
  await new Promise((r) => setTimeout(r, 4000)); return types;
}, ice);
ok(!bad.includes("relay"), "identifiants falsifiés refusés par le relais");
await b.close(); process.exit(fails ? 1 : 0);
