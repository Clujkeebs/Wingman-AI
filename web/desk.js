// Wingman on a computer: who is there and what each one is doing on the left, the talk in the middle, and beside it only what there is to
// look at. The same as on the iPad.
import { api, changed, connect, hangUp, homeNow, loadAgent, loadHome, loadTurns, onAnswer, onChange, onHeld, onOut, onSpeak, refresh, S, say, send, shown, watch } from "./api.js";
import { cardsDo } from "./cards.js";
import { clock, h, icon, moment, plain, span, sync } from "./dom.js";
import { face, faceOf, mark } from "./faces.js";
import { ROOMS } from "./rooms.js";
import { agentHead, block, composer, drawAgent, drawTalk, note, questions } from "./talk.js";
import { hush, listen, onVoice, sign, speak, stop, V } from "./voice.js";

const at = { agent: null, fresh: false, room: null, making: "" }, WING = { art: "wings", kin: "wing" };
const agents = () => S.home?.agents ?? [], agentOf = slug => agents().find(a => a.slug === slug);

// ---------- the way in ----------
const root = document.body.appendChild(h("div", { id: "app" }));
let knocking = 0;
/** Six digits, said to Wingman where they are in already. */
async function door(why = "") {
  hangUp(); ui?.field.off(); const mine = ++knocking, digits = h("p", { class: "digits", "aria-live": "polite" }, "… …"), left = h("p", { class: "dim" }, ""), key = h("input", { type: "password", autocomplete: "off", "aria-label": "Key", placeholder: "Key of your server" }), bad = h("p", { class: "bad", role: "alert" }, why);
  root.replaceChildren(h("main", { class: "door" }, h("div", { class: "in" }, mark(WING, { size: 84 }), h("h1", {}, matchMedia("(pointer: coarse)").matches ? "Your Wingman, in this browser" : "Your Wingman, on this computer"), h("p", {}, "On your iPad or iPhone, say to Wingman:"), h("p", { class: "tell" }, "Connect my computer"), digits, left, bad,
    h("details", {}, h("summary", {}, "I set up this server myself"), h("form", { class: "row", onsubmit: async e => { e.preventDefault(); bad.textContent = ""; try { await post("/door/key", { key: key.value.trim() }); knocking++; void start(); } catch (x) { bad.textContent = x.message; } } }, key, h("button", { class: "pill main", type: "submit" }, "Come in"))))));
  const post = async (path, body) => { const r = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? "That didn't work."); return j; };
  try {
    const k = await post("/door/knock", {}); if (mine !== knocking) return; digits.textContent = `${k.code.slice(0, 3)} ${k.code.slice(3)}`; digits.setAttribute("aria-label", [...k.code].join(" ")); left.textContent = "The number changes every five minutes.";
    while (mine === knocking) { await new Promise(r => setTimeout(r, 1500)); if (mine !== knocking) return; if (document.hidden) continue; const r = await post("/door/wait", { secret: k.secret }).catch(() => ({ state: "waiting" })); if (mine !== knocking) return; if (r.state === "open") return void start(); if (r.state === "over") return void door(); }
  } catch (e) { if (mine !== knocking) return; digits.textContent = ""; left.textContent = ""; bad.textContent = e.message; setTimeout(() => { if (mine === knocking) void door(); }, 20_000); }
}

// ---------- the page ----------
let ui = null;
function go(to) { at.agent = to.agent ?? null; at.fresh = !!to.fresh; if (!to.keep) at.room = null; watch(at.agent); if (at.agent) { void loadAgent(at.agent).then(a => { if (a.unseen) api(`/v1/agents/${a.slug}/seen`, { method: "POST" }).then(homeNow, () => {}); }).catch(e => note(e.message)); } history.replaceState(null, "", at.agent ? `#agent=${at.agent}` : at.fresh ? "#new" : "/app"); ui.shown = null; draw(); ui.bottom(true); if (matchMedia("(pointer: fine)").matches) ui.field.focus(); }
function room(r) { at.room = r; draw(); }
const stopOne = a => { if (a) return void api(`/v1/agents/${a.slug}/say`, { body: { text: "stop" } }).then(homeNow, e => note(e.message)); hush(); void api("/v1/say", { body: { text: "cancel", tz: S.tz } }).then(refresh, e => note(e.message)); };
const act = { go, room, draw: () => draw(), stop: stopOne, busy: () => !at.agent && !at.fresh && S.turns.some(t => t.running), fill: t => ui.field.fill(t), leave,
  /** One sentence, and there is an agent for it, at work. */
  async make(text) { at.making = text; draw(); try { const a = await api("/v1/agents/make", { body: { text, ref: crypto.randomUUID() } }); await loadHome(); at.making = ""; go({ agent: a.slug }); } catch (e) { at.making = ""; draw(); ui.field.fill(text); note(e.message); } } };
cardsDo({ say: (t, fill) => fill ? (go({}), ui.field.fill(t)) : void say(t), open: x => x.agent ? go({ agent: x.agent }) : room(x), note });
/** Only what the server confirms is over: without its answer this computer is still in, and says so. */
async function leave() {
  try { await api("/v1/doors/me", { method: "DELETE" }); } catch (e) { if (e.constructor.name !== "Out") return note("This computer is still signed in: Wingman didn’t answer. Try again in a moment."); }
  try { const reg = await navigator.serviceWorker?.getRegistration("/"); await (await reg?.pushManager.getSubscription())?.unsubscribe(); } catch { /* it had none */ }
  location.hash = ""; void door();
}

function build() {
  const side = h("nav", { class: "side", "aria-label": "Who is here" }), who = h("header", { class: "head" }), strip = h("div", { class: "strip" }), list = h("div", { class: "list", role: "log", "aria-label": "The talk" }), ask = h("div", { class: "asks" }), scroll = h("div", { class: "scroll" }, list), beside = h("aside", { class: "room" });
  const field = composer(() => at.fresh ? { make: true, hint: "Say what it should do" } : at.agent ? { slug: at.agent, hint: `Message ${agentOf(at.agent)?.name ?? "it"}`, kin: faceOf(agentOf(at.agent), agents()).kin } : { hint: "Ask or tell Wingman anything" }, { ...act, stop: () => stopOne(at.agent ? agentOf(at.agent) : null) });
  let low = true; scroll.addEventListener("scroll", () => { low = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80; });
  const main = h("main", { class: "talk" }, who, strip, scroll, h("div", { class: "foot" }, ask, field.el)), app = h("div", { class: "desk" }, side, main, beside); root.replaceChildren(app);
  new ResizeObserver(() => { if (low) scroll.scrollTop = scroll.scrollHeight; }).observe(list); new ResizeObserver(() => { if (low) scroll.scrollTop = scroll.scrollHeight; }).observe(scroll);
  // A file dropped anywhere is handed to whoever is being talked to.
  let over = 0; app.addEventListener("dragenter", e => { e.preventDefault(); over++; app.classList.add("over"); }); app.addEventListener("dragover", e => e.preventDefault()); app.addEventListener("dragleave", () => { if (--over <= 0) { over = 0; app.classList.remove("over"); } }); app.addEventListener("drop", e => { e.preventDefault(); over = 0; app.classList.remove("over"); const l = [...e.dataTransfer.files]; if (l.length) void field.take(l); });
  return { app, side, who, strip, list, ask, scroll, beside, field, shown: null, open: "", bottom: hard => { if (hard) low = true; if (low) requestAnimationFrame(() => { scroll.scrollTop = scroll.scrollHeight; }); } };
}

/** One line for each: what it asks, what it does, or what it said last. */
function line(a) { const q = questions(a.slug)[0]; if (q) return ["blue", `Asks: ${q.text}`]; if (a.status === "waiting") return ["blue", "Waits for your answer"]; if (a.status === "working") return ["on", shown(a.step) || "Getting started"]; if (a.status === "paused") return ["", a.until ? `Paused until ${moment(a.until)}` : "Paused"]; const t = plain(a.last?.who === "note" ? "" : a.last?.text); return a.unseen ? ["on", `${a.failed ? "" : "Done: "}${t}`] : ["", t || (a.next ? `Works again ${moment(a.next)}` : "Ready")]; }
function drawSide() {
  const busy = S.turns.findLast?.(t => t.running), rowOf = (key, on, sig, make) => ({ key, sig: JSON.stringify([on, sig]), make: () => { const el = make(); if (on) el.setAttribute("aria-current", "page"); return el; } });
  const state = !S.online ? "Not connected" : questions().some(q => !q.agent) ? "Needs your answer" : busy ? shown(busy.steps?.at(-1)) || "Thinking" : S.home?.paused ? "Paused" : "Ready when you are", all = agents();
  const wing = rowOf("wing", !at.agent && !at.fresh, [state, !!busy], () => h("button", { class: "who wingman", type: "button", "data-kin": "wing", onclick: () => go({}) }, mark(WING, { size: 40, state: busy ? "working" : "still" }), h("span", { class: "w" }, h("b", {}, "Wingman"), h("small", {}, state))));
  const rows = all.map(a => { const [c, t] = line(a), f = faceOf(a, all), time = a.status === "working" && a.since ? span(Date.now() - a.since) : ""; return rowOf(`a-${a.slug}`, at.agent === a.slug, [a.name, a.status, c, t, time, a.unseen, f.kin], () => h("button", { class: "who", type: "button", "data-kin": f.kin, onclick: () => go({ agent: a.slug }) }, face(a, all, { size: 40 }), h("span", { class: "w" }, h("span", { class: "row" }, h("b", {}, a.name), time ? h("span", { class: "ago" }, time) : null), h("small", { class: c }, t)))); });
  if (!ui.side.children.length) ui.side.append(h("div", { class: "people" }), h("div", { class: "ends" }, h("button", { class: "pill things", type: "button", onclick: () => room(at.room?.kind === "things" ? null : { kind: "things" }) }, icon("grid", 18), h("span", {}, "My things")), h("button", { class: "round cog", type: "button", "aria-label": "Settings", onclick: () => room(at.room?.kind === "settings" ? null : { kind: "settings" }) }, icon("gear", 20))));
  sync(ui.side.firstChild, [wing, ...(all.length ? [{ key: "title", sig: "1", make: () => h("h2", {}, "Your agents") }] : []), ...rows, rowOf("new", at.fresh, all.length ? 1 : 0, () => h("button", { class: "who new", type: "button", onclick: () => go({ fresh: true }) }, h("span", { class: "plus" }, icon("plus", 18)), h("span", { class: "w" }, h("b", {}, "New agent"), all.length ? null : h("small", {}, "Say what it should do"))))]);
  const k = at.room?.kind; ui.side.querySelector(".things").classList.toggle("on", !!k && !["browser", "edit"].includes(k) && !SET.has(k)); ui.side.querySelector(".cog").classList.toggle("on", SET.has(k));
}
const SET = new Set(["settings", "apps", "mailbox", "alone", "voice", "computers"]);

function drawStrip() {
  const now = Date.now(), away = at.agent || at.fresh, l = away ? [] : (S.home?.reminders ?? []).filter(r => r.kind === "timer" && r.at - now < 2 * 3_600_000 && r.at > now - 60_000), lock = away ? null : S.home?.lock;
  sync(ui.strip, [...(lock?.on ? [{ key: "lock", sig: String(lock.until), make: () => h("div", { class: "line" }, icon("timer"), h("b", {}, lock.goal || "Locked in"), h("span", { class: "side" }, `until ${clock(lock.until)}`)) }] : []), ...l.map(r => ({ key: `r${r.id}`, sig: String(r.at), make: () => h("div", { class: "line" }, icon("timer"), h("b", {}, r.text || "Timer"), h("span", { class: "side", "data-left": r.at }, ""), h("button", { class: "round", type: "button", "aria-label": "Turn it off", onclick: () => api(`/v1/reminders/${r.id}`, { method: "DELETE" }).then(homeNow, e => note(e.message)) }, icon("close", 16))) }))]); tick();
}
function tick() { for (const el of document.querySelectorAll("[data-left]")) { const s = Math.max(0, Math.round((Number(el.dataset.left) - Date.now()) / 1000)); el.textContent = `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}`; } }

const IDEAS = ["Answer the messages buyers send me on eBay", "Every morning at 8, tell me what’s new in trading cards", "Find apartments in my city under $2,000 and tell me when a new one shows up", "Build me a page for my shop", "Plan my next trip, day by day"];
const fresh = () => at.making ? h("div", { class: "hello making" }, h("i", { class: "spin big" }), h("h1", {}, "Getting it ready"), h("p", { class: "dim" }, at.making)) : h("div", { class: "hello" }, h("h1", {}, "What should your agent do?"), h("p", { class: "dim" }, "One sentence is enough. It gets its own computer and browser, starts right away, and keeps going when this one is off."), h("ul", { class: "ideas" }, IDEAS.map(t => h("li", {}, h("button", { type: "button", onclick: () => ui.field.fill(t) }, t)))));

/** The agent's browser opens by itself while there is one, and stays closed once it was closed. */
const shut = new Set();
function drawRoom() {
  const a = at.agent && agentOf(at.agent), web = a?.browser?.url && !shut.has(a.slug) ? { kind: "browser", slug: a.slug } : null, r = at.room ?? web, key = r ? JSON.stringify(r) : ""; ui.app.classList.toggle("three", !!r);
  if (ui.open === key) return; ui.open = key; if (!r) return ui.beside.replaceChildren(); const close = x => { if (!x && r.kind === "browser") shut.add(r.slug); room(x); }; ui.beside.replaceChildren(ROOMS[r.kind]?.(r, { ...act, room: close }) ?? ""); ui.beside.scrollTop = 0;
}
function redraw() { ui.open = ""; }

function draw() {
  if (!ui) return; const here = at.fresh ? "new" : at.agent ?? "wing", moved = ui.shown !== here; ui.shown = here; if (moved) ui.list.replaceChildren(); drawSide(); drawStrip();
  if (at.agent && !agentOf(at.agent) && S.home && !S.agents.has(at.agent)) { /* it is on its way, or gone */ }
  const top = at.agent ? agentHead(at.agent, act) : null, sig = at.agent ? JSON.stringify([agentOf(at.agent)?.name, agentOf(at.agent)?.status, agentOf(at.agent)?.step, agentOf(at.agent)?.role, agentOf(at.agent)?.next, questions(at.agent)[0]?.text]) : ""; if (ui.who.dataset.sig !== sig + here) { ui.who.dataset.sig = sig + here; ui.who.replaceChildren(...(top ?? [])); }
  if (at.fresh) sync(ui.list, [{ key: "fresh", sig: at.making, make: fresh }]); else if (at.agent) drawAgent(ui.list, at.agent, act); else drawTalk(ui.list, act);
  ui.list.classList.toggle("empty", at.fresh || ui.list.classList.contains("empty"));
  const qs = at.fresh ? [] : questions(at.agent); sync(ui.ask, qs.slice(0, 4).map((q, i) => ({ key: q.key, sig: `${i ? "s" : "b"}${q.text}`, make: () => block(q, i > 0) })));
  drawRoom(); ui.field.draw(); ui.bottom(); document.title = `${questions().length ? `(${questions().length}) ` : ""}Wingman`;
}

async function start() {
  try { await loadHome(); } catch (e) { if (e.constructor.name === "Out") return; root.replaceChildren(h("main", { class: "door away" }, h("div", { class: "in" }, mark(WING, { size: 84, state: "resting" }), h("h1", {}, "Wingman can’t be reached"), h("p", {}, e.message), h("button", { class: "pill main", type: "button", onclick: () => void start() }, "Try again")))); return void setTimeout(() => { if (!ui?.app.isConnected) void start(); }, 8000); }
  knocking++; ui?.field.off(); ui = build(); connect(); const word = location.hash.match(/^#talk=([\w-]{10,60})$/)?.[1]; if (word) { history.replaceState(null, "", location.pathname); const t = setInterval(() => { if (send({ type: "here", word })) clearInterval(t); }, 100); void heard(true, 0); }
  const linked = location.hash.match(/^#signedin=(.+)$/); go(hash()); void loadTurns().then(() => ui.bottom(true), () => {});
  if (linked) note(`${decodeURIComponent(linked[1])} is connected.`);
}
const hash = () => { const m = location.hash.match(/^#agent=([a-z0-9-]+)$/); return m ? { agent: m[1] } : location.hash === "#new" ? { fresh: true } : {}; };
// A notification that is clicked brings this page to the agent it is about.
addEventListener("hashchange", () => { if (ui?.app.isConnected) go(hash()); });
onOut(() => { if (!document.querySelector(".door:not(.away)")) void door(); });
onChange(what => { if (!ui?.app.isConnected) return; if (what === "sent") ui.bottom(true); const k = at.room?.kind; if (what === "doors" && k === "computers" || what === "minis" && k === "mini" || what === "mail" && k === "mail" || what === "notes" && (k === "note" || k === "notes") || what === "home" && ["today", "things"].includes(k)) redraw(); draw(); });
onVoice(what => { if (!ui) return; if (what === "level") ui.field.level(); else { ui.field.level(); ui.field.draw(); if (what === "speak") changed("speak"); } });
// What was asked out loud is answered out loud. Reminders always are.
onAnswer(t => { if (t.voice && V.aloud && t.reply) void speak(t.reply); });
onSpeak(e => { if (e.always && (!document.hidden || Date.now() - keyed.at < 180_000)) void speak(e.text); });
// The key for talking, held anywhere on this computer. The words go to Wingman, whatever is open here.
const keyed = { n: 0, at: 0 };
async function heard(quiet, n) {
  let on = false; try { const words = await listen({ quiet, began: () => { on = true; keyed.at = Date.now(); if (n) send({ type: "talking", n, ok: true }); sign(true); } }); if (on) sign(false); if (words) { keyed.at = Date.now(); if (at.agent || at.fresh) go({}); const t = await say(words, { voice: true }); setTimeout(() => { if (t.running && V.aloud && !V.speaking && !V.on && !S.confirms.length) void speak("On it."); }, 3000); } }
  catch (e) { if (n && !on) send({ type: "talking", n, ok: false }); else note(e.message); }
}
onHeld(e => { if (e.on) { keyed.n = e.n; void heard(false, e.n); } else if (keyed.n === e.n) stop(!e.drop); });
setInterval(() => { tick(); }, 1000); setInterval(() => { if (ui?.app.isConnected && !document.hidden) drawSide(); }, 30_000);
void start(); void send;
