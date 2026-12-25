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
