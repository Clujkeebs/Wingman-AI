// Everyone you can talk to has one mark: the drawings and colours of the app (ios/Wingman/App/Marks.swift), drawn here as SVG.
// Agents are round, things being built are rounded squares. A face is picked once, from what the agent does, and kept.
import { h, s } from "./dom.js";

export const KINS = ["marigold", "rose", "sky", "mint", "coral", "lilac"];
const B = a => ["#000", a], W = a => ["#fff", a];
const TONES = { wings: [["#9DB1FF", 1], W(1), W(1)], eye: [B(.16), W(.82), B(.8)], fold: [B(.1), W(.72), B(.74)], horizon: [B(.34), W(.94), W(.42)], awning: [B(.55), W(.92), B(.76)], tiles: [B(.72), W(.7), B(.22)], stripes: [B(.62), W(.74), B(.14)], petals: [B(.18), W(.86), B(.7)] };
const wing = (x, y, rise, top, tip, tipY, fall, base, heel) => `M${x} ${y}C${x} ${rise} ${x + (tip - x) * .27} ${top} ${tip} ${tipY}C${tip} ${fall} ${x + (tip - x) * .72} ${base} ${heel} ${base}Z`;
const scallop = (x, w, y) => `M${x} 0H${x + w}V${y - w / 2}A${w / 2} ${w / 2} 0 0 1 ${x} ${y - w / 2}Z`;
export const BIG = wing(15.6, 54.3, 33.7, 21.6, 82.7, 21.6, 43.9, 54.3, 39.7), SMALL = wing(34.5, 79.2, 63.7, 57.7, 82.7, 57.7, 71.5, 79.2, 50.9);

function drawing(art) {
  const [d, l, a] = TONES[art], f = t => ({ fill: t[0], "fill-opacity": t[1] }), p = (path, t) => s("path", { d: path, ...f(t) }), c = (x, y, r, t) => s("circle", { cx: x, cy: y, r, ...f(t) }), b = (x, y, w, hh, t, rx) => s("rect", { x, y, width: w, height: hh, rx, ...f(t) });
  switch (art) {
    case "wings": return [p(BIG, l), p(SMALL, d)];
    case "eye": return [c(50, 50, 36, d), c(50, 50, 24, l), c(57, 43, 12, a)];
    case "fold": return [p("M0 0H100V20L50 62L0 20Z", l), p("M0 100V20L50 62L100 20V100Z", d), c(50, 58, 11, a)];
    case "horizon": return [p("M22 58A28 28 0 0 1 78 58Z", l), b(0, 58, 100, 42, d), b(0, 70, 100, 7, a), b(0, 86, 100, 6, a)];
    case "awning": return [...[0, 1, 2, 3, 4].map(i => p(scallop(i * 20, 20, 58), i % 2 ? d : l)), b(38, 68, 24, 40, a, 3)];
    case "tiles": return [p("M0 0H50A50 50 0 0 1 0 50Z", d), p("M100 0V50A50 50 0 0 1 50 0Z", l), p("M100 100H50A50 50 0 0 1 100 50Z", a), p("M0 100V50A50 50 0 0 1 50 100Z", l)];
    case "stripes": return [b(18, 26, 64, 13, d, 6.5), b(18, 45, 44, 13, l, 6.5), b(18, 64, 56, 13, d, 6.5)];
    default: return [...[0, 90, 180, 270].map(t => s("ellipse", { cx: 50, cy: 30, rx: 14, ry: 22, transform: `rotate(${t} 50 50)`, ...f(l) })), c(50, 50, 13, a)];
  }
}

function artOf(name, job, code) {
  const w = `${name} ${job}`.toLowerCase(), has = l => l.some(x => w.includes(x));
  if (code) return has(["shop", "store", "page", "site", "landing"]) ? "awning" : "tiles";
  if (has(["mail", "inbox", "repl", "message", "invoice", "answer"])) return "fold";
  if (has(["trip", "travel", "flight", "train", "hotel", "calendar", "weather", "morning"])) return "horizon";
  if (has(["price", "watch", "monitor", "track", "find", "look", "news", "search", "research", "deal"])) return "eye";
  if (has(["write", "note", "list", "plan", "report", "study", "school", "post"])) return "stripes";
  return ["petals", "stripes", "tiles", "horizon"][[...name].reduce((n, c) => n + c.codePointAt(0), 0) % 4];
}
const WISH = { eye: 0, fold: 1, horizon: 2, awning: 3, tiles: 4, wings: 4, stripes: 5, petals: 5 };
let kept = {}; try { kept = JSON.parse(localStorage.getItem("faces") ?? "{}"); } catch { /* then they are picked anew */ }
export function faceOf(a, all = []) {
  if (!a || a.own) return { art: "wings", kin: "wing" };
  if (kept[a.slug]) return kept[a.slug];
  const art = artOf(a.name, a.role ?? "", a.kind === "code"), taken = new Set(all.map(x => kept[x.slug]?.kin).filter(Boolean)), wish = KINS[WISH[art]];
  kept[a.slug] = { art, kin: !taken.has(wish) ? wish : KINS.find(k => !taken.has(k)) ?? wish }; try { localStorage.setItem("faces", JSON.stringify(kept)); } catch { /* private window */ }
  return kept[a.slug];
}
/** still, working, asks, news or resting. */
export const stateOf = a => a.status === "waiting" ? "asks" : a.status === "working" ? "working" : a.status === "paused" ? "resting" : a.unseen > 0 ? "news" : "still";

export function mark(face, { size = 40, state = "still", square = false } = {}) {
  return h("span", { class: `mark is-${state}${square ? " square" : ""}`, "data-kin": face.kin, style: { "--size": `${size}px` }, "aria-hidden": "true" },
    h("span", { class: "face" }, s("svg", { viewBox: "0 0 100 100" }, drawing(face.art))),
    state === "working" ? s("svg", { viewBox: "0 0 100 100", class: "ring" }, square ? s("rect", { x: 3, y: 3, width: 94, height: 94, rx: 31, class: "track" }) : s("circle", { cx: 50, cy: 50, r: 47, class: "track" }), square ? s("rect", { x: 3, y: 3, width: 94, height: 94, rx: 31, pathLength: 100, class: "turn" }) : s("circle", { cx: 50, cy: 50, r: 47, pathLength: 100, class: "turn" })) : null,
    state === "asks" ? h("span", { class: "badge asks-you" }, "?") : state === "news" ? h("span", { class: "badge has-news" }) : null);
}
/** The same drawing, large and quiet, low in the corner of the room. */
export const roomArt = art => h("div", { class: `roomart ${art}`, "aria-hidden": "true" }, art === "awning" ? s("svg", { viewBox: "0 0 440 46", preserveAspectRatio: "none" }, Array.from({ length: 11 }, (_, i) => s("path", { d: scallop(i * 40, 40.5, 46), class: i % 2 ? "b" : "a" }))) : s("svg", { viewBox: "0 0 100 100" }, drawing(art)));
export const face = (a, all, o = {}) => mark(faceOf(a, all), { square: a.kind === "code", state: stateOf(a), ...o });
