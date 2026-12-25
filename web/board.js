// Who does what, at one glance: what stands in somebody's way first, then who is at work and how far, then what came of the rest. Looking at
// it disturbs nobody. Who has nothing to do is folded away.
import { have, S, shown } from "./api.js";
import { h, icon, plain, span, sync } from "./dom.js";
import { face } from "./faces.js";
import { usage } from "./accounts.js";
import { meter, page } from "./page.js";
import { note, questions } from "./talk.js";

const all = () => S.home?.agents ?? [], big = t => t ? t[0].toUpperCase() + t.slice(1) : "", list = ["blocked", "running", "queued"];
/** "2 working, 1 needs you": how many need them, and the words, those that ask in their own colour. Nothing when neither is so. */
export function tally() {
  const need = new Set([...questions().filter(q => q.agent).map(q => q.agent), ...all().filter(a => a.status === "waiting").map(a => a.slug)]), work = all().filter(a => a.status === "working" && !need.has(a.slug)).length;
  const asks = need.size ? `${need.size} need${need.size === 1 ? "s" : ""} you` : "", on = work ? `${work} working` : "";
  return [need.size, [on, asks].filter(Boolean).join(", "), () => [on, on && asks ? ", " : "", asks ? h("span", { class: "asks" }, asks) : ""].filter(Boolean)];
}
let whole = false;
/** It waits for them, also when it goes on with something else meanwhile. */
const asks = r => r.state === "blocked" || !!r.needs && r.state !== "failed", needs = r => (r.needs ?? "").replace(`${r.name}: `, "");
export function boardPanel(_r, act) {
  const first = h("div", { class: "jobs" }), rest = h("ul", { class: "rows jobrows" }), quiet = h("div", { class: "quiet" }), used = h("div", {}), box = page("Who does what", act, null, first, rest, quiet, used); box.classList.add("board");
  const bird = (r, size, state) => { const a = all().find(x => x.slug === r.slug) ?? { slug: r.slug, name: r.name, bird: r.bird }; return state ? face(a, all(), { size, dot: false, state }) : face(a, all(), { size, dot: false }); };
  const name = (r, ...more) => h("button", { class: "opens", type: "button", onclick: () => act.go({ agent: r.slug }) }, h("b", {}, r.name), more);
  const files = r => (r.files ?? []).length ? h("div", { class: "made" }, r.files.map(f => h("a", { href: `/v1/files/${f.id}`, download: f.name }, icon("file", 15), h("span", {}, f.name)))) : null;
  /** Someone at work, or stopped by something. */
  function job(r) {
    const live = all().find(a => a.slug === r.slug), q = asks(r) && !matchMedia("(min-width: 1181px)").matches ? questions(r.slug).find(x => !r.ask || x.key === r.ask) : null, now = r.state === "running" ? shown(live?.step) || shown(r.now) : null, foot = [big(r.next ?? ""), r.waiting ? `${r.waiting === 1 ? "One message" : `${r.waiting} messages`} of yours ${r.waiting === 1 ? "waits" : "wait"}` : "", r.ai ? `Thinks with ${r.ai}` : ""].filter(Boolean);
    const answer = f => async e => { const b = e.currentTarget.closest(".jobcard"); b.classList.add("gone"); try { await f(); } catch (x) { b.classList.remove("gone"); note(x.message); } };
    return h("article", { class: `jobcard is-${asks(r) ? "blocked" : r.state}`, "data-kin": r.bird?.kin }, bird(r, 32, r.state === "running" ? "working" : "still"), h("div", { class: "w" },
      h("div", { class: "row" }, name(r, r.locked ? h("span", { class: "locked", title: "Locked in" }, icon("lock", 14), h("span", { class: "unseen" }, "Locked in")) : null), h("span", { class: "ago" }, asks(r) ? "Needs you" : r.state === "running" ? r.since ? span(Date.now() - r.since) : "" : "Next in line")),
      r.task ? h("p", { class: "task" }, r.task) : null, asks(r) ? h("p", { class: "stands" }, needs(r) || "Waits for your answer") : now && now !== r.task ? h("p", { class: "now" }, now) : null,
      r.progress?.all ? h("div", { class: "far" }, meter(r.progress.done, r.progress.all), h("span", {}, `${r.progress.done} of ${r.progress.all}`)) : null,
      q && !q.options ? h("div", { class: "row answers" }, h("button", { class: "pill main quiet", type: "button", onclick: answer(q.ok) }, q.yes), h("button", { class: "pill quiet", type: "button", onclick: answer(q.refuse) }, q.no)) : null, files(r), foot.length ? h("p", { class: "foot2" }, foot.join(". ")) : null));
  }
  /** Someone who is through, stopped or resting: one or two quiet lines. */
  function line(r) {
    const said = plain(r.last?.text ?? ""), tone = r.state === "failed" ? "bad" : "", text = r.state === "failed" ? `Stopped: ${needs(r) || said || r.task}` : r.state === "paused" ? "Paused" : r.state === "done" ? said || r.task : big(r.next ?? "") || "Works when you ask";
    return h("li", {}, h("div", { class: "line" }, bird(r, 28), h("div", { class: "w" }, h("div", { class: "row" }, name(r), r.last && r.state !== "idle" && r.state !== "paused" ? h("span", { class: "ago" }, span(Date.now() - r.last.at)) : null), h("small", { class: tone }, text), r.state === "done" && r.next ? h("small", {}, big(r.next)) : null, r.waiting ? h("small", {}, `${r.waiting === 1 ? "One message of yours waits" : `${r.waiting} messages of yours wait`}`) : null, files(r))));
  }
  const key = (r, make) => ({ key: r.slug, sig: JSON.stringify([r, r.state === "running" ? all().find(a => a.slug === r.slug)?.step : "", r.since ? span(Date.now() - r.since) : "", r.last ? span(Date.now() - r.last.at) : ""]), make: () => make(r) });
  let asked = Date.now(); box.redraw = () => {
    if (Date.now() - asked > 60_000) { asked = Date.now(); void used.firstChild?.again(); }
    const l = S.board?.rows ?? [], idle = l.filter(r => r.state === "idle"), some = l.filter(r => !list.includes(r.state) && r.state !== "idle"), n = idle.length; sync(first, l.filter(r => list.includes(r.state)).sort((a, b) => asks(b) - asks(a)).map(r => key(r, job))); sync(rest, some.map(r => key(r, line))); rest.hidden = !some.length;
    const sig = JSON.stringify([whole, idle]); if (quiet.dataset.sig === sig) return; quiet.dataset.sig = sig; const held = quiet.contains(document.activeElement);
    quiet.replaceChildren(...(n ? [h("button", { class: "folds", type: "button", "aria-expanded": String(whole), onclick: () => { whole = !whole; box.redraw(); } }, h("span", {}, l.length === n ? `${n === 1 ? "One agent" : `${n} agents`}, nothing to do` : `${n} more, nothing to do`), icon(whole ? "up" : "down", 16)), ...(whole ? [h("ul", { class: "rows jobrows" }, idle.map(line))] : [])] : [])); if (held) quiet.querySelector("button")?.focus();
  };
  box.redraw(); void have("/v1/usage").then(there => { if (there && box.isConnected !== false) used.append(usage(act, true)); }); return box;
}
