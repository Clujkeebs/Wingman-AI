// Parser for iCTRL's text `page_source` tree. Logic follows Stardive's PageSource.swift
// (Apache-2.0): anchor on the trailing frame, peel fields off from the right.
export interface Frame { x: number; y: number; w: number; h: number }
export interface Node { depth: number; kind: string; label: string; value: string; id: string; frame: Frame }

const FRAME_RE = /\{\{(-?[\d.]+), (-?[\d.]+)\}, \{(-?[\d.]+), (-?[\d.]+)\}\}\s*$/;
const START_RE = /^( *)([A-Za-z][A-Za-z0-9]*)(,|$)/;

export function parsePageSource(text: string): Node[] {
  const nodes: Node[] = [];
  let record: string | null = null;
  for (const line of text.split("\n")) {
    if (START_RE.test(line) && (FRAME_RE.test(line) || line.includes(", label: '") || line.includes(", {{"))) record = line;
    else if (record !== null) record += "\n" + line;
    else continue;
    const n = record !== null ? nodeFrom(record) : null;
    if (n) { nodes.push(n); record = null; }
  }
  return nodes;
}

function nodeFrom(rec: string): Node | null {
  const fm = FRAME_RE.exec(rec);
  if (!fm) return null;
  const head = rec.slice(0, fm.index).replace(/,\s*$/, "");
  const sm = START_RE.exec(head);
  if (!sm) return null;
  const depth = Math.floor(sm[1].length / 2);
  let rest = head.slice(sm[1].length + sm[2].length);
  const take = (marker: string): string => {
    const i = rest.lastIndexOf(`, ${marker}: '`);
    if (i < 0) return "";
    const v = rest.slice(i + marker.length + 5).replace(/'$/, "");
    rest = rest.slice(0, i);
    return v;
  };
  const id = take("id"), value = take("value"), label = take("label");
  return { depth, kind: sm[2], label, value, id, frame: { x: +fm[1], y: +fm[2], w: +fm[3], h: +fm[4] } };
}

const INTERACTIVE = new Set(["Button", "Key", "Cell", "TextField", "SecureTextField", "TextView", "SearchField", "Switch", "Toggle", "Link", "Icon", "Slider", "Tab", "MenuItem", "SegmentedControl", "Picker", "PickerWheel", "Stepper", "Image", "StaticText",
  "Other", "MenuButton", "ToolbarButton", "PopUpButton", "RadioButton", "CheckBox", "ComboBox", "DisclosureTriangle", "Handle", "Menu", "StatusItem"]);
const NOISE_IDS = /^(_Tt|UIView|Mode: )/;

export interface Element { n: number; kind: string; text: string; x: number; y: number; w: number; h: number;
  /** The navigation bar's own back button. Its words are the name of the screen before, so only its id tells. */
  back?: true }

/** Many apps (made with React Native, Flutter or as a web page) call every control of theirs "other". A box around other things is none. */
function control(nodes: Node[], i: number, screen?: Frame): boolean {
  const nd = nodes[i]!, f = nd.frame, all = screen ? screen.w * screen.h : 0;
  if (!nd.label.trim() || (all && f.w * f.h > all * 0.3)) return false;
  for (let k = i + 1; k < nodes.length && nodes[k]!.depth > nd.depth; k++) if (nodes[k]!.kind !== "StaticText" && nodes[k]!.kind !== "Image" && INTERACTIVE.has(nodes[k]!.kind) && nodes[k]!.label.trim()) return false;
  return true;
}
const HOLDS = new Set(["Cell", "Button", "Link", "Icon", "Other"]), INSIDE = new Set(["StaticText", "Image"]);
/** Direction marks come in pairs. A cut must not leave one open. */
function cut(t: string): string {
  if (t.length <= 80) return t;
  const s = t.slice(0, 80);
  const open = (s.match(/[\u2066-\u2068]/g)?.length ?? 0) - (s.match(/\u2069/g)?.length ?? 0);
  return open > 0 ? s + "\u2069".repeat(open) : s;
}

/** Compact numbered element list: only things worth reading or tapping, deduped, centers in points. */
export function compactElements(nodes: Node[], screen?: Frame): Element[] {
  const out: Element[] = [];
  const seen = new Set<string>();
  for (const [i, nd] of nodes.entries()) {
    if (!INTERACTIVE.has(nd.kind) || nd.kind === "Other" && !control(nodes, i, screen)) continue;
    const text = [nd.label, nd.value && nd.value !== nd.label ? nd.value : "", !nd.label && nd.id && !NOISE_IDS.test(nd.id) ? nd.id : ""].filter(Boolean).join(" = ").replace(/\s+/g, " ").trim();
    if (!text && nd.kind !== "Button") continue;
    const f = nd.frame;
    if (f.w <= 1 || f.h <= 1) continue;
    if (screen && (f.x + f.w <= screen.x || f.y + f.h <= screen.y || f.x >= screen.x + screen.w || f.y >= screen.y + screen.h)) continue;
    const key = `${nd.kind}|${text}|${Math.round(f.x)}|${Math.round(f.y)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const e: Element = { n: out.length + 1, kind: nd.kind, text: cut(text), x: Math.round(f.x + f.w / 2), y: Math.round(f.y + f.h / 2), w: Math.round(f.w), h: Math.round(f.h), ...(nd.kind === "Button" && /^(?:BackButton|back)$/i.test(nd.id) ? { back: true as const } : {}) };
    // A row and the label drawn on top of it are one thing to tap. The row keeps its place and gets all the words.
    if (INSIDE.has(e.kind)) {
      const row = out.findLast(o => HOLDS.has(o.kind) && Math.abs(o.x - e.x) <= 12 && Math.abs(o.y - e.y) <= 12 && o.w >= e.w && o.h >= e.h);
      if (row?.text.includes(e.text)) continue;
      if (row && row.text.length + e.text.length <= 78) { row.text = [row.text, e.text].filter(Boolean).join(", "); continue; }
    }
    out.push(e);
  }
  return out;
}

export function renderElements(els: Element[]): string {
  return els.map(e => `${e.n} ${e.kind}${e.text ? ` "${e.text}"` : ""} @${e.x},${e.y}`).join("\n");
}

const SHORT: Record<string, string> = { StaticText: "text", TextField: "field", TextView: "field", SecureTextField: "password field", SearchField: "search field", MenuItem: "item", Image: "image", Button: "button", Cell: "row", Link: "link", Switch: "switch", Key: "key", Icon: "icon", Other: "control", MenuButton: "button", ToolbarButton: "button", PopUpButton: "choice", RadioButton: "choice", CheckBox: "switch", ComboBox: "field" };
/** The same list for the small model: what it is and what it says. Where it is only when nothing else tells two apart. */
export function briefElements(all: Element[], keyboard = false): string {
  // The letters of the on-screen keyboard are never tapped: typing has its own way.
  const els = keyboard ? all.filter(e => e.kind !== "Key" || e.text.length > 1) : all;
  const count = new Map<string, number>(), key = (e: Element) => `${e.kind}|${e.text}`;
  for (const e of els) count.set(key(e), (count.get(key(e)) ?? 0) + 1);
  const w = Math.max(1, ...els.map(e => e.x + e.w / 2)), h = Math.max(1, ...els.map(e => e.y + e.h / 2));
  const place = (e: Element) => ` (${e.y < h / 3 ? "top" : e.y > h * 2 / 3 ? "bottom" : "middle"} ${e.x < w / 3 ? "left" : e.x > w * 2 / 3 ? "right" : "center"})`;
  const line = (e: Element) => {
    const kind = e.back ? "back button" : SHORT[e.kind] ?? e.kind.toLowerCase(), where = !e.text || count.get(key(e))! > 1 ? place(e) : "";
    return `${e.n} ${kind}${e.text ? ` "${e.text}"` : ""}${where}`;
  };
  // Keys share a line, which is how a person reads them too.
  const out: string[] = [];
  for (const [i, e] of els.entries()) if (e.kind === "Key" && i && els[i - 1]!.kind === "Key") out[out.length - 1] += `, ${e.n} "${e.text}"`; else out.push(e.kind === "Key" ? `keys: ${e.n} "${e.text}"` : line(e));
  return out.join("\n");
}

/** Diff two element lists by (kind,text): what appeared / disappeared. Cheap screen-change context. */
export function diffElements(prev: Element[], next: Element[]): { added: string[]; removed: string[]; same: boolean } {
  const sig = (e: Element) => `${e.kind} "${e.text}"`;
  const a = new Set(prev.map(sig)), b = new Set(next.map(sig));
  const added = [...b].filter(s => !a.has(s)), removed = [...a].filter(s => !b.has(s));
  return { added, removed, same: added.length === 0 && removed.length === 0 };
}

/** Stable fingerprint of a screen for recipe replay: app + sorted element signatures. */
export function screenFingerprint(app: string, els: Element[]): string {
  const sigs = els.map(e => `${e.kind}:${e.text}`).sort().join("|");
  let h = 2166136261;
  for (let i = 0; i < sigs.length; i++) { h ^= sigs.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${app}#${(h >>> 0).toString(16)}`;
}
