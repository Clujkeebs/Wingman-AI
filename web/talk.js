// The talk: your words on the right, Wingman's plain on the left, updates for this conversation, and what needs you last, right above
// the field, with buttons that say what they do. The same for one agent. A group's talk is in groups.js.
import { asTranscript, recording, currentRecording, checkRecording, submitRecording } from "./recording.js";
import { agentMessage, answer, api, sample, replyState, homeNow, loadAgent, loadTurns, S, say, shown, takeBack, tellNow, toAgent, toGroup, watchSpokenReply } from "./api.js";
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
  // Real notices are delivery hints, never authorization to answer the current
  // question. Only the specific conversation carries its server-issued revision.
  const active = slug && S.agents.get(slug), q = active?.asks;
  const direct = !sample && active?.chat && q?.id && q.q && Array.isArray(q.options)
    ? [{key:"option-"+q.id, agent:slug, from:active.name, text:q.q, options:q.options, revision:q.id,
        standalone:q.standalone, target:active.chat}] : [];
  const picks = (sample ? S.home?.notices ?? [] : []).filter(n => n.kind === "needs" && !n.approval && n.agent && !n.seen && options(n).length).slice(0, 3).map(n => ({ key: `p${n.id}`, agent: n.agent, from: agentOf(n.agent)?.name ?? "Wingman", text: plain(n.body || n.title), options: options(n), pick: o => { done(n); return toAgent(n.agent, o); }, refuse: () => done(n) }));
  const ideas = (S.home?.notices ?? []).filter(n => n.kind === "idea" && !n.seen && !n.taken).slice(0, 2).map(n => ({ key: `i${n.id}`, from: "Wingman", text: n.title, detail: plain(n.body), yes: "Do it", no: "No thanks", ok: () => { n.seen = 1; return api(`/v1/notices/${n.id}/do`, { method: "POST" }).then(homeNow); }, refuse: () => done(n) }));
  const all = [...own.filter(q => q.soon), ...rules, ...own.filter(q => !q.soon), ...direct, ...picks, ...ideas]; return slug ? all.filter(q => q.agent === slug) : all;
}
export const options = n => { try { const o = typeof n.options === "string" ? JSON.parse(n.options) : n.options; return Array.isArray(o) ? o : []; } catch { return []; } };
const rule = async (r, on) => { S.rules = S.rules.filter(x => x !== r); await api(`/v1/rules/${r.id}`, { body: { active: on } }).catch(() => {}); homeNow(); };

export function block(q, small = false, field) {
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
    const current = e.currentTarget.closest(".ask"), full = block(q, false, field);
    full.dataset.key = current.dataset.key; full.dataset.sig = current.dataset.sig;
    current.replaceWith(full); full.querySelector(".later").focus();
  } }, "Review"));
  const response = () => {
    const answers = h("div", {class:"options"});
    if (q.display?.review) {
      const review = h("button", {class:"pill", type:"button", onclick:()=>{
        if (!answers.isConnected || !q.display.review) return;
        q.display.review = false;
        // The review gesture cannot send an answer. A repeated Return
        // must not activate an answer while the controls are replaced.
        const title = answers.closest(".ask").querySelector("h2");
        answers.replaceWith(response());
        title.tabIndex = -1;
        title.focus({preventScroll:true});
      }}, "Review new question");
      answers.append(h("p", {role:"status"}, "This is a new question with the same wording."), review);
      return answers;
    }
    const choose = option => async () => {
      if (!field || answers.getAttribute("aria-busy") === "true") return;
      const buttons = answers.querySelectorAll("button");
      answers.setAttribute("aria-busy","true");
      for (const b of buttons) b.disabled = true;
      try { await field.respond(q,option); }
      finally {
        answers.removeAttribute("aria-busy");
        for (const b of buttons) b.disabled = false;
      }
    };
    if (q.options.length) for (const option of q.options)
      answers.append(h("button", {class:"pill",type:"button",onclick:choose(option)}, option));
    else answers.append(h("p", {}, "Type your answer in Message, then choose Send answer."),
      h("button", {class:"pill main",type:"button",onclick:choose()}, "Send answer"));
    return answers;
  };
  return h("section", { class: "ask", "data-kin": f.kin, "aria-label": `${q.from} asks` }, h("div", { class: "from" }, who(28), h("b", {}, q.from), later), reopen, h("h2", {}, q.text), q.detail ? h("p", {}, q.detail) : null,
    q.revision ? response() : q.options ? h("div", { class: "options" }, q.options.map((o, i) => h("button", { class: `pill ${i ? "" : "main"}`, type: "button", onclick: go(() => q.pick(o)) }, o))) : h("div", { class: "row" }, h("button", { class: "pill main", type: "button", onclick: go(q.ok) }, q.yes), h("button", { class: "pill", type: "button", onclick: go(q.refuse) }, q.no)),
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
  if (m.unverified) return h("div", {class:"waits"},
    h("div",{class:"you"},m.text),h("p",{},"Status unavailable. Reopen this conversation to check."));
  const soon = hurried.has(m.id), now = e => { const b = e?.currentTarget, ids = (S.agents.get(slug)?.messages ?? []).filter(x => x.state === "waits").map(x => x.id); if (b) b.disabled = true; ids.forEach(i => hurried.add(i)); return tellNow(slug).catch(x => { ids.forEach(i => hurried.delete(i)); note(x.message); if (b) b.disabled = false; }); }, back = () => act.recall(slug, m);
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
  const told = (S.home?.notices ?? []).filter(n => !n.agent && !n.group && !n.approval && n.kind !== "idea" && !(n.kind === "needs" && options(n).length) && (!n.seen || today(n.ts)) && n.sent !== 0 && n.kind !== "remind").slice(0, 12).map(n => ({ ts: n.ts, key: `n${n.id}`, sig: n.title + n.body, make: () => news(n, act) }));
  const all = [...talk, ...told].sort((a, b) => a.ts - b.ts); box.classList.toggle("empty", !all.length);
  const q = all.length && !S.turns.some(t => t.running) ? question() : null;
  const list = all.length ? [...times(all), ...(q ? [{ key: "howwasit", sig: `${q.id}${markOf(q)}`, make: () => questionLine(q) }] : [])] : [{ key: "hello", sig: replyState(), make: () => hello(act) }];
  if (S.checkWork) list.push({ key:"work-check", sig:"1", make:() =>
    h("aside",{class:"said dim",role:"status"},"Outcome unknown. Check Tasks before retrying interrupted work.") });
  sync(box, list);
}
function hello(act) {
  if (sample) return sampleHello(act);
  const mode = replyState();
  const basic = [
    ["Split a bill", "Split 86 dollars by 4 with a 20 percent tip", "$86 between four, with a tip"],
    ["Check a discount", "30 percent off 80 dollars", "30% off an $80 purchase"],
    ["Convert temperatures", "What's 72 degrees Fahrenheit in Celsius?", "72 °F in Celsius"]
  ];
  const examples = mode === "basic" ? basic : mode === "selected" ? [
    ["Draft a reply", "Draft a short, friendly reply asking to move Friday’s lunch to Monday.", "Reschedule a lunch"],
    ["Explain an idea", "Explain why autumn leaves change color.", "Why leaves change color"],
    basic[0]
  ] : [];
  const help = {
    basic:"Choose a model for writing and chat. These calculations already work.",
    selected:"Pick an example to edit, or write your own question.",
    connect:"Reconnect ChatGPT on a paired iPhone or iPad, or choose another model here. Your draft stays here.",
    changed:"Your reply model changed. Review it before sending.",
    check:"Check the reply model before sending. Your draft stays here.",
    plain:"Ask a question or describe what you need."
  };
  const choices = examples.map(([label,text,hint]) => h("li",{},
    h("button",{type:"button",onclick:()=>act.fill(text)},label),h("small",{},hint)));
  return h("div",{class:"hello first-chat"},
    scene({seed:11,clouds:[[120,90,.8],[760,120,1]]},
      perch([["pip","sun"],["owl","violet"],["duck","raspberry"]],62),
      h("div",{class:"window"},
        h("h1",{},mode === "basic" ? "Try a quick calculation" : mode === "selected" || mode === "plain" ?
          "What can I help with?" : mode === "connect" ? "ChatGPT is disconnected" : "Review your model"),
        h("p",{class:"dim"},help[mode]),choices.length ? h("ul",{class:"tries"},choices) : null)));
}
function sampleHello(act) {
  const list = h("ul", { class: "tries" }); api("/v1/offers").then(l => { const g = new Set(), some = l.filter(o => { if (g.has(o.group)) return false; g.add(o.group); return true; }).slice(0, 3); list.replaceChildren(...some.map(o => h("li", {}, h("button", { type: "button", onclick: () => act.fill(o.say) }, o.say), h("small", {}, o.what)))); }, () => {});
  return h("div", { class: "hello" }, scene({ seed: 11, clouds: [[120, 90, .8], [760, 120, 1]] }, perch([["pip", "sun"], ["owl", "violet"], ["duck", "raspberry"]], 62), h("div", { class: "window" }, h("h1", {}, "Hi, I’m Wingman. What should we get done?"), h("p", { class: "dim" }, "Say it like you’d say it to a friend."), list)));
}

// ---------- one agent ----------
export function drawAgent(box, slug, act) {
  const a = S.agents.get(slug), v = agentOf(slug) ?? a, end = v?.status === "working" ? null : a?.messages.findLast(m => m.who === "agent" && m.text)?.id; if (!a || !v) return sync(box, [{ key: "wait", sig: "1", make: () => h("p", { class: "time" }, "One moment") }]); const steps = a.steps ?? [];
  const standalone = questions(slug).slice(0,4).find(x => x.revision)?.standalone;
  const said = a.messages.filter(m => m.id !== standalone && m.who !== "note" && m.text && m.state !== "waits").map(m => ({ ts: m.ts, key: `m${m.id}`, sig: JSON.stringify([m.text, m.state, m.told, m.id === end && markOf({ agent: slug, msg: m.id })]), make: () => { const el = m.who === "owner" ? withMenu(h("div", { class: "you" }, m.text), m.text, { told: m.told }) : withMenu(h("div", { class: "said" }, rich(m.text)), plain(m.text), { loud: true }); return m.id === end && typeof m.id === "number" ? h("div", { class: "turn" }, el, h("div", { class: "acts" }, judge({ agent: slug, msg: m.id })), why({ agent: slug, msg: m.id })) : el; } }));
  const cards = (a.cards ?? []).map(c => ({ ts: c.ts, key: `c${c.id}`, sig: String(c.id), make: () => card(c, t => toAgent(slug, t)) ?? h("span") }));
  const all = [...said, ...cards].sort((x, y) => x.ts - y.ts), last = [...new Set([...steps.slice(-4), shown(v.step)].filter(Boolean))];
  sync(box, [...times(all), ...(v.status === "working" ? [{ key: "now", sig: JSON.stringify(last), make: () => h("ol", { class: "steps" }, last.slice(0, -1).map(x => step(x)), step(last.at(-1) ?? "Getting started", true)) }] : []), ...a.messages.filter(m => m.state === "waits").map(m => ({ key: `m${m.id}`, sig: `waits ${!!m.unverified} ${hurried.has(m.id)} ${m.text}`, make: () => waits(m, slug, act) }))]); box.classList.toggle("empty", false);
}
/** The line on top of a talk: who it is, how it stands, and what can be done right now. In a narrow window it leads back to the list. */
export const topLine = (act, mark, title, state, tone, ...tools) => [h("div", { class: "row" }, h("button", { class: "round back", type: "button", "aria-label": "Back to the list", onclick: () => act.list() }, icon("back"), act.elsewhere() ? h("i", { class: `dot is-${act.elsewhere()}` }) : null), h("div", { class: "whois", onclick: tools.length ? () => act.side() : undefined }, mark, h("div", { class: "w" }, h("h1", {}, title), state ? h("p", { class: tone ?? "" }, state) : null)), ...tools)];
export const details = (act, name, label = `Details of ${name}`) => h("button", { class: "round", type: "button", "aria-label": label, title: name ? "Details" : label, "aria-pressed": String(act.beside()), onclick: () => act.side() }, icon(matchMedia("(min-width: 1181px)").matches ? "panel" : "more", 20));
export function agentHead(slug, act) {
  const a = S.agents.get(slug) ?? agentOf(slug); if (!a) return null; const q = questions(slug)[0];
  const chat = S.agents.get(slug)?.chat;
  const state = q?.revision ? (chat?.route || "No agent model connected") : q ? `Asks: ${q.text}` : a.status === "waiting" ? "Waits for your answer" : a.status === "working" ? shown(a.step) || "Working" : a.status === "paused" ? `Paused${a.until ? ` until ${moment(a.until)}` : ""}` : S.home?.paused ? "Paused" : chat && !chat.route ? "No agent model connected" : a.next ? `Works again ${today(a.next) ? "today at" : ""} ${moment(a.next)}`.replace("  ", " ") : chat?.route || (sample ? "Ready" : "Check model in Details");
  return topLine(act, face(a, S.home?.agents, { size: 36, dot: false }), a.name, state, q || a.status === "waiting" ? "asks" : "",
    a.browser?.url && !act.beside() ? h("button", { class: "pill quiet watch", type: "button", onclick: () => act.side("computer") }, "Watch") : null, a.status === "working" ? h("button", { class: "pill quiet stop", type: "button", onclick: () => act.stop(a) }, "Stop") : null, details(act, a.name));
}

// ---------- the field ----------
let noteAt = 0, noteBox = null;
/** One line of news about what was just done here, gone after a moment. */
export function note(text) { if (!text) return; noteBox ??= document.body.appendChild(h("div", { class: "note", role: "status" })); noteBox.textContent = text; noteBox.classList.add("on"); clearTimeout(noteAt); noteAt = setTimeout(() => noteBox.classList.remove("on"), 5000); }

/** `where()`: whom it goes to. In a group, @ offers who is in it. */
export function composer(where, act) {
  let files = [], hold = null, near = [], pickAt = -1, on = 0, left = -1; const over = new AbortController(), once = { signal: over.signal };
  const box = h("textarea", { rows: 1, "aria-label": "Message", autocomplete: "off", enterkeyhint: "send" }), shelf = h("div", { class: "files", "aria-live":"polite" }), pick = h("input", { type: "file", multiple: true, hidden: true, onchange: () => { void take([...pick.files], pick.dataset.room); pick.value = ""; } }), snap = h("input", { type: "file", accept: "image/*", capture: "environment", hidden: true, onchange: () => { void take([...snap.files], snap.dataset.room); snap.value = ""; } });
  const bars = h("span", { class: "bars", "aria-hidden": "true" }, Array.from({ length: 5 }, () => h("i"))), word = h("span", {}), main = h("button", { class: "talkkey", type: "button", onclick: () => main.dataset.do === "send" ? void go() : V.on ? stop(true) : void talk() }, bars, word), cancel = h("button", { class: "round", type: "button", "aria-label": "Stop listening", hidden: true, onclick: () => stop(false) }, icon("close"));
  const setup = h("div",{class:"model-recovery file-setup",hidden:true});
  const destination = h("div",{class:"model-recovery file-destination",hidden:true});
  const preparation = h("div", { class:"file-status", role:"status", hidden:true });
  const issue = h("span", { role: "status" });
  const recovery = h("div", { class:"model-recovery", hidden:true }, issue,
    h("button", { type:"button", class:"pill", onclick:() => act.room({kind:"ais"}) }, "Choose model"));
  // The draft owns the destination first shown to its author. A live update
  // or reusing a conversation name cannot silently change that destination.
  const targetFor = key => key.startsWith("agent:") ? S.agents.get(key.slice(6))?.chat : undefined;
  const different = (before, now) => !!before && !!now &&
    (before.to !== now.to || before.model !== now.model);
  const review = h("div", {class:"model-recovery agent-draft-review", hidden:true});
  // A just-prepared file draft may inherit a route that is usable for
  // ordinary messages but cannot receive private attachments.
  const chooseFileModel=()=>{
    if(!active.startsWith("agent:") || !files.some(f=>f.preparedAgent))return false;
    const next=targetFor(active);
    return !next?.route || next.fileReady!==true;
  };
  const chooseAgent=h("button",{type:"button",class:"pill quiet",onclick:()=>{
    if(!over.signal.aborted && chooseFileModel() && room(where())===active)
      act.side("more","file-model");
  }},"Agent model");
  const whyModel=h("span",{role:"status"});
  let intended, reviewing, speechDraft = false;
  const transcriptStatus = h("span", {role:"status"});
  const reviewDraft = () => {
    if (active === "main" && speechDraft) {
      if (!box.value) speechDraft = false;
      else if (!S.replyIssue) {
        reviewing = undefined; review.hidden = false;
        const hint = S.replyChanged ? "Review the transcript and choose a reply model above." :
          "Model changed. Review the transcript before sending.";
        if (transcriptStatus.textContent !== hint) transcriptStatus.textContent = hint;
        if (!review.contains(transcriptStatus)) review.replaceChildren(transcriptStatus);
        return !!S.replyChanged;
      }
    }
    const next = targetFor(active);
    if (!box.value && !files.length) intended = undefined;
    else intended ??= next;
    if(chooseFileModel()){
      const text=next?.route ? "The default service may keep uploads. Choose an agent model for private files." :
        "Choose a model for this agent. Your files are still here.";
      reviewing=undefined;
      review.hidden=false;
      if(whyModel.textContent!==text)whyModel.textContent=text;
      if(!review.contains(chooseAgent))review.replaceChildren(whyModel,chooseAgent);
      return true;
    }
    if (!different(intended,next)) {
      if (!review.hidden) { review.hidden = true; review.replaceChildren(); }
      reviewing = undefined;
      return false;
    }
    if (reviewing && !different(reviewing,next)) return true;
    const owner = active, agent = S.agents.get(owner.slice(6));
    const reason = intended.to !== next.to ? "Agent changed. " + agent.name + " · " + agent.role + ". " : "Model changed. ";
    const choice = next.route || "No agent model connected";
    const button = h("button", {type:"button", class:"pill quiet", onclick:() => {
      const current = targetFor(active);
      if (over.signal.aborted || active !== owner || !current || different(next,current)) return;
      for (const i of agentIssues) if (i.key === owner && i.fileModel && i.restored) agentIssues.delete(i);
      intended = current; draw(); box.focus();
    }}, "Use for this draft");
    reviewing = next;
    review.hidden = false;
    review.replaceChildren(h("div", {class:"agent-hold"},
      h("span", {role:"status"}, reason + choice), button));
    return true;
  };
  // A stale destination needs a separate, non-submitting control. If the
  // agent changes during a press, releasing it must not activate another action.
  const reviewKey = h("button", { type:"button", class:"talkkey", "aria-label":"Review destination",
    onclick:() => {
      if (over.signal.aborted || !reviewKey.isConnected || review.hidden || room(where()) !== active) return;
      const reason = review.querySelector("[role=status]");
      if (!reason) return;
      if (!reason.querySelector("small")) {
        const previous = intended?.route && intended.route !== reviewing?.route
          ? "Previously " + intended.route + ". " : "";
        const help = reviewing?.route
          ? "Choose “Use for this draft” to accept this change. Send separately."
          : "Choose a working model in agent details first.";
        reason.append(h("small", {}, previous + help));
      }
      reason.tabIndex = -1;
      reason.focus();
    }
  }, "Review");
  const agentIssues = new Set();
  const agentRecovery = h("div", { class:"model-recovery agent-recovery", hidden:true });
  const showAgentIssue = () => {
    const ticket = [...agentIssues].find(i => i.key === active);
    agentRecovery.hidden = !ticket;
    if (!ticket) { agentRecovery.replaceChildren(); return; }
    if (agentRecovery.firstChild !== ticket.ui) agentRecovery.replaceChildren(ticket.ui);
  };
  const modelChange = reason => reason === "worker" || reason === "selection" || reason === "fileModel";
  const deliver = async (ticket, text) => {
    if (over.signal.aborted || ticket.busy) return;
    ticket.busy = true;
    ticket.ui = h("div", { role:"status" }, text === undefined ? "Checking delivery…" : "Sending…");
    showAgentIssue();
    const outcome = await agentMessage(ticket.slug,ticket.ref,text,ticket.revision,ticket.draft.files,() => {
      if (!over.signal.aborted) ticket.ui.textContent = "Checking delivery…";
    });
    if (over.signal.aborted) return;
    ticket.busy = false;
    const close = () => { agentIssues.delete(ticket); showAgentIssue(); };
    // Only a confirmed choice supersedes a refusal for this same question.
    // Keep uncertain deliveries, other conversations and typed drafts visible.
    const reason = outcome.reason;
    if (ticket.option && (outcome.received || reason)) {
      for (const old of agentIssues)
        if (old.option && old.refused && old.key === ticket.key && old.revision === ticket.revision)
          agentIssues.delete(old);
    }
    if (outcome.received) return close();
    ticket.refused = !!reason;
    ticket.fileModel = reason === "fileModel";
    const messages = {
      shorten:"Shorten the message to leave room for the attached files.",
      protectedFile:"Review private details in the message and filenames before sending.",
      fileModel:"The default service may keep uploads. Choose an agent model for private files.",
      worker:"No working model for this agent.", selection:"The model changed. Check it before sending.",
      files:"Couldn’t deliver the files. Check this agent and the attachments before sending again.",
      separate:"Remove the files before asking for status or stopping work.",
      revision:"The question changed. Review the current question.", permission:"Resolve the separate permission request first.",
      question:"Answer the open question first.", paused:"This work is paused.",
      changed:"The agent or session changed. Check the conversation.",
      withdrawn:"Request withdrawn. Earlier work is unchanged.",
      invalid:"Check the message length and try again.", unavailable:"Reopen this agent or update your server."
    };
    const explain = reason ? "Not sent. " + (messages[reason] || "Review the conversation.") :
      "Delivery unconfirmed. Check before sending again.";
    const button = (label, onclick) => h("button", { type:"button", class:"pill quiet", onclick }, label);
    // Bind a refusal to the one selection the server observed. If that selection
    // changes again before a deliberate second Send, review it like any draft.
    if (reason === "selection" && ticket.draft.target && /^[0-9a-f]{64}$/.test(outcome.current))
      ticket.draft.target = { ...ticket.draft.target, model:outcome.current };
    ticket.restored = !!reason && !!ticket.restore();
    const model = modelChange(reason);
    ticket.ui = h("div", { class:"agent-hold" }, h("span", { role:"status" }, explain),
      ticket.restored || (ticket.option && reason) ? null : h("details", {}, h("summary", {}, "Review message"), h("p", {}, ticket.draft.text)),
      reason && !ticket.restored && !ticket.option ? button("Restore draft", () => {
        if (active !== ticket.key || over.signal.aborted) return;
        if (!ticket.restore()) return note("Save or clear the newer draft first.");
        close(); box.focus();
      }) : null,
      !reason ? button("Check delivery", () => deliver(ticket)) : null,
      model ? button("Agent model", () => act.side("more", ticket.draft.files?.length ? "file-model" : "agent-model")) : null,
      button("Dismiss", close));
    showAgentIssue();
  };
  const halt = h("button", { class: "pill halt", type: "button", hidden: true, onclick: () => {
    if (!act.isMain()) return;
    if (halt.dataset.action === "tasks") act.room({kind:"tasks"});
    else if (act.busy()) act.stop();
  } }, "Stop"), form = h("form", { class: "field", onsubmit: e => { e.preventDefault(); void go(); } }, h("button", { class: "round plusone", type: "button", "aria-label": "Add something", title: "Add something", "aria-haspopup": "menu", onclick: e => { const w = where(); menu(e.currentTarget, w.group ? [["at", "Name somebody", () => { box.focus(); const s = box.selectionStart, gap = s && !/\s/.test(box.value[s - 1]) ? " " : ""; box.setRangeText(`${gap}@`, s, box.selectionEnd, "end"); box.dispatchEvent(new Event("input")); }, "Then only they answer"]] : [["clip", "A file or a picture", () => pick.click()], matchMedia("(pointer: coarse)").matches ? ["photo", "Take a photo", () => snap.click()] : null, w.slug && S.agents.get(w.slug)?.routines ? ["timer", "A routine", () => act.side("details", "routine"), "It does it again and again"] : null, w.make ? null : ["note2", "Learn from a post", () => act.room({ kind: "learn", ...(w.slug ? { agent: w.slug } : {}) }), "Its link, or a screenshot"], w.slug ? null : ["bulb", "What you can ask", () => act.room({ kind: "ideas" })], w.make ? null : ["pen", "I wish it would…", () => act.room({ kind: "wish" })]], { side: "top" }); } }, icon("plus", 20)), box, cancel, halt, main), names = h("ul", { class: "names", id: "names", role: "listbox", "aria-label": "Who is in the group", hidden: true }), whole = h("div", { class: "composer" }, names, recovery, review, agentRecovery, preparation, destination, setup, shelf, form, pick, snap);
  /** The member whose name is being written after an @, if there is one. */
  const offer = () => {
    const w = where(), m = w.members && box.selectionStart === box.selectionEnd && box.value.slice(0, box.selectionStart).match(/(?:^|[\s(])@([\p{L}\d][\p{L}\d ]{0,24}|)$/u), at = m ? box.selectionStart - m[1].length - 1 : -1, q = m?.[1].toLowerCase() ?? "";
    near = !m || at === left ? [] : w.members().filter(a => a.name.toLowerCase().startsWith(q) || q && a.name.toLowerCase().split(" ").some(x => x.startsWith(q))).filter(a => a.name.toLowerCase() !== q.trim()).slice(0, 8); if (!m) left = -1; pickAt = at; on = Math.min(on, Math.max(0, near.length - 1)); names.hidden = !near.length; box.setAttribute("aria-expanded", String(!!near.length));
    names.replaceChildren(...near.map((a, i) => h("li", { id: `name-${i}`, role: "option", "aria-selected": String(i === on), onpointerdown: e => { e.preventDefault(); put(a); }, onpointermove: () => { if (on !== i) { on = i; offer(); } } }, face(a, S.home?.agents, { size: 26, dot: false }), h("b", {}, a.name), h("small", {}, a.role)))); if (near.length) box.setAttribute("aria-activedescendant", `name-${on}`); else box.removeAttribute("aria-activedescendant");
  };
  const put = a => { const from = box.selectionStart, to = `@${a.name} `; box.setRangeText(to, pickAt, from, "end"); on = 0; draw(); grow(); offer(); box.focus(); };
  const grow = () => { box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight, 220)}px`; };
  // A control can appear while the owner is still typing. Measure again
  // when the editor gets narrower, without reacting to our own height changes.
  let editorWidth = 0, fitFrame = 0;
  const fit = new ResizeObserver(([entry]) => {
    const width = entry.contentRect.width;
    if (editorWidth === width) return;
    editorWidth = width;
    // Never resize the observed node in the resize delivery itself (WebKit).
    cancelAnimationFrame(fitFrame);
    if (width) fitFrame = requestAnimationFrame(() => { if (box.isConnected) grow(); });
  });
  fit.observe(box);
  // A paired session owns its in-memory drafts. No transcript or file goes into browser storage.
  const room = w => w.slug ? "agent:" + w.slug : w.group ? "group:" + w.group : w.make ? "create" : "main";
  const parked = new Map();
  for (const input of [pick, snap]) input.addEventListener("click", () => { input.dataset.room = active; });
  let active = room(where()), generation = 0;
  const snapshot = () => ({ text: box.value, files, target:intended, start: box.selectionStart, end: box.selectionEnd });
  const showDraft = draft => {
    box.value = draft?.text ?? ""; files = draft?.files ?? []; intended = draft?.target;
    box.setSelectionRange(draft?.start ?? box.value.length, draft?.end ?? box.value.length);
    near = []; left = pickAt = -1; on = 0; names.hidden = true; names.replaceChildren();
    showFiles(); grow();
  };
  const switchRoom = w => {
    const key = room(w);
    if (key === active) return;
    const previous = snapshot();
    if (previous.text || previous.files.length) parked.set(active, previous);
    active = key; generation++; hold = null;
    showDraft(parked.get(key)); parked.delete(key);
    stop(false);
  };
  // A take-back belongs to the message and agent the user saw, even if
  // the pointer, focus, draft, or conversation changes during the DELETE.
  const recalling = new Set();
  let composing = false;
  box.addEventListener("compositionstart", () => { composing = true; if (!destination.hidden || !setup.hidden) draw(); });
  box.addEventListener("compositionend", () => { composing = false; if (!destination.hidden || !setup.hidden) draw(); });
  async function recall(slug, message) {
    const key = "agent:" + slug, id = message.id;
    if (over.signal.aborted || active !== key || room(where()) !== key ||
        recalling.has(id) || !S.agents.get(slug)?.messages.some(m => m.id === id &&
          m.state === "waits" && !m.unverified && m.text === message.text)) return;
    const target = targetFor(key);
    recalling.add(id);
    let returned, status;
    try { returned = await takeBack(slug, id); }
    catch (e) { status = e.status; }
    finally { recalling.delete(id); }
    if (over.signal.aborted) return;
    const confirmed = typeof returned === "string" && !!returned;
    const plain = confirmed && returned === message.text;
    function restore() {
      if (!plain || over.signal.aborted) return false;
      const here = active === key, now = here ? snapshot() : parked.get(key);
      if (now?.text || now?.files.length || (here && (composing || V.pending || V.busy || V.on))) return false;
      const draft = {text:returned,files:[],target};
      if (here) { showDraft(draft); draw(); }
      else parked.set(key,draft);
      return true;
    }
    if (restore()) return;
    // Only the visible message belongs in the review. Hidden file paths or
    // quoting instructions in the server's stored text are never draft text.
    const explain = plain ? "Taken back. Your draft is unchanged." :
      confirmed ? "Taken back. Any shared files stay with the agent." :
      status === 409 ? "This message is no longer waiting. Check the conversation." :
      "Couldn’t confirm the removal. Check the conversation before sending again.";
    const ticket = {key};
    const close = () => { agentIssues.delete(ticket); showAgentIssue(); };
    const button = (label, onclick) => h("button",{type:"button",class:"pill quiet",onclick},label);
    ticket.ui = h("div",{class:"agent-hold"},
      h("span",{role:"status"},explain),
      h("details",{},h("summary",{},"Review message"),h("p",{},message.text)),
      plain ? button("Restore draft",() => {
        if (active !== key || over.signal.aborted) return;
        if (!restore()) return note("Save or clear the newer draft first.");
        close(); box.focus();
      }) : null,
      button("Dismiss",close));
    agentIssues.add(ticket); showAgentIssue();
  }
  const hasPending = () => files.some(item => item.preparing);
  const fileProblem = () => {
    if (files.some(item => item.tooLarge)) return "Remove files over 40 MB before sending.";
    if (active === "main" && files.filter(item => item.image).length > 4)
      return "Main chat takes up to four photos. Remove the extras to send.";
    if (files.some(item => item.failed)) return "Couldn’t prepare the photo. Remove it or choose a PNG or JPEG.";
    return "";
  };
  // A new agent does not own a message until its route is visible and the
  // author deliberately sends it in that conversation. Setup is name-only.
  const needsSetup=()=>active==="create" && files.length>0;
  let setupTicket,setupError="";
  const explanation=h("span",{role:"status"});
  const agentName=h("input",{type:"text","aria-label":"Agent name",placeholder:"Agent name",maxlength:40,
    autocomplete:"off",oninput:()=>{setupError="";draw()},
    onkeydown:e=>{if(e.key==="Enter"&&!e.isComposing)e.preventDefault()}});
  const createAgent=h("button",{type:"button",class:"pill",onclick:prepareAgent},"Create agent");
  setup.append(explanation,agentName,createAgent);
  const currentSetup=()=>!!S.home?.fileSetup && !S.guest &&
    files.every(f=>f.setupTarget===S.home.fileSetup);
  function showSetup(){
    setup.hidden=!needsSetup();
    if(setup.hidden){
      if(active==="create"){setupTicket=undefined;setupError=agentName.value=""}
      return false;
    }
    const ready=currentSetup();
    const ticket=setupTicket;
    const message=!ready ? "Check your paired server and choose your files again. Nothing uploaded." :
      setupError || (ticket?.busy?"Checking agent…":ticket?.result?"Agent created. Review before sending.":
      ticket?"Couldn’t confirm setup. Your draft is here.":"Only the name goes to your server. Review the model before sending files.");
    if(message!==explanation.textContent)explanation.textContent=message;
    agentName.hidden=createAgent.hidden=!ready;
    agentName.disabled=!!ticket;
    createAgent.disabled=!ready || !!ticket?.busy || !agentName.value.trim() ||
      hasPending() || !!fileProblem() || composing || V.pending || V.busy || V.on;
    const action=ticket?.result?"Review agent":ticket?"Check setup":"Create agent";
    // Keep the same disabled action until the outcome is known. Offer
    // a read-only check only after the initial reconciliation has finished.
    if(!ticket?.busy && createAgent.textContent!==action)createAgent.textContent=action;
    createAgent.setAttribute("aria-busy",String(!!ticket?.busy));
    return true;
  }
  async function prepareAgent(){
    if(over.signal.aborted || room(where())!=="create" || !showSetup() || createAgent.disabled)return;
    const target=S.home.fileSetup;
    const ticket=setupTicket ??= {ref:crypto.randomUUID(),name:agentName.value.trim()};
    const visit=generation, selection=files.slice(), text=box.value;
    const live=()=>!over.signal.aborted && ticket===setupTicket && visit===generation &&
      room(where())==="create" && needsSetup() && currentSetup() && S.home.fileSetup===target &&
      !composing && !V.pending && !V.busy && !V.on && text===box.value && files.length===selection.length &&
      files.every((f,i)=>selection[i]===f);
    const accept=r=>{
      if(r?.kind==="prepared" && r.ref===ticket.ref && r.target===target &&
          typeof r.slug==="string" && /^[a-z0-9-]{1,40}$/.test(r.slug) && /^[a-f0-9]{64}$/.test(r.to))ticket.result=r;
    };
    ticket.busy=true;setupError="";draw();
    try{
      const {name,ref}=ticket;
      const headers={"x-wingman-file-setup":target};
      if(!ticket.attempted){
        ticket.attempted=true;
        try{
          accept(await api("/v1/file-agent",{body:{name,ref},headers,signal:AbortSignal.timeout(20000)}));
        }catch(e){
          if(e.status===422 && ticket===setupTicket){
            setupTicket=undefined;setupError=e.message;
            return;
          }
        }
      }
      if(!live())return;
      if(!ticket.result){
        accept(await api("/v1/file-agent",{headers:{...headers,"x-wingman-setup-ref":ref},
          cache:"no-store",signal:AbortSignal.timeout(20000)}));
        if(!live() || !ticket.result)return;
      }
      const {slug,to}=ticket.result;
      await act.found();
      if(!live())return;
      const row=await loadAgent(slug);
      if(!live())return;
      const dest="agent:"+slug;
      if(row.slug!==slug || row.name!==ticket.name || row.chat?.to!==to || !S.home.agents?.some(a=>a.slug===slug && !a.own)){
        setupError="The agent changed. Your files stayed here.";return;
      }
      if(parked.has(dest) || [...agentIssues].some(i=>i.key===dest)){
        setupError="This agent already has a draft. Check the conversation first.";return;
      }
      for(const file of files)file.preparedAgent=true;
      parked.set(dest,{...snapshot(),target:row.chat});
      showDraft();
      act.go({agent:slug});
      setupTicket=undefined;setupError=agentName.value="";
    }catch{
      if(live() && ticket.result)setupError="Agent created. Reconnect to review your draft.";
    }finally{
      ticket.busy=false;
      if(!over.signal.aborted)draw();
    }
  }
  const needsRecipient = () => active === "main" && files.some(f => !f.image);
  const info = h("span",{role:"status"});
  const recipient = h("select",{"aria-label":"File recipient",onchange:chooseRecipient});
  const move = h("button",{type:"button",class:"pill",onclick:moveDraft},"Move draft");
  const visitAgent = h("button",{type:"button",class:"pill quiet",onclick:()=>{
    if (over.signal.aborted || !needsRecipient()) return;
    if (!recipient.value && !recipient.hidden) return;
    if (!recipient.hidden) return act.go({agent:recipient.value});
    if (!showDestination() || visitAgent.hidden || visitAgent.disabled || !recipient.hidden) return;
    // First agent in a new workspace. Move one draft, never overwrite
    // another setup or attach files to work that has already started.
    if(!parked.has("create")){
      if(!currentSetup() || act.making())return;
      parked.set("create",snapshot());
      showDraft();
    }
    act.go({fresh:true});
  }});
  const save = h("button",{type:"button",class:"pill",onclick:saveRecording},"Save transcript");
  destination.append(info,recipient,move,save,visitAgent);
  async function saveRecording(){
    if(over.signal.aborted || room(where())!=="main" || !showDestination() || save.hidden || save.disabled)return;
    const item=files.find(f=>f.ticket) || choice?.recording;
    if(!item || !files.includes(item) || !currentRecording(item))return;
    const ticket=item.ticket ??= {ref:crypto.randomUUID()};
    if(ticket.busy)return;
    ticket.busy=true;
    const visit=generation;
    draw();
    const live=()=>!over.signal.aborted && currentRecording(item);
    const r=await submitRecording(item,ticket,live);
    if(over.signal.aborted)return;
    ticket.busy=false;
    const here=active==="main", draft=here ? snapshot() : parked.get("main");
    if(!draft?.files.includes(item) || !live())return draw();
    if(r.id){
      draft.files=draft.files.filter(f=>f!==item);
      if(here){
        files=draft.files;
        showFiles();
        draw();
        if(visit===generation && !box.value && !files.length && room(where())==="main" && act.readingChat())
          act.room({kind:"note",id:r.id});
      }
    }else{
      if(r.error){
        item.ticket=undefined;
        if(here)note(r.error);
        if(choice?.recording===item){choice=undefined;recipient.value="";}
      }
      draw();
    }
  }
  let choice, roster;
  async function chooseRecipient() {
    const slug = recipient.value;
    const audio=slug===asTranscript ? recording(files,box.value) : undefined;
    const request = choice = slug ? {slug,pending:true,recording:audio} : undefined;
    draw();
    if (!request || choice !== request) return;
    try {
      if (audio) request.ready = await checkRecording(audio);
      else if(slug!==asTranscript){
        const row = await loadAgent(slug);
        if (over.signal.aborted || request !== choice) return;
        if (row.slug === slug) request.chat = row.chat;
      }
    } catch { /* Hold the draft if this agent cannot be verified. */ }
    if (over.signal.aborted || request !== choice) return;
    request.pending = false;
    draw();
  }
  function showDestination() {
    const needed = needsRecipient();
    destination.hidden = !needed;
    if (!needed) {
      choice = undefined;
      recipient.value = "";
      return false;
    }
    const people = (S.guest ? [] : S.home?.agents ?? []).filter(a=>!a.own);
    const audio = recording(files,box.value);
    const locked = files.find(f=>f.ticket);
    const key = JSON.stringify([people.map(a=>[a.slug,a.name,a.role]),!!audio]);
    if (key !== roster || (choice?.recording && audio!==choice.recording)) {
      roster = key;
      choice = undefined;
      recipient.replaceChildren(h("option",{value:""},audio ? "Choose a destination" : "Choose an agent"),
        ...(audio ? [h("option",{value:asTranscript},"Transcript in Notes")] : []),
        ...people.map(a=>h("option",{value:a.slug},a.name)));
      recipient.value = "";
    }
    save.hidden=true;
    visitAgent.hidden=move.hidden=true;
    visitAgent.disabled=false;
    recipient.hidden=!people.length && !audio;
    if(locked){
      recipient.hidden=true;
      const busy=locked.ticket.busy,current=currentRecording(locked);
      save.hidden=busy || !current;
      save.disabled=save.hidden;
      if(!save.hidden)save.textContent="Check receipt";
      const msg=busy ? "Checking recording delivery…" :
        current ? "Delivery unknown. Check Notes before uploading again." : "The server changed. Check Notes in the original account.";
      if(info.textContent!==msg)info.textContent=msg;
      return true;
    }
    if(audio && choice?.recording===audio){
      const can=currentRecording(audio) && choice.ready;
      save.hidden=!can;
      save.disabled=!can || composing || V.pending || V.busy || V.on;
      save.textContent="Save transcript";
      const msg=choice.pending?"Checking speech model…":!currentRecording(audio)?"The server changed. Choose the recording again.":
        can?"Save in Notes on your paired server. No AI summary or agent task.":
        "The server’s speech model is unavailable. Nothing uploaded.";
      if(info.textContent!==msg)info.textContent=msg;
      return true;
    }
    const agent = people.find(a=>a.slug===recipient.value);
    const target = choice?.chat, to = agent && "agent:" + agent.slug;
    const occupied = parked.get(to);
    let message = recording(files,"") && box.value.trim() ?
      "Choose an agent for this request. Attach a recording without a message for a transcript only." :
      "Choose who should read these files. Nothing has been uploaded.";
    if (S.guest) message = "Only the server owner can send files to an agent.";
    else if(audio && !agent) message="Transcribe on this server or choose an agent. Nothing uploaded.";
    else if (!people.length) {
      const busy=parked.has("create");
      if(!currentSetup()) message="Check your paired server and choose your files again. Nothing uploaded.";
      else if(act.making()) message="Wait for your new agent. Nothing uploaded.";
      else{
        message=busy ? "New agent already has a draft. Your files will stay here." :
          "Move this draft to a new agent to review it. Nothing uploaded.";
        visitAgent.hidden=false;
        visitAgent.textContent=busy?"Open existing draft":"Set up an agent";
        visitAgent.disabled=hasPending() || !!fileProblem() || composing || V.pending || V.busy || V.on;
      }
    } else if (agent && choice?.slug === agent.slug) {
      visitAgent.hidden = false; visitAgent.textContent = "Open " + agent.name;
      if (choice.pending) { message = "Checking agent…"; visitAgent.hidden = true; }
      else if (!target?.to || !target.model || !targetFor(to) || different(target,targetFor(to)))
        message = "Can’t verify the agent or model. Choose the agent again.";
      else if (occupied?.text || occupied?.files.length)
        message = agent.name + " has a draft. Save or clear it first.";
      else if (!target.route)
        message = agent.name + " has no model connected. Check its model settings.";
      else {
        message = agent.name + " · " + target.route + ". Review there before sending.";
        visitAgent.hidden = true;
        move.hidden = false;
        move.disabled = hasPending() || !!fileProblem() || composing || V.pending || V.busy || V.on;
      }
    }
    if (info.textContent !== message) info.textContent = message;
    return true;
  }
  function moveDraft() {
    if (over.signal.aborted || room(where()) !== "main" || !showDestination() ||
        move.hidden || move.disabled) return;
    const {slug,chat} = choice;
    // Move in memory only. The agent composer will check the reviewed
    // target again and use its scoped preparation and delivery receipts.
    parked.set("agent:"+slug,{...snapshot(),target:chat});
    showDraft();
    act.go({agent:slug});
  }
  const draw = () => {
    if (over.signal.aborted) return;
    const w = where(); switchRoom(w);
    const needsReview = reviewDraft();
    showAgentIssue();
    recovery.hidden = active !== "main" || !S.replyIssue;
    if (!recovery.hidden && issue.textContent !== S.replyIssue) issue.textContent = S.replyIssue;
    const text = box.value.trim() || files.length; whole.classList.toggle("on", V.on); box.placeholder = V.pending ? "Allow mic" : V.on ? "Listening" : V.busy ? "Transcribing…" : w.hint;
    box.disabled = V.busy;
    box.setAttribute("aria-label", V.pending ? "Waiting for microphone permission" : V.busy ? "Transcribing voice message" : "Message");
    const waiting = hasPending(), problem = fileProblem(), creating = showSetup(), choose = showDestination() || creating;
    preparation.hidden = !problem;
    if (preparation.textContent !== problem) preparation.textContent = problem;
    main.dataset.do = text && !V.on ? "send" : "talk";
    // The field already carries the status. Keep room for it and Cancel on narrow screens.
    word.hidden = V.pending || V.busy;
    word.textContent = V.pending ? "Waiting for microphone permission" : V.on || sample ? "Send" : V.busy ? "Transcribing voice message" : text ? "Send" : "Talk";
    main.disabled = V.pending || V.busy || (sample && !text) || (!V.on &&
      (waiting || !!problem || choose || chooseFileModel() || (active === "main" && needsReview)));
    main.title = active === "main" && needsReview ? "Review the reply model" : problem || (creating ? "Set up your agent first" : choose ? "Choose a file recipient" : waiting ? "Preparing photos" : sample || V.on || text ? "" : "Or hold the space bar");
    main.setAttribute("aria-label", word.textContent);
    const reviewAgent = needsReview && active.startsWith("agent:") && !main.disabled && !V.on;
    if (reviewAgent && main.parentNode === form) main.replaceWith(reviewKey);
    if (!reviewAgent && reviewKey.parentNode === form) reviewKey.replaceWith(main);
    cancel.hidden = !(V.pending || V.on || V.busy);
    const cancelName = V.pending ? "Cancel microphone request" : V.busy ? "Cancel transcription" : "Stop listening";
    cancel.setAttribute("aria-label", cancelName); cancel.title = cancelName;
    const chatBusy = act.busy(), tasks = !chatBusy && act.isMain() && (S.openWork || S.checkWork);
    halt.hidden = !cancel.hidden || !(chatBusy || tasks);
    halt.dataset.action = tasks ? "tasks" : "stop";
    halt.textContent = tasks ? "View tasks" : "Stop";
  };
  const level = () => { [...bars.children].forEach((b, i) => { b.style.transform = V.on ? `scaleY(${Math.max(.25, Math.min(1.6, V.level * [.8, 1.3, 1.7, 1.2, .7][i] + .25))})` : ""; }); };
  async function go(text = box.value.trim(), voice = false, revision) {
    const w = where(), key = active, visit = generation;
    const stillHere = () => !over.signal.aborted && visit === generation;
    if (over.signal.aborted || room(w) !== key) return;
    // Return, form submit and voice use the same gate as the Send button.
    if (fileProblem() || hasPending() || needsRecipient() || needsSetup()) return;
    // Keep focus in the draft. A held Return must not activate the review control.
    if (reviewDraft()) return;
    const draft = snapshot(), sent = files;
    if (!text && !sent.length) return;
    if (voice) draft.text = text;
    let shared = false;
    const restore = () => {
      if (over.signal.aborted) return;
      const now = active === key ? snapshot() : parked.get(key);
      if (now?.text || now?.files.length) return;
      if (active === key) { showDraft(draft); draw(); }
      else parked.set(key, draft);
      return true;
    };
    if (w.slug) for (const i of agentIssues) if (i.key === key && i.restored) agentIssues.delete(i);
    box.value = ""; files = []; showFiles(); draw(); grow(); offer(); hush();
    try {
      const pics = sent.filter(f => f.data), rest = sent.filter(f => !f.data);
      if (w.slug && !w.make && !sample) {
        const ticket = { key, slug:w.slug, ref:crypto.randomUUID(), draft, restore, revision };
        agentIssues.add(ticket);
        await deliver(ticket,text || "I shared this with you.");
      } else if (rest.length || pics.length && w.slug) {
        const ids = []; for (const f of sent) { if (over.signal.aborted) return; ids.push((await api("/v1/share/file", { raw: f.file, headers: { "x-name": encodeURIComponent(f.file.name || "picture.jpg"), "content-type": "application/octet-stream" } })).id); }
        if (over.signal.aborted) return;
        const r = await api("/v1/share", { body: { ...(w.slug ? { to: w.slug } : {}), say: text, files: ids } });
        shared = true;
        if (over.signal.aborted || generation !== visit) return;
        if (w.slug) await loadAgent(w.slug); else if (r.notes) act.room({ kind: "note", id: r.notes }); else { homeNow(); act.go({ agent: r.agent }); }
      } else if (w.make) { if (!await act.make(text, stillHere)) restore(); } else if (w.group) await toGroup(w.group, text); else if (w.slug) await toAgent(w.slug, text); else await say(text || "What is this?", { pictures: pics, voice, blocked: reason => {
        if (!restore()) return false; // A newer draft gets priority. Keep the unsent row.
        S.replyIssue = reason; draw(); return true;
      } });
    } catch (e) { if (!over.signal.aborted) { note(e.message); if (!shared) restore(); } }
  }
  async function respond(q, option) {
    const a = S.agents.get(q.agent);
    if (over.signal.aborted || active !== "agent:" + q.agent || !a?.chat || a.asks?.id !== q.revision ||
        different(q.target,a.chat)) return note("Review the current question before answering.");
    if (V.pending || V.on || V.busy) return note("Finish dictating before answering.");
    if (option === undefined) {
      if (files.length) return note("Keep files for a separate message.");
      if (!box.value.trim()) { box.focus(); return; }
      return go(box.value.trim(),false,q.revision);
    }
    // A button answers the question, never submits or replaces a text/file draft.
    const ticket = { key:active, slug:q.agent, ref:crypto.randomUUID(), draft:{text:option},
      revision:q.revision, option:true, restore:() => false };
    agentIssues.add(ticket);
    await deliver(ticket,option);
  }
  // Only an unsent transcript, or a definite refusal before dispatch, may
  // return to the main composer. Never merge it with another draft or files.
  function keepTranscript(text, reason) {
    if (over.signal.aborted) return false;
    const ticket = {key:"main"};
    const close = () => { agentIssues.delete(ticket); showAgentIssue(); };
    const restore = () => {
      const here = active === "main";
      const current = here ? snapshot() : parked.get("main");
      if (current?.text || current?.files.length || (here && (composing || V.on || V.pending || V.busy))) return false;
      const draft = {text, files:[]};
      if (reason) S.replyIssue = reason;
      speechDraft = !reason;
      if (here) { showDraft(draft); draw(); }
      else parked.set("main", draft);
      return true;
    };
    if (restore()) return true;
    ticket.ui = h("div", {class:"agent-hold"},
      h("span", {role:"status"}, reason || "Model changed. Voice message not sent."),
      h("details", {}, h("summary", {}, "Review transcript"), h("p", {}, text)),
      h("button", {type:"button", class:"pill quiet", onclick:() => {
        if (over.signal.aborted || active !== "main" || !agentIssues.has(ticket)) return;
        if (!restore()) return note("Save or clear the current draft and files first.");
        close(); box.focus();
      }}, "Use transcript"),
      h("button", {type:"button", class:"pill quiet", onclick:close}, "Dismiss"));
    agentIssues.add(ticket); showAgentIssue();
    return true;
  }
  async function talk(quiet = true, owner) {
    const visit = generation, target = targetFor(active), sameReply = active === "main" && watchSpokenReply();
    try {
      const t = await listen({ quiet, owner });
      if (over.signal.aborted || visit !== generation) return;
      if (t && sameReply && !sameReply()) { keepTranscript(t); return; }
      if (t && !box.value && !files.length && different(target,targetFor(active))) {
        intended = target; box.value = t; grow(); draw();
      } else if (t && !box.value && !files.length) await go(t, true);
      else if (t) note("Draft changed. Voice message was not sent.");
      else if (!V.on) draw();
    } catch (e) { if (!over.signal.aborted && visit === generation) { note(e.message); draw(); } }
  }
  const chips = new WeakMap();
  const chipFor = item => {
    let chip = chips.get(item);
    if (!chip) {
      const leave = h("button", {type:"button","aria-label":"Leave out " + (item.file.name || "the picture"),
        onclick:() => { files = files.filter(other => other !== item); showFiles(); draw(); }}, icon("close",14));
      chip = h("span",{class:"chip"},icon("file",18),h("span",{}),leave);
      chips.set(item,chip);
    }
    // Keep the remove button and its keyboard focus while a preview changes.
    if (item.url && !chip.querySelector("img")) chip.firstElementChild.replaceWith(h("img",{src:item.url,alt:""}));
    const label = item.preparing ? "Preparing · " : item.tooLarge ? "Over 40 MB · " : item.failed ? "Unreadable · " : "";
    chip.children[1].textContent = label + (item.file.name || "Picture");
    return chip;
  };
  const showFiles = () => shelf.replaceChildren(...files.map(chipFor));
  async function take(list, owner = active) {
    if (sample) return note("Files need a connected workspace.");
    if (owner.startsWith("group:")) return note("A file goes to one agent at a time. Open the agent and drop it there.");
    const attachmentTarget = targetFor(owner);
    const draft = owner === active ? snapshot() : parked.get(owner) ?? {text:"",files:[],target:attachmentTarget};
    // Reserve every chip in selection order before the first asynchronous decode.
    // Otherwise a quick Return sends half a message and a later draft gets the file.
    if (list.length + draft.files.length > 10) return note("Nothing added. Choose up to ten files in total.");
    if (list.length && owner === active) stop(false);
    const pending = [];
    for (const file of list) {
      const item = {file, setupTarget:(owner==="create" || owner==="main") ? S.home?.fileSetup : undefined, recordingTarget:owner==="main" ? S.home?.transcriptTarget : undefined, image:/^image\//.test(file.type), tooLarge:file.size > 40e6};
      if (item.image && !item.tooLarge) { item.preparing = true; pending.push(item); }
      draft.files.push(item);
    }
    if (owner === active) {
      intended ??= attachmentTarget;
      showFiles(); draw(); box.focus();
    } else if (draft.files.length) parked.set(owner,draft);
    const retained = item => !over.signal.aborted &&
      (active === owner ? files : parked.get(owner)?.files)?.includes(item);
    for (const item of pending) {
      if (!retained(item)) continue;
      let picture;
      try { picture = await jpeg(item.file); } catch { /* handle below */ }
      if (!retained(item)) continue;
      item.preparing = false;
      if (picture?.data) Object.assign(item,picture);
      else if (owner === "main") item.failed = true; // Never send the raw image to another route.
      if (active === owner) { chipFor(item); draw(); }
    }
  }
  box.addEventListener("input", () => { if (box.value) stop(false); draw(); grow(); offer(); });
  box.addEventListener("click", offer); box.addEventListener("blur", () => { names.hidden = true; near = []; });
  box.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.repeat && !e.shiftKey && !e.isComposing) { e.preventDefault(); return; }
    if (near.length && !e.isComposing) { const n = near.length; if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); on = (on + (e.key === "ArrowDown" ? 1 : n - 1)) % n; return offer(); } if (e.key === "Enter" && !e.shiftKey || e.key === "Tab") { e.preventDefault(); return put(near[on]); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); left = pickAt; return offer(); } } if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); void go(); } });
  box.addEventListener("paste", e => { const l = [...e.clipboardData.files]; if (l.length) { e.preventDefault(); void take(l); } });
  // Hold the space bar anywhere outside a field and talk. Let go and it is sent.
  document.addEventListener("keydown", e => {
    if (e.code === "Space" && !e.repeat && !e.defaultPrevented && !e.isComposing && !e.metaKey && !e.ctrlKey && !e.altKey && !e.target.closest?.("input,textarea,select,option,button,a,summary,[contenteditable],.page,.agent-draft-review")) {
      e.preventDefault();
      if (V.pending || V.on || V.busy) return;
      hold = { at:performance.now() }; void talk(false, hold);
    } else if (e.key === "Escape") {
      hold = null; stop(false); hush();
    }
  }, once);
  document.addEventListener("keyup", e => {
    if (e.code !== "Space" || !hold) return;
    const gesture = hold; hold = null;
    stop(performance.now() - gesture.at > 350, gesture);
  }, once);
  function fill(text, afterClose=false) {
    if (over.signal.aborted || active !== room(where())) return;
    if (box.value || files.length || composing || V.pending || V.on || V.busy) {
      note("Your draft is unchanged. Clear it to use an example.");
      return;
    }
    const visit = generation;
    box.value = text; draw(); grow();
    const focus = () => {
      if (!over.signal.aborted && visit === generation && box.value === text) box.focus();
    };
    // A closing sheet can delay keyboard focus, never the draft mutation.
    if (afterClose) setTimeout(focus,60); else focus();
  }
  return { off: () => { fit.disconnect(); cancelAnimationFrame(fitFrame); over.abort(); generation++; agentIssues.clear(); parked.clear(); box.value = ""; files = []; showFiles(); stop(false); hush(); }, el: whole, draw, level, take, respond, recall, fill, keepTranscript, focus: () => box.focus() };
}
/** A picture as a JPEG of a size that is quickly sent. */
export async function jpeg(file) {
  const b = await createImageBitmap(file);
  try {
    const k = Math.min(1,1600 / Math.max(b.width,b.height)), c = h("canvas");
    c.width = Math.max(1,Math.round(b.width * k));
    c.height = Math.max(1,Math.round(b.height * k));
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0,0,c.width,c.height);
    g.drawImage(b,0,0,c.width,c.height);
    const url = c.toDataURL("image/jpeg",.82);
    if (!url.startsWith("data:image/jpeg;base64,")) throw Error("Unable to prepare this photo.");
    return {url,data:url.slice(url.indexOf(",")+1)};
  } finally { b.close?.(); }
}
