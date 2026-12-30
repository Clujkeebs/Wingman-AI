// The owner's page about this server: is everything well, who has an account, what people are unhappy with, and what was done. It is for the
// owner's key alone. About the people on this server it knows a name, when they were last there, numbers, and what they chose to share; never a
// word of what they wrote or asked.
import { execFile } from "node:child_process";
import { existsSync, readdirSync, statfsSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { z } from "zod";
import { kvGet } from "../core/db.js";
import { Problems, type Problem, type State } from "../core/problems.js";
import { tells } from "../core/sharing.js";
import { setThere } from "../core/training.js";
import { INVITE, MOST, type People } from "./people.js";
import type { Tools } from "./learnroutes.js";
import type { Wingman } from "./wingman.js";

const HOUR = 3_600_000, DAY = 24 * HOUR, GB = 1 << 30, json = (s: string | undefined): any => { try { return JSON.parse(s ?? "null"); } catch { return null; } };
const cut = (s: string, n: number) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, "")}…` : t; }, gb = (n: number) => n >= 10 * GB ? `${Math.round(n / GB)} GB` : n >= GB ? `${(n / GB).toFixed(1)} GB` : `${Math.max(1, Math.round(n / (1 << 20)))} MB`;
const began = Date.now();
/** ok: null means there is nothing to judge. */
export interface Check { id: string; title: string; ok: boolean | null; say: string }

export async function well(w: Wingman, now = Date.now()): Promise<{ ok: boolean; version: string | null; since: number; items: Check[]; ais: { name: string; model: string; ok: boolean; why: string }[]; limits: { name: string; what: string; used: number; resets: number | null }[]; failing: { name: string; slug: string | null; why: string; at: number; times: number }[] }> {
  const h = w.brainHealth(), items: Check[] = [], dir = join(w.dataDir, "backups"), files = existsSync(dir) ? readdirSync(dir).filter(f => /^wingman-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort() : [], newest = files.at(-1) ? statSync(join(dir, files.at(-1)!)) : null;
  items.push({ id: "db", title: "Database", ok: h.db, say: h.db ? "Answers" : "Doesn’t answer" });
  items.push({ id: "backup", title: "Backup", ok: newest ? now - newest.mtimeMs < 36 * HOUR : now - began < 10 * 60_000 ? null : false, say: newest ? `${files.length} kept, the newest is ${gb(newest.size)}` : "None yet" });
  try { const s = statfsSync(w.dataDir), free = s.bavail * s.bsize, all = s.blocks * s.bsize; items.push({ id: "disk", title: "Disk", ok: free > GB / 2 && free / all > .05, say: `${gb(free)} free of ${gb(all)}` }); } catch { /* a disk that doesn't say */ }
  const ais = w.ais.view().list.map(a => ({ name: a.name, model: a.model, ok: a.ok, why: a.why })), u = await w.usageView(), limits = [["day", "these five hours"], ["week", "this week"]].flatMap(([k, what]) => { const x = u.plan?.[k as "day"]; return x ? [{ name: u.plan!.name, what: what!, used: x.used, resets: x.resets }] : []; });
  if (u.tact && !u.tact.unlimited && u.tact.limit) limits.push({ name: "Tact", what: "this month", used: Math.round(100 * u.tact.used / u.tact.limit), resets: null });
  const down = ais.filter(a => !a.ok); items.push({ id: "ais", title: "AIs", ok: !h.thinking && !ais.some(a => a.ok && a.model) ? false : !down.length, say: !h.thinking && !ais.length ? "None is connected" : down.length ? `${down.map(a => a.name).join(", ")} ${down.length > 1 ? "don’t" : "doesn’t"} answer` : u.limited ? `${u.limited.ai} is used up for now` : `${ais.length + (h.thinking ? 1 : 0)} ready` });
  const app = json(kvGet(w.db, "self:app")), mine = (w.db.prepare("select v from kv where k like 'appbuild:%'").all() as { v: string }[]).map(r => json(r.v)).filter(Boolean), putting = !!kvGet(w.db, "self:shipping");
  items.push({ id: "builds", title: "Builds", ok: null, say: [putting ? "A change of Wingman is being checked" : "", app ? "Wingman’s app is being built" : "", mine.length ? `${mine.length} app${mine.length === 1 ? "" : "s"} of agents on the way` : ""].filter(Boolean).join(", ") || "Nothing is being built" });
  const failing = w.agents.list().flatMap(a => { const n = w.runs.inARow(a.id), r = w.runs.list(a.id, 1)[0]; return n && r ? [{ name: a.name, slug: a.slug, why: cut(r.error || "It stopped without saying why", 160), at: r.end ?? r.start, times: n }] : []; }).sort((a, b) => b.at - a.at).slice(0, 8);
  items.push({ id: "jobs", title: "Jobs", ok: !failing.length, say: failing.length ? `${failing.length === 1 ? "One agent" : `${failing.length} agents`} didn’t get it done last time` : "No agent is stuck" });
  return { ok: items.every(i => i.ok !== false), version: h.version ?? null, since: began, items, ais, limits, failing };
}

/** How much room somebody's folder takes. Counted beside everything else and kept for ten minutes. */
const sizes = new Map<string, { mb: number | null; at: number }>();
function room(dir: string): number | null { const s = sizes.get(dir); if (!s || Date.now() - s.at > 10 * 60_000) { sizes.set(dir, { mb: s?.mb ?? null, at: Date.now() }); execFile("du", ["-sk", dir], { timeout: 60_000 }, (_e, out) => { const k = Number(String(out).match(/^\d+/)?.[0]); if (Number.isFinite(k)) sizes.set(dir, { mb: Math.round(k / 1024), at: Date.now() }); }); } return s?.mb ?? null; }
/** Everybody with an account or an invitation, in numbers. */
export function peopleView(w: Wingman, people: People | null) {
  if (!people) return null; return { most: MOST, list: people.list().map(p => { const c = json(kvGet(w.db, `person:counts:${p.id}`)); return { id: p.id, name: p.name, made: p.made, joined: p.joined, last: p.last, state: p.blocked ? "paused" : p.joined ? "in" : Date.now() - p.made > INVITE ? "over" : "invited", awake: p.awake, limit: p.most ?? 0, week: c ? { asks: c.asks ?? 0, runs: c.runs ?? 0, failed: c.failed ?? 0, agents: c.agents ?? 0 } : null, today: c && Date.now() - c.at < DAY ? c.today ?? 0 : 0, mb: p.joined ? room(people.home(p.id)) : null }; }) };
}
const problemView = (w: Wingman, p: Problem) => ({ id: p.id, title: p.title, kind: p.kind, from: p.src === "shared" ? "people" : "you", state: p.state, bad: Problems.bad(p), times: p.times, people: p.src === "shared" ? w.learning.pool!.behind(p.id) : null, last: p.last, made: p.made, solved: p.solved, back: p.back, ask: p.src === "shared" ? "" : cut(p.ask, 200), words: cut(p.words, 300), got: p.src === "shared" ? "" : cut(p.got, 200), came: p.came });
/** One small sign alone is no problem yet. */
export const problemsView = (w: Wingman, state?: State[]) => w.learning.problems.list({ state }).filter(p => p.kind === "wish" || p.weight >= 2).map(p => problemView(w, p));
function sharedView(w: Wingman) { const l = w.learning.pool!, c = l.counts(), t = setThere(w.dataDir); return { feedback: c.feedback, examples: c.examples, people: c.people, set: t ? { lines: t.lines, file: t.file } : null }; }

// ---------- what was done ----------
const WHO = (a: string): string => a === "owner" ? "You" : /^(?:claude|codex|wingman|autopilot:me|rules)$/.test(a) ? "Wingman" : a.replace(/^autopilot:(?:agent-)?/, "").replace(/-/g, " ").replace(/^./, c => c.toUpperCase());
const DID: [RegExp, string][] = [[/^say\./, "said something"], [/^(?:ask|confirm)\.yes$/, "said yes"], [/^(?:ask|confirm)\.no$/, "said no"], [/^confirm\.timeout$/, "got no answer in time"], [/^person\.invite$/, "invited somebody"], [/^person\.joined$/, "let somebody in"], [/^person\.(?:remove|left)$/, "removed an account"], [/^person\.block$/, "paused or let in an account"], [/^person\.limit$/, "set a limit"], [/^door\.(?:open|helper)$/, "let a computer in"], [/^door\.close$/, "signed a computer out"], [/^agent\.create$/, "made an agent"], [/^agent\.remove$/, "removed an agent"], [/^agent\.change$/, "changed an agent"], [/^agent\.(pause|resume|stop|run)$/, "steered an agent"], [/^agent\.may$/, "allowed an agent something"], [/^mail\.sent$/, "sent a mail"], [/^card\.pay$|page\.pay$/, "paid"], [/^page\.login$|page\.signin$/, "signed in on a page"], [/^login\.(?:kept|removed)$/, "changed a kept login"], [/^site\.(?:publish|table)$/, "put a page online"], [/^site\.offline$/, "took a page offline"], [/^mcp\./, "changed a connected service"], [/^ai\.pick$/, "picked an AI"], [/^ai\./, "changed the AIs"], [/^rule\./, "changed a rule"], [/^(?:block) /, "stopped something a rule forbids"], [/^(?:confirm|ask|approved) /, "asked before doing something"], [/^improve$|^problem\.fix$/, "began to change Wingman"], [/^undo$/, "took something back"], [/^wipe$/, "started fresh"], [/^kill-switch$/, "stopped everything"], [/^resume$/, "let everything go on"], [/^feedback/, "gave feedback"], [/^wish$/, "wished for something"], [/^share/, "changed what is shared"], [/^memory\.forget$/, "had something forgotten"], [/^tool\./, "used a tool"], [/^hands\./, "used the device"], [/^computer\./, "used the computer"], [/^screen/, "looked at the screen"], [/^relay\./, "saw a device come or go"]];
/** Newest first. The words that are looked for are found in what the page shows, not only in what is stored. */
export function auditView(w: Wingman, o: { q?: string; before?: number; who?: string; n?: number }) {
  const n = Math.min(200, Math.max(1, o.n ?? 50)), words = (o.q ?? "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6), rows: { id: number; at: number; who: string; did: string; action: string; what: string; came: string }[] = [], where = o.who === "you" ? "actor='owner'" : o.who === "wingman" ? "actor<>'owner' and actor not like 'autopilot:agent-%'" : o.who === "agents" ? "actor like 'autopilot:agent-%'" : "1";
  // Plumbing (devices that come and go, times) is only there when it is looked for.
  const quiet = words.length ? "" : "and action not in ('relay.connect','relay.close','screen_task.timing','screen_task.layout','screen_task.flags','helper.up','helper.away','hands.window','ai.pick')"; let at = o.before || Number.MAX_SAFE_INTEGER, seen = 0;
  for (; rows.length <= n && seen < 60_000;) {
    const l = w.db.prepare(`select id, ts, actor, action, why, result from audit where id<? and ${where} ${quiet} order by id desc limit 1000`).all(at) as any[]; if (!l.length) break; seen += l.length; at = l.at(-1).id;
    for (const r of l) { const x = { id: Number(r.id), at: Number(r.ts), who: WHO(r.actor), did: DID.find(([re]) => re.test(r.action))?.[1] ?? r.action.replace(/[._]/g, " "), action: String(r.action), what: /^say\./.test(r.action) ? cut(r.result, 300) : /^a?\d+$/.test(r.why ?? "") ? "" : cut(r.why, 200), came: /^say\./.test(r.action) ? "" : cut(r.result, 300) }; if (words.length) { const t = `${x.who} ${x.did} ${x.action} ${r.why ?? ""} ${r.result ?? ""}`.toLowerCase(); if (!words.every(y => t.includes(y))) continue; } rows.push(x); if (rows.length > n) break; }
  }
  return { rows: rows.slice(0, n), more: rows.length > n };
}

export async function adminRoutes(w: Wingman, people: People | null, req: IncomingMessage, res: ServerResponse, url: URL, t: Tools): Promise<boolean> {
  const p = url.pathname, get = req.method === "GET", post = req.method === "POST", del = req.method === "DELETE", ok = (o: unknown) => { t.json(res, 200, o); return true; }, no = (code: number, error: string) => { t.json(res, code, { error }); return true; }, read = async <T>(s: z.ZodType<T>): Promise<T | null> => { try { const r = s.safeParse(JSON.parse((await t.body(req, 20_000)) || "{}")); return r.success ? r.data : null; } catch { return null; } };
  if (p === "/v1/admin/here" && get) return ok({ ok: true });
  if (p === "/v1/admin" && get) { const l = w.learning, open = problemsView(w, ["new", "working", "shipped"]); return ok({ at: Date.now(), well: await well(w), people: peopleView(w, people), early: { count: w.early.count(), week: w.early.count(Date.now() - 7 * DAY) }, problems: { open: open.length, list: open.slice(0, 5) }, feedback: l.feedback.counts(Date.now() - 30 * DAY), shared: sharedView(w) }); }
  if (p === "/v1/admin/people" && people) {
    if (get) return ok(peopleView(w, people)); if (!post) return no(405, "not that way"); const b = await read(z.object({ name: z.string().trim().min(1).max(40) }).strict()); if (!b) return no(400, "Who is it for?");
    try { const r = people.invite(b.name); w.audit.log("owner", "person.invite", b.name); return ok({ ...r, people: peopleView(w, people) }); } catch (e: any) { return no(400, e.message); }
  }
  { const m = p.match(/^\/v1\/admin\/people\/(\d+)$/); if (m && people) {
    const id = Number(m[1]), who = people.list().find(x => x.id === id); if (!who) return no(404, "There is nobody with that number.");
    if (post) { const b = await read(z.object({ paused: z.boolean().optional(), limit: z.number().int().min(0).max(10_000).optional() }).strict()); if (!b || b.paused === undefined && b.limit === undefined) return no(400, "Say what should change."); if (b.paused !== undefined) { people.block(id, b.paused); w.audit.log("owner", "person.block", who.name, b.paused ? "paused" : "back"); } if (b.limit !== undefined) { people.limit(id, b.limit); w.audit.log("owner", "person.limit", who.name, b.limit ? `${b.limit} a day` : "no limit"); } return ok(peopleView(w, people)); }
    // For good, with everything of theirs: the yes has to name them.
    if (del) { if (url.searchParams.get("yes") !== who.name) return no(409, `This deletes everything ${who.name} has here, for good. Say yes with their name.`); try { await people.remove(id); } catch (e: any) { return no(500, e.message); } w.audit.log("owner", "person.remove", who.name); return ok(peopleView(w, people)); }
  } }
  // Behind the existing owner-only admin guard. Exclude pre-waitlist addresses and URL credentials.
  if (p === "/v1/admin/waitlist" && get) {
    if (url.searchParams.has("token")) return no(403, "Use owner authorization.");
    return ok({ list: w.early.waitlistExport() });
  }
  if (p === "/v1/admin/early" && get) return ok({ list: w.early.list(), count: w.early.count() });
  { const m = p.match(/^\/v1\/admin\/early\/(\d+)$/); if (m && del) { w.early.remove(Number(m[1])); return ok({ list: w.early.list(), count: w.early.count() }); } }
  if (p === "/v1/admin/problems" && get) return ok({ list: problemsView(w), counts: w.learning.problems.counts() });
  { const m = p.match(/^\/v1\/admin\/problems\/(\d+)$/); if (m && post) {
    const id = Number(m[1]), x = w.learning.problems.get(id), b = await read(z.object({ do: z.enum(["fix", "solved", "away", "open"]), came: z.string().trim().max(200).optional() }).strict()); if (!x) return no(404, "That one is gone."); if (!b) return no(400, "Say what to do with it."); let say = "";
    try { if (b.do === "fix") say = w.learning.fix(id); else if (b.do === "solved") { if (x.state !== "solved") w.learning.solved(x, b.came || "You said it is solved."); } else w.learning.problems.set(id, { state: b.do === "away" ? "away" : "new" }); } catch (e: any) { return no(409, e.message); }
    if (b.do !== "fix") w.audit.log("owner", `problem.${b.do}`, x.title); return ok({ say, list: problemsView(w) });
  } }
  if (p === "/v1/admin/shared" && get) return ok({ ...sharedView(w), lines: (["feedback", "examples"] as const).flatMap(l => w.learning.pool!.lines(l).map(x => ({ level: l, day: x.day, ...tells(x) }))).sort((a, b) => a.day < b.day ? 1 : -1).slice(0, 300) });
  if (p === "/v1/admin/training" && post) { const r = w.learning.makeSet(); w.audit.log("owner", "training.make", `${r.lines} lines`); return ok(sharedView(w)); }
  if (p === "/v1/admin/training" && del) { w.learning.dropSet(); w.audit.log("owner", "training.delete", ""); return ok(sharedView(w)); }
  if (p === "/v1/admin/audit" && get) return ok(auditView(w, { q: url.searchParams.get("q")?.slice(0, 200) ?? "", before: Number(url.searchParams.get("before")) || undefined, who: url.searchParams.get("who") ?? "", n: Number(url.searchParams.get("n")) || 50 }));
  if (p === "/v1/admin/audit/whole" && get) { const v = w.audit.verify(); return ok({ ok: v.ok, rows: v.rows, say: v.ok ? `Whole: ${v.rows.toLocaleString("en-US")} entries, and none was changed or removed.` : `Entry ${v.brokenAt} was changed, or one before it was removed.` }); }
  return no(404, "not found");
}
