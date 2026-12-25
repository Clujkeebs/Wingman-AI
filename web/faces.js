// Everyone you can talk to has one mark. Wingman has its two wings on the blue disc, every agent is a bird of the flock (flock.js), standing
// free. The brain says which bird. An older brain doesn't, and then one is picked here from the agent's name and job, once, and kept.
import { art, h, s } from "./dom.js";
import { bird, COLOURS, KINS, SHAPES } from "./flock.js";

export { COLOURS, KINS, SHAPES };
export const WING = { art: "wings", kin: "wing" };
export const NAMES = { pip: "Songbird", owl: "Owl", duck: "Duck", flamingo: "Flamingo", toucan: "Toucan", penguin: "Penguin", pelican: "Pelican", cockatoo: "Cockatoo", kiwi: "Kiwi", woodpecker: "Woodpecker", cobalt: "Blue", tangerine: "Orange", raspberry: "Red", leaf: "Green", violet: "Violet", sun: "Yellow", lagoon: "Teal", brick: "Brown" };
for (const s of SHAPES) NAMES[s] ??= (s[0].toUpperCase()+s.slice(1)).replace(/([a-z])([A-Z])/g,"$1 $2");
const wing = (x, y, rise, top, tip, tipY, fall, base, heel) => `M${x} ${y}C${x} ${rise} ${x + (tip - x) * .27} ${top} ${tip} ${tipY}C${tip} ${fall} ${x + (tip - x) * .72} ${base} ${heel} ${base}Z`;
const BIG = wing(15.6, 54.3, 33.7, 21.6, 82.7, 21.6, 43.9, 54.3, 39.7), SMALL = wing(34.5, 79.2, 63.7, 57.7, 82.7, 57.7, 71.5, 79.2, 50.9);
const wings = () => s("svg", { viewBox: "0 0 100 100" }, s("circle", { cx: 50, cy: 50, r: 50, fill: "#2742D0" }), s("path", { class: "wing", d: BIG, fill: "#fff" }), s("path", { class: "wing2", d: SMALL, fill: "#9DB1FF" }));

const JOBS = [["pelican", "raspberry", "mail inbox repl message answer support"], ["flamingo", "lagoon", "trip travel flight train hotel holiday"], ["owl", "violet", "price watch monitor track find look news search research deal"], ["penguin", "cobalt", "book invoice receipt money tax subscription pay"], ["duck", "sun", "morning calendar weather day remind"], ["cockatoo", "tangerine", "write post social note list plan report study school"], ["toucan", "leaf", "shop store page site landing design"]];
function pick(a) {
  if (a.kind === "code") return ["woodpecker", "tangerine"]; const w = `${a.name} ${a.role ?? ""}`.toLowerCase(), job = JOBS.find(j => j[2].split(" ").some(x => w.includes(x)));
  return job ?? [["pip", "kiwi", "duck", "toucan"], KINS].map(l => l[[...a.name].reduce((n, c) => n + c.codePointAt(0), 0) % l.length]);
}
let kept = {}; try { kept = JSON.parse(localStorage.getItem("birds") ?? "{}"); localStorage.removeItem("faces"); } catch { /* then they are picked anew */ }
/** What was chosen here, for a brain that can't keep it yet. */
export function keep(slug, b) { kept[slug] = b; try { localStorage.setItem("birds", JSON.stringify(kept)); } catch { /* private window */ } return b; }
export function faceOf(a, all = []) {
  if (!a || a.own) return WING; if (a.bird?.shape) return a.bird; if (kept[a.slug]) return kept[a.slug];
  const [shape, wish] = pick(a), taken = new Set(all.map(x => (x.bird ?? kept[x.slug])?.kin).filter(Boolean)); return keep(a.slug, { shape, kin: !taken.has(wish) ? wish : KINS.find(k => !taken.has(k)) ?? wish });
}
/** still, working, asks, news or resting. */
export const stateOf = a => a.status === "waiting" ? "asks" : a.status === "working" ? "working" : a.status === "paused" ? "resting" : a.unseen > 0 ? "news" : "still";

/** `dot: false` where the dot has its place elsewhere, as at the end of a line in the list. */
export function mark(face, { size = 40, state = "still", dot = true } = {}) {
  return h("span", { class: `mark is-${state}`, "data-shape": face.shape ?? "wings", "data-kin": face.kin, style: { "--size": `${size}px` }, "aria-hidden": "true" },
    face.art === "wings" ? wings() : art(bird(face.shape, face.kin, { rest: state === "resting" })), dot && (state === "asks" || state === "news") ? h("i", { class: `dot${state === "asks" ? " wants" : ""}` }) : null);
}
export const face = (a, all, o = {}) => mark(faceOf(a, all), { state: stateOf(a), ...o });
/** Two of a group, one a little behind the other. */
export const pair = (g, all, { size = 40, max = 2, state = "still" } = {}) => h("span", { class: "flock", style: { "--size": `${size}px` }, "aria-hidden": "true" }, g.members.map(m => all.find(a => a.slug === m)).filter(Boolean).slice(0, max).map(a => face(a, all, { size, dot: false, state: state === "resting" || a.status === "paused" ? "resting" : "still" })));
/** Birds that sit on the edge of whatever they are put in. */
export const perch = (l, size = 64) => h("div", { class: "perch", "aria-hidden": "true" }, l.map(([shape, kin]) => mark({ shape, kin }, { size })));
