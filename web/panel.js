// The details of one agent, beside its talk: what it does by itself, what it remembers, which apps it may use, its computer, and the rest.
// What an older brain doesn't send yet is left out.
import { api, changed, homeNow, loadAgent, S } from "./api.js";
import { dayOf, h, icon, menu, moment, pop, sure, sureAt, sync } from "./dom.js";
import { face, faceOf, keep, KINS, mark, NAMES, SHAPES } from "./faces.js";
import { ground } from "./scene.js";
import { part, segment } from "./page.js";
import { note } from "./talk.js";
import { work } from "./work.js";

const agentOf = slug => S.home?.agents.find(a => a.slug === slug) ?? S.agents.get(slug), tryIt = async f => { try { return await f(); } catch (e) { note(e.message); } };
/** One field that adds something. What is wrong stands right under it. */
function adder(hint, label, f, word = "Add") {
  const box = h("input", { placeholder: hint, "aria-label": label, autocomplete: "off", maxlength: 1000 }), go = h("button", { class: "pill main quiet", type: "submit", hidden: true }, word), bad = h("p", { class: "bad", role: "alert", hidden: true });
  box.addEventListener("input", () => { go.hidden = !box.value.trim(); bad.hidden = true; });
  return h("form", { class: "adder", onsubmit: async e => { e.preventDefault(); const t = box.value.trim(); if (!t || go.disabled) return; go.disabled = true; try { await f(t); box.value = ""; go.hidden = true; } catch (x) { bad.textContent = x.message; bad.hidden = false; } go.disabled = false; box.focus(); } }, h("div", { class: "row" }, icon("plus", 18), box, go), bad);
}
const flip = (label, on, set) => h("input", { type: "checkbox", role: "switch", "aria-label": label, checked: on, onchange: e => set(e.target.checked) });

// ---------- what can be done with it, here and in the small menu in the list ----------
const does = {
  pause: a => tryIt(async () => { await api(`/v1/agents/${a.slug}`, { body: { paused: a.status !== "paused" } }); homeNow(); if (S.agents.has(a.slug)) await loadAgent(a.slug); }),
  copy: (a, act) => tryIt(async () => { const c = await api(`/v1/agents/${a.slug}/copy`, { method: "POST" }); note(`${c.name} knows what ${a.name} knows, and starts fresh.`); await act.found(); act.go({ agent: c.slug }); }),
  remove: (a, act) => tryIt(async () => { await api(`/v1/agents/${a.slug}`, { method: "DELETE" }); note(`${a.name} is gone. Say “undo” to get it back.`); homeNow(); act.left({ agent: a.slug }); }),
};
const leaves = a => a.kind === "code" ? `${a.name} stops working. What it saved on GitHub stays there.` : `${a.name} stops working and leaves your list.`;
export const agentMenu = (by, a, act) => menu(by, [["chat", "Open", () => act.go({ agent: a.slug })], [a.status === "paused" ? "play" : "pause", a.status === "paused" ? "Carry on" : "Pause", () => does.pause(a)], a.own || !a.bird ? null : ["copy", "Make a copy", () => does.copy(a, act)], a.own ? null : ["bin", "Remove", () => sureAt(by, leaves(a), "Remove", () => does.remove(a, act)), "", "bad"]]);

// ---------- its bird ----------
/** Another shape or colour, right at the bird. */
function chooser(by, a) {
  let b = { ...faceOf(a, S.home?.agents) }; const box = h("div", { class: "chooser", role: "dialog", "aria-label": `How ${a.name} looks` });
  const set = more => { b = { ...b, ...more }; const v = agentOf(a.slug), had = v.bird; if (had) { v.bird = b; const d = S.agents.get(a.slug); if (d) d.bird = b; } else keep(a.slug, b); changed("bird"); draw(); if (had) void api(`/v1/agents/${a.slug}`, { method: "PATCH", body: { bird: b } }).then(homeNow, e => { v.bird = had; changed("bird"); note(e.message); }); };
  const draw = () => { const at = document.activeElement?.dataset?.pick; const query = h("input", { type: "search", placeholder: "Search " + SHAPES.length + " animals", "aria-label": "Find an animal", oninput: () => { for (const btn of box.querySelectorAll(".shapes button")) btn.hidden = !btn.title.toLowerCase().includes(query.value.toLowerCase()); } }); box.replaceChildren(query, h("div", { class: "shapes" }, SHAPES.map(s => h("button", { type: "button", "data-pick": s, "aria-label": NAMES[s] ?? s, title: NAMES[s], "aria-pressed": String(s === b.shape), onclick: () => set({ shape: s }) }, mark({ shape: s, kin: b.kin }, { size: 40 })))), h("div", { class: "colours" }, KINS.map(k => h("button", { type: "button", "data-pick": k, "data-kin": k, "aria-label": NAMES[k] ?? k, title: NAMES[k], "aria-pressed": String(k === b.kin), onclick: () => set({ kin: k }) })))); if (at) box.querySelector(`[data-pick="${at}"]`)?.focus(); };
  draw(); if (pop(by, box, { side: "middle" })) box.querySelector('[aria-pressed="true"]')?.focus();
}

// ---------- when a routine runs ----------
const DAYS = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
/** Picks for a time in the words of a schedule: "weekdays 08:00", "weekly mon 09:00", "every 2h". */
function hours(schedule, words) {
  const m = schedule?.match(/^(daily|weekdays|weekly \w{3}) (\d\d?):(\d\d)$/), e = schedule?.match(/^every ([124])h$/), key = m?.[1] ?? (e ? e[0] : "");
  const days = h("select", { "aria-label": "Which days" }, [...(key ? [] : [["", words]]), ["daily", "Every day"], ["weekdays", "Every weekday"], ...Object.entries(DAYS).map(([k, d]) => [`weekly ${k}`, `Every ${d}`]), ["every 1h", "Every hour"], ["every 2h", "Every 2 hours"], ["every 4h", "Every 4 hours"]].map(([v, t]) => h("option", { value: v, ...(v === key ? { selected: true } : {}) }, t)));
  const at = h("input", { type: "time", "aria-label": "At", value: m ? `${m[2].padStart(2, "0")}:${m[3]}` : "08:00" }), show = () => { at.hidden = !days.value || days.value.startsWith("every"); }; days.onchange = show; show();
  return { el: h("div", { class: "row hours" }, days, at), value: () => !days.value ? null : days.value.startsWith("every") ? days.value : `${days.value} ${at.value || "08:00"}` };
}

// ---------- the panel ----------
const TABS = [["details", "Details"], ["computer", "Computer"], ["more", "More"]];
export function agentPanel({ slug, tab, live: on }, act) {
  const hero = h("div", { class: "hero" }), body = h("div", { class: "inside" }), at = { routine: null, note: null, edit: null }, path = `/v1/agents/${slug}`;
  const box = h("section", { class: `page person${on ? " watching" : ""}`, "aria-label": "Details" }, h("button", { class: "round shut", type: "button", "aria-label": "Close the details", onclick: () => act.shutSide() }, icon("close", 18)), hero,
    h("div", { class: "tabs", role: "tablist" }, TABS.map(([k, t]) => h("button", { type: "button", role: "tab", "aria-selected": String(k === tab), tabindex: k === tab ? 0 : -1, onclick: () => act.side(k), onkeydown: e => { const i = TABS.findIndex(x => x[0] === tab) + ({ ArrowRight: 1, ArrowLeft: -1 }[e.key] ?? 0), to = TABS[(i + 3) % 3][0]; if (to !== tab) { act.side(to); document.querySelector('.tabs [aria-selected="true"]')?.focus(); } } }, t))), body);
  const top = () => { const a = agentOf(slug); if (!a) return; const sig = JSON.stringify([a.name, a.role, a.status, a.unseen > 0, faceOf(a, S.home?.agents)]); if (hero.dataset.sig === sig) return; const held = hero.contains(document.activeElement); hero.dataset.sig = sig; const size = on ? 48 : 104, bird = face(a, S.home?.agents, { size, dot: false });
    // The button of the bird stays the same one, so that what is open at it keeps its place.
    let b = hero.querySelector(".birdkey"); if (a.own) b = bird; else { b ??= h("button", { class: "birdkey", type: "button", title: "Choose its look", onclick: e => chooser(e.currentTarget, agentOf(slug)) }); b.setAttribute("aria-label", `Choose how ${a.name} looks`); b.replaceChildren(bird); }
    const words = h("div", { class: "w" }, h("h1", {}, a.name), h("p", { class: "job", title: a.role }, a.role)); if (b.isConnected) hero.lastChild.replaceWith(words); else hero.replaceChildren(b, words); if (held && !hero.contains(document.activeElement)) b.focus?.(); };
  const redraw = { details, computer, more }[tab](); box.redraw = () => { top(); redraw(); }; box.redraw(); return box;

  function details() {
    const routines = h("ul", { class: "rows" }), notes = h("ul", { class: "rows" }), apps = h("ul", { class: "rows" }), wait = h("i", { class: "spin" }), hoursOnly = h("div", {}), job = work(slug, act);
    const now = () => S.agents.get(slug), again = () => loadAgent(slug).catch(() => {}), name = agentOf(slug)?.name ?? "it";
    const addRoutine = adder("Check prices every Monday at 9", "Add a routine", async t => {
      const { routine } = await api(`${path}/routines`, { body: { say: t } });
      const rows = now()?.routines;
      if (rows && !rows.some(x => x.id === routine.id)) rows.push(routine);
      draw(); void again();
    });
    const example = (label, sentence) => h("button", { type: "button", class: "pill quiet", onclick: () => {
      const field = addRoutine.querySelector("input");
      if (!field.value.trim()) { field.value = sentence; field.dispatchEvent(new Event("input")); }
      field.focus(); field.select();
    } }, label);
    const other = S.home?.agents.find(x => !x.own && x.slug !== slug);
    const one = part("Routines", h("div", { class: "box" }, routines, addRoutine,
      h("div", { class: "line" }, example("On new email", "When a new email arrives, draft a reply if one is needed"),
        other ? example("After a teammate", `When ${other.name} finishes, review the result and flag anything missing`) : null)));
    const two = part("What it remembers", h("div", { class: "box" }, notes, adder("Tell it something to remember", `Tell ${name} something to remember`, async t => { const { note: n } = await api(`${path}/notes`, { body: { text: t } }); now()?.notes?.unshift(n); draw(); void again(); }, "Keep")));
    const three = part("Apps it may use", h("div", { class: "box" }, apps));
    const change = (r, more) => tryIt(async () => { const had = { ...r }; Object.assign(r, more); draw(); try { const x = await api(`${path}/routines/${r.id}`, { method: "PATCH", body: more }); Object.assign(r, x.routine ?? {}); } catch (e) { Object.assign(r, had); throw e; } finally { draw(); } homeNow(); void again(); });
    const routine = r => {
      const open = at.routine === r.id, edit = at.edit === r.id, line = h("div", { class: "line" }, h("button", { class: "w", type: "button", "aria-expanded": String(open), onclick: () => { at.routine = open ? null : r.id; at.edit = null; draw(); routines.querySelector(`[data-key="${r.id}"] button`)?.focus(); } }, h("b", {}, r.title), h("small", {}, r.when)), flip(`${r.title}: on`, r.on, on => change(r, { on })));
      if (!open) return h("li", {}, line);
      const title = h("input", { value: r.title, maxlength: 120 }), task = h("textarea", { rows: 4, value: r.task ?? "" }), when = r.kind === "event" ? null : hours(r.schedule, r.when);
      return h("li", { class: "open" }, line, edit ? h("form", { class: "entry fold", onsubmit: e => { e.preventDefault(); const s = when?.value(); at.edit = null; void change(r, { title: title.value.trim() || r.title, task: task.value.trim() || r.task, ...(s && s !== r.schedule ? { schedule: s } : {}) }); } }, h("label", {}, h("span", {}, "Name"), title), h("label", {}, h("span", {}, "What it does"), task), when ? h("div", { class: "label" }, h("span", {}, "When"), when.el) : null, h("div", { class: "row" }, h("button", { class: "pill main quiet", type: "submit" }, "Save"), h("button", { class: "pill quiet", type: "button", onclick: () => { at.edit = null; draw(); } }, "Cancel")))
        : h("div", { class: "fold" }, r.task ? h("p", {}, r.task) : null, h("p", { class: "dim" }, [!r.on ? "It is off." : r.next ? `Next: ${moment(r.next)}.` : r.kind === "event" ? "It runs by itself when that happens." : "", r.last ? `Last: ${moment(r.last)}.` : ""].filter(Boolean).join(" ")), h("div", { class: "row wrap" },
          h("button", { class: "pill quiet", type: "button", onclick: e => { const b = e.currentTarget; b.disabled = true; void tryIt(async () => { await api(`${path}/routines/${r.id}/run`, { method: "POST" }); note(`${agentOf(slug)?.name ?? "It"} does it now.`); homeNow(); }).then(() => { b.disabled = false; }); } }, "Run now"), h("button", { class: "pill quiet", type: "button", onclick: () => { at.edit = r.id; draw(); routines.querySelector("form input")?.focus(); } }, "Change"),
          h("button", { class: "pill quiet bad", type: "button", onclick: () => tryIt(async () => { await api(`${path}/routines/${r.id}`, { method: "DELETE" }); const d = now(); d.routines = d.routines.filter(x => x.id !== r.id); at.routine = null; draw(); homeNow(); }) }, "Remove"))));
    };
    const memory = n => {
      const forget = () => tryIt(async () => { await api(`${path}/notes/${n.id}`, { method: "DELETE" }); const d = now(); d.notes = d.notes.filter(x => x.id !== n.id); at.note = null; draw(); }), from = `${n.from}, ${dayOf(n.at)}${n.until ? `. Kept until ${dayOf(n.until)}` : ""}`;
      if (at.note !== n.id) return h("li", {}, h("div", { class: "line" }, h("button", { class: "w", type: "button", title: "Change it", onclick: () => { at.note = n.id; draw(); notes.querySelector("textarea")?.focus(); } }, h("span", {}, n.text), h("small", {}, from)), h("button", { class: "round small", type: "button", "aria-label": `Forget “${n.text}”`, title: "Forget it", onclick: forget }, icon("close", 15))));
      const text = h("textarea", { rows: 3, value: n.text, "aria-label": "What it remembers" }), save = async () => { const t = text.value.trim(); if (!t) return forget(); await tryIt(async () => { await api(`${path}/notes/${n.id}`, { method: "PATCH", body: { text: t } }); n.text = t; at.note = null; draw(); }); };
      text.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); void save(); } else if (e.key === "Escape") { e.stopPropagation(); at.note = null; draw(); } });
      return h("li", { class: "open" }, h("form", { class: "entry fold", onsubmit: e => { e.preventDefault(); void save(); } }, text, h("div", { class: "row wrap" }, h("button", { class: "pill main quiet", type: "submit" }, "Save"), h("button", { class: "pill quiet", type: "button", onclick: () => { at.note = null; draw(); } }, "Cancel"), h("button", { class: "pill quiet bad", type: "button", onclick: forget }, "Forget it"))));
    };
    const app = x => h("li", {}, h("div", { class: "line" }, h("b", {}, x.name), segment(`May it use ${x.name}?`, [["all", "Yes"], ["read", "Only look"], ["off", "No"]], x.use, use => tryIt(async () => { const had = x.use; x.use = use; try { await api(path, { method: "PATCH", body: { apps: { [x.id]: use } } }); } catch (e) { x.use = had; draw(); throw e; } }))));
    const draw = () => {
      const d = now(); wait.hidden = !!d; one.hidden = !d?.routines; two.hidden = !d?.notes; three.hidden = !d?.apps?.length; if (!d) return; job.draw(); /* What is being written in stays as it is, whatever comes in. */ const l = (x, make, open = false, edit = false) => ({ key: String(x.id), sig: edit ? "edit" : JSON.stringify([x, open]), make: () => make(x) });
      sync(routines, d.routines?.length ? d.routines.map(r => l(r, routine, at.routine === r.id, at.edit === r.id)) : [{ key: "none", sig: "1", make: () => h("li", { class: "none" }, "Nothing yet. It works when you ask.") }]);
      sync(notes, d.notes?.length ? d.notes.map(n => l(n, memory, false, at.note === n.id)) : [{ key: "none", sig: "1", make: () => h("li", { class: "none" }, "Nothing yet. It notes what you tell it and what it learns on the way.") }]);
      sync(apps, (d.apps ?? []).map(x => l(x, app)));
      hoursOnly.hidden = !!d.routines; const v = agentOf(slug), sig = JSON.stringify([v?.hours, v?.next]); if (!d.routines && hoursOnly.dataset.sig !== sig) { hoursOnly.dataset.sig = sig; hoursOnly.replaceChildren(part("When it works by itself", h("div", { class: "box" }, h("p", { class: "none" }, v?.hours ? `${v.hours[0].toUpperCase()}${v.hours.slice(1)}.${v.next ? ` Next: ${moment(v.next)}.` : ""}` : "Only when you ask."), h("button", { class: "line", type: "button", onclick: () => { act.side("more", "edit"); } }, icon("pen"), h("b", {}, "Change it"))))); }
    };
    body.append(wait, job.goal, hoursOnly, one, job.tables, two, three, job.how); if (act.asked === "routine") { act.asked = null; setTimeout(() => one.querySelector(".adder input").focus(), 60); } return draw;
  }

  function computer() {
    const a = agentOf(slug); body.append(...(on ? live(slug, a) : closed(a))); return () => {};
  }

  function more() {
    const a = agentOf(slug); if (!a) return () => {}; const which = h("div", {}), alone = h("div", {}), taught = h("div", {}), rest = h("div", { class: "box" }), set = b => tryIt(async () => { await api(path, { body: b }); homeNow(); await loadAgent(slug); });
    const ais = v => { const l = v.list.filter(x => x.agents), own = agentOf(slug)?.ai, now = l.find(x => x.name === own); if (!l.length) return which.replaceChildren(h("div", { class: "line" }, icon("brain"), h("b", {}, "Which AI"), h("span", { class: "side" }, "The usual one")));
      which.replaceChildren(h("label", { class: "line" }, icon("brain"), h("b", {}, "Which AI"), h("select", { onchange: e => set({ ai: e.target.value === "" ? null : Number(e.target.value) }) }, h("option", { value: "" }, "The usual one"), l.map(x => h("option", { value: x.id, ...(x === now ? { selected: true } : {}) }, x.name))))); };
    const SAYS = { send: "Send", post: "Post", buy: "Buy", delete: "Delete", grant: "Give access" }, says = m => { const [k, ...where] = m.split(" "); return `${SAYS[k] ?? k}${where.length ? ` on ${where.join(" ")}` : " anywhere"}`; };
    const lessons = () => api(`/v1/lessons/${slug}`).then(v => show(v.list), () => {}), show = l => { list.replaceChildren(...l.map(x => h("li", {}, h("div", { class: "line" }, h("span", { class: "w" }, h("span", {}, x.good), x.ask ? h("small", {}, `When asked: ${x.ask}`) : null), h("button", { class: "round small", type: "button", "aria-label": `Take “${x.good}” back`, title: "Take it back", onclick: () => tryIt(async () => { show((await api(`/v1/lessons/${slug}/${x.id}`, { method: "DELETE" })).list); }) }, icon("close", 15)))))); }, list = h("ul", { class: "rows" });
    taught.append(part("What you taught it", h("div", { class: "box" }, list, adder("From now on, always…", "Teach it how you like it done", async t => { show((await api(`/v1/lessons/${slug}`, { body: { good: t } })).list); }, "Teach")))); void lessons(); if (!a.own) void api("/v1/ais").then(ais, () => {});
    const edit = () => { const v = agentOf(slug), name = h("input", { value: v.name, maxlength: 40, name: "name" }), role = h("textarea", { rows: 6, value: v.role, name: "role" }), old = !S.agents.get(slug)?.routines, when = h("input", { name: "hours", placeholder: v.hours ? `Now ${v.hours}` : "Like “every morning at 8”" });
      return h("form", { class: "entry fold", onsubmit: e => { e.preventDefault(); void tryIt(async () => { if (!v.own) await api(path, { body: { name: name.value.trim(), role: role.value.trim() } }); if (when.value.trim()) await api(`${path}/say`, { body: { text: `run ${when.value.trim()}` } }); at.edit = null; homeNow(); await loadAgent(slug); }); } }, v.own ? null : [h("label", {}, h("span", {}, "Name"), name), h("label", {}, h("span", {}, "What it does"), role)], old ? h("label", {}, h("span", {}, "When it works by itself"), when) : null, h("div", { class: "row" }, h("button", { class: "pill main quiet", type: "submit" }, "Save"), h("button", { class: "pill quiet", type: "button", onclick: () => { at.edit = null; draw(); } }, "Cancel"))); };
    const line = (ic, t, f, about) => h("button", { class: "line", type: "button", onclick: f }, icon(ic), h("span", { class: "w" }, h("b", {}, t), about ? h("small", {}, about) : null));
    const draw = () => {
      const v = agentOf(slug); if (!v) return; const m = JSON.stringify(v.may ?? []); if (alone.dataset.sig !== m) { alone.dataset.sig = m; alone.replaceChildren(part("What it may do without asking", h("div", { class: "box" }, v.may?.length ? [h("ul", { class: "rows" }, v.may.map(x => h("li", {}, h("div", { class: "line" }, icon("check", 18), h("span", {}, says(x)))))), h("button", { class: "line", type: "button", onclick: () => set({ may: [] }) }, icon("hand"), h("b", {}, "Ask me first again"))] : h("p", { class: "none" }, "Nothing. It asks before it sends, posts, buys or deletes.")))); }
      // Line by line, so that what is being written in stays as it is while the agent starts or finishes something.
      const old = !S.agents.get(slug)?.routines, off = v.status === "paused", item = (key, now, make) => ({ key, sig: JSON.stringify(now), make });
      sync(rest, [item("pause", off, () => line(off ? "play" : "pause", off ? "Carry on" : "Pause", () => does.pause(agentOf(slug) ?? v))),
        at.edit ? item("job", "edit", edit) : v.own && !old ? null : item("job", 1, () => line("pen", v.own ? "Change when it works" : "Change its name and job", () => { at.edit = "job"; draw(); rest.querySelector("form input")?.focus(); })),
        v.repo ? item("code", [v.repo, v.branch], () => h("a", { class: "line", href: `https://github.com/${v.repo}${v.branch ? `/tree/${v.branch}` : ""}`, target: "_blank", rel: "noopener noreferrer" }, icon("code"), h("b", {}, "Its code on GitHub"))) : null,
        v.own || !v.bird ? null : item("copy", v.name, () => line("copy", "Make a copy", () => does.copy(v, act), "The same job, look and notes")),
        v.own ? null : item("bin", leaves(v), () => sure("bin", "Remove", leaves(v), "Remove", () => does.remove(v, act)))].filter(Boolean));
    };
    body.append(part("", rest), a.own ? "" : part("", h("div", { class: "box" }, which)), alone, taught); if (act.asked === "edit") { act.asked = null; at.edit = "job"; }
    return draw;
  }
}

// ---------- its computer ----------
const closed = a => [h("div", { class: "scene" }, ground({ W: 720, H: 520, seed: 5, cell: 130, clouds: [[110, 100, .7], [600, 420, .8]] }), h("div", { class: "front" }, h("div", { class: "window empty" }, a ? face(a, S.home?.agents, { size: 52, dot: false }) : null, h("h3", {}, "Its browser is closed"), h("p", { class: "dim" }, `It opens by itself when ${a?.name ?? "it"} needs a page. You can watch it here, and take over.`))))];
/** Its browser, live. Take over, and the pointer and the keys go there. */
function live(slug, a) {
  const img = h("img", { alt: "What it sees right now", draggable: false, tabindex: 0 }), where = h("span", { class: "address" }, ""), take = h("button", { class: "pill main quiet", type: "button" }, "Take over"), told = h("p", { class: "dim" }), says = () => a?.browser?.pad ? "This page is on your iPad. Use it there." : mine ? touch ? "It is yours now. Tap in the page, and type here." : "You have the mouse. Click and type right in the page." : agentOf(slug)?.status === "waiting" ? "Stopped here, waiting for you." : "Live, on its own computer."; const touch = matchMedia("(any-pointer: coarse)").matches; let mine = false, busy = false, alive = true, wait = 0; told.textContent = says();
  const view = h("div", { class: "window" }, h("div", { class: "bar" }, h("i"), h("i"), h("i"), where), img), box = h("div", { class: "scene live" }, ground({ W: 900, H: 700, seed: 23, cell: 150, clouds: [[140, 90, .8], [760, 600, 1, -1]] }), h("div", { class: "front" }, view)), line = h("div", { class: "row livehead" }, told, a?.browser?.pad ? null : take), key = (ic, t, b) => h("button", { class: "round", type: "button", "aria-label": t, title: t, onclick: () => hand(b) }, icon(ic, 19));
  // Without keys there is a field for them. What is typed goes straight to the page.
  const type = h("input", { placeholder: "Tap a field in the page, then type here", "aria-label": "Type into the page", autocomplete: "off", autocapitalize: "off", enterkeyhint: "send" }), keys = h("form", { class: "row keys", hidden: true, onsubmit: e => { e.preventDefault(); const t = type.value; type.value = ""; void hand(t ? { text: t } : { key: "Enter" }); } }, type, key("erase", "Delete", { key: "Backspace" }), key("enter", "Enter", { key: "Enter" }), key("up", "Up", { scroll: -.8 }), key("down", "Down", { scroll: .8 }));
  const hand = async body => { try { const x = await api(`/v1/agents/${slug}/browser`, { body }); if (x.url) said(x.url); look(true); } catch (e) { note(e.message); } }, said = u => { try { where.textContent = new URL(u).host; } catch { where.textContent = u ?? ""; } }; said(a?.browser?.url);
  const look = async (now = false) => { if (busy || !alive || document.hidden && !now) return; busy = true; try { const b = await (await api(`/v1/agents/${slug}/browser.jpg`)).blob(), u = URL.createObjectURL(b); const old = img.src; img.src = u; if (old.startsWith("blob:")) setTimeout(() => URL.revokeObjectURL(old), 1000); wait = 0; } catch { wait++; } finally { busy = false; } };
  const beat = setInterval(() => { if (!box.isConnected && alive && beatOn++ > 2) { alive = false; clearInterval(beat); return; } if (!mine) { const t = says(); if (told.textContent !== t) told.textContent = t; const u = agentOf(slug)?.browser?.url; if (u) said(u); } if (wait < 8 || Math.random() < .1) void look(); }, 700); let beatOn = 0; void look();
  take.onclick = () => { mine = !mine; take.textContent = mine ? "Give it back" : "Take over"; box.classList.toggle("mine", mine); told.textContent = says(); keys.hidden = !mine || !touch; if (mine) img.focus({ preventScroll: true }); };
  img.addEventListener("click", e => { if (!mine) return; const b = img.getBoundingClientRect(); void hand({ tap: [Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (e.clientY - b.top) / b.height))] }); });
  let typed = "", at = 0; img.addEventListener("keydown", e => { if (!mine || e.metaKey || e.ctrlKey) return; if (["Enter", "Backspace", "Tab", "Escape"].includes(e.key)) { e.preventDefault(); e.stopPropagation(); const t = typed; typed = ""; clearTimeout(at); void (async () => { if (t) await hand({ text: t }); await hand({ key: e.key }); })(); } else if (e.key.length === 1) { e.preventDefault(); e.stopPropagation(); typed += e.key; clearTimeout(at); at = setTimeout(() => { const t = typed; typed = ""; void hand({ text: t }); }, 250); } });
  let roll = 0, rollAt = 0; img.addEventListener("wheel", e => { if (!mine) return; e.preventDefault(); roll += e.deltaY; clearTimeout(rollAt); rollAt = setTimeout(() => { const v = Math.max(-2, Math.min(2, roll / 600)); roll = 0; void hand({ scroll: v }); }, 80); }, { passive: false });
  return [line, keys, box];
}
