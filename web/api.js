// What this page knows, and how it stays true: the server is asked once, and an open connection says what changed. Nothing of it is kept in
// the browser. The key of this computer is a cookie that no script can read, this one included.
import { plain } from "./dom.js";

export const sample = typeof location !== "undefined" && location.pathname === "/app" && new URLSearchParams(location.search).get("sample") === "1";
export const S = { ready: false, online: false, home: null, turns: [], agents: new Map(), /** null: this brain knows no groups. */ groups: null, /** Who does what. null: not known, or this brain has no board. */ board: null, talks: new Map(), confirms: [], rules: [], live: new Map(), steps: new Map(), minis: [], guest: false, tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
const hears = new Set(); let due = 0;
/** Called after anything changed, once for many changes. */
export const onChange = f => { hears.add(f); return () => hears.delete(f); };
export function changed(what = "") { for (const f of hears) f(what); }
const soon = what => { if (!due) due = requestAnimationFrame(() => { due = 0; changed(what); }); };

export class Out extends Error {}
export async function api(path, { method, body, raw, headers, signal } = {}) {
  if (sample) {
    const { sampleData } = await import("./sample.js");
    const result = structuredClone(sampleData(path, method ?? (body !== undefined || raw ? "POST" : "GET"), body));
    if (path === "/v1/confirm") { await loadHome(); await loadAgent("posy"); await loadBoard(); }
    return result;
  }
  let r; try { r = await fetch(path, { method: method ?? (body !== undefined || raw ? "POST" : "GET"), credentials: "same-origin", signal, headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) }); }
  catch (e) { if (e.name === "AbortError") throw e; throw new Error("Wingman can't be reached. Check the internet connection."); }
  if (r.status === 401) { out(); throw new Out("This computer is signed out."); }
  const j = (r.headers.get("content-type") ?? "").includes("json") ? await r.json().catch(() => ({})) : r;
  if (!r.ok) throw Object.assign(new Error(j.error || "That didn't work."), { status: r.status }); return j;
}
/** Whether the brain knows this at all. Asked once. */
const knows = new Map(); export const have = path => { if (!knows.has(path)) knows.set(path, api(path).then(() => true, e => e.status !== 404)); return knows.get(path); };
let out = () => {}; export const onOut = f => { out = f; };

// ---------- the talk ----------
const mine = t => t.from === "you" || t.from === "elsewhere";
/** What was asked and what became of it. A question without an answer that is not old is still being worked on. */
function turnOf(r) {
  const had = S.turns.find(t => t.id === r.id), running = r.done_ms == null && !r.reply && Date.now() - r.ts < 20 * 60_000 && r.ok == null;
  return { id: r.id, ts: r.ts, text: r.text, reply: r.reply ?? "", ok: r.ok !== 0, error: r.error, running, cards: r.cards ?? [], back: r.back, lane: r.lane, steps: had?.steps ?? S.steps.get(r.id) ?? [], told: r.told, voice: had?.voice, here: had?.here, pictures: had?.pictures };
}
export async function loadTurns(n = 40) {
  const rows = await api(`/v1/tasks?n=${n}`), here = rows.filter(r => mine(r) && r.text && !(r.lane === "control" && !r.reply)).map(turnOf).reverse(), known = new Set(here.map(t => t.id));
  S.turns = [...here, ...S.turns.filter(t => !known.has(t.id) && (t.running || typeof t.id === "string"))].sort((a, b) => a.ts - b.ts); S.more = rows.length >= n; soon("talk");
}
export async function loadHome() { const h = await api("/v1/home"); S.home = h; S.guest = !!h.guest; S.minis = h.minis ?? []; S.confirms = h.approvals ?? []; S.groups = h.groups ?? null; soon("home"); }
export async function loadAgent(slug) { const a = await api(`/v1/agents/${slug}?n=80`); S.agents.set(slug, a); soon("agent"); return a; }
export async function loadGroup(slug) { const g = await api(`/v1/groups/${slug}?n=60`); S.talks.set(slug, g); if (g.unseen && watching.group === slug && !document.hidden) api(`/v1/groups/${slug}/seen`, { method: "POST" }).then(homeSoon, () => {}); soon("group"); return g; }
let homeAt = 0; const homeSoon = () => { clearTimeout(homeAt); homeAt = setTimeout(() => loadHome().catch(() => {}), 120); };
const laterAt = new Map(), later = (key, f) => { clearTimeout(laterAt.get(key)); laterAt.set(key, setTimeout(() => f().catch(() => {}), 200)); };
const agentSoon = slug => later(`a:${slug}`, async () => { if (watching.agent === slug) await loadAgent(slug); }), groupSoon = slug => later(`g:${slug}`, async () => { if (watching.group === slug) await loadGroup(slug); });
/** The board is asked for again after something changed, at most once a second, and only while it is looked at. */
let boardAt = 0, boardDue = 0, noBoard = false; export const looksAtBoard = { now: () => false };
export async function loadBoard() { if (noBoard) return; boardAt = Date.now(); try { S.board = await api("/v1/board"); soon("board"); } catch (e) { if (e.status === 404) noBoard = true; } }
export const boardSoon = () => { if (noBoard || boardDue || document.hidden || !looksAtBoard.now()) return; boardDue = setTimeout(() => { boardDue = 0; void loadBoard(); }, Math.max(150, 1000 - (Date.now() - boardAt))); };
/** Whose talk is open: an agent's, a group's, or neither. */
let watching = {}; export const watch = who => { watching = who ?? {}; }; const watchedSoon = () => { if (watching.agent) agentSoon(watching.agent); if (watching.group) groupSoon(watching.group); };

export async function say(text, { pictures, voice = false } = {}) {
  const ref = crypto.randomUUID(), t = { id: ref, ts: Date.now(), text, reply: "", ok: true, running: true, steps: [], cards: [], voice, pictures: pictures?.map(p => p.url), here: true }; S.turns.push(t); changed("sent");
  try { const r = await api("/v1/say", { body: { text, ack: true, ref, desk: true, tz: S.tz, ...(pictures?.length ? { pictures: pictures.map(p => p.data) } : {}) } }); const early = S.turns.find(x => x.id === r.id); if (early) S.turns = S.turns.filter(x => x !== early); t.id = r.id; if (sample) finish({ task: r.id, say: r.reply, ok: true }); if (early) Object.assign(t, { reply: early.reply, running: early.running, steps: early.steps, cards: early.cards }); /* What came in before its number was known here. */ if (!t.steps.length && S.steps.has(r.id)) t.steps = S.steps.get(r.id); if (!t.reply && S.live.has(r.id)) t.reply = S.live.get(r.id); if (S.done?.has(r.id)) finish(S.done.get(r.id)); soon("talk"); return t; }
  catch (e) { Object.assign(t, { running: false, ok: false, reply: e.message }); soon("talk"); return t; }
}
function finish(e) {
  const t = S.turns.find(x => x.id === e.task); (S.done ??= new Map()).set(e.task, e); if (S.done.size > 50) S.done.delete(S.done.keys().next().value); if (!t) return void loadTurns().catch(() => {});
  t.running = false; t.ok = e.ok; if (e.say) t.reply = e.say; if (e.open) openHere(t, e.open); S.live.delete(e.task); for (const f of answered) f(t); setTimeout(() => loadTurns().catch(() => {}), 300);
}
/** A page that was asked for here, and only here. */
function openHere(t, url) { if (!t.here || Date.now() - t.ts > 15_000 || !/^https:\/\//.test(url)) return; t.here = false; const x = window.open(url, "_blank"); if (x) x.opener = null; }
const answered = new Set(); /** An answer is whole. */ export const onAnswer = f => { answered.add(f); };
const flowed = new Set(); /** Something moved in the automations. */ export const onFlows = f => { flowed.add(f); return () => flowed.delete(f); };
const held = new Set(); /** The key for talking is held on this computer, or let go. */ export const onHeld = f => { held.add(f); };
const spoken = new Set(); /** Something has to be said out loud. */ export const onSpeak = f => { spoken.add(f); };

// What is only plumbing is no news to anybody. The same list as in the app (Job.swift).
const PLUMBING = ["screen task", "screen read", "tap:", "recall", "remember:", "project list", "project upsert", "project run", "metric record", "report:", "recent tasks", "rule list", "rule propose", "heard “", "using chatgpt", "verifying the result", "reading controls", "checking the selected", "checking the text field", "inspecting the screen", "looking up saved", "planning the steps", "running a check"];
export function shown(step) { const t = plain(step), low = t.toLowerCase(); return !t || low === "working" || low === "thinking" || t.includes("_") || PLUMBING.some(p => low.startsWith(p)) || /\b(?:tact|mcp|toolsearch)\b/.test(low) ? null : t; }

// ---------- the open connection ----------
let ws = null, wait = 500, beat = 0;
function hear(e) {
  switch (e.type) {
    case "delta": S.live.set(e.task, (S.live.get(e.task) ?? "") + e.text); { const t = S.turns.find(x => x.id === e.task); if (t) t.reply = S.live.get(e.task); } soon("delta"); break;
    case "done": finish(e); soon("talk"); break;
    case "ack": if (!S.turns.some(t => t.id === e.task)) setTimeout(() => { if (!S.turns.some(t => t.id === e.task)) loadTurns().catch(() => {}); }, 400); break;
    case "step": {
      const w = shown(e.text); if (!w) break;
      if (e.task) { const l = S.steps.get(e.task) ?? []; if (l.at(-1) !== w) l.push(w); S.steps.set(e.task, l); if (S.steps.size > 60) S.steps.delete(S.steps.keys().next().value); const t = S.turns.find(x => x.id === e.task); if (t) t.steps = l; }
      if (e.qid) { const a = S.home?.agents.find(x => x.run === e.qid); if (a) { a.step = w; const o = S.agents.get(a.slug); if (o) (o.steps ??= []).at(-1) !== w && o.steps.push(w); } } soon("step"); break;
    }
    case "card": if (e.agent && watching.agent === e.agent) agentSoon(e.agent); else if (e.task) { const t = S.turns.find(x => x.id === e.task); if (t && !t.cards.some(c => c.id === e.id)) t.cards = [...t.cards, { id: e.id, card: e.card, state: e.state ?? {} }]; soon("talk"); } break;
    case "confirm": case "confirm-closed": case "agents": case "reminders": case "lock": case "notice": case "mail": case "groups": homeSoon(); watchedSoon(); boardSoon(); if (e.type === "mail") soon("mail"); break;
    case "flows": for (const f of [...flowed]) f(); break;
    case "minis": homeSoon(); soon("minis"); break;
    case "rule-proposed": S.rules = [...S.rules.filter(r => r.id !== e.id), e]; soon("rules"); break;
    case "back": { const t = S.turns.find(x => x.id === e.task); if (t) t.back = e.id; soon("talk"); break; }
    case "speak": for (const f of spoken) f(e); break;
    case "talk": for (const f of held) f(e); break;
    case "notes": case "looks": case "doors": case "whens": case "ais": case "tact": case "linked": soon(e.type); break;
  }
}
export function send(m) { if (ws?.readyState === 1) { ws.send(JSON.stringify(m)); return true; } return false; }
export function connect() {
  if (sample) { S.online = true; S.ready = true; return; }
  clearTimeout(beat); if (ws) { ws.onclose = null; ws.close(); }
  const sock = ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/v1/dot?device=computer`);
  sock.onopen = () => { const again = S.ready; S.online = true; S.ready = true; wait = 500; sock.send(JSON.stringify({ type: "hello", notifies: false })); if (again) void refresh(); soon("online"); };
  sock.onmessage = m => { let e; try { e = JSON.parse(m.data); } catch { return; } hear(e); };
  sock.onclose = () => { if (ws !== sock) return; S.online = false; soon("online"); beat = setTimeout(() => { api("/v1/home").then(h => { S.home = h; connect(); }, e => { if (!(e instanceof Out)) { wait = Math.min(wait * 1.7, 15_000); sock.onclose(); } }); }, wait); };
}
export const refresh = () => Promise.all([loadHome(), looksAtBoard.now() ? loadBoard() : null, loadTurns(), watching.agent ? loadAgent(watching.agent) : null, watching.group ? loadGroup(watching.group) : null]).catch(() => {});
export function hangUp() { clearTimeout(beat); if (ws) { ws.onclose = null; ws.close(); ws = null; } S.ready = false; }
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.ready) { if (ws?.readyState !== 1) connect(); else void refresh(); } });

// ---------- answers to questions ----------
export async function answer(id, ok, always = false) { S.confirms = S.confirms.filter(c => c.id !== id); soon("home"); try { await api("/v1/confirm", { body: { id, ok, ...(always ? { always: true } : {}) } }); } finally { homeSoon(); } }
export async function toAgent(slug, text) { const a = S.agents.get(slug); if (a) { a.messages.push({ id: `n${Date.now()}`, ts: Date.now(), who: "owner", text }); a.steps = []; soon("agent"); } await api(`/v1/agents/${slug}/say`, { body: { text } }); homeSoon(); agentSoon(slug); }
export async function toGroup(slug, text) { const g = S.talks.get(slug); if (g) { g.messages.push({ id: `n${Date.now()}`, ts: Date.now(), who: "owner", agent: null, text, to: [] }); soon("group"); } await api(`/v1/groups/${slug}/say`, { body: { text } }); homeSoon(); groupSoon(slug); }
/** What it hasn't read yet: read it now and not when it is done, or give it back. */
export const tellNow = async slug => { await api(`/v1/agents/${slug}/now`, { method: "POST" }); homeSoon(); await loadAgent(slug); };
export const takeBack = async (slug, id) => { const { text } = await api(`/v1/agents/${slug}/waiting/${id}`, { method: "DELETE" }); await loadAgent(slug); return text; };
export const homeNow = homeSoon;
