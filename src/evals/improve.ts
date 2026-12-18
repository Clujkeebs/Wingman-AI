// Self-improvement, nightly:
//  1. distill: proven recipes (>=3 runs, 0 recent fails) become Claude Code skills in the brain's
//     working folder (.claude/skills), so every session reuses them; failures already left a lesson
//     and an eval case (wingman.ts lessonFromFailure).
//  2. evals: run the suite; record numbers.
//  3. PR: if failing cases exist and GITHUB_TOKEN + WINGMAN_SELF_REPO are set, a Claude Code session in
//     a fresh clone fixes them, re-runs `npm run eval -- --gate`, and only then pushes a branch and
//     opens a PR with the numbers. CI runs the same gate; nothing lands unless evals pass, and a
//     regression is never promoted.
//  4. trajectory export (redacted JSONL, no screenshots) for offline training/analysis.
import { mkdirSync, writeFileSync, existsSync, readFileSync, createWriteStream } from "node:fs";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Wingman } from "../brain/wingman.js";
import { runProject } from "../brain/agent.js";
import { describe } from "../core/screenloop.js";
import { redactPrivate } from "../core/redact.js";

const sh = promisify(execFile);

export function distillSkills(w: Wingman): string[] {
  const made: string[] = [];
  const dir = join(w.workdir("me"), ".claude", "skills");
  for (const r of w.recipes.list() as any[]) {
    if (r.runs < 3 || r.fails / Math.max(1, r.runs) > 0.1) continue;
    const full = w.recipes.get(r.name)!;
    const d = join(dir, r.name); mkdirSync(d, { recursive: true });
    writeFileSync(join(d, "SKILL.md"), `---\nname: ${r.name}\ndescription: Proven iPad routine for "${r.intent}" (${r.runs} runs, avg ${Math.round(r.avg_ms)}ms). Use when the owner asks for this.\n---\n\nFastest: say the same words to Wingman — it replays the recipe with no model.\nManual steps with the hands tools (targets by visible text):\n${full.steps.map((s, i) => `${i + 1}. ${describe(s.action, s.target)}`).join("\n")}\n`);
    made.push(r.name);
  }
  return made;
}

export function exportTrajectories(w: Wingman, out = join(w.dataDir, "export", `trajectories-${new Date().toISOString().slice(0, 10)}.jsonl`)) {
  mkdirSync(join(w.dataDir, "export"), { recursive: true });
  const optIn = process.env.WINGMAN_EXPORT_PRIVATE === "1";
  const tasks = w.db.prepare("select * from tasks order by id").all() as any[];
  const s = createWriteStream(out);
  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i], end = tasks[i + 1]?.ts ?? Date.now();
    const actions = w.db.prepare("select ts, actor, action, why, result from audit where ts>=? and ts<? order by id").all(t.ts, end) as any[];
    s.write(JSON.stringify({ id: t.id, ts: t.ts, lane: t.lane, request: redactPrivate(t.text, optIn), ok: !!t.ok, ack_ms: t.ack_ms, done_ms: t.done_ms, tokens: t.tokens_in + t.tokens_out, model: t.model, error: t.error, actions: actions.map(a => ({ ...a, result: a.result && redactPrivate(a.result, optIn) })) }) + "\n");
  }
  s.end();
  return { out, tasks: tasks.length };
}

export async function runEvals(cwd: string, extra: string[] = []): Promise<{ ok: boolean; result: any; log: string }> {
  try {
    const { stdout } = await sh("npx", ["tsx", "src/evals/run.ts", ...extra], { cwd, timeout: 600_000, env: { ...process.env, WINGMAN_DATA: join(cwd, ".evaldata") } });
    return { ok: true, result: JSON.parse(readFileSync(join(cwd, "evals/latest.json"), "utf8")), log: stdout };
  } catch (e: any) {
    const result = existsSync(join(cwd, "evals/latest.json")) ? JSON.parse(readFileSync(join(cwd, "evals/latest.json"), "utf8")) : null;
    return { ok: false, result, log: String(e.stdout ?? "") + String(e.stderr ?? e.message) };
  }
}

export async function nightly(w: Wingman): Promise<string> {
  const skills = distillSkills(w);
  const exp = exportTrajectories(w);
  const here = process.cwd();
  const ev = await runEvals(here);
  const failing = (ev.result?.suites ?? []).flatMap((s: any) => s.failures.map((f: string) => `${s.name}: ${f}`));
  const newCases = (w.db.prepare("select k, v from kv where k like 'evalcase:%'").all() as any[]).map(r => JSON.parse(r.v));
  let pr = "no PR (nothing failing)";
  if ((failing.length || newCases.length) && process.env.GITHUB_TOKEN && process.env.WINGMAN_SELF_REPO) pr = await improvePr(w, failing, newCases).catch(e => `PR attempt failed: ${e.message}`);
  const line = `Nightly: evals ${ev.result ? `${(ev.result.pass_rate * 100).toFixed(1)}%` : "error"}, ${skills.length} skills distilled, ${exp.tasks} trajectories exported, ${pr}.`;
  w.autopilot.report("done", line, { proof: ev.result ? `evals/latest.json @ ${ev.result.variant}` : undefined });
  return line;
}

async function improvePr(w: Wingman, failing: string[], cases: any[]): Promise<string> {
  const repo = process.env.WINGMAN_SELF_REPO!; // owner/name
  const base = process.env.WINGMAN_SELF_BRANCH ?? "main";
  const dir = w.workdir("self");
  const url = `https://x-access-token:${process.env.GITHUB_TOKEN}@github.com/${repo}.git`;
  const branch = `wingman/self-improve-${new Date().toISOString().slice(0, 10)}`;
  await sh("rm", ["-rf", join(dir, "repo")]);
  await sh("git", ["clone", "--depth", "20", "--branch", base, url, join(dir, "repo")]);
  const cwd = join(dir, "repo");
  await sh("git", ["checkout", "-b", branch], { cwd });
  await sh("npm", ["ci", "--no-audit", "--no-fund"], { cwd, timeout: 600_000 });
  const before = await runEvals(cwd);
  const prompt = `You are improving Wingman's own code in ${cwd}.
Failing eval cases:\n${failing.map(f => `- ${f}`).join("\n") || "- none"}
New real-world failures to turn into eval cases (add them to src/evals/cases.ts first):\n${cases.map(c => `- ${c.goal}`).join("\n") || "- none"}
Find the root cause of each, fix it in src/, keep every existing case passing, and run \`npx tsx src/evals/run.ts --gate\` until it passes. Do not weaken or delete existing cases. Commit nothing; leave changes in the working tree.`;
  const r = await runProject(w, "self", prompt, null, new AbortController().signal, 60);
  const after = await runEvals(cwd, ["--gate"]);
  if (!after.ok) { await sh("git", ["checkout", "."], { cwd }); return `fix attempt rejected by the gate (${after.result?.pass_rate ?? "?"} vs ${before.result?.pass_rate ?? "?"})`; }
  await sh("git", ["add", "-A"], { cwd });
  const { stdout: diff } = await sh("git", ["diff", "--cached", "--stat"], { cwd });
  if (!diff.trim()) return "no changes produced";
  await sh("git", ["-c", "user.name=Wingman", "-c", "user.email=wingman@users.noreply.github.com", "commit", "-m", `Self-improve: fix ${failing.length + cases.length} eval failures\n\npass rate ${before.result?.pass_rate} -> ${after.result.pass_rate}`], { cwd });
  await sh("git", ["push", "origin", branch], { cwd });
  const res = await fetch(`https://api.github.com/repos/${repo}/pulls`, { method: "POST", headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: "application/vnd.github+json" }, body: JSON.stringify({ head: branch, base, title: `Wingman self-improve ${new Date().toISOString().slice(0, 10)}`, body: `Eval pass rate ${before.result?.pass_rate} → ${after.result.pass_rate}; ack p95 ${after.result.ack_p95_ms}ms; tokens/task ${after.result.tokens_per_task}.\n\nFailures addressed:\n${failing.concat(cases.map(c => c.goal)).map(f => `- ${f}`).join("\n")}\n\n${r.text.slice(0, 1500)}\n\nLands only when the CI eval gate passes.` }) });
  const j: any = await res.json();
  return j.html_url ? `opened ${j.html_url}` : `PR not opened: ${j.message}`;
}
