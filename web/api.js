// What this page knows, and how it stays true: the server is asked once, and an open connection says what changed. Nothing of it is kept in
// the browser. The key of this computer is a cookie that no script can read, this one included.
import { plain } from "./dom.js";

export const sample = typeof location !== "undefined" && location.pathname === "/app" && new URLSearchParams(location.search).get("sample") === "1";
export const S = { ready: false, online: false, home: null, turns: [], openWork: false, checkWork:false, agents: new Map(), /** null: this brain knows no groups. */ groups: null, /** Who does what. null: not known, or this brain has no board. */ board: null, talks: new Map(), confirms: [], rules: [], live: new Map(), steps: new Map(), minis: [], guest: false, tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
const hears = new Set(); let due = 0;
/** Called after anything changed, once for many changes. */
export const onChange = f => { hears.add(f); return () => hears.delete(f); };
export function changed(what = "") { for (const f of hears) f(what); }
// A general repaint can be pending when the last words arrive. Keep a
// separate signal so an open Notes page reads once even across a reconnect.
let noteFrame=0;
function notesSoon(){
  if(!noteFrame)noteFrame=requestAnimationFrame(()=>{noteFrame=0;changed("notes")});
}
const soon = what => { if (!due) due = requestAnimationFrame(() => { due = 0; changed(what); }); };

export class Out extends Error {}
export async function api(path, { method, body, raw, headers, signal, cache, onHeaders } = {}) {
  if (sample) {
    const { sampleData } = await import("./sample.js");
    const result = structuredClone(sampleData(path, method ?? (body !== undefined || raw ? "POST" : "GET"), body));
    if (path === "/v1/confirm") { await loadHome(); await loadAgent("posy"); await loadBoard(); }
    return result;
  }
  const scope = chatScope;
  let r; try { r = await fetch(path, { method: method ?? (body !== undefined || raw ? "POST" : "GET"), credentials: "same-origin", signal, cache, headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) }); }
  catch (e) { if (e.name === "AbortError") throw e; throw new Error("Wingman can't be reached. Check the internet connection."); }
  if (r.status === 401) { if (scope === chatScope) out(); throw new Out("This computer is signed out."); }
  const j = (r.headers.get("content-type") ?? "").includes("json") ? await r.json().catch(() => ({})) : r;
  if (!r.ok) throw Object.assign(new Error(j.error || "That didn't work."), {
    status: r.status, beforeDispatch: r.status === 409 && j.beforeDispatch === "model",
    ...(path === "/v1/ais" && r.status === 409 && Number.isSafeInteger(j.original) ? {original:j.original} : {})
  });
  onHeaders?.(r.headers);
  return j;
}
/** Whether the brain knows this at all. Asked once. */
const knows = new Map(); export const have = path => { if (!knows.has(path)) knows.set(path, api(path).then(() => true, e => e.status !== 404)); return knows.get(path); };
let out = () => {}; export const onOut = f => { out = f; };

// ---------- the talk ----------
const mine = t => t.from === "you" || t.from === "elsewhere";
/** What was asked and what became of it. A question without an answer that is not old is still being worked on. */
function turnOf(r, had) {
  const uncertain = r.workState === "uncertain";
  const settled = r.done_ms != null || r.ok != null;
  // A history request can return an in-flight snapshot after the live result arrived.
  if (had?.settled && !settled && !uncertain) return had;
  const running = !uncertain && !settled && !r.reply && Date.now() - r.ts < 20 * 60_000;
  const reply = uncertain ? "Outcome unknown. Check Tasks before trying again." : r.reply || (running && S.live.get(r.id)) || "";
  return Object.assign(had ?? {}, { id: r.id, ref: r.from==="you" ? r.client_ref ?? had?.ref : undefined,
    ts: r.ts, text: r.text, reply, ok: !uncertain && r.ok !== 0,
    error: r.error, running, settled, cards: r.cards ?? [], back: r.back, lane: r.lane,
    steps: S.steps.get(r.id) ?? had?.steps ?? [], told: r.told });
}
let chatScope = 0, historyRead = 0, historyApplied = 0;
let pageAway = false;
const pendingHistory = new Set();
function historySoon(delay, needsRead = () => true) {
  if (pageAway) return;
  const scope = chatScope;
  const timer = setTimeout(() => {
    pendingHistory.delete(timer);
    if (!pageAway && scope === chatScope && needsRead()) void loadTurns().catch(() => {});
  }, delay);
  pendingHistory.add(timer);
}
export async function loadTurns(n = 40) {
  if (pageAway) return;
  const scope = chatScope, read = ++historyRead, pending = new AbortController();
  let active, check, rows;
  pageReads.add(pending);
  try {
    rows = await api(`/v1/tasks?n=${n}`, { cache:"no-store", signal:pending.signal, headers:{"x-wingman-main-chat":"1"},
      onHeaders:h => { active = h.get("x-wingman-open-work"); check = h.get("x-wingman-check-work"); } });
  } finally { pageReads.delete(pending); }
  if (pending.signal.aborted || scope !== chatScope || read < historyApplied || !Array.isArray(rows)) return;
  historyApplied = read;
  // A server that predates the scoped read can still mark linked jobs. Never
  // infer a project from its wording or hide an ordinary send without evidence.
  const job = r => r.from === "you" && Number.isSafeInteger(r.id) && r.id > 0 &&
    typeof r.client_ref === "string" && /^[\w-]{8,80}$/.test(r.client_ref) &&
    ["running","queued","waiting","completed","cancelled","failed","uncertain"].includes(r.workState);
  S.openWork = active === "1" || (active !== "0" && rows.some(r => job(r) && ["running","queued","waiting"].includes(r.workState)));
  S.checkWork = check === "1" || (check !== "0" && rows.some(r => job(r) && r.workState === "uncertain"));
  // The server can commit before the HTTP reply, or the reply can be lost. Adopt the
  // durable ID on the original object so a late callback sees the same disposition.
  const previous = new Map(S.turns.map(t => [t.id, t]));
  const here = rows.filter(r => mine(r) && !job(r) && r.text && !(r.lane === "control" && !r.reply)).map(r => {
    const local = r.from === "you" && typeof r.client_ref === "string" && Number.isSafeInteger(r.id) && r.id > 0
      ? previous.get(r.client_ref) : undefined;
    return turnOf(r, previous.get(r.id) ?? local);
  }).reverse();
  const known = new Set(here.map(t => t.id));
  // Even an empty response may have started before a new message was sent.
  // Only a read begun after completion can retire that row from the recent window.
  const keep = S.turns.filter(t => !known.has(t.id) &&
    (t.running || typeof t.id === "string" || t.completedDuring >= read));
  S.turns = [...here, ...keep].sort((a, b) => a.ts - b.ts);
  S.more = rows.length >= n; soon("talk");
}
// A reconnect, a visibility change and a live notification can overlap. The
// last snapshot to arrive isn't necessarily the most recent one requested.
let homeRead = 0, homeApplied = 0;
const isRoute = route => typeof route?.reply === "string" && /^[0-9a-f]{64}$/.test(route.replyBinding);
// The empty chat and the header describe the same reviewed choice. A
// disconnected account is different from a fresh server with built-in tools.
export function replyState() {
  const route = S.replyRoute;
  if (sample) return "sample";
  if (!route || S.guest) return "plain";
  if (S.replyChanged) return "changed";
  if (route.name === "Reconnect ChatGPT") return "connect";
  if (S.replyIssue || route.ready === false) return "check";
  if (route.name === "No server AI") return "basic";
  return "selected";
}
export function replyStatus() {
  switch (replyState()) {
    case "changed": return "Review model";
    case "connect": case "check": return "Check reply model";
    case "basic": return "Built-in tools";
    default: return "Ready when you are";
  }
}
// A spoken message starts before permission or transcription completes.
// Seeing the same picker twice does not change its destination. Choosing
// another reply service and switching back still calls for a deliberate Send.
let replyRevision = 0;
export function watchSpokenReply() {
  const revision = replyRevision, scope = chatScope, stale = S.replyChanged;
  return () => scope === chatScope && revision === replyRevision && !stale && !S.replyChanged;
}
export function reviewReply(route) {
  if (!isRoute(route)) return;
  if (route.replyBinding !== S.replyBinding || S.replyChanged) replyRevision++;
  S.replyBinding = route.replyBinding;
  // Keep only what the header needs, never the model accounts catalogue.
  S.replyRoute = {name:route.reply, model:route.replyModel, ready:route.replyReady};
  S.replyChanged = false;
}
const pageReads = new Set();
export async function loadHome() {
  const scope = chatScope, read = ++homeRead, pending = new AbortController();
  pageReads.add(pending);
  try {
    const reviewed = S.replyBinding;
    const h = await api("/v1/home", { cache:"no-store", signal:pending.signal, headers:{"x-wingman-reply-view":"1"} });
    if (scope !== chatScope || pending.signal.aborted) throw new Out("This session ended.");
    if (read < homeApplied) return;
    homeApplied = read;
    // A later automatic refresh must never redirect an existing draft.
    // A different model becomes usable after the owner reviews it in Models.
    if (!h.guest && isRoute(h.replyRoute) && S.replyBinding === reviewed) {
      if (!reviewed) reviewReply(h.replyRoute);
      else {
        const changed = reviewed !== h.replyRoute.replyBinding;
        if (changed && !S.replyChanged) replyRevision++;
        S.replyChanged = changed;
      }
    }
    S.home = h; S.guest = !!h.guest; S.minis = h.minis ?? [];
    S.confirms = h.approvals ?? []; S.groups = h.groups ?? null; soon("home");
  } finally { pageReads.delete(pending); }
}
const latestAgentRead = new Map();
export async function loadAgent(slug, fileCheck) {
  const ticket = {}, scope = chatScope;
  latestAgentRead.set(slug, ticket);
  const {fileReceipt, ...a} = await api("/v1/agents/" + slug + "?n=80", { cache: "no-store",
    ...(fileCheck ? {headers:{"x-wingman-file-ref":fileCheck.ref},signal:fileCheck.signal} : {}) });
  if (scope === chatScope && fileCheck && fileReceipt === fileCheck.ref) fileCheck.received = true;
  if (scope !== chatScope || latestAgentRead.get(slug) !== ticket) return S.agents.get(slug) ?? {};
  S.agents.set(slug, a); soon("agent"); return a;
}
export async function loadGroup(slug) { const scope = chatScope, g = await api(`/v1/groups/${slug}?n=60`); if (scope !== chatScope) return {}; S.talks.set(slug, g); if (g.unseen && watching.group === slug && !document.hidden) api(`/v1/groups/${slug}/seen`, { method: "POST" }).then(homeSoon, () => {}); soon("group"); return g; }
let homeAt = 0; const homeSoon = () => { clearTimeout(homeAt); homeAt = setTimeout(() => loadHome().catch(() => {}), 120); };
const laterAt = new Map(), later = (key, f) => { clearTimeout(laterAt.get(key)); laterAt.set(key, setTimeout(() => f().catch(() => {}), 200)); };
const agentSoon = slug => later(`a:${slug}`, async () => { if (watching.agent === slug) await loadAgent(slug); }), groupSoon = slug => later(`g:${slug}`, async () => { if (watching.group === slug) await loadGroup(slug); });
/** The board is asked for again after something changed, at most once a second, and only while it is looked at. */
let boardAt = 0, boardDue = 0, noBoard = false; export const looksAtBoard = { now: () => false };
export async function loadBoard() { if (noBoard) return; boardAt = Date.now(); const scope = chatScope;
  try {
    const board = await api("/v1/board");
    if (scope === chatScope) { S.board = board; soon("board"); }
  } catch (e) { if (scope === chatScope && e.status === 404) noBoard = true; } }
export const boardSoon = () => { if (noBoard || boardDue || document.hidden || !looksAtBoard.now()) return; boardDue = setTimeout(() => { boardDue = 0; void loadBoard(); }, Math.max(150, 1000 - (Date.now() - boardAt))); };
/** Whose talk is open: an agent's, a group's, or neither. */
let watching = {}; export const watch = who => { watching = who ?? {}; }; const watchedSoon = () => { if (watching.agent) agentSoon(watching.agent); if (watching.group) groupSoon(watching.group); };

export async function say(text, { pictures, voice = false, blocked } = {}) {
  const scope = chatScope, ref = crypto.randomUUID();
  const t = { id: ref, ref, ts: Date.now(), text, reply: "", ok: true, running: true, steps: [], cards: [], voice, pictures: pictures?.map(p => p.url), here: true };
  S.turns.push(t); changed("sent");
  try {
    const r = await api("/v1/say", { body: { text, ack: true, ref, desk: true, tz: S.tz, replyBinding: S.replyBinding, ...(pictures?.length ? { pictures: pictures.map(p => p.data) } : {}) } });
    if (scope !== chatScope) return { running: false };
    if (!sample && (!Number.isSafeInteger(r.id) || r.id < 1)) throw new Error("Missing task ID");
    if (t.id !== ref && t.id !== r.id) return t;
    S.replyIssue = undefined;
    // Older servers may send a history row without the reference.
    const early = S.turns.find(x => x !== t && x.id === r.id);
    if (early) {
      if (!S.turns.includes(t)) return early;
      S.turns = S.turns.filter(x => x !== early);
      Object.assign(t, { reply: early.reply, running: early.running, settled: early.settled, steps: early.steps, cards: early.cards });
    }
    t.id = r.id;
    if (!t.steps.length && S.steps.has(r.id)) t.steps = S.steps.get(r.id);
    if (t.running && !t.reply && S.live.has(r.id)) t.reply = S.live.get(r.id);
    if (sample) finish({ task: r.id, say: r.reply, ok: true });
    else if (!t.notified && S.done?.has(r.id)) finish(S.done.get(r.id));
    soon("talk");
  } catch (e) {
    if (scope !== chatScope) return { running: false };
    if (t.id === ref) {
      // A known pre-dispatch refusal is editable. Never treat a lost ACK
      // as permission to restore a draft and send the same action again.
      if (e.beforeDispatch && blocked?.(e.message)) {
        S.turns = S.turns.filter(x => x !== t); changed("talk");
        return { running: false };
      }
      const unknown = !e.status || e.status >= 500;
      Object.assign(t, { running: false, ok: false, reply: unknown ? "Delivery unconfirmed. Check Tasks before sending again." : e.message });
      soon("talk");
      if (unknown) void loadTurns().catch(() => {}); // One read, never a second send.
    }
  }
  return t;
}
function finish(e) {
  const t = S.turns.find(x => x.id === e.task); (S.done ??= new Map()).set(e.task, e); if (S.done.size > 50) S.done.delete(S.done.keys().next().value); if (!t) { S.live.delete(e.task); return void loadTurns().catch(() => {}); }
  if (t.notified) return;
  t.notified = true; t.settled = true; t.completedDuring = historyRead; t.running = false; t.ok = e.ok; if (e.say) t.reply = e.say; if (e.open) openHere(t, e.open); S.live.delete(e.task); for (const f of answered) f(t); historySoon(300);
}
/** A page that was asked for here, and only here. */
function openHere(t, url) { if (!t.here || Date.now() - t.ts > 15_000 || !/^https:\/\//.test(url)) return; t.here = false; const x = window.open(url, "_blank"); if (x) x.opener = null; }
const answered = new Set(); /** An answer is whole. */ export const onAnswer = f => { answered.add(f); return () => answered.delete(f); };
// Task views may be open on another device with no copy of the chat turn.
// A socket event hints which record to read. Never pass task contents or act on it here.
const taskViews = new Set();
export const onTaskChange = f => { taskViews.add(f); return () => taskViews.delete(f); };
function taskChanged(id, ref) { for (const f of taskViews) f(id, ref); }
const flowed = new Set(); /** Something moved in the automations. */ export const onFlows = f => { flowed.add(f); return () => flowed.delete(f); };
function flowsChanged() { for (const f of [...flowed]) f(); }
const held = new Set(); /** The key for talking is held on this computer, or let go. */ export const onHeld = f => { held.add(f); };
const spoken = new Set(); /** Something has to be said out loud. */ export const onSpeak = f => { spoken.add(f); };

// What is only plumbing is no news to anybody. The same list as in the app (Job.swift).
const PLUMBING = ["screen task", "screen read", "tap:", "recall", "remember:", "project list", "project upsert", "project run", "metric record", "report:", "recent tasks", "rule list", "rule propose", "heard “", "using chatgpt", "verifying the result", "reading controls", "checking the selected", "checking the text field", "inspecting the screen", "looking up saved", "planning the steps", "running a check"];
export function shown(step) { const t = plain(step), low = t.toLowerCase(); return !t || low === "working" || low === "thinking" || t.includes("_") || PLUMBING.some(p => low.startsWith(p)) || /\b(?:tact|mcp|toolsearch)\b/.test(low) ? null : t; }

// ---------- the open connection ----------
let ws = null, wait = 500, beat = 0;
function hear(e) {
  switch (e.type) {
    case "delta": if (S.done?.has(e.task)) break; S.live.set(e.task, (S.live.get(e.task) ?? "") + e.text); { const t = S.turns.find(x => x.id === e.task); if (t) t.reply = S.live.get(e.task); } soon("delta"); break;
    case "done": taskChanged(e.task); finish(e); soon("talk"); break;
    case "ack": taskChanged(e.task, e.ref); if (!S.turns.some(t => t.id === e.task)) {
        historySoon(400, () => !S.done?.has(e.task) && !S.turns.some(t => t.id === e.task));
      } break;
    case "step": {
      const w = shown(e.text); if (!w) break;
      if (e.task) { const l = S.steps.get(e.task) ?? []; if (l.at(-1) !== w) l.push(w); S.steps.set(e.task, l); if (S.steps.size > 60) S.steps.delete(S.steps.keys().next().value); const t = S.turns.find(x => x.id === e.task); if (t) t.steps = l; }
      if (e.qid) { const a = S.home?.agents.find(x => x.run === e.qid); if (a) { a.step = w; const o = S.agents.get(a.slug); if (o) (o.steps ??= []).at(-1) !== w && o.steps.push(w); } } soon("step"); break;
    }
    case "card":
      if (e.task && (e.card?.kind === "file" || e.card?.kind === "text")) taskChanged(e.task);
      if (e.agent && watching.agent === e.agent) agentSoon(e.agent); else if (e.task) { const t = S.turns.find(x => x.id === e.task); if (t && !t.cards.some(c => c.id === e.id)) t.cards = [...t.cards, { id: e.id, card: e.card, state: e.state ?? {} }]; soon("talk"); } break;
    case "confirm": case "confirm-closed": case "agents": case "reminders": case "lock": case "notice": case "mail": case "groups": homeSoon(); watchedSoon(); boardSoon(); if (e.type === "mail") soon("mail"); break;
    case "flows": flowsChanged(); break;
    case "ais": homeSoon(); soon(e.type); break;
    case "minis": homeSoon(); soon("minis"); break;
    case "rule-proposed": S.rules = [...S.rules.filter(r => r.id !== e.id), e]; soon("rules"); break;
    case "back": { const t = S.turns.find(x => x.id === e.task); if (t) t.back = e.id; soon("talk"); break; }
    case "speak": for (const f of spoken) f(e); break;
    case "talk": for (const f of held) f(e); break;
    case "notes": notesSoon(); break;
    case "looks": case "doors": case "whens": case "tact": case "linked": soon(e.type); break;
  }
}
export function send(m) { if (ws?.readyState === 1) { ws.send(JSON.stringify(m)); return true; } return false; }
export const socketStatus = () => ws?.readyState === WebSocket.CONNECTING ? "Connecting…" : "Not connected";
export function connect() {
  if (sample) { S.online = true; S.ready = true; return; }
  clearTimeout(beat); if (ws) { ws.onclose = null; ws.close(); }
  const sock = ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/v1/dot?device=computer`);
  sock.onopen = () => { if (ws !== sock) return; const again = S.ready; S.online = true; S.ready = true; wait = 500; sock.send(JSON.stringify({ type: "hello", notifies: false })); if (again) { void refresh(); notesSoon(); flowsChanged(); } taskChanged(); soon("online"); };
  sock.onmessage = m => { if (ws !== sock) return; let e; try { e = JSON.parse(m.data); } catch { return; } hear(e); };
  sock.onclose = () => { if (ws !== sock) return; S.online = false; soon("online"); beat = setTimeout(() => { loadHome().then(() => { if (ws === sock) connect(); }, e => { if (ws === sock && !(e instanceof Out)) { wait = Math.min(wait * 1.7, 15_000); sock.onclose(); } }); }, wait); };
}
export const refresh = () => Promise.all([loadHome(), looksAtBoard.now() ? loadBoard() : null, loadTurns(), watching.agent ? loadAgent(watching.agent) : null, watching.group ? loadGroup(watching.group) : null]).catch(() => {});
export function hangUp() {
  // Pairing boundary only. A temporary socket reconnect must keep the current conversation.
  cancelAnimationFrame(noteFrame); noteFrame=0;
  clearTimeout(homeAt); clearTimeout(boardDue);
  homeAt = boardDue = boardAt = 0; noBoard = false;
  for (const timer of laterAt.values()) clearTimeout(timer);
  laterAt.clear(); watching = {}; knows.clear();
  S.home = S.groups = S.board = null; S.guest = S.online = false;
  S.talks.clear(); S.confirms = []; S.minis = []; S.rules = [];
  chatScope++; latestAgentRead.clear(); S.agents.clear(); S.replyIssue = S.replyBinding = S.replyRoute = undefined; S.replyChanged = false; S.turns = []; S.openWork = S.checkWork = false; S.live.clear(); S.steps.clear(); S.done?.clear(); S.more = false;
  clearTimeout(beat); if (ws) { ws.onclose = null; ws.close(); ws = null; } S.ready = false;
}
// Only abandon reads owned by this document. A send can still settle, and
// returning to the foreground uses the existing visibility refresh.
window.addEventListener("pagehide", () => {
  pageAway = true;
  clearTimeout(homeAt);
  for (const timer of pendingHistory) clearTimeout(timer);
  pendingHistory.clear();
  for (const pending of pageReads) pending.abort();
});
window.addEventListener("pageshow", () => { pageAway = false; });
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !S.ready) return;
  if (ws?.readyState !== 1) return connect();
  void refresh();
  flowsChanged();
});

// ---------- answers to questions ----------
export async function answer(id, ok, always = false) { S.confirms = S.confirms.filter(c => c.id !== id); soon("home"); try { await api("/v1/confirm", { body: { id, ok, ...(always ? { always: true } : {}) } }); } finally { homeSoon(); } }
// Agent composer sends have one reference. Only a GET may follow a transport failure.
// No optimistic owner row. The server owns both the message and its status.
export async function agentMessage(slug, ref, text, question, files, checking) {
  const scope = chatScope, base = "/v1/agents/" + slug;
  const denied = reason => ({ reason });
  const classify = reply => {
    if (scope !== chatScope || reply?.ref !== ref) return;
    if (reply.kind === "blocked") return { ...denied(reply.reason || "changed"), current:reply.current };
    if (reply.kind === "received" || reply.kind === "status" || (question && reply.kind === "answer" && reply.ok)) return { received: true };
  };
  const finish = (result, refreshed = false) => {
    if (scope === chatScope) {
      if (result.received) homeSoon();
      if (!refreshed) void loadAgent(slug).catch(() => {});
    }
    return result;
  };
  if (text !== undefined) {
    const chat = S.agents.get(slug)?.chat;
    if (!chat?.to || !chat.model) return finish(denied("unavailable"));
    const body = {text, ref, direct:true, to:chat.to, model:chat.model,
      ...(question ? {question, intent:"answer"} : {})};
    if (files?.length) {
      // This phase cannot send a message. A preparation failure is safe to
      // restore. After the final POST only a scoped receipt can decide that.
      if (!chat.route) return finish(denied("worker"));
      const path = base + "/attachment";
      try {
        const prep = await api(path, {body:{...body, files:files.map(({file}) =>
          ({name:file.name || "picture.jpg", size:file.size}))}, signal:AbortSignal.timeout(15000)});
        if (scope !== chatScope) return {};
        if (prep?.kind === "blocked") return finish(classify(prep) || denied("files"));
        if (prep?.ref !== ref || !/^[0-9a-f]{32}$/.test(prep.upload)) return finish(denied("files"));
        for (const [index,{file}] of files.entries()) {
          const part = await api(path,{raw:file,headers:{"content-type":"application/octet-stream",
            "x-upload":prep.upload,"x-part":String(index)},signal:AbortSignal.timeout(120000)});
          if (scope !== chatScope) return {};
          if (!part?.stored) return finish(denied("files"));
        }
        body.upload = prep.upload;
      } catch(e) {
        return finish(denied([403,404,405].includes(e.status) ? "unavailable" : "files"));
      }
    }
    try {
      const reply = await api(base + "/chat", { body, signal: AbortSignal.timeout(20000) });
      const result = classify(reply);
      if (result) return finish(result);
    } catch (e) {
      if ([400,403,404,405].includes(e.status)) return finish(denied(e.status === 400 ? "invalid" : "unavailable"));
    }
  }
  if (scope !== chatScope) return {};
  checking?.();
  const signal = AbortSignal.timeout(8000);
  const receipt = api(base + "/deliveries/" + ref, {cache:"no-store", signal}).then(classify).catch(() => null);
  if (text !== undefined && files?.length) {
    // Run the usual conversation refresh alongside the receipt read. Either
    // can stall after a lost ACK. Neither request can submit work.
    const check = {ref,signal};
    const refreshed = loadAgent(slug,check).then(() => check.received ? {received:true} : null).catch(() => null);
    const result = await Promise.race([receipt.then(r => r || refreshed), refreshed.then(r => r || receipt)]);
    if (scope !== chatScope) return {};
    return finish(result || {unknown:true}, true);
  }
  return finish((await receipt) || {unknown:true});
}
export async function toAgent(slug, text) { const a = S.agents.get(slug); if (a) { a.messages.push({ id: `n${Date.now()}`, ts: Date.now(), who: "owner", text }); a.steps = []; soon("agent"); } await api(`/v1/agents/${slug}/say`, { body: { text } }); homeSoon(); agentSoon(slug); }
export async function toGroup(slug, text) { const g = S.talks.get(slug); if (g) { g.messages.push({ id: `n${Date.now()}`, ts: Date.now(), who: "owner", agent: null, text, to: [] }); soon("group"); } await api(`/v1/groups/${slug}/say`, { body: { text } }); homeSoon(); groupSoon(slug); }
/** What it hasn't read yet: read it now and not when it is done, or give it back. */
export const tellNow = async slug => { await api(`/v1/agents/${slug}/now`, { method: "POST" }); homeSoon(); await loadAgent(slug); };
export async function takeBack(slug,id) {
  const scope = chatScope;
  try {
    const {text} = await api(`/v1/agents/${slug}/waiting/${id}`,{method:"DELETE"});
    if (scope !== chatScope) return;
    const current = S.agents.get(slug);
    if (current && typeof text === "string" && text) {
      current.messages = current.messages.filter(m => m.id !== id);
      soon("agent");
    }
    return text;
  } finally {
    // A cached "Tell it now" or "Take back" is no longer reliable until
    // a fresh read. Keep the visible text if the outcome is unknown.
    if (scope === chatScope) {
      const row = S.agents.get(slug)?.messages.find(m => m.id === id && m.state === "waits");
      if (row) { row.unverified = true; soon("agent"); }
    }
    // A failed history read cannot turn a successful deletion into a lost draft.
    if (scope === chatScope) void loadAgent(slug).catch(() => {});
  }
}
export const homeNow = homeSoon;
