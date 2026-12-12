// Messages vocaux de la messagerie. L'enregistrement (60 s max, basse qualite
// suffisante pour la voix) est chiffre de bout en bout comme un texte : il
// voyage dans la meme enveloppe, avec un prefixe qui le distingue.
export const MAX_SECS = 60;
const TAG = "\u0001audio:";
const TYPES = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"];

export const isVoice = (t) => typeof t === "string" && t.startsWith(TAG);
export const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

function toB64(buf) {
  const b = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

// Message vocal -> {url, secs} (URL locale gardee en cache par message).
const urls = new Map();
export function voiceOf(id, text) {
  if (urls.has(id)) return urls.get(id);
  try {
    const v = JSON.parse(text.slice(TAG.length));
    const bin = atob(v.d);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const out = { url: URL.createObjectURL(new Blob([bytes], { type: v.m })), secs: v.s || 0 };
    urls.set(id, out);
    return out;
  } catch {
    return null;
  }
}

export const fmtSecs = (s) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;

// Demarre l'enregistrement. onTick(secondes) a chaque seconde ; s'arrete seul
// a MAX_SECS (onLimit). Renvoie { stop() -> texte a chiffrer | null, cancel() }.
export async function startRecording(onTick, onLimit) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t)) || "";
  const rec = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 24000 });
  const chunks = [];
  const t0 = Date.now();
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.start(1000);
  const timer = setInterval(() => {
    const s = (Date.now() - t0) / 1000;
    onTick(Math.floor(s));
    if (s >= MAX_SECS) onLimit();
  }, 250);
  const release = () => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); };
  const finished = () => new Promise((resolve) => { rec.onstop = resolve; if (rec.state !== "inactive") rec.stop(); else resolve(); });
  return {
    async stop() {
      const secs = Math.min(MAX_SECS, (Date.now() - t0) / 1000);
      await finished();
      release();
      if (secs < 0.8 || !chunks.length) return null; // appui trop court
      const blob = new Blob(chunks, { type: rec.mimeType || mimeType || "audio/webm" });
      return TAG + JSON.stringify({ m: blob.type, s: Math.round(secs), d: toB64(await blob.arrayBuffer()) });
    },
    async cancel() { await finished(); release(); },
  };
}
