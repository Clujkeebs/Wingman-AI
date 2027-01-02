// Anywhere in the page: Command or Ctrl and K, a few letters, Enter, and you are there.
import { have, S, sample } from "./api.js";
import { h, icon } from "./dom.js";
import { face, mark, pair, WING } from "./faces.js";

export const KEY = /Mac|iP(?:hone|ad)/.test(navigator.platform) ? "⌘K" : "Ctrl K";
/** Everything one can go to: its picture, its name, more words it is found by, what it is, and the way there. */
function places(act) {
  const all = S.home?.agents ?? [], room = (ic, t, words, r, path) => [() => icon(ic), t, words, "", () => act.open(r), path];
  return [[() => mark(WING, { size: 30 }), "Wingman", "home talk", "", () => act.go({})], ...all.map(a => [() => face(a, all, { size: 30, dot: false }), a.name, a.role, "Agent", () => act.go({ agent: a.slug })]), ...(S.groups ?? []).map(g => [() => pair(g, all, { size: 24 }), g.name, g.about ?? "", "Group", () => act.go({ group: g.slug })]),
    [() => icon("plus"), "New agent", "make add hire", "", () => act.go({ fresh: "agent" })], ...(act.groups() ? [[() => icon("people"), "New group", "make add together", "", () => act.go({ fresh: "group" })]] : []),
    ...(!sample && !S.guest ? [
      room("list", "Tasks", "my jobs progress results", { kind: "tasks" }),
      room("brain", "ChatGPT sign-in help", "connect chat gpt openai codex login", { kind: "ais", help: true })
    ] : []),
    room("grid", "My things", "saved", { kind: "things" }),
    room("play", "Automations", "schedules routines", { kind: "flows" }, "/v1/flows/stats"),
    ...(act.board() ? [room("list", "Who does what", "board working busy status", { kind: "board" })] : []), room("day", "Today", "reminders timers alarms", { kind: "today" }), ...(S.home?.mail?.linked ? [room("reply", "Replies", "mail inbox answers", { kind: "mail" })] : []), room("file", "Files", "documents downloads", { kind: "files" }), room("note", "Notes", "meetings class", { kind: "notes" }), ...S.minis.map(m => [() => icon("grid"), m.title, "app", "Small app", () => act.open({ kind: "mini", slug: m.slug })]), ...(S.home?.tact?.linked ? [room("tact", "Tact", "memory", { kind: "tact" })] : []),
    room("globe", "Online", "website hosted page address", { kind: "hosted" }, "/v1/hosted"),
    room("note2", "Learn from a post", "teach tip screenshot", { kind: "learn" }),
    room("bulb", "What you can ask", "ideas help features", { kind: "ideas" }),
    room("gear", "Settings", "sign out", { kind: "settings" }),
    room("brain", "Models", "ais add get more choose auto model usage free key", { kind: "ais" }, "/v1/ais"),
    room("key", "Logins and cards", "password sign in pay", { kind: "vault" }, "/v1/vault"),
    room("link", "Apps and accounts", "connect sign in gmail calendar", { kind: "apps" }),
    room("hand", "What it may do alone", "ask rules quiet night", { kind: "alone" }),
    room("say", "Voice", "read aloud sound", { kind: "voice" }),
    room("desk", "Computers", "mac pc sign out ring", { kind: "computers" }),
    room("people", S.guest ? "Friends" : "Friends and partners", "link invite share referral affiliate", { kind: "friends" }, "/v1/referrals")];
}

// Preserve direct name matches, including agents. "Add a model" or "ChatGPT
// sign in" can use words from both the name and that destination's aliases.
function fits(q, name, extra) {
  if (!q) return 1;
  const n = name.toLowerCase();
  if (n === q) return 6;
  if (n.startsWith(q)) return 5;
  if (n.split(/\s+/).some(w => w.startsWith(q))) return 4;
  if (n.includes(q)) return 3;
  const query = q.split(/[\s-]+/).filter(Boolean);
  const words = (n + " " + (extra ?? "").toLowerCase()).split(/[\s-]+/);
  return query.length && query.every(part => (part === "a" && query.length > 1) ||
    words.some(w => w.startsWith(part))) ? 1 : 0;
}

let open = null;
export function closeFinder() {
  const el = open;
  if (!el) return;
  open = null;
  el.close();
  el.remove();
}
window.addEventListener("pagehide", closeFinder);

export function finder(act) {
  if (open?.open) return closeFinder();
  closeFinder();
  const from = places(act), supported = new Map();
  let hits = [], on = 0, selected;
  const box = h("input", { type: "text", placeholder: "Find an agent, a group or a page", "aria-label": "Find an agent, a group or a page", role: "combobox", "aria-expanded": "true", "aria-controls": "found", autocomplete: "off", spellcheck: "false" }), list = h("ul", { id: "found", role: "listbox", "aria-label": "What was found" }), el = open = h("dialog", { class: "finder", "aria-label": "Find" }, h("div", { class: "row" }, icon("search", 20), box, h("kbd", {}, "Esc")), list);
  const go = () => {
    const choice = hits[on];
    if (!choice || open !== el || !el.open) return;
    closeFinder();
    choice[4]();
  };
  const light = () => {
    [...list.children].forEach((li, i) => hits[i] && li.setAttribute("aria-selected", String(i === on)));
    const li = hits[on] && list.children[on];
    if (!li) { box.removeAttribute("aria-activedescendant"); return; }
    li.scrollIntoView({ block: "nearest" });
    box.setAttribute("aria-activedescendant", li.id);
  };
  const select = i => { on = i; selected = hits[i]; light(); };
  function draw() {
    const q = box.value.trim().toLowerCase();
    const choices = [];
    let checking = false;
    for (const item of from) {
      const score = fits(q, item[1], item[2]), path = item[5];
      if (!score) continue;
      // Do not probe a vault, referral or other optional page just to open
      // the dialog. have() caches the result for this pairing only.
      if (path && !supported.has(path) && q) {
        supported.set(path, null);
        void have(path).then(found => {
          if (open === el && el.open) { supported.set(path, found); draw(); }
        });
      }
      if (path && supported.get(path) === null) checking = true;
      if (!path || supported.get(path)) choices.push({ item, score });
    }
    // A late capability response must not redirect Enter to a different row.
    const ranked = choices.sort((a,b) => b.score - a.score).map(x => x.item);
    hits = ranked.slice(0, q ? 8 : 40);
    if (selected && ranked.includes(selected) && !hits.includes(selected)) hits[hits.length - 1] = selected;
    on = Math.max(0, hits.indexOf(selected));
    list.replaceChildren(...hits.map((x, i) => h("li", {
      role: "option", id: `found-${i}`,
      onpointermove: () => { if (on !== i) select(i); },
      onclick: () => { if (hits[i] === x) { on = i; go(); } }
    }, h("span", { class: "pic" }, x[0]()), h("b", {}, x[1]), x[3] ? h("small", {}, x[3]) : null)));
    if (!hits.length) list.append(h("li", { class: "none", role: "status" }, checking ? "Checking available pages…" : `Nothing here is called “${box.value.trim()}”.`));
    light();
  }
  box.oninput = () => { selected = undefined; draw(); };
  box.onkeydown = e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (hits.length) select((on + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat) go();
    }
  };
  el.addEventListener("close", () => { if (open === el) open = null; el.remove(); });
  el.addEventListener("click", e => { if (open === el && e.target === el) closeFinder(); });
  document.body.append(el);
  el.showModal();
  draw();
  box.focus();
}
