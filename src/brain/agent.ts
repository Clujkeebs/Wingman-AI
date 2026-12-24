// The brain: Claude Code (Agent SDK) signed in with the owner's plan, personal use only. Wingman does
// not call Claude; Claude Code calls Wingman — the iPad and Wingman's own tools are MCP servers.
//   - Instant lane: one warm streaming-input session, pre-connected, so there is no cold start.
//   - Autopilot: one session per project (resumed by id) so projects never pollute each other.
// On rate limits or the daily cap, reasoning falls over to Codex CLI / API credits / OpenRouter.
import { query, createSdkMcpServer, tool, type SDKMessage, type SDKUserMessage, type Options, type CanUseTool, type HookCallback } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { Hands } from "../hands/hands.js";
import { HAND_TOOLS } from "../hands/tools.js";
import { runTool } from "../hands/mcp.js";
import { kvGet, kvSet } from "../core/db.js";
import type { Provider } from "../core/models.js";
import { asData, scan } from "../core/firewall.js";
import { StepWatch, type OwnerStep } from "../core/steps.js";
import { agentEnv } from "../core/agent-env.js";
import { existsSync } from "node:fs";
import type { Wingman } from "./wingman.js";
import { publishSite, siteName, listSites } from "./sites.js";

export type OnStep = (t: string, kind: "tool" | "text", phase?: OwnerStep["phase"]) => void;
/** What one background run brings along: its stop signal and where its steps go. */
interface Run { signal: AbortSignal; onStep?: OnStep }

/** Whether one agent session has read content that may carry instructions. Rules then ask before it acts. */
export interface Taint { on: boolean }
/** Mark the session when a tool result (screen, web, message, file) looks like instructions. Images cannot be
 *  scanned, so any image counts. Same test as the screen loop and the ChatGPT tools; it only ever turns on. */
export function noteContent(taint: Taint, content: unknown, found: (what: { reasons: string[]; counts?: object }) => void = () => {}) {
  const mark = (what: { reasons: string[]; counts?: object }) => { if (!taint.on) found(what); taint.on = true; };
  const text: string[] = [];
  const walk = (v: any, depth = 0) => {
    if (typeof v === "string") text.push(v);
    else if (v && typeof v === "object" && depth < 12) {
      if (!Array.isArray(v) && v.type === "image") { mark({ reasons: ["image"] }); return; }
      for (const x of Object.values(v)) walk(x, depth + 1);
    }
  };
  walk(content);
  if (taint.on) return;
  const s = scan(text.join("\n"));
  if (s.flagged) mark(s);
}
/** These only echo what the agent itself wrote. */
const OWN_WORDS = /^(Write|Edit|MultiEdit|TodoWrite)$/;

/** `acted`: a tool ran, so the same request must not be replayed on another provider. */
export interface AgentResult { acted?: boolean; error?: string; text: string; sessionId: string; tokensIn: number; tokensOut: number; costUsd: number; ms: number; ok: boolean; rateLimited: boolean; model: string }

/** Build the in-process MCP servers the agent sees: hands (the iPad) and wingman (memory, autopilot, rules). */
export function buildServers(w: Wingman, scope: string, taint: Taint = w.taint, run?: Run) {
  // The owner's session outlives each request, so its tools act on the device of the request being answered.
  const onTaskDevice = <T>(fn: () => Promise<T>) => run ? w.under(run.signal, fn) : w.onDevice(scope === "me" ? w.warmDevice : undefined, fn);
  const handsServer = createSdkMcpServer({
    name: "hands", version: "0.1.0", alwaysLoad: true, // his iPad and his memory are never something to search for first
    tools: HAND_TOOLS.map(t => tool(t.name, t.description, t.shape, async (args: any) => onTaskDevice(() => runTool(w.hands, t, args, async (spec, a) => w.gateHand(spec.name, a, scope, taint))) as any)),
  });
  const txt = (text: string) => ({ content: [{ type: "text" as const, text }] });
  const wingmanServer = createSdkMcpServer({
    name: "wingman", version: "0.1.0", alwaysLoad: true,
    tools: [
      tool("recall", "Search Wingman's memory (about the owner, their apps, accounts, projects, past runs).", { query: z.string() }, async a => txt((await w.memory.recall(a.query, ["me", scope], 8)).map(m => `- (${m.layer}) ${m.body}`).join("\n") || "nothing stored")),
      tool("remember", "Store a durable fact/preference about the owner (semantic) or how to do something (procedural).", { text: z.string(), layer: z.enum(["semantic", "procedural", "episodic"]).optional() }, async a => { await w.memory.add(a.layer ?? "semantic", a.text, { scope: a.layer === "episodic" ? scope : "me" }); return txt("stored"); }),
      tool("say", "Speak a short line to the owner now (status or result). One sentence.", { text: z.string() }, async a => { w.emit({ type: "speak", text: a.text }); return txt("said"); }),
      tool("needs_you", "Add a one-line item to the owner's Needs-you list (finishable with one tap or word).", { text: z.string(), project: z.string().optional() }, async a => txt(`needs-you #${w.autopilot.report("needs", a.text, { project: a.project ?? (scope === "me" ? undefined : scope) })}`)),
      tool("screen_task", "Do a multi-step task on the iPad screen with the fast cheap screen model (not Claude). Give a concrete goal.", { goal: z.string() }, async a => {
        const task = scope === "me" ? w.warmTask : null, says = run?.onStep ? (s: string, phase?: OwnerStep["phase"]) => run.onStep!(s, "tool", phase) : task != null ? (s: string, phase?: OwnerStep["phase"]) => w.liveStep(task, s, phase) : undefined;
        const r = await onTaskDevice(() => w.screenTask(a.goal, scope, run?.signal, says, true, taint));
        return txt(`${r.ok ? "done" : "not done"}: ${r.summary} (${r.steps.length} steps)${r.final ? "\nThis is final. Stop here, tell the owner, and do not try another way." : ""}`);
      }),
      ...(scope === "me" && w.tact.remote ? [tool("ask_tact", "Tact, only when the owner names it in this request. Without a tool it lists what Tact can do; with one it calls it.", { tool: z.string().optional(), args: z.record(z.string(), z.any()).optional() }, async a => txt(asData("Tact", await w.tact.ask(a.tool, a.args).catch(e => `That failed: ${e.message}`)).text))] : []),
      tool("handoff_autopilot", "Move a big request to Autopilot (runs in the background, reports Done/Needs you).", { goal: z.string(), project: z.string().optional() }, async a => { w.enqueueAutopilot(a.goal, a.project, scope === "me" ? w.warmTask : null, undefined, taint); return txt("queued on autopilot"); }),
      tool("project_list", "List Autopilot projects with goal, number and budget.", {}, async () => txt(w.autopilot.list().map(p => `${p.slug}: ${p.goal} | ${p.metric}=${p.metric_value ?? "?"} | budget $${p.budget_usd - p.spent_usd}`).join("\n") || "none")),
      tool("project_upsert", "Create or update a project.", { slug: z.string(), name: z.string(), goal: z.string(), metric: z.string(), budget_usd: z.number().optional(), resources: z.array(z.string()).optional(), schedule: z.string().optional(), priority: z.number().optional() }, async a => {
        const known = !!w.autopilot.get(a.slug);
        if (!known && !w.mayCreateProject(scope)) return txt("Not created: the owner did not ask for a project. Do the work now, or tell them they can say \"new project Name: goal\".");
        const p = w.autopilot.upsert(a, "wingman");
        w.audit.log(scope === "me" ? "claude" : `autopilot:${scope}`, known ? "project.update" : "project.create", p.slug);
        return txt(`saved ${p.slug}`);
      }),
      tool("publish_site", "Put a website online right now, with no keys: the brain hosts it at a public URL. Give html for a one-page site, or dir for a built folder with index.html (e.g. a dist/ folder you just built). Returns the live URL. Open the URL with WebFetch to check it before you report it.", { name: z.string(), html: z.string().optional(), dir: z.string().optional() }, async a => {
        if (w.testing) { // never on top of a real page, and removed after the run
          a = { ...a, name: `test-${a.name}` };
          kvSet(w.db, "test:sites", JSON.stringify([...new Set([...JSON.parse(kvGet(w.db, "test:sites") ?? "[]"), siteName(a.name)])]));
        }
        const n = publishSite(w.dataDir, a.name, { html: a.html, dir: a.dir });
        const url = `${w.publicUrl}/s/${siteName(a.name)}/`;
        w.audit.log(scope === "me" ? "owner" : "autopilot", "site.publish", siteName(a.name), `${n} files`);
        return txt(`live at ${url} (${n} files)`);
      }),
      tool("site_list", "List the sites the brain hosts, with their URLs.", {}, async () => txt(listSites(w.dataDir).map(s => `${s}: ${w.publicUrl}/s/${s}/`).join("\n") || "none")),
      tool("project_run", "Start a project's run now, in the background. Use right after creating a project the owner asked for.", { slug: z.string() }, async a => { const id = w.runProjectNow(a.slug, scope === "me" ? w.warmTask : null); return txt(id ? `run started (background task #${id})` : `no project ${a.slug}`); }),
      tool("metric_record", "Record the current value of a project's number.", { project: z.string(), value: z.number(), note: z.string().optional() }, async a => { w.autopilot.recordMetric(a.project, a.value, a.note); return txt("recorded"); }),
      tool("report", "Report to the owner. kind=done needs proof (URL/PR/path). kind=experiment records the one change shipped for the growth loop.", { kind: z.enum(["done", "experiment"]), text: z.string(), proof: z.string().optional(), project: z.string().optional() }, async a => {
        const project = a.project ?? (scope === "me" ? undefined : scope);
        if (a.kind === "experiment" && project) w.autopilot.startExperiment(project, a.text);
        return txt(`report #${w.autopilot.report(a.kind, a.text, { project, proof: a.proof })}`);
      }),
      tool("standing_job", "Create a standing job: watch X and do Y when Z happens.", { watch_kind: z.enum(["url", "webhook", "metric"]), target: z.string(), when: z.enum(["changed", "contains", "matches", "above", "below"]), value: z.string().optional(), do: z.string(), every: z.string().optional() }, async a => {
        const id = w.jobs.addWatch({ watch: { kind: a.watch_kind, target: a.target }, when: { kind: a.when, value: a.value }, do: a.do, every: a.every }, scope === "me" ? undefined : scope);
        return txt(a.watch_kind === "webhook" ? `job ${id}; POST to ${w.publicUrl}/hooks/${id}?k=${w.hookKey(id)}` : `job ${id} watching`);
      }),
      tool("rule_propose", "Draft a rule card from the owner's words. It takes effect only after the owner approves it in the bubble.", { text: z.string(), words: z.array(z.string()).optional(), apps: z.array(z.string()).optional(), effect: z.enum(["confirm", "block", "allow"]) }, async a => txt(`proposed rule #${w.proposeRule(a.text, { words: a.words, app: a.apps }, a.effect)} — waiting for the owner's tap`)),
      tool("recent_tasks", "What Wingman did recently: each task and background run with its result and the real error when it failed. Use for 'what failed', 'what did you do', 'why didn't X work'.", { failed_only: z.boolean().optional(), limit: z.number().optional() }, async a => {
        const n = Math.min(100, a.limit ?? 30);
        const t = w.db.prepare(`select id, ts, lane, text, ok, model, error, done_ms from tasks${a.failed_only ? " where ok=0" : ""} order by id desc limit ?`).all(n) as any[];
        const q = w.db.prepare(`select id, ts, lane, status, substr(result,1,300) r from queue${a.failed_only ? " where status='failed'" : ""} order by id desc limit ?`).all(Math.min(20, n)) as any[];
        return txt(["Tasks:", ...t.map(x => `#${x.id} ${new Date(x.ts).toISOString().slice(0, 16)} [${x.lane} via ${x.model ?? "?"}] ${x.ok ? "ok" : "FAILED"} "${String(x.text).slice(0, 100)}"${x.ok ? "" : ` -> ${x.error ?? "no error saved"}`}`), "Background runs:", ...q.map(x => `#${x.id} ${x.lane} ${x.status}: ${String(x.r ?? "").replace(/\s+/g, " ")}`)].join("\n"));
      }),
      tool("rule_list", "List active rule cards.", {}, async () => txt(w.rules.list().map(r => `#${r.id} ${r.effect}: ${r.text}`).join("\n"))),
    ],
  });
  return { hands: handsServer, wingman: wingmanServer };
}

export function baseOptions(w: Wingman, scope: string, extra: Partial<Options> = {}, provider: Provider = "claude-plan", taint: Taint = w.taint, run?: Run): Options {
  const servers = buildServers(w, scope, taint, run);
  const saw: HookCallback = async input => {
    if (input.hook_event_name === "PostToolUse" && !OWN_WORDS.test(input.tool_name)) noteContent(taint, input.tool_response, f => w.markTaint(taint, input.tool_name, f));
    if (input.hook_event_name === "PostToolUseFailure") noteContent(taint, input.error, f => w.markTaint(taint, input.tool_name, f));
    return {};
  };
  const mcpServers: Options["mcpServers"] = { hands: servers.hands, wingman: servers.wingman };
  // The owner's own session does not carry Tact: its steps would come before the work he is waiting for.
  const tact = scope === "me" ? null : w.tact.mcpConfig();
  if (tact) (mcpServers as any).tact = tact;
  for (const [name, cfg] of Object.entries(w.mcpAll())) (mcpServers as any)[name] = cfg;
  const canUseTool: CanUseTool = async (name, input) => {
    const d = await w.gateTool(name, input, scope, taint);
    return d.allow ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: d.reason ?? "needs the owner" };
  };
  return {
    model: process.env.WINGMAN_CLAUDE_MODEL ?? "claude-opus-5-5",
    fallbackModel: process.env.WINGMAN_CLAUDE_FALLBACK ?? "claude-sonnet-5-5",
    cwd: w.workdir(scope),
    mcpServers,
    canUseTool,
    permissionMode: "default",
    // Never "project": a cloned repo's settings could run its own hooks here without asking.
    settingSources: process.env.WINGMAN_SEALED ? [] : ["user"],
    ...(process.env.WINGMAN_SEALED ? { disallowedTools: ["Bash", "Write", "Edit", "NotebookEdit", "Task", "Agent", "Skill"] } : {}),
    strictMcpConfig: true, // only the servers listed here, never ones the machine happens to have
    plugins: existsSync(w.skillsDir) ? [{ type: "local", path: w.skillsDir, skipMcpDiscovery: true }] : [],
    hooks: { PostToolUse: [{ hooks: [saw] }], PostToolUseFailure: [{ hooks: [saw] }] },
    includePartialMessages: true,
    env: agentEnv(provider),
    ...extra,
  };
}

/** A warm, pre-connected streaming session: new utterances are pushed into a live Claude Code process. */
export class WarmSession {
  private queue: SDKUserMessage[] = [];
  private wake: (() => void) | null = null;
  private waiting: { task?: number; device?: string; acted?: boolean; resolve: (r: AgentResult) => void; t0: number; firstMs?: number; tools?: Map<string, { name: string; at: number; ms?: number }>; onText?: (t: string) => void }[] = [];
  private q: ReturnType<typeof query> | null = null;
  sessionId = "";
  lastError = "";
  /** The owner profile this session's system prompt was built with. */
  about = "";
  started = 0;
  private retired?: () => void;
  private watch = new StepWatch(s => this.w.liveStep(this.currentTask, s.text, s.phase), n => this.w.deviceFor(this.currentDevice).hands.last?.elements.find(e => e.n === n)?.text);
  constructor(private w: Wingman, private system: () => string, readonly provider: Provider = "claude-plan") {}

  private async *input(): AsyncGenerator<SDKUserMessage> {
    while (true) {
      while (this.queue.length) yield this.queue.shift()!;
      await new Promise<void>(r => (this.wake = r));
    }
  }

  /** The session must not inherit the request that happened to start it: that one's device, task and stop signal would stick. */
  start() { if (!this.q) this.w.outside(() => this.open()); }
  private open() {
    this.started = Date.now();
    this.about = this.w.aboutMe();
    this.q = query({ prompt: this.input(), options: baseOptions(this.w, "me", { systemPrompt: { type: "preset", preset: "claude_code", append: this.system() } }, this.provider) });
    (async () => {
      try { for await (const m of this.q!) this.onMessage(m); }
      catch (e: any) { this.lastError = e.message; this.w.log("warm session ended: " + e.message); }
      finally { this.q = null; for (const p of this.waiting.splice(0)) p.resolve({ acted: p.acted, error: this.lastError || "Claude Code session ended", text: "", sessionId: this.sessionId, tokensIn: 0, tokensOut: 0, costUsd: 0, ms: 0, ok: false, rateLimited: false, model: this.provider }); this.settle(); }
    })();
  }

  private onMessage(m: SDKMessage) {
    if ((m as any).session_id) this.sessionId = (m as any).session_id;
    if (m.type === "rate_limit_event" && m.rate_limit_info.status === "rejected") this.w.meter.markLimited(this.provider, (m.rate_limit_info as any).resetsAt ? Number((m.rate_limit_info as any).resetsAt) * 1000 : Date.now() + 3_600_000);
    if (m.type === "stream_event") {
      const ev: any = (m as any).event;
      if (ev?.type === "content_block_delta" && ev.delta?.type === "text_delta") this.waiting[0]?.onText?.(ev.delta.text);
      if (ev?.type === "content_block_delta" && this.waiting[0]) this.waiting[0].firstMs ??= Date.now() - this.waiting[0].t0;
    }
    if (this.watch.see(m) && this.waiting[0]) this.waiting[0].acted = true;
    this.clock(m);
    if (m.type === "system" && (m as any).subtype === "init") this.w.sessionMcp = ((m as any).mcp_servers ?? []).map((x: any) => ({ name: x.name, status: x.status }));
    if (m.type === "result") {
      const p = this.waiting.shift();
      const u: any = (m as any).usage ?? {};
      const r: AgentResult = { acted: p?.acted, text: (m as any).result ?? "", sessionId: m.session_id, tokensIn: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), tokensOut: u.output_tokens ?? 0, costUsd: (m as any).total_cost_usd ?? 0, ms: p ? Date.now() - p.t0 : 0, ok: !(m as any).is_error, error: errText(m), rateLimited: (m as any).api_error_status === 429, model: this.provider };
      this.w.meter.record(this.provider, process.env.WINGMAN_CLAUDE_MODEL ?? "claude", r.tokensIn, r.tokensOut);
      if (p) this.w.audit.log("claude", "timing", p.task == null ? undefined : `task ${p.task}`, `first token ${p.firstMs ?? "-"} ms; total ${r.ms} ms${[...p.tools?.values() ?? []].map(t => `; ${t.name} at ${t.at} for ${t.ms ?? "-"}`).join("")}`.slice(0, 1000));
      p?.resolve(r);
      this.settle();
    }
  }
  /** When each tool of the request started and how long it took. Names and numbers only, for the log. */
  private clock(m: any) {
    const p = this.waiting[0];
    if (!p || !Array.isArray(m.message?.content)) return;
    for (const b of m.message.content) {
      if (b?.type === "tool_use") (p.tools ??= new Map()).set(b.id, { name: b.name, at: Date.now() - p.t0 });
      const t = b?.type === "tool_result" ? p.tools?.get(b.tool_use_id) : undefined;
      if (t) t.ms ??= Date.now() - p.t0 - t.at;
    }
  }

  get currentTask() { return this.waiting[0]?.task; }
  get currentDevice() { return this.waiting[0]?.device; }
  get busy() { return this.waiting.length > 0; }
  /** Take no new work, let the answers in progress finish, then close. */
  retire(done: () => void) { this.retired = done; this.settle(); }
  private settle() { if (this.retired && !this.busy) { const done = this.retired; this.retired = undefined; this.close(); done(); } }

  ask(text: string, onText?: (t: string) => void, task?: number, device?: string): Promise<AgentResult> {
    this.start();
    return new Promise(resolve => {
      this.waiting.push({ task, device, resolve, t0: Date.now(), onText });
      this.queue.push({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null } as SDKUserMessage);
      this.wake?.();
    });
  }

  async interrupt() { await this.q?.interrupt().catch(() => {}); }
  close() { this.q?.close(); this.q = null; }
  get alive() { return !!this.q; }
}

/** One-shot run in a project's own session (resumed), for Autopilot. */
export async function runProject(w: Wingman, scope: string, prompt: string, resume: string | null, signal: AbortSignal, maxTurns = 40, onStep?: OnStep, provider: Provider = w.claudeProvider(), taint: Taint = { on: false }): Promise<AgentResult> {
  const t0 = Date.now();
  const ac = new AbortController();
  signal.addEventListener("abort", () => ac.abort());
  const q = query({ prompt, options: baseOptions(w, scope, { resume: resume ?? undefined, abortController: ac, maxTurns, systemPrompt: { type: "preset", preset: "claude_code", append: w.aboutMe() + `\nYou are running UNATTENDED on Autopilot for project "${scope}". Anything that would need the owner becomes a needs_you item; keep going with the rest.` } }, provider, taint, { signal, onStep }) });
  const watch = new StepWatch(s => onStep?.(s.text, "tool", s.phase), n => w.hands.last?.elements.find(e => e.n === n)?.text);
  let res: AgentResult = { text: "", sessionId: resume ?? "", tokensIn: 0, tokensOut: 0, costUsd: 0, ms: 0, ok: false, rateLimited: false, model: provider };
  let acted = false;
  try {
    for await (const m of q) {
      acted = watch.see(m) || acted;
      if (m.type === "assistant") for (const b of (m as any).message?.content ?? []) if (b?.type === "text" && b.text?.trim()) onStep?.(b.text.trim(), "text");
      if (m.type === "rate_limit_event" && m.rate_limit_info.status === "rejected") { res.rateLimited = true; w.meter.markLimited(provider, Date.now() + 3_600_000); }
      if (m.type === "result") {
        const u: any = (m as any).usage ?? {};
        res = { text: (m as any).result ?? "", sessionId: m.session_id, tokensIn: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), tokensOut: u.output_tokens ?? 0, costUsd: (m as any).total_cost_usd ?? 0, ms: Date.now() - t0, ok: !(m as any).is_error, error: errText(m), rateLimited: res.rateLimited || (m as any).api_error_status === 429, model: provider };
        w.meter.record(provider, "autopilot", res.tokensIn, res.tokensOut);
      }
    }
  } catch (e: any) {
    if (!acted) throw e;
    if (!res.ok) res = { ...res, ok: false, error: String(e?.message ?? e).slice(0, 300) };
  }
  return { ...res, acted };
}

/** The error text of a failed result message, for logs and the owner. */
function errText(m: any): string | undefined {
  if (!m?.is_error) return undefined;
  const e = Array.isArray(m.errors) && m.errors.length ? m.errors.join("; ") : (m.result || m.subtype || "error");
  return String(e).slice(0, 300);
}
