// The agents with the real model, sealed from every real account: made by talking, working on their own computer, asked
// about, corrected while they work, and a small coding session with a test. Uses the plan, so it is run by hand.
//   npx tsx src/evals/team-live.ts [--only=agent|code|self]
import { mkdtempSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../core/db.js";
import { Wingman } from "../brain/wingman.js";
import { sealEnv } from "./seal.js";

sealEnv(); Object.assign(process.env, { WINGMAN_SEALED: "tools", WINGMAN_QUIET: "1", WINGMAN_NIGHTLY: "off", WINGMAN_CLAUDE_LOGIN: "1", WINGMAN_TZ: "America/New_York" });
const only = process.argv.find(a => a.startsWith("--only="))?.slice(7), dir = mkdtempSync(join(tmpdir(), "wm-team-"));
const w = new Wingman({ dataDir: dir, db: openDb(join(dir, "w.db")) }), t0 = Date.now(), at = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
w.notices.setQuiet("off");
w.on((e: any) => { if (["notice", "confirm"].includes(e.type)) console.log(`  ${at()} BUZZ ${e.title ?? "OK?"}: ${e.body ?? e.text}`); if (e.type === "step") console.log(`  ${at()} step ${String(e.text).slice(0, 110)}`); });
const say = async (s: string) => { const t = Date.now(), r = await w.handle(s, { source: "voice" }); console.log(`${at()} YOU  ${s}\n${at()} IT   [${r.lane} ${Date.now() - t} ms] ${r.say}`); return r; };
process.on("exit", () => { for (const r of w.db.prepare("select action,why,result from audit where action in ('taint') or action like 'ask%' or action like 'confirm%'").all() as any[]) console.log("  log:", r.action, r.why, String(r.result).slice(0, 200)); });
const idle = async (ms = 170_000) => { const t = Date.now(); while (Date.now() - t < ms && w.db.prepare("select 1 from queue where status in ('queued','running')").get()) await new Promise(r => setTimeout(r, 500)); };
const check = (name: string, ok: unknown) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`); if (!ok) process.exitCode = 1; };
w.ensureWarm(); await new Promise(r => setTimeout(r, 3000));

if (!only || only === "agent") {
  await say("make me an agent called Scout that keeps an eye on the Node.js release page and tells me the newest long term support version, start now");
  const a = w.agents.find("Scout"); check("Scout exists", a);
  await say("what's Scout doing right now"); await idle();
  const last = w.agents.messages(a!.id).filter(m => m.who === "agent").at(-1)?.text ?? ""; check("it found a version and said so shortly", /\d\d/.test(last) && last.length < 500);
  await say("tell Scout to check it every morning at nine"); await idle();
  check("it set its own schedule", /^daily 09:00$/.test(w.agents.byId(a!.id)!.schedule ?? "")); console.log("  schedule:", w.agents.byId(a!.id)!.schedule);
}
if (!only || only === "code") {
  await say("start a coding session called Slugs: a tiny node module that turns titles into url slugs, with tests, no dependencies");
  await idle(); const a = w.agentList().find(x => x.kind === "code"); check("a coding session exists", a);
  const home = join(dir, "work", `agent-${a?.slug}`), files = existsSync(home) ? readdirSync(home, { recursive: true }).map(String).filter(f => !f.includes(".git/")) : []; console.log("  files:", files.slice(0, 12).join(", "));
  const root = files.some(f => f.endsWith("package.json")) ? join(home, files.find(f => f.endsWith("package.json") && !f.includes("node_modules"))!, "..") : home;
  let ok = false; try { execFileSync("node", ["--test"], { cwd: root, stdio: "pipe" }); ok = true; } catch { /* reported below */ }
  check("its own tests pass when run again here", ok && files.some(f => /test/.test(f)));
}
if (only === "self") {
  // The whole way for real, against a copy of the repository on this machine: nothing here can reach GitHub.
  const copy = join(dir, "origin.git"), cfg = join(dir, "gitconfig"), branch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"]).toString().trim();
  execFileSync("git", ["clone", "--quiet", "--bare", process.cwd(), copy]);
  writeFileSync(cfg, `[url "file://${copy}"]\n\tinsteadOf = https://github.com/Clujkeebs/Wingman-AI.git\n[url "file:///nowhere/"]\n\tinsteadOf = https://github.com/\n`);
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: cfg, WINGMAN_SELF_REPO: "Clujkeebs/Wingman-AI", WINGMAN_SELF_BRANCH: branch });
  const head = () => execFileSync("git", ["-C", copy, "rev-parse", branch]).toString().trim(), before = head();
  await say("set a timer for three and a half minutes");
  await say(process.argv.find(x => x.startsWith("--problem="))?.slice(10) ?? "Wingman isn't good at timers: when I say set a timer for three and a half minutes it takes way longer than when I say set a timer for three minutes");
  const t = Date.now(); while (Date.now() - t < 1_500_000 && !w.db.prepare("select 1 from notices where key like 'ship:%' or key like 'ask:%' or key='self:failed'").get()) await new Promise(r => setTimeout(r, 1000));
  check("the change passed every check and went live on the copy", head() !== before);
  console.log(execFileSync("git", ["-C", copy, "log", "--stat", "-p", "--format=%h %s", `${before}..${branch}`]).toString().slice(0, 14_000));
}
process.exit();
