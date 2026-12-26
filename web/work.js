// What an agent is at beside its routines: the one thing it is locked in on, with its own list, the tables it fills, and how it is doing.
import { api, homeNow, loadAgent, S } from "./api.js";
import { chart } from "./cards.js";
import { clock, dayOf, h, icon, moment, sure, table } from "./dom.js";
import { dim, load, meter, page, part, segment, tryIt } from "./page.js";

const big = t => t[0].toUpperCase() + t.slice(1), until = t => dayOf(t) === "today" ? clock(t) : moment(t), DAY = 864e5;
/** The parts of the details that belong to its work. Each is empty while there is nothing. */
export function work(slug, act) {
  const path = `/v1/agents/${slug}`, goal = h("div", {}), tables = h("div", {}), how = h("div", {}); let form = false, more = false;
  const items = (l, all) => { const open = l.filter(i => i.state === "open"), done = l.filter(i => i.state === "done").sort((a, b) => b.at - a.at), some = all ? done : done.slice(0, 3);
    return [h("ul", { class: "items" }, open.map(i => h("li", {}, h("i", { class: "ring" }), h("span", { class: "w" }, h("span", {}, i.what), i.done_when ? h("small", {}, `Done when ${i.done_when}`) : null))), some.map(i => h("li", { class: "done" }, icon("check", 17), h("span", { class: "w" }, h("span", {}, i.what), i.proof ? h("small", {}, i.proof) : null)))), done.length > 3 && !all ? h("button", { class: "folds", type: "button", onclick: () => { more = true; draw(); } }, h("span", {}, `${done.length - 3} more done`), icon("down", 16)) : null]; };
  const far = l => { const n = l.filter(i => i.state !== "dropped"), d = n.filter(i => i.state === "done").length; return n.length ? h("div", { class: "far" }, meter(d, n.length), h("span", {}, `${d} of ${n.length}`)) : null; };
  /** Only one thing until it is done, or until a time. */
  function ask() {
    const what = h("textarea", { rows: 3, maxlength: 600, "aria-label": "What it should get done", placeholder: "Find a two-room flat under $2,000 and get me three viewings" }), at = h("input", { type: "time", value: "18:00", "aria-label": "Until", hidden: true }), go = h("button", { class: "pill main quiet", type: "submit" }, "Lock in"), bad = h("p", { class: "bad", role: "alert", hidden: true }); let timed = false, launch = false, review = false;
    const plan = h("p", { class: "none", hidden: true }, "Eight milestones cover the brief, build, tests, search, posts, ads, outreach and follow-up. Set the audience and limits in your brief. Add a routine below to wake on replies.");
    const checks = h("p", { class: "none" }, "Uses the permissions you gave this agent. Spending still needs your OK.");
    const form2 = h("form", { class: "entry fold", onsubmit: async e => { e.preventDefault(); const t = what.value.trim(); if (!t) return what.focus(); let end = null; if (timed) { const [H, M] = at.value.split(":"); end = new Date(); end.setHours(Number(H), Number(M), 0, 0); if (end <= Date.now()) end.setDate(end.getDate() + 1); } go.disabled = true; bad.hidden = true; try { const { goal: g } = await api(`${path}/goal`, { body: { what: t, ...(launch ? { launch } : {}), ...(review ? { review } : {}), ...(end ? { until: end.toISOString() } : {}) } }); const d = S.agents.get(slug); if (d) d.goal = g; form = false; homeNow(); draw(); await loadAgent(slug); } catch (x) { bad.textContent = x.message; bad.hidden = false; go.disabled = false; } } },
      segment("Plan", [["goal", "Custom goal"], ["launch", "Launch an app"]], "goal", v => {
        launch = v === "launch"; plan.hidden = !launch;
        what.placeholder = launch ? "Build a habit tracker for students. Prepare the launch and follow up with beta testers." : "What should be true when it’s done?";
      }), plan, what,
      segment("Approvals", [["usual", "Use my rules"], ["review", "Review actions"]], "usual", v => {
        review = v === "review";
        checks.textContent = review ? "Ask again for sensitive actions during this goal, even where I gave standing permission." : "Uses the permissions you gave this agent. Spending still needs your OK.";
      }), checks, segment("How long", [["done", "Until it’s done"], ["time", "Until a time"]], "done", v => { timed = v === "time"; at.hidden = !timed; }), at, bad, h("div", { class: "row" }, go, h("button", { class: "pill quiet", type: "button", onclick: () => { form = false; draw(); goal.querySelector("button")?.focus(); } }, "Cancel")));
    form2.querySelectorAll(".segment").forEach(el => el.classList.add("whole")); return form2;
  }
  const line = () => form ? h("div", { class: "box" }, h("p", { class: "none first" }, "It goes on by itself, round after round, along its own list, and comes back when it’s done or stuck."), ask()) : h("div", { class: "box" }, h("button", { class: "line", type: "button", onclick: () => { form = true; draw(); goal.querySelector("textarea")?.focus(); } }, icon("lock"), h("b", {}, "Lock in on something")));
  const ENDS = { done: ["check", "It got it done"], stuck: ["hand", "It got stuck"], over: ["timer", "Its time was up"] };
  function top(d) {
    const g = d.goal, l = d.items ?? [], open = l.some(i => i.state === "open");
    if (g?.state === "on") return part("", h("div", { class: "box goal" }, h("div", { class: "row head2" }, icon("lock", 18), h("b", {}, "Locked in"), h("span", { class: "much" }, `Round ${Math.min(g.runs + 1, g.most)} of ${g.most}${g.until ? `, until ${until(g.until)}` : ""}`)), h("h3", {}, g.what), g.launch || g.review ? h("small", {}, [g.launch ? "App launch" : "", g.review ? "Review actions" : "Using your rules"].filter(Boolean).join(" · ")) : null, far(l), l.length ? items(l, more) : h("p", { class: "none" }, "It is writing its list."),
      sure("stop", "Let it go", "It stops working on this. What it has found so far stays.", "Let it go", () => tryIt(async () => { await api(`${path}/goal`, { method: "DELETE" }); const n = S.agents.get(slug); if (n) n.goal = null; draw(); homeNow(); await loadAgent(slug); }))));
    const e = g && g.ended > Date.now() - DAY ? ENDS[g.state] : null;
    return part("", e ? h("div", { class: "box" }, h("div", { class: "line ended" }, icon(e[0]), h("span", { class: "w" }, h("b", {}, `${e[1]}, ${dayOf(g.ended) === "today" ? clock(g.ended) : dayOf(g.ended)}`), h("span", {}, g.said || g.what)))) : null, open ? h("div", { class: "box goal" }, h("div", { class: "row head2" }, icon("list", 18), h("b", {}, "Its list")), far(l), items(l, more)) : null, line());
  }
  const draw = () => {
    const d = S.agents.get(slug); if (!d) return; goal.hidden = d.goal === undefined; const sig = form && d.goal?.state !== "on" ? "form" : JSON.stringify([d.goal, d.items, more]); if (goal.dataset.sig !== sig) { goal.dataset.sig = sig; if (d.goal !== undefined) goal.replaceChildren(top(d)); }
    const t = JSON.stringify(d.data ?? []); if (tables.dataset.sig !== t) { tables.dataset.sig = t; tables.replaceChildren(...(d.data?.length ? [part("Its tables", h("div", { class: "box" }, h("ul", { class: "rows" }, d.data.map(x => h("li", {}, h("button", { class: "line", type: "button", onclick: () => act.room({ kind: "table", slug, name: x.name }) }, h("span", { class: "w" }, h("b", {}, x.name), h("small", {}, `${x.rows.toLocaleString()} row${x.rows === 1 ? "" : "s"}${x.last ? `, last: ${x.last.split(", ").filter(v => !/^(true|false)$/.test(v)).join(", ")}` : ""}`)), icon("next", 16)))))))] : [])); }
    const w = d.how, n = w?.runs ? `${w.runs} run${w.runs === 1 ? "" : "s"} in ${w.days} days, ${w.done} done${w.failed ? `, ${w.failed} went wrong` : ""}${w.fixed ? `, you put ${w.fixed} right` : ""}` : ""; if (how.dataset.sig !== n) { how.dataset.sig = n; how.replaceChildren(...(n ? [part("How it’s doing", h("p", { class: "howline" }, `${n}.`))] : [])); }
  };
  return { goal, tables, how, draw };
}

// ---------- one table ----------
const say = v => v === null || v === undefined ? "" : v === true ? "Yes" : v === false ? "No" : typeof v === "number" ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : String(v);
/** Numbers over time. When every row also says one of a few names, each name has a line of its own. */
function lines(t, i) {
  const l = t.rows.filter(r => typeof r.cells[i] === "number"), by = t.columns.findIndex((_, c) => { const n = new Map(); for (const r of l) { const v = r.cells[c]; if (typeof v !== "string" || !v) return false; n.set(v, (n.get(v) ?? 0) + 1); } return n.size > 1 && n.size < 5 && [...n.values()].every(x => x > 2); });
  const at = [...new Set(l.map(r => r.at))], days = new Set(at.map(x => new Date(x).toDateString())).size, label = x => days > 1 ? new Date(x).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : clock(x);
  if (by < 0) return [{ points: l.map(r => [label(r.at), r.cells[i]]) }];
  return [...new Set(l.map(r => r.cells[by]))].map(name => { let last = l.find(r => r.cells[by] === name).cells[i]; return { name, points: at.map(x => { const r = l.find(y => y.at === x && y.cells[by] === name); if (r) last = r.cells[i]; return [label(x), last]; }) }; });
}
export function tableRoom({ slug, name }, act) {
  const path = `/v1/agents/${slug}/data/${encodeURIComponent(name)}`, who = S.home?.agents.find(a => a.slug === slug)?.name ?? "Its details";
  return page(name, act, () => act.back(), load(`${path}?n=200`, t => {
    const nums = t.columns.map((c, i) => [c, i]).filter(([, i]) => { const v = t.rows.map(r => r.cells[i]).filter(x => x !== null && x !== ""); return v.length > 3 && v.every(x => typeof x === "number"); }).slice(0, 3), box = h("div", {}), show = i => box.replaceChildren(chart({ type: "line", small: true, title: t.columns[i], series: lines(t, i) })); if (nums.length) show(nums[0][1]);
    return [nums.length ? h("div", { class: "box drawn" }, h("div", { class: "row" }, h("b", {}, nums.length > 1 ? "Over time" : big(t.columns[nums[0][1]])), nums.length > 1 ? segment("Which numbers", nums.map(([c, i]) => [i, big(c)]), nums[0][1], show) : null), box) : null,
      h("div", { class: "box grid2" }, table(["When", ...t.columns.map(big)], [...t.rows].reverse().map(r => [moment(r.at), ...r.cells.map(say)]))), t.total > t.rows.length ? dim(`The newest ${t.rows.length} of ${t.total.toLocaleString()} rows.`) : null,
      h("div", { class: "box" }, h("a", { class: "line", href: `${path}.csv`, download: `${name}.csv` }, icon("load"), h("b", {}, "Take as a file")), sure("bin", "Remove", `The table goes, with everything in it. ${who} starts a new one when it needs it.`, "Remove", () => tryIt(async () => { await api(path, { method: "DELETE" }); await loadAgent(slug); act.back(); })))];
  }));
}
