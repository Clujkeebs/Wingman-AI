// Text to speech for the app's voice. No key is needed: the open Kokoro voice model runs on this server's CPU.
//   POST /v1/speech  {text, voice?}  -> audio/wav (mono 16-bit PCM), or 503 while the model is not ready.
// The model runs in its own process. ONNX Runtime holds the event loop for the whole of a sentence, so in the
// brain's process every reply, relay message and confirmation would wait for it, and a native crash would end the brain.
// The model downloads once into WINGMAN_DATA/models. Text and audio are never logged or written to disk.
// WINGMAN_TTS=off turns it off. WINGMAN_TTS_DTYPE and WINGMAN_TTS_THREADS override the measured defaults.
import { fork, type ChildProcess } from "node:child_process";
import type { ServerResponse } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
const RATE = 24_000, SPEED = 1.05;
export const MAX_TEXT = 600;
export const DEFAULT_VOICE = "am_puck";
/** Voices whose files ship inside kokoro-js. Only these names ever reach the file system. */
export const VOICES: readonly string[] = [
  "af_heart", "af_alloy", "af_aoede", "af_bella", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river", "af_sarah", "af_sky",
  "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa",
  "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis",
];
/** A voice is two halves: how it sounds, and its melody. Puck's own melody swings over an octave in a long sentence, which
 *  sounds like a cartoon. Half of a steadier voice's melody keeps Puck's sound and brings the swing from 14 to 9 semitones,
 *  and short lines stop sounding like someone else (measured on six lines the app says, December 2026). */
export const MELODY: Record<string, { from: string; share: number }> = { am_puck: { from: "am_michael", share: 0.5 } };
/** A voice he made himself: some of one, some of another, and how fast. "mix:am_puck+af_heart:40:105" is 40 percent Heart at 105 percent. */
export interface Mix { a: string; b: string; share: number; speed: number }
export function mixOf(voice: string): Mix | null {
  const m = voice.match(/^mix:([a-z]{2}_[a-z]+)\+([a-z]{2}_[a-z]+):(\d{1,3}):(\d{2,3})$/); if (!m || !VOICES.includes(m[1]!) || !VOICES.includes(m[2]!)) return null;
  const share = Number(m[3]), speed = Number(m[4]); return share <= 100 && speed >= 70 && speed <= 140 ? { a: m[1]!, b: m[2]!, share: share / 100, speed: speed / 100 } : null;
}
export function blend(a: Float32Array, b: Float32Array, share: number): Float32Array { const out = new Float32Array(a.length); for (let i = 0; i < out.length; i++) out[i] = a[i]! * (1 - share) + b[i]! * share; return out; }
const HALF = 128, STYLE = 256;
/** The style for a text of `n` sounds: the voice's own first half, and its second half mixed with the steadier one. */
export function styleFor(voice: Float32Array, melody: Float32Array | null, share: number, n: number): Float32Array {
  const row = Math.min(Math.max(n - 2, 0), voice.length / STYLE - 1) * STYLE, s = voice.slice(row, row + STYLE);
  if (melody) for (let i = HALF; i < STYLE; i++) s[i] = s[i]! * (1 - share) + melody[row + i]! * share;
  return s;
}
/** One loudness for every line, and never over full scale: the model goes past it on loud words, which crackles. */
export function level(a: Float32Array, rate = 24_000): Float32Array {
  let peak = 0, sum = 0, n = 0;
  for (const x of a) { const v = Math.abs(x); if (v > peak) peak = v; if (v > 0.01) { sum += x * x; n++; } }
  if (!n || !peak) return a;
  const gain = Math.min(0.89 / peak, 0.13 / Math.sqrt(sum / n), 2), edge = Math.min(Math.round(rate * 0.006), a.length >> 1), out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i]! * gain * Math.min(1, (i + 1) / edge, (a.length - i) / edge);
  return out;
}

/** Short lines the app says often. Made after warm-up so they play at once. */
export const COMMON = ["On it.", "Done.", "Got it.", "I'm here.", "Cancelled.", "Stopped everything.", "Hi, I'm Wingman. What do you need?"];

export const speechEnabled = () => process.env.WINGMAN_TTS !== "off";

export class SpeechError extends Error { constructor(msg: string, public status = 503) { super(msg); } }

/** Reduce a reply to words that sound right aloud: no markdown, code, links or pictographs. */
export function speakable(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g, " ")
    .replace(/`([^`\n]*)`/g, (_, c: string) => /^[\w .-]{1,40}$/.test(c) ? c : " ")
    .replace(/!?\[([^\[\]]*)\]\([^()\s]*(?:\s[^()]*)?\)/g, "$1")
    .replace(/<?\b(?:https?:\/\/|www\.)[^\s<>]*[^\s<>.,;:!?)\]]>?/gi, "a link")
    .replace(/<\/?[a-z][^<>]*>/gi, " ")
    .replace(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/gm, " ")
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?)/gm, "")
    .replace(/[*~`]+/g, "")
    .replace(/(^|\s)_+(?=\S)|(?<=\S)_+(?=[\s.,;:!?]|$)/g, "$1")
    .replace(/_/g, " ")
    .replace(/^[ \t]*\||\|[ \t]*$/gm, "").replace(/[ \t]*\|[ \t]*/g, ", ")
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u200D\uFE0F\u20E3]/gu, "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/ {2,}/g, " ").trim();
}

/** Long chunks are made in parts, broken at a pause: the model silently cuts input at about 510 sounds, and its
 *  memory peak grows with length (measured: about 1 GB at 120 characters, 1.9 GB at 240). */
export function parts(text: string, max = 120): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const head = rest.slice(0, max);
    let cut = Math.max(...[". ", "! ", "? "].map(s => head.lastIndexOf(s))) + 1;
    if (cut < max / 3) cut = Math.max(...[", ", "; ", ": "].map(s => head.lastIndexOf(s))) + 1;
    if (cut < max / 3) cut = head.lastIndexOf(" ");
    if (cut < max / 3) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** Mono 16-bit WAV. Trims the model's long silent lead-in and tail so speech starts sooner. */
export function wav(chunks: Float32Array[], rate = RATE): Buffer {
  const trimmed = chunks.map(raw => {
    const a = level(raw, rate);
    let from = 0, to = a.length;
    while (from < to && Math.abs(a[from]) < 0.004) from++;
    while (to > from && Math.abs(a[to - 1]) < 0.004) to--;
    return a.subarray(Math.max(0, from - Math.round(rate * 0.03)), Math.min(a.length, to + Math.round(rate * 0.15)));
  });
  const n = trimmed.reduce((s, a) => s + a.length, 0), b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  let at = 44;
  for (const a of trimmed) for (const s of a) { b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), at); at += 2; }
  return b;
}

/** Makes one clip at a time. `load` may be called again after a failure or a crash. */
export interface SpeechEngine {
  load(): Promise<void>;
  /** One part as mono samples at 24 kHz. */
  make(text: string, voice: string): Promise<Float32Array>;
  /** Called once when a loaded engine dies, so the next request loads it again. */
  onExit?: () => void;
}

interface Job { key: string; text: string; voice: string; signal?: AbortSignal; resolve(b: Buffer): void; reject(e: Error): void }

export class Speech {
  private state: "idle" | "loading" | "ready" = "idle";
  private retryAt = 0;
  private busy = false;
  /** Loads in a row that ended before one clip was made. */
  private useless = 0;
  private queue: Job[] = [];
  private cache = new Map<string, Buffer>();
  private cached = 0;
  constructor(private engine: SpeechEngine, private log: (s: string) => void = () => {},
    private opts: { maxQueue?: number; cacheBytes?: number; cacheText?: number; retryMs?: number } = {}) {
    engine.onExit = () => {
      if (this.state !== "ready") return;
      this.state = "idle";
      // Out of memory, most likely. Loading again on every request would take the memory from the brain too.
      if (++this.useless > 1) this.retryAt = Date.now() + (this.opts.retryMs ?? 60_000);
      this.log("voice model stopped; it loads again on a later request");
    };
  }
  get ready() { return this.state === "ready"; }
  get cacheBytes() { return this.cached; }

  /** Load the model, then make the common lines. Never throws. */
  async warm(lines: readonly string[] = COMMON): Promise<void> {
    if (this.state !== "idle" || Date.now() < this.retryAt) return;
    this.state = "loading";
    const t0 = Date.now();
    try { await this.engine.load(); }
    catch (e: any) {
      this.state = "idle"; this.retryAt = Date.now() + (this.opts.retryMs ?? 60_000);
      return this.log(`voice model failed to load: ${e.message}`);
    }
    this.state = "ready";
    this.log(`voice model ready in ${Date.now() - t0}ms`);
    // One by one, so a real request waits for one short line at most.
    for (const l of lines) await this.say(l).catch(() => {});
  }

  /** One clip. Rejects with SpeechError; an aborted request is dropped. */
  async say(raw: unknown, voice: unknown = DEFAULT_VOICE, signal?: AbortSignal): Promise<Buffer> {
    if (typeof raw !== "string" || !raw.trim()) throw new SpeechError("text is required", 400);
    if (raw.length > MAX_TEXT) throw new SpeechError(`text is limited to ${MAX_TEXT} characters`, 400);
    if (typeof voice !== "string" || !VOICES.includes(voice) && !mixOf(voice)) throw new SpeechError("unknown voice", 400);
    const text = speakable(raw);
    if (!/[\p{L}\p{N}]/u.test(text)) throw new SpeechError("nothing to say in this text", 400);
    const key = `${voice}\n${text}`, hit = this.cache.get(key);
    if (hit) { this.cache.delete(key); this.cache.set(key, hit); return hit; }
    if (this.state !== "ready") { void this.warm(); throw new SpeechError("The voice is still loading."); }
    if (signal?.aborted) throw new SpeechError("cancelled");
    if (this.queue.length >= (this.opts.maxQueue ?? 8)) throw new SpeechError("The voice is busy.");
    return new Promise<Buffer>((resolve, reject) => {
      const job: Job = { key, text, voice, signal, resolve, reject };
      this.queue.push(job);
      signal?.addEventListener("abort", () => {
        const i = this.queue.indexOf(job);
        if (i >= 0) { this.queue.splice(i, 1); reject(new SpeechError("cancelled")); }
      }, { once: true });
      void this.run();
    });
  }

  private async run() {
    if (this.busy) return;
    this.busy = true;
    for (let j = this.queue.shift(); j; j = this.queue.shift()) {
      try {
        // The same line may have been queued twice; the second one is already made.
        let b = this.cache.get(j.key);
        if (!b) {
          const made: Float32Array[] = [];
          // A client that leaves mid-way costs at most the part being made now.
          for (const p of parts(j.text)) { if (j.signal?.aborted) break; made.push(await this.engine.make(p, j.voice)); this.useless = 0; }
          if (j.signal?.aborted) { j.reject(new SpeechError("cancelled")); continue; }
          this.keep(j, b = wav(made));
        }
        j.resolve(b);
      } catch (e: any) {
        // The name only: an error message could quote the text.
        this.log(`speech failed (${e?.name ?? "Error"})`);
        j.reject(new SpeechError("The voice failed on this one."));
      }
    }
    this.busy = false;
  }

  private keep(j: Job, b: Buffer) {
    const max = this.opts.cacheBytes ?? 16 * 1024 * 1024;
    if (this.cache.has(j.key) || j.text.length > (this.opts.cacheText ?? 80) || b.length > max) return;
    this.cache.set(j.key, b); this.cached += b.length;
    for (const [k, v] of this.cache) { if (this.cached <= max) break; this.cache.delete(k); this.cached -= v.length; }
  }
}

/** Kokoro in a child process. It gets no keys or tokens from the brain's environment. */
export class KokoroProcess implements SpeechEngine {
  onExit?: () => void;
  private child?: ChildProcess;
  /** The full model. On a server too small for it, the compressed one takes over after a crash. */
  private dtype = process.env.WINGMAN_TTS_DTYPE ?? "fp32";
  private seq = 0;
  private waiting = new Map<number, { resolve(b: Float32Array): void; reject(e: Error): void }>();

  load(): Promise<void> {
    return new Promise((resolve, reject) => {
      const env: NodeJS.ProcessEnv = { WINGMAN_TTS_CHILD: "1", WINGMAN_TTS_DTYPE: this.dtype };
      for (const k of ["PATH", "HOME", "TMPDIR", "NODE_ENV", "WINGMAN_DATA", "WINGMAN_TTS_THREADS",
        "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "NODE_USE_ENV_PROXY", "NODE_EXTRA_CA_CERTS"]) if (process.env[k]) env[k] = process.env[k];
      const c = fork(fileURLToPath(import.meta.url), [], { env, serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"] });
      this.child = c;
      let loaded = false;
      // Long enough for the first download on a slow link.
      const limit = setTimeout(() => { reject(new Error("timed out")); c.kill("SIGKILL"); }, 15 * 60_000);
      limit.unref();
      c.on("message", (m: any) => {
        if (m.ready) { loaded = true; clearTimeout(limit); return resolve(); }
        if (m.failed) { reject(new Error(String(m.failed))); c.kill("SIGKILL"); return; }
        const w = this.waiting.get(m.id);
        if (!w) return;
        this.waiting.delete(m.id);
        if (m.audio) w.resolve(m.audio); else w.reject(Object.assign(new Error("speech failed"), { name: String(m.error ?? "Error") }));
      });
      const gone = () => {
        clearTimeout(limit);
        if (this.child !== c) return;
        this.child = undefined;
        for (const w of this.waiting.values()) w.reject(Object.assign(new Error("speech process stopped"), { name: "Stopped" }));
        this.waiting.clear();
        if (!process.env.WINGMAN_TTS_DTYPE) this.dtype = "uint8";
        if (loaded) this.onExit?.(); else reject(new Error("the speech process stopped"));
      };
      c.on("error", gone); c.on("exit", gone);
      c.unref(); c.channel?.unref();
    });
  }

  make(text: string, voice: string): Promise<Float32Array> {
    const c = this.child;
    if (!c) return Promise.reject(Object.assign(new Error("speech process stopped"), { name: "Stopped" }));
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      // A stuck model is ended and loaded again on the next request.
      const limit = setTimeout(() => c.kill("SIGKILL"), 60_000);
      limit.unref();
      this.waiting.set(id, { resolve: b => { clearTimeout(limit); resolve(b); }, reject: e => { clearTimeout(limit); reject(e); } });
      c.send({ id, text, voice }, e => { if (e) { this.waiting.get(id)?.reject(e); this.waiting.delete(id); } });
    });
  }
}

let speech: Speech | undefined;
/** Load the voice at boot. */
export function warmSpeech(log: (s: string) => void): void { speech ??= new Speech(new KokoroProcess(), log); void speech.warm(); }
/** Tests pass a Speech with a fake engine; nothing downloads. */
export function useSpeech(s: Speech | undefined): void { speech = s; }

/** Answer POST /v1/speech. The caller has already checked the owner token. */
export async function speak(res: ServerResponse, body: string, log: (s: string) => void = () => {}, own?: (voice: string, text: string, signal: AbortSignal) => Promise<Buffer> | null): Promise<void> {
  const gone = new AbortController();
  res.on("close", () => gone.abort());
  // The connection can close while the body is still being read, before the listener above exists.
  if (res.destroyed || res.socket?.destroyed) gone.abort();
  const fail = (code: number, error: string) => { if (!res.destroyed) { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify({ error })); } };
  let b: any;
  try { b = JSON.parse(body); } catch { return fail(400, "JSON expected"); }
  // One of his own services. When it fails, Wingman's own voice says it, so nothing is lost.
  if (typeof b?.voice === "string" && b.voice.startsWith("own:")) {
    const text = typeof b.text === "string" && b.text.length <= MAX_TEXT ? speakable(b.text) : "", asked = own && text ? own(b.voice, text, gone.signal) : null;
    try {
      const pcm = asked ? await asked : null;
      if (res.destroyed) return;
      if (pcm?.length) { const clip = wav([Float32Array.from({ length: pcm.length >> 1 }, (_, i) => pcm.readInt16LE(i * 2) / 32768)]); res.writeHead(200, { "content-type": "audio/wav", "content-length": clip.length, "cache-control": "no-store" }); return void res.end(clip); }
    } catch (e: any) { log(`own voice failed (${e?.name ?? "Error"})`); }
    if (b.exact === true) return fail(503, "The selected voice is unavailable.");
    b.voice = DEFAULT_VOICE;
  }
  if (!speechEnabled()) return fail(503, "The server voice is off (WINGMAN_TTS=off).");
  try {
    const clip = await (speech ??= new Speech(new KokoroProcess(), log)).say(b?.text, b?.voice ?? undefined, gone.signal);
    if (res.destroyed) return;
    res.writeHead(200, { "content-type": "audio/wav", "content-length": clip.length, "cache-control": "no-store" });
    res.end(clip);
  } catch (e: any) { fail(e instanceof SpeechError ? e.status : 503, e instanceof SpeechError ? e.message : "The voice failed on this one."); }
}

/** The child: load the model, then answer one message at a time. */
async function child() {
  process.on("disconnect", () => process.exit(0));
  // If the server runs out of memory, Linux should end the voice and never the brain.
  try { writeFileSync("/proc/self/oom_score_adj", "1000"); } catch { /* not Linux */ }
  const send = (m: object) => { process.send!(m); };
  let tts: any, asked = DEFAULT_VOICE;
  try {
    const { StyleTextToSpeech2Model, AutoTokenizer, env } = await import("@huggingface/transformers");
    const { KokoroTTS } = await import("kokoro-js");
    env.cacheDir = join(process.env.WINGMAN_DATA ?? "./data", "models");
    // Measured on 4 cores: fp32 is as fast as uint8 for short lines and a quarter slower for long ones, and uint8 makes short
    // lines raspy and lower. Both are about three times faster than q8. Without the arena
    // it settles at far less memory at the same speed. availableParallelism respects a container's CPU limit.
    const threads = Math.max(1, Math.floor(Number(process.env.WINGMAN_TTS_THREADS)) || Math.min(8, availableParallelism()));
    const model = await StyleTextToSpeech2Model.from_pretrained(MODEL, {
      dtype: process.env.WINGMAN_TTS_DTYPE ?? "fp32", device: "cpu",
      session_options: { intraOpNumThreads: threads, enableCpuMemArena: false, enableMemPattern: false },
    } as any);
    tts = new KokoroTTS(model as any, await AutoTokenizer.from_pretrained(MODEL) as any);
    const { Tensor } = await import("@huggingface/transformers"), folder = join(dirname(createRequire(import.meta.url).resolve("kokoro-js")), "..", "voices"), voices = new Map<string, Float32Array>();
    const file = (v: string) => { let d = voices.get(v); if (!d) { const b = readFileSync(join(folder, `${v}.bin`)); voices.set(v, d = new Float32Array(new Uint8Array(b).buffer)); } return d; };
    tts.generate_from_ids = async (ids: any, o: { voice: string; speed: number }) => {
      const one = (v: string) => { const m = MELODY[v]; return styleFor(file(v), m ? file(m.from) : null, m?.share ?? 0, ids.dims.at(-1)); };
      const mix = mixOf(asked), style = mix ? blend(one(mix.a), one(mix.b), mix.share) : one(o.voice);
      const { waveform } = await (model as any)({ input_ids: ids, style: new Tensor("float32", style, [1, STYLE]), speed: new Tensor("float32", [o.speed], [1]) });
      return { audio: waveform.data as Float32Array };
    };
    // The first run is slower than the rest.
    asked = DEFAULT_VOICE; await tts.generate("Hello.", { voice: DEFAULT_VOICE, speed: SPEED });
  } catch (e: any) { return send({ failed: String(e?.message ?? e).slice(0, 200) }); }
  let last: Promise<void> = Promise.resolve();
  process.on("message", (m: any) => {
    last = last.then(async () => {
      // The library knows only its own names. A mix goes by its first voice, which also decides the accent.
      try { asked = m.voice; const mix = mixOf(asked); send({ id: m.id, audio: (await tts.generate(m.text, { voice: mix?.a ?? asked, speed: mix ? SPEED * mix.speed : SPEED })).audio }); }
      catch (e: any) { send({ id: m.id, error: e?.name ?? "Error" }); }
    });
  });
  send({ ready: true });
}
if (process.env.WINGMAN_TTS_CHILD === "1" && process.send) void child();
