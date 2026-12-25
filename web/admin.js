// The owner's page about this server. Every part asks for its own numbers and says in its own place when something is wrong; the parts that other
// features bring are left out when they aren't there. What people here wrote or asked is on no part of it.
import { api, onOut } from "./api.js";
import { dayOf, h, icon, menu, moment, span, sync, unpop, pop } from "./dom.js";
import { mark, WING } from "./faces.js";
import { meter, segment } from "./page.js";
import { note } from "./talk.js";

const root = document.body.appendChild(h("div", { class: "admin" })), n = x => Number(x ?? 0).toLocaleString(), one = (k, a, b = `${a}s`) => `${n(k)} ${Number(k) === 1 ? a : b}`, big = t => t ? t[0].toUpperCase() + t.slice(1) : t;
const tryIt = async f => { try { return await f(); } catch (e) { note(e.message); } }, dim = t => h("p", { class: "dim" }, t);
const part = (id, title, side, ...kids) => h("section", { class: "part", id, "aria-labelledby": `${id}-t` }, h("header", {}, h("h2", { id: `${id}-t` }, title), side), ...kids), fill = (el, ...kids) => el.replaceChildren(...kids.flat(9).filter(Boolean));
/** Something for good is asked once more, right at the button. */
const sureAt = (by, ask, does, f) => { const go = h("button", { class: "pill bad quiet", type: "button", onclick: () => { unpop(); f(); } }, does); if (pop(by, h("div", { class: "asks-once", role: "alertdialog", "aria-label": ask }, h("p", {}, ask), h("div", { class: "row" }, go, h("button", { class: "pill quiet", type: "button", onclick: unpop }, "Keep it"))), { side: "right" })) go.focus({ preventScroll: true }); };
const copy = (t, b) => navigator.clipboard.writeText(t).then(() => { const was = b.textContent; b.textContent = "Copied"; setTimeout(() => { b.textContent = was; }, 1600); }, () => note("This browser didn’t let me copy it."));

// ---------- is everything well ----------
const well = h("div", {}), state = h("p", { class: "state" }, "One moment");
function drawWell(w) {
  const bad = w.items.filter(i => i.ok === false); state.textContent = bad.length ? `${bad.length === 1 ? "One thing needs" : `${bad.length} things need`} a look: ${bad.map(b => b.title.toLowerCase()).join(", ")}` : "Everything is well"; state.className = `state ${bad.length ? "asks" : ""}`;
  fill(well, h("div", { class: "checks" }, w.items.map(i => h("div", { class: `check ${i.ok === false ? "is-bad" : ""}` }, h("span", { class: "row" }, i.ok === false ? h("i", { class: "dot wants" }) : i.ok ? icon("check", 16) : null, h("b", {}, i.title)), h("small", {}, i.say)))),
    w.limits.length ? h("div", { class: "limits" }, w.limits.map(l => h("div", { class: "use" }, h("div", { class: "row" }, h("span", {}, `${l.name}, ${l.what}`), h("b", {}, `${l.used}%`)), meter(l.used, 100, `${l.name} ${l.what}: ${l.used}% used`), l.resets ? h("small", {}, `Starts again ${moment(l.resets)}`) : null))) : null,
    w.failing.length ? h("ul", { class: "plain" }, w.failing.map(f => h("li", {}, h("span", { class: "w" }, h("b", {}, f.name), h("small", {}, `${f.why}. ${f.times > 1 ? `${f.times} times in a row, last ` : ""}${moment(f.at)}`)), f.slug ? h("a", { class: "pill quiet", href: `/app#agent=${f.slug}` }, "Open") : null))) : null,
    h("p", { class: "foot2" }, `${w.version ? `Version ${w.version}, ` : ""}up for ${span(Date.now() - w.since).replace(/^now$/, "less than a minute").replace(/(\d+) h$/, (_m, x) => one(x, "hour")).replace(/(\d+) d$/, (_m, x) => one(x, "day")).replace(/(\d+) min$/, (_m, x) => one(x, "minute"))}`));
}

// ---------- people ----------
const folk = h("div", {}), invite = h("button", { class: "pill quiet", type: "button", onclick: () => { asking = !asking; drawFolk(); folk.querySelector("input")?.focus(); } }, "Invite somebody"); let asking = false, link = null, seen = null;
const STATE = { in: "", paused: "Paused", invited: "Hasn’t come yet", over: "The invitation is over" };
function person(p) {
  const w = p.week, use = w ? [one(w.asks, "request"), w.runs ? `${one(w.runs, "run")} of agents` : ""].filter(Boolean).join(", ") + " in seven days" : p.state === "in" ? "Not used yet" : "", more = h("button", { class: "round", type: "button", "aria-label": `More about ${p.name}`, "aria-haspopup": "menu" }, icon("more", 18)), set = b => tryIt(async () => { drawFolk(await api(`/v1/admin/people/${p.id}`, { body: b })); });
  const limit = () => { const f = h("input", { type: "number", min: 0, max: 10000, inputmode: "numeric", value: p.limit || "", placeholder: "No limit", "aria-label": "Requests a day" }); if (pop(more, h("form", { class: "asks-once", onsubmit: e => { e.preventDefault(); unpop(); void set({ limit: Math.max(0, Math.round(Number(f.value) || 0)) }); } }, h("p", {}, `How many requests a day may ${p.name} make? Runs of agents count too. Empty means as many as they like.`), f, h("div", { class: "row" }, h("button", { class: "pill main quiet", type: "submit" }, "Set it"), h("button", { class: "pill quiet", type: "button", onclick: unpop }, "Cancel"))), { side: "right" })) f.focus(); };
  more.onclick = () => menu(more, [p.joined ? [p.state === "paused" ? "play" : "pause", p.state === "paused" ? "Let back in" : "Pause", () => set({ paused: p.state !== "paused" }), p.state === "paused" ? "Everything is as it was" : "They can’t come in, nothing is deleted"] : null, p.joined ? ["timer", p.limit ? `Limit: ${n(p.limit)} a day` : "Set a limit", () => setTimeout(limit), "Requests a day"] : null, ["bin", p.joined ? "Remove" : "Take back the invitation", () => setTimeout(() => sureAt(more, p.joined ? `Everything ${p.name} has here is deleted for good: chats, agents, files, and what they shared.` : `The link for ${p.name} stops working.`, p.joined ? `Delete it all` : "Take it back", () => tryIt(async () => { drawFolk(await api(`/v1/admin/people/${p.id}?yes=${encodeURIComponent(p.name)}`, { method: "DELETE" })); }))), "", "bad"]], { side: "right" });
  return h("li", {}, h("span", { class: "w" }, h("b", {}, p.name), h("small", {}, big([STATE[p.state], p.state === "in" || p.state === "paused" ? p.last ? `last here ${dayOf(p.last) === "today" ? moment(p.last) : dayOf(p.last)}` : "never here" : p.state === "invited" ? `invited ${dayOf(p.made)}` : ""].filter(Boolean).join(", "))), use ? h("small", {}, use) : null, p.limit || p.mb ? h("small", {}, [p.limit ? `${n(p.today)} of ${n(p.limit)} today` : "", p.mb ? `${p.mb >= 1024 ? `${(p.mb / 1024).toFixed(1)} GB` : `${n(p.mb)} MB`} on the disk` : ""].filter(Boolean).join(", ")) : null), more);
}
function drawFolk(v = seen) {
  seen = v; if (!v) return; const name = h("input", { maxlength: 40, placeholder: "Their name", "aria-label": "Who is it for?" }); invite.setAttribute("aria-expanded", String(asking)); invite.hidden = false;
  fill(folk, asking ? h("form", { class: "row invite", onsubmit: e => { e.preventDefault(); const t = name.value.trim(); if (t) void tryIt(async () => { const r = await api("/v1/admin/people", { body: { name: t } }); link = { name: t, to: r.link }; asking = false; drawFolk(r.people); }); } }, name, h("button", { class: "pill main quiet", type: "submit" }, "Make the link")) : null,
    link ? h("div", { class: "link" }, h("p", {}, `For ${link.name}. It works once, for two weeks. Send it yourself.`), h("div", { class: "row" }, h("code", {}, link.to), h("button", { class: "pill main quiet", type: "button", onclick: e => void copy(link.to, e.currentTarget) }, "Copy"))) : null,
    v.list.length ? h("ul", { class: "plain" }, v.list.map(person)) : dim("Only you so far. Whoever you invite gets a Wingman of their own: their agents, their files, closed to you and to each other."), v.list.length ? h("p", { class: "foot2" }, "Numbers only. What they ask and write is theirs, and is not shown to you.") : null);
}

// ---------- problems and wishes ----------
const probs = h("div", {}), BAD = { little: "a small thing", annoying: "annoying", bad: "bad" }; let show = "open", all = [], much = null, working = new Set();
const isIn = p => show === "open" ? ["new", "working", "shipped"].includes(p.state) : show === "solved" ? p.state === "solved" : p.state === "away";
function problem(p) {
  const act = (what, say) => tryIt(async () => { working.add(p.id); drawProbs(); try { const r = await api(`/v1/admin/problems/${p.id}`, { body: { do: what } }); all = r.list; note(r.say || say); } finally { working.delete(p.id); drawProbs(); } }), st = p.state === "working" ? "Wingman is on it" : p.state === "shipped" ? "Changed, on its way" : p.state === "solved" ? `Solved ${dayOf(p.solved ?? p.last)}` : "";
  return h("li", { class: "problem" }, h("div", { class: "w" }, h("b", {}, p.title), h("small", {}, [p.kind === "wish" ? "A wish" : big(BAD[p.bad]), p.from === "people" ? `from ${one(p.people, "person", "people")} here` : "", p.times > 1 ? `${n(p.times)} times` : "", `last ${dayOf(p.last)}`, p.back ? "came back" : ""].filter(Boolean).join(", ")), st ? h("small", { class: p.state === "solved" ? "good" : "on" }, st) : null, p.ask && p.kind !== "wish" ? h("p", {}, "Asked: ", p.ask) : null, p.words && p.kind !== "wish" && p.words !== p.title ? h("p", {}, "Said: ", p.words) : null, p.came ? h("p", { class: "dim" }, p.came) : null),
    show === "open" ? h("div", { class: "row wrap" }, p.state === "new" ? h("button", { class: "pill quiet", type: "button", disabled: working.has(p.id), onclick: () => act("fix", "Wingman is on it.") }, p.kind === "wish" ? "Let Wingman build it" : "Let Wingman fix it") : null, h("button", { class: "pill quiet", type: "button", disabled: working.has(p.id), onclick: () => act("solved", p.words || p.from === "people" ? "Solved. Whoever said it hears it once." : "Solved.") }, "It’s solved"), h("button", { class: "pill quiet", type: "button", disabled: working.has(p.id), onclick: () => act("away", "Put away.") }, "Put away")) : h("div", { class: "row" }, h("button", { class: "pill quiet", type: "button", onclick: () => act("open", "Open again.") }, "Open again")));
}
let whole = false;
function drawProbs() {
  const l = all.filter(isIn), some = whole ? l : l.slice(0, 6), k = s => all.filter(p => s === "open" ? ["new", "working", "shipped"].includes(p.state) : p.state === s).length;
  fill(probs, much ? h("p", { class: "sum" }, `In thirty days you said good ${one(much.good, "time")}, not good ${one(much.bad, "time")}, and wished for ${one(much.wishes, "thing")}.`) : null, segment("Which ones", [["open", `Open ${k("open")}`], ["solved", `Solved ${k("solved")}`], ["away", `Put away ${k("away")}`]], show, v => { show = v; whole = false; drawProbs(); }),
    l.length ? h("ul", { class: "plain probs" }, some.map(problem)) : dim(show === "open" ? "Nothing is open. What you tap or say about an answer, and what goes wrong by itself, is gathered here." : "Nothing here."), l.length > some.length ? h("button", { class: "pill quiet", type: "button", onclick: () => { whole = true; drawProbs(); } }, `Show all ${l.length}`) : null);
}

// ---------- what was shared ----------
const shared = h("div", {}); let lines = null;
function drawShared(s) {
  fill(shared, h("p", {}, s.people ? `From ${one(s.people, "person", "people")} who said yes: ${one(s.feedback, "line")} of feedback, ${one(s.examples, "example")} for the small model.` : "Nobody shares anything yet. Each person decides that for themselves, you too, under Settings, What it learns from."),
    s.feedback + s.examples ? h("div", { class: "row wrap" }, h("button", { class: "pill quiet", type: "button", "aria-expanded": String(!!lines), onclick: () => tryIt(async () => { lines = lines ? null : (await api("/v1/admin/shared")).lines; drawShared(s); }) }, lines ? "Hide the lines" : "Read the lines"), s.examples ? h("button", { class: "pill quiet", type: "button", onclick: () => tryIt(async () => { drawShared(await api("/v1/admin/training", { method: "POST" })); }) }, s.set ? "Make the file again" : "Make the training file") : null) : null,
    lines ? h("ul", { class: "plain small" }, lines.slice(0, 100).map(l => h("li", {}, h("span", { class: "w" }, h("b", {}, l.what), l.words ? h("span", {}, l.words) : null, h("small", {}, big(dayOf(Date.parse(`${l.day}T12:00`)))))))) : null,
    s.set ? h("div", { class: "link" }, h("p", {}, `${big(one(s.set.lines, "line"))} on this server, readable only there. When somebody takes one back, it leaves the file at once.`), h("div", { class: "row" }, h("code", {}, s.set.file), h("button", { class: "pill quiet", type: "button", onclick: () => tryIt(async () => { drawShared(await api("/v1/admin/training", { method: "DELETE" })); }) }, "Delete"))) : null);
}

// ---------- early access ----------
const early = h("div", {}); let list = null;
function drawEarly(e) {
  fill(early, h("p", {}, e.count ? `${one(e.count, "address", "addresses")} on the list${e.week ? `, ${n(e.week)} new this week` : ""}.` : "Nobody has left an address on the public page yet."), e.count ? h("button", { class: "pill quiet", type: "button", "aria-expanded": String(!!list), onclick: () => tryIt(async () => { list = list ? null : (await api("/v1/admin/early")).list; drawEarly(e); }) }, list ? "Hide the list" : "Show the list") : null,
    list ? h("ul", { class: "plain small" }, list.map(x => { const b = h("button", { class: "round", type: "button", "aria-label": `Remove ${x.email}` }, icon("close", 16)); b.onclick = () => sureAt(b, `Take ${x.email} off the list?`, "Take it off", () => tryIt(async () => { const r = await api(`/v1/admin/early/${x.id}`, { method: "DELETE" }); list = r.list; drawEarly({ ...e, count: r.count }); })); return h("li", {}, h("span", { class: "w" }, h("b", {}, x.email), h("small", {}, dayOf(x.at))), b); })) : null);
}

// ---------- what others bring: automations, partners and referrals ----------
/** Automations and partners have pages of their own. Here are their numbers; a server that doesn't know one of the two leaves it out. */
const OTHERS = [
  ["/v1/flows/stats", "flows", "Automations", d => d.flows ? [[d.on, "switched on"], [d.week.runs, "run in seven days", "runs in seven days"], [d.week.failed, "of them failed"], [d.waiting, "waits for your yes", "wait for your yes"]] : [], d => [d.next ? `Next: ${d.next.title}, ${moment(d.next.at).replace(/^To/, "to")}.` : "", "Yours only. Those of people here aren’t counted."]],
  ["/v1/referrals/admin", "partners", "Friends and partners", d => { const { friends: f, partners: p } = d.totals; return [[d.partners.filter(x => x.state === "yes").length, "partner", "partners"], [d.waiting, "wants to be one", "want to be one"], [f.visits + p.visits, "visit through a link", "visits through a link"], [f.asked + p.asked, "asked for a place"]]; }, d => [d.partners.some(x => x.open) ? `Owed to partners: ${d.totals.owed}.` : "", d.waiting ? "You answer them in Wingman, under Settings, Friends and partners." : ""]],
];
const other = async ([path, id, title, facts, foot]) => { try { const d = await api(path), l = facts(d); return l.length ? part(id, title, null, h("div", {}, h("dl", { class: "facts2" }, l.map(([v, k, more = k]) => h("div", {}, h("dd", {}, n(v)), h("dt", {}, v === 1 ? k : more)))), h("p", { class: "foot2" }, foot(d).filter(Boolean).join(" ")))) : null; } catch { return null; } };

// ---------- what it did ----------
const did = h("div", {}), find = h("input", { type: "search", placeholder: "Search: a name, a page, “said yes”", "aria-label": "Search what was done" }), rowsBox = h("ul", { class: "plain log" }), more = h("button", { class: "pill quiet", type: "button", hidden: true }, "Show more"), whole2 = h("p", { class: "foot2", role: "status" }); let who = "", log = [], asked = 0;
async function load(on = false) {
  const mine = ++asked, r = await api(`/v1/admin/audit?n=20&q=${encodeURIComponent(find.value.trim())}&who=${who}${on && log.length ? `&before=${log.at(-1).id}` : ""}`); if (mine !== asked) return; log = on ? [...log, ...r.rows] : r.rows; more.hidden = !r.more; let day = "";
  sync(rowsBox, log.length ? log.flatMap(x => { const d = dayOf(x.at), head = d !== day ? [{ key: `d${d}`, sig: d, make: () => h("li", { class: "day" }, big(d)) }] : []; day = d; return [...head, { key: String(x.id), sig: x.did, make: () => h("li", {}, h("time", {}, new Date(x.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })), h("span", { class: "w" }, h("span", {}, h("b", {}, x.who), ` ${x.did}`), x.what || x.came ? h("small", {}, [x.what, x.came].filter(Boolean).join(": ")) : null)) }]; }) : [{ key: "none", sig: "1", make: () => h("li", {}, dim("Nothing with those words.")) }]);
}
let typing = 0; find.oninput = () => { clearTimeout(typing); typing = setTimeout(() => void tryIt(() => load()), 250); }; more.onclick = () => void tryIt(() => load(true));
fill(did, h("div", { class: "row wrap tools" }, find, segment("Who", [["", "All"], ["you", "You"], ["wingman", "Wingman"], ["agents", "Agents"]], "", v => { who = v; void tryIt(() => load()); })), rowsBox, h("div", { class: "row wrap" }, more, h("button", { class: "pill quiet", type: "button", onclick: e => { const b = e.currentTarget; b.disabled = true; void tryIt(async () => { whole2.textContent = (await api("/v1/admin/audit/whole")).say; }).finally(() => { b.disabled = false; }); } }, "Check that nothing was changed")), whole2);

// ---------- the page ----------
const others = h("div", { class: "others2" }), folkPart = part("people", "People", invite, folk); invite.hidden = true;
function page() {
  fill(root, h("header", { class: "top" }, h("a", { class: "home", href: "/app", "aria-label": "Back to Wingman" }, mark(WING, { size: 40 })), h("div", { class: "w" }, h("h1", {}, "This server"), state), h("a", { class: "pill quiet", href: "/app" }, "Back to Wingman")),
    h("main", { class: "cols" }, h("div", { class: "col" }, part("well", "Is everything well?", null, well), part("problems", "What people aren’t happy with, and wish for", null, probs), part("log", "What it did", null, did)), h("div", { class: "col thin" }, folkPart, part("early", "Early access", null, early), part("shared", "What was shared to learn from", null, shared), others)));
}
async function fresh(first = false) {
  const v = await api("/v1/admin"), p = await api("/v1/admin/problems"); drawWell(v.well); if (v.people) { if (first || !root.contains(document.activeElement) || !folk.contains(document.activeElement)) drawFolk(v.people); } else folkPart.remove(); much = v.feedback; all = p.list; if (!probs.contains(document.activeElement)) drawProbs(); drawShared(v.shared); drawEarly(v.early);
}
const closed = (title, say, go) => fill(root, h("main", { class: "closed" }, mark(WING, { size: 56 }), h("h1", {}, title), h("p", { class: "dim" }, say), go));
onOut(() => closed("Come in first", "This page is for the owner of this server. Open Wingman on this computer, then come back.", h("a", { class: "pill main", href: "/app" }, "Open Wingman")));
page(); fresh(true).then(async () => { fill(others, await Promise.all(OTHERS.map(other))); await load(); }).catch(e => { if (e.constructor.name === "Out") return; if (e.status === 404) closed("Not for this account", "This page is for the owner of this server.", h("a", { class: "pill main", href: "/app" }, "Open Wingman")); else closed("It can’t be reached", e.message, h("button", { class: "pill main", type: "button", onclick: () => location.reload() }, "Try again")); });
setInterval(() => { if (!document.hidden && root.querySelector(".cols") && !document.querySelector(".pop")) fresh().catch(() => {}); }, 60_000);
