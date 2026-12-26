// How it did, in a second: good or not good under an answer, and after "not good" a tap says what. Nothing pops up and nothing asks for it, except
// one line now and then, which one tap ends for good. Beside it: what they wish it could do, and the page about what Wingman learns from.
import { api, changed, homeNow, S, say } from "./api.js";
import { dayOf, h, icon, sure } from "./dom.js";
import { dim, load, page, part, rows, SETTINGS, tryIt } from "./page.js";
import { note } from "./talk.js";

const WHYS = [["wrong", "It’s wrong"], ["long", "Too long"], ["undone", "Didn’t do it"], ["other", "Not what I asked"], ["slow", "Slow"]], SHORT = Object.fromEntries(WHYS), big = t => t[0].toUpperCase() + t.slice(1);
/** What was tapped here or on another device, and what is being written right now. Kept by answer, so nothing is lost when the talk is drawn anew. */
const marks = new Map(), asked = new Set(); let due = 0, want = { tasks: [], msgs: [] };
const keyOf = to => to.task ? `t${to.task}` : `m${to.msg}`, of = to => marks.get(keyOf(to)) ?? {};
/** Asks once for each answer whether something was said about it, several at a time. */
function look(to) {
  const k = keyOf(to); if (asked.has(k)) return; asked.add(k); want[to.task ? "tasks" : "msgs"].push(to.task ?? to.msg); clearTimeout(due); due = setTimeout(() => { const w = want; want = { tasks: [], msgs: [] };
    api(`/v1/feedback?tasks=${w.tasks.join(",")}&msgs=${w.msgs.join(",")}`).then(r => { let n = 0; for (const [p, l] of [["t", r.tasks], ["m", r.msgs]]) for (const [id, v] of Object.entries(l ?? {})) if (!marks.has(p + id)) { marks.set(p + id, { ...v, sent: true }); n++; } if (n) changed("feedback"); }, () => {}); }, 60);
}
/** For the list that decides what is drawn again. */
export const markOf = to => { const m = of(to); return m.open ? "editing" : [m.good, m.sent, m.open, (m.why ?? []).join()].join("|"); };

/** `to`: { task } for an answer of Wingman, { agent, msg } for one of an agent's. Two words among the others under an answer. */
export function judge(to) {
  look(to); const m = of(to), set = p => { marks.set(keyOf(to), { ...of(to), ...p }); changed("feedback"); };
  const good = () => tryIt(async () => { const off = m.good === true, was = of(to); set({ good: off ? undefined : true, open: false, sent: !off, why: [], words: "" }); const r = await api("/v1/feedback", { body: { ...to, good: off ? null : true } }).catch(e => { marks.set(keyOf(to), was); changed("feedback"); throw e; }); if (!off) note(r.say); });
  return [h("button", { type: "button", class: "judge", "aria-pressed": String(m.good === true), onclick: good }, "Good"), h("button", { type: "button", class: "judge", "aria-pressed": String(m.good === false), "aria-expanded": String(!!m.open), onclick: () => set({ open: !m.open }) }, "Not good")];
}
/** What was not good about it: a tap or two, one line for words. It stands under the answer and pushes nothing away. */
export function why(to) {
  const m = of(to); if (!m.open) return m.sent && m.good === false && m.why?.length ? h("p", { class: "judged" }, `Noted: ${m.why.map(w => SHORT[w].toLowerCase()).join(", ")}`) : null; const set = p => marks.set(keyOf(to), { ...of(to), ...p }), have = new Set(m.why ?? []);
  const words = h("input", { value: m.words ?? "", maxlength: 500, "aria-label": "In your words", oninput: () => set({ words: words.value }) }), hint = () => { words.placeholder = have.has("wrong") ? "What would have been right?" : "Anything else? You don’t have to"; }; hint();
  const send = async (fix, b) => { b.disabled = true; try { const text = (of(to).words ?? words.value).trim(), l = [...have], body = { ...to, good: false, why: l, ...(text ? have.has("wrong") ? { right: text } : { words: text } : {}), ...(fix ? { fix: true } : {}) }, r = await api("/v1/feedback", { body }); marks.set(keyOf(to), { good: false, sent: true, why: l, open: false }); changed("feedback"); note(r.say); if (r.redo) void say(r.redo); else homeNow(); } catch (e) { note(e.message); b.disabled = false; } };
  const form = h("form", { class: "whybox", onsubmit: e => { e.preventDefault(); void send(false, form.querySelector(".only")); } }, h("div", { class: "whys", role: "group", "aria-label": "What was not good" }, WHYS.map(([k, t]) => h("button", { class: "pill quiet", type: "button", "aria-pressed": String(have.has(k)), onclick: e => { have.has(k) ? have.delete(k) : have.add(k); e.currentTarget.setAttribute("aria-pressed", String(have.has(k))); set({ why: [...have] }); hint(); } }, t))), words,
    h("div", { class: "row" }, h("button", { class: "pill main quiet", type: "button", onclick: e => void send(true, e.currentTarget) }, "Do it again"), h("button", { class: "pill quiet only", type: "submit" }, "Only note it"))); return form;
}

// ---------- one question, seldom ----------
let ask = null, askAt = 0;
/** The one line under what was just done, or nothing. Looked for at most once a minute, and only while the talk is in sight. */
export function question() {
  if (Date.now() - askAt > 60_000 && !document.hidden && S.ready) { askAt = Date.now(); api("/v1/feedback/ask").then(r => { if ((r.ask?.id ?? "") !== (ask?.id ?? "")) { ask = r.ask; changed("feedback"); } }, () => {}); } return ask;
}
export function questionLine(q) {
  const to = { agent: q.agent, msg: q.msg }, over = (how, then) => tryIt(async () => { ask = null; changed("feedback"); const r = await api("/v1/feedback/ask", { body: { answer: how } }); if (r.say) note(r.say); then?.(); });
  return h("div", { class: "howwasit" }, h("p", {}, q.text), h("div", { class: "acts" }, h("button", { type: "button", onclick: () => over("good") }, "Yes"), q.msg ? h("button", { type: "button", onclick: () => { marks.set(keyOf(to), { ...of(to), open: true }); changed("feedback"); } }, "Not quite") : null, h("button", { type: "button", onclick: () => over("never") }, "Don’t ask me")), of(to).open ? why(to) : null);
}

// ---------- a wish ----------
export function wishRoom(_r, act) {
  const box = h("textarea", { rows: 3, maxlength: 500, "aria-label": "I wish it would", placeholder: "read my recipes aloud while I cook" }), go = h("button", { class: "pill main", type: "submit" }, "Send"), list = load("/v1/learning", v => { const l = v.said.filter(s => s.sign === "wish"); return l.length ? part("What you wished for", h("div", { class: "box" }, rows(l.map(s => h("li", {}, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, s.words), h("small", {}, dayOf(s.ts))), h("button", { class: "round", type: "button", "aria-label": `Take back: ${s.words}`, onclick: () => tryIt(async () => { await api(`/v1/feedback/${s.id}`, { method: "DELETE" }); act.room({ kind: "wish", at: Date.now() }); }) }, icon("close", 16)))))))) : null; });
  return page("I wish it would…", act, null, h("form", { class: "entry", onsubmit: e => { e.preventDefault(); const t = box.value.trim(); if (t.length < 3) return box.focus(); go.disabled = true; void tryIt(async () => { note((await api("/v1/feedback/wish", { body: { words: t } })).say); act.room({ kind: "wish", at: Date.now() }); }).finally(() => { go.disabled = false; }); } }, box, go), dim("You can also just say it: “I wish you could…”. When it works, you hear it once."), list);
}

// ---------- what Wingman learns from ----------
const LEVELS = [
  ["feedback", "My feedback helps everybody", "How Wingman did, without names: good or not good, what was wrong with it, what you wish for.", "What goes out: good, not good, or that something failed, was asked twice or taken back; which part of Wingman it was about; your taps; and your words about it, with names, addresses, links and long numbers cut out. Not what you had asked, and not what it answered."],
  ["examples", "My examples train the small model", "What you asked and what was right, for Winglet, the free AI that runs on the device.", "What goes out: short sentences like “play some jazz” with what was right, when you tapped good or wrote the right answer yourself. A sentence with a name in it, or about people, mail, health or money, is left out whole."],
];
export function learningRoom(_r, act) {
  const at = h("div", { class: "loads" }, h("i", { class: "spin" })); let reading = null, whole = false; const go = () => api("/v1/learning").then(draw, e => at.replaceChildren(dim(e.message), h("button", { class: "pill", type: "button", onclick: go }, "Try again")));
  const choose = (level, on, paper) => tryIt(async () => { const v = await api("/v1/learning", { body: { level, on, ...(on ? { paper } : {}) } }); reading = null; draw(v); note(on ? "Thank you. It counts from now on." : "Off, and what you had shared is taken back."); }), back = ids => tryIt(async () => { draw(await api("/v1/learning/back", { body: { ids } })); note(ids === "all" ? "All of it is taken back." : "Taken back."); });
  /** A yes comes after reading what it means, with a button that says so. Off is one tap. */
  const level = (v, [k, title, about, what]) => { const since = v[k], open = reading === k; return h("div", { class: "level" }, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, title), h("small", {}, since ? `${about} Since ${dayOf(since)}.` : about)), since ? h("button", { class: "pill quiet", type: "button", onclick: () => choose(k, false) }, "Turn off") : h("button", { class: "pill quiet", type: "button", "aria-expanded": String(open), onclick: () => { reading = open ? null : k; draw(v); at.querySelector(".yes")?.focus(); } }, open ? "Not now" : "Turn on")),
    open ? h("div", { class: "fold" }, h("p", {}, what), h("p", {}, "Never, whatever you choose: passwords, codes, keys, cards, mails, notes, contacts, calendar, files, or what others wrote."), h("p", {}, v.guest ? "It goes to the server your Wingman runs on, and nowhere else. Whoever runs that server can read the lines. You see each one here and can take it back." : "It stays on this server. You see each line here and can take it back."), h("button", { class: "pill main quiet yes", type: "button", onclick: () => choose(k, true, v.paper) }, "Yes, use that")) : null); };
  const line = l => h("li", {}, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, l.what), l.words ? h("span", {}, l.words) : null, h("small", {}, `${big(dayOf(Date.parse(`${l.day}T12:00`)))}${l.there ? "" : ", on its way"}`)), h("button", { class: "round", type: "button", "aria-label": `Take back: ${l.what}`, onclick: () => back([l.id]) }, icon("close", 16))));
  function draw(v) {
    const any = v.feedback || v.examples, some = whole ? v.lines : v.lines.slice(0, 12), said = v.said.filter(s => s.sign !== "wish");
    at.replaceChildren(...[h("div", { class: "box levels" }, h("div", { class: "level" }, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, "My own Wingman learns from me"), h("small", {}, "What you tap and say about its answers changes how yours works. This stays in your own Wingman.")), h("span", { class: "side" }, "Always"))), LEVELS.map(l => level(v, l))),
      any || v.lines.length ? part("What you shared, line by line", v.lines.length ? [h("div", { class: "box" }, h("ul", { class: "rows lines" }, some.map(line)), v.lines.length > some.length ? h("button", { class: "line", type: "button", onclick: () => { whole = true; draw(v); } }, h("b", {}, `Show all ${v.lines.length}`)) : null, sure("bin", "Take all of it back", "Every line above goes, here and on the server.", "Take it back", () => back("all")))] : dim("Nothing yet. Only what you say from now on can stand here.")) : null,
      said.length ? part("What you said about answers", h("div", { class: "box" }, h("ul", { class: "rows lines" }, said.slice(0, 20).map(s => h("li", {}, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, s.sign === "good" ? "Good" : s.whys.length ? s.whys.map(w => SHORT[w]).join(", ") : "Not good"), s.words || s.right ? h("span", {}, s.words || `Right: ${s.right}`) : null, s.about ? h("small", {}, s.about.length > 90 ? `${s.about.slice(0, 90)}…` : s.about) : null), h("button", { class: "round", type: "button", "aria-label": "Delete this", onclick: () => tryIt(async () => { await api(`/v1/feedback/${s.id}`, { method: "DELETE" }); await go(); }) }, icon("close", 16))))))), dim("Only in your own Wingman. Delete one, and what it learned from it goes too.")) : null,
      h("div", { class: "box" }, h("label", { class: "line toggle" }, h("span", { class: "w" }, h("b", {}, "Ask me how it was"), h("small", {}, "One line, at most every three days, after something bigger.")), h("input", { type: "checkbox", role: "switch", checked: v.asks, onchange: e => tryIt(() => api("/v1/feedback/ask", { body: { on: e.target.checked } })) }))),
      h("p", { class: "paper" }, h("a", { href: "/data", target: "_blank", rel: "noopener" }, "What Wingman learns from, and what it doesn’t"))].filter(Boolean));
  }
  void go(); return page("What it learns from", act, SETTINGS, at);
}
export const FEEDBACK = { wish: wishRoom, learning: learningRoom };
