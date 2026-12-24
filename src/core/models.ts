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

export type Provider = "claude-plan" | "anthropic-api" | "codex" | "openrouter";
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
    };
  }
  /** Why a provider is off, in words the owner can act on. */
  why(provider: Provider): string {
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

export interface ChatMsg { role: "system" | "user" | "assistant"; content: string | any[] }
export interface ChatOut { text: string; input: number; output: number; model: string; ms: number; firstTokenMs: number }

/** OpenRouter chat completions with streaming; onDelta gets text as it arrives (actions run as they stream). */
export async function openrouterChat(messages: ChatMsg[], opts: { model?: string; maxTokens?: number; onDelta?: (t: string) => void; signal?: AbortSignal } = {}): Promise<ChatOut> {
  const model = opts.model ?? FAST_MODEL();
  const t0 = performance.now();
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST", signal: opts.signal ?? AbortSignal.timeout(30_000),
    headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "content-type": "application/json", "x-title": "Wingman" },
    body: JSON.stringify({ model, messages, stream: true, max_tokens: opts.maxTokens ?? 400, usage: { include: true } }),
  });
  if (r.status === 429) throw Object.assign(new Error("openrouter rate limited"), { rateLimited: true });
  if (!r.ok || !r.body) throw new Error(`openrouter ${r.status}: ${(await r.text()).slice(0, 200)}`);
  let text = "", buf = "", input = 0, output = 0, first = 0;
  const dec = new TextDecoder();
  for await (const chunk of r.body as any) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") continue;
      try {
        const j = JSON.parse(data);
        const d = j.choices?.[0]?.delta?.content;
        if (d) { if (!first) first = performance.now() - t0; text += d; opts.onDelta?.(d); }
        if (j.usage) { input = j.usage.prompt_tokens ?? 0; output = j.usage.completion_tokens ?? 0; }
      } catch { /* keep-alive comments */ }
    }
  }
  return { text, input, output, model, ms: performance.now() - t0, firstTokenMs: first };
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
