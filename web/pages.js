// What the pages behind the front page do: they draw their birds and their land, find a question, and keep the address of whoever sent somebody.
import { bird } from "./flock.js";
import { carry } from "./way.js";

const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)];
/** The page's rules allow no style inside markup, so the one the birds bring along goes; site.css has it. */
const draw = svg => { const t = document.createElement("template"); t.innerHTML = svg.replace(/ style="[^"]*"/g, ""); return t.content.firstElementChild; };
for (const x of $$("i.bird[data-bird]")) { const [shape, kin] = x.dataset.bird.split(" "); x.append(draw(bird(shape, kin))); }
const scenes = $$(".scene[data-land]");
if (scenes.length) import("./land.js").then(({ land, DAY, NIGHT }) => {
  const GOLD = { ...DAY, fields: ["#E9D95C", "#C9CF56", "#9DBB52", "#FBD368", "#F8B73E", "#F7A98F", "#D9A4D8", "#FCDDA6", "#A9C79A", "#EE8450"], river: "#5DB0E8", shine: "#FFE3A8", road: "#FFF1D2", hedge: "#FFF6E3", tree: "#4C8A46", treeHi: "#8DB04E" };
  const near = new IntersectionObserver(l => l.forEach(e => { if (!e.isIntersecting) return; near.unobserve(e.target); const i = new Image(); i.className = "land"; i.alt = ""; i.draggable = false; i.src = URL.createObjectURL(new Blob([land(1800, 1200, { seed: Number(e.target.dataset.seed ?? 5), cell: 200, houses: 5, id: `s${e.target.dataset.seed}`, ...(document.documentElement.dataset.light === "dim" ? { P: NIGHT } : e.target.dataset.land === "gold" ? { P: GOLD } : {}) })], { type: "image/svg+xml" })); e.target.prepend(i); }), { rootMargin: "700px" }); for (const s of scenes) near.observe(s);
});

// ---------- find a question ----------
const seek = $("#seek");
if (seek) {
  const say = $("#seek-say"), topics = $$(".topic"), all = $$(".qa").map(x => ({ x, text: x.textContent.toLowerCase().replace(/[’']/g, ""), title: $("h3", x).textContent.toLowerCase() })), LITTLE = new Set("a an the is it do does can i my to of in on for and or what how where when why which with you your me be are was will if that this there".split(" "));
  const look = () => {
    const words = seek.value.toLowerCase().replace(/[’']/g, "").split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1 && !LITTLE.has(w)).map(w => w.length > 4 ? w.replace(/(?:ing|ed|es|s)$/, "") : w); let n = 0;
    for (const q of all) { const hit = !words.length || words.every(w => q.text.includes(w)); q.x.hidden = !hit; if (hit) n++; } for (const t of topics) t.hidden = !t.querySelector(".qa:not([hidden])");
    say.textContent = !words.length ? "" : n ? `${n} ${n === 1 ? "answer" : "answers"}` : "Nothing about that here. Try one other word.";
  };
  seek.addEventListener("input", look); seek.form?.addEventListener("submit", e => { e.preventDefault(); look(); }); if (seek.value) look();
  // An address of one question shows it, also when a search had put it away.
  const open = () => { const t = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t?.closest("[hidden]")) { seek.value = ""; look(); t.scrollIntoView(); } }; addEventListener("hashchange", open);
}
carry();
