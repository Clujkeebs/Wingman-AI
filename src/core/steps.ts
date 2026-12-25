// The only place that turns a tool call into words for the owner. Everything it does not know is hidden.
import { hostsOf, sendsOut, talksTo } from "./effects.js";

export interface OwnerStep { phase: "doing" | "done" | "quiet"; text: string }
export interface Words { doing: string; done: string }
export const QUIET: OwnerStep = { phase: "quiet", text: "Working" };

const INVISIBLE = /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\p{Cc}]/gu;
/** A short, safe name for something on the screen. Screen text is data: cut hard, and never show codes or message text. */
export function label(raw: unknown): string {
  const s = String(raw ?? "").replace(/[\n\r\t]+/g, " | ").replace(INVISIBLE, "").replace(/\s+/g, " ").trim();
  const first = s.split(/ \| |, |: |; |(?<=\S{3})\. /)[0]!.trim();
  if (!first || /^#?\d+$/.test(first) || /\d{4,}/.test(first) || /[@/\\{}<>]/.test(first)) return "";
  return first.length > 28 ? first.slice(0, 27).trimEnd() + "…" : first;
}
const BUNDLES: Record<string, string> = { "com.apple.mobilesms": "Messages", "com.apple.mobilesafari": "Safari", "com.apple.mobilemail": "Mail", "com.apple.mobilenotes": "Notes",
  "com.apple.mobilecal": "Calendar", "com.apple.preferences": "Settings", "com.apple.mobileslideshow": "Photos", "com.apple.maps": "Maps", "com.apple.music": "Music", "com.apple.reminders": "Reminders" };
export function appName(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (/^[a-z][\w-]*(\.[\w-]+){1,}$/i.test(s)) return BUNDLES[s.toLowerCase()] ?? "the app";
  const n = label(s);
  return !n ? "the app" : /^[a-z][A-Z]/.test(n) ? n : n[0]!.toUpperCase() + n.slice(1); // eBay stays eBay
}
export function site(raw: unknown): string {
  try { const u = new URL(String(raw)); return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, "").slice(0, 40) : ""; } catch { return ""; }
}
const both = (doing: string, done: string): Words => ({ doing, done });

/** One action on the device. `target` is the visible name of what was tapped. */
export function deviceWords(op: string, args: any = {}, target?: string): Words | null {
  switch (op) {
    case "tap": { const t = label(target); return t ? both(`Tapping ${t}`, `Tapped ${t}`) : both("Tapping the screen", "Tapped the screen"); }
    case "type": case "type_text": return args.text === "" ? both("Pressing Return", "Pressed Return") : both("Typing", "Typed it in"); // never the text itself
    case "enter": return both("Pressing Return", "Pressed Return");
    case "open": case "open_app": { const a = appName(args.app); return both(`Opening ${a}`, `Opened ${a}`); }
    case "url": case "open_url": { const h = site(args.url); return h ? both(`Opening ${h}`, `Opened ${h}`) : both("Opening a link", "Opened a link"); }
    case "keys": return both("Pressing keys", "Pressed keys");
    case "swipe": return both("Scrolling", "Scrolled");
    case "back": return both("Going back", "Went back");
    case "home": return both("Going to the Home Screen", "Went to the Home Screen");
    case "run_shortcut": { const n = label(args.name); return n ? both(`Running ${n}`, `Ran ${n}`) : both("Running a shortcut", "Ran a shortcut"); }
    default: return null;
  }
}
/** Words for one agent tool call, or null when the owner has no use for it. New tools are hidden until listed here. */
export function toolWords(name: string, input: any = {}, target?: string): Words | null {
  if (name === "WebSearch") return both("Searching the web", "Searched the web");
  if (name === "WebFetch") { const h = site(input?.url); return h ? both(`Reading ${h}`, `Read ${h}`) : both("Reading a page", "Read a page"); }
  // Only what leads somewhere is named: what is tapped or typed on a page stays there.
  if (name === "Bash") { // where it looks, or that it works something out; never the command
    const c = String(input?.command ?? ""), h = /\b(?:curl|wget|requests|urllib|fetch|httpx)\b/.test(c) ? hostsOf(c)[0] ?? "" : ""; if (h) return both(`Looking at ${h}`, `Looked at ${h}`);
    return /^\s*(?:cd \S+ && )?(?:python3?|node|npx|tsx|bc|awk|jq)\b/.test(c) ? both("Working it out", "Worked it out") : null;
  }
  if (name === "mcp__wingman__browser") { const h = input?.do === "open" ? site(input?.url) : ""; return h ? both(`Opening ${h}`, `Opened ${h}`) : input?.do === "picture" ? both("Taking a picture of the page", "Took a picture of the page") : input?.do === "attach" ? both("Adding a picture", "Added a picture") : input?.do === "read" || input?.do === "scroll" ? both("Reading the page", "Read the page") : /^(?:click|type|press)$/.test(input?.do) ? both("Working on the page", "Worked on the page") : null; }
  if (name === "mcp__wingman__dial") return null;
  if (name === "mcp__wingman__publish_site") return both("Putting the page online", "Put the page online");
  if (name === "mcp__wingman__looks") return input?.do === "make" ? both("Planning the designs", "Planned the designs") : input?.do === "change" ? both("Changing the design", "Changed the design") : input?.do === "paper" ? both("Making the file", "Made the file") : null;
  if (name === "mcp__wingman__notes" && /^(?:find|list)$/.test(input?.do)) return both("Looking in your notes", "Looked in your notes");
  if (name === "mcp__wingman__photos") return input?.do === "delete" ? both("Deleting photos", "Deleted what you allowed") : input?.do === "list" ? both("Reading your photos", "Read your photos") : both("Looking through your photos", "Looked through your photos");
  if (name === "mcp__wingman__paper") return input?.do === "print" ? both("Opening the print sheet", "Opened the print sheet") : both("Getting it ready", "Got it ready");
  if (name === "mcp__wingman__your_voice") return both("Changing how I talk", "Changed how I talk");
  if (name === "mcp__wingman__make_app") return input?.changes ? both("Changing the app", "Changed the app") : both("Making the app", "Made the app");
  if (name === "mcp__wingman__when") return input?.do === "add" ? both("Setting that up", "Set that up") : input?.do === "remove" ? both("Taking that off", "Took that off") : null;
  if (name === "mcp__wingman__app_data" && /^(?:add|set|remove)$/.test(input?.do)) return both("Writing it down", "Wrote it down");
  if (name === "mcp__wingman__mail") return input?.do === "write" ? both("Writing the reply", "Wrote the reply") : both("Looking at your mail", "Looked at your mail");
  if (name.startsWith("mcp__composio__")) return both("Asking the service", "Asked the service");
  if (name.startsWith("mcp__hands__")) return deviceWords(name.slice(12), input ?? {}, target);
  return null;
}

/** In a coding session the files and the tests are the work, so they are named, never their content. */
export function codeWords(name: string, input: any = {}, target?: string): Words | null {
  if (/^(?:Read|Grep|Glob)$/.test(name)) return both("Reading the files", "Read the files");
  if (/^(?:Write|Edit|MultiEdit|NotebookEdit)$/.test(name)) return both("Changing the files", "Changed the files");
  if (name === "Bash") {
    const c = String(input?.command ?? "");
    if (/\bgit clone\b/.test(c)) return both("Getting the code", "Got the code");
    if (/\b(?:npm|pnpm|yarn|bun) (?:ci|i|install|add)\b|\bpip3? install\b/.test(c)) return both("Installing what it needs", "Installed what it needs");
    if (/\b(?:npm|pnpm|yarn|bun)(?: run)? test\b|--test\b|\b(?:pytest|vitest|jest|playwright test)\b|(?:cargo|go) test\b|\s--gate\b/.test(c)) return both("Running the tests", "Ran the tests");
    if (/\btsc\b|\b(?:npm|pnpm|yarn|bun) run build\b|\b(?:cargo|go) build\b/.test(c)) return both("Building it", "Built it");
    if (/\bgit push\b/.test(c)) return both("Saving it to GitHub", "Saved it to GitHub");
    if (/\bgit commit\b/.test(c)) return both("Saving the work", "Saved the work");
  }
  return toolWords(name, input, target);
}

/** What a model is only just writing, before the tool runs: a page or a program takes it half a minute, and until then nothing would be told. */
const WRITES_IT: Record<string, string> = { Write: "Writing it", Edit: "Changing it", MultiEdit: "Changing it", Bash: "Working it out", mcp__wingman__publish_site: "Building the page", mcp__wingman__make_app: "Making the app", mcp__wingman__show: "Putting it together", mcp__wingman__looks: "Planning the designs", mcp__wingman__mail: "Writing the reply", mcp__wingman__app_data: "Writing it down" };
/** From a message of the running stream: the words for a tool call that has just begun, else null. */
export function beginning(m: any): string | null { const b = m?.type === "stream_event" && m.event?.type === "content_block_start" ? m.event.content_block : null; return b?.type === "tool_use" ? WRITES_IT[b.name] ?? null : null; }

/** The outline of a screen for the owner's map: where things are, never what they say. */
export function outline(els: Array<{ kind: string; x: number; y: number; w: number; h: number }>, w: number, h: number, max = 60): number[][] {
  const to = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000, out: number[][] = [];
  for (const e of els) {
    if (out.length === max) break;
    const l = to((e.x - e.w / 2) / w), t = to((e.y - e.h / 2) / h), r = to((e.x + e.w / 2) / w), b = to((e.y + e.h / 2) / h);
    if (r - l < 0.004 || b - t < 0.004 || (r - l) * (b - t) > 0.6) continue;
    out.push([l, t, to(r - l), to(b - t), e.kind === "StaticText" ? 0 : e.kind === "Image" ? 2 : 1]);
  }
  return out;
}

/** Follows one agent session: says what starts, and says it is done only when its result came back without an error. */
export class StepWatch {
  private open = new Map<string, Words>();
  constructor(private say: (s: OwnerStep) => void, private nameOf: (n: number) => string | undefined = () => undefined, private words: typeof toolWords = toolWords) {}
  /** Returns whether the message called a tool. */
  see(m: any): boolean {
    const blocks: any[] = Array.isArray(m?.message?.content) ? m.message.content : [];
    let called = false;
    for (const b of blocks) {
      if (m.type === "assistant" && b?.type === "tool_use") {
        called = true;
        const n = Array.isArray(b.input?.targets) ? b.input.targets.at(-1) : undefined;
        const w = this.words(b.name, b.input, typeof n === "number" ? this.nameOf(n) : undefined);
        if (w) { this.open.set(b.id, w); this.say({ phase: "doing", text: w.doing }); } else this.say(QUIET);
      } else if (m.type === "user" && b?.type === "tool_result") {
        const w = this.open.get(b.tool_use_id); this.open.delete(b.tool_use_id);
        if (w && !b.is_error) this.say({ phase: "done", text: w.done });
      }
    }
    return called;
  }
}

/** What a card asks. `doing` finishes the sentence "I stopped before …". `detail` stands under it, word for word, and is never said aloud. */
export interface Card { text: string; doing: string; detail?: string }
/** Card text shows what will really happen: whole, up to a limit that is visible, with nothing hidden in it. */
const plain = (raw: unknown, max = 300) => { const s = String(raw ?? "").replace(/[\n\r\t]+/g, " ").replace(INVISIBLE, "").replace(/\s+/g, " ").trim(); return s.length > max ? s.slice(0, max - 1) + "…" : s; };
const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1);
/** The question before one action on the device. */
export function cardWords(op: string, target?: string, app?: string, submit = false): Card {
  const t = plain(target), name = appName(app), where = app && name !== "the app" && t.toLowerCase() !== name.toLowerCase() ? ` in ${name}` : "", host = site(target);
  const text = {
    tap: !t || /^#\d+$|^[\d.]+,[\d.]+$/.test(t) ? `Tap something that has no name${where}` : `Tap ${t}${where}`,
    type: t ? `Type “${t}”${submit ? " and press Return" : ""}${where}` : `Press Return${where}`, enter: `Press Return${where}`, keys: `Press ${t}${where}`,
    open: `Open ${t}`, url: host ? `Open ${host}: ${t}` : `Open this link: ${t}`,
    swipe: `Scroll ${t}${where}`, home: "Go to the Home Screen", run_shortcut: `Run the shortcut ${t}`,
  }[{ type_text: "type", open_app: "open", open_url: "url" }[op] ?? op];
  const words = deviceWords(op, { app: target, url: target, name: target, text: target }, target);
  return { text: text ?? `Do this on the device: ${plain(op.replace(/_/g, " "))} ${t}`.trim(), doing: words ? lower(words.doing) : "doing that" };
}
/** The question before something that lasts, in the words that matter: what is sent and to whom, or what it costs. All of it comes
 *  from the screen about to be used, never from a model's description of it. Null when nothing better than the control is known. */
export function effectCard(does: string[], target: string | undefined, app: string | undefined, screen: { app: string; elements: Array<{ kind: string; text: string; x: number; y: number; w: number }> } | null | undefined, /** The field that was written in last: its words are what goes out. */ field?: string): Card | null {
  if (!screen || !does.length) return null;
  const els = screen.elements, name = appName(app), where = name !== "the app" ? ` in ${name}` : "", t = plain(target, 80);
  if (does.includes("buy")) {
    // The amount to pay, by the strongest name for it. When the page disagrees with itself, the largest one is shown.
    const sum = (re: RegExp) => els.map(e => plain(e.text, 120)).filter(x => re.test(x) && !/\b(?:sav(?:e|ed|ings)|discount|off|credit|points|reward|before|was)\b/i.test(x)).flatMap(x => x.match(/[$€£¥]\s?\d[\d.,]*/g) ?? []).sort((a, b) => Number(b.replace(/[^\d.]/g, "")) - Number(a.replace(/[^\d.]/g, "")))[0];
    const total = sum(/\b(?:order total|grand total|total due|amount due|total to pay|estimated total|estimated cost)\b/i) ?? sum(/\b(?:total|due|amount|pay)\b/i) ?? t.match(/[$€£¥]\s?\d[\d.,]*/)?.[0] ?? sum(/^[$€£¥]\s?\d[\d.,]*$/);
    return total ? { text: `Spend ${total}${where}? The button says ${t}`, doing: "paying" } : null;
  }
  // "List it" at the end of a long form: what is listed, and for how much.
  if (does.includes("post") && /^(?:list|publish|post)\b/i.test(t)) {
    const has = (re: RegExp) => { const e = els.find(x => /^(?:TextField|TextView)$/.test(x.kind) && / = \S/.test(x.text) && re.test(x.text.split(" = ")[0]!)); return e ? plain(e.text.slice(e.text.indexOf(" = ") + 3), 100) : ""; }, title = has(/\b(?:title|headline|subject|name)\b/i), price = has(/\bprice\b/i);
    if (title) return { text: `${t.match(/^\w+/)![0]} “${title}”${price ? ` for ${/^\d[\d.,]*$/.test(price) ? `$${price}` : price}` : ""}${where}`, doing: "putting it up" };
  }
  if (does.includes("send")) {
    const full = els.filter(e => /^(?:TextField|TextView)$/.test(e.kind) && / = \S/.test(e.text)), box = (field && full.find(e => e.text.startsWith(`${field} = `))) || full.sort((a, b) => b.text.length - a.text.length)[0];
    if (!box) return null;
    const body = plain(box.text.slice(box.text.indexOf(" = ") + 3), 201);
    const to = els.find(e => /^to:? = /i.test(e.text))?.text.split(" = ")[1] ?? (() => { // the name on top of this conversation, when there is exactly one
      const top = els.filter(e => /^(?:StaticText|Button)$/.test(e.kind) && e.y < 90 && Math.abs(e.x - box.x) < box.w / 2 && !/^(?:new message|messages?|back|edit|search|info|details|call|facetime|video|compose|done|cancel)$/i.test(e.text));
      return top.length === 1 ? top[0]!.text : "";
    })();
    return { text: `Send${to && box.text.split(" = ")[1] !== to ? ` to ${plain(to, 60)}` : ""}${where}: “${body}”`, doing: "sending it" };
  }
  return null;
}
/** What a command would do, in words anyone understands, all of it. The command itself stands under it. */
function commandCard(raw: unknown): Card {
  const c = plain(raw), line = String(raw ?? ""), to = talksTo(line), all = (h: string[]) => h.length > 4 ? `${h.slice(0, 4).join(", ")} and ${h.length - 4} more` : h.length > 1 ? `${h.slice(0, -1).join(", ")} and ${h.at(-1)}` : h[0] ?? "", does: [string, string][] = [], out = sendsOut(line);
  const gone = c.match(/^(?:sudo )?rm (?:-\S+ )*([^;&|$`]+)$/)?.[1]?.trim(), wipes = /-X\s*DELETE/i.test(line);
  if (gone) does.push([`Delete ${plain(gone, 80)} on its own computer`, "deleting files"]);
  else if (wipes || /\brm\s+-|\b(?:drop|truncate)\s+(?:table|database)|\bdelete\s+from\b|\bshred\b|\bmkfs/i.test(line)) does.push([`Delete something${wipes && (to.sends.length || to.looks.length) ? ` at ${all(to.sends.length ? to.sends : to.looks)}` : " with a command"}`, "deleting something"]);
  if (/\bgit\b.*\bpush\b/.test(line)) { const there = line.match(/\bpush\b[^;&|\n]*?(?:https?:\/\/|ssh:\/\/|git@)(?:[^\s\/@]*@)?([\w.-]+)/)?.[1]; does.push([`Send its code to ${there && there !== "github.com" ? there : "GitHub"}`, "sending the code"]); }
  if (/(?:^|[\s;|&(`])gh\s/.test(line)) does.push(["Change something on GitHub", "changing something on GitHub"]);
  const later = "a place this command only works out while it runs";
  if (out && !wipes || to.sends.length && !wipes) does.push([`Send something to ${[all(to.sends.length ? to.sends : to.unknown ? [] : [...to.talks, ...to.looks]), to.unknown || !to.sends.length && !to.looks.length && !to.talks.length ? later : ""].filter(Boolean).join(" and ")}`, "sending something"]);
  if (!wipes && to.looks.length) does.push([`Get something from ${all(to.looks)}`, `contacting ${all(to.looks)}`]);
  if (to.talks.length && !/\bgit\b.*\bpush\b/.test(line)) does.push([`Run a program that talks to ${all(to.talks)}`, "running a program"]);
  if (!does.length) does.push(["Run a command on its own computer", "running a command"]);
  return { text: does.map((d, i) => i ? lower(d[0]) : d[0]).join(", and "), doing: does[0]![1], ...(c ? { detail: `The exact command: ${c}` } : {}) };
}
/** Numbers and switches that tell nobody anything. Everything else in a service's question is read: who gets it, how much, and what it says. */
const NOISE = /^(?:(?:thread|conversation|in_reply_to|parent|request|session|idempotency|trace|tracking)_?(?:id|key|token)?|html|is_html|body_type|mime_?type|format|locale|time_?zone|page_?(?:size|token)|cursor|limit|fields|include_\w+)$/i;
/** The question before an agent tool runs. */
export function toolCard(name: string, input: any): Card {
  if (name === "Bash") return commandCard(input?.command);
  const about = plain(input && typeof input === "object" ? Object.entries(input).filter(([k]) => !(k === "id" && "title" in input)).map(([k, v]) => `${k.replace(/_/g, " ")}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join(", ") : input);
  if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(name)) return { text: `Change the file ${plain(input?.file_path ?? input?.notebook_path)}`, doing: "changing a file" };
  const [, server, tool] = name.match(/^mcp__(.+?)__(.+)$/) ?? [, "", name], words = tool!.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase().trim();
  if (server === "wingman") {
    if (tool === "computer" && input?.do) return { text: `${({ open: "Open", send: "Get", save: "Save", quit: "Close", copy: "Put on the clipboard:", lock: "Lock", sleep: "Let sleep" } as Record<string, string>)[input.do] ?? `${String(input.do)[0]!.toUpperCase()}${String(input.do).slice(1)}`} ${plain(input.url ?? input.app ?? String(input.path ?? input.file ?? input.text ?? "").split(/[\\/]/).at(-1))} on your computer`.replace(/\s+/g, " "), doing: "using your computer" };
    if (tool === "screen_task") return { text: `On your device: ${plain(input?.goal)}`, doing: "using your device" };
    const known = toolWords(name, input), what = tool === "ask_tact" ? "Ask the service you named" : words[0]!.toUpperCase() + words.slice(1);
    return { text: `${what}${about ? `. ${about}` : ""}`, doing: known ? lower(known.doing) : "doing that" };
  }
  const service = server ? server.replace(/[_-]+/g, " ").replace(/\b(mcp|server)\b/gi, "").trim() : "";
  const some = input && typeof input === "object" ? Object.entries(input).filter(([k, v]) => !NOISE.test(k) && v !== "" && v != null && v !== false) : [], short = some.length && some.length < Object.keys(input).length ? plain(some.map(([k, v]) => `${k.replace(/_/g, " ")}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join(", ")) : about;
  return { text: `${service ? `${service[0]!.toUpperCase() + service.slice(1)}: ` : ""}${words}${short ? `. ${short}` : ""}`, ...(short !== about ? { detail: `All of it: ${about}` } : {}), doing: service ? `changing something in ${service[0]!.toUpperCase() + service.slice(1)}` : "doing that" };
}
