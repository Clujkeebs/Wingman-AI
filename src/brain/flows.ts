// Automations in the brain: what can start one (a time, a mail, a meeting, a file, an address of its own, a number, an agent, another
// automation, something in Wingman, a hand), making one from a sentence, the addresses of the page and the apps, and the tool for the AI.
// What one looks like and how it runs is in core/flows.ts and core/flow-runs.ts, what the steps do in flow-steps.ts.
import { createHmac, timingSafeEqual } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { basename, join, resolve } from "node:path";
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { asData } from "../core/firewall.js";
import { all, checkFlow, COMES, GIVES, HOW_FLOWS, reach, sayFlow, sayOn, sayStep, type FlowSpec } from "../core/flows.js";
import { Flows, hint, type Flow, type FlowRun } from "../core/flow-runs.js";
import { kvGet } from "../core/db.js";
import type { Agent } from "../core/agents.js";
import { noteContent, type Taint } from "./agent.js";
import { ownerOf, runAs } from "./apart.js";
import { fromTemplate, TEMPLATES } from "./flow-templates.js";
import { Steps } from "./flow-steps.js";
import { mailboxOf, matchesSender } from "./sender.js";
import type { Msg } from "./mail.js";
import { jsonOf, think } from "./think.js";
import { PICK } from "./whens.js";
import { ownerInputFolder } from "./agent-uploads.js";
import type { Wingman } from "./wingman.js";

const DAY = 86_400_000, TEXTS = /\.(?:txt|md|csv|json|html?|xml|ics|log|ya?ml|tsv)$/i, cut = (s: string, n: number) => s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, "")}…` : s;
const MAKE = `You turn what somebody says into one automation for their assistant. Answer with one JSON object and nothing else, in this shape:
${HOW_FLOWS}
Keep it as small as it can be while it does all they said, and add nothing they didn't ask for, except a tell at the end when they would otherwise never see what came of it (not after an agent step: that tells them itself). Write prompts for ask and agent as full instructions in their words, with the variables in them. When something they need isn't there, or no way to start it fits, answer {"no": "one sentence that says what is missing"}.`;

export class Automations {
  readonly steps: Steps; readonly flows: Flows; private looking = false; private met = { at: 0, list: [] as { title: string; start: string; place?: string }[] }; private later: NodeJS.Timeout | null = null;
  /** Set in tests. */
  think: typeof think = think;
  constructor(private w: Wingman) {
    const s = this.steps = new Steps(w); w.db.exec("create table if not exists flow_inbox (id integer primary key, at integer not null, tries integer not null default 0, mail text not null)");
    this.flows = new Flows(w.db, { tz: () => w.ownerZone() ?? "America/New_York", hold: () => w.paused || w.core.missing, names: s.names, settle: (f, t) => s.settle(f, t), kind: x => s.kind(x), act: (x, c) => s.act(x, c), look: (x, l, c) => s.look(x, l, c), would: (x, c) => s.would(x, c), ask: (...a) => this.ask(...a), unask: id => this.unask(id),
      tell: (f, kind, title, body, key) => { w.notices.add({ kind, title, body, key: `flow:${f.id}:${key}` }); }, over: (f, r, said) => this.over(f, r, said), changed: () => w.emit({ type: "flows" }), log: x => w.log(x) });
    w.on(e => { if (e.type === "agents") this.agentsSoon(); else if (e.type === "notes") this.notes(e.id); });
  }
  private on(kind: FlowSpec["on"]["kind"]): Flow[] { return this.flows.list().filter(f => f.on && f.spec.on.kind === kind); }

  // ---------- questions ----------
  private ask(f: Flow, run: number, key: string, text: string, detail: string[], does: string[]): number {
    const w = this.w, a = w.agents.ask(null, `flow:${f.id}:${run}:${key}:${text.length}${text.slice(0, 80)}`, `${f.title}: ${text}`, does as any, `flow:${f.id}`), more = detail.filter(Boolean).join("\n").slice(0, 4000); if (more) w.db.prepare("update asks set text=? where id=?").run(`${f.title}: ${text.replace(/\s+/g, " ")}\n${more}`, a.id);
    w.notices.add({ kind: "needs", title: `${f.title} needs your yes`, body: text, approval: `a${a.id}`, key: `ask:${a.id}` }); w.emit({ type: "agents" }); return a.id;
  }
  private unask(id: number) { const w = this.w; if (!w.db.prepare("update asks set status='used' where id=? and status='open'").run(id).changes) return; w.notices.settle(`a${id}`); w.emit({ type: "confirm-closed", id: `a${id}` }); }

  // ---------- keeping them ----------
  save(raw: unknown, o: Parameters<Flows["save"]>[1] = {}): Flow { const f = this.flows.save(raw, o); this.prime(f); this.w.audit.log("owner", o.id ? "flow.change" : "flow.make", f.title, `version ${f.version}`); return f; }
  set(id: number, on: boolean, grant = false): Flow { const was = this.flows.must(id).on, f = this.flows.set(id, on, grant); if (on && !was) { this.flows.keep(id, {}); this.prime(f); } this.w.audit.log("owner", on ? "flow.on" : "flow.off", f.title); return f; }
  restore(id: number, n: number): Flow { const f = this.flows.restore(id, n); this.prime(f); this.w.audit.log("owner", "flow.restore", f.title, `version ${n}`); return f; }
  remove(id: number): Flow { const f = this.flows.remove(id); this.w.audit.log("owner", "flow.remove", f.title); return f; }
  /** What is there already when it is switched on is no news. */
  private prime(f: Flow) {
    if (Object.keys(this.flows.memo(f.id)).length) return; const on = f.spec.on, now = Date.now();
    if (on.kind === "number") { const m = this.w.minis.get(on.app); if (m) this.flows.keep(f.id, { yes: this.w.minis.work(m, on.sum) }); } else if (on.kind === "file") this.flows.keep(f.id, { at: now, ...(on.agent ? { seen: this.folder(on.agent) } : {}) }); else if (on.kind === "event" && on.what === "row") this.flows.keep(f.id, { at: now });
  }
  readFile(id: number, most = Infinity): Buffer { const f = this.w.shelf.open(id); if (!f) throw new Error("That file is gone."); const b = readFileSync(f.path); return b.length > most ? b.subarray(0, most) : b; }

  // ---------- what starts them ----------
  get waitsForMail(): boolean { return this.on("mail").length > 0; }
  /** New mail. It is kept until it was looked at, so an AI that is away for an hour costs none of it. */
  mail(fresh: Msg[]) { if (!this.waitsForMail) return; const put = this.w.db.prepare("insert into flow_inbox(at,mail) values(?,?)"); for (const m of fresh) put.run(Date.now(), JSON.stringify({ ...m, text: m.text.slice(0, 12_000) })); void this.sort().catch(e => this.w.log(`flows, mail: ${e.message}`)); }
  private sorting = false;
  async sort(): Promise<void> {
    if (this.sorting) return; this.sorting = true;
    try {
      this.w.db.prepare("delete from flow_inbox where at<? or tries>40").run(Date.now() - 2 * DAY);
      for (;;) {
        const rows = (this.w.db.prepare("select id, mail from flow_inbox order by id limit 12").all() as any[]).map(r => ({ id: Number(r.id), m: JSON.parse(r.mail) as Msg })), rules = this.on("mail"); if (!rows.length) return; const has = (t: string, part?: string) => !part || t.toLowerCase().includes(part.toLowerCase()), hard = (f: Flow, m: Msg) => { const o = f.spec.on as Extract<FlowSpec["on"], { kind: "mail" }>; return m.at > f.made && matchesSender(m.from, o.from) && has(m.subject, o.subject); }, what = (f: Flow) => (f.spec.on as { what?: string }).what;
        const fire = (f: Flow, m: Msg) => { const address = mailboxOf(m.from); this.flows.begin(f.id, { why: cut(`Mail from ${m.from.replace(/<[^>]*>/, "").replace(/["']/g, "").trim() || address}: ${m.subject}`, 150), key: `mail:${m.id}`, mark: 1, start: { from: m.from, name: m.from.replace(/<[^>]*>/, "").replace(/["']/g, "").trim() || address, address, subject: m.subject, text: m.text, thread: m.thread, id: m.id, at: new Date(m.at).toISOString() } }); };
        for (const f of rules) if (!what(f)) for (const r of rows) if (hard(f, r.m)) fire(f, r.m);
        const ask = rules.filter(what), some = rows.filter(r => ask.some(f => hard(f, r.m)));
        if (some.length) {
          let j: any; try { j = jsonOf(await this.think(this.w, PICK, `They wait for:\n${ask.map((f, i) => `${i + 1}. ${what(f)}`).join("\n")}\n\n${asData("new mails", some.map((r, i) => `${i + 1}. From: ${r.m.from}\nSubject: ${r.m.subject}\n${r.m.text.replace(/\s+/g, " ").slice(0, 500)}`).join("\n\n")).text}`, 60_000, undefined, undefined, undefined, false)); } catch (e: any) { this.w.db.prepare("update flow_inbox set tries=tries+1").run(); throw e; }
          if (!Array.isArray(j?.fits)) { this.w.db.prepare("update flow_inbox set tries=tries+1").run(); throw new Error("the answer couldn't be read"); } for (const p of j.fits.slice(0, 100)) { const f = ask[Number(p?.[0]) - 1], r = some[Number(p?.[1]) - 1]; if (f && r && hard(f, r.m) && this.flows.get(f.id)?.on) fire(f, r.m); }
        }
        this.w.db.prepare(`delete from flow_inbox where id in (${rows.map(() => "?").join(",")})`).run(...rows.map(r => r.id));
      }
    } finally { this.sorting = false; }
  }
  /** Something changed in a small app: a number that got there, and entries that are new. */
  apps() {
    const w = this.w, depth = this.steps.cause;
    for (const f of this.on("number")) { const o = f.spec.on as { app: string; sum: string }, m = w.minis.get(o.app); if (!m) { this.set(f.id, false); w.notices.add({ kind: "problem", title: `Switched off: ${f.title}`, body: "The small app it looks at is gone.", key: `flow:${f.id}:gone` }); continue; } let now: boolean; try { now = w.minis.work(m, o.sum); } catch { continue; } const was = this.flows.memo(f.id).yes; if (now === was) continue; this.flows.keep(f.id, { yes: now }); if (!now || was === undefined) continue; const t = w.minis.totals(m); this.flows.begin(f.id, { why: `${m.spec.title}: ${o.sum}`, mark: 1, depth, start: { app: m.spec.title, text: t.map(x => `${x.label}: ${x.value}`).join(", "), totals: Object.fromEntries(t.map(x => [x.label.replace(/\W+/g, "_").toLowerCase(), x.value])) } }); }
    for (const f of this.flows.list().filter(f => f.on && f.spec.on.kind === "event" && f.spec.on.what === "row")) {
      const of = (f.spec.on as { of?: string }).of, memo = this.flows.memo(f.id), since = Number(memo.at ?? Date.now()), rows = w.db.prepare("select r.id, r.at, m.slug from mini_rows r join minis m on m.id=r.app where r.at>=? and m.gone is null order by r.at, r.id limit 200").all(since) as any[]; let last = since;
      for (const r of rows) { last = Math.max(last, r.at); if (of && r.slug !== of) continue; const m = w.minis.get(r.slug)!, x = w.minis.rows(m).find(y => y.id === r.id); if (x) this.flows.begin(f.id, { why: `A new entry in ${m.spec.title}`, key: `row:${r.slug}:${r.id}:${r.at}`, mark: 1, depth, start: { app: m.spec.title, id: r.id, entry: x.data, text: Object.entries(x.data).map(([k, v]) => `${k}: ${v}`).join(", ") } }); }
      if (last !== since) this.flows.keep(f.id, { at: last });
    }
  }
  /** An agent said what came of its work. */
  agent(slug: string, said: string) {
    const l = this.on("agent").filter(f => (f.spec.on as { agent: string }).agent === slug); if (!l.length) return; const a = this.w.agents.get(slug); if (!a) return; const msg = this.w.agents.messages(a.id, 3).filter(m => m.who === "agent").at(-1)?.id ?? Date.now();
    // Work that an automation gave it counts as one step further from where it all began.
    const by = this.w.db.prepare("select max(r.depth) d from flow_steps s join flow_runs r on r.id=s.run where s.state='waiting' and r.state in ('waiting','running') and json_extract(s.wait,'$.later.agent')=?").get(a.id) as any; for (const f of l) this.flows.begin(f.id, { why: `${a.name} is done`, key: `agent:${msg}`, mark: 1, depth: by?.d == null ? 0 : Number(by.d) + 1, start: { agent: slug, name: a.name, text: said } });
  }
  /** Somebody left something on a page that lies online. */
  entry(site: string, table: string, id: number) { for (const f of this.flows.list()) { const o = f.spec.on; if (!f.on || o.kind !== "event" || o.what !== "entry" || o.of && o.of !== site) continue; const r = this.w.online.store.all(site, table, 20).rows.find(x => x.id === id); if (!r) continue; const { id: _, at: __, by: ___, ...entry } = r; this.flows.begin(f.id, { why: `A new entry on ${site}`, key: `entry:${site}:${table}:${id}`, mark: 1, start: { page: site, app: table, id, entry, text: Object.entries(entry).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join("\n") } }); } }
  private notes(id: string) { const l = this.flows.list().filter(f => f.on && f.spec.on.kind === "event" && f.spec.on.what === "notes"); if (!l.length) return; const n = this.w.notes.get(id); if (!n || n.state !== "ready" || !n.sum) return; for (const f of l) if (n.at >= f.made - DAY) this.flows.begin(f.id, { why: `The notes of ${n.title || "a meeting"} are ready`, key: `notes:${id}`, mark: 1, start: { id, title: n.title, text: [n.sum.gist, ...n.sum.points ?? [], ...(n.sum.decided ?? []).map(d => `Decided: ${d}`)].filter(Boolean).join("\n"), tasks: n.sum.tasks ?? [] } }); }
  private over(f: Flow, r: FlowRun, said: string) { for (const x of this.on("flow")) { const o = x.spec.on as { flow: number; how: string }; if (o.flow !== f.id || !(o.how === "any" || o.how === r.state)) continue; this.flows.begin(x.id, { why: `“${f.title}” ${r.state === "done" ? "is done" : r.state === "failed" ? "went wrong" : "was stopped"}`, key: `flow:${r.id}`, mark: 1, depth: r.depth + 1, start: { title: f.title, state: r.state, text: said } }); } }
  /** Heartbeat. */
  tick(now = Date.now()) {
    this.flows.tick(now); this.agents(); if (this.w.db.prepare("select 1 from flow_inbox limit 1").get()) void this.sort().catch(e => this.w.log(`flows, mail: ${e.message}`)); try { this.files(); } catch (e: any) { this.w.log(`flows, files: ${e.message}`); } void this.meetings(now).catch(e => this.w.log(`flows, calendar: ${e.message}`));
  }
  private agentsSoon() { if (!this.later) { this.later = setTimeout(() => { this.later = null; this.agents(); }, 60); this.later.unref(); } }
  /** Agents that an automation waits for and that are done, or need it to look again. */
  private agents() { for (const r of this.w.db.prepare("select s.run, json_extract(s.wait,'$.later.agent') a from flow_steps s join flow_runs r on r.id=s.run where s.state='waiting' and r.state='waiting' and json_extract(s.wait,'$.later.agent') is not null").all() as any[]) if (!this.w.agentBusy(Number(r.a))) this.flows.poke(Number(r.run)); }
  private fits(name: string, like?: string): boolean { if (!like) return true; const n = name.toLowerCase(), l = like.toLowerCase().trim(); return l.includes("*") ? new RegExp(`^${l.split("*").map(x => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`).test(n) : l.split(/\s+/).every(x => n.includes(x)); }
  /** Name, size and time of what lies in an agent's folder. Nothing in it is opened, and links are not followed. */
  private folder(slug: string): Record<string, string> { const root = resolve(this.w.workdir(`agent-${slug}`)), out: Record<string, string> = {}; let n = 0; const go = (dir: string, at: string, deep: number) => { let l; try { l = readdirSync(dir, { withFileTypes: true }); } catch { return; } for (const e of l) { if (n > 2000) return; if (e.name.startsWith(".") || e.name === "node_modules" || !at && ownerInputFolder.test(e.name)) continue; if (e.isDirectory()) { if (deep < 4) go(join(dir, e.name), `${at}${e.name}/`, deep + 1); } else if (e.isFile()) try { const s = lstatSync(join(dir, e.name)); n++; out[`${at}${e.name}`] = `${Math.round(s.mtimeMs)}:${s.size}`; } catch { /* gone this moment */ } } }; go(root, "", 0); return out; }
  private files() {
    const l = this.on("file"); if (!l.length) return; const w = this.w, made = new Set<number>(JSON.parse(kvGet(w.db, "flow:files") ?? "[]"));
    for (const f of l) {
      const o = f.spec.on as Extract<FlowSpec["on"], { kind: "file" }>, memo = this.flows.memo(f.id);
      if (o.agent) { const a = w.agents.get(o.agent); if (!a) { this.set(f.id, false); w.notices.add({ kind: "problem", title: `Switched off: ${f.title}`, body: "The agent whose files it looks at is gone.", key: `flow:${f.id}:gone` }); continue; } const now = this.folder(o.agent), seen = (memo.seen ?? now) as Record<string, string>, next: Record<string, string> = {};
        // One that is still being written is looked at the next time.
        for (const [path, sig] of Object.entries(now)) { const was = seen[path], fresh = Date.now() - Number(sig.split(":")[0]) < 3000; if (was === sig) { next[path] = sig; continue; } if (fresh) { if (was) next[path] = was; continue; } next[path] = sig; if (was && !o.changed || !this.fits(basename(path), o.name)) continue; void this.words(o.agent, path).then(text => { if (this.flows.get(f.id)?.on) this.flows.begin(f.id, { why: `${was ? "Changed" : "New"} in ${a.name}’s folder: ${path}`, key: `file:${path}:${sig}`, mark: 1, start: { id: 0, name: basename(path), path, size: Number(sig.split(":")[1]), from: a.name, text } }); }); } if (JSON.stringify(next) !== JSON.stringify(memo.seen)) this.flows.keep(f.id, { ...memo, seen: next }); continue; }
      const since = Number(memo.at ?? Date.now()); let last = since; for (const r of w.db.prepare("select f.id, f.ts, f.name, f.size, a.name who from files f left join agents a on a.id=f.agent where f.path<>'' and f.ts>=? order by f.ts, f.id limit 100").all(since) as any[]) { last = Math.max(last, r.ts); if (made.has(Number(r.id)) || !this.fits(r.name, o.name)) continue; let text = ""; if (TEXTS.test(r.name) && r.size < 400_000) try { text = this.readFile(r.id, 20_000).toString("utf8"); } catch { /* gone meanwhile */ } this.flows.begin(f.id, { why: `New file: ${r.name}`, key: `file:${r.id}:${r.ts}`, mark: 1, start: { id: Number(r.id), name: r.name, path: r.name, size: r.size, from: r.who ?? "", text } }); } if (last !== since || memo.at === undefined) this.flows.keep(f.id, { at: last });
    }
  }
  /** The beginning of a text in an agent's folder, read with that agent's own rights, because it can swap a file for a link at any moment. */
  private async words(slug: string, path: string): Promise<string> { if (!TEXTS.test(path)) return ""; const dir = resolve(this.w.workdir(`agent-${slug}`)), { uid } = ownerOf(dir); try { return uid ? (await runAs(uid, "head", ["-c", "20000", "--", join(dir, path)])).toString("utf8") : lstatSync(join(dir, path)).isFile() ? readFileSync(join(dir, path)).subarray(0, 20_000).toString("utf8") : ""; } catch { return ""; } }
  private async meetings(now: number) {
    const l = this.on("meeting"); if (!l.length || this.looking) return; const mins = (f: Flow) => (f.spec.on as { minutes: number }).minutes;
    if (now - this.met.at > 5 * 60_000) { this.looking = true; try { this.met = { at: now, list: await this.steps.events(this.w, now, now + (Math.max(...l.map(mins)) + 10) * 60_000) ?? [] }; } catch { this.met.at = now; } finally { this.looking = false; } }
    for (const f of l) for (const e of this.met.list) { const o = f.spec.on as { minutes: number; what?: string }, at = Date.parse(e.start); if (!/T/.test(e.start) || !(at > now) || at - now > o.minutes * 60_000 || o.what && !e.title.toLowerCase().includes(o.what.toLowerCase())) continue; const left = Math.max(1, Math.round((at - now) / 60_000)); this.flows.begin(f.id, { why: `${e.title} in ${left} minutes`, key: `meeting:${e.title}@${e.start}`, mark: 1, start: { title: e.title, start: e.start, place: e.place ? ` (${e.place})` : "", minutes: left, text: `${e.title}, ${e.start}${e.place ? `, ${e.place}` : ""}` } }); }
  }
  /** By hand: the page, the app, or their word. One that waits for something takes what came last. */
  run(id: number, input: Record<string, unknown> = {}): number {
    const f = this.flows.must(id), on = f.spec.on; let start: Record<string, unknown> = input, mark: 0 | 1 | 2 = 0;
    if (on.kind === "hand") for (const a of on.asks ?? []) { if (!String(input[a.name] ?? "").trim()) throw new Error(`${a.label}${/[?.!]$/.test(a.label) ? "" : "?"}`); } else if (on.kind !== "time" && !Object.keys(input).length) { const r = this.flows.runs(id, 40).map(r => this.flows.startOf(r.id)).find(s => s.v && Object.keys(s.v).length > 1); if (!r) throw new Error("Nothing has started it yet, so there is nothing to run it with. Use the test, which takes an example."); start = r.v as any; mark = r.mark; }
    this.w.goAhead(); const r = this.flows.begin(id, { why: "You started it", start, mark, hand: true }); if (!r.run) throw new Error(r.said); this.w.audit.log("owner", "flow.run", f.title); return r.run;
  }

  // ---------- its own address ----------
  private word(kind: "hook" | "sign", f: Flow): string { return this.w.derivedSecret(`flow-${kind}:${f.id}:${f.gen}`).slice(0, kind === "hook" ? 32 : 40); }
  address(f: Flow): { url: string; secret: string | null } | null { return f.spec.on.kind !== "webhook" ? null : { url: `${this.w.publicUrl}/hooks/f/${f.id}/${this.word("hook", f)}`, secret: f.spec.on.signed ? this.word("sign", f) : null }; }
  /** Something from outside. Whoever sends hears only that it arrived. False: this is no such address. */
  async hook(req: IncomingMessage, res: ServerResponse, path: string, read: () => Promise<string>, tries: (most: number) => boolean): Promise<boolean> {
    const m = path.match(/^\/hooks\/f\/(\d{1,9})\/([0-9a-f]{32})$/), say = (code: number, o: object) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(o)); return true; }, same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
    if (!tries(240)) return say(429, { error: "That was a lot in a short time. Wait ten minutes." }); const f = m ? this.flows.get(Number(m[1])) : null; if (!f || f.spec.on.kind !== "webhook" || !same(m![2]!, this.word("hook", f))) return say(404, { error: "not found" }); if (req.method !== "POST") return say(405, { error: "Send it with POST." });
    let raw: string; try { raw = await read(); } catch { return say(413, { error: "That is too much at once." }); } const head = (n: string) => String(req.headers[n] ?? "");
    if (f.spec.on.signed) { const mac = createHmac("sha256", this.word("sign", f)).update(raw).digest(), got = (head("x-hub-signature-256") || head("x-signature-256") || head("x-signature")).replace(/^sha256=/, "").trim(); if (!got || !same(got.toLowerCase(), mac.toString("hex")) && !same(got, mac.toString("base64"))) return say(401, { error: "The signature isn't right." }); }
    if (!f.on) return say(202, { ok: true }); const type = head("content-type"); let body: unknown = {}; if (/form-urlencoded/.test(type)) body = Object.fromEntries([...new URLSearchParams(raw)].slice(0, 100)); else if (raw.trim()) try { body = JSON.parse(raw); } catch { if (/json/.test(type)) return say(400, { error: "That is no JSON." }); body = {}; }
    // The same delivery sent twice is one run: by its own number when it has one, else by what is in it, for two minutes.
    const own = ["idempotency-key", "webhook-id", "x-github-delivery", "x-shopify-webhook-id", "x-delivery-id", "x-event-id"].map(head).find(x => x) || (body && typeof body === "object" && typeof (body as any).id === "string" && /^evt_/.test((body as any).id) ? (body as any).id : ""), print = createHmac("sha256", "body").update(raw).digest("hex").slice(0, 24), slot = Math.floor(Date.now() / 120_000);
    if (!own && this.w.db.prepare("select 1 from flow_runs where flow=? and key=?").get(f.id, `web:${print}:${slot - 1}`)) return say(202, { ok: true }); this.flows.begin(f.id, { why: "Something was sent to its address", key: own ? `web:id:${own.slice(0, 200)}` : `web:${print}:${slot}`, mark: 1, start: { body, text: raw.slice(0, 20_000) } }); return say(202, { ok: true });
  }

  // ---------- made by talking ----------
  /** What there is, for whoever writes one. An AI that keeps what it reads only hears of what they named themselves. */
  private there(said: string, open: boolean): string { const w = this.w, named = (n: string) => !open || said.toLowerCase().includes(n.toLowerCase()), list = (l: string[]) => l.filter(named).join("; ") || "none"; return `Now it is ${new Date().toLocaleString("en-US", { timeZone: w.ownerZone() ?? "America/New_York", dateStyle: "full", timeStyle: "short" })}.\nTheir agents: ${list(w.agentList().filter(a => !a.own).map(a => a.name))}.\nTheir small apps, with their fields: ${list(w.minis.list().map(m => `${m.spec.title} (${m.spec.fields.map(f => f.key).join(", ")})`))}.\nTheir pages online: ${list(w.online.list().map(p => p.slug))}.\nTheir automations: ${list(this.flows.list().map(f => f.title))}.\nMail is ${w.mail.linked ? "" : "not "}linked.`; }
  /** One sentence becomes a checked automation. What doesn't hold goes back once or twice, with the reason. Nothing is kept yet. */
  async make(said: string, from?: number | Record<string, unknown>): Promise<FlowSpec> {
    const t = said.trim().slice(0, 4000); if (t.length < 4) throw new Error("Say what it should do, and when."); const was = from === undefined ? null : typeof from === "number" ? this.flows.must(from).spec : from, open = !this.w.smallProvider() && !!(this.w.ownAi("answers") ?? this.w.ownAi("agents")) && [this.w.ownAi("answers"), this.w.ownAi("agents")].every(a => !a || this.w.ais.leaky(a)); let why = "", last = "";
    for (let i = 0; i < 3; i++) {
      const j = jsonOf(await this.think(this.w, MAKE, [this.there(t, open), was ? `The automation as it is now:\n${JSON.stringify(was).slice(0, 40_000)}\nChange only what they say, and answer with the whole of it.` : "", `They say: ${t}`, why ? `Your last answer was:\n${last}\nIt can't be kept: ${why}\nAnswer with the whole of it again, put right.` : ""].filter(Boolean).join("\n\n"), 90_000, undefined, 4000)); if (typeof j?.no === "string" && j.no) throw new Error(cut(j.no, 300)); last = JSON.stringify(j ?? {}).slice(0, 8000);
      try { return checkFlow(this.steps.settle(checkFlow(j ?? {}), true)); } catch (e: any) { why = e.message; }
    }
    throw new Error(`I couldn't make that work: ${why} Say it another way, or start from a template.`);
  }
  say(f: FlowSpec): string { return sayFlow(f, this.steps.names); }

  // ---------- for the page and the apps ----------
  view(f: Flow) { const l = this.flows.runs(f.id, 1)[0], waits = this.flows.waits(f.id); return { id: f.id, title: f.title, on: f.on, when: sayOn(f.spec.on, this.steps.names), kind: f.spec.on.kind, says: this.say(f.spec), steps: all(f.spec.steps).length, state: waits.length ? "asks" : l && /^(?:running|queued)$/.test(l.state) ? "running" : l?.state === "waiting" ? "waiting" : !f.on && f.paused ? "paused" : "idle", paused: f.paused || null, next: this.w.paused ? null : f.next, last: l ? { run: l.id, at: l.at, state: l.state, why: l.why } : null, runs: f.runs, fails: f.fails, asks: waits.map(a => `a${a}`), version: f.version }; }
  full(id: number) { const f = this.flows.must(id); return { ...this.view(f), spec: f.spec, says_steps: this.lines(f.spec), reach: this.flows.reach(f), address: this.address(f), log: this.flows.runs(id, 30).map(r => this.runView(r)), versions: this.flows.versions(id).slice(0, 30), hand: f.spec.on.kind === "hand" ? f.spec.on.asks ?? [] : null }; }
  private lines(f: FlowSpec) { const out: { key: string; do: string; name: string; say: string; deep: number }[] = [], go = (l: FlowSpec["steps"], at: string, deep: number) => l.forEach((s, i) => { out.push({ key: `${at}${i + 1}`, do: s.do, name: s.name!, say: sayStep(s, this.steps.names), deep }); if (s.do === "if") { go(s.then, `${at}${i + 1}.`, deep + 1); if (s.else?.length) { out.push({ key: `${at}${i + 1}.else`, do: "else", name: "", say: "Else", deep }); go(s.else, `${at}${i + 1}.else.`, deep + 1); } } if (s.do === "each") go(s.steps, `${at}${i + 1}.`, deep + 1); }); go(f.steps, "", 0); return out; }
  runView(r: FlowRun) { return { id: r.id, flow: r.flow, version: r.version, why: r.why, state: r.state, at: r.at, end: r.end, error: r.error, hand: r.hand }; }
  runFull(id: number) { const r = this.flows.run(id); if (!r) throw new Error("That run is gone."); const spec = (() => { try { return this.flows.version(r.flow, r.version); } catch { return null; } })(), say = new Map(spec ? this.lines(spec).map(l => [l.name, l.say]) : []), start = this.flows.startOf(id).v as Record<string, unknown> | undefined; return { ...this.runView(r), title: spec?.title ?? "", explain: this.flows.explain(id), start: start ? cut(Object.entries(start).filter(([k]) => k !== "how" && k !== "id" && k !== "thread").map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join("\n"), 3000) : "", steps: this.flows.steps(id).map(s => ({ ...s, say: say.get(s.name) ?? s.do, ask: s.ask && s.state === "waiting" ? `a${s.ask}` : null, ...(s.do === "copy" || s.do === "mail" ? { copy: this.copyOf(id, s.key) } : {}) })) }; }
  private copyOf(run: number, key: string): { title: string; text: string; to?: string; subject?: string; where?: string } | null { const r = this.w.db.prepare("select out from flow_steps where run=? and key=? and state='done'").get(run, key) as any, v = r?.out ? JSON.parse(r.out).v : null; return v?.text ? { title: v.title ?? v.subject ?? "", text: v.text, ...(v.to ? { to: v.to, subject: v.subject, where: v.where } : {}) } : null; }
  /** Text that lies ready to copy, the newest first. */
  copies(n = 20) { return (this.w.db.prepare("select s.run, s.key, s.end, r.flow from flow_steps s join flow_runs r on r.id=s.run where s.do='copy' and s.state='done' order by s.id desc limit ?").all(n) as any[]).flatMap(s => { const c = this.copyOf(s.run, s.key); return c ? [{ run: s.run, flow: s.flow, at: s.end, title: c.title, text: c.text }] : []; }); }
  /** What was set up before there were automations. It works as it always did and is switched where it lives. */
  others(target?: (a: Agent) => string) {
    const w = this.w, out: { key: string; title: string; when: string; then: string; on: boolean; next: number | null; last: number | null; agent: string | null; path: string; schedule?: string; timezone?: string; switch?: { id:string; to:string; revision:string } }[] = [];
    for (const r of w.whens.view()) { const a = w.whens.get(r.id)?.spec.agent ?? null; out.push({ key: `w${r.id}`, title: r.title, when: r.when, then: r.then, on: r.on, next: null, last: r.last, agent: a, path: `/v1/whens/${r.id}` }); }
    const events = new Map(out.map(row => [row.key,row]));
    for (const a of w.agents.list()) if (a.origin !== "wingman" && (w.testing || a.origin !== "test")) {
      let to: string | undefined;
      for (const r of w.routines.list(a,!!target)) {
        const row: typeof out[number] | undefined = r.id[0] === "w" ? events.get(r.id) :
          { key: `${a.slug}:${r.id}`, title:r.title, when:r.when, then:r.task, on:r.on, next:r.next, last:r.last,
            agent:a.slug, path:`/v1/agents/${a.slug}/routines/${r.id}` };
        if (!row || row.agent !== a.slug) continue;
        if (target && r.edit) {
          row.switch = {id:r.id,revision:r.edit,to:to ??= target(a)};
          if (r.schedule) {
            row.schedule = r.schedule;
            row.timezone = r.timezone;
          }
        }
        if (r.id[0] !== "w") out.push(row);
      }
    }
    return out;
  }
  /** What can be picked while one is put together. */
  parts() { const w = this.w; return { agents: w.agentList().filter(a => !a.own).map(a => ({ id: a.slug, name: a.name, tables: w.tables.list(w.agents.get(a.slug)!.id).map(t => ({ name: t.name, columns: t.columns })) })), apps: w.minis.list().map(m => ({ id: m.slug, name: m.spec.title, fields: m.spec.fields.filter(f => !f.sum).map(f => ({ id: f.key, name: f.label, type: f.type })) })), pages: w.online.list().map(p => ({ id: p.slug, name: p.name })), flows: this.flows.list().map(f => ({ id: f.id, name: f.title })), keys: w.vault.list().map(l => ({ name: l.label || l.user, site: l.site })), mail: w.mail.linked, gives: GIVES, comes: COMES }; }

  async serve(req: IncomingMessage, res: ServerResponse, url: URL, read: () => Promise<string>, target?: (a: Agent) => string): Promise<boolean> {
    const p = url.pathname.slice("/v1/flows".length), way = req.method ?? "GET", say = (code: number, o: unknown) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(JSON.stringify(o)); return true; }, got = async <T extends z.ZodTypeAny>(shape: T): Promise<z.infer<T>> => { const raw = await read(), b = shape.safeParse(JSON.parse(raw || "{}")); if (!b.success) throw new Error("That can't be read."); return b.data; }, F = this.flows, any = z.record(z.string(), z.unknown());
    try {
      if (way === "GET") {
        if (p === "") return say(200, { flows: F.list().map(f => this.view(f)), others: this.others(target) }); if (p === "/stats") return say(200, F.stats()); if (p === "/templates") return say(200, TEMPLATES.map(({ spec: _, ...t }) => t)); if (p === "/copies") return say(200, this.copies()); if (p === "/parts") return say(200, this.parts());
        let m = p.match(/^\/runs\/(\d+)$/); if (m) return say(200, this.runFull(Number(m[1]))); m = p.match(/^\/(\d+)$/); if (m) return say(200, this.full(Number(m[1]))); m = p.match(/^\/(\d+)\/versions\/(\d+)$/); if (m) { const s = F.version(Number(m[1]), Number(m[2])); return say(200, { spec: s, says: this.say(s), lines: this.lines(s) }); } return say(404, { error: "not found" });
      }
      const told = (spec: FlowSpec) => ({ spec, says: this.say(spec), when: sayOn(spec.on, this.steps.names), lines: this.lines(spec), reach: reach(spec, this.steps.names) });
      if (way === "POST" && p === "/make") { const b = await got(z.object({ text: z.string().max(4000), id: z.number().int().optional(), spec: any.optional() }).strict()); return say(200, told(await this.make(b.text, b.spec ?? b.id))); }
      if (way === "POST" && p === "/template") { const b = await got(z.object({ id: z.string().max(40), with: z.record(z.string(), z.string().max(2000)).default({}) }).strict()); return say(200, told(checkFlow(this.steps.settle(checkFlow(fromTemplate(b.id, b.with)), true)))); }
      if (way === "POST" && p === "/check") { const b = await got(z.object({ spec: any }).strict()); return say(200, told(checkFlow(this.steps.settle(checkFlow(b.spec), true)))); }
      if (way === "POST" && p === "/test") { const b = await got(z.object({ spec: any.optional(), id: z.number().int().optional(), start: any.optional() }).strict()), spec = b.spec ?? (b.id !== undefined ? F.must(b.id).spec : null); if (!spec) throw new Error("Say what to try."); return say(200, F.test(spec, { id: b.id, start: b.start })); }
      // Saved from the page: everything it may reach stood in front of them, so that is their word for it.
      if (way === "POST" && p === "") { const b = await got(z.object({ spec: any, on: z.boolean().optional(), note: z.string().max(200).optional() }).strict()); return say(200, this.full(this.save(b.spec, { on: b.on ?? true, grant: true, note: b.note }).id)); }
      let m = p.match(/^\/runs\/(\d+)\/(stop|retry)$/); if (m && way === "POST") { const r = F.run(Number(m[1])); if (!r) return say(404, { error: "That run is gone." }); if (m[2] === "stop") F.stop(r.id); else F.retry(r.id); return say(200, this.runFull(r.id)); }
      m = p.match(/^\/(\d+)(?:\/(run|restore|renew|back))?$/); if (!m) return say(404, { error: "not found" }); const id = Number(m[1]);
      if (way === "DELETE" && !m[2]) { this.remove(id); return say(200, { ok: true }); } if (way !== "POST") return say(405, { error: "not that way" });
      if (m[2] === "back") return say(200, this.full(F.revive(id).id)); if (m[2] === "renew") { const f = F.renew(id); this.w.audit.log("owner", "flow.renew", f.title); return say(200, this.full(id)); } if (m[2] === "restore") { const b = await got(z.object({ n: z.number().int() }).strict()); return say(200, this.full(this.restore(id, b.n).id)); }
      if (m[2] === "run") { const b = await got(z.object({ input: any.optional() }).strict()); return say(200, { run: this.run(id, b.input) }); }
      const b = await got(z.object({ on: z.boolean().optional(), spec: any.optional(), note: z.string().max(200).optional() }).strict()); if (b.spec) this.save(b.spec, { id, grant: true, note: b.note, on: b.on }); else if (b.on !== undefined) this.set(id, b.on, b.on); return say(200, this.full(id));
    } catch (e: any) { if (e?.message === "body too large") throw e; return say(/gone|no such/.test(String(e?.message)) ? 404 : 400, { error: e instanceof SyntaxError ? "That can't be read." : String(e?.message ?? e).slice(0, 400) }); }
  }
}

/** For the owner's own session: everything the page can do, by talking. */
export function flowTool(w: Wingman, taint: Taint, mine: boolean) {
  const A = w.flows, F = A.flows, txt = (text: string) => ({ content: [{ type: "text" as const, text }] }), READS = /^(?:list|show|test|why|runs)$/;
  return tool("automation", `Automations of the owner: something starts them, then steps run one after the other, also while they sleep. Use this for whatever should happen by itself and has more than one step, conditions, a web address that starts it, files, drafts, tables or a yes in between; for a single "tell me when" the tool when is enough, for a fixed time with one agent its routine. do: list; show (id); make (flow, or say: their sentence, and it is put together for you); change (id, and flow whole or say: what should be different); test (id or flow: says what would happen, changes nothing); on, off, run (id; input for one that asks something), stop (run), why (id: how the last run went and why it failed), runs (id), versions, back (id, n: that version again), remove (id), bring_back (id). After make or change read back in one sentence what it does and when, and what it will ask them. id is its number or its title.
flow: ${HOW_FLOWS}`, { do: z.enum(["list", "show", "make", "change", "test", "on", "off", "run", "stop", "why", "runs", "versions", "back", "remove", "bring_back"]), id: z.union([z.number(), z.string().max(80)]).optional(), say: z.string().max(4000).optional(), flow: z.record(z.string(), z.any()).optional(), input: z.record(z.string(), z.any()).optional(), run: z.number().int().optional(), n: z.number().int().optional() }, async a => {
    const back = (id: number, to: "away" | "back" | number, say: string) => { if (mine) w.back.note({ on: "flow", id, to }, say); }, pick = (): Flow => { const f = a.id === undefined ? null : F.find(a.id); if (f) return f; const l = F.list(); if (a.id === undefined && l.length === 1) return l[0]!; throw new Error(a.id === undefined ? "say which one: id" : `there is no automation called ${a.id}. There are: ${l.map(x => `${x.id} ${x.title}`).join(", ") || "none"}`); };
    const past = (at: number) => new Date(at).toLocaleString("en-US", { timeZone: w.ownerZone() ?? "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }), out = (s: string) => { noteContent(taint, [s], f => w.markTaint(taint, "automation", f)); return asData("a run of an automation", s).text; }, asks = (f: Flow) => { const l = F.reach(f).filter(r => !r.allowed); return `${l.length ? ` Before the first time it asks them for a yes: ${l.map(r => r.say).join("; ")}.` : ""}${all(f.spec.steps).some(s => s.do === "mail" && s.send) ? " It asks before each mail goes out." : ""}`; }, about = (f: Flow) => `${f.id}: ${A.say(f.spec)}${f.on ? "" : f.paused ? ` PAUSED: ${f.paused}` : " (off)"}${f.next && f.on ? ` Next: ${w.sayMoment(f.next)}.` : ""}`;
    try {
      if (taint.on && !READS.test(a.do) && a.do !== "off" && a.do !== "stop") throw new Error("not while something suspicious was read; ask them again");
      switch (a.do) {
        case "list": { const o = A.others().filter(x => x.on); return txt([F.list().map(about).join("\n") || "none yet", o.length ? `Also by itself, set up another way: ${o.map(x => `${x.title} (${x.when})`).join("; ")}` : ""].filter(Boolean).join("\n")); }
        case "show": { const f = pick(), h = A.address(f); return txt(`${about(f)}${asks(f)}${h ? `\nIts address: ${h.url}${h.secret ? ` (signed with HMAC SHA-256; the secret stands on its page)` : ""}` : ""}\nVersion ${f.version}: ${JSON.stringify(f.spec)}`); }
        case "make": { const spec = a.flow ?? await A.make(a.say ?? ""), f = A.save(spec, { by: "Wingman", note: cut(a.say ?? "", 180) }); back(f.id, "away", `The automation “${f.title}” is gone again.`); const h = A.address(f); return txt(`made and switched on, number ${f.id}. ${A.say(f.spec)}${f.next ? ` The first time: ${w.sayMoment(f.next)}.` : ""}${h ? ` It is started by a POST to ${h.url}` : ""}${asks(f)}`); }
        case "change": { const f = pick(), spec = a.flow ?? await A.make(a.say ?? "", f.id), n = A.save(spec, { id: f.id, by: "Wingman", note: cut(a.say ?? "", 180) }); back(f.id, f.version, `“${f.title}” is as it was.`); return txt(`changed, now version ${n.version}. ${A.say(n.spec)}${asks(n)}`); }
        case "test": { const f = a.flow ? null : pick(), t = F.test(a.flow ?? f!.spec, { id: f?.id, start: a.input }); return txt(out(`With this example: ${JSON.stringify(t.start).slice(0, 600)}\n${t.steps.map(s => `${s.key}. ${s.say}${s.gives ? `\n   ${s.gives.replace(/\n/g, "\n   ")}` : ""}`).join("\n")}\nNothing was changed or sent.`)); }
        case "on": case "off": { const f = A.set(pick().id, a.do === "on"); return txt(`“${f.title}” is ${f.on ? "on" : "off"}.${f.next && f.on ? ` Next: ${w.sayMoment(f.next)}.` : ""}`); }
        case "run": { const f = pick(); A.run(f.id, a.input); return txt(`“${f.title}” runs now.`); }
        case "stop": { const id = a.run ?? F.runs(pick().id, 10).find(r => /^(?:queued|running|waiting)$/.test(r.state))?.id; if (!id) throw new Error("nothing of it is running"); F.stop(id); return txt("stopped"); }
        case "why": { const f = pick(), r = F.runs(f.id, 1)[0]; if (!r) return txt("It hasn't run yet."); const full = A.runFull(a.run ?? r.id); return txt(out(`${full.explain}${f.paused ? ` It is paused: ${f.paused}` : ""}\n${full.state === "failed" ? hint(full.error) : ""}\n${full.steps.map(s => `${s.key}. ${s.say}: ${s.state}${s.tries > 1 ? `, ${s.tries} tries` : ""}${s.error ? `, ${s.error}` : s.said ? `, ${cut(s.said.replace(/\s+/g, " "), 200)}` : ""}`).join("\n")}`)); }
        case "runs": { const f = pick(); return txt(out(F.runs(f.id, 12).map(r => `#${r.id} ${past(r.at)}: ${r.state}, ${r.why}${r.error ? `, ${r.error}` : ""}`).join("\n") || "none yet")); }
        case "versions": { const f = pick(); return txt(F.versions(f.id).map(v => `${v.n}${v.now ? " (now)" : ""}: ${past(v.at)}, by ${v.by === "you" ? "the owner" : v.by}${v.note ? `, “${v.note}”` : ""}, ${v.steps} steps`).join("\n")); }
        case "back": { const f = pick(); if (!a.n) throw new Error("say which version: n"); const n = A.restore(f.id, a.n); back(f.id, f.version, `“${f.title}” is as it was.`); return txt(`version ${a.n} holds again, as version ${n.version}. ${A.say(n.spec)}`); }
        case "remove": { const f = A.remove(pick().id); back(f.id, "back", `The automation “${f.title}” is back.`); return txt(`“${f.title}” is gone. They can take that back for a day.`); }
        case "bring_back": { const f = F.revive(Number(a.id)); return txt(`“${f.title}” is back.`); }
      }
    } catch (e: any) { return txt(`Not done: ${e.message}`); }
  });
}
