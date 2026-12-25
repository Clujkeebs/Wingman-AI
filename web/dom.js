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

const PATHS = {
  plus: "M12 5v14M5 12h14", close: "M6 6l12 12M18 6L6 18", back: "M15 5l-7 7 7 7", more: "M5 12h.01M12 12h.01M19 12h.01", check: "M5 12.5l4.5 4.5L19 7.5", next: "M9 5l7 7-7 7",
  gear: "M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM19 12c0-.5 0-.9-.1-1.300l2-1.500-2-3.400-2.300 1a7 7 0 0 0-2.200-1.300L14 3h-4l-.400 2.500a7 7 0 0 0-2.200 1.300l-2.300-1-2 3.400 2 1.500a7 7 0 0 0 0 2.600l-2 1.500 2 3.400 2.300-1a7 7 0 0 0 2.200 1.300L10 21h4l.400-2.500a7 7 0 0 0 2.200-1.300l2.300 1 2-3.400-2-1.500c.100-.400.100-.800.100-1.300Z",
  grid: "M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z", send: "M12 19V5M6 11l6-6 6 6", clip: "M19 11.500l-7.500 7.500a4.600 4.600 0 0 1-6.500-6.500l8-8a3.100 3.100 0 0 1 4.400 4.400l-7.900 7.900a1.500 1.500 0 0 1-2.200-2.200l7.200-7.200",
  day: "M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 3v4M16 3v4", reply: "M4 7l8 6 8-6M4 6h16v12H4z", file: "M4 8a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z", note: "M5 10v4M9 6v12M13 9v6M17 5v14M21 10v4",
  tact: "M6 4v5a4 4 0 0 0 4 4h2a4 4 0 0 1 4 4v3M18 4v5a4 4 0 0 1-4 4", load: "M12 4v11M7 11l5 5 5-5M5 20h14", bin: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13", hand: "M8 12V6.500a1.500 1.500 0 0 1 3 0V11M11 10V5a1.500 1.500 0 0 1 3 0v6M14 10.500V7a1.500 1.500 0 0 1 3 0v7a6 6 0 0 1-6 6c-3 0-4.500-1.500-6-4.500L3.700 12.700a1.500 1.500 0 0 1 2.600-1.500L8 14",
  desk: "M4 5h16v11H4zM9 20h6M12 16v4", link: "M10 14a4 4 0 0 0 6 .300l3-3a4 4 0 0 0-5.700-5.700l-1.200 1.200M14 10a4 4 0 0 0-6-.300l-3 3a4 4 0 0 0 5.700 5.700l1.200-1.200", timer: "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 9v4l2.500 1.500M9 2h6", bell: "M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 20h4", undo: "M9 7L4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2", stop: "M7 7h10v10H7z", say: "M4 10v4h3l5 4V6L7 10zM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11", copy: "M9 9h10v11H9zM15 9V4H5v11h4",
};
export function icon(name, size = 22) {
  const p = s("path", { d: PATHS[name], fill: "none", stroke: "currentColor", "stroke-width": name === "more" ? 3 : 2, "stroke-linecap": "round", "stroke-linejoin": "round" });
  return s("svg", { viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": "true" }, p);
}

// ---------- time ----------
const day = t => new Date(t).toDateString(), clockF = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
export const clock = t => clockF.format(t);
/** "8:11 AM", "Yesterday, 8:42 AM", "Dec 12, 9:00 AM", "Tomorrow, 12:00 PM". */
export function moment(t, now = Date.now()) {
  if (day(t) === day(now)) return clock(t);
  if (day(t) === day(now - 864e5)) return `Yesterday, ${clock(t)}`; if (day(t) === day(now + 864e5)) return `Tomorrow, ${clock(t)}`;
  return `${new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${clock(t)}`;
}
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

/** Brings a list of elements in line with what there is now and leaves alone what did not change, so nothing jumps, blinks or loses the cursor. */
export function sync(box, items) {
  const had = new Map([...box.children].filter(c => c.dataset.key).map(c => [c.dataset.key, c])); let at = null;
  for (const it of items) {
    let el = had.get(it.key); had.delete(it.key);
    if (!el || el.dataset.sig !== it.sig) { const now = it.make(); now.dataset.key = it.key; now.dataset.sig = it.sig; if (el) el.replaceWith(now); el = now; }
    const want = at ? at.nextSibling : box.firstChild; if (el !== want) box.insertBefore(el, want); at = el;
  }
  for (const c of had.values()) c.remove();
}
