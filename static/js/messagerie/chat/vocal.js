// Message vocal : enregistrement et envoi.
import { F } from "../../core/util.js";
import { fmtSecs, startRecording, MAX_SECS } from "../voice.js";
import { S, sendPlain } from "./index.js";

// ---------- Message vocal ----------
function recUI(on) {
  F("chat-rec").hidden = !on;
  F("chat-form").hidden = on;
}

export async function startVoice() {
  if (!S.THREAD || S.recording) return;
  F("chat-err").textContent = "";
  try {
    F("chat-rec-t").textContent = `0:00 / ${fmtSecs(MAX_SECS)}`;
    S.recording = await startRecording(
      (s) => { F("chat-rec-t").textContent = `${fmtSecs(s)} / ${fmtSecs(MAX_SECS)}`; },
      () => stopVoice(true),
    );
    recUI(true);
  } catch {
    S.recording = null;
    F("chat-err").textContent = "Micro indisponible : autorisez l'accès au micro pour envoyer un message vocal.";
  }
}

export async function stopVoice(send) {
  const r = S.recording;
  if (!r) return;
  S.recording = null;
  recUI(false);
  if (!send) { await r.cancel(); return; }
  F("chat-mic").disabled = true;
  try {
    const text = await r.stop();
    if (!text) { F("chat-err").textContent = "Message vocal trop court."; return; }
    if (!(await sendPlain(text)) && !F("chat-err").textContent) F("chat-err").textContent = "Envoi du message vocal impossible (hors ligne ?).";
  } finally {
    F("chat-mic").disabled = false;
  }
}
