// Usage meter + model selection. Protects the Claude plan limits (shared with interactive Claude Code):
//   claude-plan   Agent SDK signed in with the plan: planning and hard reasoning only
//   openrouter    cheap fast model: per-tap screen loop, quick answers, summaries
//   codex         Codex CLI signed in with a ChatGPT plan: failover for reasoning
//   anthropic-api plan's monthly API credits (ANTHROPIC_API_KEY from the linked Console org): overflow
// A daily token cap on claude-plan (WINGMAN_CLAUDE_DAILY_TOKENS) and any rate-limit rejection switch
// reasoning work down the chain automatically until the window resets.
import { spawn } from "node:child_process";
import { DB } from "./db.js";
import { agentEnv } from "./agent-env.js";

export type Provider = "claude-plan" | "anthropic-api" | "codex" | "openrouter" | "own";
export type Need = "reason" | "fast";

const today = () => new Date().toISOString().slice(0, 10);

export class UsageMeter {
  subscription = false;
  // No cap by default: the plan reports its own limits (rate_limit_event) and those switch providers. A cap is opt-in.
  constructor(private db: DB, public caps: { claudeDailyTokens: number } = { claudeDailyTokens: Number(process.env.WINGMAN_CLAUDE_DAILY_TOKENS ?? Infinity) }) {}
  record(provider: Provider, model: string, input: number, output: number) {
    this.db.prepare("insert into usage(day,provider,model,input,output,requests) values(?,?,?,?,?,1) on conflict(day,provider,model) do update set input=input+excluded.input, output=output+excluded.output, requests=requests+1").run(today(), provider, model, input, output);
  }
  markLimited(provider: Provider, untilMs: number) { this.db.prepare("insert into kv(k,v) values(?,?) on conflict(k) do update set v=excluded.v").run(`limited:${provider}`, String(untilMs)); }
  limited(provider: Provider): boolean { const v = (this.db.prepare("select v from kv where k=?").get(`limited:${provider}`) as any)?.v; return !!v && Number(v) > Date.now(); }
  tokensToday(provider: Provider): number { return Number((this.db.prepare("select coalesce(sum(input+output),0) t from usage where day=? and provider=?").get(today(), provider) as any).t); }
  today() { return this.db.prepare("select provider, model, input, output, requests from usage where day=?").all(today()); }
  available(): Record<Provider, boolean> {
    return {
      "claude-plan": !!(process.env.CLAUDE_CODE_OAUTH_TOKEN || process.env.WINGMAN_CLAUDE_LOGIN) && !this.limited("claude-plan") && this.tokensToday("claude-plan") < this.caps.claudeDailyTokens,
      "anthropic-api": !!process.env.ANTHROPIC_API_KEY && !this.limited("anthropic-api"),
      codex: this.subscription || (process.env.WINGMAN_CODEX === "1" && !this.limited("codex")),
      openrouter: !!process.env.OPENROUTER_API_KEY && !this.limited("openrouter"),
      own: false, // chosen by name, never by this order
    };
  }
  /** Why a provider is off, in words the owner can act on. */
  why(provider: Provider): string {
    if (process.env.WINGMAN_GUEST) return "no AI is connected yet. Add one in Wingman under Settings, Your AIs";
    if (provider === "claude-plan") {
      if (!(process.env.CLAUDE_CODE_OAUTH_TOKEN || process.env.WINGMAN_CLAUDE_LOGIN)) return "Claude isn't signed in on the brain (CLAUDE_CODE_OAUTH_TOKEN is not set)";
      if (this.limited("claude-plan")) { const v = Number((this.db.prepare("select v from kv where k=?").get("limited:claude-plan") as any)?.v); return `Claude hit its plan limit; it resets around ${new Date(v).toISOString().slice(11, 16)} UTC`; }
      if (this.tokensToday("claude-plan") >= this.caps.claudeDailyTokens) return `Claude reached the daily cap set in WINGMAN_CLAUDE_DAILY_TOKENS (${this.caps.claudeDailyTokens})`;
    }
    return `${provider} is not set up`;
  }
  /** Ordered providers for a need; the first available wins. */
  choose(need: Need): Provider[] {
    if (this.subscription) return ["codex"]; // never replay an attempted action on another provider
    const a = this.available();
    const order: Provider[] = need === "reason" ? ["claude-plan", "codex", "anthropic-api", "openrouter"] : ["openrouter", "anthropic-api", "claude-plan"];
    return order.filter(p => a[p]);
  }
}

export const FAST_MODEL = () => process.env.WINGMAN_FAST_MODEL ?? "google/gemini-3.5-flash-lite";
export const FAST_FALLBACK = () => process.env.WINGMAN_FAST_FALLBACK ?? "deepseek/deepseek-v4.1-flash";

export interface ChatMsg { role: "system" | "user" | "assistant" | "tool"; content: string | any[]; tool_calls?: any[]; tool_call_id?: string }
export interface ChatOut { text: string; input: number; output: number; model: string; ms: number; firstTokenMs: number;
  /** The connection broke or ran out of time after text had arrived: this is what came, and its last line may be half. */
  cut?: boolean;
  /** What it wants done, when it was given tools. */
  calls?: { id: string; name: string; args: string }[];
  /** The caller had what it needed and ended the reply early. */
  stopped?: boolean }

/** Small screen steps need no long thinking, and hidden thinking can use up the whole reply. */
const thinking = (model: string) => /deepseek/.test(model) ? { effort: "none" } : /flash-lite/.test(model) ? { effort: "minimal" } : undefined;

export interface ChatOpts { model?: string; maxTokens?: number; onDelta?: (t: string) => void; signal?: AbortSignal;
  /** End the reply here without an error, for example once an action changed the screen. */
  stop?: AbortSignal;
  /** Time limits in ms: to the first text, and for the whole reply. */
  firstMs?: number; totalMs?: number; quick?: boolean;
  /** Another service that speaks the same format: one of the owner's own AIs. */
  at?: { url: string; headers: Record<string, string>; name: string; preset: string; fetcher?: typeof fetch };
  tools?: { name: string; description: string; schema: object }[] }

/** A dropped stream can still contain valid JSON for the beginning of a plan. */
export class IncompleteReply extends Error {
  constructor() { super("The model reply was incomplete. Check the task before trying again."); }
}

type ToolCall = NonNullable<ChatOut["calls"]>[number];
function appendProposal(calls: ToolCall[], part: any) {
  // Some services omit the index when sending a whole call.
  const index = part?.index ?? calls.length;
  if (!part || !Number.isSafeInteger(index) || index < 0 || index > calls.length) throw new IncompleteReply();
  const x = calls[index] ??= { id: "", name: "", args: "" };
  const id = part.id, name = part.function?.name, args = part.function?.arguments;
  if (id) {
    if (typeof id !== "string" || x.id && x.id !== id) throw new IncompleteReply();
    x.id = id;
  }
  if (name) {
    if (typeof name !== "string" || x.name && x.name !== name) throw new IncompleteReply();
    x.name = name;
  }
  if (args != null) x.args += typeof args === "string" ? args : JSON.stringify(args);
}

function validateProposals(calls: ToolCall[]) {
  // Check the whole envelope before returning even its first call. Each tool
  // still needs its own schema, permission check and success receipt.
  const ids = new Set<string>();
  for (const [index, call] of calls.entries()) {
    call.id ||= "call_" + index;
    if (!call.name.trim() || ids.has(call.id)) throw new IncompleteReply();
    ids.add(call.id);
    let args: unknown;
    try { args = JSON.parse(call.args || "{}"); } catch { throw new IncompleteReply(); }
    if (!args || typeof args !== "object" || Array.isArray(args)) throw new IncompleteReply();
  }
}

/** Wingman writes a picture as { type: "image", mime, data }. These services want an address. */
export const hasPicture = (messages: ChatMsg[]) => messages.some(m => Array.isArray(m.content) && m.content.some(p => p.type === "image"));
export const withoutPictures = (messages: ChatMsg[]): ChatMsg[] => messages.map(m => Array.isArray(m.content) ? { ...m, content: m.content.filter(p => p.type === "text").map(p => p.text).join("\n") } : m);
const asUrls = (messages: ChatMsg[]): ChatMsg[] => messages.map(m => Array.isArray(m.content) ? { ...m, content: m.content.map(p => p.type === "image" ? { type: "image_url", image_url: { url: `data:${p.mime};base64,${p.data}` } } : p) } : m);
export async function openrouterChat(messages: ChatMsg[], opts: ChatOpts = {}): Promise<ChatOut> {
  const model = opts.model ?? FAST_MODEL();
  const t0 = performance.now();
  let text = "", buf = "", input = 0, output = 0, first = 0;
  const calls: ToolCall[] = [], at = opts.at, who = at?.name ?? "openrouter";
  const late = new AbortController(), timeout = () => late.abort(new Error(`${who} took too long`));
  const total = setTimeout(timeout, opts.totalMs ?? 30_000), wait = opts.firstMs ? setTimeout(timeout, opts.firstMs) : undefined;
  const signal = AbortSignal.any([late.signal, ...(opts.signal ? [opts.signal] : []), ...(opts.stop ? [opts.stop] : [])]);
  const sofar = (more: Partial<ChatOut> = {}): ChatOut => ({ text, input, output, model, ms: performance.now() - t0, firstTokenMs: first, ...(calls.length && !more.cut && !more.stopped ? { calls } : {}), ...more });
  // A reply that ends early never reports its usage, so estimate it.
  const partial = (more: Partial<ChatOut>) => sofar({ input: input || Math.ceil(JSON.stringify(withoutPictures(messages)).length / 4) + (hasPicture(messages) ? 1300 : 0), output: output || Math.ceil(text.length / 4), ...more });
  // A custom transport may ignore abort, and one chunk can contain several
  // tool or text events. Stop our wait and guard every delivery independently.
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const receive = async () => {
    const router = !at || at.preset === "openrouter", max = opts.maxTokens ?? 400;
    const r = await (at?.fetcher ?? fetch)(`${at?.url ?? "https://openrouter.ai/api/v1"}/chat/completions`, {
      method: "POST", signal, ...(at ? { redirect: "error" as const } : {}),
      headers: at?.headers ?? { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json", "x-title": "Wingman" },
      body: JSON.stringify({ model, messages: asUrls(messages), stream: true, ...(at?.preset === "openai" ? { max_completion_tokens: Math.max(max, 2000) } : { max_tokens: max }), ...(router ? { usage: { include: true } } : at?.preset === "mistral" ? {} : { stream_options: { include_usage: true } }), ...(opts.quick && router ? { reasoning: thinking(model) } : {}),
        ...(opts.tools?.length ? { tools: opts.tools.map(t => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } })) } : {}) }),
    });
    if (signal.aborted) {
      void r.body?.cancel().catch(() => {});
      signal.throwIfAborted();
    }
    reader = r.body?.getReader();
    if (r.status === 429) throw Object.assign(new Error(`${who} rate limited`), { rateLimited: true, status: 429 });
    const dec = new TextDecoder("utf-8", { fatal: r.ok });
    if (!r.ok || !reader) {
      let message = "";
      while (reader && message.length < 200) {
        const next = await reader.read();
        signal.throwIfAborted();
        if (next.done) break;
        message += dec.decode(next.value, { stream: true });
      }
      throw Object.assign(new Error(`${who} ${r.status}: ${message.slice(0, 200)}`), { status: r.status || 502 });
    }
    // A transport close or a usage record by itself is not a finish event.
    // Accept the explicit finish reason also from services that omit [DONE].
    let done = false, finish = "", fragment = "";
    while (!done) {
      const next = await reader.read();
      signal.throwIfAborted();
      try { buf += next.done ? dec.decode() + "\n" : dec.decode(next.value, { stream: true }); }
      catch { throw new IncompleteReply(); }
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line && fragment) throw new IncompleteReply();
        if (!line.startsWith("data:")) continue;
        const data = fragment + line.slice(5).trim();
        if (!data) continue;
        if (data === "[DONE]") { done = true; break; }
        let j: any;
        try { j = JSON.parse(data); fragment = ""; }
        catch { fragment = data + "\n"; continue; } // A data field can span lines within an event.
        if (!j || j.error) throw new IncompleteReply();
        if (j.choices == null ? !j.usage : !Array.isArray(j.choices) || j.choices.length > 1) throw new IncompleteReply();
        const choice = j.choices?.[0], delta = choice?.delta, d = delta?.content, parts = delta?.tool_calls ?? [];
        if (choice?.error || (choice?.index ?? 0) !== 0) throw new IncompleteReply();
        if ((d != null && typeof d !== "string") || !Array.isArray(parts)) throw new IncompleteReply();
        if (finish && (d || parts.length)) throw new IncompleteReply();
        const reason = choice?.finish_reason;
        if (reason) {
          if (reason !== "stop" && reason !== "tool_calls" || finish && finish !== reason) throw new IncompleteReply();
          finish = reason;
        }
        for (const c of parts) { appendProposal(calls, c); clearTimeout(wait); }
        if (d && !opts.stop?.aborted) { if (!first) { first = performance.now() - t0; clearTimeout(wait); } text += d; opts.onDelta?.(d); signal.throwIfAborted(); }
        if (j.usage) { input = j.usage.prompt_tokens ?? 0; output = j.usage.completion_tokens ?? 0; }
      }
      if (next.done) break;
    }
    if (fragment || (!done && !finish && (text || calls.length))) throw new IncompleteReply();
    if (!calls.length && (finish === "tool_calls" || at && !text.trim())) throw new IncompleteReply();
    validateProposals(calls);
    return sofar();
  };
  let abort!: () => void;
  const interrupted = new Promise<never>((_, reject) => { abort = () => reject(signal.reason); });
  try {
    signal.throwIfAborted();
    signal.addEventListener("abort", abort, { once: true });
    return await Promise.race([receive(), interrupted]);
  } catch (e: any) {
    if (opts.signal?.aborted) throw e;
    if (opts.stop?.aborted) return partial({ stopped: true });
    const why = late.signal.aborted ? late.signal.reason : e;
    throw text ? Object.assign(why, { partial: partial({ cut: true }) }) : why;
  } finally {
    signal.removeEventListener("abort", abort);
    clearTimeout(total);
    clearTimeout(wait);
    if (reader) {
      // Never let an unresponsive transport hold up cancellation or cleanup.
      void reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }
}

/** One turn of the screen loop. Its lines run as they arrive, so the second model is asked only when the first
 *  one said nothing at all: asking again after that would do the same steps twice. */
export async function fastChat(messages: ChatMsg[], opts: ChatOpts & { onUse?: (o: ChatOut) => void } = {}): Promise<ChatOut> {
  const ask = async (model: string): Promise<ChatOut> => {
    try { return await openrouterChat(messages, { maxTokens: 200, firstMs: 6000, totalMs: 15_000, quick: true, ...opts, model }); }
    catch (e: any) { if (e?.partial && !opts.signal?.aborted) return e.partial; throw e; }
  };
  const first = opts.model ?? FAST_MODEL();
  try {
    const out = await ask(first);
    opts.onUse?.(out);
    if (out.text.trim() || out.stopped || first === FAST_FALLBACK()) return out;
  } catch (e) { if (opts.signal?.aborted || e instanceof IncompleteReply || first === FAST_FALLBACK()) throw e; }
  const out = await ask(FAST_FALLBACK());
  opts.onUse?.(out);
  return out;
}

/** Codex CLI failover: `codex exec` signed in with a ChatGPT plan. */
export function codexExec(prompt: string, timeoutMs = 300_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.env.CODEX_BIN ?? "codex", ["exec", "--skip-git-repo-check", "--sandbox", "read-only", prompt], { env: agentEnv("codex"), stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    const t = setTimeout(() => p.kill("SIGTERM"), timeoutMs);
    p.stdout.on("data", d => (out += d)); p.stderr.on("data", d => (err += d));
    p.on("error", reject);
    p.on("close", code => { clearTimeout(t); code === 0 ? resolve(out.trim()) : reject(Object.assign(new Error(`codex exited ${code}: ${err.slice(-300)}`), { rateLimited: /rate|limit|quota/i.test(err) })); });
  });
}
