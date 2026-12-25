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
  // walk forward minute-accurately in the owner's time zone
  for (let d = 0; d < 8; d++) {
    const probe = new Date(from + d * 86_400_000);
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour12: false, hour: "2-digit", minute: "2-digit" }).formatToParts(probe).map(p => [p.type, p.value]));
    const wd = days.indexOf(String(parts.weekday).toLowerCase().slice(0, 3));
    if (!allowed.includes(wd)) continue;
    const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, H, M);
    const offset = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute) - Math.floor(probe.getTime() / 60000) * 60000;
    const at = local - offset;
    if (at > from) return at;
  }
  return from + 86_400_000;
}
