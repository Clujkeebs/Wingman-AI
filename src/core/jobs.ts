// Standing jobs: "watch X and do Y when Z happens". Polled watchers fire the moment the condition holds;
// webhook watchers fire instantly on POST /hooks/:id. Each job also gets a scheduled next_at.
import { createHash } from "node:crypto";
import { DB } from "./db.js";
import { nextRun } from "./schedule.js";
import { asData } from "./firewall.js";

export interface WatchSpec { watch: { kind: "url" | "webhook" | "metric"; target: string }; when: { kind: "changed" | "contains" | "matches" | "above" | "below"; value?: string | number }; do: string; every?: string }
export interface Job { id: number; kind: string; spec: any; schedule: string | null; next_at: number | null; last_at: number | null; active: number; project: string | null }

export class Jobs {
  constructor(private db: DB) {}
  addRoutine(goal: string, schedule: string, timezone: string, device: string) {
    const at = nextRun(schedule, Date.now(), timezone);
    const spec = JSON.stringify({ goal, timezone, device });
    return Number(this.db.prepare("insert into jobs(kind,spec,schedule,next_at) values('routine',?,?,?)").run(spec, schedule, at).lastInsertRowid);
  }
  /** Claim a due slot once. A missed week creates one run, never seven catch-up runs. */
  fireRoutine(j: Job, now: number) {
    if (j.kind !== "routine" || !j.schedule || !j.next_at || j.next_at > now) return;
    const next = nextRun(j.schedule, now, j.spec.timezone);
    this.db.exec("begin immediate");
    try {
      const claimed = this.db.prepare("update jobs set last_at=?,next_at=? where kind='routine' and active=1 and id=? and next_at=?").run(now, next, j.id, j.next_at);
      const task = JSON.stringify({ goal: j.spec.goal, routine: j.id, device: j.spec.device, source: "routine" });
      if (claimed.changes && !this.db.prepare("select 1 from queue where status in ('queued','running') and lane='autopilot' and task=?").get(task)) {
        this.db.prepare("insert into queue(ts,lane,task) values(?,?,?)").run(now,"autopilot",task);
      }
      this.db.exec("commit");
    } catch (e) { this.db.exec("rollback"); throw e; }
  }
  addWatch(spec: WatchSpec, project?: string) {
    const every = spec.every ?? (spec.watch.kind === "webhook" ? null : "every 10m");
    return Number(this.db.prepare("insert into jobs(kind,spec,schedule,next_at,project) values('watch',?,?,?,?)").run(JSON.stringify({ ...spec, state: null }), every, every ? Date.now() : null, project ?? null).lastInsertRowid);
  }
  list(): Job[] { return (this.db.prepare("select * from jobs where active=1").all() as any[]).map(j => ({ ...j, spec: JSON.parse(j.spec) })); }
  due(now = Date.now()): Job[] { return this.list().filter(j => j.next_at !== null && j.next_at <= now); }
  done(j: Job, spec?: any) { this.db.prepare("update jobs set last_at=?, next_at=?, spec=coalesce(?, spec) where id=?").run(Date.now(), j.schedule ? nextRun(j.schedule) : null, spec ? JSON.stringify(spec) : null, j.id); }
  stop(id: number) { this.db.prepare("update jobs set active=0 where id=?").run(id); }

  private readonly checking = new Set<number>();

  /** Read outside SQLite. Only an unchanged, still-active watch may consume this observation. */
  async dispatchWatch(j: Job, now: number, metric?: (slug: string) => number | null, payload?: string) {
    if (j.kind !== "watch") return;
    const s: WatchSpec & { state: string | null } = j.spec;
    const hook = s.watch.kind === "webhook";
    if (hook !== (payload !== undefined)) return;
    if (!hook) {
      if (this.checking.has(j.id)) return;
      this.checking.add(j.id);
    }
    try {
      let observed: string | null = null;
      if (hook) observed = payload!;
      else if (s.watch.kind === "metric") {
        const value = metric?.(s.watch.target);
        if (typeof value === "number" && Number.isFinite(value)) observed = String(value);
      } else {
        try {
          const response = await fetch(s.watch.target, { signal: AbortSignal.timeout(15_000) });
          if (response.ok) observed = (await response.text()).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 20000);
          else await response.body?.cancel();
        } catch { /* No sample. Keep the last good hash and try at the next interval. */ }
      }
      const numeric = s.when.kind === "above" || s.when.kind === "below";
      if (numeric && (!observed?.trim() || !Number.isFinite(Number(observed)) ||
          !String(s.when.value ?? "").trim() || !Number.isFinite(Number(s.when.value)))) observed = null;

      let nextSpec = s, goal: string | null = null;
      if (observed !== null) {
        const hash = createHash("sha256").update(observed).digest("hex");
        let fire = false;
        switch (s.when.kind) {
          case "changed": fire = s.state !== null && s.state !== hash; break;
          case "contains": fire = observed.toLowerCase().includes(String(s.when.value).toLowerCase()) && s.state !== hash; break;
          case "matches": fire = new RegExp(String(s.when.value), "i").test(observed) && s.state !== hash; break;
          case "above": fire = Number(observed) > Number(s.when.value); break;
          case "below": fire = Number(observed) < Number(s.when.value); break;
        }
        nextSpec = { ...s, state: hash };
        if (fire) goal = `${s.do}\n\n${asData(`watched ${s.watch.kind} ${s.watch.target}`, observed.slice(0, 4000)).text}`;
      }
      const next = j.schedule ? nextRun(j.schedule, Math.max(now, Date.now())) : null;
      // The checkpoint and its work must both survive restart, or neither does.
      this.db.exec("begin immediate");
      try {
        const claimed = this.db.prepare(`update jobs set last_at=?, next_at=?, spec=?
          where id=? and kind='watch' and active=1 and next_at is ? and last_at is ?
          and schedule is ? and project is ? and spec=?`).run(
          observed === null ? j.last_at : now, next, JSON.stringify(nextSpec),
          j.id, j.next_at, j.last_at, j.schedule, j.project, JSON.stringify(s));
        if (claimed.changes && goal) {
          this.db.prepare("insert into queue(ts,lane,task) values(?,?,?)").run(now, "autopilot",
            JSON.stringify({ goal, project: j.project, source: "standing-job" }));
        }
        this.db.exec("commit");
      } catch (e) { this.db.exec("rollback"); throw e; }
    } finally { if (!hook) this.checking.delete(j.id); }
  }
}
