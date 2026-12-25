// A post they saw about how an agent should work: sent here by its link, as words or as a screenshot. What could be taken from it is offered,
// and only what they keep holds from then on.
import { api, S } from "./api.js";
import { card } from "./cards.js";
import { h, icon } from "./dom.js";
import { dim, page } from "./page.js";
import { jpeg } from "./talk.js";

export function learnRoom({ agent }, act) {
  const name = S.home?.agents.find(a => a.slug === agent)?.name, box = h("textarea", { rows: 4, "aria-label": "The post", placeholder: "Paste its link, or what it says" }), pick = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true }), shots = h("div", { class: "files" }), out = h("div", { class: "loads" }), go = h("button", { class: "pill main", type: "submit" }, "Read it"); let pics = [];
  const show = () => shots.replaceChildren(...pics.map(p => h("span", { class: "chip" }, h("img", { src: p.url, alt: "" }), h("span", {}, "Screenshot"), h("button", { type: "button", "aria-label": "Leave it out", onclick: () => { pics = pics.filter(x => x !== p); show(); } }, icon("close", 14))))), take = async l => { for (const f of l) if (/^image\//.test(f.type) && pics.length < 4) try { pics.push(await jpeg(f)); } catch { /* not a picture after all */ } show(); };
  pick.onchange = () => { void take([...pick.files]); pick.value = ""; }; box.addEventListener("paste", e => { const l = [...e.clipboardData.files]; if (l.length) { e.preventDefault(); void take(l); } });
  const form = h("form", { class: "entry", onsubmit: async e => {
    e.preventDefault(); const t = box.value.trim(); if (!t && !pics.length) return box.focus(); const only = /^https?:\/\/\S+$/.test(t); go.disabled = true; out.replaceChildren(h("div", { class: "row" }, h("i", { class: "spin" }), h("span", {}, "Reading it")));
    try { const r = await api("/v1/learn", { body: { ...(only ? { link: t } : t ? { text: t } : {}), ...(pics.length ? { pictures: pics.map(p => p.data) } : {}), ...(agent ? { agent } : {}) } }), o = r.offer; out.replaceChildren(o ? card({ id: 0, state: {}, card: { kind: "tips", id: o.id, from: o.from, to: agent ?? null, tips: o.tips } }) : dim(r.say)); if (o) { box.value = ""; pics = []; show(); } } catch (x) { out.replaceChildren(h("p", { class: "bad", role: "alert" }, x.message)); }
    go.disabled = false;
  } }, box, shots, h("div", { class: "row" }, go, h("button", { class: "pill", type: "button", onclick: () => pick.click() }, icon("photo", 18), "Screenshot"), pick));
  return page("Learn from a post", act, agent ? () => act.back() : null, dim(name ? `Something you saw about how an agent should work. ${name} reads it and says what it would take from it.` : "Something you saw about how an agent should work. Wingman reads it and says what everybody here would take from it."), form, out);
}
