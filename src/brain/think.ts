// One question to a model, without tools and without a conversation: read this, answer in this shape. Mail, briefs and
// cards use it. The owner's plan first, then an AI of their own, then OpenRouter, whichever is there.
import type { Wingman } from "./wingman.js";
import { FastClaude } from "./fast.js";
import { askOwn } from "./own.js";
import { openrouterChat, type ChatMsg } from "../core/models.js";

export async function think(w: Wingman, system: string, prompt: string, ms = 60_000, signal?: AbortSignal, most?: number, /** JPEGs to look at. */ pictures: Buffer[] = []): Promise<string> {
  const stop = signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms), p = w.smallProvider(); let why = "no AI is connected"; const asked = withPictures(prompt, pictures);
  if (p) {
    const f = new FastClaude(system, () => p, { limited: (q, until) => w.meter.markLimited(q, until), used: (m, i, o) => w.meter.record(p, m, i, o) }, 1, ms);
    try { const r = await f.chat([{ role: "user", content: asked }], () => {}, undefined, stop); if (r.text.trim()) return r.text; why = "no answer"; } catch (e: any) { why = e.message; } finally { f.close(); }
  }
  const own = w.ownAi("answers") ?? w.ownAi("agents");
  if (own) try { const r = await askOwn(w, own, { system, prompt, pictures, signal: stop, bare: true, most }); if (r.ok && r.say.trim()) return r.say; why = r.say; } catch (e: any) { why = e.message; }
  if (process.env.OPENROUTER_API_KEY) try { const r = await openrouterChat([{ role: "system", content: system }, { role: "user", content: asked }], { model: process.env.WINGMAN_OR_REASON_MODEL, maxTokens: most ?? 1500, signal: stop }); w.meter.record("openrouter", r.model, r.input, r.output); return r.text; } catch (e: any) { why = e.message; }
  throw new Error(why);
}
/** What a person said, with what they showed. */
export const withPictures = (text: string, pictures: Buffer[] = []): ChatMsg["content"] => pictures.length ? [...pictures.map(p => ({ type: "image" as const, mime: "image/jpeg", data: p.toString("base64") })), { type: "text" as const, text }] : text;
/** The one JSON object in an answer, whatever was written around it. */
export function jsonOf(text: string): any {
  const a = text.indexOf("{"), b = text.lastIndexOf("}"); if (a < 0 || b <= a) return null;
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; }
}
