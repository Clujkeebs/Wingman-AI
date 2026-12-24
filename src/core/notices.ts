// What reaches the owner without being asked for. One place decides if something is worth a buzz: the same thing never
// buzzes twice, small news waits for a quiet moment and arrives together, and nights stay silent except for what he set
// himself (a reminder) or what cannot wait.
import { DB, kvGet, kvSet } from "./db.js";
import { redactPrivate } from "./redact.js";

export type NoticeKind = "done" | "needs" | "remind" | "idea" | "problem" | "brief";
export interface Notice { id: number; ts: number; kind: NoticeKind; title: string; body: string;
  /** The agent it is about. */
  agent?: string | null;
  /** What saying yes to it does, as a request in the owner's words. */
  run?: string | null;
  /** The open question it asks. */
  approval?: string | null;
  seen: number;
  /** JSON: the answers a question offers. */
  options?: string | null;
  /** It has rung. Until then it is held back for a better moment. */
  sent?: number;
  /** A yes to what it offered was given. */
  taken?: number }
export interface NewNotice { kind: NoticeKind; title: string; body?: string; agent?: string; run?: string; approval?: string;
  /** Names what it is about: the same key does not buzz again while it is unseen. */
  key?: string;
  /** What the owner can answer it with, one tap each. */
  options?: string[];
  /** Goes out at once, at night too. */
  urgent?: boolean }

const GAP = 5 * 60_000, SAME = 12 * 3_600_000;

export class Notices {
  /** Set by Wingman: a test run stays silent. */
  silent: () => boolean = () => false;
  /** Set by Wingman: he is locked in, so small news waits. */
  held: () => boolean = () => false;
  private lastBuzz = 0;
  constructor(private db: DB, private out: (n: Notice, more: number, all: Notice[]) => void, private zone: () => string, private now: () => number = Date.now) {
    db.exec("create table if not exists notices (id integer primary key, ts integer not null, kind text not null, title text not null, body text not null default '', agent text, run text, approval text, key text, seen integer default 0, sent integer default 0, taken integer default 0)");
    if (!(db.prepare("pragma table_info(notices)").all() as any[]).some(c => c.name === "taken")) db.exec("alter table notices add column taken integer default 0");
    if (!(db.prepare("pragma table_info(notices)").all() as any[]).some(c => c.name === "options")) db.exec("alter table notices add column options text");
  }
  private hour(at: number) { return Number(new Intl.DateTimeFormat("en-US", { timeZone: this.zone(), hour: "2-digit", hourCycle: "h23" }).format(at)); }
  /** "22-8", or "off". */
  get quiet(): string { return kvGet(this.db, "notify:quiet") ?? "22-8"; }
  setQuiet(v: string) { if (v === "off" || /^\d{1,2}-\d{1,2}$/.test(v)) kvSet(this.db, "notify:quiet", v); }
  night(at = this.now()): boolean {
    const m = this.quiet.match(/^(\d+)-(\d+)$/); if (!m) return false;
    const [a, b, h] = [Number(m[1]), Number(m[2]), this.hour(at)];
    return a > b ? h >= a || h < b : h >= a && h < b;
  }
  add(n: NewNotice): number {
    if (this.silent()) return 0;
    const now = this.now(), title = redactPrivate(n.title, false).replace(/\s+/g, " ").trim().slice(0, 90), body = redactPrivate(n.body ?? "", false).trim().slice(0, 600);
    if (n.key) {
      const same = this.db.prepare("select id, seen, ts from notices where key=? order by id desc limit 1").get(n.key) as any;
      if (same && now - same.ts < SAME && (!same.seen || !n.urgent)) { this.db.prepare("update notices set title=?, body=? where id=?").run(title, body, same.id); return Number(same.id); }
    }
    const id = Number(this.db.prepare("insert into notices(ts,kind,title,body,agent,run,approval,key,options) values(?,?,?,?,?,?,?,?,?)").run(now, n.kind, title, body, n.agent ?? null, n.run?.slice(0, 2000) ?? null, n.approval ?? null, n.key ?? null, n.options?.length ? JSON.stringify(n.options.slice(0, 4).map(o => redactPrivate(o, false).slice(0, 60))) : null).lastInsertRowid);
    this.db.prepare("delete from notices where id not in (select id from notices order by id desc limit 400)").run();
    if (n.urgent || n.kind === "remind") this.buzz([this.get(id)!]); else this.flush();
    return id;
  }
  private buzz(list: Notice[]) {
    if (!list.length) return;
    this.lastBuzz = this.now();
    this.db.prepare(`update notices set sent=1 where id in (${list.map(() => "?").join(",")})`).run(...list.map(n => n.id));
    // Several at once are one buzz. What needs him leads.
    const first = list.find(n => n.kind === "needs") ?? list.find(n => n.kind === "problem") ?? list[0]!;
    this.out(list.length === 1 ? first : { ...first, body: list.map(n => n.title).slice(0, 5).join("\n"), title: `${list.length} updates` , run: null, approval: null }, list.length - 1, list);
  }
  /** Send what was held, when it is a good moment. Called on every heartbeat. `due`: it has waited for this moment, so not five minutes more. */
  flush(due = false) {
    const now = this.now();
    if (this.night(now) || this.held() || !due && now - this.lastBuzz < GAP) return;
    this.buzz((this.db.prepare("select * from notices where sent=0 and seen=0 and ts>? order by id").all(now - 86_400_000) as unknown as Notice[]));
  }
  get(id: number): Notice | undefined { return this.db.prepare("select id,ts,kind,title,body,agent,run,approval,options,seen,sent,taken from notices where id=?").get(id) as unknown as Notice | undefined; }
  list(n = 60): Notice[] { return this.db.prepare("select id,ts,kind,title,body,agent,run,approval,options,seen,sent,taken from notices order by id desc limit ?").all(n) as unknown as Notice[]; }
  unseen(): number { return Number((this.db.prepare("select count(*) n from notices where seen=0").get() as any).n); }
  see(ids?: number[]) { if (ids?.length) this.db.prepare(`update notices set seen=1 where id in (${ids.map(() => "?").join(",")})`).run(...ids); else this.db.prepare("update notices set seen=1 where seen=0").run(); }
  /** A yes to an offer counts once, however often and wherever it is given. */
  take(id: number): boolean { return !!this.db.prepare("update notices set taken=1, seen=1 where id=? and taken=0").run(id).changes; }
  /** The question it asked was answered somewhere else. */
  settle(approval: string) { this.db.prepare("update notices set seen=1 where approval=?").run(approval); }
}
