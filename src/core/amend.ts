// "Actually make that noon." What was set a moment ago gets another time: a reminder, an alarm, a timer or an entry in the calendar.
// Only right after it was set, and only when nothing else is said. Everything longer goes to a model that knows the talk.
import { digits, duration, moved } from "./when.js";

/** What was set last. `from`: when a timer began. `repeats`: it comes again and again, so only its clock can change. */
export interface Timed { kind: "timer" | "alarm" | "reminder" | "event"; at: number; from?: number; repeats?: boolean }
const IT = "(?:it|that|this|that one|the (?:reminder|alarm|timer|event|meeting|appointment))", LONG = "((?:an?|half an?|\\d+(?:\\.\\d+)?|[a-z]+(?:[ -][a-z]+)?|an? (?:hour|minute) and a half|a quarter of an|a couple(?: of)?) ?(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?)(?: and a half)?)";

/** The new moment, or null: this is about something else. */
export function amend(said: string, had: Timed, now: number, tz: string): number | null {
  let u = said.toLowerCase().replace(/[’]/g, "'").replace(/\b([ap])\.m\.?(?=\W|$)/g, "$1m").replace(/[!?;,]|\.(?!\d)/g, " ").replace(/\s+/g, " ").trim(), sure = false;
  for (let m; (m = u.match(/^(no|nope|wait|actually|sorry|oops|i meant|i mean|i said|make that|um+|uh+|oh|and|but|okay|ok|hm+|well|please|can you|could you|let's|hey|or) (?=\S)/)) && m[1] !== "make that";) { sure ||= /^(?:no|nope|wait|actually|sorry|oops|i )/.test(m[1]!); u = u.slice(m[0].length); }
  for (let m; (m = u.match(/ (please|instead|rather|then|actually|not \d{1,2}(?::\d\d)?(?: ?[ap]m)?)$/));) { sure ||= /^(?:instead|rather|actually|not)/.test(m[1]!); u = u.slice(0, -m[0].length); }
  if (new RegExp(`^wait (?:for )?${LONG}$`).test(said.toLowerCase().replace(/[.!,]/g, "").trim())) return null; // that is something to wait for
  let m: RegExpMatchArray | null, to: string;
  // An hour later, half an hour earlier, five more minutes.
  const by = (ms: number | null, back: boolean) => { if (!ms || had.repeats) return null; const at = had.at + (back ? -ms : ms); return at > now + 1000 ? at : null; }, long = (s: string) => duration(digits(s).replace(/^at /, ""));
  if ((m = u.match(new RegExp(`^(?:(?:make|move|push|set|do|put) ${IT} )?${LONG} (earlier|sooner|later|more|longer|less|shorter)$`)))) return by(long(m[1]!), /^(?:earlier|sooner|less|shorter)$/.test(m[2]!));
  if ((m = u.match(new RegExp(`^(?:push|move) (?:${IT} )?(back|out|up)(?: ${IT})? (?:by )?${LONG}$`)))) return by(long(m[2]!), m[1] === "up");
  // "Five more minutes", "add another minute": only for a timer. For anything else it may be about how long it takes.
  const more = u.replace(/^(?:give (?:me|it)|add) /, "").replace(new RegExp(` (?:more|to ${IT})$`), "").replace(/^(?:another|an extra) (?=(?:second|minute|hour)$)/, "a ").replace(/^(?:another|an extra) /, "").replace(/ more (?=(?:sec|min|hour|hr))/, " ");
  if (more !== u && had.kind === "timer" && long(more)) return by(long(more), false);
  if ((m = u.match(new RegExp(`^(?:make|change|move|set|push|switch|do|put|reschedule) ${IT}(?: (?:to|for|on|back to|up to))? (.+)$`)))) to = m[1]!;
  else if (sure) to = u.replace(/^(?:to|for|on) /, ""); else return null;
  if (had.kind === "timer") { const d = long(to) ?? (/^\d{1,3}$/.test(to) && Number(to) > 0 ? Number(to) * 60_000 : null); if (!d || d > 24 * 3_600_000) return null; const at = (had.from ?? now) + d; return at > now + 1000 ? at : null; }
  if (/^(?:in )?\S+ .*(?:minutes?|mins?|hours?|hrs?)$/.test(to) && long(to.replace(/^in /, ""))) return had.repeats || had.kind === "event" ? null : now + long(to.replace(/^in /, ""))!;
  return moved(had.at, to, now, tz, { half: had.kind === "alarm", clock: !!had.repeats });
}
