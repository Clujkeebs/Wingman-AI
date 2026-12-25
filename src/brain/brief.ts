// The morning in at most three things, or none. Not how much is running, but what the owner has to know before the day
// starts: the first appointment, who waits for an answer, what they promised for today. Put together from what is really
// there, in code, so nothing is made up and it costs nothing. In the evening: what got done, and how tomorrow starts.
import type { Wingman } from "./wingman.js";

export interface DayEvent { title: string; start: string; end?: string; place?: string }
export interface BriefItem { text: string; /** What a tap opens: a mail, an agent, the day. */ open?: { kind: "mail" | "agent" | "day" | "tact"; id?: string } }
export interface Brief { kind: "morning" | "evening"; title: string; items: BriefItem[]; spoken: string }

/** The owner's calendar between two moments: the device first, else Google Calendar when it is linked. Null: nobody knows. */
export async function events(w: Wingman, from: number, to: number, ms = 3000): Promise<DayEvent[] | null> {
  const span = { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
  let here: DayEvent[] | null = null;
  try { const v: any = await w.onDeviceApp("events", span, ms); if (Array.isArray(v)) here = v.map((e: any) => ({ title: String(e.title ?? ""), start: String(e.start ?? ""), end: e.end, place: e.place })); } catch { /* not here */ }
  // An empty calendar on the device says nothing when theirs is at Google.
  if (here?.length) return here; return await atGoogle(w, from, to) ?? here ?? w.night.calendar(from, to); // else as a device read it in the night
}
export async function atGoogle(w: Wingman, from: number, to: number): Promise<DayEvent[] | null> {
  const span = { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
  if (w.linkedApps().includes("calendar")) try {
    const r = await w.composio.run("GOOGLECALENDAR_EVENTS_LIST", { calendarId: "primary", timeMin: span.from, timeMax: span.to, singleEvents: true, orderBy: "startTime", maxResults: 40 }), items: any[] = r?.items ?? r?.events ?? r?.event_data?.event_data ?? [];
    return items.map(e => ({ title: String(e.summary ?? ""), start: String(e.start?.dateTime ?? e.start?.date ?? ""), end: e.end?.dateTime ?? e.end?.date, place: e.location })).filter(e => e.start);
  } catch (e: any) { w.log(`calendar: ${e.message}`); }
  return null;
}

const words = ["Nothing", "One thing", "Two things", "Three things"], line = (s: string, n = 90) => { const t = s.replace(/\s+/g, " ").trim().replace(/[.;,]+$/, ""); return t.length > n ? `${t.slice(0, n - 1).replace(/\s+\S*$/, "")}…` : t; };
/** 3 replies, 1 reply. */
const many = (n: number, one: string, more = `${one}s`) => `${n === 1 ? "one" : n} ${n === 1 ? one : more}`;

export async function makeBrief(w: Wingman, kind: "morning" | "evening", now = Date.now()): Promise<Brief> {
  const tz = w.ownerZone() ?? "America/New_York", day = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(t), at = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).replace(":00", "").replace(/\s/g, " ");
  const all = await events(w, now, now + 36 * 3_600_000), today = day(now), tomorrow = day(now + 86_400_000), timed = (all ?? []).filter(e => /T/.test(e.start) && Date.parse(e.start) > now), first = timed.find(e => day(Date.parse(e.start)) === (kind === "morning" ? today : tomorrow));
  const mails = w.mail.open().filter(m => m.state === "reply"), ready = mails.filter(m => m.draft), owed = w.mail.owed().filter(p => p.due && p.due <= today), waits = w.agents.openAsks().length, items: BriefItem[] = [];
  if (kind === "evening") {
    const from = now - 14 * 3_600_000, done = (w.db.prepare("select n.title, n.body, a.name, a.slug from notices n left join agents a on a.slug=n.agent where n.kind='done' and n.agent is not null and n.ts>? order by n.id desc limit 3").all(from) as any[]);
    const sent = Number((w.db.prepare("select count(*) n from mails where state='sent' and at>?").get(from - 86_400_000) as any).n);
    for (const d of done.reverse()) items.push({ text: `${d.name ?? d.title}: ${line(d.body || d.title)}`, open: d.slug ? { kind: "agent", id: d.slug } : undefined });
    if (sent && items.length < 3) items.push({ text: `You answered ${many(sent, "mail")}` }); if (first) items.push({ text: `Tomorrow starts with ${line(first.title, 60)} at ${at(first.start)}`, open: { kind: "day" } });
    const said = items.slice(0, 4).map(i => i.text).join(". ");
    return { kind, title: "Your evening", items: items.slice(0, 4), spoken: said ? `${said}.` : "" };
  }
  if (first) items.push({ text: `${line(first.title, 60)} at ${at(first.start)}${first.place ? `, ${line(first.place, 40)}` : ""}`, open: { kind: "day" } });
  if (owed[0]) items.push({ text: owed[0].owes === "me" ? `You promised ${owed[0].who} ${line(owed[0].what, 60)}${owed[0].due! < today ? ", that was for before today" : " for today"}` : `${owed[0].who} promised you ${line(owed[0].what, 60)}`, open: { kind: "mail", id: owed[0].thread ?? undefined } });
  if (mails[0]) items.push(ready.length > 1 ? { text: `${many(ready.length, "reply", "replies")} ready to send, the first to ${ready[0]!.who}`, open: { kind: "mail" } } : { text: `${mails[0].who} needs an answer${mails[0].draft ? ", and it is written" : ""}`, open: { kind: "mail", id: mails[0].thread } });
  if (waits) items.push({ text: `${waits === 1 ? "An agent has" : `${waits} agents have`} a question for you`, open: { kind: "agent" } });
  if (items.length < 3) { const sky = await w.world.warn(); if (sky) items.push({ text: sky }); }
  const top = items.slice(0, 3), later = timed.find(e => day(Date.parse(e.start)) === today);
  return { kind, title: "Your day", items: top, spoken: top.length ? `${words[top.length]} today. ${top.map(i => i.text).join(". ")}.` : all === null ? "" : later ? `Nothing needs you before ${at(later.start)}.` : "Nothing needs you today." };
}
