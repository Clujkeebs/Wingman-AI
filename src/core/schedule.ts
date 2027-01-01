// Tiny schedule language: "daily 07:30", "weekdays 15:30", "weekly mon 09:00", "every 15m", "every 2h".
/** The next moment of several: "daily 08:30, daily 17:00". */
export function nextOf(spec: string, from = Date.now(), tz?: string): number { return Math.min(...spec.split(",").map(s => nextRun(s, from, tz))); }
export function nextRun(spec: string, from = Date.now(), tz = process.env.WINGMAN_TZ ?? "America/New_York"): number {
  const s = spec.trim().toLowerCase();
  let m: RegExpMatchArray | null;
  if (s === "manual" || s === "off") return 8.64e15; // never by itself: only "work on X now"
  if ((m = s.match(/^every (\d+)\s*(m|min|h|hr|d)$/))) return from + Number(m[1]) * (m[2].startsWith("m") ? 60_000 : m[2].startsWith("h") ? 3_600_000 : 86_400_000);
  const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  let allowed = [0, 1, 2, 3, 4, 5, 6], hm = "07:30";
  if ((m = s.match(/^daily (\d\d?:\d\d)$/))) hm = m[1];
  else if ((m = s.match(/^weekdays (\d\d?:\d\d)$/))) { hm = m[1]; allowed = [1, 2, 3, 4, 5]; }
  else if ((m = s.match(/^weekly (\w{3}) (\d\d?:\d\d)$/))) { hm = m[2]; allowed = [days.indexOf(m[1])]; }
  else return from + 86_400_000;
  const [H, M] = hm.split(":").map(Number);
  // Walk through the days as the calendar has them where the owner is, and not in steps of 24 hours: two days a year are shorter or longer.
  const clock = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hourCycle: "h23", hour: "2-digit", minute: "2-digit" });
  const there = (at: number) => { const p = Object.fromEntries(clock.formatToParts(at).map(p => [p.type, +p.value])); return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!); }, off = (at: number) => there(at) - Math.floor(at / 60_000) * 60_000, today = new Date(there(from));
  for (let d = 0; d < 9; d++) {
    const local = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + d, H, M); if (!allowed.includes(new Date(local).getUTCDay())) continue;
    const at = local - off(local - off(local - off(from))); // the clock as it is then, not as it is now
    if (at > from) return at;
  }
  return from + 86_400_000;
}

/** Validate all parts before creating an agent or touching a saved job.
 * Calendar slots overlap by local weekday and minute. Intervals are elapsed
 * time, so only an identical duration is a duplicate. */
export function agentSchedule(schedule: string): string {
  const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  const used = new Set<string>();
  const take = (key: string) => {
    if (used.has(key)) throw new Error("This schedule repeats a time. List each run once.");
    used.add(key);
  };
  return schedule.split(",").map(part => {
    const s = part.trim().toLowerCase();
    const clock = /^(daily|weekdays|weekly (sun|mon|tue|wed|thu|fri|sat)) ([01]?\d|2[0-3]):([0-5]\d)$/.exec(s);
    if (clock) {
      const time = clock[3]!.padStart(2, "0") + ":" + clock[4];
      const on = clock[2] ? [clock[2]] : clock[1] === "weekdays" ? days.slice(1, 6) : days;
      for (const day of on) take(day + " " + time);
      return clock[1] + " " + time;
    }
    const repeat = /^every (\d+) ?(m|min|h|hr|d)$/.exec(s);
    if (repeat) {
      const n = Number(repeat[1]), unit = repeat[2]![0]!;
      const ms = n * (unit === "m" ? 60_000 : unit === "h" ? 3_600_000 : 86_400_000);
      if (ms > 0 && Number.isSafeInteger(ms) && Date.now() + ms <= 8.64e15) {
        take(String(ms));
        return "every " + n + unit;
      }
    }
    throw new Error("That is not a schedule. Try daily 08:30, weekdays 08:30, weekly mon 08:30 or every 4h.");
  }).join(", ");
}

/** Invalid older clocks remain stored but cannot trigger automatic work. */
export function validAgentSchedule(schedule: string | null): boolean {
  if (!schedule) return false;
  try { agentSchedule(schedule); return true; } catch { return false; }
}
