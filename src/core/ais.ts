// Owner-configured models for chat, screen tasks and agents. Keep service
// keys out of logs and responses. An attached image is part of the request.
import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { DB, kvGet, kvSet } from "./db.js";
import { hasPicture, openrouterChat, type ChatMsg, type ChatOpts, type ChatOut } from "./models.js";
import { redact } from "./redact.js";

export interface Preset { id: string; name: string; /** Speaks the usual chat format here. */ url: string; /** Where he makes a key. */ keys: string;
  /** The same service in the format that agents with tools need. Without it, it can answer and drive the screen only. */
  agents?: string;
  /** It works without a key, and others may keep what is written there. */
  free?: boolean; note?: string;
  /** Only voices: it answers nothing. */
  voices?: boolean }
export const PRESETS: Preset[] = [
  { id: "kilo", name: "Free AI", url: "https://api.kilo.ai/api/gateway", keys: "https://app.kilo.ai", agents: "https://api.kilo.ai/api/gateway", free: true,
    note: "Free and without a key, by way of Kilo. The companies behind these free models may keep what is written there and train with it. So Wingman never gives it your mail, notes, contacts, calendar or what it knows about you, and about 200 questions an hour are the limit." },
  { id: "anthropic", name: "Claude", url: "https://api.anthropic.com/v1", keys: "https://console.anthropic.com/settings/keys", agents: "https://api.anthropic.com" },
  { id: "openai", name: "OpenAI", url: "https://api.openai.com/v1", keys: "https://platform.openai.com/api-keys" },
  { id: "gemini", name: "Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai", keys: "https://aistudio.google.com/apikey" },
  { id: "openrouter", name: "OpenRouter", url: "https://openrouter.ai/api/v1", keys: "https://openrouter.ai/settings/keys", agents: "https://openrouter.ai/api" },
  { id: "groq", name: "Groq", url: "https://api.groq.com/openai/v1", keys: "https://console.groq.com/keys" },
  { id: "xai", name: "Grok", url: "https://api.x.ai/v1", keys: "https://console.x.ai", agents: "https://api.x.ai" },
  { id: "deepseek", name: "DeepSeek", url: "https://api.deepseek.com/v1", keys: "https://platform.deepseek.com/api_keys", agents: "https://api.deepseek.com/anthropic" },
  { id: "mistral", name: "Mistral", url: "https://api.mistral.ai/v1", keys: "https://console.mistral.ai/api-keys" },
  { id: "moonshot", name: "Kimi", url: "https://api.moonshot.ai/v1", keys: "https://platform.moonshot.ai/console/api-keys", agents: "https://api.moonshot.ai/anthropic" },
  { id: "zai", name: "GLM", url: "https://api.z.ai/api/paas/v4", keys: "https://z.ai/manage-apikey/apikey-list", agents: "https://api.z.ai/api/anthropic" },
  { id: "minimax", name: "MiniMax", url: "https://api.minimax.io/v1", keys: "https://platform.minimax.io", agents: "https://api.minimax.io/anthropic" },
  { id: "together", name: "Together", url: "https://api.together.xyz/v1", keys: "https://api.together.ai/settings/api-keys" },
  { id: "huggingface", name: "Hugging Face", url: "https://router.huggingface.co/v1", keys: "https://huggingface.co/settings/tokens" },
  { id: "elevenlabs", name: "ElevenLabs", url: "https://api.elevenlabs.io/v1", keys: "https://elevenlabs.io/app/settings/api-keys", voices: true },
  { id: "other", name: "Your own server", url: "", keys: "" },
];
export type Role = "answers" | "screen" | "agents";
export const ROLES: readonly Role[] = ["answers", "screen", "agents"];
export interface Ai { id: number; preset: string; name: string; url: string; model: string; key: string; /** The last call worked. */ ok: number; why: string }

const PRIVATE = [/^10\./, /^127\./, /^0\./, /^169\.254\./, /^192\.168\./, /^172\.(?:1[6-9]|2\d|3[01])\./, /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^::1?$/, /^f[cd]/i, /^fe80/i, /^::ffff:/i];
/** A public https address, so that a typed one can never point at the inside of this server's own network. */
export async function publicUrl(raw: string, look: typeof lookup = lookup): Promise<string> {
  let u: URL; try { u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`); } catch { throw new Error("That isn't an address."); }
  if (u.protocol !== "https:" || u.username || u.password) throw new Error("It has to be an https address. A model on your own computer is set up on this device instead, under On my computer.");
  const host = u.hostname.replace(/^\[|\]$/g, ""), all = isIP(host) ? [{ address: host }] : await (look as any)(host, { all: true }).catch(() => { throw new Error("That address can't be found."); }) as { address: string }[];
  if (/(?:^|\.)(?:localhost|internal|local)$/i.test(host) || all.some(a => PRIVATE.some(p => p.test(a.address)))) throw new Error("That address is on a private network, which Wingman's server can't use.");
  return `${u.origin}${u.pathname.replace(/\/+$/, "").replace(/\/chat\/completions$/, "")}`;
}

/** A service's own words about what went wrong, in his. */
export function plainWhy(name: string, status: number, text: string): string {
  if (status === 429 && name === "Free AI") return "The free AI has had enough for this hour. It goes on after that, or connect one of your own.";
  if (status === 401 || status === 403) return `${name} didn't accept the key.`;
  if (status === 402 || /insufficient|credit|quota|billing|balance/i.test(text)) return `The ${name} account has no credit left.`;
  if (status === 429) return `${name} is busy or over its limit right now.`;
  if (status === 404) return `${name} doesn't have that model.`;
  return `${name} answered with an error (${status || redact(text).slice(0, 80) || "no answer"}).`;
}

/** The service rejected a request containing a photo. Its reason can be
 * specific to this request, not a permanent limitation of the model. */
export class PhotoRejected extends Error {
  constructor(status: number) {
    super(status === 413
      ? "This request was too large. Try a smaller photo."
      : "This model couldn’t process the message with your photo. Check the model and attach the photo again.");
  }
}

export class Ais {
  private epoch = randomUUID();
  get selectionEpoch() { return this.epoch; }
  constructor(private db: DB, public fetcher: typeof fetch = fetch, private look?: typeof lookup) {
    db.exec("create table if not exists ais (id integer primary key, preset text not null, name text not null, url text not null, model text not null default '', key text not null, ok integer not null default 1, why text not null default '')");
    // Browser confirmations and older native clients address connections
    // by number. SQLite normally reuses the highest deleted rowid, which
    // could retarget an old request. Remember only the high-water mark,
    // atomically with each delete (including the bulk account cleanup).
    db.exec(`create trigger if not exists ais_retire_id after delete on ais begin
      insert into kv(k,v) values('ais:retired-through',old.id)
      on conflict(k) do update set v=excluded.v where cast(kv.v as integer)<old.id;
    end`);
    if (!(db.prepare("pragma table_info(agents)").all() as any[]).some(c => c.name === "ai")) try { db.exec("alter table agents add column ai integer"); } catch { /* no agents table yet */ }
  }
  all(): Ai[] { return this.db.prepare("select * from ais order by id").all() as unknown as Ai[]; }
  get(id: number | null | undefined): Ai | null { return id == null ? null : (this.db.prepare("select * from ais where id=?").get(id) as unknown as Ai | undefined) ?? null; }
  /** By the name he says: "GPT", "my Groq", "Claude". */
  find(said: string): Ai | null {
    const k = said.toLowerCase().replace(/\b(?:my|the|model|ai)\b/g, "").replace(/[^a-z0-9]/g, "").replace(/^(?:gpt|chatgpt)$/, "openai").replace(/^google$/, "gemini"), all = this.all(), flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    return all.find(a => flat(a.name) === k || a.preset === k) ?? (k.length > 2 ? all.find(a => flat(a.name + a.model).includes(k)) : undefined) ?? null;
  }
  role(r: Role): Ai | null { const a = this.get(Number(kvGet(this.db, `ai:${r}`)) || null); return a && a.model && a.preset !== "elevenlabs" && (r !== "agents" || this.canRunAgents(a)) ? a : null; }
  setRole(r: Role, id: number | null) { const a = this.get(id); if (id && !a) throw new Error("That AI is gone."); if (a?.preset === "elevenlabs") throw new Error("ElevenLabs only has voices. Pick one under Voice."); if (a && r === "agents" && !this.canRunAgents(a)) throw new Error(`${a.name} can answer, but it can't run agents. OpenRouter can, with the same models.`); if (a && r === "screen" && this.leaky(a)) throw new Error(`${a.name} may keep what it reads, and your screen shows private things. Choose another one for that.`); kvSet(this.db, `ai:${r}`, id ? String(id) : ""); }
  /** Whoever runs it may keep what it reads. Nothing private goes there. */
  leaky(a: Ai): boolean { return !!PRESETS.find(p => p.id === a.preset)?.free && (!a.key || /free/i.test(a.model)) || /[:/-]free$/i.test(a.model); }
  canRunAgents(a: Ai): boolean { return !!PRESETS.find(p => p.id === a.preset)?.agents; }
  // An open settings editor belongs to this connection on this server.
  // A restart loses the revisions, so stale saves require a fresh review.
  private edits = new Map<number, string>();
  private editRevision(id: number) {
    const saved = this.edits.get(id);
    if (saved) return saved;
    const revision = randomUUID();
    this.edits.set(id, revision);
    return revision;
  }
  canEditRevision(id: number, revision: string) {
    return this.edits.get(id) === revision;
  }
  /** For the app and for models: everything but the key. */
  view() {
    const roles = Object.fromEntries(ROLES.map(r => [r, this.role(r)?.id ?? null])) as Record<Role, number | null>;
    return { roles, presets: PRESETS.map(p => ({ id: p.id, name: p.name, keys: p.keys, agents: !!p.agents, voices: !!p.voices || p.id === "openai", ...(p.free ? { free: true, note: p.note } : {}) })), list: this.all().map(a => ({ id: a.id, editRevision: this.editRevision(a.id), preset: a.preset, name: a.name, model: a.model, key: a.key ? `…${a.key.slice(-4)}` : "", ok: !!a.ok, why: a.why, agents: this.canRunAgents(a), ...(this.leaky(a) ? { free: true } : {}) })) };
  }
  private headers(a: Ai): Record<string, string> { if (a.preset === "elevenlabs") return { "content-type": "application/json", "xi-api-key": a.key }; return { "content-type": "application/json", ...(a.key ? { authorization: `Bearer ${a.key}`, ...(a.preset === "anthropic" ? { "x-api-key": a.key, "anthropic-version": "2023-06-01" } : {}) } : {}) }; }
  /** Checks the key by asking for the list of models, then keeps it. */
  async add(o: { preset: string; key: string; url?: string; name?: string; model?: string }, saved?: (id:number,inserted:boolean)=>void): Promise<{ id: number; models: string[] }> {
    const p = PRESETS.find(x => x.id === o.preset); if (!p) throw new Error("That service isn't known.");
    const key = o.key.trim();
    if (!key && p.id !== "other" && !p.free) throw new Error("The key is missing.");
    if (/\s/.test(key) || key.length > 400) throw new Error("That doesn't look like a key.");
    const gift = () => p.free && !key ? this.all().find(x => x.preset === p.id && !x.key) : undefined;
    const reuse = (row:Ai) => {
      saved?.(row.id,false);
      return { id:row.id, models:[row.model] };
    };
    const existing = gift();
    if (existing) return reuse(existing);
    const a: Ai = { id: 0, preset: p.id, name: (o.name?.trim() || p.name).slice(0, 40), url: p.id === "other" ? await publicUrl(o.url ?? "", this.look) : p.url, model: "", key, ok: 1, why: "" };
    const models = await this.models(a), model = o.model && models.includes(o.model) ? o.model : best(p.id, models);
    // A second device can finish adding this keyless service during discovery.
    // Check and insert synchronously. Keyed profiles remain independent.
    const arrived = gift();
    if (arrived) return reuse(arrived);
    // The connection and its original receipt must either both survive or
    // both roll back. No transaction spans service discovery.
    this.db.exec("savepoint add_connection");
    try {
      const id = Number(this.db.prepare(`insert into ais(id,preset,name,url,model,key)
        select max(coalesce((select max(id) from ais),0),
                   coalesce((select cast(v as integer) from kv where k='ais:retired-through'),0))+1,
               ?,?,?,?,?`).run(a.preset, a.name, a.url, model, key).lastInsertRowid);
      saved?.(id,true);
      this.db.exec("release add_connection");
      return { id, models };
    } catch (error) {
      this.db.exec("rollback to add_connection; release add_connection");
      throw error;
    }
  }
  async models(a: Ai): Promise<string[]> {
    if (a.preset === "elevenlabs") { await this.voices(a); return ["eleven_flash_v2_5", "eleven_multilingual_v2"]; }
    const r = await this.fetcher(`${a.url}/models`, { headers: this.headers(a), signal: AbortSignal.timeout(20_000), redirect: "error" }).catch(() => { throw new Error(`${a.name} can't be reached.`); });
    if (!r.ok) throw new Error(plainWhy(a.name, r.status, await r.text().catch(() => "")));
    const j = await r.json().catch(() => null) as any, rows = Array.isArray(j) ? j : j?.data ?? j?.models ?? [];
    const ids = [...new Set((rows as any[]).filter(m => !PRESETS.find(p => p.id === a.preset)?.free || a.key || m?.isFree === true && (m?.supported_parameters ?? []).includes("tools")).filter(m => !m?.type || /^(?:model|chat|language)$/.test(m.type)).map(m => String(m?.id ?? m?.name ?? "").replace(/^models\//, "")).filter(Boolean))].filter(m => !NOT_CHAT.test(m));
    if (!ids.length) throw new Error(`${a.name} lists no models for this key.`);
    return ids.sort();
  }
  // Only the latest text request for a particular model can change its
  // availability. Other conversations still receive their own outcomes.
  private latest = new Map<number, symbol>();
  private observe(a: Ai) {
    const same = () => this.get(a.id)?.model === a.model;
    if (!same()) return () => false;
    const token = Symbol();
    this.latest.set(a.id, token);
    return () => this.latest.get(a.id) === token && same();
  }
  set(id: number, v: { model?: string; name?: string }) {
    const a = this.get(id);
    if (!a) throw new Error("That AI is gone.");
    const model = (v.model ?? a.model).slice(0, 200);
    const name = (v.name?.trim() || a.name).slice(0, 40);
    if (model === a.model) {
      // Renaming or saving again is not evidence of a working connection.
      if (name !== a.name) {
        this.db.prepare("update ais set name=? where id=?").run(name,id);
        this.edits.delete(id);
      }
      return;
    }
    this.db.prepare("update ais set model=?, name=?, ok=1, why='' where id=?").run(model,name,id);
    this.edits.delete(id);
    this.latest.delete(id); // Also invalidate an edit away and back.
  }
  remove(id: number) {
    this.edits.delete(id);
    this.latest.delete(id);
    if (this.db.prepare("delete from ais where id=?").run(id).changes) this.epoch = randomUUID();
    for (const r of ROLES) if (Number(kvGet(this.db, `ai:${r}`)) === id) kvSet(this.db, `ai:${r}`, ""); this.db.prepare("update agents set ai=null, session_id=null where ai=?").run(id);
    if ((this.db.prepare("pragma table_info(agents)").all() as any[]).some(c => c.name === "session_by")) this.db.prepare("update agents set session_by=-1 where session_by=?").run(id); } // the next one that is added may get this number, and it can't read what this one had

  mark(a: Ai, why: string) {
    const ok = why ? 0 : 1, reason = redact(why).slice(0, 200);
    if (this.db.prepare("update ais set ok=?, why=? where id=? and model=? and (ok<>? or why<>?)")
      .run(ok, reason, a.id, a.model, ok, reason).changes) this.edits.delete(a.id);
  }
  startTest(a: Ai) {
    const current = this.observe(a);
    const response = this.text(a, [{role:"user",content:"Say hello in three words."}],
      {maxTokens:300,totalMs:30_000}, current);
    return {current,response};
  }
  async chat(a: Ai, messages: ChatMsg[], o: ChatOpts = {}): Promise<ChatOut> {
    if (hasPicture(messages)) {
      // An instruction or question can depend on what the photo shows.
      // Neither this request nor a later one may silently lose the image.
      try { return await openrouterChat(messages, { ...o, model: a.model, at: { url: a.url, headers: this.headers(a), name: a.name, preset: a.preset, fetcher: this.fetcher } }); }
      catch (e: any) {
        if (o.signal?.aborted || e?.partial || ![400, 404, 413, 415, 422].includes(e?.status)) throw e;
        throw new PhotoRejected(e.status);
      }
    }
    return this.text(a, messages, o, this.observe(a));
  }
  private async text(a: Ai, messages: ChatMsg[], o: ChatOpts, current: () => boolean): Promise<ChatOut> {
    try {
      const r = await openrouterChat(messages, { ...o, model: a.model, at: {
        url: a.url, headers: this.headers(a), name: a.name, preset: a.preset, fetcher: this.fetcher
      } });
      const usable = r.calls?.length ? !!o.tools?.length : !!r.text.trim();
      if (!a.ok && usable && !r.stopped && !r.cut && current()) this.mark(a, "");
      return r;
    } catch (e: any) {
      if (o.signal?.aborted || !e?.status) throw e;
      const why = plainWhy(a.name, e.status, e.message);
      if (e.status !== 429 && current()) this.mark(a, why);
      throw Object.assign(new Error(why), { partial: e.partial });
    }
  }
  /** The voices one of his AIs can speak with. */
  async voices(a: Ai): Promise<{ id: string; name: string }[]> {
    if (a.preset === "openai") return ["alloy", "ash", "ballad", "cedar", "coral", "echo", "fable", "marin", "nova", "onyx", "sage", "shimmer", "verse"].map(v => ({ id: v, name: v[0]!.toUpperCase() + v.slice(1) }));
    if (a.preset !== "elevenlabs") return [];
    const r = await this.fetcher(`${a.url}/voices`, { headers: this.headers(a), signal: AbortSignal.timeout(20_000), redirect: "error" }).catch(() => { throw new Error("ElevenLabs can't be reached."); });
    if (!r.ok) throw new Error(plainWhy(a.name, r.status, await r.text().catch(() => "")));
    return ((await r.json() as any).voices ?? []).map((v: any) => ({ id: String(v.voice_id), name: String(v.name).slice(0, 60) })).filter((v: any) => /^[\w-]{4,64}$/.test(v.id));
  }
  /** One sentence as 24 kHz mono samples (16 bit), spoken by one of his AIs. It costs him what that service charges. */
  async speak(a: Ai, voice: string, text: string, signal?: AbortSignal): Promise<Buffer> {
    if (!/^[\w-]{2,64}$/.test(voice)) throw new Error("That voice isn't known.");
    const o = { method: "POST", headers: this.headers(a), signal: AbortSignal.any([AbortSignal.timeout(20_000), ...(signal ? [signal] : [])]), redirect: "error" as const };
    const r = a.preset === "openai" ? await this.fetcher(`${a.url}/audio/speech`, { ...o, body: JSON.stringify({ model: "gpt-4o-mini-tts", voice, input: text, response_format: "pcm" }) })
      : a.preset === "elevenlabs" ? await this.fetcher(`${a.url}/text-to-speech/${voice}?output_format=pcm_24000`, { ...o, body: JSON.stringify({ text, model_id: /^eleven_/.test(a.model) ? a.model : "eleven_flash_v2_5" }) }) : null;
    if (!r) throw new Error(`${a.name} has no voices.`);
    if (!r.ok) {
      const why = plainWhy(a.name, r.status, await r.text().catch(() => ""));
      // A voice has its own model and limits. Only a voice-only service
      // uses playback as the health check for the entire connection.
      if (a.preset === "elevenlabs") this.mark(a, why);
      throw new Error(why);
    }
    return Buffer.from(await r.arrayBuffer());
  }
  /** What an agent's process needs to run on this AI, in place of the usual sign-in. */
  env(a: Ai): Record<string, string> {
    const base = PRESETS.find(p => p.id === a.preset)?.agents; if (!base) throw new Error(`${a.name} can't run agents.`);
    return { ...(a.preset === "anthropic" ? { ANTHROPIC_API_KEY: a.key } : { ANTHROPIC_BASE_URL: base, ANTHROPIC_AUTH_TOKEN: a.key, ANTHROPIC_API_KEY: "" }), ANTHROPIC_MODEL: a.model, ANTHROPIC_SMALL_FAST_MODEL: a.model, ANTHROPIC_DEFAULT_HAIKU_MODEL: a.model, ANTHROPIC_DEFAULT_SONNET_MODEL: a.model, ANTHROPIC_DEFAULT_OPUS_MODEL: a.model, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" };
  }
}
/** Models that make pictures, sound or vectors, or check text. */
const NOT_CHAT = /embed|whisper|tts|audio|realtime|dall-?e|image|imagen|veo|sora|moderation|guard|rerank|transcri|babbage|davinci|aqa|-ocr|lyria|flux|stable-diffusion/i;
/** A sensible first pick: something current and quick. He can change it. */
function best(preset: string, models: string[]): string {
  const want: Record<string, RegExp[]> = { kilo: [/^kilo-auto\/free$/, /:free$/], anthropic: [/^claude-sonnet/, /^claude/], openai: [/^gpt-[5-9][\d.]*-mini$/, /^gpt-[5-9]/, /^gpt-4\.1-mini$/, /^gpt/], gemini: [/^gemini-[\d.]+-flash$/, /^gemini.*flash/], openrouter: [/^anthropic\/claude-sonnet/, /^google\/gemini.*flash/], groq: [/^openai\/gpt-oss-120b$/, /llama.*70b/], xai: [/^grok.*fast/, /^grok/], deepseek: [/chat$/, /flash/], mistral: [/^mistral-medium-latest$/, /large-latest$/], moonshot: [/^kimi-k/], zai: [/^glm-[\d.]+$/], minimax: [/^MiniMax-M/i] };
  // The newest of a family sorts last.
  for (const re of want[preset] ?? []) { const m = models.filter(x => re.test(x)).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1); if (m) return m; }
  return models[0]!;
}
