// Server-side speech to text for dictation. No key is needed: by default the brain runs Whisper itself
// (transformers.js + ONNX Runtime on the CPU; the model downloads once into WINGMAN_DATA/models).
// The browser sends 16 kHz mono float32 PCM ("audio/pcm"); any other audio is decoded with ffmpeg.
// If OPENAI_API_KEY, DEEPGRAM_API_KEY or ELEVENLABS_API_KEY is set, that cloud provider is used instead.
// Audio is never stored or logged.
import { spawn } from "node:child_process";
import { join } from "node:path";

export type SttProvider = "local" | "openai" | "deepgram" | "elevenlabs";
export function transcribeProvider(): SttProvider | undefined {
  if (process.env.WINGMAN_STT === "off") return undefined;
  const pref = process.env.WINGMAN_STT as any;
  const have = { local: true, openai: !!process.env.OPENAI_API_KEY, deepgram: !!process.env.DEEPGRAM_API_KEY, elevenlabs: !!process.env.ELEVENLABS_API_KEY };
  if (pref && (have as any)[pref]) return pref;
  return have.openai ? "openai" : have.deepgram ? "deepgram" : have.elevenlabs ? "elevenlabs" : "local";
}

const LOCAL_MODEL = () => process.env.WINGMAN_STT_LOCAL_MODEL ?? "onnx-community/whisper-base.en";
let asr: Promise<any> | undefined;
/** Load the local Whisper pipeline once. Safe to call at boot to warm it up. */
export function localAsr(offline = false): Promise<any> {
  asr ??= (async () => {
    const t = await import("@huggingface/transformers");
    if(offline){
      // pipeline() in Transformers.js 4 discovers files before applying
      // local_files_only. Load each component with the offline option instead.
      // Do not change global model policy for simultaneous voice sessions.
      const id=LOCAL_MODEL();
      const options={cache_dir:join(process.env.WINGMAN_DATA ?? "./data","models"),local_files_only:true};
      const config=await t.AutoConfig.from_pretrained(id,options);
      const kind=config.model_type;
      if(!kind)throw new Error("Missing speech model type.");
      const loader=[t.AutoModelForSpeechSeq2Seq,t.AutoModelForCTC].find(c=>c.supports(kind));
      if(!loader)throw new Error("Unsupported speech model.");
      const tokenizer=await t.AutoTokenizer.from_pretrained(id,options);
      const processor=await t.AutoProcessor.from_pretrained(id,options);
      const model=await loader.from_pretrained(id,{...options,config,dtype:"q8"});
      return new t.AutomaticSpeechRecognitionPipeline({task:"automatic-speech-recognition",model,tokenizer,processor});
    }
    t.env.cacheDir = join(process.env.WINGMAN_DATA ?? "./data", "models");
    return t.pipeline("automatic-speech-recognition", LOCAL_MODEL(), { dtype: "q8" } as any);
  })().catch(e => { asr = undefined; throw e; });
  return asr;
}

/** Decode any audio container to 16 kHz mono float32 with ffmpeg. A temp file, not a pipe: MP4 needs seeking. */
async function decodeToPcm(audio: Buffer): Promise<Float32Array> {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(join(tmpdir(), "wm-stt-")), file = join(dir, "in");
  await writeFile(file, audio);
  try { return await pcmOf(file, 0, 900); } finally { await rm(dir, { recursive: true, force: true }); }
}
/** A stretch of a file, in seconds. Empty when it ends before that. */
function pcmOf(file: string, from: number, seconds: number): Promise<Float32Array> {
    return new Promise((resolve, reject) => {
      // Only real audio files: a playlist could name other files on this machine or addresses to fetch.
      const ff = spawn(process.env.FFMPEG_PATH ?? "ffmpeg", ["-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file", "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,ogg,wav,w64,mp3,aac,flac,caf,aiff,amr", ...(from ? ["-ss", String(from)] : []), "-t", String(seconds), "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"]);
      const out: Buffer[] = []; let err = "";
      ff.stdout.on("data", d => out.push(d)); ff.stderr.on("data", d => { err += d; });
      ff.on("error", e => reject(new SttError(`Couldn't decode the audio (ffmpeg missing: ${e.message})`, 500)));
      ff.on("close", code => {
        if (code !== 0) return reject(new SttError(`Couldn't decode the audio: ${err.trim().slice(0, 200) || "ffmpeg failed"}`, 400));
        const b = Buffer.concat(out), a = new Float32Array(Math.floor(b.length / 4));
        for (let i = 0; i < a.length; i++) a[i] = b.readFloatLE(i * 4);
        resolve(a);
      });
    });
}

/** A whole recording, five minutes at a time, by the model on this machine: never with a paid key. Three hours at most. `cut`: it goes on, but not here. */
export async function* hearFile(path: string, from = 0, offline = false): AsyncGenerator<{ until: number; lines: { t: number; text: string }[]; cut?: "long" | "damaged" }> {
  const PIECE = 300, MOST = 3 * 3600, run = await localAsr(offline);
  for (let at = from; ; at += PIECE) {
    if (at >= MOST) { if ((await pcmOf(path, at, 2).catch(() => [])).length) yield { until: at, lines: [], cut: "long" }; return; }
    const pcm = await pcmOf(path, at, PIECE).catch(e => { if (at > 0) return null; throw e; }); if (!pcm) return void (yield { until: at, lines: [], cut: "damaged" }); if (pcm.length < 16000 * 0.5) return;
    const r = await run(pcm, { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true }), parts: any[] = r?.chunks?.length ? r.chunks : [{ timestamp: [0], text: r?.text ?? "" }];
    // Whisper writes something for silence too: words in brackets, or the same one over and over.
    const loud = (a: number, b: number) => { let sum = 0, n = 0; for (let i = Math.floor(a * 16000); i < Math.min(pcm.length, b * 16000); i += 8) { sum += pcm[i]! ** 2; n++; } return !n || Math.sqrt(sum / n) > 0.0015; };
    const lines = parts.filter(c => loud(Number(c.timestamp?.[0] ?? 0), Number(c.timestamp?.[1] ?? PIECE))).map(c => ({ t: at + Number(c.timestamp?.[0] ?? 0), text: String(c.text ?? "").replace(/[[(][^\])]{0,40}[\])]/g, "").replace(/\b([\p{L}']+)(?:[\s,.]+\1\b){3,}/giu, "").replace(/\s+/g, " ").trim() })).filter(l => /\p{L}|\p{N}/u.test(l.text));
    yield { until: at + pcm.length / 16000, lines };
    if (pcm.length < 16000 * (PIECE - 1)) return;
  }
}

async function transcribeLocal(audio: Buffer, mime: string): Promise<string> {
  let pcm: Float32Array;
  if (/^audio\/pcm/.test(mime)) { pcm = new Float32Array(Math.floor(audio.length / 4)); for (let i = 0; i < pcm.length; i++) pcm[i] = audio.readFloatLE(i * 4); }
  else pcm = await decodeToPcm(audio);
  if (pcm.length < 16000 * 0.3) throw new SttError("The recording was too short. Hold on a moment longer and try again.", 400);
  const run = await localAsr();
  const r = await run(pcm, { chunk_length_s: 30, stride_length_s: 5 });
  return String(Array.isArray(r) ? r.map((x: any) => x.text).join(" ") : r?.text ?? "").replace(/\s+/g, " ");
}

export class SttError extends Error { constructor(msg: string, public status = 502) { super(msg); } }

const ext = (mime: string) => /mp4|m4a|aac/.test(mime) ? "m4a" : /ogg/.test(mime) ? "ogg" : /wav/.test(mime) ? "wav" : /mpeg|mp3/.test(mime) ? "mp3" : "webm";

/** `here`: only by the model on this machine, never with a paid key of the owner's. */
export async function transcribe(audio: Buffer, mime: string, prompt = "", here = false): Promise<{ text: string; provider: string; ms: number }> {
  const p = transcribeProvider() && here ? "local" : transcribeProvider();
  if (!p) throw new SttError("Transcription is turned off on the brain (WINGMAN_STT=off).", 503);
  if (audio.length < 800) throw new SttError("The recording was empty. Check that the mic is allowed and try again.", 400);
  if (audio.length > 24 * 1024 * 1024) throw new SttError("Recording too long (over 24 MB).", 413);
  const t0 = Date.now(), type = (mime || "audio/webm").split(";")[0];
  const signal = AbortSignal.timeout(60_000);
  let text = "";
  if (p === "local") {
    text = await transcribeLocal(audio, type);
  } else if (p === "openai") {
    const f = new FormData();
    f.append("file", new Blob([new Uint8Array(audio)], { type }), `audio.${ext(type)}`);
    f.append("model", process.env.WINGMAN_STT_MODEL ?? "gpt-4o-transcribe");
    if (prompt) f.append("prompt", prompt.slice(0, 800));
    const r = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: f, signal });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new SttError(`OpenAI transcription ${r.status}: ${j.error?.message ?? "failed"}`);
    text = j.text ?? "";
  } else if (p === "deepgram") {
    const q = new URLSearchParams({ model: process.env.WINGMAN_STT_MODEL ?? "nova-3", smart_format: "true", punctuate: "true" });
    const r = await fetch(`https://api.deepgram.com/v1/listen?${q}`, { method: "POST", headers: { authorization: `Token ${process.env.DEEPGRAM_API_KEY}`, "content-type": type }, body: new Uint8Array(audio), signal });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new SttError(`Deepgram ${r.status}: ${j.err_msg ?? j.reason ?? "failed"}`);
    text = j.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? "";
  } else {
    const f = new FormData();
    f.append("file", new Blob([new Uint8Array(audio)], { type }), `audio.${ext(type)}`);
    f.append("model_id", process.env.WINGMAN_STT_MODEL ?? "scribe_v1");
    const r = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! }, body: f, signal });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new SttError(`ElevenLabs ${r.status}: ${j.detail?.message ?? j.detail ?? "failed"}`);
    text = j.text ?? "";
  }
  if (p !== "local") text = text.trim();
  return { text: text.trim().replace(/^\[BLANK_AUDIO\]$/i, ""), provider: p === "local" ? "Whisper on the brain" : p, ms: Date.now() - t0 };
}
