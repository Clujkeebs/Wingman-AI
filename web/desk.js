// Wingman on a computer: who is there and what each one is doing on the left, the talk in the middle, and the details of whoever you talk
// to on the right. The same people as on the iPad.
import { sample, replyStatus, socketStatus, api, changed, connect, hangUp, homeNow, loadAgent, loadBoard, loadGroup, loadHome, loadTurns, looksAtBoard, onAnswer, onChange, onHeld, onOut, onSpeak, refresh, S, say, send, shown, watch, watchSpokenReply } from "./api.js";
import { tally } from "./board.js";
import { cardsDo } from "./cards.js";
import { anew, clock, h, icon, isPopped, menu, moment, plain, span, sync } from "./dom.js";
import { face, faceOf, mark, pair, perch, stateOf, WING } from "./faces.js";
import { closeFinder, finder, KEY } from "./finder.js";
import { drawGroup, groupHead, groupAsks, groupLine, groupMaker, groupMenu, groupOf, members, pairLine } from "./groups.js";
import { HOW, install, offered, quiet, way } from "./install.js";
import { agentMenu } from "./panel.js";
import { ROOMS } from "./rooms.js";
import { scene } from "./scene.js";
import { agentHead, block, composer, details, drawAgent, drawTalk, note, questions, topLine } from "./talk.js";
import { fit, hold, swipe } from "./touch.js";
import { endVoiceSession, hush, listen, onVoice, setVoiceSession, sign, speak, stop, V } from "./voice.js";

const at = { agent: null, group: null, /** "agent" or "group" while one is being made. */ fresh: "", room: null, making: "", /** In a narrower window: the details are open. */ sheet: false, tabs: new Map() };
const agents = () => S.home?.agents ?? [], agentOf = slug => agents().find(a => a.slug === slug), wide = matchMedia("(min-width: 1181px)"), narrow = matchMedia("(max-width: 760px)");

// ---------- the way in ----------
const root = document.body.appendChild(h("div", { id: "app" })); fit(document.documentElement);
const LAND = { W: 1600, H: 1000, cell: 210, houses: 6, clouds: [[230, 190, 1.2], [1330, 260, 1.5, -1], [1180, 860, 1.1]], birds: [[420, 520, .8, -12], [500, 580, .7, -8], [1240, 560, .7, 14]] }, CREW = [["pip", "sun"], ["owl", "violet"], ["flamingo", "raspberry"], ["penguin", "cobalt"], ["toucan", "leaf"]];
let knocking = 0;
/** Six digits, said to Wingman where they are in already. */
async function door(why = "") {
  closeFinder();
  if (sample) return location.assign("/demo");
  setVoiceSession(false); hangUp(); ui?.panel?.dispose?.(); ui?.field.off(); const mine = ++knocking, digits = h("p", { class: "digits", "aria-live": "polite" }, "… …"), left = h("p", { class: "dim" }, ""), key = h("input", { type: "password", autocomplete: "off", "aria-label": "Key", placeholder: "Key of your server" }), bad = h("p", { class: "bad", role: "alert" }, why);
  const post = async (path, body) => { const r = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? "That didn't work."); return j; };
  const submit = h("button", { class: "pill main", type: "submit" }, "Come in");
  const codeError = h("p", { class: "bad", role: "alert" });
  const active = () => mine === knocking && key.isConnected;
  // WebKit can focus the field right at the clipped edge of the scroller.
  // Reveal the whole form once on focus. Code renewal never moves it.
  key.addEventListener("focus", () => queueMicrotask(() => {
    if (!active() || document.activeElement !== key) return;
    const rect = key.form.getBoundingClientRect();
    if (rect.bottom > innerHeight - 12 || rect.top < 12) key.form.scrollIntoView({ block: "center" });
  }));
  async function enter() {
    if (!active()) return;
    const verifying = ++knocking;
    key.value = "";
    submit.disabled = true;
    key.readOnly = true;
    await start();
    // An acknowledged pairing can still be missing when Home is read.
    if (knocking === verifying && key.isConnected) void door("Couldn’t confirm this browser. Try pairing again.");
  }
  async function byKey(e) {
    e.preventDefault();
    if (!active() || submit.disabled) return;
    bad.textContent = "";
    submit.disabled = true;
    key.readOnly = true;
    try { await post("/door/key", { key: key.value.trim() }); }
    catch (x) {
      if (!active()) return;
      bad.textContent = x.message;
      submit.disabled = false;
      key.readOnly = false;
      return;
    }
    void enter();
  }
  root.replaceChildren(h("main", { class: "door" }, scene(LAND, perch(CREW, 68), h("div", { class: "window in" }, mark(WING, { size: 56 }), h("h1", {}, matchMedia("(pointer: coarse)").matches ? "Your Wingman, in this browser" : "Your Wingman, on this computer"), h("p", {}, "In the Wingman app, say this and the number below"), h("p", { class: "tell" }, matchMedia("(pointer: coarse)").matches ? "Connect my browser" : "Connect my computer"), digits, left, codeError, bad,
    h("nav", { class: "explore" }, h("a", { href: "/demo" }, "Try in your browser"), h("a", { href: "/features" }, "Features"), h("a", { href: "/#early" }, "Ask for early access")),
    h("details", {}, h("summary", {}, "I set up this server myself"), h("form", { class: "row", onsubmit: byKey }, key, submit))))));
  // A pairing number has a shorter lifetime than this screen. Renew it
  // in place so a person using the separate setup form keeps their place.
  while (active()) {
    digits.textContent = "… …";
    digits.removeAttribute("aria-label");
    let k;
    try {
      k = await post("/door/knock", {});
      if (!active()) return;
      if (typeof k.code !== "string" || !/^\d{6}$/.test(k.code) || typeof k.secret !== "string" || !k.secret) throw new Error();
    } catch {
      if (!active()) return;
      left.textContent = "";
      codeError.textContent = "Can’t get a pairing code. Check your connection. We’ll retry in 20 seconds.";
      await new Promise(r => setTimeout(r, 20_000));
      continue;
    }
    codeError.textContent = "";
    digits.textContent = `${k.code.slice(0, 3)} ${k.code.slice(3)}`;
    digits.setAttribute("aria-label", [...k.code].join(" "));
    left.textContent = "The number changes every five minutes.";
    while (active()) {
      await new Promise(r => setTimeout(r, 1500));
      if (!active()) return;
      if (document.hidden || submit.disabled) continue;
      const r = await post("/door/wait", { secret: k.secret }).catch(() => ({ state: "waiting" }));
      if (!active()) return;
      if (r.state === "open") return void enter();
      if (r.state === "over") break;
    }
  }
}

// ---------- the page ----------
let ui = null;
const listing = () => !!ui?.app.classList.contains("listing"), address = () => at.agent ? `#agent=${at.agent}` : at.group ? `#group=${at.group}` : at.fresh ? at.fresh === "group" ? "#newgroup" : "#new" : sample ? "/app?sample=1" : "/app";
/** In a narrower window every step is written down, so that the back key of a phone goes back one step: out of a sheet, then to the list. `over`: how
    many sheets lie on the talk. `under`: what is below. A wide window has nothing to go back from. */
function step(push, under = "") { if (wide.matches) return history.replaceState(null, "", address()); const was = history.state, over = at.room || at.sheet ? (was?.over ?? 0) + (push ? 1 : 0) : 0, now = { agent: at.agent, group: at.group, fresh: at.fresh, room: at.room, sheet: at.sheet, list: listing(), over, under: push ? under : was?.under ?? "" }; history[push ? "pushState" : "replaceState"](now, "", address()); }
addEventListener("popstate", e => { let to = e.state; if (!to || !ui?.app.isConnected) return; if (to.agent && S.home && !agentOf(to.agent) || to.group && S.groups && !S.groups.some(g => g.slug === to.group)) to = { ...to, agent: null, group: null, room: null, sheet: false }; const same = to.agent === at.agent && to.group === at.group; Object.assign(at, { agent: to.agent, group: to.group, fresh: to.fresh, room: to.room, sheet: to.sheet }); ui.app.classList.toggle("listing", to.list); if (!same) visit(); draw(); });
function visit() {
  watch({ agent: at.agent, group: at.group }); ui.shown = null; if (at.group) void loadGroup(at.group).catch(e => note(e.message));
  if (at.agent) void loadAgent(at.agent).then(a => { if (a.unseen) api(`/v1/agents/${a.slug}/seen`, { method: "POST" }).then(homeNow, () => {}); }).catch(e => note(e.message));
}
function go(to) {
  const from = listing() ? "list" : at.room || at.sheet ? "sheet" : ""; at.agent = to.agent ?? null; at.group = to.group ?? null; at.fresh = to.fresh === true ? "agent" : to.fresh ?? ""; at.room = null; at.sheet = false; ui.app.classList.remove("listing");
  step(!!from, from); visit(); draw(); ui.bottom(true); if (matchMedia("(pointer: fine)").matches) ui.field.focus();
}
function list() { if (history.state?.under === "list") return history.back(); ui.app.classList.add("listing"); step(false); drawSide(); ui.side.querySelector("[aria-current]")?.focus({ preventScroll: true }); }
/** Opens a page beside the talk, or goes back to the one below it. */
function room(r) {
  if (!r) return shutAll(); const under = JSON.stringify(at.room), back = !wide.matches && history.state?.over > 1 && history.state.under === JSON.stringify(r); if (back) return history.back();
  const same = under === JSON.stringify(r); at.room = r; ui.app.classList.remove("listing"); step(!same, under); draw();
}
/** Closes what lies over the talk, or stands beside it. */
function shutAll() { const n = wide.matches ? 0 : history.state?.over ?? 0; if (n) return history.go(-n); if (at.room) at.room = null; else shut(); step(false); draw(); }
/** The details stand beside the talk in a wide window until they are closed there. In a narrower one they are a sheet that is asked for. */
const theirs = () => at.agent || at.group ? "details" : "board", besideOpen = () => localStorage.getItem(theirs()) !== "0", detailed = () => (at.agent || at.group ? true : board()) && (wide.matches ? besideOpen() : at.sheet), shut = () => { at.sheet = false; if (wide.matches) localStorage.setItem(theirs(), "0"); };
/** With Wingman itself, who does what stands there. Nothing does while there is nobody. */
const board = () => !at.fresh && !at.agent && !at.group && !!S.board?.rows.length;
/** Its computer shows by itself while there is something on it, until another part was picked. */
const tabOf = slug => at.tabs.get(slug) ?? (agentOf(slug)?.browser?.url ? "computer" : "details");
function side(tab, asked) {
  const was = detailed() && !at.room; if (was && !tab) return shutAll(); act.asked = asked ?? null; if (tab && at.agent) at.tabs.set(at.agent, tab); at.room = null; at.sheet = true; if (wide.matches) localStorage.setItem(theirs(), "1"); if (asked) ui.open = ""; step(!was, "talk"); draw();
}
const stopOne = a => { if (a) return void api(`/v1/agents/${a.slug}/say`, { body: { text: "stop" } }).then(homeNow, e => note(e.message)); hush(); void stopChat(); };
let stopping = false;
async function stopChat() {
  if (stopping) return;
  // Preserve the separate guest control without falling through to it if
  // a paired owner's access expires while the request is being checked.
  if (S.guest) {
    try { await api("/v1/task-controls",{headers:{"x-wingman-task-view":"1"},cache:"no-store"}); }
    catch(e) {
      if(e.status===403 && S.guest && !S.openWork &&
        window.confirm("Stop all current chat requests? Earlier actions may still take effect."))
        void api("/v1/say",{body:{text:"cancel",tz:S.tz}}).then(refresh,e=>note(e.message));
    }
    return;
  }
  const latest = () => S.turns.findLast(t=>t.running);
  const target=latest(), ref=target?.ref;
  if (!ref) return note("Waiting for a confirmed chat request. Try Stop again.");
  const current=()=>act.isMain() && latest()===target && target.ref===ref;
  const headers={"x-wingman-task-view":"1","x-wingman-chat-view":"1"};
  let posted=false;
  stopping=true;
  try {
    const board=await api("/v1/task-controls",{headers,cache:"no-store",signal:AbortSignal.timeout(8000)});
    if(!current())return;
    const item=board.chats?.find(c=>c.ref===ref && (target.id===ref || target.id===c.task));
    if(!item?.stop || !Number.isSafeInteger(item.task) || item.task<=0) {
      void refresh();
      if(current())note(board.chats ? "Check this reply in the browser that sent it." : "Update the server to stop one reply safely.");
      return;
    }
    const prompt=S.turns.filter(t=>t.running).length>1 ? "Stop the latest reply?" : "Stop this reply?";
    if(!window.confirm(prompt+" Other tasks will keep running. Earlier actions may still take effect.") || !current())return;
    posted=true;
    const r=await api("/v1/task-controls",{headers,signal:AbortSignal.timeout(8000),body:{ref,task:item.task,action:"stopReply",proof:item.stop,confirmed:true}});
    if(r.accepted!==true || r.ref!==ref || r.action!=="stopReply")throw Error("Unconfirmed");
    void refresh();
  } catch {
    if(!current())return;
    note(posted?"Stop unconfirmed. Check the reply before trying again.":"Couldn’t check this reply. Try Stop again.");
    void refresh();
  } finally { stopping=false; }
}
const act = { go, room, making:()=>!!at.making, readingChat:() => !at.room && !at.sheet && !listing(), isMain:() => !at.agent && !at.group && !at.fresh, /** One page back, to what lies under it. */ back: () => !wide.matches && history.state?.over > 1 ? history.back() : room(null), board: () => !!S.board?.rows.length, side, shutSide: shutAll, list, draw: () => draw(), stop: stopOne, busy: () => !at.agent && !at.group && !at.fresh && S.turns.some(t => t.running), recall: (slug,m) => ui.field.recall(slug,m), fill: t => { if (!wide.matches && at.room) { shutAll(); ui.field.fill(t, true); } else ui.field.fill(t); }, leave, open: r => room(r), /** Someone is gone: whoever looked at them is with Wingman again. */ left: x => { if (x.agent ? x.agent === at.agent : x.group === at.group) go({}); },
  beside: () => detailed() && !at.room, /** What waits in another talk: a question that isn't shown here, or news. */
  elsewhere: () => questions().some(q => at.agent ? q.agent !== at.agent : at.group ? !(S.talks.get(at.group)?.asks ?? []).includes(q.key) : at.fresh) ? "wants" : agents().some(a => a.unseen && a.slug !== at.agent) || S.groups?.some(g => g.unseen && g.slug !== at.group) ? "news" : "", groups: () => !!S.groups && agents().filter(a => !a.own).length > 1,
  /** What was just made is in the list before it is opened. */
  found: () => loadHome(),
  /** One sentence, and there is an agent for it, at work. */
  async make(text, stillHere) {
    const session = ui;
    let created;
    at.making = text; draw();
    try {
      created = await api("/v1/agents/make", { body: { text, ref: crypto.randomUUID() } });
      if (ui !== session) return;
      await loadHome();
      if (ui !== session) return;
      at.making = "";
      if (stillHere()) go({ agent: created.slug }); else draw();
      return created;
    } catch (e) {
      if (ui !== session) return;
      at.making = ""; draw();
      note(created ? "Agent created. The list could not refresh. " + e.message : e.message);
      // Keep a creation receipt even if the follow-up refresh failed.
      return created;
    }
  }
};
cardsDo({ say: (t, fill) => fill ? (go({}), ui.field.fill(t)) : void say(t), open: x => x.agent ? go({ agent: x.agent }) : room(x), note });
// Closing a modal restores focus to the field that opened it. A second
// Return belongs to the page the user chose, never the draft behind it.
function find() {
  if (!ui?.app.isConnected) return;
  finder({ ...act, open(r) {
    room(r);
    const page = ui.panel;
    if (page?.isConnected && !page.contains(document.activeElement)) {
      page.tabIndex = -1;
      page.focus({ preventScroll: true });
    }
  } });
}
/** Only what the server confirms is over: without its answer this computer is still in, and says so. */
async function leave() {
  if (sample) return location.assign("/demo");
  const page = ui;
  if (!page || page.leaving) return;
  page.leaving = true;
  setVoiceSession(false);
  try { await api("/v1/doors/me", { method: "DELETE" }); }
  catch (e) {
    if (e.constructor.name !== "Out") {
      if (page !== ui || !page.app.isConnected) return;
      page.leaving = false;
      setVoiceSession(true);
      return note("This computer is still signed in. Wingman didn’t answer. Try again in a moment.");
    }
  }
  if (page !== ui) return;
  endVoiceSession();
  try { const reg = await navigator.serviceWorker?.getRegistration("/"); await (await reg?.pushManager.getSubscription())?.unsubscribe(); } catch { /* it had none */ }
  if (page === ui && page.app.isConnected) { location.hash = ""; void door(); }
}

function build() {
  const side = h("nav", { class: "side", "aria-label": "Who is here" }), who = h("header", { class: "head" }), strip = h("div", { class: "strip" }), list = h("div", { class: "list", role: "log", "aria-label": "The talk" }), ask = h("div", { class: "asks" }), scroll = h("div", { class: "scroll" }, list), beside = h("aside", { class: "room" });
  const field = composer(() => at.fresh ? { make: true, hint: "Say what it should do" } : at.agent ? { slug: at.agent, hint: `Message ${agentOf(at.agent)?.name ?? "it"}` } : at.group ? { group: at.group, hint: "Message the group", members: () => members(groupOf(at.group)) } : { hint: narrow.matches ? "Ask Wingman" : "Ask or tell Wingman anything" }, { ...act, stop: () => stopOne(at.agent ? agentOf(at.agent) : null) });
  let low = true; scroll.addEventListener("scroll", () => { low = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80; });
  const foot = h("div", { class: "foot" }, ask, field.el), main = h("main", { class: "talk" }, who, strip, scroll, foot), veil = h("div", { class: "veil", onclick: shutAll }), app = h("div", { class: "desk" }, side, main, veil, beside); root.replaceChildren(app);
  if (sample) {
    root.classList.add("practice");
    root.prepend(h("nav", {class: "sample-bar"}, h("b", {}, "Sample · No live actions"), h("a", {href:"/app?sample=1"}, "Reset"), h("a", {href:"/demo"}, "Exit")));
  }
  swipe(beside, () => wide.matches ? null : narrow.matches ? "y" : "x", shutAll);
  new ResizeObserver(() => { if (low) scroll.scrollTop = scroll.scrollHeight; }).observe(list); new ResizeObserver(() => { if (low) scroll.scrollTop = scroll.scrollHeight; }).observe(scroll);
  // A file dropped anywhere is handed to whoever is being talked to.
  let over = 0; app.addEventListener("dragenter", e => { e.preventDefault(); over++; app.classList.add("over"); }); app.addEventListener("dragover", e => e.preventDefault()); app.addEventListener("dragleave", () => { if (--over <= 0) { over = 0; app.classList.remove("over"); } }); app.addEventListener("drop", e => { e.preventDefault(); over = 0; app.classList.remove("over"); const l = [...e.dataTransfer.files]; if (l.length) void field.take(l); });
  return { app, side, who, strip, list, ask, scroll, foot, beside, field, shown: null, open: "", /** What stands on the right has to be built again. */ stale: false, panel: null, bottom: hard => { if (list.classList.contains("empty")) { if (hard) { low = false; scroll.scrollTop = 0; } return; } if (hard) low = true; if (low) requestAnimationFrame(() => { scroll.scrollTop = scroll.scrollHeight; }); } };
}
/** One line for each: what it asks, what it does, or what it said last. */
function line(a) { const q = questions(a.slug)[0]; if (q) return ["asks", `Asks: ${q.text}`]; if (a.status === "waiting") return ["asks", "Waits for your answer"]; if (a.status === "working") return ["on", shown(a.step) || "Getting started"]; if (a.status === "paused") return ["", a.until ? `Paused until ${moment(a.until)}` : "Paused"]; const t = plain(a.last?.who === "note" ? "" : a.last?.text); return a.unseen ? ["on", a.last?.who === "agent" && t ? "New reply: " + t : t || "New message"] : ["", t || (S.agents.get(a.slug)?.chat?.route === null ? "No agent model" : a.next ? `Scheduled ${moment(a.next)}` : "Idle")]; }
const wingState = () => { const busy = S.turns.findLast?.(t => t.running); return [!!busy, !S.online ? socketStatus() : questions().some(q => !q.agent) ? "Needs your answer" : busy ? shown(busy.steps?.at(-1)) || "Thinking" : S.home?.paused ? "Paused" : tally()[1] || replyStatus()]; }, /** The same words, with what asks in its colour. */ said = state => { const [, t, make] = tally(); return t && t === state ? make() : state; };
function drawSide() {
  const rowOf = (key, on, sig, make) => ({ key, sig: JSON.stringify([on, sig]), make: () => { const el = make(); if (on) el.setAttribute("aria-current", "page"); return el; } }), title = (key, t) => ({ key, sig: "1", make: () => h("h2", {}, t) }), all = agents(), [busy, state] = wingState();
  const row = (to, pic, name, [tone, text], time, dot) => h("button", { class: "who", type: "button", onclick: () => go(to) }, pic, h("span", { class: "w" }, h("span", { class: "row" }, h("b", {}, name), time ? h("span", { class: "ago" }, time) : null), h("small", { class: tone }, text)), dot ? h("i", { class: `dot${dot === "asks" ? " wants" : ""}`, role: "img", "aria-label": dot === "asks" ? "Asks you something" : "Has news" }) : null);
  const wing = rowOf("wing", !at.agent && !at.group && !at.fresh, [state, busy], () => { const b = row({}, mark(WING, { size: 36, state: busy ? "working" : "still" }), "Wingman", ["", said(state)]); b.classList.add("wingman"); return b; });
  const rows = all.map(a => { const l = line(a), f = faceOf(a, all), time = a.status === "working" && a.since ? span(Date.now() - a.since) : "", st = questions(a.slug).length ? "asks" : stateOf(a); return rowOf(`a-${a.slug}`, at.agent === a.slug, [a.name, a.status, l, time, st, f], () => { const b = row({ agent: a.slug }, face(a, all, { size: 36, dot: false }), a.name, l, time, ["asks", "news"].includes(st) ? st : ""); return hold(b, () => agentMenu(b, agentOf(a.slug) ?? a, act)); }); });
  const two = (S.groups ?? []).filter(g => g.pair).map(g => rowOf(`p-${g.slug}`, at.group === g.slug, pairLine(g), () => { const b = h("button", { class: "who pairs", type: "button", onclick: () => go({ group: g.slug }) }, h("small", {}, pairLine(g))); return hold(b, () => groupMenu(b, groupOf(g.slug) ?? g, act)); }));
  const groups = (S.groups ?? []).filter(g => !g.pair).map(g => { const l = groupLine(g), in_ = members(g).slice(0, 2).map(a => [faceOf(a, all), a.status === "paused"]); return rowOf(`g-${g.slug}`, at.group === g.slug, [g.name, l, g.unseen > 0, groupAsks(g), in_], () => { const b = row({ group: g.slug }, pair(g, all, { size: 27 }), g.name, l, "", groupAsks(g) ? "asks" : g.unseen ? "news" : ""); return hold(b, () => groupMenu(b, groupOf(g.slug) ?? g, act)); }); });
  if (!ui.side.children.length) ui.side.append(h("button", { class: "find", type: "button", onclick: find }, icon("search", 17), h("span", {}, "Find"), h("kbd", {}, KEY)), h("div", { class: "people" }), h("div", { class: "ends" }, sample ? null : h("button", { class: "pill tasks", type: "button", onclick: () => room(at.room?.kind === "tasks" ? null : { kind: "tasks" }) }, "Tasks"), h("button", { class: "pill things", type: "button", onclick: () => room(at.room?.kind === "things" ? null : { kind: "things" }) }, icon("grid", 18), h("span", {}, "My things")), h("button", { class: "round cog", type: "button", "aria-label": "Settings", title: "Settings", onclick: () => room(at.room?.kind === "settings" ? null : { kind: "settings" }) }, icon("gear", 20))));
  sync(ui.side.children[1], [wing, ...(all.length ? [title("title", "Your agents")] : []), ...rows, ...(groups.length + two.length ? [title("groups", "Groups")] : []), ...groups, ...two, rowOf("new", !!at.fresh, [all.length > 0, act.groups()], () => h("button", { class: "who new", type: "button", ...(act.groups() ? { "aria-haspopup": "menu" } : {}), onclick: e => act.groups() ? menu(e.currentTarget, [["plus", "New agent", () => go({ fresh: "agent" }), "Give a task its own conversation"], ["people", "New group", () => go({ fresh: "group" }), "Some of your agents in one talk"]]) : go({ fresh: "agent" }) }, h("span", { class: "plus" }, icon("plus", 18)), h("span", { class: "w" }, h("b", {}, act.groups() ? "New" : "New agent"), all.length ? null : h("small", {}, "Say what it should do"))))]);
  const k = at.room?.kind; ui.side.querySelector(".tasks")?.classList.toggle("on", k === "tasks"); ui.side.querySelector(".things").classList.toggle("on", isThings(k)); ui.side.querySelector(".cog").classList.toggle("on", SET.has(k));
}
const SET = new Set(["settings", "ais", "vault", "apps", "mailbox", "alone", "voice", "computers", "learning", "wish"]), isThings = k => !!k && !["ideas", "learn", "board", "table", "tasks"].includes(k) && !SET.has(k);

function drawStrip() {
  const now = Date.now(), away = at.agent || at.group || at.fresh, l = away ? [] : (S.home?.reminders ?? []).filter(r => r.kind === "timer" && r.at - now < 2 * 3_600_000 && r.at > now - 60_000), lock = away ? null : S.home?.lock;
  // Offered once, when they have talked to it already.
  const inst = !away && S.turns.length && !offered() ? way() : null;
  sync(ui.strip, [...(inst ? [{ key: "install", sig: inst, make: () => h("div", { class: "line" }, icon("app", 19), h("b", {}, "Install Wingman"), inst === "ask" ? [h("span", { class: "side" }, "It gets its own icon"), h("button", { class: "pill quiet", type: "button", onclick: () => void install() }, "Install")] : h("span", { class: "side" }, HOW), h("button", { class: "round", type: "button", "aria-label": "Not now", onclick: () => { quiet(); draw(); } }, icon("close", 16))) }] : []), ...(lock?.on ? [{ key: "lock", sig: String(lock.until), make: () => h("div", { class: "line" }, icon("timer", 19), h("b", {}, lock.goal || "Locked in"), h("span", { class: "side" }, `until ${clock(lock.until)}`)) }] : []), ...l.map(r => ({ key: `r${r.id}`, sig: String(r.at), make: () => h("div", { class: "line" }, icon("timer", 19), h("b", {}, r.text || "Timer"), h("span", { class: "side", "data-left": r.at }, ""), h("button", { class: "round", type: "button", "aria-label": "Turn it off", onclick: () => api(`/v1/reminders/${r.id}`, { method: "DELETE" }).then(homeNow, e => note(e.message)) }, icon("close", 16))) }))]); tick();
}
function tick() { for (const el of document.querySelectorAll("[data-left]")) { const s = Math.max(0, Math.round((Number(el.dataset.left) - Date.now()) / 1000)); el.textContent = `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}`; } }

const IDEAS = [["pelican", "tangerine", "Answer the messages buyers send me on eBay"], ["duck", "sun", "Every morning at 8, tell me what’s new in trading cards"], ["owl", "violet", "Find apartments in my city under $2,000 and tell me when a new one shows up"], ["woodpecker", "leaf", "Build me a page for my shop"], ["flamingo", "raspberry", "Plan my next trip, day by day"], ["penguin", "cobalt", "Match my receipts to my card every Friday"]];
const fresh = () => at.making ? h("div", { class: "hello making" }, mark({ shape: "pip", kin: "cobalt" }, { size: 104, state: "working" }), h("h1", {}, "Getting it ready"), h("p", { class: "dim" }, at.making)) : h("div", { class: "hello" }, h("h1", {}, "What should your agent do?"), h("p", { class: "dim" }, "Send a task to get started. If you attach a file, you’ll choose a name and review the model first."), h("ul", { class: "ideas" }, IDEAS.map(([shape, kin, t]) => h("li", {}, h("button", { type: "button", onclick: () => ui.field.fill(t) }, mark({ shape, kin }, { size: 34 }), h("span", {}, t))))));

/** What stands on the right: a page that was opened, or else the details of whoever is being talked to. */
function drawRoom() {
  // What they are writing in the details stays, also when its browser opens meanwhile.
  const e = document.activeElement, now = ui.open ? JSON.parse(ui.open) : null; if (now?.kind === "agent" && now.slug === at.agent && !at.tabs.has(at.agent) && ui.beside.contains(e) && e.matches("input,textarea,select")) at.tabs.set(at.agent, now.tab);
  const r = at.room ?? (detailed() ? at.agent ? agentOf(at.agent) || S.agents.has(at.agent) ? { kind: "agent", slug: at.agent, tab: tabOf(at.agent), live: tabOf(at.agent) === "computer" && agentOf(at.agent)?.browser ? agentOf(at.agent).browser.pad ? "pad" : "here" : "" } : null : at.group ? groupOf(at.group) ? { kind: "group", slug: at.group } : null : { kind: "board" } : null), key = r ? JSON.stringify(r) : "";
  ui.app.classList.toggle("three", !!r); ui.app.classList.toggle("broad", !!r?.live); ui.app.classList.toggle("paged", !!at.room); looksAt();
  const again = ui.open === key; if (again && !ui.stale) return ui.panel?.redraw?.(); const same = again || now && r?.kind === "agent" && now.slug === r.slug, top = again ? ui.panel?.scrollTop : 0; ui.open = key; ui.stale = false; ui.panel?.dispose?.(); ui.panel = r ? ROOMS[r.kind]?.(r, act) ?? null : null; if (!same) ui.beside.classList.remove("in"); const l = ui.panel ? [ui.panel] : []; if (again) anew(ui.beside, ...l); else ui.beside.replaceChildren(...l); ui.beside.scrollTop = 0; if (top) ui.panel.scrollTop = top; if (r && !same) requestAnimationFrame(() => ui.beside.classList.add("in"));
}
/** There is news for the page on the right. One that asks the server asks again and changes only what is new; the others are built again, where they stand. */
function redraw() { if (ui.panel?.refreshHome) return ui.panel.refreshHome(); const l = ui.beside.querySelector(".inside > .loads"); if (l?.again) void l.again(); else ui.stale = true; }
/** The board is kept up to date only while it is in sight, or while nobody is on it yet: then it is what says that there is somebody now. */
let looked = false; const looksAt = () => { const now = looksAtBoard.now(); if (now && !looked) void loadBoard(); looked = now; };
looksAtBoard.now = () => !!ui?.app.isConnected && (at.room?.kind === "board" || !at.room && !at.fresh && !at.agent && !at.group && (!board() || detailed()));

function replyChooser() {
  if (at.fresh || at.agent || at.group || S.guest || S.replyIssue || !S.replyRoute) return null;
  const {name, model, ready} = S.replyRoute;
  const choose = name === "No server AI";
  const label = S.replyChanged ? "Review model" : choose ? "Choose model" :
    ready === false ? "Check model" : model || name;
  const title = S.replyChanged || choose ? label : name;
  return h("button", {type:"button",class:"reply-route" + (label === "Reconnect ChatGPT" ? " reconnect" : "") + (label.length > 15 ? " full-route" : ""),title,
    "aria-label":"Reply model, " + title,
    onclick:() => act.room({kind:"ais"})}, h("span",{},String(label).split("/").flatMap((part,i)=>i?["/",h("wbr"),part]:[part])), icon("down",16));
}
function drawHead(here) {
  // The settings page already owns this interaction. A second button
  // behind it would stay in keyboard and accessibility navigation.
  ui.who.classList.toggle("choosing-reply", at.room?.kind === "ais");
  const chooser = replyChooser();
  const narrowOnly = () => { const [busy, state] = wingState(); return at.fresh ? topLine(act, null, at.fresh === "group" ? "New group" : "New agent", "") : topLine(act, mark(WING, { size: 34, state: busy ? "working" : "still" }), "Wingman", said(state), "", ...(board() ? [details(act, "", "Who does what")] : [])); };
  const top = at.agent ? agentHead(at.agent, act) : at.group ? groupHead(at.group, act) : narrowOnly(), a = S.agents.get(at.agent) ?? agentOf(at.agent), g = groupOf(at.group), sig = JSON.stringify([here, chooser?.textContent, chooser?.title, wide.matches, board(), detailed() && !at.room, act.elsewhere(), a ? [a.name, a.status, a.step, a.next, a.until, S.home?.paused, S.agents.get(at.agent)?.chat?.route ?? !!S.agents.get(at.agent)?.chat, a.browser?.url ? 1 : 0, faceOf(a, agents()), questions(at.agent)[0]?.text] : g ? [g.name, g.status, members(g).map(m => [m.name, faceOf(m, agents()), m.status === "paused"]), S.talks.get(at.group)?.asks, questions().length] : wingState()]);
  if (ui.who.dataset.sig === sig) return;
  if (chooser) top[0].querySelector(".whois").after(chooser);
  ui.who.classList.toggle("has-route", !!chooser);
  const had = document.activeElement?.closest?.(".head") ? document.activeElement.getAttribute("aria-label") : null; ui.who.dataset.sig = sig;
  const previous = ui.who.querySelector(".reply-route");
  if (chooser && previous && chooser.title === previous.title && chooser.textContent === previous.textContent) {
    // Connection and task status change while this button has keyboard
    // focus or a pointer down. Leave its actual DOM node in place.
    const row = previous.parentElement;
    for (const child of [...row.children]) if (child !== previous) child.remove();
    const [back, title, , ...actions] = top[0].children;
    row.prepend(back, title);
    row.append(...actions);
  } else ui.who.replaceChildren(...(top ?? []));
  ui.who.classList.toggle("thin", !at.agent && !at.group && !board()); if (had) [...ui.who.querySelectorAll("button")].find(b => b.getAttribute("aria-label") === had)?.focus();
}
function draw() {
  if (!ui) return; const here = at.fresh ? `new ${at.fresh}` : at.agent ? `a ${at.agent}` : at.group ? `g ${at.group}` : "wing", moved = ui.shown !== here; ui.shown = here; if (moved) ui.list.replaceChildren(); drawSide(); drawStrip(); drawHead(here);
  if (at.fresh === "group") sync(ui.list, [{ key: "fresh", sig: "group", make: () => groupMaker(act) }]); else if (at.fresh) sync(ui.list, [{ key: "fresh", sig: at.making, make: fresh }]); else if (at.agent) drawAgent(ui.list, at.agent, act); else if (at.group) drawGroup(ui.list, at.group, act); else drawTalk(ui.list, act);
  ui.list.classList.toggle("empty", !!at.fresh || ui.list.classList.contains("empty")); ui.foot.hidden = at.fresh === "group" || !!(at.fresh && at.making);
  // In a group a question stands in the talk itself, where it came up.
  const qs = at.fresh || at.group ? [] : questions(at.agent);
  const visible = qs.slice(0, 4);
  // If a live question is replaced in place with the same wording, an
  // identical button can land under a finger aimed at the old revision.
  // Retain this one visual guard only for the current conversation.
  const ask = visible.find(q => q.revision);
  const prior = !moved && ui.liveQuestion;
  if (!ask) ui.liveQuestion = null;
  else {
    const same = prior && prior.agent === ask.agent;
    if (!same || prior.id !== ask.revision) {
      ui.liveQuestion = { agent:ask.agent, id:ask.revision, text:ask.text,
        review:!!same && prior.text === ask.text };
    }
    ask.display = ui.liveQuestion;
  }
  sync(ui.ask, visible.map((q, i) => ({ key: q.key, sig: (q.revision ? JSON.stringify([q.target.to,q.target.model,q.options]) : "") + `${i ? "s" : "b"}${q.text}${JSON.stringify(q.agent ? faceOf(agentOf(q.agent), agents()) : "")}`, make: () => block(q, i > 0, ui.field) })));
  drawRoom(); ui.field.draw(); ui.bottom(); document.title = `${questions().length ? `(${questions().length}) ` : ""}Wingman`;
}

async function start() {
  try { await loadHome(); } catch (e) { if (e.constructor.name === "Out") return; root.replaceChildren(h("main", { class: "door away" }, scene(LAND, perch(CREW.slice(1, 3), 68), h("div", { class: "window in" }, mark(WING, { size: 56, state: "resting" }), h("h1", {}, "Wingman can’t be reached"), h("p", {}, e.message.replace(/^Wingman can.t be reached\. /, "")), h("p", {}, h("button", { class: "pill main", type: "button", onclick: () => void start() }, "Try again")))))); return void setTimeout(() => { if (!ui?.app.isConnected) void start(); }, 8000); }
  knocking++; ui?.panel?.dispose?.(); ui?.field.off(); ui = build(); setVoiceSession(true); connect(); void loadBoard(); const word = !sample && location.hash.match(/^#talk=([\w-]{10,60})$/)?.[1]; if (word) { history.replaceState(null, "", location.pathname); const t = setInterval(() => { if (send({ type: "here", word })) clearInterval(t); }, 100); void heard(true, 0); }
  const linked = !sample && location.hash.match(/^#signedin=(.+)$/); arrive(); void loadTurns().then(() => ui.bottom(true), () => {});
  // A return address may be stale or copied. It cannot confirm a connection.
  if (linked) note("Back from sign-in. Check Settings → Apps and accounts for the current status.");
}
const hash = () => { const m = location.hash.match(/^#(agent|group)=([a-z0-9-]+)$/); return m ? { [m[1]]: m[2] } : location.hash === "#new" ? { fresh: "agent" } : location.hash === "#newgroup" && act.groups() ? { fresh: "group" } : {}; };
/** Where the address leads: a talk, what a shortcut of the installed app is for, or something shared from another app. On a phone the list lies under it. */
function arrive() {
  const to = hash(), q = new URLSearchParams(location.search), shared = [q.get("title"), q.get("text"), q.get("url")].filter(Boolean).join("\n").slice(0, 4000), short = location.hash; if (narrow.matches && !history.state) { ui.app.classList.add("listing"); step(false); } else ui.app.classList.remove("listing");
  go(to); if (short === "#night") room({ kind: "night" }); else if (short === "#things") room({ kind: "things" }); else if (short === "#listen") void heard(true, 0); if (shared) ui.field.fill(shared);
}
// A notification that is clicked brings this page to the agent it is about. The steps written down here change the address too.
addEventListener("hashchange", () => { if (ui?.app.isConnected && !history.state) location.hash === "#night" ? room({ kind: "night" }) : go(hash()); });
onOut(() => {
  if (ui?.app.isConnected) endVoiceSession();
  if (!document.querySelector(".door:not(.away)")) void door();
});
onChange(what => { if (!ui?.app.isConnected) return; if (what === "sent") ui.bottom(true); const k = at.room?.kind; if (what === "doors" && k === "computers" || what === "minis" && k === "mini" || what === "mail" && k === "mail" || what === "notes" && (k === "note" || k === "notes") || what === "home" && ["today", "things"].includes(k) || what === "install" && k === "settings") redraw(); draw(); });
onVoice(what => {
  if (!ui) return;
  if (what === "voiceSettings") return ui.panel?.syncVoice?.();
  if (what === "voiceChanged") return note(V.review ? "Choose a voice in Settings after signing in again." : "Voice changed in another tab. Choose a voice in Settings.");
  if (what === "noSpeech") return note("I can’t read this aloud. The text is still in chat.");
  if (what === "excerpt") return note("I read the first part. The full reply is in chat.");
  if (what === "unavailable") return note("Voice unavailable. Check your voice in Settings.");
  if (what === "playback") return note("Couldn’t play the audio. Try Read aloud again.");
  ui.field.level();
  if (what !== "level") ui.field.draw();
  if (what === "speak") changed("speak");
});
// What was asked out loud is answered out loud. Reminders always are.
onAnswer(t => { if (t.voice && V.aloud && t.reply) void speak(t.reply, { automatic:true }); });
onSpeak(e => { if (e.always && (!document.hidden || Date.now() - keyed.at < 180_000)) void speak(e.text); });
// The key for talking, held anywhere on this computer. The words go to Wingman, whatever is open here.
const keyed = { hold: null, at: 0 };
async function heard(quiet, n, owner) {
  const page = ui, sameReply = watchSpokenReply(), here = () => page === ui && page.app.isConnected;
  let on = false;
  try {
    const words = await listen({ quiet, owner, began: () => {
      on = true; keyed.at = Date.now(); if (n) send({ type: "talking", n, ok: true }); sign(true);
    } });
    if (!here()) return;
    if (on) sign(false);
    if (!words) return;
    keyed.at = Date.now(); if (at.agent || at.group || at.fresh) go({});
    if (!sameReply()) { page.field.keepTranscript(words); return; }
    const t = await say(words, { voice: true, blocked: reason => here() && page.field.keepTranscript(words, reason) });
    setTimeout(() => { if (here() && t.running && V.aloud && !V.speaking && !V.pending && !V.on && !V.busy && !S.confirms.length) void speak("On it.", { automatic:true }); }, 3000);
  } catch (e) {
    if (!here()) return;
    if (n && !on) send({ type: "talking", n, ok: false }); else note(e.message);
  }
}
onHeld(e => {
  if (e.on) {
    if (V.pending || V.on || V.busy) return;
    keyed.hold = { n:e.n };
    void heard(false, e.n, keyed.hold);
  } else if (keyed.hold && keyed.hold.n === e.n) {
    const gesture = keyed.hold; keyed.hold = null; stop(!e.drop, gesture);
  }
});
setInterval(() => { tick(); }, 1000); setInterval(() => { if (ui?.app.isConnected && !document.hidden) drawSide(); }, 30_000);
document.addEventListener("keydown", e => {
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k" && !e.isComposing) { e.preventDefault(); if (!e.repeat) find(); }
  // Escape closes what lies over the talk. What stands beside it stays.
  else if (e.key === "Escape" && !e.defaultPrevented && !V.pending && !V.busy && !V.on && ui?.app.isConnected && (at.room || !wide.matches && at.sheet) && !document.querySelector("dialog[open]") && !isPopped()) shutAll();
});
for (const m of [wide, narrow]) m.addEventListener("change", () => { if (!ui?.app.isConnected) return; if (!narrow.matches) ui.app.classList.remove("listing"); if (wide.matches) at.sheet = false; step(false); draw(); });
if (sample) void start(); else fetch("/door/session", { cache: "no-store" }).then(r => r.json()).then(s => s.signedIn === false ? door() : start(), () => start());
