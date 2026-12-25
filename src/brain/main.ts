// Entry point: the always-on brain (Railway). Boots the orchestrator, HTTP/WS server, Telegram,
// the scheduler heartbeat and a warm Claude session so the first request has no cold start.
import { mkdirSync } from "node:fs";
import { connectorInfo } from "./connectors.js";
import { kvGet, kvSet } from "../core/db.js";
import { redactPrivate } from "../core/redact.js";
import { transcribeProvider, localAsr } from "./transcribe.js";
import { speechEnabled, warmSpeech } from "./speech.js";
import { Wingman } from "./wingman.js";
import { startServer } from "./server.js";
import { startTelegram } from "./telegram.js";
import { startPush } from "./push.js";
import { lockDown, People } from "./people.js";
import { rehearse } from "./apart.js";

/** The 7 projects an old build seeded from config/projects.json. Removed once; projects now exist
 *  only when the owner creates them. */
export const SEEDED = ["school", "kestrel", "tact-mcp", "halflight-store", "squishy-supply-house", "tcg-speed-shipper", "pokerly-trainer"];
export function unseedProjects(w: Wingman): number {
  if (w.db.prepare("select 1 from kv where k='migr:unseed-projects'").get()) return 0;
  const q = SEEDED.map(() => "?").join(",");
  const n = w.db.prepare(`delete from projects where slug in (${q})`).run(...SEEDED).changes;
  w.db.prepare(`delete from jobs where project in (${q})`).run(...SEEDED);
  w.db.prepare(`delete from experiments where project in (${q})`).run(...SEEDED);
  w.db.prepare(`delete from metrics where project in (${q})`).run(...SEEDED);
  const jobs = (w.db.prepare("select id, task from queue where lane in ('project-day','autopilot') and status in ('queued','running','failed')").all() as any[]).filter(r => { try { return SEEDED.includes(JSON.parse(r.task).project); } catch { return false; } });
  for (const r of jobs) { w.db.prepare("delete from steps where qid=?").run(r.id); w.db.prepare("delete from queue where id=?").run(r.id); }
  w.db.prepare(`update reports set status='closed' where status='open' and project in (${q})`).run(...SEEDED);
  w.db.prepare("insert into kv(k,v) values('migr:unseed-projects',?)").run(String(Date.now()));
  w.audit.log("wingman", "migration.unseed-projects", `${n} projects`, `${jobs.length} queued jobs removed`);
  return Number(n);
}

/** One-time cleanup of the test data made while building the agent console (Dec 18-19). */
export function cleanTestData(w: Wingman) {
  if (w.db.prepare("select 1 from kv where k='migr:clean-test-1219'").get()) return;
  w.db.prepare("delete from projects where slug='wingman-qa'").run();
  w.db.prepare("delete from jobs where project='wingman-qa'").run();
  w.db.prepare("delete from steps").run();
  w.db.prepare("delete from queue").run();
  w.db.prepare("update reports set status='closed' where status='open'").run();
  w.db.prepare("delete from memory where layer='episodic' and tags like '%outcome%'").run();
  w.db.prepare("insert into kv(k,v) values('migr:clean-test-1219',?)").run(String(Date.now()));
  w.audit.log("wingman", "migration.clean-test-data", "queue, test project, test outcomes");
}

/** The owner asked on 24 December to start over with an empty app and keep only the connections. Once, with a full copy kept. */
export function freshOnce(w: Wingman, id = "2026-12-24"): boolean {
  if (kvGet(w.db, `fresh:${id}`)) return false;
  kvSet(w.db, `fresh:${id}`, String(Date.now())); // first, so that a crash in the middle never repeats it
  const had = (w.db.prepare("select count(*) n from tasks").get() as any).n;
  if (!had) return false; // a new brain is empty already
  const r = w.freshStart();
  kvSet(w.db, "paused", "0"); // an empty app has nothing to hold back
  w.log(`fresh start: ${JSON.stringify(r.removed)}; copy in ${r.backup}`);
  return true;
}

/** The owner said that it is confused and shows things that aren't theirs. Once: what was asked, what came of it and what is on the page, redacted
 *  and short, in the host's log. */
export function lookOnce(w: Wingman, id = "2026-12-25"): boolean {
  if (kvGet(w.db, `looked:${id}`)) return false; kvSet(w.db, `looked:${id}`, String(Date.now()));
  const say = (v: unknown, n = 150) => redactPrivate(String(v ?? ""), false).replace(/\s+/g, " ").slice(0, n), at = (t: number) => new Date(t).toISOString().slice(11, 19);
  const all = (sql: string): any[] => { try { return w.db.prepare(sql).all() as any[]; } catch (e: any) { w.log(`look: ${e.message}`); return []; } };
  for (const r of all("select id, ts, lane, ok, model, done_ms, text, reply, error, origin from tasks order by id desc limit 30")) w.log(`look task #${r.id} ${at(r.ts)} ${r.lane} ${r.ok ? "ok" : "FAILED"} ${Math.round(r.done_ms ?? 0)}ms ${r.origin}: "${say(r.text)}" -> "${say(r.reply)}" ${say(r.error, 100)}`);
  for (const r of all("select id, slug, name, kind, status, origin, role, created from agents order by id")) w.log(`look agent ${r.id} ${r.slug} (${r.name}) ${r.kind} ${r.status} by ${r.origin} ${at(r.created)}: ${say(r.role, 120)}`);
  for (const r of all("select agent, ts, who, text from agent_msgs order by id desc limit 30")) w.log(`look msg to/from ${r.agent} ${at(r.ts)} ${r.who}: ${say(r.text, 200)}`);
  for (const r of all("select ts, kind, title, body, agent, seen, key from notices order by id desc limit 40")) w.log(`look notice ${at(r.ts)} ${r.kind} ${r.agent ?? ""} seen=${r.seen} [${r.key ?? ""}]: ${say(r.title)} | ${say(r.body)}`);
  for (const m of w.minis.list()) w.log(`look app ${m.slug}: ${say(m.spec.title)} with ${m.rows}`);
  for (const r of all("select id, kind, active, spec, next_at from jobs order by id desc limit 25")) w.log(`look job ${r.id} ${r.kind} active=${r.active}: ${say(r.spec, 180)}`);
  for (const r of all("select id, lane, status, result from queue order by id desc limit 15")) w.log(`look queue ${r.id} ${r.lane} ${r.status}: ${say(r.result)}`);
  for (const r of all("select ts, kind, text, status from reports order by id desc limit 15")) w.log(`look report ${at(r.ts)} ${r.kind} ${r.status}: ${say(r.text)}`);
  const t = w.core.state(); w.log(`look tact: ${t.memories.length} memories, ${t.open.length} open, ${t.waiting.length} waiting, ${t.jobs.length} jobs`); for (const o of t.open.slice(0, 12)) w.log(`look tact open: ${say(o.ask, 110)}`); for (const j of t.jobs.slice(0, 12)) w.log(`look tact job: ${say(JSON.stringify(j), 160)}`);
  for (const r of all("select ts, actor, action, why, result from audit order by id desc limit 220").reverse()) w.log(`look audit ${at(r.ts)} ${r.actor} ${r.action} ${say(r.why, 80)} ${say(r.result, 110)}`);
  return true;
}

/** Loud boot banner: what is on, what is off, and why. */
export function bootBanner(w: Wingman) {
  const line = "=".repeat(72);
  const off: string[] = [];
  if (!w.meter.choose("reason").length) off.push("No model connected. Sign Claude in on the server, or connect ChatGPT in Settings and choose it.");
  for (const c of connectorInfo()) if (c.name in w.connectors) continue; else if (!c.ready) off.push(`MCP ${c.name}: off, needs ${c.needs.join(", ")}`);
  if (!transcribeProvider()) off.push("DICTATION: turned off (WINGMAN_STT=off)");
  w.log(line);
  w.log(`WINGMAN BOOT  mcps: ${Object.keys(w.mcpAll()).join(", ") || "none"}  tact: ${w.tact.remote ? "signed in" : w.core.needed ? "NOT SIGNED IN, nothing starts until the owner does" : "optional here"}`);
  for (const o of off) w.log(`!! ${o}`);
  w.log(line);
  if (w.tact.remote) w.tact.ping().then(p => { w.log(p.ok ? `tact: connected, ${p.tools} tools` : `!! TACT DOES NOT ANSWER: ${p.error}`); if (p.ok) void w.core.sync(true); }).catch(() => {});
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.env.HOME) mkdirSync(process.env.HOME, { recursive: true });
  const w = new Wingman();
  // Wingman runs on the owner's Tact account. WINGMAN_TACT=optional is for trying it out without one.
  w.core.needed = process.env.WINGMAN_TACT !== "optional";
  // One forgotten promise somewhere must not end an assistant that is in the middle of other work.
  process.on("unhandledRejection", (e: any) => w.log(`!! unhandled: ${String(e?.stack ?? e).slice(0, 600)}`));
  const n = unseedProjects(w);
  if (n) w.log(`removed ${n} seeded projects (one-time migration)`);
  cleanTestData(w);
  lookOnce(w);
  freshOnce(w);
  await w.github.refresh();
  await w.gptAccount().catch(() => w.log("Codex account check unavailable. Retry in Settings."));
  bootBanner(w);
  // Someone the owner invited runs in a process like this one, without the rest. It ends with the server that started it.
  const guest = process.env.WINGMAN_GUEST === "1", people = guest ? null : new People(w.db, w.dataDir, { publicUrl: w.publicUrl, command: [process.execPath, ...process.execArgv, process.argv[1]!], log: s => w.log(s) });
  if (guest) { process.umask(0o077); process.on("disconnect", () => process.exit(0)); } else lockDown(w.dataDir);
  startServer(w, undefined, people); people?.wake();
  if (!guest) void rehearse(w).then(s => w.log(s));
  if (!guest) startTelegram(w);
  startPush(w);
  if (process.env.WINGMAN_WARM !== "0") {
    w.ensureWarm(); w.warmUp();
    if (transcribeProvider() === "local") { const t0 = Date.now(); localAsr().then(() => w.log(`speech model ready in ${Date.now() - t0}ms`), e => w.log(`speech model failed to load: ${e.message}`)); }
    if (speechEnabled()) warmSpeech(m => w.log(m));
  }
  const beat = () => w.tick().catch(e => w.log("tick: " + e.message));
  setInterval(beat, Number(process.env.WINGMAN_TICK_MS ?? 30_000));
  setTimeout(beat, 2_000);
  for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => { people?.stopAll(); w.log(`${s}: checkpointed, exiting`); process.exit(0); });
}
