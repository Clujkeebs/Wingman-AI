// What reaches the owner without being asked for. One place decides if something is worth a buzz: the same thing never
// buzzes twice, small news waits for a quiet moment and arrives together, and nights stay silent except for what he set
// himself (a reminder) or what cannot wait.
import { DB, kvGet, kvSet } from "./db.js";
import { redactPrivate } from "./redact.js";

export type NoticeKind = "done" | "needs" | "remind" | "idea" | "problem" | "brief";
export interface Notice { id: number; ts: number; kind: NoticeKind; title: string; body: string;
  /** The agent it is about. */
  agent?: string | null;
  /** The group it is about: a tap opens it. */
  group?: string | null;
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
  taken?: number;
  /** What it is about, when it is no agent: "notes:…" opens those notes. */
  key?: string | null }
export interface NewNotice { kind: NoticeKind; title: string; body?: string; agent?: string; group?: string; run?: string; approval?: string;
  /** Names what it is about: the same key does not buzz again while it is unseen. */
  key?: string;
  /** Said once is enough: it stays silent for half a day also when it was read. An offer always does. */
  once?: boolean;
  /** What the owner can answer it with, one tap each. */
  options?: string[];
  /** Goes out at once, at night too. */
  urgent?: boolean;
  /** Only to read in the app. */
  still?: boolean }

const GAP = 5 * 60_000, SAME = 12 * 3_600_000, UNREAD = 4, SMALL = new Set<string>(["done", "idea"]);
/** What a piece of news is about, for what may ring: the agent, or the first word of its key ("mail", "when:3"). */
export const aboutOf = (n: { agent?: string | null; group?: string | null; key?: string | null }): string => n.group ? `group:${n.group}` : n.agent || (n.key?.startsWith("notes:start:") ? "offers" : n.key?.match(/^(?:(?:when|flow):\d+|[a-z]+)/)?.[0] ?? "");

export class Notices {
  /** Set by Wingman: a test run stays silent. */
  silent: () => boolean = () => false;
  /** Set by Wingman: he is locked in, so small news waits. */
  held: () => boolean = () => false;
  /** Set by Wingman: the owner is up and using it, whatever the clock says. The night only holds news from someone who sleeps. */
  awake: () => boolean = () => false;
  /** Set by Wingman: the night is on (brain/night.ts), and this is told in the morning. */
  later: (n: { kind: string; agent?: string | null; key?: string | null }) => boolean = () => false;
  private lastBuzz = 0;
  constructor(private db: DB, private out: (n: Notice, more: number, all: Notice[]) => void, private zone: () => string, private now: () => number = Date.now) {
    db.exec("create table if not exists notices (id integer primary key, ts integer not null, kind text not null, title text not null, body text not null default '', agent text, run text, approval text, key text, seen integer default 0, sent integer default 0, taken integer default 0)");
    if (!(db.prepare("pragma table_info(notices)").all() as any[]).some(c => c.name === "taken")) db.exec("alter table notices add column taken integer default 0");
    for (const c of ["options", "did", "grp"]) if (!(db.prepare("pragma table_info(notices)").all() as any[]).some(x => x.name === c)) db.exec(`alter table notices add column ${c} text`);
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
      if (same && now - same.ts < SAME && (!same.seen || !n.urgent && (n.once || n.kind === "idea"))) { this.db.prepare("update notices set title=?, body=? where id=?").run(title, body, same.id); return Number(same.id); }
    }
    const id = Number(this.db.prepare("insert into notices(ts,kind,title,body,agent,grp,run,approval,key,options) values(?,?,?,?,?,?,?,?,?,?)").run(now, n.kind, title, body, n.agent ?? null, n.group ?? null, n.run?.slice(0, 2000) ?? null, n.approval ?? null, n.key ?? null, n.options?.length ? JSON.stringify(n.options.slice(0, 4).map(o => redactPrivate(o, false).slice(0, 60))) : null).lastInsertRowid);
    this.db.prepare("delete from notices where id not in (select id from notices order by id desc limit 400)").run();
    const hushed = SMALL.has(n.kind) && !this.rings(aboutOf(n)); // what the owner silenced is silent, whoever calls it urgent
    if (!n.still && this.later(n)) return id;
    if (!hushed && (n.urgent || n.kind === "remind")) this.buzz([this.get(id)!]);
    else if (n.still || hushed) this.db.prepare("update notices set sent=1 where id=?").run(id); // it is there to read, and does not ring
    else this.flush();
    return id;
  }

  // ---------- what may ring ----------
  /** Small news of one sort: an agent's, the mail's, or one rule's. Questions, trouble and what the owner set always ring. */
  rings(about: string): boolean { return kvGet(this.db, `notify:ring:${about}`) !== "off"; }
  /** The owner said it, or put four in a row away unread. */
  setRings(about: string, on: boolean) { kvSet(this.db, `notify:ring:${about}`, on ? "on" : "off"); }
  /** Which sorts do not ring. */
  hushed(): string[] { return (this.db.prepare("select k from kv where k like 'notify:ring:%' and v='off'").all() as any[]).map(r => String(r.k).slice(12)); }
  /** What was done with one that rang. After four of a sort in a row that were put away unread, that sort stops ringing, and the
   *  owner reads so once. Opening one starts the count again. A sort the owner switched on by hand is never switched off by this. */
  did(id: number, how: "opened" | "dismissed"): string | null {
    const n = this.db.prepare("select id, kind, agent, grp as \"group\", key from notices where id=?").get(id) as any; if (!n) return null;
    this.db.prepare("update notices set did = case when did='opened' then did else ? end, seen = case when kind='idea' and ?='opened' then seen else 1 end where id=?").run(how, how, id); const about = aboutOf(n); if (!SMALL.has(n.kind) || !about || kvGet(this.db, `notify:ring:${about}`)) return null;
    const last = (this.db.prepare("select kind, agent, grp as \"group\", key, did from notices where did is not null order by id desc limit 60").all() as any[]).filter(x => SMALL.has(x.kind) && aboutOf(x) === about).slice(0, UNREAD);
    if (last.length < UNREAD || last.some(x => x.did !== "dismissed")) return null; this.setRings(about, false); return about;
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
    if (this.night(now) && !this.awake() || this.held() || !due && now - this.lastBuzz < GAP) return;
    this.buzz((this.db.prepare("select *, grp as \"group\" from notices where sent=0 and seen=0 and ts>? order by id").all(now - 86_400_000) as unknown as Notice[]).filter(n => !this.later(n)));
  }
  get(id: number): Notice | undefined { return this.db.prepare("select id,ts,kind,title,body,agent,grp as \"group\",run,approval,options,seen,sent,taken,key from notices where id=?").get(id) as unknown as Notice | undefined; }
  list(n = 60): Notice[] { return this.db.prepare("select id,ts,kind,title,body,agent,grp as \"group\",run,approval,options,seen,sent,taken,key from notices order by id desc limit ?").all(n) as unknown as Notice[]; }
  unseen(): number { return Number((this.db.prepare("select count(*) n from notices where seen=0").get() as any).n); }
  see(ids?: number[]) { if (ids?.length) this.db.prepare(`update notices set seen=1 where id in (${ids.map(() => "?").join(",")})`).run(...ids); else this.db.prepare("update notices set seen=1 where seen=0").run(); }
  /** A yes to an offer counts once, however often and wherever it is given. */
  take(id: number): boolean { return !!this.db.prepare("update notices set taken=1, seen=1 where id=? and taken=0").run(id).changes; }
  /** The question it asked was answered somewhere else. */
  settle(approval: string) { this.db.prepare("update notices set seen=1 where approval=?").run(approval); }
}
