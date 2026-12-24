// Tact is what Wingman stands on: who the owner is, their rules and lessons, what they asked for and have not got, and the
// jobs their other AIs left. This is the wire to it: the owner's account at tactmcp.com, over MCP. brain/core.ts decides
// what goes through it. Runs and lessons are also kept in the brain's own database, so an outage never stops work that
// is under way. Everything is redacted first.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { scan } from "./firewall.js";
import { redactPrivate } from "./redact.js";
import type { DB } from "./db.js";

export const TACT_ENDPOINT = process.env.TACT_MCP_URL || "https://www.tactmcp.com/mcp";
export interface TactRun { run?: string; brief?: string; rules?: string[]; plan?: string[]; skipped?: string }

export interface TactMemory { id: string; kind: string; text: string; scope: string; source?: string; created_at?: string }
export interface TactAsk { id: string; ask: string; project?: string; since?: string; asked?: number; needs?: string }
export interface TactOwed { id: string; what: string; why?: string; how?: string }
export interface TactJob { name: string; goal: string; project?: string; saved_at: string }
export interface TactUsage { plan?: string; used: number; limit: number; remaining: number; resets_at?: string; unlimited?: boolean }
/** Everything Tact holds that Wingman shows or works from. A part Tact did not answer keeps what it was. */
export interface TactState { at: number; memories: TactMemory[]; open: TactAsk[]; waiting: TactAsk[]; owed: TactOwed[]; jobs: TactJob[]; usage?: TactUsage; /** Tact's own words when the month is used up. */ limited?: string }
export const NO_STATE: TactState = { at: 0, memories: [], open: [], waiting: [], owed: [], jobs: [] };
/** The parts of start's answer a job is run by. */
export interface TactBrief { run?: string; limited?: string; usage?: TactUsage; goal?: string; asks?: string[]; /** Tact's ids for them, in the same order. */ ids?: string[]; rules: string[]; lessons: string[]; facts: string[]; skills: { title: string; steps: string[]; check?: string }[]; plan: string[]; guard: string[]; done: string[]; handoff?: { from: string; goal: string; where?: string; remaining: string[] } }

const clean = (s: string) => redactPrivate(s,false).slice(0, 290);
const safe = (j: string | null): any[] => { try { return JSON.parse(j ?? "[]") ?? []; } catch { return []; } };

interface Remembered { text: string; scope?: string; created_at?: string }
/** Tact's memories as one page about him. Machine notes ("Key number: …") and anything that reads like an attack stay out. */
export function profileText(p: { rules: Remembered[]; likes: Remembered[]; brand: Remembered[]; facts: Remembered[]; open: { ask: string; project?: string; asked?: number }[]; waiting: { ask: string; needs?: string; project?: string }[] }): string {
  const one = (s: unknown, n: number) => redactPrivate(String(s ?? ""), false).replace(/\s+/g, " ").trim().slice(0, n), fine = (s: string) => !!s && !/^Key number:/i.test(s) && !scan(s).flagged;
  const everywhere = (m: Remembered) => !m.scope || /^(?:global|wingman|wingman-ai)$/.test(m.scope), newest = (a: Remembered, b: Remembered) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""));
  const lines = (list: Remembered[], n: number) => { const seen = new Set<string>(); return list.sort((a, b) => Number(everywhere(b)) - Number(everywhere(a)) || newest(a, b)).map(m => ({ t: one(m.text, 220), s: everywhere(m) ? "" : ` (${m.scope})` })).filter(x => fine(x.t) && !seen.has(x.t.toLowerCase()) && !!seen.add(x.t.toLowerCase())).slice(0, n).map(x => `- ${x.t}${x.s}`); };
  const count = new Map<string, number>(); for (const x of [...p.open, ...p.waiting, ...p.rules.map(r => ({ project: r.scope })), ...p.likes.map(r => ({ project: r.scope }))]) if (x.project && !/^(?:global)$/.test(x.project)) count.set(x.project, (count.get(x.project) ?? 0) + 1);
  const projects = [...count].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k]) => k);
  const part = (h: string, l: string[]) => l.length ? `${h}\n${l.join("\n")}` : "";
  return [projects.length ? `What they work on: ${projects.join(", ")}.` : "", part("About them:", [...lines(p.facts, 8), ...lines(p.brand, 4)]), part("Their rules:", lines(p.rules, 12)), part("How they like things:", lines(p.likes, 14)),
    part("Still open for them (most asked first):", [...p.open].sort((a, b) => (b.asked ?? 1) - (a.asked ?? 1)).map(a => one(a.ask, 160) + (a.project ? ` (${a.project})` : "")).filter(fine).slice(0, 8).map(t => `- ${t}`)),
    part("Waiting for something from them:", p.waiting.map(a => `${one(a.needs || a.ask, 160)}${a.project ? ` (${a.project})` : ""}`).filter(fine).slice(0, 5).map(t => `- ${t}`))].filter(Boolean).join("\n").slice(0, 6000);
}

/** The same name every AI uses for it, so rules and unfinished work meet: a repository goes by its own name. */
export const projectName = (s = "wingman") => s.split("/").at(-1)!.toLowerCase().replace(/[^a-z0-9-_.]/g, "-").replace(/^[^a-z0-9]+/, "").slice(0, 59) || "wingman";

export class Tact {
  private client: Client | null = null;
  private connecting: Promise<Client | null> | null = null;
  constructor(private url = TACT_ENDPOINT, private tokenFn: () => string | undefined = () => process.env.TACT_MCP_TOKEN, public optIn = process.env.WINGMAN_TACT_LOG !== "0", private db?: DB) {}
  /** The hosted Tact is used only when the brain holds a key or a sign-in for it. */
  get remote() { return !!this.url && !!this.token; }

  // ---------- built-in Tact: runs and lessons in the brain's own database ----------
  private localStart(request: string, project: string, kind: string): TactRun {
    if (!this.db) return { skipped: "no database" };
    const id = Number(this.db.prepare("insert into tact_runs(ts,request,project,kind) values(?,?,?,?)").run(Date.now(), redactPrivate(request,false).slice(0, 2000), project, kind).lastInsertRowid);
    const rules = this.lessons(request, project, 5);
    return { run: `local:${id}`, rules, brief: rules.length ? `Lessons from earlier runs:\n- ${rules.join("\n- ")}` : undefined };
  }
  /** Past problems with their fixes and approaches that worked, ranked by word overlap with the request. */
  lessons(request: string, project = "", n = 5): string[] {
    if (!this.db) return [];
    const words = new Set(request.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []);
    const rows = this.db.prepare("select project, request, problems, worked from tact_runs where done_ts is not null and kind!='lesson' and (project=? or project='wingman') order by id desc limit 400").all(project) as any[];
    const out: { s: string; score: number }[] = [];
    for (const r of rows) {
      const overlap = (String(r.request).toLowerCase().match(/[a-z0-9]{4,}/g) ?? []).filter(w => words.has(w)).length + (r.project === project ? 1 : 0);
      for (const p of safe(r.problems)) if (p.fix) out.push({ s: `When ${p.what}: ${p.fix}`, score: overlap + 2 });
      else if (p.what) out.push({ s: `Watch out: ${p.what}`, score: overlap });
      for (const w of safe(r.worked)) out.push({ s: `Worked before: ${w}`, score: overlap });
    }
    const recent = this.db.prepare("select summary from tact_runs where kind='lesson' and summary is not null order by id desc limit 40").all();
    for (const r of recent) {
      const text = String(r.summary);
      const hits = (text.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []).filter(w => words.has(w)).length;
      out.push({ s: "Owner correction: " + text, score: 100 + hits });
    }
    const seen = new Set<string>();
    return out.filter(x => x.score > 0).sort((a, b) => b.score - a.score).map(x => x.s).filter(s => !seen.has(s) && !!seen.add(s)).slice(0, n);
  }
  stats() { return this.db ? this.db.prepare("select count(*) runs, sum(done_ts is not null) done, sum(outcome='done') succeeded from tact_runs where kind!='lesson'").get() as any : { runs: 0, done: 0, succeeded: 0 }; }
  private get token() { return this.tokenFn(); }
  /** Drop the connection so the next call uses a new token (after sign-in or refresh). */
  reset() { this.client?.close().catch(() => {}); this.client = null; this.connecting = null; }
  get enabled() { return this.remote; }
  mcpConfig() { return this.remote ? { type: "http" as const, url: this.url, headers: this.token ? { authorization: `Bearer ${this.token}` } : undefined } : null; }

  private async connect(): Promise<Client | null> {
    if (!this.remote || !this.url) return null;
    if (this.client) return this.client;
    this.connecting ??= (async () => {
      try {
        const c = new Client({ name: "wingman", version: "0.1.0" });
        await c.connect(new StreamableHTTPClientTransport(new URL(this.url!), { requestInit: { headers: this.token ? { authorization: `Bearer ${this.token}` } : {} } }));
        this.client = c; return c;
      } catch (e: any) { this.lastError = redactPrivate(String(e.message ?? e),false).slice(0, 200); this.connecting = null; return null; }
    })();
    return this.connecting;
  }

  lastError = "";
  /** Connect and list tools: proves the URL and token work. */
  async ping(): Promise<{ ok: boolean; tools: number; error?: string }> {
    if (!this.remote) return this.db ? { ok: true, tools: 0 } : { ok: false, tools: 0, error: "TACT_MCP_URL is not set" };
    const c = await this.connect();
    if (!c) return { ok: false, tools: 0, error: this.lastError || "could not connect" };
    try { return { ok: true, tools: (await c.listTools()).tools.length }; } catch (e: any) { this.client = null; this.connecting = null; return { ok: false, tools: 0, error: e.message }; }
  }

  private parse(res: any): any { const t = res?.content?.find((c: any) => c.type === "text")?.text; try { return JSON.parse(t); } catch { return { text: t }; } }

  async start(request: string, project = "wingman", kind = "general"): Promise<TactRun> {
    const local = this.localStart(request, project, kind);
    if (!this.remote || !this.optIn) return local;
    // Never hold a voice command hostage to a slow remote MCP handshake.
    const remote = this.hosted(request, project, kind, local);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<TactRun>(resolve => {
      timer = setTimeout(() => {
        resolve(local);
        // A late reply may already have opened a hosted run. Close only its
        // remote half, leaving the local outcome to the actual command.
        void remote.then(async late => {
          const id = late.run?.split("|")[1];
          if (id) await this.finish(id, {outcome:"abandoned", summary:"The local run continued without the delayed brief."});
        }).catch(() => {});
      }, 3500).unref();
    });
    try { return await Promise.race([remote, timeout]); }
    finally { clearTimeout(timer); }
  }

  /** Start a run in the background. `now` is what the brain itself knows, at once; `full` follows and is only for finish(). */
  begin(request: string, project = "wingman", kind = "general", hosted = true): { now: TactRun; full: Promise<TactRun> } {
    const now = this.localStart(request, project, kind);
    return { now, full: hosted && this.remote && this.optIn ? new Promise<void>(r => setImmediate(r)).then(() => this.hosted(request, project, kind, now)) : Promise.resolve(now) };
  }
  /** One call the owner asked for by name. Without a tool: what there is to call. */
  async ask(name?: string, args: Record<string, unknown> = {}): Promise<string> {
    const c = await this.connect();
    if (!c) return this.lastError ? `Could not connect: ${this.lastError}` : "Not connected. The owner signs in under Settings, Connections.";
    if (!name) return (await c.listTools()).tools.map(t => `${t.name}: ${String(t.description ?? "").slice(0, 160)} ${JSON.stringify(t.inputSchema?.properties ?? {}).slice(0, 400)}`).join("\n");
    const r: any = await c.callTool({ name, arguments: args });
    return (r?.content ?? []).filter((x: any) => x.type === "text").map((x: any) => x.text).join("\n").slice(0, 12_000) || "No answer.";
  }

  // ---------- the parts brain/core.ts is built from ----------
  private busyUntil = 0;
  get waits() { return this.busyUntil > Date.now(); }
  private async call(name: string, args: Record<string, unknown> = {}, timeout = 20_000): Promise<any> {
    if (this.busyUntil > Date.now()) throw new Error("Tact is busy. Try again in a minute.");
    const c = await this.connect(); if (!c) throw new Error(this.lastError || "Tact is not signed in");
    let res: any; try { res = await c.callTool({ name, arguments: args }, undefined, { timeout }); } catch (e: any) {
      const m = String(e.message ?? e), wait = m.match(/"retry_after_seconds":\s*(\d+)/);
      // Small plans have a limit for each minute: everything waits it out instead of asking again and again.
      if (e.code === 429 || /rate_limited/.test(m)) { this.busyUntil = Date.now() + Math.min(120, Number(wait?.[1] ?? 60)) * 1000; throw new Error("Tact is busy. Try again in a minute."); }
      throw new Error(m.match(/"message":\s*"([^"]+)"/)?.[1] ?? m);
    }
    const r = this.parse(res);
    // Anything but a plain yes is a failure: an error read as an empty answer would empty the owner's memory here.
    if (res.isError || r?.ok !== true) throw new Error(String(r?.error?.message ?? r?.error ?? r?.text ?? "Tact refused").slice(0, 300));
    return r;
  }
  /** Reads all of it. `was` fills in for whatever did not answer; null when nothing did. */
  async read(was: TactState = NO_STATE): Promise<{ state: TactState; whole: boolean } | null> {
    const get = async <T>(f: () => Promise<T>): Promise<T | undefined> => { try { return await f(); } catch (e: any) { this.lastError = redactPrivate(String(e.message ?? e), false).slice(0, 200); return undefined; } };
    const memories = async () => { const all: TactMemory[] = []; for (let offset = 0; offset < 1000;) { const r = await this.call("recall", { limit: 50, offset }); all.push(...(r.memories ?? [])); if (r.next_offset == null) break; offset = r.next_offset; } return all; };
    // A name nobody uses: the answer lists the saved jobs without opening one.
    const [mem, asks, owed, jobs] = await Promise.all([get(memories), get(() => this.call("open_asks")), get(() => this.call("waiting_on_user")), get(() => this.call("load_checkpoint", { name: "wingman-list" }))]);
    if (!mem && !asks && !owed && !jobs) return null;
    const ask = (x: any): TactAsk => ({ id: String(x.id), ask: String(x.ask ?? ""), project: x.project, since: x.since, asked: x.asked, needs: x.needs });
    return { whole: !!mem, state: { ...was, at: Date.now(), memories: mem ?? was.memories, open: asks ? (asks.still_open ?? []).map(ask) : was.open, waiting: asks ? (asks.waiting_on_user ?? []).map(ask) : was.waiting,
      owed: owed ? (owed.open ?? []).map((o: any) => ({ id: String(o.id), what: String(o.what ?? ""), why: o.why, how: o.how })) : was.owed, jobs: jobs ? (jobs.available ?? []) : was.jobs } };
  }
  /** Keeps one thing for every AI the owner uses. `said`: in the owner's own words; else an agent worked it out. */
  async remember(text: string, o: { kind: string; scope?: string; said?: boolean }): Promise<{ id?: string; saved: boolean; note?: string; replaced: string[] }> {
    const r = await this.call("remember", { text: clean(text), kind: o.kind, scope: o.scope ?? "global", ...(o.said ? { source: "user", confirmed: true } : { source: "agent" }) });
    return { id: r.id, saved: !!r.saved, note: r.saved ? undefined : r.next, replaced: (r.superseded ?? []).map((x: any) => String(x.id)) };
  }
  forget(id: string) { return this.call("forget", { id }); }
  settle(id: string, state: "done" | "dropped" | "open", proof: string) { return this.call("open_asks", { updates: [{ id, state, proof: clean(proof) }] }); }
  owed(id: string, action: "done" | "snooze" | "stop", said: string) { return this.call("waiting_on_user", { action, id, said: clean(said) }); }
  job(name: string) { return this.call("load_checkpoint", { name }); }
  saveJob(o: { name: string; project?: string; goal: string; done?: string[]; next?: string[]; files?: string[]; notes?: string }) { return this.call("save_checkpoint", { ...o, goal: clean(o.goal), ...(o.done ? { done: o.done.map(clean) } : {}), ...(o.notes ? { notes: clean(o.notes) } : {}) }); }
  setup(connectors: { name: string; description?: string }[]) { return this.call("setup", { client: "wingman", connectors }); }
  /** Opens a job in Tact and brings back what it should be run by. */
  async open(request: string, o: { project?: string; depth?: "quick" | "auto"; kind?: string } = {}): Promise<TactBrief> {
    const r = await this.call("start", { request: redactPrivate(request, false).slice(0, 11_000), client: "wingman", project: projectName(o.project), depth: o.depth ?? "quick", ...(o.kind ? { kind: o.kind } : {}) }, 30_000);
    const lines = (v: any, n: number): string[] => (Array.isArray(v) ? v : []).map(x => typeof x === "string" ? x : String(x?.do ?? x?.text ?? x?.ask ?? x?.what ?? "")).map(x => x.replace(/\s+/g, " ").trim().slice(0, 400)).filter(x => x && !scan(x).flagged).slice(0, n);
    const k = r.know ?? {}, h = r.handoff, usage = r.usage as TactUsage | undefined;
    return { run: r.run, usage, limited: r.status === "limited" ? String(r.upgrade?.message ?? "") : undefined, goal: r.contract?.real_goal, asks: lines(r.contract?.jobs, 20), ids: (r.asks?.this_message?.ids ?? []).map(String).filter((x: string) => /^[a-z0-9]{4,20}$/.test(x)), rules: [...lines(k.rules, 14), ...lines(k.preferences, 10), ...lines(k.permissions, 6)], lessons: [...lines(k.traps, 5), ...lines(k.lessons, 8)], facts: [...lines(k.facts, 8), ...lines(k.brand, 6), ...lines(k.stack, 6)],
      skills: (r.use?.skills ?? []).slice(0, 3).map((x: any) => ({ title: String(x.title ?? x.id).slice(0, 120), steps: lines(x.steps, 10), check: typeof x.check === "string" ? x.check.slice(0, 200) : undefined })), plan: lines(r.plan?.steps, 10), guard: lines(r.guard, 8), done: lines(r.done_when, 8),
      handoff: h ? { from: String(h.from).slice(0, 40), goal: String(h.goal).slice(0, 300), where: h.where_it_stopped ? String(h.where_it_stopped).slice(0, 300) : undefined, remaining: lines(h.remaining, 5) } : undefined };
  }

  private async hosted(request: string, project = "wingman", kind = "general", local: TactRun): Promise<TactRun> {
    const c = this.remote ? await this.connect() : null;
    if (!c) return local;
    try {
      const r = this.parse(await c.callTool({ name: "start", arguments: { request: redactPrivate(request,false).slice(0, 1990), client: "wingman", project: projectName(project), kind: kind === "grow" ? "improve" : kind, depth: "quick" } }));
      return { run: r.run ? `${local.run ?? ""}|${r.run}` : local.run, brief: [r.brief, local.brief].filter(Boolean).join("\n\n") || undefined, rules: [...(local.rules ?? []), ...(r.know?.rules ?? []), ...(r.know?.preferences ?? []), ...(r.know?.lessons ?? [])], plan: r.plan?.steps?.map((s: any) => s.do) };
    } catch (e: any) { return local; }
  }

  async finish(run: string | undefined, f: { outcome: "done" | "partial" | "failed" | "abandoned"; summary: string; proof?: string; problems?: { what: string; cause?: string; fix?: string }[]; worked?: string[]; user_feedback?: string[]; metrics?: { name: string; before: number; after: number }[]; asks?: { n?: number; id?: string; state: "done" | "waiting" | "dropped"; proof?: string }[] }) {
    if (!run || !this.optIn) return;
    const [localRun, remoteRun] = run.startsWith("local:") ? run.split("|") : [undefined, run];
    if (localRun && this.db) this.db.prepare("update tact_runs set outcome=?, summary=?, proof=?, problems=?, worked=?, done_ts=? where id=?").run(f.outcome, clean(f.summary), f.proof ? clean(f.proof) : null,
      JSON.stringify((f.problems ?? []).slice(0, 5).map(p => ({ what: clean(p.what), cause: p.cause && clean(p.cause), fix: p.fix && clean(p.fix) }))), JSON.stringify((f.worked ?? []).slice(0, 6).map(clean)), Date.now(), Number(localRun.slice(6)));
    if (!remoteRun) return;
    run = remoteRun;
    const c = this.remote ? await this.connect() : null;
    if (!c) return;
    await c.callTool({ name: "finish", arguments: {
      run, outcome: f.outcome, summary: clean(f.summary).slice(0, 399),
      evidence: f.proof ? { proof: clean(f.proof), tests: "none" } : undefined,
      problems: f.problems?.slice(0, 5).map(p => ({ what: clean(p.what).slice(0, 199), cause: p.cause && clean(p.cause).slice(0, 199), fix: p.fix && clean(p.fix).slice(0, 199) })),
      worked: f.worked?.slice(0, 6).map(w => clean(w).slice(0, 199)), user_feedback: f.user_feedback?.slice(0, 5).map(clean), metrics: f.metrics, asks: f.asks?.map(a => ({ ...a, proof: a.proof && clean(a.proof) })), tools_used: ["wingman"],
    } }).catch(() => {});
  }

  /** "Tact's plan was wrong" → logged as a Tact improvement lesson. */
  async lesson(text: string) {
    if (this.db) this.db.prepare("insert into tact_runs(ts,request,project,kind,outcome,summary,problems,done_ts) values(?,?,?,?,?,?,?,?)").run(Date.now(), "owner correction", "wingman", "lesson", "done", clean(text), JSON.stringify([{ what: "the owner corrected Wingman", fix: clean(text) }]), Date.now());
    if (!this.optIn) return;
    const c = this.remote ? await this.connect() : null;
    if (!c) return;
    await c.callTool({ name: "remember", arguments: { text: clean(`Wingman lesson: ${text}`), kind: "lesson", scope: "wingman", source: "user" } }).catch(() => {});
  }
}
