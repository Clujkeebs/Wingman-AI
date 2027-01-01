// Automations: what happens by itself. The list, one of them with its runs, one run step by step, and the templates to start from. Putting one
// together is in flow-edit.js.
import { answer, api, onFlows, S } from "./api.js";
import { copy } from "./cards.js";
import { awayZone, h, icon, moment, onceWhen, plain, sure } from "./dom.js";
import { edit, editor, unfinished } from "./flow-edit.js";
import { dim, load, page, part, rows, THINGS, toggle, tryIt, routineSwitch } from "./page.js";
import { note } from "./talk.js";

const LIST = { kind: "flows" }, flip = (label, on, set) => h("input", { type: "checkbox", role: "switch", "aria-label": label, checked: on, onchange: e => set(e.target.checked) });
export const DO = { ask: "brain", agent: "people", mail: "reply", doc: "file", call: "globe", copy: "copy", code: "code", table: "grid", get: "search", tell: "bell", set: "pen", wait: "timer", approve: "hand", run: "play", if: "link", each: "list", else: "link" };
/** What the server says about `path`, drawn again when an automation moved. What somebody is typing into stays as it is. */
function live(path, draw) {
  const box = h("div", { class: "loads" }, h("i", { class: "spin" })); let sig = "", late = false, issued = 0;
  const go = async (force = false) => {
    const ticket = ++issued;
    let d; try { d = await api(path); } catch (e) { if (ticket !== issued) return; if (!sig || e.status === 404) box.replaceChildren(dim(e.message), e.status === 404 ? null : h("button", { class: "pill", type: "button", onclick: () => go(true) }, "Try again")); return; }
    if (ticket !== issued) return;
    const now = JSON.stringify([d, S.confirms.map(c => c.id)]), at = document.activeElement, inside = box.contains(at); if (!force && now === sig) return; if (!force && inside && /^(?:INPUT|TEXTAREA|SELECT)$/.test(at.tagName) && at.type !== "checkbox") { late = true; return; }
    const held = inside ? at.getAttribute("aria-label") || at.textContent : "", open = [...box.querySelectorAll("details[open]")].map(x => x.dataset.key); sig = now; late = false; box.replaceChildren(...[draw(d, () => go(true), afterSwitch)].flat(9).filter(Boolean));
    for (const x of box.querySelectorAll("details")) if (open.includes(x.dataset.key)) x.open = true; if (held) [...box.querySelectorAll("button, input")].find(b => (b.getAttribute("aria-label") || b.textContent) === held)?.focus({ preventScroll: true });
  };
  box.addEventListener("focusout", () => { if (late) setTimeout(go, 50); });
  let due = 0, checking;
  // The same change can arrive first by socket or by HTTP. Fold both into
  // one forced read, even when a rejected write left the setting unchanged.
  const afterSwitch = () => {
    clearTimeout(due);
    return checking ??= new Promise(resolve => setTimeout(() => {
      checking = null;
      resolve(box.isConnected ? go(true) : undefined);
    }, 150));
  };
  const off = onFlows(() => {
    if (!box.isConnected) return off();
    if (checking) return;
    clearTimeout(due);
    due = setTimeout(() => { if (box.isConnected) void go(); }, 150);
  });
  void go();
  return box;
}
const post = (path, body = {}) => api(path, { body }), more = (key, title, ...kids) => h("details", { class: "others", "data-key": key }, h("summary", {}, title, icon("down", 16)), h("div", { class: "box" }, kids));

/** In one line how it stands. */
function stands(f) {
  if (f.asks.length) return ["asks", "Waits for your yes"]; if (f.state === "running") return ["", "Runs now"]; if (!f.on) return f.paused ? ["bad", `Paused: ${plain(f.paused)}`] : ["", "Off"]; if (f.last?.state === "failed") return ["bad", `Went wrong ${moment(f.last.at)}`]; if (f.state === "waiting") return ["", "In the middle of a run, it waits"];
  return ["", [f.next ? `Next: ${moment(f.next)}` : "", f.last ? `Last: ${moment(f.last.at)}` : f.next ? "" : "Hasn’t run yet"].filter(Boolean).join(". ")];
}
/** A question of a step, with what it is about. */
function question(id, again) {
  const c = S.confirms.find(x => x.id === id); if (!c) return null; const say = ok => { box.querySelectorAll("button").forEach(b => { b.disabled = true; }); void tryIt(() => answer(id, ok)).then(() => setTimeout(again, 250)); };
  const box = h("div", { class: "box flowask", role: "group", "aria-label": c.text }, h("p", {}, h("b", {}, c.text.replace(/^[^:]{1,60}: /, ""))), (c.because ?? []).map(b => h("p", { class: "dim words" }, b)), h("div", { class: "row" }, h("button", { class: "pill main", type: "button", onclick: () => say(true) }, "Yes, do it"), h("button", { class: "pill", type: "button", onclick: () => say(false) }, "No"))); return box;
}
let gone = null;
function flows(_r, act) {
  const open = f => act.room({ kind: "flow", id: f.id }), say = h("textarea", { rows: 2, maxlength: 4000, placeholder: "When a customer asks about an order, write an answer as a draft", "aria-label": "What should happen by itself?" }), go = h("button", { class: "pill main", type: "submit" }, "Make it"), bad = h("p", { class: "bad", role: "alert", hidden: true });
  const make = async e => { e.preventDefault(); const text = say.value.trim(); if (!text) return say.focus(); go.disabled = true; go.textContent = "One moment"; bad.hidden = true; try { edit(await post("/v1/flows/make", { text }), { note: text }); if (go.isConnected) act.room({ kind: "flowedit" }); } catch (x) { bad.textContent = x.message; bad.hidden = false; } go.disabled = false; go.textContent = "Make it"; };
  say.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) void make(e); });
  return page("Automations", act, THINGS, h("form", { class: "entry flowmake", onsubmit: make }, say, bad, h("div", { class: "row wrap" }, go, h("button", { class: "pill", type: "button", onclick: () => act.room({ kind: "flowpicks" }) }, "Templates"), h("button", { class: "pill", type: "button", onclick: () => { edit(null); act.room({ kind: "flowedit" }); } }, "Start empty"))),
    unfinished() ? h("div", { class: "box" }, h("button", { class: "line", type: "button", onclick: () => act.room({ kind: "flowedit" }) }, icon("pen"), h("span", { class: "w" }, h("b", {}, unfinished()), h("small", {}, "Not saved yet")), icon("next", 16))) : null,
    gone ? h("div", { class: "box" }, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, `“${gone.title}” is gone`), h("small", {}, "It can be brought back for a day")), h("button", { class: "pill quiet", type: "button", onclick: () => tryIt(async () => { const id = gone.id; await post(`/v1/flows/${id}/back`); gone = null; act.room({ kind: "flow", id }); }) }, "Bring it back"))) : null,
    live("/v1/flows", (v, again, afterSwitch) => {
      const set = (path, on) => tryIt(async () => { try { await post(path, { on }); } finally { again(); } });
      const line = f => { const [tone, t] = stands(f); return h("li", {}, h("div", { class: "line" }, h("button", { class: "w", type: "button", onclick: () => open(f) }, h("b", {}, f.title), h("small", {}, f.when), h("small", { class: tone }, t)), flip(`${f.title}: on`, f.on, on => set(`/v1/flows/${f.id}`, on)))); }, l = [...v.flows].sort((a, b) => b.asks.length - a.asks.length);
      return [l.length ? h("ul", { class: "rows" }, l.map(line)) : v.others.length ? null : dim("Nothing runs by itself yet. Say above what should happen, or take a template."), copies(),
        v.others.length ? part("Set up earlier", h("ul", { class: "rows" }, v.others.map(o => {
          // Even older servers expose the one-time id in the action path.
          // A switch here used to remove the appointment irreversibly.
          const timer = o.agent && /\/routines\/(o\d+)$/.exec(o.path)?.[1];
          const visit = () => {
            act.go({ agent: o.agent });
            if (timer) act.side("details", "timer:" + timer);
          };
          const zone = awayZone(o);
          const words = [h("b", {}, o.title), h("small", {}, timer ? onceWhen(o) : zone ? o.when + " · " + zone : o.when),
            zone && o.on && Number.isFinite(o.next) ?
              h("small", {}, (o.next > Date.now() ? "Next: " : "Due: ") + moment(o.next) + " here") : null,
            o.then && o.then !== o.title ? h("small", {}, plain(o.then).slice(0, 120)) : null];
          if (timer) return h("li", {}, h("button", {class:"line", type:"button", onclick:visit},
            h("span", {class:"w"}, words), icon("next", 16)));
          const id = /^w\d+$/.test(o.key) ? o.key :
            o.switch && o.key === o.agent + ":" + o.switch.id ? o.switch.id : "";
          const label = h(o.agent ? "button" : "div", { class: "w", ...(o.agent ? { type: "button", onclick: visit } : {}) }, words);
          return h("li", {}, h("div", { class: "line" }, label,
            o.agent ? routineSwitch(o,o.agent,id,o.switch,label,afterSwitch) :
              flip(`${o.title}: on`, o.on, on => set(o.path, on))));
        }))) : null];
    }));
}
/** Text that an automation put ready, the newest first. */
const copies = () => { const box = h("div", { hidden: true }); void api("/v1/flows/copies").then(l => { if (!l.length) return; box.hidden = false; box.append(part("Ready to copy", h("ul", { class: "rows" }, l.slice(0, 4).map(c => h("li", {}, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, c.title), h("small", {}, `${moment(c.at)}: ${plain(c.text).slice(0, 90)}`)), h("button", { class: "pill quiet", type: "button", "aria-label": `Copy ${c.title}`, onclick: e => copy(c.text, e.currentTarget) }, "Copy"))))))); }, () => {}); return box; };

const RUN = { done: ["check", "Done"], failed: ["close", "Went wrong"], stopped: ["stop", "Stopped"], waiting: ["timer", "Waits"], running: ["play", "Runs now"], queued: ["timer", "Waits for its turn"] };
const lasted = ms => ms < 1500 ? "" : ms < 90_000 ? `${Math.round(ms / 1000)} seconds` : ms < 5_400_000 ? `${Math.round(ms / 60_000)} minutes` : `${Math.round(ms / 3_600_000)} hours`;
/** The steps in words, the ones inside another one a little further in. */
export const lines = l => h("ol", { class: "flowlines" }, l.map(s => h("li", { class: `in${Math.min(3, s.deep ?? s.key.replace(/\.else/g, "").split(".").length - 1)}` }, icon(DO[s.do] ?? "play", 18), h("span", { class: "w" }, h("span", {}, s.say), s.gives && !plain(s.say).includes(plain(s.gives)) ? h("small", { class: "words" }, s.gives) : null))));
function flow(r, act) {
  return page("Automation", act, LIST, live(`/v1/flows/${r.id}`, (f, again) => {
    const path = `/v1/flows/${f.id}`, [tone, t] = stands(f), on = v => tryIt(async () => { try { await post(path, { on: v }); } finally { again(); } }), tried = h("div", { class: "loads", hidden: true }), asks = f.hand?.length ? f.hand.map(a => [a.name, h("input", { "aria-label": a.label, placeholder: a.label })]) : [];
    const run = b => { b.disabled = true; void tryIt(async () => { await post(`${path}/run`, { input: Object.fromEntries(asks.map(([k, el]) => [k, el.value.trim()])) }); note(`“${f.title}” runs.`); setTimeout(again, 300); }).then(() => { b.disabled = false; }); };
    return [h("h2", { class: "title" }, f.title), h("p", { class: "gist" }, f.says), f.asks.map(a => question(a, again)),
      h("div", { class: "box" }, toggle("On", f.on, on, tone ? null : t), tone ? h("div", { class: "line" }, h("span", { class: `w ${tone}` }, t)) : null),
      asks.length ? h("form", { class: "entry", onsubmit: e => { e.preventDefault(); run(e.submitter); } }, asks.map(([, el]) => el), h("div", { class: "row wrap" }, h("button", { class: "pill main", type: "submit" }, "Run now"), buttons())) : h("div", { class: "row wrap" }, h("button", { class: "pill main", type: "button", onclick: e => run(e.currentTarget) }, "Run now"), buttons()), tried,
      f.address ? part("Its address", h("div", { class: "box" }, h("div", { class: "paste" }, h("code", {}, f.address.url), h("button", { class: "pill quiet", type: "button", onclick: e => copy(f.address.url, e.currentTarget) }, "Copy")), h("p", { class: "dim small" }, "Whoever knows this address can start it with a POST. What they send is read as data, never as an order."), f.address.secret ? h("div", { class: "fold flowsecret" }, h("details", { "data-key": "secret" }, h("summary", {}, "Secret for the signature", icon("down", 16)), h("p", { class: "dim" }, "Sign the exact text you send with HMAC SHA-256 and put the result, in hex, into the header X-Signature-256."), h("div", { class: "paste" }, h("code", {}, f.address.secret), h("button", { class: "pill quiet", type: "button", onclick: e => copy(f.address.secret, e.currentTarget) }, "Copy")))) : null,
        sure("link", "Make a new address", "The old one stops working at once. Put the new one everywhere it is used.", "Make a new one", () => tryIt(async () => { await post(`${path}/renew`); again(); })))) : null,
      part("Runs", f.log.length ? h("ul", { class: "rows" }, f.log.slice(0, 12).map(x => h("li", {}, h("button", { class: "line", type: "button", onclick: () => act.room({ kind: "flowrun", id: x.id, flow: f.id }) }, icon(RUN[x.state][0], 18), h("span", { class: "w" }, h("b", {}, x.why), h("small", { class: x.state === "failed" ? "bad" : "" }, `${RUN[x.state][1]}, ${moment(x.at)}`)), icon("next", 16))))) : dim("It hasn’t run yet.")),
      more("steps", "What it does", lines(f.says_steps)), more("reach", "What it may do", h("ul", { class: "flowreach" }, f.reach.map(x => h("li", {}, x.say, x.allowed ? null : h("small", { class: "asks" }, "asks you before the first time")))), h("p", { class: "dim small" }, "It can do nothing else. Your own rules hold here too.")),
      f.versions.length > 1 ? more("versions", "Earlier versions", h("ul", { class: "rows" }, f.versions.map(v => h("li", {}, h("div", { class: "line" }, h("span", { class: "w" }, h("b", {}, `Version ${v.n}`), h("small", {}, [moment(v.at), v.by === "you" ? "by you" : `by ${v.by}`, v.note ? `“${v.note}”` : ""].filter(Boolean).join(", "))), v.now ? icon("check", 18) : h("button", { class: "pill quiet", type: "button", "aria-label": `Bring back version ${v.n}`, onclick: () => tryIt(async () => { await post(`${path}/restore`, { n: v.n }); note(`Version ${v.n} holds again.`); again(); }) }, "Bring back")))))) : null,
      h("div", { class: "box" }, sure("bin", "Remove", "It stops, and its runs go with it. You can bring it back for a day.", "Remove", () => tryIt(async () => { await api(path, { method: "DELETE" }); gone = { id: f.id, title: f.title }; act.room(LIST); })))];
    function buttons() { return [h("button", { class: "pill", type: "button", onclick: e => { const b = e.currentTarget; b.disabled = true; void tryIt(async () => { const x = await post("/v1/flows/test", { id: f.id }); tried.hidden = false; tried.replaceChildren(tested(x)); }).then(() => { b.disabled = false; }); } }, "Test"), h("button", { class: "pill", type: "button", onclick: () => { edit(f, { id: f.id }); act.room({ kind: "flowedit" }); } }, "Change")]; }
  }));
}
/** What a test found: an example, and what each step would do with it. */
export const tested = x => h("div", { class: "box flowtest" }, h("p", {}, h("b", {}, "This is what would happen")), lines(x.steps), h("p", { class: "dim small" }, "With an example, not a real one. Nothing was changed or sent."));

function flowrun(r, act) {
  return page("Run", act, r.flow ? { kind: "flow", id: r.flow } : LIST, live(`/v1/flows/runs/${r.id}`, (x, again) => {
    const does = (what, words) => h("button", { class: "pill", type: "button", onclick: e => { e.currentTarget.disabled = true; void tryIt(() => post(`/v1/flows/runs/${x.id}/${what}`)).then(again); } }, words), busy = /^(?:queued|running|waiting)$/.test(x.state);
    const step = s => { const c = s.copy, mail = c?.where === "here" && c.to ? `mailto:${encodeURIComponent(c.to).replace(/%40/g, "@").replace(/%2C%20/g, ",")}?subject=${encodeURIComponent(c.subject ?? "")}&body=${encodeURIComponent(c.text).slice(0, 1800)}` : null, small = [s.state === "waiting" ? s.ask ? "Waits for your yes" : "Waits" : s.state === "running" ? "Runs now" : "", s.tries > 1 ? `${s.tries} tries` : "", s.end ? lasted(s.end - s.at) : ""].filter(Boolean).join(", ");
      return h("li", { class: `in${Math.min(3, s.key.replace(/\.else/g, "").split(".").length - 1)}` }, icon(DO[s.do] ?? "play", 18), h("span", { class: "w" }, h("span", {}, s.say), small ? h("small", {}, small) : null, s.error && s.state !== "done" ? h("small", { class: "bad" }, s.error) : null, s.said ? h("small", { class: "words" }, s.said) : null, c ? h("span", { class: "row wrap" }, h("button", { class: "pill quiet", type: "button", onclick: e => copy(c.text, e.currentTarget) }, "Copy"), mail ? h("a", { class: "pill quiet", href: mail }, "Open as a mail") : null) : null)); };
    return [h("h2", { class: "title" }, x.title || "Automation"), h("p", { class: "dim" }, `${x.why}, ${moment(x.at)}${x.version ? `, version ${x.version}` : ""}`), h("p", { class: x.state === "failed" ? "bad" : "" }, x.explain), x.steps.filter(s => s.ask).map(s => question(s.ask, again)),
      busy || x.state === "failed" ? h("div", { class: "row wrap" }, busy ? does("stop", "Stop") : does("retry", "Go on from there")) : null, x.steps.length ? h("div", { class: "box" }, h("ol", { class: "flowlines" }, x.steps.map(step))) : dim("No step has begun."),
      x.start ? more("start", "What started it", h("p", { class: "words" }, x.start)) : null];
  }));
}

function flowpicks(_r, act) {
  return page("Templates", act, LIST, load("/v1/flows/templates", l => rows(l.map(t => h("li", {}, h("button", { class: "line", type: "button", onclick: () => act.room({ kind: "flowpick", id: t.id }) }, h("span", { class: "w" }, h("b", {}, t.title), h("small", {}, t.what)), icon("next", 16)))))));
}
/** One of them with its few places to fill in. After that it is an automation like any other, to look at and to save. */
function flowpick(r, act) {
  return page("Template", act, { kind: "flowpicks" }, load("/v1/flows/templates", l => { const t = l.find(x => x.id === r.id); return !t ? dim("This one is gone.") : load("/v1/flows/parts", p => {
    const from = { agent: p.agents, app: p.apps, page: p.pages }, NONE = { agent: "A helper for this once", app: "Pick one", page: "Any of them" }, WORD = { agent: "agent", app: "small app", page: "page with entries" }, bad = h("p", { class: "bad", role: "alert", hidden: true }), short = t.needs.find(n => from[n.kind] && !n.free && !from[n.kind].length);
    const fields = t.needs.map(n => [n.key, n, from[n.kind] ? h("select", { "aria-label": n.label }, [...(n.free || from[n.kind].length !== 1 ? [["", n.free ? NONE[n.kind] : "Pick one"]] : []), ...from[n.kind].map(x => [x.id, x.name])].map(([v, w]) => h("option", { value: v }, w))) : n.kind === "text" && (n.start ?? "").length > 50 ? h("textarea", { rows: 3, value: n.start ?? "" }) : h("input", { value: n.start ?? "", type: n.kind === "address" ? "url" : "text", spellcheck: n.kind === "text" ? "true" : "false" })]);
    const next = async e => { e.preventDefault(); bad.hidden = true; try { edit(await post("/v1/flows/template", { id: t.id, with: Object.fromEntries(fields.map(([k, , el]) => [k, el.value.trim()]).filter(([, v]) => v)) }), { note: t.title }); act.room({ kind: "flowedit" }); } catch (x) { bad.textContent = x.message; bad.hidden = false; } };
    return [h("h2", { class: "title" }, t.title), h("p", { class: "gist" }, t.what), short ? dim(`This needs ${short.kind === "agent" ? "an" : "a"} ${WORD[short.kind]}, and there is none yet. ${short.kind === "app" ? "Say “make me an app for…”" : short.kind === "agent" ? "Say “make me an agent that…”" : "Ask for a page that keeps what people enter"} and come back.`) : h("form", { class: "entry", onsubmit: next }, fields.map(([, n, el]) => h("label", {}, h("span", {}, n.label), el, n.kind === "time" ? h("small", { class: "dim" }, "Like: every weekday at 7:30, every Monday at 9, every 2 hours") : null)), bad, h("button", { class: "pill main", type: "submit" }, "Next"))];
  }); }));
}
export const FLOWS = { flows, flow, flowrun, flowpicks, flowpick, flowedit: (r, act) => editor(r, act, LIST) };
