// Locking in: a stretch of time for one thing. Small news waits, an app that eats time is noticed, and what was done adds
// up. This part knows the sessions and the words for them; Wingman does the talking and looks at the screen.
import { DB, kvGet, kvSet } from "./db.js";
import { digits, duration, when } from "./when.js";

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

export type Ask = { op: "start"; goal: string; ms: number | null; until: number | null; avoid?: string[] } | { op: "end" | "left" | "resume" } | { op: "allow"; app?: string } | { op: "more" | "break"; ms: number };
const NAMES = [...new Set(Object.values(EATERS))];
/** The app he means, when it is one that is watched. */
const eaterNamed = (said: string, mine: string[]): string | null => { const p = plain(said.replace(/^(?:the |my )/, "").replace(/ app$/, "")); return p ? [...mine, ...NAMES].find(n => plain(n) === p || plain(n) === "x" && p === "twitter") ?? null : null; };
const LEAD = "(?:(?:please |can you |could you |hey |ok |okay |i (?:want|need|have|gotta|got) (?:to |2 )?|i'm going to |i'm gonna |i wanna |help me (?:to )?|let me |let's |time to |get me |make me |now )*)";
const POLITE = /(?:^| )(?:please|now|right now|thanks|thank you|for me)$/;
const HOW = "(?:deep|quick|new|short|long|good|solid|nice|little|proper|another|real|serious)";
/** A length at the start of these words and what comes after it: the longest reading that is a time. */
function lengthAt(words: string[], unitless = false): { ms: number; n: number } | null {
  for (let n = Math.min(8, words.length); n > 0; n--) {
    const said = words.slice(0, n).join(" ").replace(/^(hours?|minute)$/, "an $1").replace(/^(?:a )?few hours$/, "3 hours").replace(/^(?:a )?few minutes$/, "5 minutes").replace(/^(.+ )?(hour|minute)s? long$/, "$1$2"), ms = duration(said) ?? (unitless && n === 1 && /^\d{1,3}$/.test(said) && Number(said) >= 5 ? Number(said) * MIN : null);
    if (ms && ms >= MIN && ms <= 12 * 60 * MIN) return { ms, n };
  }
  return null;
}
/** A clock time at the start of these words: the next one there is, within half a day. "One" said at eleven at night is one at night. */
function clockAt(words: string[], now: number, tz: string): { at: number; n: number } | null {
  for (let n = Math.min(5, words.length); n > 0; n--) {
    const said = digits(`at ${words.slice(0, n).join(" ")}`), bare = /^at (?:[1-9]|1[0-2])(?::\d{2})?$/i.test(said);
    const at = (bare ? [`${said} am`, `${said} pm`] : [said]).flatMap(x => { const w = when(x, now, tz); return w && !w.rest && !w.every ? [w.at] : []; }).sort((x, y) => x - y)[0];
    if (at && at - now <= 12 * 3_600_000) return { at, n };
  }
  return null;
}
interface Read { goal: string; ms: number | null; until: number | null; avoid: string[]; ok: boolean }
/** "for 45 minutes on my essay", "until 6 to finish the slides", "for an hour, no YouTube". Not ok when the words are not about a session. */
function read(rest: string, now: number, tz: string, mine: string[]): Read {
  let words = rest.split(" ").filter(Boolean), ms: number | null = null, until: number | null = null; const avoid: string[] = [];
  const cut = (i: number, n: number) => { words = [...words.slice(0, i), ...words.slice(i + n)]; };
  // "From 3 to 5" and "until 5". "On questions 1 to 10" is neither.
  for (let i = 0; i < words.length && until === null; i++) {
    const w = words[i]!.toLowerCase(); let j = i + 1;
    if (w === "from") {
      const k = words.findIndex((x, n) => n > j && n < j + 4 && /^(?:to|until|till|til)$/i.test(x)); if (k < 0) continue;
      const from = words.slice(j, k), a = /^now$/i.test(from[0]!) ? { at: now, n: 1 } : clockAt(from, now - 10 * MIN, tz); if (a?.n !== from.length || a.at - now > 10 * MIN) continue;
      j = k + 1;
    } else if (!/^(?:until|till|til)$/.test(w)) continue;
    const c = clockAt(words.slice(j), now, tz); if (c) { until = c.at; cut(i, j - i + c.n); }
  }
  if (until === null) for (let i = 0; i < words.length && ms === null; i++) {
    let j = i; if (/^for$/i.test(words[j]!)) j++; else if (i > 0) continue; // a length counts after "for" or right at the start; "on the 20 minute talk" is what he works on
    while (/^(?:the|next|another|about|around|like|exactly|maybe|least)$/i.test(words[j] ?? "") || (/^at$/i.test(words[j] ?? "") && /^least$/i.test(words[j + 1] ?? ""))) j++;
    const l = lengthAt(words.slice(j), j > i || i === 0); if (l) { ms = l.ms; cut(i, j - i + l.n); }
  }
  let s = ` ${words.join(" ")} `.replace(/ (?:until|till|til) (?:i'm|i am|i've|it's|i) (?:done|finished|finish|ready)(?: with)?(?= )/i, " on ").replace(/\s+/g, " ").trim();
  // "No YouTube", "and stay off TikTok and Instagram": those are watched this time, whatever his list says.
  const off = s.match(/(?:^| )(?:and |with |but )?(?:no|without|block(?:ing)?|(?:stay(?:ing)?|keep(?:ing)? me) (?:off|away from|out of)|away from|avoid(?:ing)?|don't let me (?:open|use|on|go on)) (?:any )?([^ ].*)$/i);
  if (off) {
    const said = off[1]!.split(/ and | or | nor | no /i).map(x => x.trim()), names = said.map(x => eaterNamed(x.replace(/ (?:please|today)$/i, ""), mine)), vague = /^(?:phone|distractions?|social media|socials|apps|notifications|interruptions|games)$/i;
    if (said.every((x, i) => names[i] || vague.test(x))) { avoid.push(...names.filter((x): x is string => !!x)); s = s.slice(0, off.index!).trim(); }
  }
  while (POLITE.test(s)) s = s.replace(POLITE, "").trim();
  if (!s) return { goal: "", ms, until, avoid, ok: true };
  const m = s.match(/^(?:and then |and |so i can |so |with |of |for |to |on )+(.+)$/i), about = m?.[1] ?? "";
  return { goal: about.replace(/^(?:work(?:ing)? on|do(?:ing)?|focus(?:ing)? on) /i, "").slice(0, 120), ms, until, avoid, ok: !!m && !/^(?:time|it|that|this)$/i.test(about) };
}
/** What he says about locking in, or null. `on` is whether a session runs, `rest` whether it is in a break: "how much time is left" and "I'm back" mean nothing without one. `mine` is his own list of apps. */
export function lockWords(text: string, on: boolean, now: number, tz: string, rest = false, mine: string[] = []): Ask | null {
  const kept = text.replace(/[‘’]/g, "'").replace(/[.!?]+$/, "").replace(/(\d)-(?=[a-z])/gi, "$1 ").replace(/ ?, ?/g, " ").replace(/\s+/g, " ").trim(), u = kept.toLowerCase();
  let m: RegExpMatchArray | null;
  if (on) {
    if (/^(?:how (?:long|much time|much longer|many minutes)(?: do i have| is| have i got| to go)?(?: left| remaining| to go)?|time left|am i (?:still )?locked in|when am i done)$/.test(u)) return { op: "left" };
    if (rest && /^(?:(?:resume|continue|unpause|restart)(?: (?:the |my )?(?:session|focus|lock[- ]?in|timer))?|(?:okay |ok |hey )?i'm (?:back|ready)(?: to work)?|(?:let's |time to )?(?:go |get )?back to (?:work|it)|(?:end|stop|cancel|finish|skip) (?:the |my |this )?break(?: now| early)?|(?:the |my )?break(?:'s| is)? (?:over|done))$/.test(u)) return { op: "resume" };
    if (/^(?:(?:end|stop|finish|cancel|quit|exit|leave|turn off) (?:the |this |my )?(?:(?:focus|work|study|lock[- ]?in|deep work) session|session|focus(?:ing)?|focus mode|lock[- ]?in|locking in|lock)(?: now| early)?|unlock(?: me)?|i'm (?:done|finished)(?: (?:working|focusing|studying|locking in|for (?:now|today)|early|with (?:it|this|that)))?|that's it for (?:now|today))$/.test(u)) return { op: "end" };
    // Only a length and a few plain words may stand around "break". "Play Prison Break" is something else.
    if ((m = u.match(/^(?:(?:(?:i|can i|could i|let me|let's|time)(?: want| need| wanna| gotta| have)?(?: to| for)? ?)?(?:take|have|get|grab|go on|start|give me)? ?)(.*?) ?break(?: for (.+?))?(?: please| now)?$/)) || (m = u.match(/^()(?:pause|take|give me) (?:(?:the |my |this )?(?:session|focus|lock[- ]?in|timer)(?: for (.+))?|for (.+)|five|5)$/))) {
      const how = m[1]!.replace(/^(?:a|an|my|the) (?=[a-z]+$)/, "").replace(/\b(?:quick|short|little|small|long|coffee|lunch|dinner|bathroom|snack|water|tea|stretch|another|a|my)\b/g, "").replace(/\s+/g, " ").trim(), said = m[2] ?? m[3] ?? how;
      const ms = said ? duration(said) ?? duration(m[1]!) ?? duration(`${said} minutes`) : /lunch|dinner/.test(m[1]!) ? 30 * MIN : 5 * MIN;
      if (ms && (!how || duration(how) || duration(m[1]!) || duration(`${how} minutes`))) return { op: "break", ms: Math.min(ms, 90 * MIN) };
    }
    // More time needs a unit: "give me 10 more" can be about anything.
    if ((m = u.match(/^(?:(?:please |can i have |can i get |i need |i want |give me |add |make it |take |do |extend (?:it |this |the session )?by |let's (?:do|add) )?)(.+?)(?: to (?:it|that|the session|the timer|my session))?(?: please)?$/)) && /\b(?:more|longer|extra|another)\b|^(?:add|extend) /.test(u)) {
      const said = m[1]!.replace(/\b(?:more|longer|extra|another|an extra|the)\b/g, " ").replace(/\b(?:minutes?|hours?|mins?) time\b/, x => x.split(" ")[0]!).replace(/\s+/g, " ").trim().replace(/^(hour|minute)$/, "an $1"), ms = duration(said);
      if (ms && ms <= 6 * 60 * MIN) return { op: "more", ms };
    }
    if (/^(?:let me|allow (?:it|this|that)|it's (?:okay |fine )?(?:for|part of) (?:work|this|it|my work)|i need (?:it|this|that)(?: for (?:work|this))?|this is (?:for )?work|leave it)$/.test(u)) return { op: "allow" };
    if ((m = u.match(/^(?:let me (?:use|open|go on|on)|allow|i need) (.+?)(?: for (?:work|this|it|my work|this session))?$/)) || (m = u.match(/^(.+?) is (?:fine|okay|ok|allowed|for work|part of (?:it|this|my work))$/))) { const app = eaterNamed(m[1]!, mine); if (app) return { op: "allow", app }; }
  }
  /** Said about another time: that is a plan, and a session starts now. */
  const LATER = /\b(?:tomorrow|tonight|later|on (?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:this|next|on the) (?:weekend|week|month|(?:mon|tues|wednes|thurs|fri|satur|sun)day)|every (?:day|morning|evening|night|week\w*|(?:mon|tues|wednes|thurs|fri|satur|sun)day))\b/i;
  const start = (said: string, usual: number | null = null): Ask | null => { const r = read(said, now, tz, mine); return r.ok && !LATER.test(said) ? { op: "start", goal: r.goal, ms: r.ms ?? (r.until ? null : usual), until: r.until, ...(r.avoid.length ? { avoid: r.avoid } : {}) } : null; };
  /** Words that are also said in passing count only with a length or an end. */
  const timed = (a: Ask | null): Ask | null => a?.op === "start" && (a.ms !== null || a.until !== null) ? a : null;
  // "Stop distracting me for 20 minutes", "leave me alone until 5".
  if ((m = kept.match(new RegExp(`^${LEAD}(?:stop (?:distracting|bothering|interrupting|disturbing) me|(?:don't|do not) (?:let (?:anyone|anything|anybody) )?(?:distract|bother|interrupt|disturb) me|leave me alone|no (?:distractions|interruptions)|i don't want to be (?:disturbed|interrupted|distracted)) (.+)$`, "i")))) return timed(start(m[1]!));
  if (/^(?:(?:okay |ok )?it's )?(?:study|homework|focus|lock[- ]?in) time$/.test(u)) return start("");
  // "Give me 20 minutes of focus", "an hour of quiet to study".
  if ((m = kept.match(new RegExp(`^${LEAD}(?:give me |start |set )?(.+?) of (?:focus|quiet|peace and quiet|study|deep work|homework)(?: time)?(?: (.+))?$`, "i"))) && lengthAt(m[1]!.toLowerCase().split(" "))?.n === m[1]!.split(" ").length) return timed(start(`for ${m[1]} ${m[2] ?? ""}`.trim()));
  // "Do my math homework for 30 minutes": the homework is what it is about.
  if ((m = kept.match(new RegExp(`^${LEAD}(?:do |start |work on |finish )(?:my |the |some )?((?:[a-z]+ )?homework) ((?:for|until|till|til) .+)$`, "i")))) { const a = timed(start(m[2]!)); if (a?.op === "start") return { ...a, goal: a.goal || m[1]!.toLowerCase() }; }
  // "Keep me off Instagram for 45 minutes": locking in, said the other way round.
  if ((m = kept.match(new RegExp(`^${LEAD}((?:keep me (?:off|away from|out of)|block|don't let me (?:open|use|go on)|no) .+)$`, "i")))) {
    const said = m[1]!, at = said.search(/ (?:for|until|till|til|from) /i), r = read(at < 0 ? said : `${said.slice(at + 1)} ${said.slice(0, at)}`, now, tz, mine);
    return r.ok && r.avoid.length && !r.goal && (r.ms || r.until || /^(?:keep|don't)/i.test(said)) ? { op: "start", goal: "", ms: r.ms, until: r.until, avoid: r.avoid } : null;
  }
  if ((m = kept.match(new RegExp(`^${LEAD}(?:lock(?:ed)?[ -]?in|lock me in|get (?:locked in|in the zone)|go into (?:lock[ -]?in|deep work|focus) mode)(?: (.+))?$`, "i")))) return start(m[1] ?? "");
  if ((m = kept.match(new RegExp(`^${LEAD}get to work(?: on (?!time)(.+))?$`, "i"))) && !/^i (?:need|have|gotta|got)/.test(u)) return start(m[1] ? `on ${m[1]}` : "");
  // "A quick 25 minute focus session on math". Before "session" there is a length or a plain word like "quick", and nothing else.
  if ((m = kept.match(new RegExp(`^(${LEAD})((?:start|do|begin|set|have|run|make|give me|set up|put|put on|turn on) )?((?:a|an|my|the) )?((?:${HOW} )*)(.*?) ?((?:${HOW} )*)(lock[- ]?in|focus|work|study|deep work|pomodoro|homework|writing|reading)(?: (session|block|sprint|timer|mode))?(?: (.+))?$`, "i")))) {
    const len = m[5] ? lengthAt(m[5].toLowerCase().split(" ")) : null, asked = !!(m[1] || m[2] || m[3] || len), pomodoro = /pomodoro/i.test(m[7]!);
    if ((!m[5] || len?.n === m[5].split(" ").length) && (m[8] ? asked || /^(?:session|block|sprint)$/i.test(m[8]) || pomodoro : pomodoro)) return start([len ? `for ${m[5]}` : "", m[9] ?? ""].filter(Boolean).join(" "), pomodoro ? 25 * MIN : null);
    // "Set a focus for 25 minutes", "focus mode for an hour", "I have to study until 6": without the word session, but with a time.
    if ((!m[5] || len?.n === m[5].split(" ").length) && /^(?:focus|study|deep work|homework)$/i.test(m[7]!)) { const a = timed(start([len ? `for ${m[5]}` : "", (m[9] ?? "").replace(/^on(?= (?:for|until|till|til|so|to) |$)/i, "").trim()].filter(Boolean).join(" "))); if (a) return a; }
  }
  // "Focus" is also an iPadOS switch and an ordinary word, and "log in" is what a microphone makes of "lock in": they count with a time, "focus" also after "help me".
  if ((m = kept.match(new RegExp(`^(${LEAD})(focus|concentrate|log in)(?: (.+))?$`, "i")))) {
    const a = start(m[3] ?? ""); if (a?.op !== "start") return null;
    const long = a.ms !== null || a.until !== null;
    if (/^log/i.test(m[2]!) ? long && !/^(?:to|with|and|for) /i.test((m[3] ?? "").replace(/^(?:for|until|till) .*?(?= (?:to|with|and) |$)/i, "").trim()) : long || /help me/i.test(m[1]!) || !!m[1] && !a.goal && !m[3]) return a;
  }
  return null;
}

export class LockIn {
  constructor(private db: DB, private now: () => number = Date.now) {
    db.exec("create table if not exists lockins (id integer primary key, goal text not null default '', started integer not null, until integer not null, rest integer not null default 0, slips integer not null default 0, ended integer, job integer)");
  }
  get(): Session | null { return (this.db.prepare("select * from lockins where ended is null order by id desc limit 1").get() as unknown as Session | undefined) ?? null; }
  /** Working now: not in a break. */
  get on(): boolean { const s = this.get(); return !!s && s.until > this.now() && s.rest <= this.now(); }
  /** `avoid`: apps to stay out of this time, whatever his list says. */
  start(goal: string, until: number, job: number | null, avoid: string[] = []): Session {
    this.end();
    this.db.prepare("insert into lockins(goal,started,until,job) values(?,?,?,?)").run(goal, this.now(), until, job); kvSet(this.db, "lockin:let", "[]"); kvSet(this.db, "lockin:avoid", JSON.stringify(avoid.map(plain)));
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
  private rested(s: Session): number { return Number(kvGet(this.db, `lockin:rest:${s.id}`) ?? 0); }
  /** The part of a break that has not passed yet is not taken from the work. */
  private spent(s: Session): number { const at = s.ended ?? Math.min(this.now(), s.until); return Math.max(0, at - s.started - (this.rested(s) - Math.max(0, s.rest - at))); }
  /** A break moves the end. One that already runs is replaced, and with 0 it is over. Returns the new end. */
  pause(ms: number): number | null {
    const s = this.get(); if (!s) return null;
    const by = ms - Math.max(0, s.rest - this.now()), until = s.until + by; this.set(s.id, { rest: this.now() + ms, until });
    kvSet(this.db, `lockin:rest:${s.id}`, String(this.rested(s) + by));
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
    const known = EATERS[bundle] ?? (bundle.startsWith("unnamed.") && name ? NAMES.find(n => plain(n) === plain(name)) : undefined), called = known ?? name ?? ""; if (!called) return null;
    const is = (l: string[]) => l.some(x => plain(x) === plain(called) || plain(x) === plain(bundle)), m = this.mine;
    if (is(JSON.parse(kvGet(this.db, "lockin:let") ?? "[]"))) return null;
    if (is(JSON.parse(kvGet(this.db, "lockin:avoid") ?? "[]"))) return called;
    if (is(m.fine) || plain(called).length > 1 && plain(goal).includes(plain(called))) return null;
    return known || is(m.watch) ? called : null;
  }
}
