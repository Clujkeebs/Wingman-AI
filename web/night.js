import { api } from "./api.js";
import { h } from "./dom.js";
import { dim, load, page, THINGS, toggle, tryIt } from "./page.js";

const button = (label, run, main = false) => h("button", { class: main ? "pill main" : "pill", type: "button", onclick: async e => {
  const b = e.currentTarget; b.disabled = true; await tryIt(run); b.disabled = false;
} }, label);
const box = (...children) => h("div", { class: "box" }, ...children);
const line = (...children) => h("div", { class: "row wrap" }, ...children);

function report(r, again) {
  return [h("h3", {}, "While you slept"), box(h("p", {}, r.say), dim(r.usage.rounds + " rounds · " + r.usage.tokens + " tokens")),
    r.waits.map(w => box(h("b", {}, w.name), h("p", {}, w.text), w.more.map(t => dim(t)),
      w.id ? line(...[true, false].map(ok => button(ok ? "Yes" : "No", async () => { await api("/v1/confirm", { body: { id: w.id, ok } }); await again(); }))) : dim("Answer in the conversation."))),
    r.done.map(x => box(h("b", {}, x.what), h("p", {}, x.said), dim(x.proof), x.files.map(f => dim(f.name)))),
    r.missed.map(x => box(h("b", {}, x.what), dim(x.why))),
    r.devices.map(x => box(h("b", {}, x.name), x.did.map(t => dim(t))))];
}

export function night(_r, act) {
  return page("Tonight", act, THINGS, load("/v1/night", (d, again) => {
    const send = async (path, body = {}, method = "POST") => { await api("/v1/night" + path, { method, body }); await again(); };
    const job = h("textarea", { rows: 2, maxlength: 600, placeholder: "What should be ready in the morning?", "aria-label": "Work for tonight" });
    const from = h("input", { type: "time", value: d.hours.from }), to = h("input", { type: "time", value: d.hours.to }), share = h("input", { type: "number", min: 5, max: 100, value: d.share });
    return [
      dim(d.paused ? "Wingman is paused." : d.on ? "The night shift is running." : "Your server can work while your device sleeps."),
      h("div", { class: "entry flowmake" }, job, line(button("Add to tonight", () => send("", { what: job.value.trim() }), true),
        d.on ? button("End shift", () => send("/end")) : d.items.length ? button("Start now", () => send("/start")) : null, button("Refresh", again))),
      d.items.map(x => box(h("b", {}, x.what), dim([x.name, x.place, x.hold || x.step || x.state].filter(Boolean).join(" · ")),
        x.state === "listed" ? button("Leave out", () => send("/" + x.id, undefined, "DELETE")) : null)),
      d.offers.map(x => box(h("b", {}, x.what), dim(x.quote), line(button("Add", () => send("/offers/" + x.id, { ok: true })), button("Skip", () => send("/offers/" + x.id, { ok: false }))))),
      h("h3", {}, "Hours and limits"),
      dim("Plan share is a percentage of reported subscription usage. It cannot cap an API bill. With a partial share and unknown usage, paid key jobs wait."),
      box(line(h("label", {}, "Start ", from), h("label", {}, "End ", to), h("label", {}, "Plan share (%) ", share)),
        button("Save hours and limit", () => send("/settings", { from: from.value, to: to.value, share: Number(share.value) }))),
      d.computers.map(c => box(toggle("Keep " + c.name + " awake while plugged in", c.allowed, on => tryIt(async () => { try { await send("/settings", { awake: { door: c.door, on } }); } catch (e) { await again(); throw e; } }), c.awake ? "Staying awake" : !c.here ? "Offline" : !c.can ? "Update needed" : "Connected"))),
      d.last ? load("/v1/night/report", report) : null];
  }));
}
