// Talking to it. The microphone is on only while you talk: click Talk, or hold the space bar. What you said goes to your own server, which
// writes it down and keeps no sound. Answers to what was spoken are spoken too.
import { api, sample as practice } from "./api.js";
import { plain } from "./dom.js";

let rec = null, stream = null, ctx = null, raf = 0, at = 0;
export const V = { on: false, level: 0, busy: false, speaking: false, aloud: localStorage.getItem("aloud") !== "0", voice: localStorage.getItem("voice") ?? "" };
let told = () => {}; export const onVoice = f => { told = f; };
const TYPE = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find(t => globalThis.MediaRecorder?.isTypeSupported(t));

/** `quiet`: it ends by itself when nothing more is said. Resolves with the words, or null when it was thrown away. */
export async function listen({ quiet = true, began = () => {} } = {}) {
  if (practice) throw new Error("Type a sample request here. Voice needs a connected workspace.");
  if (V.on || V.busy) return null; hush();
  if (!navigator.mediaDevices || !TYPE) throw new Error("This browser can't record. Type instead.");
  const mine = ++at; let s; try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { throw new Error(e.name === "NotAllowedError" ? "The microphone is off for this page. Allow it next to the address, then try again." : "No microphone was found."); }
  if (mine !== at) { s.getTracks().forEach(t => t.stop()); return null; } // let go before it had begun
  stream = s; V.on = true; V.level = 0; const parts = []; rec = new MediaRecorder(s, { mimeType: TYPE, audioBitsPerSecond: 32_000 }); rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  ctx = new AudioContext(); const an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(s).connect(an); const buf = new Float32Array(an.fftSize); let floor = .01, heard = 0, last = performance.now(); const from = last;
  const look = () => {
    if (!V.on) return; an.getFloatTimeDomainData(buf); let sum = 0; for (const x of buf) sum += x * x; const v = Math.sqrt(sum / buf.length), now = performance.now(); floor = Math.min(floor * 1.002 + 1e-6, Math.max(v, .002));
    V.level = Math.min(1, v * 9); if (v > Math.max(.012, floor * 3)) { heard += now - last; quietFrom = now; } last = now; told("level");
    if (quiet && heard > 250 && now - quietFrom > 1300 || now - from > 120_000 || quiet && !heard && now - from > 9000) return void stop(heard > 250);
    raf = requestAnimationFrame(look);
  }; let quietFrom = from;
  rec.start(250); told("on"); began(); raf = requestAnimationFrame(look); const longest = setTimeout(() => stop(true), 125_000); // a page behind others draws nothing, so its own clock ends it
  const keep = await new Promise(r => { rec.onstop = () => r(rec.keep); }); clearTimeout(longest); const type = rec.mimeType || TYPE; end(); if (!keep || !parts.length) { told("off"); return null; }
  V.busy = true; told("busy"); try { const r = await api("/v1/transcribe", { raw: new Blob(parts, { type }), headers: { "content-type": type.split(";")[0] } }); return (r.text ?? "").trim() || null; } finally { V.busy = false; told("off"); }
}
/** `keep`: what was said counts. */
export function stop(keep = true) { at++; if (rec?.state === "recording") { rec.keep = keep; rec.stop(); } }
function end() { cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); ctx?.close().catch(() => {}); stream = ctx = null; V.on = false; V.level = 0; }

/** A short sign that it listens now, or that it has heard. Behind other windows nothing else shows it. */
export function sign(up) {
  try { const c = new AudioContext(), g = c.createGain(); g.connect(c.destination); g.gain.setValueAtTime(.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(.06, c.currentTime + .015); g.gain.exponentialRampToValueAtTime(.0001, c.currentTime + .16); for (const [i, f] of (up ? [520, 780] : [780, 520]).entries()) { const o = c.createOscillator(); o.frequency.value = f; o.connect(g); o.start(c.currentTime + i * .06); o.stop(c.currentTime + .16); } setTimeout(() => c.close().catch(() => {}), 400); } catch { /* no sound, no sign */ }
}
/** The browser asks for the microphone once, here, where they see it. */
export async function allowMic() { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); }

// ---------- its voice ----------
let line = [], playing = null, turn = 0;
const sentences = t => plain(t.replace(/^Sources?:.*$/gm, "").replace(/```[\s\S]*?```/g, " ")).match(/[^.!?…]+(?:[.!?…]+["”’)]*|$)/g)?.map(x => x.trim()).filter(Boolean).reduce((l, x) => { if (l.length && l.at(-1).length + x.length < 160 && l.length > 1) l[l.length - 1] += ` ${x}`; else l.push(x); return l; }, []) ?? [];
export async function speak(text, { sample } = {}) {
  if (practice) return;
  hush(); const mine = turn, all = sentences(text).slice(0, 14); if (!all.length) return; V.speaking = true; told("speak");
  const fetchOne = x => fetch("/v1/speech", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: x, ...((sample ?? V.voice) ? { voice: sample ?? V.voice } : {}) }) }).then(r => r.ok ? r.blob() : null, () => null);
  line = [fetchOne(all[0])];
  for (let i = 0; i < all.length && mine === turn; i++) {
    if (all[i + 1]) line.push(fetchOne(all[i + 1])); const b = await line[i]; if (mine !== turn) return; if (!b) break; // the voice is still loading: then it stays in writing
    const url = URL.createObjectURL(b); playing = new Audio(url); await new Promise(r => { playing.onended = playing.onerror = playing.onpause = r; playing.play().catch(r); }); URL.revokeObjectURL(url);
  }
  if (mine === turn) { V.speaking = false; told("speak"); }
}
export function hush() { turn++; playing?.pause(); playing = null; line = []; if (V.speaking) { V.speaking = false; told("speak"); } }
export function setAloud(on) { V.aloud = on; localStorage.setItem("aloud", on ? "1" : "0"); if (!on) hush(); }
export function setVoice(v) { V.voice = v; localStorage.setItem("voice", v); }
