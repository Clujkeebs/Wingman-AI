// What an answer brings besides words, drawn by this page from a small description: pick, tick, compare, read off, copy, open.
import { api, S } from "./api.js";
import { h, icon, link, plain, rich, s, size, table } from "./dom.js";
import { face } from "./faces.js";
import { installer, IOS } from "./page.js";

let act = { say: () => {}, open: () => {}, note: () => {} };
/** What a card may ask of the page: say something, open a room, tell them something. */
export const cardsDo = a => { act = a; };
const picture = u => h("img", { src: `/v1/picture?u=${encodeURIComponent(u)}`, alt: "", loading: "lazy", onerror: e => e.target.remove() });
const head = c => c.title ? h("h3", {}, c.title) : null, big = n => Math.abs(n) >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 0 }) : String(Math.round(n * 100) / 100);
export const copy = (text, b) => navigator.clipboard.writeText(text).then(() => { const was = b.textContent; b.textContent = "Copied"; setTimeout(() => { b.textContent = was; }, 1500); }, () => act.note("This browser didn't let me copy it."));

const KINDS = {
  choices(c, st, keep, to) {
    const row = (it, i) => { const on = st.picked === i; return h("li", { class: on ? "on" : "" }, h("button", { type: "button", onclick: () => { keep({ picked: i }); to(c.button ? `${c.button}: ${it.title}` : it.title); } }, it.picture ? picture(it.picture) : null, h("span", { class: "w" }, h("b", {}, it.title), it.note ? h("small", {}, it.note) : null), it.value ? h("span", { class: "v" }, it.value) : null, on ? icon("check", 18) : null), it.link ? h("a", { class: "round", href: it.link, target: "_blank", rel: "noopener noreferrer", "aria-label": `Open ${it.title}` }, icon("link", 18)) : null); };
    return [head(c), h("ul", { class: "choices" }, c.items.map(row))];
  },
  checklist(c, st, keep) {
    const on = new Set(st.ticked ?? []);
    return [head(c), h("ul", { class: "ticks" }, c.items.map((t, i) => h("li", {}, h("label", {}, h("input", { type: "checkbox", checked: on.has(i), onchange: e => { e.target.checked ? on.add(i) : on.delete(i); keep({ ticked: [...on] }); } }), h("span", {}, t)))))];
  },
  table: c => [head(c), table(c.columns, c.rows)],
  facts: c => [head(c), h("dl", { class: "facts" }, c.items.map(f => h("div", {}, h("dd", {}, f.value, f.trend && f.trend !== "flat" ? h("span", { class: `trend ${f.trend}` }, f.trend === "up" ? " ↑" : " ↓") : null), h("dt", {}, f.label), f.note ? h("small", {}, f.note) : null)))],
  chart: c => [head(c), chart(c)],
  text: c => [h("div", { class: "written" }, h("div", { class: "row" }, h("h3", {}, c.title || "Written for you"), h("button", { class: "pill quiet", type: "button", onclick: e => copy(c.text, e.currentTarget) }, "Copy")), h("div", { class: "words" }, c.text))],
  file(c) { const f = h("div", { class: "file" }, icon("file"), h("span", { class: "w" }, h("b", {}, "A file"))); api("/v1/files").then(l => { const x = l.find(y => y.id === c.id); f.replaceChildren(icon("file"), h("span", { class: "w" }, h("b", {}, x?.name ?? "That file is gone"), x ? h("small", {}, x.install && !IOS ? "Open this on your iPad to install it" : size(x.size)) : null), ...(x ? [installer(x) ?? "", h("a", { class: "pill quiet", href: `/v1/files/${x.id}`, download: x.name }, "Save")] : [])); }, () => {}); return [f]; },
  mini(c) { const m = S.minis.find(x => x.slug === c.slug); return [h("button", { class: "mini", type: "button", onclick: () => act.open({ kind: "mini", slug: c.slug }) }, h("b", {}, m?.title ?? "Your small app"), m?.totals?.[0] ? h("span", { class: "n" }, total(m.totals[0], m.currency)) : null, m?.totals?.[0] ? h("small", {}, m.totals[0].label) : h("small", {}, "Open it"))]; },
  mail: () => [h("button", { class: "pill", type: "button", onclick: () => act.open({ kind: "mail" }) }, "Open the reply")],
  voices: c => [head(c), h("div", { class: "voices" }, c.items.map((v, i) => h("details", { open: i === 0 }, h("summary", {}, v.name), v.why ? h("p", { class: "dim" }, v.why) : rich(v.text))))],
  try: c => [h("ul", { class: "tries" }, c.items.map(t => h("li", {}, h("button", { type: "button", onclick: () => act.say(t.say, true) }, t.say), h("small", {}, t.what))))],
  looks(c) {
    const box = h("div", { class: "looks" }, h("p", { class: "dim" }, "Three versions are on their way."));
    const draw = () => api(`/v1/looks/${c.id}`).then(l => {
      box.replaceChildren(...l.items.map((x, i) => h("a", { class: `look ${x.state}`, href: x.page && x.state !== "making" ? new URL(x.page).pathname : undefined, target: "_blank", rel: "noopener" }, x.state === "making" ? h("span", { class: "shot" }, h("i", { class: "spin" })) : h("img", { class: "shot", src: `/v1/looks/${c.id}/${i}`, alt: "" }), h("b", {}, x.name))));
      if (l.items.some(x => x.state === "making")) setTimeout(() => { if (box.isConnected) draw(); }, 4000);
    }, () => box.replaceChildren(h("p", { class: "dim" }, "Those designs are gone.")));
    draw(); return [box];
  },
  agent(c) {
    const a = S.home?.agents.find(x => x.slug === c.slug); if (!a) return [h("p", { class: "dim" }, "That agent is gone.")];
    return [h("button", { class: "who", type: "button", onclick: () => act.open({ agent: a.slug }) }, face(a, S.home.agents, { size: 38 }), h("span", { class: "w" }, h("b", {}, a.name), h("small", {}, a.status === "working" ? plain(a.step) || "Getting started" : plain(a.last?.text) || "Ready")), icon("next", 18))];
  },
  /** What could be taken from a post. All of it is ticked, they leave out what they don't want. */
  tips(c) {
    const box = h("div", { class: "tipsbox" }), who = c.to ? S.home?.agents.find(a => a.slug === c.to)?.name : "", on = new Set(c.tips.map(t => t.n)), head2 = h("p", { class: "from2" }, icon("bulb", 18), h("b", {}, `From ${c.from}`), who ? h("small", {}, `for ${who}`) : null);
    const kept = l => box.replaceChildren(head2, l.length ? h("ul", { class: "tipped" }, c.tips.filter(t => l.includes(t.n)).map(t => h("li", {}, icon("check", 17), h("span", {}, t.rule)))) : h("p", { class: "dim" }, "You kept none of it."));
    const go = h("button", { class: "pill main", type: "button" }, "Keep these"), no = h("button", { class: "pill", type: "button" }, "None of it"), send = async keep => { go.disabled = no.disabled = true; try { const r = await api(`/v1/learn/${c.id}`, { body: { keep } }); kept(r.kept ?? (keep === "all" ? c.tips.map(t => t.n) : keep)); act.note(r.say); } catch (e) { act.note(e.message); go.disabled = !on.size; no.disabled = false; } };
    go.onclick = () => send(on.size === c.tips.length ? "all" : [...on]); no.onclick = () => send([]);
    box.append(head2, h("ul", { class: "ticks" }, c.tips.map(t => h("li", {}, h("label", {}, h("input", { type: "checkbox", checked: true, onchange: e => { e.target.checked ? on.add(t.n) : on.delete(t.n); go.disabled = !on.size; } }), h("span", { class: "w" }, h("span", {}, t.rule), t.why ? h("small", {}, t.why) : null))))), h("div", { class: "row" }, go, no));
    void api(`/v1/learn/${c.id}`).then(o => { if (o.kept) kept(o.kept); }, () => {}); return [box];
  },
  /** The morning table: who did what, and what needs them. */
  crew: c => [head(c), h("div", { class: "crewbox" }, h("div", { class: "crewhead", "aria-hidden": "true" }, h("span", {}, "Agent"), h("span", {}, "What it did"), h("span", {}, "Needs you")), h("ul", {}, (c.rows ?? []).map(r => {
    const a = S.home?.agents.find(x => x.slug === r.slug), who = [face(a ?? { slug: r.slug, name: r.slug }, S.home?.agents, { size: 28, state: "still" }), h("b", {}, a?.name ?? "Someone who left")];
    return h("li", {}, a ? h("button", { class: "name", type: "button", onclick: () => act.open({ agent: a.slug }) }, who) : h("span", { class: "name" }, who), h("span", { class: "did" }, plain(r.did)), h("span", { class: `needs${r.needs ? " asks" : ""}` }, r.needs ? plain(r.needs) : "Nothing")); })))],
  photos: c => [h("p", { class: "dim" }, `${c.count === 1 ? "That photo is" : `Those ${c.count} photos are`} on your iPad, and stay there. Look at ${c.count === 1 ? "it" : "them"} in Wingman on the iPad.`)],
};
export const total = (t, cur) => t.type === "money" ? new Intl.NumberFormat(undefined, { style: "currency", currency: cur || "USD" }).format(t.value) : t.value.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** `to`: whom a pick is said to. */
export function card(c, to = t => act.say(t)) {
  const make = KINDS[c.card.kind]; if (!make) return null; let st = c.state ?? {};
  const keep = more => { st = c.state = { ...st, ...more }; api(`/v1/cards/${c.id}`, { body: st }).catch(() => {}); if (more.picked !== undefined) { const el = document.querySelector(`[data-card="${c.id}"]`); el?.querySelectorAll(".choices li").forEach((li, i) => li.classList.toggle("on", i === more.picked)); } };
  return h("section", { class: `card ${c.card.kind}`, "data-card": c.id }, make(c.card, st, keep, to));
}

/** Lines or bars with one scale. Every point says its number when the pointer is near, and a screen reader gets the list. */
export function chart(c) {
  const small = c.small || innerWidth < 560, W = small ? 350 : 600, H = small ? 190 : 220, L = 8, R = 52, T = 14, Bm = 26, names = c.series[0].points.map(p => p[0]), all = c.series.flatMap(x => x.points.map(p => p[1])), unit = c.unit ?? "", said = n => /^[$€£¥]$/.test(unit) ? `${unit}${big(n)}` : `${big(n)}${unit ? ` ${unit}` : ""}`;
  let lo = Math.min(...all), hi = Math.max(...all); if (c.type === "bar" || lo > 0 && lo < hi * .25) lo = Math.min(0, lo); if (lo === hi) { hi += 1; lo -= lo ? 1 : 0; }
  const step = nice((hi - lo) / 3), from = Math.floor(lo / step) * step, to = Math.ceil(hi / step) * step, y = v => T + (H - T - Bm) * (1 - (v - from) / (to - from || 1)), n = names.length, x = i => c.type === "bar" ? L + (W - L - R) * (i + .5) / n : L + (W - L - R) * (n < 2 ? .5 : i / (n - 1));
  const grid = []; for (let v = from; v <= to + step / 2; v += step) grid.push(s("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }), s("text", { x: W - R + 8, y: y(v) + 4, class: "tick" }, document.createTextNode(big(v))));
  const every = Math.ceil(n / 6), below = names.flatMap((t, i) => i % every === 0 && (i + every <= n || i === n - 1 || n - 1 - i >= every / 2) ? [s("text", { x: Math.min(Math.max(x(i), 21), W - R - 8), y: H - 6, class: "tick mid" }, document.createTextNode(t))] : []);
  const w = Math.min(34, (W - L - R) / n / c.series.length - 3), marks = c.type === "bar" ? c.series.flatMap((r, k) => r.points.map((p, i) => s("rect", { x: x(i) + (k - c.series.length / 2) * (w + 2) + 1, y: Math.min(y(p[1]), y(0)), width: Math.max(2, w), height: Math.max(1, Math.abs(y(p[1]) - y(0))), rx: 4, class: `s${k}` }))) : c.series.map((r, k) => s("polyline", { points: r.points.map((p, i) => `${x(i)},${y(p[1])}`).join(" "), class: `s${k}` }));
  const last = c.series[0].points.at(-1), now = h("p", { class: "now" }, h("b", {}, said(last[1])), h("small", {}, last[0])), hair = s("line", { y1: T, y2: H - Bm, class: "hair", visibility: "hidden" }), dots = c.series.map((_, k) => s("circle", { r: 5, class: `dot s${k}`, visibility: "hidden" }));
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: c.type, role: "img", "aria-label": `${c.title ?? "Chart"}: ${c.series.map(r => `${r.name ? `${r.name}, ` : ""}from ${said(r.points[0][1])} in ${r.points[0][0]} to ${said(r.points.at(-1)[1])} in ${r.points.at(-1)[0]}`).join("; ")}` }, grid, below, marks, hair, dots);
  const show = i => { now.replaceChildren(h("b", {}, c.series.map(r => said(r.points[i]?.[1] ?? 0)).join(" · ")), h("small", {}, names[i])); hair.setAttribute("x1", x(i)); hair.setAttribute("x2", x(i)); hair.setAttribute("visibility", c.type === "bar" ? "hidden" : "visible"); dots.forEach((d, k) => { const p = c.series[k].points[i]; if (!p) return; d.setAttribute("cx", x(i)); d.setAttribute("cy", y(p[1])); d.setAttribute("visibility", c.type === "bar" ? "hidden" : "visible"); }); };
  svg.addEventListener("pointermove", e => { const b = svg.getBoundingClientRect(), at = (e.clientX - b.left) / b.width * W; let best = 0; for (let i = 1; i < n; i++) if (Math.abs(x(i) - at) < Math.abs(x(best) - at)) best = i; show(best); });
  svg.addEventListener("pointerleave", () => { hair.setAttribute("visibility", "hidden"); dots.forEach(d => d.setAttribute("visibility", "hidden")); now.replaceChildren(h("b", {}, said(last[1])), h("small", {}, last[0])); });
  return h("div", { class: "chart" }, now, c.series.length > 1 ? h("ul", { class: "legend" }, c.series.map((r, k) => h("li", {}, h("i", { class: `s${k}` }), r.name ?? `Line ${k + 1}`))) : null, svg);
}
const nice = v => { const p = 10 ** Math.floor(Math.log10(v || 1)), f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };
