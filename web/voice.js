// Talking to it. The microphone is on only while you talk: click Talk, or hold the space bar. What you said goes to your own server, which
// writes it down and keeps no sound. Answers to what was spoken are spoken too.
import { api, sample as practice } from "./api.js";
import { plain } from "./dom.js";

// Permission, recording and transcription belong to a single gesture.
// Only its release may submit audio. A cancel can invalidate all three.
let capture = null, away = false, paired = true;
// A connection can still deliver a final announcement while sign-out is
// awaiting a response. Stop both directions until a session is available.
export function setVoiceSession(active) {
  paired = active;
  if (!active) { stop(false); hush(); }
}
// A connected voice uses a workspace-specific service number. Keep the
// preference on this browser, but don't reuse that number across a sign-out.
const review = () => localStorage.getItem("voiceReview") === "1";
const selection = () => review() ? null : localStorage.getItem("voice") ?? "";
export const V = { pending: false, on: false, level: 0, busy: false, speaking: false, aloud: localStorage.getItem("aloud") !== "0",
  voice: selection(), get review() { return review(); } };
export function endVoiceSession() {
  setVoiceSession(false);
  // Refusal to persist a preference must not block sign-out.
  try {
    if (!localStorage.getItem("voice")?.startsWith("own:")) return;
    V.voice = null;
    localStorage.setItem("voiceReview", "1");
  } catch { V.voice = null; }
}
let told = () => {}; export const onVoice = f => { told = f; };
const TYPE = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find(t => globalThis.MediaRecorder?.isTypeSupported?.(t));

/** Resolves with the words or null if this request was discarded. */
export async function listen({ quiet = true, began = () => {}, owner } = {}) {
  if (practice) throw new Error("Type a sample request here. Voice needs a connected workspace.");
  if (away || !paired || capture) return null;
  if (!navigator.mediaDevices?.getUserMedia || !TYPE) throw new Error("This browser can't record. Type instead.");
  hush();
  const controller = new AbortController(), parts = [];
  let stream, rec, ctx, raf, longest, finish, submitted = false;
  const stopped = new Promise(resolve => { finish = resolve; });
  const release = () => {
    clearTimeout(longest); cancelAnimationFrame(raf);
    if (rec) {
      rec.ondataavailable = rec.onstop = rec.onerror = null;
      try { if (rec.state !== "inactive") rec.stop(); } catch { /* stop the tracks below */ }
      rec = null;
    }
    stream?.getTracks().forEach(track => track.stop()); stream = null;
    ctx?.close().catch(() => {}); ctx = null;
  };
  const close = () => {
    release();
    if (capture !== mine) return;
    capture = null; V.on = V.busy = V.pending = false; V.level = 0; told("off");
  };
  const mine = {
    owner,
    discard() { controller.abort(); finish("discard"); close(); },
    submit() {
      if (capture !== mine || !V.on || submitted) return;
      submitted = true;
      try { rec.stop(); } catch { finish("error"); }
    }
  };
  capture = mine;
  try {
    V.pending = true; told("pending");
    if (capture !== mine) return null;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { throw new Error(e.name === "NotAllowedError" ? "The microphone is off for this page. Allow it next to the address, then try again." : "No microphone was found."); }
    // A browser permission prompt cannot be recalled. A late grant is
    // released in finally without constructing a recorder or touching a new one.
    if (capture !== mine) return null;
    rec = new MediaRecorder(stream, { mimeType: TYPE, audioBitsPerSecond: 32_000 });
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    rec.onstop = () => finish(submitted ? "send" : "discard");
    rec.onerror = () => finish("error");
    ctx = new AudioContext();
    const an = ctx.createAnalyser(); an.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize);
    let floor = .01, heard = 0, last = performance.now(), quietFrom = last;
    const from = last;
    const look = () => {
      if (capture !== mine || !V.on || submitted) return;
      an.getFloatTimeDomainData(buf); let sum = 0; for (const x of buf) sum += x * x;
      const v = Math.sqrt(sum / buf.length), now = performance.now();
      floor = Math.min(floor * 1.002 + 1e-6, Math.max(v, .002));
      V.level = Math.min(1, v * 9);
      if (v > Math.max(.012, floor * 3)) { heard += now - last; quietFrom = now; }
      last = now; told("level");
      if (quiet && heard > 250 && now - quietFrom > 1300 || now - from > 120_000 || quiet && !heard && now - from > 9000)
        return heard > 250 ? mine.submit() : mine.discard();
      raf = requestAnimationFrame(look);
    };
    rec.start(250); V.pending = false; V.on = true; V.level = 0;
    raf = requestAnimationFrame(look);
    longest = setTimeout(mine.submit, 125_000);
    told("on"); began();
    const result = await stopped;
    if (capture !== mine || result === "discard") return null;
    if (result === "error") throw new Error("The recording stopped unexpectedly. Try again or type your message.");
    if (!parts.length) return null;
    const type = rec.mimeType || TYPE;
    release(); V.on = false; V.level = 0; V.busy = true; told("busy");
    const r = await api("/v1/transcribe", { raw: new Blob(parts, { type }), headers: { "content-type": type.split(";")[0] }, signal: controller.signal });
    return capture === mine ? (r.text ?? "").trim() || null : null;
  } catch (e) {
    if (capture !== mine) return null;
    throw e;
  } finally { close(); }
}
export function stop(keep = true, owner) {
  const mine = capture;
  if (!mine || (owner !== undefined && mine.owner !== owner)) return;
  if (!keep || V.pending) mine.discard(); else mine.submit();
}
globalThis.addEventListener?.("pagehide", () => { away = true; stop(false); hush(); });
globalThis.addEventListener?.("pageshow", () => { away = false; syncOutput(); });

/** A short sign that it listens now, or that it has heard. Behind other windows nothing else shows it. */
export function sign(up) {
  try { const c = new AudioContext(), g = c.createGain(); g.connect(c.destination); g.gain.setValueAtTime(.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(.06, c.currentTime + .015); g.gain.exponentialRampToValueAtTime(.0001, c.currentTime + .16); for (const [i, f] of (up ? [520, 780] : [780, 520]).entries()) { const o = c.createOscillator(); o.frequency.value = f; o.connect(g); o.start(c.currentTime + i * .06); o.stop(c.currentTime + .16); } setTimeout(() => c.close().catch(() => {}), 400); } catch { /* no sound, no sign */ }
}
/** The browser asks for the microphone once, here, where they see it. */
export async function allowMic() { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); }

// ---------- its voice ----------
let reading = null;
// A service choice belongs to the page that reviewed it. Another tab can
// withdraw that choice, but cannot redirect this page's next sentence.
function syncOutput() {
  const changed = V.voice !== null && V.voice !== selection();
  const saved = localStorage.getItem("aloud"), on = saved === null ? V.aloud : saved === "1";
  if (!changed && V.aloud === on) return;
  if (changed) V.voice = null;
  V.aloud = on;
  const interrupted = changed && !!reading;
  if (changed || !on) hush();
  told("voiceSettings");
  if (interrupted) told("voiceChanged");
}
globalThis.addEventListener?.("storage", event => {
  if (event.storageArea === localStorage && (event.key === null || event.key === "voice" || event.key === "voiceReview" || event.key === "aloud")) syncOutput();
});
// Strip code and link targets before splitting. Once broken into pieces a
// URL's query or an unfinished fence isn't recognizable to the speech route.
function sentences(t) {
  const text = plain(t.replace(/^Sources?:.*$/gm, "")
    .replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)|~~~[\s\S]*?(?:~~~|$)/g, " ")
    .replace(/\x60([^\x60\n]*)\x60/g, (_, code) => /^[\w .-]{1,40}$/.test(code) ? code : " ")
    .replace(/!\[([^\[\]]*)\]\([^()\s]*(?:\s[^()]*)?\)/g, "$1"))
    .replace(/<?\b(?:https?:\/\/|www\.)[^\s<>]*[^\s<>.,;:!?)\]]>?/gi, "a link");
  const out = [];
  // Respect the server's 600-character ceiling, splitting at word boundaries.
  // Never turn an uninterrupted number or identifier into two different ones.
  const add = part => {
    while (part.length > 600) {
      const cut = part.lastIndexOf(" ", 600);
      if (cut < 1) return false;
      out.push(part.slice(0, cut));
      part = part.slice(cut + 1);
    }
    if (part && out.length > 1 && out.at(-1).length + part.length < 160) out[out.length - 1] += " " + part;
    else if (part) out.push(part);
    return true;
  };
  let start = 0;
  // In particular, keep 14.95, v2.3.1 and a.m. intact.
  for (const m of text.matchAll(/[.!?…]+["”’)]*/g)) {
    const end = m.index + m[0].length;
    if (text[end] !== " " || /\b(?:Dr|Mr|Mrs|Ms|Prof|[ap]\.m|e\.g|i\.e)\.$/i.test(text.slice(Math.max(0, end - 10), end))) continue;
    if (!add(text.slice(start, end))) return null;
    start = end + 1;
  }
  return add(text.slice(start)) ? out : null;
}
// A selected service may meter each clip. Send it the next sentence only
// after this one ended. The server voice can prepare one clip while playing.
async function clip(mine, text) {
  syncOutput();
  if (reading !== mine) return null;
  const request = mine.request = new AbortController(), timer = setTimeout(() => request.abort(), 75000);
  try {
    const body = { text, ...(mine.voice ? { voice: mine.voice } : {}), ...(mine.own ? { exact: true } : {}) };
    const r = await fetch("/v1/speech", { method: "POST", credentials: "same-origin", signal: request.signal, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return r.ok && reading === mine ? await r.blob() : null;
  } catch { return null; }
  finally { clearTimeout(timer); mine.request = null; }
}

async function playClip(mine, blob, started) {
  const url = URL.createObjectURL(blob);
  try {
    const audio = new Audio(url);
    return await new Promise(resolve => {
      let done = false;
      const finish = ok => {
        if (done) return;
        done = true;
        clearTimeout(limit);
        mine.stop = audio.onended = audio.onerror = audio.onpause = null;
        if (!ok) audio.pause();
        resolve(ok);
      };
      const limit = setTimeout(() => finish(false), 150000);
      mine.stop = audio.onerror = () => finish(false);
      audio.onended = () => finish(true);
      // The media element may emit pause just before ended.
      audio.onpause = () => finish(audio.ended === true);
      try { audio.play().then(() => { if (!done && reading === mine) started(); }, () => finish(false)); }
      catch { finish(false); }
    });
  } finally { URL.revokeObjectURL(url); }
}

export async function speak(text, { sample, automatic = false } = {}) {
  if (practice || away || !paired) return;
  syncOutput();
  if (automatic && !V.aloud) return;
  if (V.voice === null) return told("voiceChanged");
  hush();
  const all = sentences(text), voice = sample ?? V.voice;
  if (!all?.length) return told("noSpeech");
  const count = Math.min(14, all.length);
  const mine = reading = { voice, own: voice.startsWith("own:") };
  V.speaking = true; told("speak");
  let failed = "";
  try {
    let next;
    for (let i = 0; reading === mine && i < count; i++) {
      const b = await (next ?? clip(mine, all[i]));
      syncOutput();
      if (reading !== mine) return;
      if (!b?.size) { failed = "unavailable"; break; }
      next = null;
      const played = await playClip(mine, b, () => {
        if (!mine.own && i + 1 < count) next = clip(mine, all[i + 1]);
      });
      if (!played) { failed = "playback"; break; }
    }
  } catch { failed = "playback"; }
  finally {
    if (reading === mine) {
      hush();
      if (failed) told(failed);
      else if (all.length > count) told("excerpt");
    }
  }
}

export function hush() {
  const mine = reading;
  if (!mine) return;
  reading = null;
  mine.request?.abort();
  mine.stop?.();
  V.speaking = false; told("speak");
}
export function setAloud(on) { V.aloud = on; localStorage.setItem("aloud", on ? "1" : "0"); if (!on) hush(); }
export function setVoice(v) {
  localStorage.setItem("voice", v);
  localStorage.removeItem("voiceReview");
  V.voice = v;
}
