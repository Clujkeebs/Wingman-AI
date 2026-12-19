// Tact built in: every task and every project day calls Tact start/finish over MCP, and runs,
// outcomes, errors and corrections flow back. Opt-in logging; everything is redacted first.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { redact } from "./redact.js";

export interface TactRun { run?: string; brief?: string; rules?: string[]; plan?: string[]; skipped?: string }

export class Tact {
  private client: Client | null = null;
  private connecting: Promise<Client | null> | null = null;
  constructor(private url = process.env.TACT_MCP_URL, private tokenFn: () => string | undefined = () => process.env.TACT_MCP_TOKEN, public optIn = process.env.WINGMAN_TACT_LOG !== "0") {}
  private get token() { return this.tokenFn(); }
  /** Drop the connection so the next call uses a new token (after sign-in or refresh). */
  reset() { this.client?.close().catch(() => {}); this.client = null; this.connecting = null; }
  get enabled() { return !!this.url; }
  mcpConfig() { return this.url ? { type: "http" as const, url: this.url, headers: this.token ? { authorization: `Bearer ${this.token}` } : undefined } : null; }

  private async connect(): Promise<Client | null> {
    if (!this.url) return null;
    if (this.client) return this.client;
    this.connecting ??= (async () => {
      try {
        const c = new Client({ name: "wingman", version: "0.1.0" });
        await c.connect(new StreamableHTTPClientTransport(new URL(this.url!), { requestInit: { headers: this.token ? { authorization: `Bearer ${this.token}` } : {} } }));
        this.client = c; return c;
      } catch (e: any) { this.lastError = redact(String(e.message ?? e)).slice(0, 200); this.connecting = null; return null; }
    })();
    return this.connecting;
  }

  lastError = "";
  /** Connect and list tools: proves the URL and token work. */
  async ping(): Promise<{ ok: boolean; tools: number; error?: string }> {
    if (!this.url) return { ok: false, tools: 0, error: "TACT_MCP_URL is not set" };
    const c = await this.connect();
    if (!c) return { ok: false, tools: 0, error: this.lastError || "could not connect" };
    try { return { ok: true, tools: (await c.listTools()).tools.length }; } catch (e: any) { this.client = null; this.connecting = null; return { ok: false, tools: 0, error: e.message }; }
  }

  private parse(res: any): any { const t = res?.content?.find((c: any) => c.type === "text")?.text; try { return JSON.parse(t); } catch { return { text: t }; } }

  async start(request: string, project = "wingman", kind = "general"): Promise<TactRun> {
    const c = await this.connect();
    if (!c) return { skipped: "tact not configured" };
    try {
      const r = this.parse(await c.callTool({ name: "start", arguments: { request: redact(request).slice(0, 1990), client: "wingman", project: project.toLowerCase().replace(/[^a-z0-9-_.]/g, "-").slice(0, 59) || "wingman", kind, depth: "quick" } }));
      return { run: r.run, brief: r.brief, rules: r.know?.rules, plan: r.plan?.steps?.map((s: any) => s.do) };
    } catch (e: any) { return { skipped: e.message }; }
  }

  async finish(run: string | undefined, f: { outcome: "done" | "partial" | "failed" | "abandoned"; summary: string; proof?: string; problems?: { what: string; cause?: string; fix?: string }[]; worked?: string[]; user_feedback?: string[]; metrics?: { name: string; before: number; after: number }[] }) {
    if (!run || !this.optIn) return;
    const c = await this.connect();
    if (!c) return;
    const clean = (s: string) => redact(s).slice(0, 290);
    await c.callTool({ name: "finish", arguments: {
      run, outcome: f.outcome, summary: clean(f.summary).slice(0, 399),
      evidence: f.proof ? { proof: clean(f.proof), tests: "none" } : undefined,
      problems: f.problems?.slice(0, 5).map(p => ({ what: clean(p.what).slice(0, 199), cause: p.cause && clean(p.cause).slice(0, 199), fix: p.fix && clean(p.fix).slice(0, 199) })),
      worked: f.worked?.slice(0, 6).map(w => clean(w).slice(0, 199)), user_feedback: f.user_feedback?.slice(0, 5).map(clean), metrics: f.metrics, tools_used: ["wingman"],
    } }).catch(() => {});
  }

  /** "Tact's plan was wrong" → logged as a Tact improvement lesson. */
  async lesson(text: string) {
    const c = await this.connect();
    if (!c || !this.optIn) return;
    await c.callTool({ name: "remember", arguments: { text: clean(`Wingman lesson: ${text}`), kind: "lesson", project: "wingman" } }).catch(() => {});
  }
}
const clean = (s: string) => redact(s).slice(0, 290);
