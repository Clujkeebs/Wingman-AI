// Anywhere in the page: Command or Ctrl and K, a few letters, Enter, and you are there.
import { have, S } from "./api.js";
import { h, icon } from "./dom.js";
import { face, mark, pair, WING } from "./faces.js";

export const KEY = /Mac|iP(?:hone|ad)/.test(navigator.platform) ? "⌘K" : "Ctrl K";
/** Pages that not every brain has yet. Asked once, when this is opened for the first time. */
const there = new Map(), ask = again => { for (const p of ["/v1/ais", "/v1/vault", "/v1/hosted", "/v1/referrals"]) if (!there.has(p)) { there.set(p, false); void have(p).then(x => { there.set(p, x); if (x) again(); }); } };
/** Everything one can go to: its picture, its name, more words it is found by, what it is, and the way there. */
function places(act) {
  const all = S.home?.agents ?? [], room = (ic, t, words, r) => [() => icon(ic), t, words, "", () => act.open(r)];
  return [[() => mark(WING, { size: 30 }), "Wingman", "home talk", "", () => act.go({})], ...all.map(a => [() => face(a, all, { size: 30, dot: false }), a.name, a.role, "Agent", () => act.go({ agent: a.slug })]), ...(S.groups ?? []).map(g => [() => pair(g, all, { size: 24 }), g.name, g.about ?? "", "Group", () => act.go({ group: g.slug })]),
    [() => icon("plus"), "New agent", "make add hire", "", () => act.go({ fresh: "agent" })], ...(act.groups() ? [[() => icon("people"), "New group", "make add together", "", () => act.go({ fresh: "group" })]] : []),
    ...(act.board() ? [room("list", "Who does what", "board working busy status", { kind: "board" })] : []), room("day", "Today", "reminders timers alarms", { kind: "today" }), ...(S.home?.mail?.linked ? [room("reply", "Replies", "mail inbox answers", { kind: "mail" })] : []), room("file", "Files", "documents downloads", { kind: "files" }), room("note", "Notes", "meetings class", { kind: "notes" }), ...S.minis.map(m => [() => icon("grid"), m.title, "app", "Small app", () => act.open({ kind: "mini", slug: m.slug })]), ...(S.home?.tact?.linked ? [room("tact", "Tact", "memory", { kind: "tact" })] : []),
    ...(there.get("/v1/hosted") ? [room("globe", "Online", "website hosted page address", { kind: "hosted" })] : []), room("note2", "Learn from a post", "teach tip screenshot", { kind: "learn" }), room("bulb", "What you can ask", "ideas help features", { kind: "ideas" }), room("gear", "Settings", "sign out", { kind: "settings" }), ...(there.get("/v1/ais") ? [room("brain", "AIs", "auto model usage free key", { kind: "ais" })] : []), ...(there.get("/v1/vault") ? [room("key", "Logins and cards", "password sign in pay", { kind: "vault" })] : []), room("link", "Apps and accounts", "connect sign in gmail calendar", { kind: "apps" }), room("hand", "What it may do alone", "ask rules quiet night", { kind: "alone" }), room("say", "Voice", "read aloud sound", { kind: "voice" }), room("desk", "Computers", "mac pc sign out ring", { kind: "computers" }),
    ...(there.get("/v1/referrals") ? [room("people", S.guest ? "Friends" : "Friends and partners", "link invite share referral affiliate", { kind: "friends" })] : [])];
}
/** How well `q` fits: the start of the name, the start of a word in it, somewhere in it, the words around it. */
const fits = (q, t, words) => { const n = t.toLowerCase(); return !q ? 1 : n.startsWith(q) ? 5 : n.split(/\s+/).some(w => w.startsWith(q)) ? 4 : n.includes(q) ? 3 : words.toLowerCase().split(/\s+/).some(w => w.startsWith(q)) ? 1 : 0; };

let open = null;
export function finder(act) {
  if (open) return open.close(); let from = places(act); let hits = [], on = 0;
  const box = h("input", { type: "text", placeholder: "Find an agent, a group or a page", "aria-label": "Find an agent, a group or a page", role: "combobox", "aria-expanded": "true", "aria-controls": "found", autocomplete: "off", spellcheck: "false" }), list = h("ul", { id: "found", role: "listbox", "aria-label": "What was found" }), el = open = h("dialog", { class: "finder", "aria-label": "Find" }, h("div", { class: "row" }, icon("search", 20), box, h("kbd", {}, "Esc")), list);
  const go = () => { const x = hits[on]; el.close(); x?.[4](); }, light = () => { [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === on))); const li = list.children[on]; li?.scrollIntoView({ block: "nearest" }); if (li?.id) box.setAttribute("aria-activedescendant", li.id); };
  const draw = () => { const q = box.value.trim().toLowerCase(); hits = from.map((x, i) => [x, fits(q, x[1], x[2]), i]).filter(x => x[1]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(x => x[0]).slice(0, q ? 8 : 40); on = 0; list.replaceChildren(...hits.map((x, i) => h("li", { role: "option", id: `found-${i}`, onpointermove: () => { if (on !== i) { on = i; light(); } }, onclick: () => { on = i; go(); } }, h("span", { class: "pic" }, x[0]()), h("b", {}, x[1]), x[3] ? h("small", {}, x[3]) : null))); if (!hits.length) list.append(h("li", { class: "none" }, `Nothing here is called “${box.value.trim()}”.`)); light(); };
  box.oninput = draw; box.onkeydown = e => { if (e.isComposing) return; if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (hits.length) on = (on + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length; light(); } else if (e.key === "Enter") { e.preventDefault(); go(); } };
  el.addEventListener("close", () => { open = null; el.remove(); }); el.addEventListener("click", e => { if (e.target === el) el.close(); }); document.body.append(el); el.showModal(); draw(); box.focus(); ask(() => { if (open === el) { from = places(act); draw(); } });
}
