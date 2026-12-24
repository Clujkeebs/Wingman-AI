// Autopilot: projects are first-class (goal, number to move, budget, allowed repos/accounts, schedule).
// Each project runs in its own Agent SDK session (resumed by id) so contexts never mix. Per project day:
// plan → work → growth loop (measure → biggest lever → ship ONE change → measure again; keep what
// moves the number, drop what doesn't). Reports come in two lists only: "Done for you" (with proof)
// and "Needs you" (one line, one tap/word to finish). School always ranks first.
import { DB } from "./db.js";
import { nextRun } from "./schedule.js";

export interface Project { id: number; slug: string; name: string; goal: string; metric: string; metric_value: number | null; budget_usd: number; spent_usd: number; resources: string[]; schedule: string; priority: number; session_id: string | null; active: number }
export interface Report { id: number; ts: number; project: string | null; kind: "done" | "needs" | "experiment" | "brief"; text: string; proof: string | null; status: string }

export class Autopilot {
  /** Set by Wingman: labels what a test run leaves behind. */
  origin: () => string | null = () => null;
  constructor(private db: DB) {
    db.exec("create table if not exists experiments (id integer primary key, project text not null, change text not null, metric_before real, started integer not null, check_at integer not null, metric_after real, verdict text)");
  }
  upsert(p: Partial<Project> & { slug: string; name: string; goal: string; metric: string }, by: "owner" | "wingman" = "owner") {
    this.db.prepare(`insert into projects(slug,name,goal,metric,budget_usd,resources,schedule,priority,created,origin) values(?,?,?,?,?,?,?,?,?,?)
      on conflict(slug) do update set name=excluded.name, goal=excluded.goal, metric=excluded.metric, budget_usd=excluded.budget_usd, resources=excluded.resources, schedule=excluded.schedule, priority=excluded.priority`)
      .run(p.slug, p.name, p.goal, p.metric, p.budget_usd ?? 0, JSON.stringify(p.resources ?? []), p.schedule ?? "daily 07:30", p.priority ?? 50, Date.now(), this.origin() ?? by);
    if (p.active !== undefined) this.db.prepare("update projects set active=? where slug=?").run(p.active ? 1 : 0, p.slug);
    const proj = this.get(p.slug)!;
    if (!this.db.prepare("select 1 from jobs where kind='project-day' and project=?").get(p.slug))
      this.db.prepare("insert into jobs(kind,spec,schedule,next_at,project) values('project-day',?,?,?,?)").run(JSON.stringify({}), proj.schedule, nextRun(proj.schedule), p.slug);
    return proj;
  }
  get(slug: string): Project | null { const r = this.db.prepare("select * from projects where slug=?").get(slug) as any; return r ? { ...r, resources: JSON.parse(r.resources) } : null; }
  /** Ranked: school first, then priority, then lowest recent progress. */
  list(): Project[] {
    return (this.db.prepare("select * from projects where active=1").all() as any[]).map(r => ({ ...r, resources: JSON.parse(r.resources) }))
      .sort((a, b) => Number(/school|class|homework|exam/i.test(b.slug + b.goal)) - Number(/school|class|homework|exam/i.test(a.slug + a.goal)) || b.priority - a.priority);
  }
  setSession(slug: string, id: string) { this.db.prepare("update projects set session_id=? where slug=?").run(id, slug); }
  recordMetric(slug: string, value: number, note?: string) {
    this.db.prepare("insert into metrics(project,ts,value,note) values(?,?,?,?)").run(slug, Date.now(), value, note ?? null);
    this.db.prepare("update projects set metric_value=? where slug=?").run(value, slug);
  }
  metricSeries(slug: string, days = 14) { return this.db.prepare("select ts, value from metrics where project=? and ts>? order by ts").all(slug, Date.now() - days * 86_400_000) as { ts: number; value: number }[]; }

  // growth loop bookkeeping
  startExperiment(slug: string, change: string, checkInDays = 3) {
    const p = this.get(slug);
    return Number(this.db.prepare("insert into experiments(project,change,metric_before,started,check_at) values(?,?,?,?,?)").run(slug, change, p?.metric_value ?? null, Date.now(), Date.now() + checkInDays * 86_400_000).lastInsertRowid);
  }
  /** Experiments due for a verdict: keep if the number moved the right way by >= 2%, else drop. */
  judgeDue(now = Date.now()) {
    const due = this.db.prepare("select * from experiments where verdict is null and check_at<=?").all(now) as any[];
    return due.map(e => {
      const after = this.get(e.project)?.metric_value ?? null;
      const verdict = after === null || e.metric_before === null ? "inconclusive" : after >= e.metric_before * 1.02 ? "keep" : "drop";
      this.db.prepare("update experiments set metric_after=?, verdict=? where id=?").run(after, verdict, e.id);
      return { ...e, metric_after: after, verdict };
    });
  }
  experiments(slug: string) { return this.db.prepare("select * from experiments where project=? order by started desc limit 20").all(slug) as any[]; }

  report(kind: Report["kind"], text: string, opts: { project?: string; proof?: string; origin?: string } = {}) {
    if (kind === "needs") {
      // One open line per ask: repeats refresh the time instead of piling up.
      const dup = this.db.prepare("select id from reports where kind='needs' and status='open' and text=? and coalesce(project,'')=?").get(text.slice(0, 500), opts.project ?? "") as any;
      if (dup) { this.db.prepare("update reports set ts=? where id=?").run(Date.now(), dup.id); return Number(dup.id); }
    }
    return Number(this.db.prepare("insert into reports(ts,project,kind,text,proof,origin) values(?,?,?,?,?,?)").run(Date.now(), opts.project ?? null, kind, text.slice(0, 500), opts.proof ?? null, this.origin() ?? opts.origin ?? null).lastInsertRowid);
  }
  resolve(id: number, status = "done") { this.db.prepare("update reports set status=? where id=?").run(status, id); }
  open(): { done: Report[]; needs: Report[] } {
    const since = Date.now() - 24 * 3_600_000;
    return {
      done: this.db.prepare("select * from reports where kind='done' and ts>? and coalesce(origin,'') not in ('test','self') order by ts desc limit 30").all(since) as any,
      needs: this.db.prepare("select * from reports where kind='needs' and status='open' and coalesce(origin,'')<>'test' order by ts desc limit 30").all() as any,
    };
  }
  /** Spoken brief: short. Details stay in the bubble. */
  brief(kind: "morning" | "evening"): { spoken: string; bubble: string } {
    const { done, needs } = this.open();
    const projects = this.list();
    const spoken = kind === "morning"
      ? `Morning. ${projects.length} projects running${needs.length ? `, ${needs.length} need you` : ""}. ${projects[0] ? `Top today: ${projects[0].name}.` : ""}`
      : `Wrap-up: ${done.length} things done today${needs.length ? `, ${needs.length} need you` : ""}.`;
    const bubble = [`Done for you (${done.length})`, ...done.map(d => `✓ ${d.text}${d.proof ? ` — ${d.proof}` : ""}`), "", `Needs you (${needs.length})`, ...needs.map(n => `• [${n.id}] ${n.text}`)].join("\n");
    return { spoken, bubble };
  }
  weeklyScorecard(): string {
    return this.list().map(p => {
      const s = this.metricSeries(p.slug, 7);
      const delta = s.length >= 2 ? s[s.length - 1].value - s[0].value : null;
      const exps = this.experiments(p.slug).filter(e => e.verdict);
      return `${p.name}: ${p.metric} ${p.metric_value ?? "?"}${delta !== null ? ` (${delta >= 0 ? "+" : ""}${delta} this week)` : ""}; experiments kept ${exps.filter(e => e.verdict === "keep").length}, dropped ${exps.filter(e => e.verdict === "drop").length}`;
    }).join("\n");
  }

  /** The prompt for one project day, run inside the project's own session. */
  dayPrompt(p: Project): string {
    const recent = this.experiments(p.slug).slice(0, 5).map(e => `- ${e.change}: ${e.verdict ?? "pending"} (${e.metric_before ?? "?"} → ${e.metric_after ?? "?"})`).join("\n");
    return `Autopilot day for project "${p.name}".
Goal: ${p.goal}
Number to move: ${p.metric} (current: ${p.metric_value ?? "unknown"})
Budget left: $${(p.budget_usd - p.spent_usd).toFixed(2)}. Allowed resources: ${p.resources.join(", ") || "none listed — ask via needs_you before touching any account"}.
Recent experiments:\n${recent || "- none yet"}

Do, in order, without stopping to ask:
1. Measure: get the real current value of the number and call metric_record.
2. Find the single biggest lever (look at competitors, Reddit complaints, gaps, analytics).
3. Ship ONE change for it (code via a PR on the allowed repo, content, a listing, a partnership/sponsorship email to a company — never cold DMs to random people). Call report kind=experiment with the change.
4. Report: report kind=done with proof (URL, PR, screenshot path) for each finished thing; needs_you for anything that needs the owner (one line, finishable with one tap or word).
Never spend money, post publicly for the first time, or message a person without a rule card allowing it.`;
  }
}
