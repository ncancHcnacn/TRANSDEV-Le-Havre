// Chiffrement de bout en bout du chat (Web Crypto natif, aucune dependance).
//
// Principe :
//  - Chaque compte genere SUR SON TELEPHONE une paire de cles ECDH P-256.
//    La cle privee est non exportable et reste dans IndexedDB ; seule la cle
//    publique est envoyee au serveur (PUT /api/me/pubkey).
//  - Pour envoyer un message : une cle AES-GCM 256 aleatoire chiffre le texte,
//    puis cette cle est "emballee" pour chaque destinataire (et pour moi) avec
//    une cle derivee ECDH(ma cle privee, sa cle publique) -> HKDF-SHA256.
//  - Le serveur ne stocke que l'enveloppe : {v, iv, ct, spk, k: {userId: {iv, w}}}.
//    Il ne peut pas lire les messages.
//
// Multi-appareils : chaque appareil (telephone, PC...) a SA paire de cles et
// son identifiant ; un message est emballe pour tous les appareils des
// participants. L'historique d'avant l'ajout d'un appareil lui est transmis
// par un autre appareil du meme compte (rewrapFor), sans passer en clair.
// Code de messagerie : une cle de COMPTE, en plus des cles d'appareil, est
// declaree comme un appareil "v-..." (chaque message est donc aussi chiffre
// pour elle). Sa cle privee est scellee sur le telephone par le code
// (PBKDF2-SHA256 600 000 iterations + AES-GCM) ; le serveur ne garde que ce
// coffre. Nouveau telephone : le code ouvre le coffre et tout l'historique
// redevient lisible, meme si l'ancien telephone est perdu.
// Limite assumee : le serveur distribue les cles publiques (pas de
// verification hors bande des empreintes).

const DB_NAME = "monespace-e2e";
const STORE = "keys";
const INFO = new TextEncoder().encode("monespace-chat-v1");

export const cryptoAvailable = () => !!(window.isSecureContext && window.crypto && crypto.subtle && window.indexedDB);

// --- base64 ---
const b64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};
const unb64 = (str) => {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

// --- IndexedDB : paire de cles par compte (cle = id utilisateur) ---
function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const pairs = new Map(); // userId -> {privateKey, publicKey, pub (base64), dev}
const hex = (n) => [...rand(n)].map((x) => x.toString(16).padStart(2, "0")).join("");

// Paire de cles de ce telephone pour ce compte (creee au premier usage).
export async function myKeys(userId) {
  if (pairs.has(userId)) return pairs.get(userId);
  let pair = await idb("readonly", (s) => s.get(userId));
  let dev = await idb("readonly", (s) => s.get(userId + "|dev"));
  if (!pair) {
    // Cle privee non exportable : impossible de l'extraire, meme par script.
    pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
    await idb("readwrite", (s) => s.put(pair, userId));
    dev = "d-" + hex(8);
    await idb("readwrite", (s) => s.put(dev, userId + "|dev"));
  }
  // Paire d'avant le multi-appareils : l'appareil porte l'id du compte.
  if (!dev) dev = userId;
  const pub = b64(await crypto.subtle.exportKey("raw", pair.publicKey));
  const k = { privateKey: pair.privateKey, publicKey: pair.publicKey, pub, dev };
  pairs.set(userId, k);
  return k;
}

// Publie la cle publique si le serveur ne connait pas celle de ce telephone.
export async function ensurePublished(user, api, onUser) {
  if (!user || !cryptoAvailable()) return false;
  const k = await myKeys(user.id);
  if ((user.devices || []).some((d) => d.id === k.dev && d.pubkey === k.pub)) return true;
  const r = await api("/api/me/pubkey", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pubkey: k.pub, device: k.dev, label: deviceLabel() })
  });
  if (r.ok && onUser) { try { onUser(await r.json()); } catch { /* ignore */ } }
  return r.ok;
}

function deviceLabel() {
  const ua = navigator.userAgent;
  const kind = /iPad|Tablet/i.test(ua) ? "Tablette" : /Mobi|Android|iPhone/i.test(ua) ? "Téléphone" : "Ordinateur";
  const br = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return br ? `${kind} · ${br}` : kind;
}

// Cle d'emballage partagee avec un correspondant (mise en cache).
const kekCache = new Map();
async function kek(myPriv, myId, otherPubB64) {
  const id = myId + "|" + otherPubB64;
  if (kekCache.has(id)) return kekCache.get(id);
  const otherPub = await crypto.subtle.importKey("raw", unb64(otherPubB64), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const bits = await crypto.subtle.deriveBits({ name: "ECDH", public: otherPub }, myPriv, 256);
  const hk = await crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: INFO },
    hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
  );
  kekCache.set(id, key);
  return key;
}

// Chiffre `text` pour les appareils destinataires [{id, pubkey}] (les miens
// inclus). Renvoie l'enveloppe (chaine JSON) envoyee telle quelle au serveur.
export async function encryptFor(me, recipients, text) {
  const k = await myKeys(me.id);
  const msgKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, msgKey, new TextEncoder().encode(text));
  const raw = await crypto.subtle.exportKey("raw", msgKey);
  const keys = {};
  const all = [...recipients.filter((r) => r.id !== k.dev && r.pubkey), { id: k.dev, pubkey: k.pub }];
  for (const r of all) {
    const wiv = rand(12);
    const w = await crypto.subtle.encrypt({ name: "AES-GCM", iv: wiv }, await kek(k.privateKey, me.id, r.pubkey), raw);
    keys[r.id] = { iv: b64(wiv), w: b64(w) };
  }
  return JSON.stringify({ v: 1, iv: b64(iv), ct: b64(ct), spk: k.pub, k: keys });
}

// Cle brute du message : par la cle de cet appareil, sinon par la cle de
// compte (coffre ouvert avec le code de messagerie). null si illisible ici.
async function msgKeyRaw(me, env) {
  if (env.v !== 1 || !env.k) return null;
  const k = await myKeys(me.id);
  const mine = env.k[k.dev] || env.k[me.id];
  if (mine) {
    try {
      return await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(mine.iv) }, await kek(k.privateKey, me.id, mine.spk || env.spk), unb64(mine.w));
    } catch { /* essai par le coffre */ }
  }
  const v = await vaultKey(me.id);
  const vk = v && env.k[v.dev];
  if (!vk) return null;
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(vk.iv) }, await kek(v.privateKey, me.id + "|" + v.dev, vk.spk || env.spk), unb64(vk.w));
}

// ---------- Coffre : cle de compte scellee par le code de messagerie ----------
const VAULT_ITER = 600000;
async function codeKey(code, salt, iter) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function seal(pkcs8, pub, code) {
  const salt = rand(16), iv = rand(12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await codeKey(code, salt, VAULT_ITER), pkcs8);
  return JSON.stringify({ v: 1, salt: b64(salt), iter: VAULT_ITER, iv: b64(iv), ct: b64(ct), pub });
}
// Cle privee du coffre, ou null si le code est faux.
async function unseal(vault, code) {
  try {
    const v = JSON.parse(vault);
    const pkcs8 = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(v.iv) }, await codeKey(code, unb64(v.salt), v.iter), unb64(v.ct));
    return { pkcs8, pub: v.pub };
  } catch {
    return null;
  }
}

const vaults = new Map(); // userId -> {privateKey, pub, dev} | null
// Cle de compte deja ouverte sur cet appareil (sinon null).
export async function vaultKey(userId) {
  if (vaults.has(userId)) return vaults.get(userId);
  const v = (await idb("readonly", (s) => s.get(userId + "|vault"))) || null;
  vaults.set(userId, v);
  return v;
}
// Garde la cle de compte sur cet appareil, non exportable.
async function keepVault(userId, pkcs8, pub, dev) {
  const privateKey = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const v = { privateKey, pub, dev };
  await idb("readwrite", (s) => s.put(v, userId + "|vault"));
  vaults.set(userId, v);
  return v;
}

// Nouveau coffre (premier code, ou code oublie) : nouvelle cle de compte.
// Renvoie le corps de PUT /api/me/vault et `keep` a appeler apres succes.
export async function createVault(me, code) {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  const pub = b64(await crypto.subtle.exportKey("raw", pair.publicKey));
  const dev = "v-" + hex(8);
  return { body: { dev, pubkey: pub, vault: await seal(pkcs8, pub, code) }, keep: () => keepVault(me.id, pkcs8, pub, dev) };
}
// Ouvre le coffre {dev, vault} avec le code ; faux si le code est faux.
export async function openVault(me, entry, code) {
  const k = await unseal(entry.vault, code);
  if (!k) return false;
  await keepVault(me.id, k.pkcs8, k.pub, entry.dev);
  return true;
}
// Changer de code (meme cle) : corps de PUT /api/me/vault, ou null si
// l'ancien code est faux.
export async function resealVault(entry, oldCode, newCode) {
  const k = await unseal(entry.vault, oldCode);
  if (!k) return null;
  return { dev: entry.dev, pubkey: k.pub, vault: await seal(k.pkcs8, k.pub, newCode) };
}

// Rend un message lisible sur mes autres appareils [{id, pubkey}] qui n'ont
// pas encore sa cle. Renvoie {deviceId: {iv, w, spk}} ou null.
export async function rewrapFor(me, payload, devices) {
  try {
    const env = JSON.parse(payload);
    const missing = devices.filter((d) => !(env.k && env.k[d.id]));
    if (!missing.length) return null;
    const raw = await msgKeyRaw(me, env);
    if (!raw) return null;
    const k = await myKeys(me.id);
    const out = {};
    for (const d of missing) {
      const wiv = rand(12);
      const w = await crypto.subtle.encrypt({ name: "AES-GCM", iv: wiv }, await kek(k.privateKey, me.id, d.pubkey), raw);
      out[d.id] = { iv: b64(wiv), w: b64(w), spk: k.pub };
    }
    return out;
  } catch {
    return null;
  }
}

// Dechiffre une enveloppe recue ; null si illisible sur cet appareil.
export async function decryptMsg(me, payload) {
  try {
    const env = JSON.parse(payload);
    const raw = await msgKeyRaw(me, env);
    if (!raw) return null;
    const msgKey = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(env.iv) }, msgKey, unb64(env.ct));
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}

// Empreinte courte d'une cle publique (pour comparaison visuelle).
export async function fingerprint(pubB64) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", unb64(pubB64)));
  return [...h.slice(0, 6)].map((x) => x.toString(16).padStart(2, "0")).join(" ").toUpperCase();
}
