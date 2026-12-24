// The small, fast model that drives the screen, on the Claude plan the owner already has. Same way in as everything
// else (Claude Code through the Agent SDK), but bare: no tools, no thinking, one short prompt, and a process that is
// already running when the owner speaks. The conversation is wiped after every step, so nothing read on one screen
// can speak up on the next, and a step costs one short reply: about half a second.
import { query, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentEnv } from "../core/agent-env.js";
import type { ChatMsg, ChatOut, Provider } from "../core/models.js";

export const SMALL_MODEL = () => process.env.WINGMAN_SMALL_MODEL ?? "claude-sonnet-5-6";
export interface FastEvents { limited?: (provider: Provider, until: number) => void; used?: (model: string, input: number, output: number) => void; log?: (s: string) => void }
type Wait = { onDelta: (t: string) => void; resolve: (o: ChatOut) => void; reject: (e: Error) => void; t0: number; first: number; text: string; stopped?: boolean };

/** One running process that answers one question at a time and forgets it. */
class Lane {
  private queue: SDKUserMessage[] = []; private wake?: () => void;
  private q: ReturnType<typeof query> | null = null;
  private now: Wait | null = null;
  /** Replies still to come for "/clear", which nobody waits for. */
  private wiping = 0;
  readonly born = Date.now();
  asked = 0; error = "";
  constructor(private system: string, private provider: Provider, private on: FastEvents) { this.open(); }
  get alive() { return !!this.q; }
  get free() { return !!this.q && !this.now; }
  private async *input(): AsyncGenerator<SDKUserMessage> { while (true) { while (this.queue.length) yield this.queue.shift()!; await new Promise<void>(r => (this.wake = r)); } }
  private push(content: string | any[]) { this.queue.push({ type: "user", message: { role: "user", content }, parent_tool_use_id: null } as SDKUserMessage); this.wake?.(); }
  private open() {
    const cwd = join(tmpdir(), "wingman-fast"); mkdirSync(cwd, { recursive: true });
    this.q = query({ prompt: this.input(), options: { model: SMALL_MODEL(), systemPrompt: this.system, cwd, tools: [], settingSources: [], mcpServers: {}, strictMcpConfig: true, includePartialMessages: true, persistSession: false, thinking: { type: "disabled" },
      env: { ...agentEnv(this.provider), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" } } });
    (async () => {
      try { for await (const m of this.q!) this.see(m); } catch (e: any) { this.error = String(e?.message ?? e); }
      finally { this.q = null; const w = this.now; this.now = null; w?.reject(new Error(this.error || "the fast model's process ended")); }
    })();
  }
  private see(m: any) {
    if (m.type === "rate_limit_event" && m.rate_limit_info?.status === "rejected") this.on.limited?.(this.provider, m.rate_limit_info.resetsAt ? Number(m.rate_limit_info.resetsAt) * 1000 : Date.now() + 3_600_000);
    const w = this.now;
    if (m.type === "stream_event" && w && !this.wiping) {
      const d = m.event?.delta;
      if (d?.type === "text_delta") { w.first ||= performance.now() - w.t0; w.text += d.text; if (!w.stopped) w.onDelta(d.text); }
    }
    if (m.type !== "result") return;
    if (this.wiping) { this.wiping--; return; }
    if (!w) return;
    this.now = null;
    const u = m.usage ?? {}, input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), output = u.output_tokens ?? 0;
    this.on.used?.(SMALL_MODEL(), input, output);
    this.wiping++; this.push("/clear");
    if (m.is_error) return w.reject(Object.assign(new Error(String(m.errors?.join("; ") || m.result || m.subtype).slice(0, 200)), { rateLimited: m.api_error_status === 429 }));
    w.resolve({ text: w.text, input, output, model: SMALL_MODEL(), ms: performance.now() - w.t0, firstTokenMs: w.first, ...(w.stopped ? { stopped: true } : {}) });
  }
  ask(asked: string | any[], onDelta: (t: string) => void, stop?: AbortSignal, signal?: AbortSignal, limitMs = 20_000): Promise<ChatOut> {
    this.asked++;
    const text = typeof asked === "string" ? asked : asked.map(p => p.type === "text" ? p.text : "").join("\n");
    const content = typeof asked === "string" ? asked : asked.map(p => p.type === "image" ? { type: "image", source: { type: "base64", media_type: p.mime, data: p.data } } : p);
    return new Promise((resolve, reject) => {
      const w: Wait = { onDelta, t0: performance.now(), first: 0, text: "", resolve: o => { done(); resolve(o); }, reject: e => { done(); reject(e); } };
      // The caller has its answer: it goes on at once, and the rest of the reply runs out in the background.
      const enough = () => { w.stopped = true; done(); resolve({ text: w.text, input: Math.ceil(text.length / 4), output: Math.ceil(w.text.length / 4), model: SMALL_MODEL(), ms: performance.now() - w.t0, firstTokenMs: w.first, stopped: true }); };
      const cancel = () => { w.stopped = true; done(); reject(new Error("aborted")); void this.q?.interrupt().catch(() => {}); };
      const late = setTimeout(() => { done(); this.close(); reject(new Error("the fast model took too long")); }, limitMs);
      const done = () => { clearTimeout(late); stop?.removeEventListener("abort", enough); signal?.removeEventListener("abort", cancel); };
      if (signal?.aborted) return cancel();
      stop?.addEventListener("abort", enough, { once: true }); signal?.addEventListener("abort", cancel, { once: true });
      this.now = w; this.push(content);
    });
  }
  close() { const q = this.q; this.q = null; try { q?.close(); } catch { /* already gone */ } }
}

const MAX_ASKED = 150, MAX_AGE = 3 * 3600_000;
/** Two processes kept warm: while one winds down after a reply, the next step goes to the other. */
export class FastClaude {
  private lanes: Lane[] = [];
  constructor(private system: string, private provider: () => Provider | null, private on: FastEvents = {}, private size = 2, private limitMs = 20_000) {}
  warm() {
    const p = this.provider();
    if (!p) return;
    this.lanes = this.lanes.filter(l => { if (l.alive && !(l.free && (l.asked > MAX_ASKED || Date.now() - l.born > MAX_AGE))) return true; l.close(); return false; });
    while (this.lanes.length < this.size) this.lanes.push(new Lane(this.system, p, this.on));
  }
  async chat(messages: ChatMsg[], onDelta: (t: string) => void, stop?: AbortSignal, signal?: AbortSignal): Promise<ChatOut> {
    const provider = this.provider();
    if (!provider) throw new Error("no Claude sign-in for the fast model");
    // The system text is fixed when the process starts. Anything else a caller puts there travels with the question.
    const said = messages.filter(m => !(m.role === "system" && m.content === this.system)), seen = said.flatMap(m => Array.isArray(m.content) ? m.content.filter(p => p.type === "image") : []);
    const words = said.map(m => typeof m.content === "string" ? m.content : m.content.filter(p => p.type === "text").map(p => p.text).join("\n")).join("\n\n"), text = seen.length ? [...seen, { type: "text", text: words }] : words;
    this.warm();
    const lane = this.lanes.find(l => l.free) ?? (() => { const l = new Lane(this.system, provider, this.on); this.lanes.push(l); return l; })();
    try { return await lane.ask(text, onDelta, stop, signal, this.limitMs); }
    finally { if (this.lanes.length > this.size) { const spare = this.lanes.find(l => l.free); if (spare) { spare.close(); this.lanes = this.lanes.filter(l => l !== spare); } } }
  }
  close() { for (const l of this.lanes.splice(0)) l.close(); }
}
