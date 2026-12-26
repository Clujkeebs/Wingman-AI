// The talk: your words on the right, Wingman's plain on the left, news from your agents with their bird, and what needs you last, right above
// the field, with buttons that say what they do. The same for one agent. A group's talk is in groups.js.
import { answer, api, sample, homeNow, loadAgent, loadTurns, S, say, shown, takeBack, tellNow, toAgent, toGroup } from "./api.js";
import { card, copy } from "./cards.js";
import { h, icon, menu, moment, plain, pop, rich, sync } from "./dom.js";
import { judge, markOf, question, questionLine, why } from "./feedback.js";
import { face, faceOf, mark, pair, perch, WING } from "./faces.js";
import { scene } from "./scene.js";
import { hold as rests } from "./touch.js";
import { hush, listen, speak, stop, V } from "./voice.js";

// ---------- questions ----------
const VERBS = { send: "Send it", reply: "Send it", text: "Send it", email: "Send it", post: "Post it", publish: "Publish it", tweet: "Post it", delete: "Delete it", remove: "Remove it", buy: "Buy it", order: "Order it", pay: "Pay it", book: "Book it", move: "Move it", cancel: "Cancel it", share: "Share it", submit: "Submit it", save: "Save it", open: "Open it", install: "Install it", merge: "Merge it", sign: "Sign in", tap: "Tap it", click: "Tap it", add: "Add it", invite: "Invite them", call: "Call" };
/** The button says the thing itself: "Send it", never "Approve". */
export function yes(q) { const w = q.toLowerCase().match(/[\p{L}’']+/gu) ?? []; return w[0] === "put" && (w.includes("live") || w.includes("online")) ? "Put it live" : VERBS[w[0]] ?? "Yes, do it"; }
const asked = t => { const x = t.trim(); return /[?!.:…]$/.test(x) || x.length > 160 ? x : `${x}?`; };
const agentOf = slug => S.home?.agents.find(a => a.slug === slug);

/** Everything that waits for them, what is most pressing first. */
export function questions(slug = null) {
  // An agent's question begins with its name, which is shown above it. The button is about what comes after.
  const own = S.confirms.map(c => ({ ...c, text: plain(c.from && c.text.startsWith(`${c.from}:`) ? c.text.slice(c.from.length + 1).trim() : c.text) })).map(c => ({ key: c.id, agent: c.agent, from: c.from || "Wingman", text: asked(c.text), detail: (c.because ?? []).join(" "), yes: yes(c.text), no: "No", ok: () => answer(c.id, true), refuse: () => answer(c.id, false), always: c.always ? () => answer(c.id, true, true) : null, place: c.always, soon: !String(c.id).startsWith("a") }));
  const rules = S.rules.map(r => ({ key: `r${r.id}`, from: "Wingman", text: `Keep this as a rule? ${r.text}`, detail: r.effect === "block" ? "I refuse it from now on." : "I ask first from now on.", yes: "Keep it", no: "No", ok: () => rule(r, true), refuse: () => rule(r, false) }));
  const done = n => { n.seen = 1; void api(`/v1/notices/${n.id}/dismissed`, { method: "POST" }).then(homeNow, () => {}); void api("/v1/notices/seen", { body: { ids: [n.id] } }).catch(() => {}); };
  const picks = (S.home?.notices ?? []).filter(n => n.kind === "needs" && !n.approval && n.agent && !n.seen && options(n).length).slice(0, 3).map(n => ({ key: `p${n.id}`, agent: n.agent, from: agentOf(n.agent)?.name ?? "Wingman", text: plain(n.body || n.title), options: options(n), pick: o => { done(n); return toAgent(n.agent, o); }, refuse: () => done(n) }));
  const ideas = (S.home?.notices ?? []).filter(n => n.kind === "idea" && !n.seen && !n.taken).slice(0, 2).map(n => ({ key: `i${n.id}`, from: "Wingman", text: n.title, detail: plain(n.body), yes: "Do it", no: "No thanks", ok: () => { n.seen = 1; return api(`/v1/notices/${n.id}/do`, { method: "POST" }).then(homeNow); }, refuse: () => done(n) }));
  const all = [...own.filter(q => q.soon), ...rules, ...own.filter(q => !q.soon), ...picks, ...ideas]; return slug ? all.filter(q => q.agent === slug) : all;
}
export const options = n => { try { const o = typeof n.options === "string" ? JSON.parse(n.options) : n.options; return Array.isArray(o) ? o : []; } catch { return []; } };
const rule = async (r, on) => { S.rules = S.rules.filter(x => x !== r); await api(`/v1/rules/${r.id}`, { body: { active: on } }).catch(() => {}); homeNow(); };

export function block(q, small = false) {
  const a = q.agent && agentOf(q.agent), f = a ? faceOf(a, S.home.agents) : WING, who = size => mark(f, { size });
  const go = f2 => async e => { const box = e.currentTarget.closest(".ask"); box.classList.add("gone"); try { await f2(); } catch (x) { box.classList.remove("gone"); note(x.message); } };
  const later = h("button", { class: "round later", type: "button", title: "Answer later", "aria-label": "Answer later" }, icon("close", 18));
  const reopen = h("button", { class: "reopen", type: "button", hidden: true }, `Question from ${q.from} · Show`);
  const fold = on => {
    const box = later.closest(".ask");
    box.classList.toggle("folded", on);
    reopen.hidden = !on;
    (on ? reopen : later).focus();
  };
  later.onclick = () => fold(true);
  reopen.onclick = () => fold(false);
  if (small) return h("section", { class: "ask small", "data-kin": f.kin }, who(30), h("div", { class: "w" }, h("small", {}, q.from), h("b", {}, q.text)), later, reopen, h("button", { class: "pill", type: "button", onclick: e => {
    const current = e.currentTarget.closest(".ask"), full = block(q);
    full.dataset.key = current.dataset.key; full.dataset.sig = current.dataset.sig;
    current.replaceWith(full); full.querySelector(".later").focus();
  } }, "Review"));
  return h("section", { class: "ask", "data-kin": f.kin, "aria-label": `${q.from} asks` }, h("div", { class: "from" }, who(28), h("b", {}, q.from), later), reopen, h("h2", {}, q.text), q.detail ? h("p", {}, q.detail) : null,
    q.options ? h("div", { class: "options" }, q.options.map((o, i) => h("button", { class: `pill ${i ? "" : "main"}`, type: "button", onclick: go(() => q.pick(o)) }, o))) : h("div", { class: "row" }, h("button", { class: "pill main", type: "button", onclick: go(q.ok) }, q.yes), h("button", { class: "pill", type: "button", onclick: go(q.refuse) }, q.no)),
    q.always ? h("button", { class: "always", type: "button", onclick: go(q.always) }, `Yes, and don’t ask again on ${q.place}`) : null);
}

// ---------- what was said ----------
/** What can be done with one message: three dots beside it for a mouse, a long press for a finger. */
function withMenu(el, text, { told, more = [], loud = false } = {}) {
  const open2 = by => menu(by, [...more, ["copy", "Copy", () => navigator.clipboard.writeText(text).then(() => note("Copied"), () => note("This browser didn’t let me copy it."))], loud ? ["say", "Read aloud", () => void speak(text)] : null, told ? ["list", "What it was told", () => heard2(by, told)] : null], { side: "right" });
  const dots = h("button", { class: "round small dots", type: "button", "aria-label": "More about this message", "aria-haspopup": "menu", onclick: () => open2(dots) }, icon("more", 17)), box = h("div", { class: `msg${el.classList.contains("you") ? " mine" : ""}` }, el, dots); rests(el, () => open2(el), true); return box;
}
/** How their words reached it, when a quiet step had made them clearer. */
const heard2 = (by, told) => { pop(by, h("div", { class: "told", role: "dialog", "aria-label": "What it was told" }, h("small", {}, "What it was told"), h("p", {}, told)), { side: "right" }); };
/** What they want it to hear at its next step, not only at the end. */
const hurried = new Set();
/** It is on something and hasn't read this yet. */
function waits(m, slug, act) {
  const soon = hurried.has(m.id), now = e => { const b = e?.currentTarget, ids = (S.agents.get(slug)?.messages ?? []).filter(x => x.state === "waits").map(x => x.id); if (b) b.disabled = true; ids.forEach(i => hurried.add(i)); return tellNow(slug).catch(x => { ids.forEach(i => hurried.delete(i)); note(x.message); if (b) b.disabled = false; }); }, back = () => takeBack(slug, m.id).then(t => act.fill(t || m.text), x => note(x.message));
  return h("div", { class: "waits" }, withMenu(h("div", { class: "you" }, m.text), m.text, { told: m.told, more: [soon ? null : ["send", "Tell it now", () => now()], ["back", "Take back", back]].filter(Boolean) }), h("p", {}, h("span", {}, soon ? "Reads this at its next step" : "Reads this when it’s done with that"), soon ? null : h("button", { type: "button", onclick: now }, "Tell it now"), h("button", { class: "takeback", type: "button", onclick: back }, "Take back")));
}
const open = new Set();
const step = (t, now) => h("li", { class: now ? "now" : "" }, now ? h("i", { class: "spin" }) : icon("check", 16), h("span", {}, t));
function turn(t, newest, act) {
  const steps = t.steps ?? [], whole = open.has(t.id), wait = t.running && questions().some(q => q.soon);
  return h("article", { class: "turn" },
    t.pictures?.length ? h("div", { class: "shots" }, t.pictures.map(u => h("img", { src: u, alt: "What you showed" }))) : null,
    withMenu(h("div", { class: "you" }, t.text), t.text, { told: t.told }),
    t.running || whole && steps.length ? h("ol", { class: "steps" }, (whole ? steps : steps.slice(t.running ? -4 : 0, t.running ? -1 : undefined)).map(x => step(x)), t.running && !t.reply ? wait ? h("li", { class: "held" }, icon("hand", 16), h("span", {}, "Waiting for you")) : step(steps.at(-1) ?? "Thinking", true) : null) : null,
    t.reply ? h("div", { class: `said${t.ok ? "" : " bad"}` }, rich(t.reply)) : null,
    (t.cards ?? []).map(c => card(c)),
    newest && !t.running ? h("div", { class: "acts" },
      steps.length ? h("button", { type: "button", onclick: () => { whole ? open.delete(t.id) : open.add(t.id); act.draw(); } }, whole ? "Hide the steps" : `What I did, ${steps.length} step${steps.length === 1 ? "" : "s"}`) : null,
      t.back ? h("button", { type: "button", onclick: async () => { try { const r = await api(`/v1/back/${t.back}`, { method: "POST" }); note(r.say); await loadTurns(); } catch (e) { note(e.message); } } }, "Undo") : null,
      t.reply ? h("button", { type: "button", onclick: e => copy(t.reply, e.currentTarget) }, "Copy") : null,
      t.reply ? h("button", { type: "button", onclick: () => V.speaking ? hush() : void speak(t.reply) }, V.speaking ? "Stop reading" : "Read aloud") : null,
      t.reply && t.lane !== "memory" && typeof t.id === "number" ? judge({ task: t.id }) : null) : null, newest && !t.running && t.reply && typeof t.id === "number" ? why({ task: t.id }) : null);
}
function news(n, act) {
  const g = n.group && S.groups?.find(x => x.slug === n.group), a = !g && n.agent && agentOf(n.agent), f = a ? faceOf(a, S.home.agents) : WING;
  return h("button", { class: "news", type: "button", onclick: () => { void api("/v1/notices/seen", { body: { ids: [n.id] } }).catch(() => {}); if (g) act.go({ group: g.slug }); else if (a) act.go({ agent: a.slug }); else if (String(n.key ?? "").startsWith("notes:")) act.room({ kind: "note", id: n.key.slice(6) }); } },
    g ? pair(g, S.home.agents, { size: 30 }) : mark(f, { size: 38 }), h("span", { class: "w" }, h("small", {}, h("b", {}, g?.name ?? a?.name ?? "Wingman"), ` ${moment(n.ts)}`), h("b", { class: "t" }, plain(n.title)), n.body ? h("span", {}, plain(n.body)) : null));
}
const today = t => new Date(t).toDateString() === new Date().toDateString();
export const times = (l, after = 10 * 60_000) => l.flatMap((x, i) => { const gap = i && x.ts - l[i - 1].ts > after || !i && l.length > 1; return gap ? [{ key: `t${x.key}`, sig: String(x.ts), make: () => h("p", { class: "time" }, moment(x.ts)) }, x] : [x]; });

export function drawTalk(box, act) {
  const last = S.turns.at(-1)?.id, talk = S.turns.map(t => ({ ts: t.ts, key: `q${t.id}`, sig: JSON.stringify([t.reply, t.ok, t.running, t.running || open.has(t.id) ? t.steps : t.steps.length, t.back, t.cards.map(c => c.id), t.id === last, open.has(t.id), t.id === last && V.speaking, t.id === last && markOf({ task: t.id }), t.running && S.confirms.length]), make: () => turn(t, t.id === last, act) }));
  const told = (S.home?.notices ?? []).filter(n => !n.approval && n.kind !== "idea" && !(n.kind === "needs" && options(n).length) && (!n.seen || today(n.ts)) && n.sent !== 0 && n.kind !== "remind").slice(0, 12).map(n => ({ ts: n.ts, key: `n${n.id}`, sig: n.title + n.body, make: () => news(n, act) }));
  const all = [...talk, ...told].sort((a, b) => a.ts - b.ts); box.classList.toggle("empty", !all.length);
  const q = all.length && !S.turns.some(t => t.running) ? question() : null; sync(box, all.length ? [...times(all), ...(q ? [{ key: "howwasit", sig: `${q.id}${markOf(q)}`, make: () => questionLine(q) }] : [])] : [{ key: "hello", sig: "1", make: () => hello(act) }]);
}
function hello(act) {
  const list = h("ul", { class: "tries" }); api("/v1/offers").then(l => { const g = new Set(), some = l.filter(o => { if (g.has(o.group)) return false; g.add(o.group); return true; }).slice(0, 3); list.replaceChildren(...some.map(o => h("li", {}, h("button", { type: "button", onclick: () => act.fill(o.say) }, o.say), h("small", {}, o.what)))); }, () => {});
  return h("div", { class: "hello" }, scene({ seed: 11, clouds: [[120, 90, .8], [760, 120, 1]] }, perch([["pip", "sun"], ["owl", "violet"], ["duck", "raspberry"]], 62), h("div", { class: "window" }, h("h1", {}, "Hi, I’m Wingman. What should we get done?"), h("p", { class: "dim" }, "Say it like you’d say it to a friend."), list)));
}

// ---------- one agent ----------
export function drawAgent(box, slug, act) {
  const a = S.agents.get(slug), v = agentOf(slug) ?? a, end = v?.status === "working" ? null : a?.messages.findLast(m => m.who === "agent" && m.text)?.id; if (!a || !v) return sync(box, [{ key: "wait", sig: "1", make: () => h("p", { class: "time" }, "One moment") }]); const steps = a.steps ?? [];
  const said = a.messages.filter(m => m.who !== "note" && m.text && m.state !== "waits").map(m => ({ ts: m.ts, key: `m${m.id}`, sig: JSON.stringify([m.text, m.state, m.told, m.id === end && markOf({ agent: slug, msg: m.id })]), make: () => { const el = m.who === "owner" ? withMenu(h("div", { class: "you" }, m.text), m.text, { told: m.told }) : withMenu(h("div", { class: "said" }, rich(m.text)), plain(m.text), { loud: true }); return m.id === end && typeof m.id === "number" ? h("div", { class: "turn" }, el, h("div", { class: "acts" }, judge({ agent: slug, msg: m.id })), why({ agent: slug, msg: m.id })) : el; } }));
  const cards = (a.cards ?? []).map(c => ({ ts: c.ts, key: `c${c.id}`, sig: String(c.id), make: () => card(c, t => toAgent(slug, t)) ?? h("span") }));
  const all = [...said, ...cards].sort((x, y) => x.ts - y.ts), last = [...new Set([...steps.slice(-4), shown(v.step)].filter(Boolean))];
  sync(box, [...times(all), ...(v.status === "working" ? [{ key: "now", sig: JSON.stringify(last), make: () => h("ol", { class: "steps" }, last.slice(0, -1).map(x => step(x)), step(last.at(-1) ?? "Getting started", true)) }] : []), ...a.messages.filter(m => m.state === "waits").map(m => ({ key: `m${m.id}`, sig: `waits ${hurried.has(m.id)} ${m.text}`, make: () => waits(m, slug, act) }))]); box.classList.toggle("empty", false);
}
/** The line on top of a talk: who it is, how it stands, and what can be done right now. In a narrow window it leads back to the list. */
export const topLine = (act, mark, title, state, tone, ...tools) => [h("div", { class: "row" }, h("button", { class: "round back", type: "button", "aria-label": "Back to the list", onclick: () => act.list() }, icon("back"), act.elsewhere() ? h("i", { class: `dot is-${act.elsewhere()}` }) : null), h("div", { class: "whois", onclick: tools.length ? () => act.side() : undefined }, mark, h("div", { class: "w" }, h("h1", {}, title), state ? h("p", { class: tone ?? "" }, state) : null)), ...tools)];
export const details = (act, name, label = `Details of ${name}`) => h("button", { class: "round", type: "button", "aria-label": label, title: name ? "Details" : label, "aria-pressed": String(act.beside()), onclick: () => act.side() }, icon(matchMedia("(min-width: 1181px)").matches ? "panel" : "more", 20));
export function agentHead(slug, act) {
  const a = agentOf(slug) ?? S.agents.get(slug); if (!a) return null; const q = questions(slug)[0];
  const state = q ? `Asks: ${q.text}` : a.status === "waiting" ? "Waits for your answer" : a.status === "working" ? shown(a.step) || "Working" : a.status === "paused" ? `Paused${a.until ? ` until ${moment(a.until)}` : ""}` : a.next ? `Works again ${today(a.next) ? "today at" : ""} ${moment(a.next)}`.replace("  ", " ") : "Ready";
  return topLine(act, face(a, S.home?.agents, { size: 36, dot: false }), a.name, state, q || a.status === "waiting" ? "asks" : "",
    a.browser?.url && !act.beside() ? h("button", { class: "pill quiet watch", type: "button", onclick: () => act.side("computer") }, "Watch") : null, a.status === "working" ? h("button", { class: "pill quiet stop", type: "button", onclick: () => act.stop(a) }, "Stop") : null, details(act, a.name));
}

// ---------- the field ----------
let noteAt = 0, noteBox = null;
/** One line of news about what was just done here, gone after a moment. */
export function note(text) { if (!text) return; noteBox ??= document.body.appendChild(h("div", { class: "note", role: "status" })); noteBox.textContent = text; noteBox.classList.add("on"); clearTimeout(noteAt); noteAt = setTimeout(() => noteBox.classList.remove("on"), 5000); }

/** `where()`: whom it goes to. In a group, @ offers who is in it. */
export function composer(where, act) {
  let files = [], hold = 0, near = [], pickAt = -1, on = 0, left = -1; const over = new AbortController(), once = { signal: over.signal };
  const box = h("textarea", { rows: 1, "aria-label": "Message", autocomplete: "off", enterkeyhint: "send" }), shelf = h("div", { class: "files" }), pick = h("input", { type: "file", multiple: true, hidden: true, onchange: () => { void take([...pick.files]); pick.value = ""; } }), snap = h("input", { type: "file", accept: "image/*", capture: "environment", hidden: true, onchange: () => { void take([...snap.files]); snap.value = ""; } });
  const bars = h("span", { class: "bars", "aria-hidden": "true" }, Array.from({ length: 5 }, () => h("i"))), word = h("span", {}), main = h("button", { class: "talkkey", type: "button", onclick: () => main.dataset.do === "send" ? void go() : V.on ? stop(true) : void talk() }, bars, word), cancel = h("button", { class: "round", type: "button", "aria-label": "Stop listening", hidden: true, onclick: () => stop(false) }, icon("close"));
  const halt = h("button", { class: "pill halt", type: "button", hidden: true, onclick: () => act.stop() }, "Stop"), form = h("form", { class: "field", onsubmit: e => { e.preventDefault(); void go(); } }, h("button", { class: "round plusone", type: "button", "aria-label": "Add something", title: "Add something", "aria-haspopup": "menu", onclick: e => { const w = where(); menu(e.currentTarget, w.group ? [["at", "Name somebody", () => { box.focus(); const s = box.selectionStart, gap = s && !/\s/.test(box.value[s - 1]) ? " " : ""; box.setRangeText(`${gap}@`, s, box.selectionEnd, "end"); box.dispatchEvent(new Event("input")); }, "Then only they answer"]] : [["clip", "A file or a picture", () => pick.click()], matchMedia("(pointer: coarse)").matches ? ["photo", "Take a photo", () => snap.click()] : null, w.slug && S.agents.get(w.slug)?.routines ? ["timer", "A routine", () => act.side("details", "routine"), "It does it again and again"] : null, w.make ? null : ["note2", "Learn from a post", () => act.room({ kind: "learn", ...(w.slug ? { agent: w.slug } : {}) }), "Its link, or a screenshot"], w.slug ? null : ["bulb", "What you can ask", () => act.room({ kind: "ideas" })], w.make ? null : ["pen", "I wish it would…", () => act.room({ kind: "wish" })]], { side: "top" }); } }, icon("plus", 20)), box, cancel, halt, main), names = h("ul", { class: "names", id: "names", role: "listbox", "aria-label": "Who is in the group", hidden: true }), whole = h("div", { class: "composer" }, names, shelf, form, pick, snap);
  /** The member whose name is being written after an @, if there is one. */
  const offer = () => {
    const w = where(), m = w.members && box.selectionStart === box.selectionEnd && box.value.slice(0, box.selectionStart).match(/(?:^|[\s(])@([\p{L}\d][\p{L}\d ]{0,24}|)$/u), at = m ? box.selectionStart - m[1].length - 1 : -1, q = m?.[1].toLowerCase() ?? "";
    near = !m || at === left ? [] : w.members().filter(a => a.name.toLowerCase().startsWith(q) || q && a.name.toLowerCase().split(" ").some(x => x.startsWith(q))).filter(a => a.name.toLowerCase() !== q.trim()).slice(0, 8); if (!m) left = -1; pickAt = at; on = Math.min(on, Math.max(0, near.length - 1)); names.hidden = !near.length; box.setAttribute("aria-expanded", String(!!near.length));
    names.replaceChildren(...near.map((a, i) => h("li", { id: `name-${i}`, role: "option", "aria-selected": String(i === on), onpointerdown: e => { e.preventDefault(); put(a); }, onpointermove: () => { if (on !== i) { on = i; offer(); } } }, face(a, S.home?.agents, { size: 26, dot: false }), h("b", {}, a.name), h("small", {}, a.role)))); if (near.length) box.setAttribute("aria-activedescendant", `name-${on}`); else box.removeAttribute("aria-activedescendant");
  };
  const put = a => { const from = box.selectionStart, to = `@${a.name} `; box.setRangeText(to, pickAt, from, "end"); on = 0; draw(); grow(); offer(); box.focus(); };
  const grow = () => { box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight, 220)}px`; };
  const draw = () => {
    const w = where(), text = box.value.trim() || files.length; whole.classList.toggle("on", V.on); box.placeholder = V.on ? "Listening" : V.busy ? "Writing it down" : w.hint; box.disabled = V.busy;
    main.dataset.do = text && !V.on ? "send" : "talk"; word.textContent = V.on ? "Send" : V.busy ? "One moment" : text ? "Send" : "Talk"; main.disabled = V.busy || (sample && !text); if (sample) word.textContent = "Send"; main.title = sample || V.on || text ? "" : "Or hold the space bar"; main.setAttribute("aria-label", word.textContent); cancel.hidden = !V.on; halt.hidden = V.on || !act.busy();
  };
  const level = () => { [...bars.children].forEach((b, i) => { b.style.transform = V.on ? `scaleY(${Math.max(.25, Math.min(1.6, V.level * [.8, 1.3, 1.7, 1.2, .7][i] + .25))})` : ""; }); };
  async function go(text = box.value.trim(), voice = false) {
    const sent = files; if (!text && !sent.length) return; box.value = ""; files = []; showFiles(); draw(); grow(); offer(); hush();
    try {
      const w = where(), pics = sent.filter(f => f.data), rest = sent.filter(f => !f.data);
      if (w.make && !text) { files = sent; showFiles(); draw(); return note("Say what it should do with that."); }
      if (rest.length || pics.length && (w.slug || w.make)) {
        const ids = []; for (const f of sent) ids.push((await api("/v1/share/file", { raw: f.file, headers: { "x-name": encodeURIComponent(f.file.name || "picture.jpg"), "content-type": "application/octet-stream" } })).id);
        // A new agent is made of the words, and what belongs to them comes right after. "Also" is heard at once, also by one that is at work already.
        if (w.make) { const a = await act.make(text); if (!a) { files = sent; showFiles(); return draw(); } w.slug = a.slug; text = "Also use what I showed you."; }
        const r = await api("/v1/share", { body: { ...(w.slug ? { to: w.slug } : {}), say: text, files: ids } }); if (w.slug) await loadAgent(w.slug); else if (r.notes) act.room({ kind: "note", id: r.notes }); else { homeNow(); act.go({ agent: r.agent }); }
      } else if (w.make) await act.make(text); else if (w.group) await toGroup(w.group, text); else if (w.slug) await toAgent(w.slug, text); else await say(text || "What is this?", { pictures: pics, voice });
    } catch (e) { note(e.message); if (!box.value) { box.value = text; files = sent; showFiles(); draw(); grow(); } }
  }
  async function talk(quiet = true) { try { const t = await listen({ quiet }); if (t) await go(t, true); else if (t === null && !V.on) draw(); } catch (e) { note(e.message); draw(); } }
  const showFiles = () => shelf.replaceChildren(...files.map(f => h("span", { class: "chip" }, f.url ? h("img", { src: f.url, alt: "" }) : icon("file", 18), h("span", {}, f.file.name || "Picture"), h("button", { type: "button", "aria-label": `Leave out ${f.file.name || "the picture"}`, onclick: () => { files = files.filter(x => x !== f); showFiles(); draw(); } }, icon("close", 14)))));
  async function take(list) { if (sample) return note("Files need a connected workspace."); if (where().group) return note("A file goes to one agent at a time. Open the agent and drop it there."); for (const file of list.slice(0, 6)) { if (file.size > 40e6) { note(`${file.name} is larger than 40 MB.`); continue; } const f = { file }; if (/^image\//.test(file.type) && files.filter(x => x.data).length < 4) try { Object.assign(f, await jpeg(file)); } catch { /* it goes as a file */ } files.push(f); } showFiles(); draw(); box.focus(); }
  box.addEventListener("input", () => { draw(); grow(); offer(); if (box.value && V.on) stop(false); });
  box.addEventListener("click", offer); box.addEventListener("blur", () => { names.hidden = true; near = []; });
  box.addEventListener("keydown", e => { if (near.length && !e.isComposing) { const n = near.length; if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); on = (on + (e.key === "ArrowDown" ? 1 : n - 1)) % n; return offer(); } if (e.key === "Enter" && !e.shiftKey || e.key === "Tab") { e.preventDefault(); return put(near[on]); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); left = pickAt; return offer(); } } if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); void go(); } });
  box.addEventListener("paste", e => { const l = [...e.clipboardData.files]; if (l.length) { e.preventDefault(); void take(l); } });
  // Hold the space bar anywhere outside a field and talk. Let go and it is sent.
  document.addEventListener("keydown", e => { if (e.code === "Space" && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !e.target.closest?.("input,textarea,button,a,summary,[contenteditable]")) { e.preventDefault(); hold = performance.now(); void talk(false); } else if (e.key === "Escape") { if (V.on) stop(false); else hush(); } }, once);
  document.addEventListener("keyup", e => { if (e.code === "Space" && hold) { const long = performance.now() - hold > 350; hold = 0; stop(long); } }, once);
  return { off: () => { over.abort(); stop(false); }, el: whole, draw, level, take, fill: t => { box.value = t; draw(); grow(); box.focus(); }, focus: () => box.focus() };
}
/** A picture as a JPEG of a size that is quickly sent. */
export async function jpeg(file) { const b = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(b.width, b.height)), c = h("canvas"); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); const url = c.toDataURL("image/jpeg", .82); return { url, data: url.slice(url.indexOf(",") + 1) }; }
