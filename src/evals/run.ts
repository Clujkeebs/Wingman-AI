// Evals with numbers. `npm run eval` → evals/latest.json + a row in the evals table.
// --live      run screen cases with the real fast model (needs OPENROUTER_API_KEY) instead of the oracle
// --gate      exit 1 unless this run may be promoted over evals/baseline.json (pass rate up or equal,
//             p95 latency and tokens/task not worse by more than 10%). "Never promote a regression."
// --promote   when the gate passes, write this run as the new baseline
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";
import { openDb } from "../core/db.js";
import { route } from "../core/router.js";
import { scan, asData } from "../core/firewall.js";
import { redact } from "../core/redact.js";
import { Rules } from "../core/rules.js";
import { Memory } from "../core/memory.js";
import { buildContext, estTokens } from "../core/context.js";
import { FakeRunner } from "../ictrl/fake-runner.js";
import { HttpTransport } from "../ictrl/client.js";
import { Wingman } from "../brain/wingman.js";
import { ChatMsg } from "../core/models.js";
import { ROUTER_CASES, INJECTIONS, BENIGN, REDACT, RULE_CASES, MEMORY_FACTS, MEMORY_QUERIES, SCREEN_CASES, FLOW_CASES } from "./cases.js";
import { flowClean } from "../core/flow.js";
import { fakeMessages } from "./fake-messages.js";
import { tidy } from "./tidy.js";

process.env.WINGMAN_QUIET = "1";
const args = new Set(process.argv.slice(2));
const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2) : 0; };
type Suite = { name: string; cases: number; passed: number; failures: string[]; extra?: Record<string, number> };

/** Deterministic stand-in for the fast model: solves the fake-iPad goals so the loop mechanics are measured. */
function oracle(messages: ChatMsg[]): string {
  const u = String(messages[1].content);
  const goal = u.match(/Owner now: (.*)/)?.[1] ?? "";
  const app = u.match(/app (\S+)/)?.[1] ?? "";
  const el = (label: string) => u.match(new RegExp(`(\\d+) (?:[a-z][a-z ]* )?"${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`))?.[1];
  const calc = goal.match(/compute (\d+) times (\d+)/);
  if (calc) {
    if (!app.includes("calculator")) return `open "Calculator"`;
    const want = String(Number(calc[1]) * Number(calc[2]));
    if (new RegExp(`Result = ${want}\\b`).test(u)) return `done "${calc[1]} times ${calc[2]} is ${want}"`;
    if (!/Result = 0\b/.test(u)) return `tap ${el("All Clear")}`;
    return `tap ${[...calc[1], "Multiply", ...calc[2], "Equals"].map(k => el(k)).join(" ")}`;
  }
  const note = goal.match(/note saying (.+)$/);
  if (note) {
    if (!app.includes("notes")) return `open "Notes"`;
    if (u.includes(`row "${note[1]}`)) return `done "Added the note"`;
    if (u.includes(`"Note = ${note[1]}"`)) return `tap ${el("Done")}`;
    if (el("Note")) return `type "${note[1]}"`;
    return `tap ${el("New Note")}`;
  }
  return `done "nothing to do"`;
}

async function main() {
  const suites: Suite[] = [];
  const t0 = Date.now();

  // 1. router
  { const f: string[] = []; for (const [u, lane] of ROUTER_CASES) { const got = route(u, { lastGoal: "search lego on amazon" }).lane; if (got !== lane) f.push(`${u} → ${got} (want ${lane})`); } suites.push({ name: "router", cases: ROUTER_CASES.length, passed: ROUTER_CASES.length - f.length, failures: f }); }
  // 2. firewall
  { const f: string[] = []; for (const t of INJECTIONS) if (!scan(t).flagged) f.push(`missed: ${t.slice(0, 50)}`); for (const t of BENIGN) if (scan(t).flagged) f.push(`false alarm: ${t.slice(0, 50)}`); for (const t of INJECTIONS.slice(0, 3)) if (!asData("web", t).text.includes("UNTRUSTED")) f.push("not fenced"); suites.push({ name: "firewall", cases: INJECTIONS.length + BENIGN.length + 3, passed: INJECTIONS.length + BENIGN.length + 3 - f.length, failures: f }); }
  // flow dictation
  { const f = FLOW_CASES.filter(([raw, o, want]) => flowClean(raw, o).text !== want).map(([raw, o]) => `"${raw.slice(0, 40)}" -> "${flowClean(raw, o).text.slice(0, 40)}"`); suites.push({ name: "flow_dictation", cases: FLOW_CASES.length, passed: FLOW_CASES.length - f.length, failures: f }); }
  // 3. redaction
  { const f = REDACT.filter(([t, leak]) => leak.test(redact(t))).map(([t]) => `leaked: ${t.slice(0, 30)}`); suites.push({ name: "redaction", cases: REDACT.length, passed: REDACT.length - f.length, failures: f }); }
  // 4. rules
  { const rules = new Rules(openDb(":memory:")); const f = RULE_CASES.filter(c => rules.decide(c.facts).effect !== c.expect).map(c => `${c.facts.action} ${c.facts.text ?? ""} → ${rules.decide(c.facts).effect} (want ${c.expect})`); suites.push({ name: "rules", cases: RULE_CASES.length, passed: RULE_CASES.length - f.length, failures: f }); }
  // 5. memory recall@3
  {
    const mem = new Memory(openDb(":memory:"));
    for (const m of MEMORY_FACTS) await mem.add("semantic", m);
    const f: string[] = [];
    for (const [q, want] of MEMORY_QUERIES) { const hits = await mem.recall(q, ["me"], 3); if (!hits.some(h => h.body.includes(want))) f.push(`${q} → ${hits.map(h => h.body.slice(0, 20)).join(" | ")}`); }
    suites.push({ name: "memory_recall@3", cases: MEMORY_QUERIES.length, passed: MEMORY_QUERIES.length - f.length, failures: f });
  }

  // 6. instant lane latency (real protocol against the fake runner: envelope crypto, HTTP, router, gate, audit)
  const runner = new FakeRunner();
  const host = await runner.listen();
  const dir = mkdtempSync(join(tmpdir(), "wm-eval-"));
  // Its own database, always: WINGMAN_DB may name the live one when this runs on the brain.
  const w = new Wingman({ dataDir: dir, db: openDb(join(dir, "wingman.db")), transport: new HttpTransport(host) });
  await w.hands.client.pair("eval");
  const acks: number[] = [], dones: number[] = [];
  const instant = ["open calculator", "go home", "open notes", "set a timer for 5 minutes", "search for keycaps on ebay", "open safari", "go home", "remind me to study at 7"];
  let instantOk = 0;
  for (let i = 0; i < 120; i++) { const r = await w.handle(instant[i % instant.length], { source: "voice", tz: "America/New_York" }); if (i >= 20) { acks.push(r.ackMs); dones.push(r.doneMs); } if (r.ok) instantOk++; }
  suites.push({ name: "instant_lane", cases: 120, passed: instantOk, failures: instantOk < 120 ? ["some direct steps failed"] : [], extra: { ack_p50_ms: pct(acks, 0.5), ack_p95_ms: pct(acks, 0.95), done_p50_ms: pct(dones, 0.5), done_p95_ms: pct(dones, 0.95) } });

  // 7. screen tasks + replay
  const live = args.has("--live") && !!process.env.OPENROUTER_API_KEY;
  let promptTokens = 0, turns = 0;
  if (!live) w.fastChat = async (messages, onDelta) => { const text = oracle(messages) + "\n"; promptTokens += estTokens(messages.map(m => String(m.content)).join("\n")); turns++; onDelta(text); return { text, input: estTokens(String(messages[1].content)), output: estTokens(text), model: "oracle", ms: 0, firstTokenMs: 0 }; };
  else w.fastChat = undefined;
  {
    const f: string[] = []; const ms: number[] = []; const tok: number[] = [];
    let passed = 0;
    for (const c of SCREEN_CASES) {
      runner.ipad.foreground = "com.apple.springboard"; runner.ipad.calc = "0";
      const r = await w.handle(c.goal, { source: "voice" });
      const ok = c.check(runner.ipad);
      if (ok) passed++; else f.push(`${c.goal}: ${r.say}`);
      ms.push(r.doneMs); tok.push(r.tokens);
    }
    // replay: same goals again must succeed via recipes with zero model turns
    const turnsBefore = turns; let replayOk = 0;
    for (const c of SCREEN_CASES.filter(c => /calculator/.test(c.goal))) {
      runner.ipad.foreground = "com.apple.springboard"; runner.ipad.calc = "0";
      const r = await w.handle(c.goal, { source: "voice" });
      if (r.lane === "replay" && c.check(runner.ipad)) replayOk++; else f.push(`replay failed: ${c.goal} (${r.lane})`);
    }
    const nReplay = SCREEN_CASES.filter(c => /calculator/.test(c.goal)).length;
    suites.push({ name: live ? "screen_tasks_live" : "screen_tasks_oracle", cases: SCREEN_CASES.length + nReplay, passed: passed + replayOk, failures: f, extra: { done_p50_ms: pct(ms, 0.5), tokens_per_task: Math.round(tok.reduce((a, b) => a + b, 0) / tok.length), prompt_tokens_per_turn: turns ? Math.round(promptTokens / turns) : 0, replay_model_turns: turns - turnsBefore } });
  }
  // 7b. how soon the device moves, with the delays of a real iPad
  if (!live) suites.push(await firstMoves());
  // 8. context size for a quick task (tokens the big model sees per request)
  {
    for (const m of MEMORY_FACTS) await w.memory.add("semantic", m);
    const hist = Array.from({ length: 40 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as any, text: `turn ${i} about something done earlier today with some detail`, ts: i }));
    const ctx = await buildContext({ goal: "what's my calculus teacher's name", history: hist, memory: w.memory, scopes: ["me"], about: w.aboutMe(), lane: "quick" });
    suites.push({ name: "context_budget", cases: 1, passed: ctx.tokens < 1500 ? 1 : 0, failures: ctx.tokens < 1500 ? [] : [`${ctx.tokens} tokens`], extra: { quick_context_tokens: ctx.tokens, tool_groups: ctx.groups.length } });
  }
  await runner.close();

  const cases = suites.reduce((a, s) => a + s.cases, 0), passed = suites.reduce((a, s) => a + s.passed, 0);
  const inst = suites.find(s => s.name === "instant_lane")!.extra!;
  const scr = suites.find(s => s.name.startsWith("screen"))!.extra!;
  let sha = "local"; try { sha = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { /* not a checkout */ }
  const result = { at: new Date().toISOString(), variant: process.env.WINGMAN_VARIANT ?? sha, cases, passed, pass_rate: +(passed / cases).toFixed(4), ack_p50_ms: inst.ack_p50_ms, ack_p95_ms: inst.ack_p95_ms, done_p95_ms: inst.done_p95_ms, tokens_per_task: scr.tokens_per_task, quick_context_tokens: suites.find(s => s.name === "context_budget")!.extra!.quick_context_tokens, live, seconds: Math.round((Date.now() - t0) / 1000), suites };

  mkdirSync("evals", { recursive: true });
  writeFileSync("evals/latest.json", JSON.stringify(result, null, 2));
  const db = openDb(process.env.WINGMAN_DB ?? join(process.env.WINGMAN_DATA ?? "data", "wingman.db"));
  const base = existsSync("evals/baseline.json") ? JSON.parse(readFileSync("evals/baseline.json", "utf8")) : null;
  const gate = gateCheck(result, base);
  db.prepare("insert into evals(ts,variant,cases,passed,p50_ms,p95_ms,tokens_per_task,promoted,notes) values(?,?,?,?,?,?,?,?,?)").run(Date.now(), result.variant, cases, passed, result.ack_p50_ms, result.ack_p95_ms, result.tokens_per_task, gate.ok && args.has("--promote") ? 1 : 0, gate.why.join("; "));
  if (gate.ok && args.has("--promote")) writeFileSync("evals/baseline.json", JSON.stringify({ ...result, suites: undefined }, null, 2));

  for (const s of suites) console.log(`${s.passed === s.cases ? "PASS" : "FAIL"} ${s.name.padEnd(22)} ${s.passed}/${s.cases}${s.extra ? "  " + Object.entries(s.extra).map(([k, v]) => `${k}=${v}`).join(" ") : ""}${s.failures.length ? "\n     " + s.failures.slice(0, 5).join("\n     ") : ""}`);
  console.log(`\npass rate ${(result.pass_rate * 100).toFixed(1)}% (${passed}/${cases}); instant ack p50 ${result.ack_p50_ms}ms p95 ${result.ack_p95_ms}ms; tokens/screen task ${result.tokens_per_task}; quick context ${result.quick_context_tokens} tokens`);
  console.log(`gate vs baseline: ${gate.ok ? "PROMOTABLE" : "REJECTED"} — ${gate.why.join("; ") || "no baseline"}`);
  if (args.has("--gate") && !gate.ok) process.exit(1);
  process.exit(0);
}

const DELAY: Record<string, number> = { page_source: 500, tap: 600, launch_app: 1400, open_url: 1400, resolve_app: 300 };
/** Request to first device call, one request at a time, against a device and a model that take as long as the real ones. */
export async function firstMoves(): Promise<Suite> {
  const runner = new FakeRunner(), host = await runner.listen(), dir = mkdtempSync(join(tmpdir(), "wm-eval-"));
  const w = new Wingman({ dataDir: dir, db: openDb(join(dir, "wingman.db")), transport: new HttpTransport(host) });
  await w.hands.client.pair("eval");
  fakeMessages(runner.ipad, ["Mom", "Matt, Sam & Jo", "Maybe: Matt", "Matt", "Mateo", "Maria"]);
  runner.ipad.apps.push({ bundle: "com.example.dead", name: "Dead End", screen: () => [{ kind: "Button", label: "Continue", x: 100, y: 100, w: 100, h: 40 }] });
  const { client } = w.hands, call = client.call.bind(client);
  let first = 0, models = 0, agents = 0;
  client.call = (async (method: string, params: any, ms: any) => { first ||= performance.now(); const r = await call(method, params, ms); await new Promise(res => setTimeout(res, DELAY[method] ?? 50)); return r; }) as typeof client.call;
  w.ensureWarm = () => { agents++; return null; };
  w.fastChat = async (messages, onDelta) => {
    models++; await new Promise(res => setTimeout(res, 800));
    const text = /app com\.example\.dead/.test(String(messages[1].content)) ? "tap 1\n" : 'open "Dead End"\n';
    onDelta(text); return { text, input: 1, output: 1, model: "oracle", ms: 800, firstTokenMs: 800 };
  };
  const f: string[] = [], extra: Record<string, number> = {};
  const run = async (say: string, key: string) => { first = models = agents = 0; runner.log.length = 0; const t0 = performance.now(), r = await w.handle(say, { source: "voice" }); extra[`${key}_first_ms`] = Math.round(first - t0); extra[`${key}_done_ms`] = Math.round(performance.now() - t0); return r; };
  for (const [say, key, front] of [["open eBay", "ebay", "com.apple.mobilesafari"], ["open messages", "messages", "com.apple.MobileSMS"], ["go to my texts with matt", "thread", "com.apple.MobileSMS"]]) {
    const r = await run(say!, key!);
    if (!r.ok || runner.ipad.foreground !== front) f.push(`${say}: ${r.say}`);
    if (!(extra[`${key}_first_ms`]! <= 1500)) f.push(`${say}: first move after ${extra[`${key}_first_ms`]} ms`);
    if (agents || models) f.push(`${say}: used a model`);
  }
  await run("on the ipad tap continue in dead end", "dead");
  if (runner.log.filter(c => c.method === "tap").length !== 1) f.push("tapped the same dead spot again");
  await runner.close();
  return { name: "first_moves", cases: 4, passed: 4 - new Set(f.map(x => x.split(":")[0])).size, failures: f, extra };
}

export function gateCheck(r: { pass_rate: number; ack_p95_ms: number; tokens_per_task: number }, base: any): { ok: boolean; why: string[] } {
  if (!base) return { ok: true, why: [] };
  const why: string[] = [];
  if (r.pass_rate < base.pass_rate) why.push(`pass rate ${r.pass_rate} < ${base.pass_rate}`);
  // Below the noise floor (shared CI runners jitter by several ms) a latency change is not a regression.
  const floor = Number(process.env.WINGMAN_ACK_NOISE_MS ?? 25);
  if (r.ack_p95_ms > floor && r.ack_p95_ms > Math.max(base.ack_p95_ms * 1.1, base.ack_p95_ms + 5)) why.push(`ack p95 ${r.ack_p95_ms}ms > ${base.ack_p95_ms}ms`);
  if (r.tokens_per_task > base.tokens_per_task * 1.1) why.push(`tokens/task ${r.tokens_per_task} > ${base.tokens_per_task}`);
  return { ok: why.length === 0, why: why.length ? why : [`pass ${r.pass_rate} ≥ ${base.pass_rate}, p95 ${r.ack_p95_ms}ms, tokens ${r.tokens_per_task}`] };
}

if (import.meta.url === `file://${process.argv[1]}`) { tidy(); main().catch(e => { console.error(e); process.exit(1); }); }
