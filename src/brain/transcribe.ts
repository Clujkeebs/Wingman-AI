// Server-side speech to text for dictation. The browser records with MediaRecorder (webm on desktop,
// mp4/aac on iPad Safari) and posts the bytes here. The first provider with a key wins:
// OPENAI_API_KEY (gpt-4o-transcribe / whisper-1), DEEPGRAM_API_KEY (nova-3), ELEVENLABS_API_KEY (scribe_v1).
// Audio is never stored or logged.

export function transcribeProvider(): "openai" | "deepgram" | "elevenlabs" | undefined {
  if (process.env.WINGMAN_STT === "off") return undefined;
  const pref = process.env.WINGMAN_STT as any;
  const have = { openai: !!process.env.OPENAI_API_KEY, deepgram: !!process.env.DEEPGRAM_API_KEY, elevenlabs: !!process.env.ELEVENLABS_API_KEY };
  if (pref && (have as any)[pref]) return pref;
  return have.openai ? "openai" : have.deepgram ? "deepgram" : have.elevenlabs ? "elevenlabs" : undefined;
}

export class SttError extends Error { constructor(msg: string, public status = 502) { super(msg); } }

const ext = (mime: string) => /mp4|m4a|aac/.test(mime) ? "m4a" : /ogg/.test(mime) ? "ogg" : /wav/.test(mime) ? "wav" : /mpeg|mp3/.test(mime) ? "mp3" : "webm";

export async function transcribe(audio: Buffer, mime: string, prompt = ""): Promise<{ text: string; provider: string; ms: number }> {
  const p = transcribeProvider();
  if (!p) throw new SttError("No transcription key on the brain. Add OPENAI_API_KEY, DEEPGRAM_API_KEY or ELEVENLABS_API_KEY in Railway.", 503);
  if (audio.length < 800) throw new SttError("The recording was empty. Check that the mic is allowed and try again.", 400);
  if (audio.length > 24 * 1024 * 1024) throw new SttError("Recording too long (over 24 MB).", 413);
  const t0 = Date.now(), type = (mime || "audio/webm").split(";")[0];
  const signal = AbortSignal.timeout(60_000);
  let text = "";
  if (p === "openai") {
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
  return { text: text.trim(), provider: p, ms: Date.now() - t0 };
}
