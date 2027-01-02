// Small tools for building the page. Words from anywhere only ever become text, never markup, so nothing somebody wrote can run here.
const SVG = "http://www.w3.org/2000/svg";

/** h("button", { class: "pill", onclick }, "Send") */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
    else if (k === "value" || k === "checked" || k === "disabled") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(9).filter(k => k !== null && k !== undefined && k !== false));
  return el;
}
export function s(tag, props = {}, ...kids) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== null) el.setAttribute(k, v);
  el.append(...kids.flat(9).filter(Boolean)); return el;
}

/** A drawing of our own (flock.js, land.js), given as text and read as a drawing. Never for anything somebody wrote. */
export const art = text => document.importNode(new DOMParser().parseFromString(text, "image/svg+xml").documentElement, true);

const PATHS = {
  note2: "M6 4h12a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 18 20H6a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 6 4ZM8.5 8.5h7M8.5 12h7M8.5 15.5h4",
  lock: "M7.5 11V8a4.5 4.5 0 0 1 9 0v3M7 11h10a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 17 20H7a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 7 11Z", list: "M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01", key: "M9.5 18.5a4.5 4.5 0 1 0-3.2-7.7 4.5 4.5 0 0 0 3.2 7.7ZM12.7 10.8L20 3.5M16.5 7l2.5 2.5", globe: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM3.5 12h17M12 3.5c2.5 2.5 3.5 5.3 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.3-3.5-8.5s1-6 3.5-8.5Z",
  chat: "M6 5h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-6l-4.5 4v-4H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z",
  photo: "M4 8.5a1.5 1.5 0 0 1 1.5-1.5H8l1.5-2.5h5L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z", bulb: "M9.5 17.5a6.5 6.5 0 1 1 5 0V19h-5zM10 21.5h4", up: "M6 14.5l6-6 6 6", enter: "M19 6v5a2 2 0 0 1-2 2H6M10 9l-4 4 4 4", erase: "M9 6h10v12H9l-5-6zM12 10l4 4M16 10l-4 4", at: "M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM15.5 8.5V13a2.5 2.5 0 0 0 5 0v-1a8.5 8.5 0 1 0-3.5 6.9", app: "M7 3h10a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 17 21H7a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 7 3ZM12 7v6M9.5 10.5L12 13l2.5-2.5M10 17.5h4",
  search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.3 15.3L20 20", panel: "M5 5h14a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-11A1.5 1.5 0 0 1 5 5ZM14.5 5v14", pause: "M9 6v12M15 6v12", play: "M8 5.5v13l10.5-6.5z", pen: "M5 19l1-4L16 5l3 3L9 18zM14 7l3 3", code: "M8.5 8L4 12l4.5 4M15.5 8L20 12l-4.5 4", people: "M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11ZM3.5 19c.300-3.2 2.5-5 5.5-5s5.2 1.8 5.5 5M16 11a2.7 2.7 0 1 0-.800-5.3M17 14.2c2 .400 3.3 2 3.5 4.8", down: "M6 9.5l6 6 6-6", brain: "M12 4.5a7.5 7.5 0 0 0-4 13.8V21h8v-2.7a7.5 7.5 0 0 0-4-13.8ZM9.5 21h5",
  plus: "M12 5v14M5 12h14", close: "M6 6l12 12M18 6L6 18", back: "M15 5l-7 7 7 7", more: "M5 12h.01M12 12h.01M19 12h.01", check: "M5 12.5l4.5 4.5L19 7.5", next: "M9 5l7 7-7 7",
  gear: "M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM19 12c0-.5 0-.9-.1-1.3l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2.2-1.3L14 3h-4l-.400 2.5a7 7 0 0 0-2.2 1.3l-2.3-1-2 3.4 2 1.5a7 7 0 0 0 0 2.6l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2.2 1.3L10 21h4l.400-2.5a7 7 0 0 0 2.2-1.3l2.3 1 2-3.4-2-1.5c.100-.400.1-.800.1-1.3Z",
  grid: "M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z", send: "M12 19V5M6 11l6-6 6 6", clip: "M19 11.5l-7.5 7.5a4.6 4.6 0 0 1-6.5-6.5l8-8a3.1 3.1 0 0 1 4.4 4.4l-7.9 7.9a1.5 1.5 0 0 1-2.2-2.2l7.2-7.2",
  day: "M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 3v4M16 3v4", reply: "M4 7l8 6 8-6M4 6h16v12H4z", file: "M4 8a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z", note: "M5 10v4M9 6v12M13 9v6M17 5v14M21 10v4",
  tact: "M6 4v5a4 4 0 0 0 4 4h2a4 4 0 0 1 4 4v3M18 4v5a4 4 0 0 1-4 4", load: "M12 4v11M7 11l5 5 5-5M5 20h14", bin: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13", hand: "M8 12V6.5a1.5 1.5 0 0 1 3 0V11M11 10V5a1.5 1.5 0 0 1 3 0v6M14 10.5V7a1.5 1.5 0 0 1 3 0v7a6 6 0 0 1-6 6c-3 0-4.5-1.5-6-4.5L3.7 12.7a1.5 1.5 0 0 1 2.6-1.5L8 14",
  desk: "M4 5h16v11H4zM9 20h6M12 16v4", link: "M10 14a4 4 0 0 0 6 .300l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-6-.300l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2", timer: "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 9v4l2.5 1.5M9 2h6", bell: "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20h4", stop: "M7 7h10v10H7z", say: "M4 10v4h3l5 4V6L7 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11", copy: "M9 9h10v11H9zM15 9V4H5v11h4",
};
export function icon(name, size = 22) {
  const p = s("path", { d: PATHS[name], fill: "none", stroke: "currentColor", "stroke-width": name === "more" ? 3 : 2, "stroke-linecap": "round", "stroke-linejoin": "round" });
  return s("svg", { viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": "true" }, p);
}

// ---------- time ----------
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export function awayZone(r) {
  if (!r.schedule || !/\b(?:daily|weekly|weekdays)\b/i.test(r.schedule)) return "";
  if (!r.timezone) return "server time";
  try {
    const zone = new Intl.DateTimeFormat(undefined, { timeZone: r.timezone }).resolvedOptions().timeZone;
    if (zone === deviceZone()) return "";
    return zone.split("/").pop().replaceAll("_", " ") + " time";
  } catch { return "server time"; }
}
const day = t => new Date(t).toDateString(), clockF = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
export const clock = t => clockF.format(t);
/** "8:11 AM", "Yesterday, 8:42 AM", "Dec 12, 9:00 AM", "Tomorrow, 12:00 PM". */
export function moment(t, now = Date.now()) {
  if (day(t) === day(now)) return clock(t);
  if (day(t) === day(now - 864e5)) return `Yesterday, ${clock(t)}`; if (day(t) === day(now + 864e5)) return `Tomorrow, ${clock(t)}`;
  return `${new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${clock(t)}`;
}
/** A one-time task has an absolute date. Render the same local time on
 *  both screens. A held or paused task has no next occurrence. */
export function onceWhen(r) {
  if (!Number.isFinite(r.next)) return r.when;
  const at = new Date(r.next);
  const day = at.toLocaleDateString(undefined, { month:"short", day:"numeric",
    ...(at.getFullYear() === new Date().getFullYear() ? {} : { year:"numeric" }) });
  return `Once, ${day} at ${clock(r.next)} here`;
}
/** Only the day: "today", "yesterday", "Dec 12". */
export const dayOf = (t, now = Date.now()) => day(t) === day(now) ? "today" : day(t) === day(now - 864e5) ? "yesterday" : new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(new Date(t).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) });
export function span(ms) { const m = Math.max(0, Math.round(ms / 60_000)); return m < 1 ? "now" : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; }
export const size = n => n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} kB` : `${(n / 1e6).toFixed(1)} MB`;
/** Without the marks of formatting, for one line in a list. */
export const plain = t => String(t ?? "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`#>|]+/g, "").replace(/\s+/g, " ").trim();

// ---------- words with a little formatting ----------
const safe = u => { try { const x = new URL(u); return /^(?:https?|mailto|tel):$/.test(x.protocol) ? x.href : null; } catch { return null; } };
export const link = (u, text) => { const to = safe(u); return to ? h("a", { href: to, target: "_blank", rel: "noopener noreferrer" }, text) : document.createTextNode(text); };
function inline(t) {
  const out = []; let last = 0;
  for (const m of t.matchAll(/\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((\S+?)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?])/g)) {
    if (m.index > last) out.push(t.slice(last, m.index)); last = m.index + m[0].length;
    if (m[1] !== undefined) out.push(h("strong", {}, inline(m[1]))); else if (m[2] !== undefined) out.push(h("code", {}, m[2]));
    else if (m[3] !== undefined) out.push(link(m[4], m[3])); else out.push(link(m[5], m[5].replace(/^https?:\/\/(?:www\.)?/, "").slice(0, 48)));
  }
  if (last < t.length) out.push(t.slice(last)); return out;
}
/** Paragraphs, lists, headings, quotes, tables and code. */
export function rich(text) {
  const out = [], lines = String(text ?? "").replace(/\r/g, "").split("\n"); let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (/^```/.test(l)) { const b = []; for (i++; i < lines.length && !/^```/.test(lines[i]); i++) b.push(lines[i]); i++; out.push(h("pre", {}, b.join("\n"))); continue; }
    if (/^#{1,4} /.test(l)) { out.push(h("h3", {}, inline(l.replace(/^#+ /, "")))); i++; continue; }
    if (/^\s*(?:[-*•]|\d+[.)]) /.test(l)) {
      const n = /^\s*\d/.test(l), items = []; while (i < lines.length && /^\s*(?:[-*•]|\d+[.)]) /.test(lines[i])) items.push(h("li", {}, inline(lines[i++].replace(/^\s*(?:[-*•]|\d+[.)]) /, ""))));
      out.push(h(n ? "ol" : "ul", {}, items)); continue;
    }
    if (/^> ?/.test(l)) { const b = []; while (i < lines.length && /^> ?/.test(lines[i])) b.push(lines[i++].replace(/^> ?/, "")); out.push(h("blockquote", {}, inline(b.join(" ")))); continue; }
    if (/^\|.*\|\s*$/.test(l) && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) {
      const cells = r => r.trim().slice(1, -1).split("|").map(c => c.trim()), head = cells(l), rows = []; i += 2; while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push(table(head, rows)); continue;
    }
    if (/^Sources?: /.test(l)) { out.push(h("p", { class: "sources" }, [...l.matchAll(/\[([^\]]+)\]\((\S+?)\)/g)].map(m => link(m[2], m[1])))); i++; continue; }
    const b = []; while (i < lines.length && lines[i].trim() && !/^(?:```|#{1,4} |> |\|)|^\s*(?:[-*•]|\d+[.)]) |^Sources?: /.test(lines[i])) b.push(lines[i++]); if (!b.length) b.push(lines[i++]);
    out.push(h("p", {}, b.flatMap((x, n) => n ? [h("br"), ...inline(x)] : inline(x))));
  }
  return out;
}
export const table = (head, rows) => h("div", { class: "scrolls" }, h("table", {}, h("thead", {}, h("tr", {}, head.map(c => h("th", {}, inline(String(c)))))), h("tbody", {}, rows.map(r => h("tr", {}, head.map((_, i) => h("td", {}, inline(String(r[i] ?? "")))))))));

// ---------- small sheets at the thing that was clicked ----------
let popped = null; export const unpop = () => popped?.shut(); export const isPopped = () => !!popped;
/** Puts `el` next to `by`, over everything else, until something else is touched. A second click on `by` closes it. */
export function pop(by, el, { side = "left" } = {}) {
  const was = popped; was?.shut(); if (was?.by === by) return null; const off = new AbortController(), o = { capture: true, signal: off.signal };
  const me = popped = { by, shut: () => { if (popped !== me) return; popped = null; off.abort(); const inside = el.contains(document.activeElement); by.setAttribute("aria-expanded", "false"); el.remove(); if (inside) by.focus?.({ preventScroll: true }); } };
  el.setAttribute("popover", "manual"); el.classList.add("pop"); document.body.append(el); by.setAttribute("aria-expanded", "true");
  addEventListener("pointerdown", e => { if (!el.contains(e.target) && !by.contains(e.target)) me.shut(); }, o); addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); me.shut(); } }, o); addEventListener("resize", me.shut, o); addEventListener("popstate", me.shut, o);
  el.showPopover?.(); const a = by.getBoundingClientRect(), W = el.offsetWidth, H = el.offsetHeight, x = side === "right" ? a.right - W : side === "middle" ? a.left + (a.width - W) / 2 : a.left, below = side !== "top" && a.bottom + 8 + H < innerHeight;
  el.style.left = `${Math.max(12, Math.min(x, innerWidth - W - 12))}px`; el.style.top = `${below ? a.bottom + 8 : Math.max(12, a.top - H - 8)}px`; return el;
}
/** [icon, words, what it does, a few words more] for each line. */
export function menu(by, items, o) {
  const el = h("div", { class: "menu", role: "menu" }, items.filter(Boolean).map(([ic, t, f, about, tone]) => h("button", { type: "button", role: "menuitem", class: tone, onclick: () => { unpop(); f(); } }, icon(ic, 20), h("span", { class: "w" }, t, about ? h("small", {}, about) : null))));
  el.addEventListener("keydown", e => { const l = [...el.children], i = l.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: l.length - 1 }[e.key]; if (to !== undefined) { e.preventDefault(); l.at(to % l.length)?.focus(); } });
  if (pop(by, el, o)) el.firstChild?.focus({ preventScroll: true }); return el;
}
/** The same question as `sure`, for where there is only a menu. */
export function sureAt(by, ask, does, f, { focusKeep = false } = {}) {
  const go = h("button", { class: "pill bad", type: "button", onclick: () => { unpop(); f(); } }, does);
  const keep = h("button", { class: "pill", type: "button", onclick: unpop }, "Keep it");
  if (pop(by, h("div", { class: "asks-once", role: "alertdialog", "aria-label": ask },
    h("p", {}, ask), h("div", { class: "row" }, go, keep)))) (focusKeep ? keep : go).focus({ preventScroll: true });
}
/** Something that can't be taken back by a click is asked once more, right where it stands. */
export function sure(ic, words, ask, does, f) {
  const box = h("div", { class: "sure" }), first = () => box.replaceChildren(h("button", { class: "line bad", type: "button", onclick: () => { box.replaceChildren(h("p", {}, ask), h("div", { class: "row" }, h("button", { class: "pill bad", type: "button", onclick: f }, does), h("button", { class: "pill", type: "button", onclick: () => { first(); box.firstChild.focus(); } }, "Keep it"))); box.querySelector("button").focus(); } }, icon(ic), h("b", {}, words))); first(); return box;
}

/** Puts something new into `box`. A field that is in it before and after keeps the cursor, and so does a button that is there again. */
export function anew(box, ...kids) {
  if (kids.length === box.childNodes.length && kids.every((k, i) => k === box.childNodes[i])) return;
  const e = box.contains(document.activeElement) ? document.activeElement : null, name = x => x.getAttribute("aria-label") ?? x.textContent, alike = () => [...box.querySelectorAll(e.tagName)].filter(x => name(x) === name(e)), was = e ? alike() : [];
  // With one less of them, the next would have it, and Enter would take that one away too.
  box.replaceChildren(...kids); if (e?.isConnected) e.focus({ preventScroll: true }); else if (e) { const l = alike(); if (l.length === was.length) l[was.indexOf(e)]?.focus({ preventScroll: true }); }
}

/** Brings a list of elements in line with what there is now and leaves alone what did not change, so nothing jumps, blinks or loses the cursor. */
export function sync(box, items) {
  const had = new Map([...box.children].filter(c => c.dataset.key).map(c => [c.dataset.key, c])), keys = new Set(items.map(i => i.key)), held = document.activeElement; let at = null;
  // What is gone leaves first, or everything below it would have to move, and a field that is moved loses the cursor.
  for (const [k, c] of had) if (!keys.has(k)) c.remove();
  for (const it of items) {
    let el = had.get(it.key); had.delete(it.key);
    if (!el || el.dataset.sig !== it.sig) { const now = it.make(); now.dataset.key = it.key; now.dataset.sig = it.sig; if (el) el.replaceWith(now); el = now; }
    const want = at ? at.nextSibling : box.firstChild; if (el !== want) box.insertBefore(el, want); at = el;
  }
  if (held !== document.activeElement && box.contains(held)) held.focus({ preventScroll: true });
}
