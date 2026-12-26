// Several agents in one talk, who hand work to each other. You read along, and step in when one of them needs a yes.
import { api, homeNow, loadGroup, S, shown, toGroup } from "./api.js";
import { clock, h, icon, menu, plain, rich, sure, sureAt, sync } from "./dom.js";
import { face, faceOf, mark, pair, perch } from "./faces.js";
import { part } from "./page.js";
import { block, details, note, questions, times, topLine } from "./talk.js";

const all = () => S.home?.agents ?? [], agentOf = slug => all().find(a => a.slug === slug), tryIt = async f => { try { return await f(); } catch (e) { note(e.message); } };
export const groupOf = slug => S.groups?.find(g => g.slug === slug) ?? S.talks.get(slug);
export const members = g => (g?.members ?? []).map(agentOf).filter(Boolean);
/** The longest name a group can have. */
const LONG = 40;
const listed = l => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`;
/** "Scout: Comparing three stores", without what is only plumbing. */
const doing = g => { const m = String(g.step ?? "").match(/^([^:]{1,40}): (.*)$/s), t = shown(m ? m[2] : g.step ?? ""); return [m ? all().find(a => a.name === m[1]) : members(g).find(a => a.status === "working"), m ? `${m[1]}: ${t ?? "Working on it"}` : t ?? "Working on it"]; };
/** One line for the list: who does what, or what was said last. */
export function groupLine(g) {
  if (g.status === "waiting") return ["asks", g.step?.startsWith("Paused: ") ? g.step : "Waits for your answer"]; if (g.status === "working") return ["on", doing(g)[1]]; const l = g.last; if (!l) return ["", g.about || "Nobody has said anything yet"];
  return [g.unseen ? "on" : "", l.who === "agent" ? `${agentOf(l.agent)?.name ?? "Someone"}: ${plain(l.text)}` : l.who === "owner" ? `You: ${plain(l.text)}` : plain(l.text)];
}

/** Two of them sort something out between themselves: one small line in the list, not a talk of its own. */
export const pairLine = g => `${listed(members(g).map(a => a.name))}${g.count ? `, ${g.count} message${g.count === 1 ? "" : "s"}` : ""}`;
/** It waits for them: it says so itself, or one of its questions is known to be open. */
export const groupAsks = g => g.status === "waiting" || questions().some(q => (S.talks.get(g.slug)?.asks ?? []).includes(q.key));

/** @Name stands out in the colour of its bird, @you in blue. */
function tint(el) {
  const names = [...all().map(a => [a.name, faceOf(a, all()).kin]), ["you", "you"]].sort((a, b) => b[0].length - a[0].length); if (!el.textContent.includes("@")) return el;
  const re = new RegExp(`@(${names.map(n => n[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\d])`, "giu"), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, n => n.parentElement?.closest("code,pre,a") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT), l = []; while (walk.nextNode()) l.push(walk.currentNode);
  for (const n of l) { const t = n.data, out = []; let last = 0; for (const m of t.matchAll(re)) { out.push(t.slice(last, m.index), h("span", { class: "at", "data-kin": names.find(x => x[0].toLowerCase() === m[1].toLowerCase())[1] }, m[0])); last = m.index + m[0].length; } if (out.length) n.replaceWith(...out.filter(x => x !== ""), t.slice(last)); }
  return el;
}

export function drawGroup(box, slug, act) {
  const g = S.talks.get(slug), v = groupOf(slug) ?? g; box.classList.remove("empty"); if (!g || !v) return sync(box, [{ key: "wait", sig: "1", make: () => h("p", { class: "time" }, "One moment") }]);
  const kin = members(v).map(a => `${a.name}${JSON.stringify(faceOf(a, all()))}`).join(), msgs = g.messages.filter(m => m.text), said = msgs.map((m, i) => {
    const b = msgs[i - 1], /** Its question is still open: nobody has answered since. */ pick = m.options?.length && !msgs.slice(i + 1).some(x => x.who === "owner"), more = m.who === "agent" && b?.who === "agent" && b.agent === m.agent && m.ts - b.ts < 10 * 60_000;
    return { ts: m.ts, key: `m${m.id}`, sig: JSON.stringify([m.text, more, kin, pick]), make: () => {
      if (m.who === "owner") return tint(h("div", { class: "you" }, m.text)); if (m.who === "note") return h("p", { class: "between" }, plain(m.text)); const a = agentOf(m.agent), name = a?.name ?? "Someone who left";
      return h("article", { class: `gm${more ? " joined" : ""}` }, more ? null : a ? h("button", { class: "facekey", type: "button", "aria-label": `Open ${name}`, onclick: () => act.go({ agent: a.slug }) }, face(a, all(), { size: 34, dot: false, state: "still" })) : h("span", { class: "facekey" }), h("div", { class: "w" }, more ? null : h("div", { class: "by" }, h("b", {}, name), h("small", {}, clock(m.ts))), tint(h("div", { class: "said" }, rich(m.text))), pick ? h("div", { class: "options" }, m.options.map(o => h("button", { class: "pill", type: "button", onclick: e => { for (const b of e.currentTarget.parentElement.children) b.disabled = true; void tryIt(() => toGroup(slug, o)); } }, o))) : null));
    } };
  });
  const asks = questions().filter(q => (g.asks ?? []).includes(q.key)).map(q => ({ key: `q${q.key}`, sig: q.text, make: () => h("div", { class: "asked" }, block(q)) })), [who, what] = doing(v);
  const talked = msgs.some(m => m.who !== "note"), first = [{ key: "first", sig: v.name, make: () => h("div", { class: "hello" }, pair(v, all(), { size: 76, max: 5 }), h("h1", {}, v.name), h("p", { class: "dim" }, v.about || "Say what you want to get done. They share the work among themselves.")) }];
  sync(box, [...(talked ? [] : first), ...(talked ? times(said, 3 * 3_600_000) : said), ...asks, ...(v.status === "working" ? [{ key: "now", sig: JSON.stringify([what, who?.slug]), make: () => h("div", { class: "doing", role: "status" }, who ? mark(faceOf(who, all()), { size: 28, state: "working" }) : h("i", { class: "spin" }), h("span", {}, what)) }] : [])]);
}
export function groupHead(slug, act) {
  const g = groupOf(slug); if (!g) return null; const who = listed(members(g).map(a => a.name)), asks = groupAsks(g);
  return topLine(act, pair(g, all(), { size: 34 }), g.name, asks ? "Waits for your answer" : g.pair && g.status !== "working" ? "They ask each other here" : who, asks ? "asks" : "", g.status === "working" ? h("button", { class: "pill quiet stop", type: "button", onclick: () => stopAll(slug) }, "Stop") : null, details(act, g.name));
}

const stopAll = slug => tryIt(async () => { await api(`/v1/groups/${slug}/stop`, { method: "POST" }); homeNow(); }), GOES = "The talk goes. The agents stay, with everything they know.";
const drop = (slug, act) => tryIt(async () => { await api(`/v1/groups/${slug}`, { method: "DELETE" }); homeNow(); act.left({ group: slug }); });
export const groupMenu = (by, g, act) => menu(by, [["chat", "Open", () => act.go({ group: g.slug })], g.status === "working" ? ["stop", "Stop", () => stopAll(g.slug)] : null, ["bin", "Remove", () => sureAt(by, GOES, "Remove", () => drop(g.slug, act)), "", "bad"]]);

const pickRow = (a, on, set) => h("li", {}, h("label", { class: "line pick" }, face(a, all(), { size: 32, dot: false }), h("span", { class: "w" }, h("b", {}, a.name), h("small", {}, a.role)), h("input", { type: "checkbox", checked: on, onchange: set })));
const HOW = [["lead", "One leads", "That one hands out the work and tells you how it goes."], ["all", "Everybody", "Each of them answers what you say."], ["named", "Only who I name", "Write @ and a name. The others only read along."]];

/** Its name, what it is about, who is in it and who answers. */
export function groupPanel({ slug }, act) {
  const g0 = groupOf(slug), hero = h("div", { class: "hero" }), name = h("input", { value: g0?.name ?? "", maxlength: LONG, "aria-label": "Name" }), about = h("textarea", { rows: 3, value: g0?.about ?? "", maxlength: 2000, "aria-label": "What it is about", placeholder: "What is it about? They all read this." }), who = h("ul", { class: "rows" }), how = h("div", { class: "box" });
  const path = `/v1/groups/${slug}`, set = body => tryIt(async () => { try { const v = await api(path, { method: "PATCH", body }); S.groups = S.groups?.map(x => x.slug === slug ? { ...x, ...v } : x) ?? null; } finally { box.redraw(true); homeNow(); void loadGroup(slug).catch(() => {}); } });
  name.onchange = () => { const t = name.value.trim(); if (t) void set({ name: t }); else name.value = groupOf(slug)?.name ?? ""; }; about.onchange = () => set({ about: about.value.trim() }); name.onkeydown = e => { if (e.key === "Enter") name.blur(); };
  const box = h("section", { class: "page person", "aria-label": "Details" }, h("button", { class: "round shut", type: "button", "aria-label": "Close the details", onclick: () => act.shutSide() }, icon("close", 18)), hero,
    h("div", { class: "inside" }, ...(g0?.pair ? [h("p", { class: "none" }, "They ask each other things here while they work. You can read along, and say something too.")] : [part("Who is in it", h("div", { class: "box" }, who)), part("Who answers", how), part("Name and what it is about", h("div", { class: "box fields" }, name, about))]), part("", h("div", { class: "box" }, sure("bin", "Remove this group", GOES, "Remove", () => drop(slug, act))))));
  box.redraw = hard => {
    const g = groupOf(slug); if (!g) return; const sig = JSON.stringify([g.name, g.about, g.members, g.answers, g.lead, all().map(a => [a.slug, a.name, a.bird, a.status === "paused"])]); if (!hard && box.dataset.sig === sig) return; box.dataset.sig = sig;
    hero.replaceChildren(pair(g, all(), { size: 72, max: 4 }), h("div", { class: "w" }, h("h1", {}, g.name), h("p", { class: "job" }, g.about || `${listed(members(g).map(a => a.name))}, in one talk`))); if (document.activeElement !== name) name.value = g.name; if (document.activeElement !== about) about.value = g.about ?? "";
    sync(who, all().filter(a => !a.own || g.members.includes(a.slug)).sort((a, b) => g.members.includes(b.slug) - g.members.includes(a.slug)).map(a => { const on = g.members.includes(a.slug); return { key: a.slug, sig: JSON.stringify([on, a.name, a.role, a.bird, a.status === "paused", hard ? Date.now() : 0]), make: () => pickRow(a, on, e => {
      const l = e.target.checked ? [...groupOf(slug).members, a.slug] : groupOf(slug).members.filter(x => x !== a.slug); if (l.length < 2 || l.length > 8) { e.target.checked = !e.target.checked; return note(l.length < 2 ? "A group has at least two agents." : "A group has at most eight agents."); } void set({ members: l, ...(g.answers === "lead" && !l.includes(g.lead) ? { lead: l[0] } : {}) }); }) }; }));
    const held = how.contains(document.activeElement) ? document.activeElement.value : null;
    how.replaceChildren(h("ul", { class: "rows", role: "radiogroup", "aria-label": "Who answers" }, HOW.map(([k, t, what]) => h("li", {}, h("label", { class: "line pickone" }, h("input", { type: "radio", name: "answers", value: k, checked: g.answers === k, onchange: () => set({ answers: k, ...(k === "lead" ? { lead: g.lead ?? g.members[0] } : {}) }) }), h("span", { class: "w" }, h("b", {}, t), h("small", {}, what))),
      k === "lead" && g.answers === "lead" ? h("label", { class: "leads" }, h("span", {}, "Who leads"), h("select", { onchange: e => set({ lead: e.target.value }) }, members(g).map(a => h("option", { value: a.slug, ...(a.slug === g.lead ? { selected: true } : {}) }, a.name)))) : null)))); if (held) how.querySelector(`input[value="${held}"]`)?.focus();
  };
  box.redraw(); return box;
}

/** Who works together? Tick them, and that is it. */
export function groupMaker(act) {
  const on = new Set(), name = h("input", { maxlength: LONG, "aria-label": "Name", autocomplete: "off" }), about = h("textarea", { rows: 2, maxlength: 2000, "aria-label": "What it is about" }), make = h("button", { class: "pill main", type: "submit" }, "Make the group"), usual = () => { const l = [...on].map(s => agentOf(s)?.name).filter(Boolean), all = listed(l); return all.length > LONG ? `${l[0].slice(0, LONG - 11).trim()} and ${l.length - 1} more` : all || "Name"; }, birds = h("div", { class: "together" });
  const draw = () => { make.disabled = on.size < 2 || on.size > 8; name.placeholder = on.size ? usual() : "Like “Saturday sale”"; birds.replaceChildren(on.size ? pair({ members: [...on] }, all(), { size: 64, max: 8 }) : perch([["owl", "violet"], ["pelican", "tangerine"]], 64)); };
  const l = h("ul", { class: "rows" }, all().filter(a => !a.own).map(a => pickRow(a, false, e => { e.target.checked ? on.add(a.slug) : on.delete(a.slug); draw(); }))); draw();
  return h("form", { class: "hello maker", onsubmit: e => { e.preventDefault(); if (make.disabled) return; make.disabled = true; void tryIt(async () => { const g = await api("/v1/groups", { body: { name: name.value.trim() || usual(), members: [...on], ...(about.value.trim() ? { about: about.value.trim() } : {}) } }); await act.found(); act.go({ group: g.slug }); }).then(draw); } },
    birds, h("h1", {}, "Who works together?"), h("p", { class: "dim" }, "They share one talk with you and hand work to each other. Two to eight agents."), h("div", { class: "box" }, l), h("label", { class: "label" }, h("span", {}, "Name"), name), h("label", { class: "label" }, h("span", {}, "What it is about, if you like"), about), h("div", { class: "row" }, make, h("button", { class: "pill", type: "button", onclick: () => act.go({}) }, "Cancel")));
}
