// What every page beside the talk is made of: a title with a way back, soft cards with lines, and something to look at while it loads.
import { api, have } from "./api.js";
import { anew, h, icon } from "./dom.js";
import { note } from "./talk.js";

/** `back`: the page before this one, or a function that leads there. */
export const page = (title, act, back, ...kids) => h("section", { class: "page", "aria-label": title }, h("header", {}, back ? h("button", { class: "round", type: "button", "aria-label": "Back", onclick: () => typeof back === "function" ? back() : act.room(back) }, icon("back", 20)) : null, h("h1", {}, title), h("button", { class: "round shut", type: "button", "aria-label": "Close", onclick: () => act.shutSide() }, icon("close", 18))), h("div", { class: "inside" }, kids));
export const dim = t => h("p", { class: "dim" }, t), rows = (...l) => h("ul", { class: "rows" }, l.flat().filter(Boolean)), row = (ic, title, side, go) => h("li", {}, h(go ? "button" : "div", { class: "line", ...(go ? { type: "button", onclick: go } : {}) }, ic ? icon(ic) : null, h("b", {}, title), side ? h("span", { class: "side" }, side) : null, go ? icon("next", 16) : null));
export const THINGS = { kind: "things" }, SETTINGS = { kind: "settings" };
/** Asks, and says in the page itself when that failed, with a way to try again. `again()` on it asks once more, and only the newest answer counts. */
export function load(path, draw, box = h("div", { class: "loads" }, h("i", { class: "spin" }))) {
  let n = 0; const go = box.again = () => { const mine = ++n; return api(path).then(d => { if (mine === n) anew(box, ...[draw(d, go)].flat(9).filter(Boolean)); }, e => { if (mine === n) anew(box, dim(e.message), h("button", { class: "pill", type: "button", onclick: go }, "Try again")); }); }; void go(); return box;
}
export const tryIt = async f => { try { return await f(); } catch (e) { note(e.message); } };
export const toggle = (label, on, set, about) => h("label", { class: "line toggle" }, h("span", { class: "w" }, h("b", {}, label), about ? h("small", {}, about) : null), h("input", { type: "checkbox", role: "switch", checked: on, onchange: e => set(e.target.checked) }));
/** A part of a panel: its title, and a soft card with what is in it. */
export const part = (title, ...kids) => h("section", { class: "part" }, title ? h("h2", {}, title) : null, kids);
let choices = 0;
/** Two or three words to choose between, the arrow keys go from one to the next. */
export const segment = (label, l, now, set) => { const name = `s${choices++}`; return h("div", { class: "segment", role: "radiogroup", "aria-label": label }, l.map(([v, t]) => h("label", {}, h("input", { type: "radio", name, checked: v === now, onchange: () => set(v) }), h("span", {}, t)))); };
/** How far something is, as a thin line. */
export const meter = (done, all, label) => h("div", { class: "meter", role: "img", "aria-label": label ?? `${done} of ${all}` }, h("i", { style: { width: `${Math.round(100 * Math.min(1, all ? done / all : 0))}%` } }));
/** A part that is there only when the brain knows it. It is taken away again when it turns out that it doesn't. */
export function maybe(path, el) { void have(path).then(there => { if (!there) el.remove(); }); return el; }
/** An iPhone or iPad: what an agent built for it can be put on it from here. */
export const IOS = /iP(?:hone|ad|od)/.test(navigator.userAgent) || /Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1;
export const installer = f => !f?.install ? null : IOS && /^sidestore:\/\//.test(f.install) ? h("a", { class: "pill quiet", href: f.install }, "Install") : null;
