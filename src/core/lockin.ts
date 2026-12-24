// Locking in: a stretch of time for one thing. Small news waits, an app that eats time is noticed, and what was done adds
// up. This part knows the sessions and the words for them; Wingman does the talking and looks at the screen.
import { DB, kvGet, kvSet } from "./db.js";
import { duration, when } from "./when.js";

export interface Session { id: number; goal: string; started: number; until: number;
  /** A break ends here; the session ends later by as much. */
  rest: number;
  /** How often a time-eater was opened. */
  slips: number; ended: number | null;
  /** The reminder that rings at the end. */
  job: number | null }

/** Apps people open without meaning to. By bundle, with the name they say. */
const EATERS: Record<string, string> = {
  "com.google.ios.youtube": "YouTube", "com.zhiliaoapp.musically": "TikTok", "com.burbn.instagram": "Instagram", "com.burbn.barcelona": "Threads", "com.facebook.Facebook": "Facebook", "com.atebits.Tweetie2": "X",
  "com.toyopagroup.picaboo": "Snapchat", "com.reddit.Reddit": "Reddit", "com.netflix.Netflix": "Netflix", "com.disney.disneyplus": "Disney+", "com.hulu.plus": "Hulu", "com.amazon.aiv.AIVApp": "Prime Video",
  "tv.twitch": "Twitch", "com.hammerandchisel.discord": "Discord", "com.pinterest": "Pinterest", "com.cardify.tinder": "Tinder", "com.roblox.robloxmobile": "Roblox", "com.apple.tv": "Apple TV", "com.wbd.stream": "Max", "com.bytedance.lemon8": "Lemon8" };
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9+]/g, "");
const MIN = 60_000;
export const USUAL = 50 * MIN;

/** "50 minutes", "an hour and 10 minutes". */
export function spell(ms: number): string {
  const all = Math.max(1, Math.round(ms / MIN)), h = Math.floor(all / 60), m = all % 60;
  if (m === 30 && h) return h === 1 ? "an hour and a half" : `${h} and a half hours`;
  return [h ? `${h === 1 ? "an hour" : `${h} hours`}` : "", m ? `${m} minute${m === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
}

export type Ask = { op: "start"; goal: string; ms: number | null; until: number | null } | { op: "end" | "left" | "allow" } | { op: "more" | "break"; ms: number };
const LEAD = "(?:(?:i (?:want|need|have|gotta|got) (?:to |2 )?|i'm going to |i'm gonna |help me (?:to )?|let me |let's |time to |please |can you help me (?:to )?|get me |make me )*)";
/** What he says about locking in, or null. `on` is whether a session runs: "how much time is left" means nothing without one. */
export function lockWords(text: string, on: boolean, now: number, tz: string): Ask | null {
  const u = text.toLowerCase().replace(/[‘’]/g, "'").replace(/[.!?]+$/, "").replace(/,/g, " ").replace(/\s+/g, " ").trim();
  if (on) {
    if (/^(?:how (?:long|much time|much longer|many minutes)(?: do i have| is| have i got| to go)?(?: left| remaining| to go)?|what's left|time left|am i (?:still )?locked in|when am i done)$/.test(u)) return { op: "left" };
    if (/^(?:(?:end|stop|finish|cancel|quit|exit|leave|turn off) (?:the |this |my )?(?:session|focus(?:ing)?|focus (?:session|mode)|lock[- ]?in|locking in|lock)(?: now| early)?|unlock(?: me)?|i'm (?:done|finished)(?: (?:working|focusing|studying|locking in|for (?:now|today)|early|with (?:it|this|that)))?|that's it for (?:now|today))$/.test(u)) return { op: "end" };
    let m = u.match(/^(?:i (?:want|need) (?:to take )?|let me (?:take |have )?|let's take |take |give me |pause for )?(?:a |an |my )?(?:quick |short |little )?(.*?) ?(?:minute |min )?break(?: for (.+))?$/) ?? u.match(/^()pause (?:the |my )?(?:session|focus|lock[- ]?in|timer)(?: for (.+))?$/);
    if (m) return { op: "break", ms: Math.min(duration(m[2] || (m[1] ? `${m[1]} minutes` : "5 minutes")) ?? 5 * MIN, 60 * MIN) };
    if ((m = u.match(/^(?:give me |add |i need |make it )?(.+?) (?:more|longer|extra)(?: minutes?| time| please)*$/)) || (m = u.match(/^(?:add|give me) (?:another )?(.+?)(?: to (?:it|the session|the timer))?$/)) || (m = u.match(/^another (.+)$/))) {
      const said = m[1]!.replace(/^another /, ""), ms = duration(said) ?? duration(`${said} minutes`); if (ms && ms <= 6 * 60 * MIN) return { op: "more", ms };
    }
    if (/^(?:let me|allow (?:it|this|that)|it's (?:for|part of) (?:work|this|it)|i need (?:it|this|that)|this is (?:for )?work|leave it)$/.test(u)) return { op: "allow" };
  }
  // "Focus" is also an iPadOS switch and an ordinary word, so it counts only with a time, "session", or "help me".
  let m = u.match(new RegExp(`^${LEAD}(?:lock(?:ed)?[ -]?in|get (?:locked in|to work|in the zone)|go into (?:lock[ -]?in|deep work|focus) mode|(?:start |do |begin )?(?:a |an )?(?:(.+?) )?(?:lock[- ]?in|focus|work|study|deep work|pomodoro)(?: session| block| sprint| timer| mode))(?: (.+))?$`));
  let more = m ? [m[1], m[2]].filter(Boolean).join(" ") : null;
  if (!m && (m = u.match(new RegExp(`^(${LEAD})(?:focus|concentrate|log in)(?: (.+))?$`)))) {
    const rest = m[2] ?? "", timed = /\b(?:for|until|till) /.test(rest) && !!read(rest, now, tz).set;
    if (timed || /^log/.test(u) === false && /help me|i (?:need|want|have)|let's|time to/.test(m[1]!)) more = rest;
  }
  if (more === null) return null;
  // "Lock in my order" and "lock in that price" are about something else.
  if (m && m[2] && !/^(?:for|on|to|and|until|till|with|so|now|please|mode|right|\d|an? |half |\S+ (?:minutes?|hours?|mins?)\b)/.test(m[2])) return null;
  const r = read(more.replace(/^(?:deep|quick|new|short|long|good|solid) ?/, ""), now, tz);
  return { op: "start", goal: r.goal, ms: r.ms, until: r.until };
}
/** "for 45 minutes on my essay", "until 6 to finish the slides", "25 minute". */
function read(rest: string, now: number, tz: string): { goal: string; ms: number | null; until: number | null; set: boolean } {
  let s = ` ${rest} `, ms: number | null = null, until: number | null = null, m = s.match(/ (?:until|till|to) ((?:\d|noon|midnight|half|quarter|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[^,]*?)(?= (?:on|to|and|so|for|with) | $)/);
  if (m) { const w = when(`at ${m[1]}`, now, tz); if (w && w.at - now < 12 * 3_600_000) { until = w.at; s = s.replace(m[0], " "); } }
  if (!until) for (const re of [/ for (?:the next )?(.+?)(?= (?:on|to|and|so|with|of) | $)/, / (?:for )?(?:the next )?((?:\S+ ){1,6}?(?:minutes?|mins?|hours?|hrs?)(?: and a (?:half|quarter))?)(?= )/, /^ (\S+(?: \S+)?)[ -]min(?:ute)?(?= )/]) {
    // "For an hour and a half": the longest reading that is a time.
    const long = s.match(/ (?:for )?(?:the next )?((?:an?|half an?|\S+|\S+ \S+) (?:hours?|hrs?)(?: and (?:a half|a quarter|\S+(?: \S+)? minutes?))?)(?= )/), t = long && duration(long[1]!) ? long : s.match(re);
    const v = t ? duration(t[1]!) ?? duration(`${t[1]} minutes`) : null;
    if (t && v && v <= 12 * 3_600_000) { ms = v; s = s.replace(t[0], " "); break; }
  }
  const goal = s.replace(/\s+/g, " ").trim().replace(/^(?:and |so i can |so |to |on |with |of )+/, "").replace(/^(?:work(?:ing)? on|do(?:ing)?) /, "").replace(/\b(?:please|now|right now|session|mode)$/, "").trim();
  return { goal: goal.slice(0, 120), ms, until, set: ms !== null || until !== null };
}

export class LockIn {
  constructor(private db: DB, private now: () => number = Date.now) {
    db.exec("create table if not exists lockins (id integer primary key, goal text not null default '', started integer not null, until integer not null, rest integer not null default 0, slips integer not null default 0, ended integer, job integer)");
  }
  get(): Session | null { return (this.db.prepare("select * from lockins where ended is null order by id desc limit 1").get() as unknown as Session | undefined) ?? null; }
  /** Working now: not in a break. */
  get on(): boolean { const s = this.get(); return !!s && s.until > this.now() && s.rest <= this.now(); }
  start(goal: string, until: number, job: number | null): Session {
    this.end();
    this.db.prepare("insert into lockins(goal,started,until,job) values(?,?,?,?)").run(goal, this.now(), until, job); kvSet(this.db, "lockin:let", "[]");
    return this.get()!;
  }
  set(id: number, v: Partial<Pick<Session, "until" | "rest" | "slips" | "job" | "goal">>) { for (const [k, x] of Object.entries(v)) this.db.prepare(`update lockins set ${k}=? where id=?`).run(x as any, id); }
  /** Ends it and gives back the time spent. */
  end(): (Session & { ms: number }) | null {
    const s = this.get(); if (!s) return null;
    const at = Math.max(s.started, Math.min(this.now(), s.until));
    this.db.prepare("update lockins set ended=? where id=?").run(at, s.id);
    return { ...s, ended: at, ms: this.spent({ ...s, ended: at }) };
  }
  private spent(s: Session): number { return Math.max(0, (s.ended ?? Math.min(this.now(), s.until)) - s.started - Number(kvGet(this.db, `lockin:rest:${s.id}`) ?? 0)); }
  /** A break moves the end. Returns the new end. */
  pause(ms: number): number | null {
    const s = this.get(); if (!s) return null;
    const until = s.until + ms; this.set(s.id, { rest: this.now() + ms, until });
    kvSet(this.db, `lockin:rest:${s.id}`, String(Number(kvGet(this.db, `lockin:rest:${s.id}`) ?? 0) + ms));
    return until;
  }
  /** Time locked in since that moment, and days in a row with any, today included when it has one. */
  total(since: number): number { return (this.db.prepare("select * from lockins where started>=?").all(since) as unknown as Session[]).reduce((n, s) => n + this.spent(s), 0); }
  streak(day: (at: number) => string): number {
    const days = new Set((this.db.prepare("select * from lockins where started>? order by id desc limit 2000").all(this.now() - 400 * 86_400_000) as unknown as Session[]).filter(s => this.spent(s) >= 10 * MIN).map(s => day(s.started)));
    let n = 0, at = this.now(); if (!days.has(day(at))) at -= 86_400_000;
    while (days.has(day(at))) { n++; at -= 86_400_000; }
    return n;
  }
  /** His own list: apps to watch besides the usual ones, and ones that are fine. */
  get mine(): { watch: string[]; fine: string[] } { return JSON.parse(kvGet(this.db, "lockin:apps") ?? '{"watch":[],"fine":[]}'); }
  setMine(v: { watch?: string[]; fine?: string[] }) { const tidy = (l: string[]) => [...new Set(l.map(x => x.trim().slice(0, 40)).filter(Boolean))].slice(0, 60); const m = this.mine; kvSet(this.db, "lockin:apps", JSON.stringify({ watch: tidy(v.watch ?? m.watch), fine: tidy(v.fine ?? m.fine) })); }
  /** Fine for the rest of this session. */
  let(app: string) { kvSet(this.db, "lockin:let", JSON.stringify([...JSON.parse(kvGet(this.db, "lockin:let") ?? "[]"), plain(app)])); }
  /** The name of the app when it eats time and has nothing to do with the goal, else null. */
  eats(bundle: string, name: string | undefined, goal: string): string | null {
    const known = EATERS[bundle], called = known ?? name ?? ""; if (!called) return null;
    const is = (l: string[]) => l.some(x => plain(x) === plain(called) || plain(x) === plain(bundle)), m = this.mine;
    if (is(m.fine) || is(JSON.parse(kvGet(this.db, "lockin:let") ?? "[]")) || plain(called).length > 1 && plain(goal).includes(plain(called))) return null;
    return known || is(m.watch) ? called : null;
  }
}
