// What they say about their own Mac or PC, when it is one thing: "open Figma on my computer", "send me the invoice PDF from my Mac", "lock my
// computer". Sitting at it, they leave out where. No model. The rest goes to one, which has the same things as a tool (brain/computers.ts).
import { dial } from "./dials.js";
import { CLOCKED, when } from "./when.js";

export interface Sought { words: string; kind?: "pdf" | "picture" | "video" | "sound" | "spreadsheet" | "presentation" | "document" | "folder"; days?: number; /** Only the newest one is meant. */ last?: true; /** "~/Downloads" */ folder?: string }
export type DeskAsk = { do: "open"; what: string; file?: Sought; /** Number of one that was shown. */ shown?: number } | { do: "send" | "bin"; file: Sought; what: string; shown?: number } | { do: "find"; file: Sought; what: string }
  | { do: "save"; what: string } | { do: "list"; folder: string } | { do: "quit"; app: string } | { do: "apps" } | { do: "look"; ask: string; show?: true } | { do: "volume"; to?: number; by?: number; mute?: boolean } | { do: "media"; what: "playpause" | "next" | "previous" } | { do: "lock" } | { do: "sleep" } | { do: "pasted" } | { do: "how" } | { do: "use"; goal: string } | { do: "folder"; folder: string } | { do: "make"; name: string; folder: string } | Later;
/** What needs nobody there: done by itself at that time, once or again and again. */
export type Timely = Extract<DeskAsk, { do: "open" | "folder" | "quit" | "volume" | "media" | "lock" | "sleep" }>;
export interface Later { do: "later"; ask: Timely; at: number; every?: "day" | "weekday" | "week" }
export interface DeskCtx { /** They sit at a computer that Wingman may use. */ here?: boolean; /** Files that were shown a moment ago, as they were listed. */ shown?: readonly string[]; /** Is this the name of an app there, or of a site? */ known?: (name: string) => boolean }
/** Which of theirs, when they say it. */
export type Which = "mac" | "pc" | undefined;

const PC = "(?:computer|mac(?: ?book)?(?: (?:air|pro|mini|studio))?|imac|pc|laptop|desktop computer|windows (?:computer|pc|laptop|machine))", MINE = `(?:my |the |this |our )(?:other |work |home |own )?${PC}`;
const POLITE = /^(?:(?:please|can you|could you|will you|would you|now|okay|ok|hey|and|then|just|go ahead and|i want you to|i need you to)[, ]+)+/;
const FOLDERS: Record<string, string> = { downloads: "~/Downloads", download: "~/Downloads", desktop: "~/Desktop", documents: "~/Documents", pictures: "~/Pictures", movies: "~/Movies", videos: "~/Videos", music: "~/Music" };
const KINDS: [RegExp, Sought["kind"], /** the word says something about the name too */ boolean?][] = [[/\bpdfs?\b/, "pdf"], [/\bscreen ?shots?\b/, "picture", true], [/\b(?:photos?|pictures?|images?|pics?)\b/, "picture"], [/\b(?:videos?|movies?|recordings?|clips?)\b/, "video"], [/\b(?:songs?|audio files?|mp3s?)\b/, "sound"],
  [/\b(?:spread ?sheets?|excel(?: (?:files?|sheets?))?|csvs?)\b/, "spreadsheet"], [/\b(?:presentations?|power ?points?|slide ?shows?|slide decks?|keynotes?)\b/, "presentation"], [/\bfolders?\b/, "folder"], [/\b(?:word (?:files?|docs?|documents?)|docs?|documents?)\b/, "document"]];
const DAYS: [RegExp, number][] = [[/\b(?:from |of )?today\b/, 1], [/\b(?:from |of )?yesterday\b/, 2], [/\b(?:from |of )?(?:this|the last|the past) week\b/, 7], [/\b(?:from |of )?last week\b/, 14], [/\b(?:from |of )?(?:this|the last|the past) month\b/, 31], [/\b(?:from |of )?last month\b/, 62]];

/** "the newest invoice pdf from last week" as what to look for. Null: nothing is left that a file could be found by. */
export function sought(said: string): Sought | null {
  let s = ` ${said.toLowerCase().replace(/[“”"]/g, "").replace(/\s+/g, " ").trim()} `; const out: Sought = { words: "" }, cut = (re: RegExp) => { const had = re.test(s); s = s.replace(re, " "); return had; };
  const file = s.match(/ ([\p{L}\p{N}_()'& .-]+\.[a-z0-9]{2,5}) $/u)?.[1]; if (file && !/^(?:the|my|a) /.test(file)) return { words: file.replace(/\.[a-z0-9]{2,5}$/, "").trim() };
  if (cut(/ (?:that |which )?(?:i|we)(?:'ve| have)? (?:just )?downloaded\b| (?:in|from) (?:my |the )?downloads?(?: folder)?\b/)) out.folder = "~/Downloads"; if (cut(/ (?:on|in|from) (?:my |the )?desktop(?: folder)?\b/)) out.folder = "~/Desktop"; if (cut(/ (?:in|from) (?:my |the )documents(?: folder)?\b/)) out.folder = "~/Documents";
  if (cut(/ (?:that |which )?(?:i|we)(?:'ve| have)? (?:just )?(?:made|saved|took|taken|wrote|written|worked on|was working on|edited)\b/)) out.last = true;
  for (const [re, n] of DAYS) if (cut(re)) { out.days = n; break; }
  if (cut(/ (?:most recent|latest|newest|last)(?= )/)) out.last = true; if (cut(/ (?:my |the )?downloads?(?= )/)) out.folder = "~/Downloads";
  for (const [re, kind, keeps] of KINDS) if (re.test(s)) { out.kind = kind; if (!keeps) s = s.replace(re, " "); else s = s.replace(/\bscreen ?shots?\b/, "screenshot"); break; }
  s = s.replace(/ (?:files?|things?|stuff|one|ones)(?= )/g, " ").replace(/ (?:called|named|about|with|for|of|from|titled)(?= )/g, " "); while (/^ *(?:the|my|a|an|that|this|all|any|some|me|our|those|these)(?= )/.test(s)) s = s.replace(/^ *(?:the|my|a|an|that|this|all|any|some|me|our|those|these)(?= )/, "");
  out.words = s.replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\b(?:the|my|a|an)\b/g, " ").replace(/\s+/g, " ").trim();
  return out.words || out.kind || out.folder || out.last || out.days ? out : null;
}
/** Both sides the same way: what they say loses its last dots and its "please", and a name of theirs may have a narrow space or a curly mark in it. */
const evened = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”"]/g, "").replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "").replace(/,? (?:please|for me|right now|now|to me|over|here)$/, "").trim();
const named = (what: string, shown: readonly string[] = []): number | undefined => {
  const w = evened(what), i = shown.findIndex(n => evened(n) === w || evened(n.replace(/\.[A-Za-z0-9]{1,5}$/, "")) === w); if (i >= 0) return i;
  const n = ["first", "second", "third", "fourth", "fifth"].findIndex(x => new RegExp(`^(?:the )?${x}(?: (?:one|file))?$`).test(w)); if (n >= 0 && n < shown.length) return n; return /^(?:the )?last one$/.test(w) && shown.length ? shown.length - 1 : /^(?:it|that|this|that one|this one|that file|the file)$/.test(w) && shown.length === 1 ? 0 : undefined;
};
const FILEY = /\b(?:files?|pdfs?|documents?|docs?|spread ?sheets?|folders?|invoices?|receipts?|downloads?|presentations?|slide ?decks?|resumes?|contracts?|excel files?|screen ?shots?)\b/;

/** Something on that computer is meant, whatever it is: "turn on dark mode on my mac". */
export const aboutPc = (said: string): boolean => new RegExp(`\\b(?:on|from|off|in|to|onto) ${MINE}\\b(?!'s? (?:screen|case|charger|battery|price))`, "i").test(said.replace(/[’]/g, "'")) && !/\b(?:connect|sign|log)\b/i.test(said);
export const which = (said: string): Which => /\b(?:mac(?: ?book)?|imac)\b/i.test(said) ? "mac" : /\b(?:pc|windows (?:computer|laptop|machine))\b/i.test(said) ? "pc" : undefined;

export function deskWords(said: string, ctx: DeskCtx = {}): DeskAsk | null {
  // A tap on one of the files that were listed: exactly its name, whatever it looks like.
  const tap = ctx.shown?.length ? said.trim().match(/^(Open|Send me|Delete): ([\s\S]+)$/) : null, hit = tap ? ctx.shown!.indexOf(tap[2]!) : -1; if (tap && hit >= 0) { const what = ctx.shown![hit]!, file = { words: what }; return tap[1] === "Open" ? { do: "open", what, shown: hit } : { do: tap[1] === "Delete" ? "bin" : "send", file, what, shown: hit }; }
  const raw = said.replace(/[’]/g, "'").replace(/\s+/g, " ").trim().replace(/[.!?]+$/, ""); if (raw.length > 300) return null;
  const low = raw.toLowerCase(), u = low.replace(POLITE, "").replace(/,? (?:please|for me|right now|now)$/, ""), orig = raw.slice(low.indexOf(u) < 0 ? 0 : low.indexOf(u)); let m: RegExpMatchArray | null;
  // One of the files that were just listed.
  if (ctx.shown?.length && (m = u.match(/^(open|show me|show|send me|send|get me|get|give me|delete|trash)(?::)? (.+?)(?: (?:to me|over|here))?$/))) { const i = named(m[2]!, ctx.shown); if (i !== undefined) { const what = ctx.shown[i]!, file = { words: what }; return /^(?:delete|trash)$/.test(m[1]!) ? { do: "bin", file, what, shown: i } : /^(?:open|show)/.test(m[1]!) ? { do: "open", what, shown: i } : { do: "send", file, what, shown: i }; } }
  // After file replies, remote commands all need a machine. Reuse PC without
  // narrowing its spelling. At the desk, bare commands still have full context.
  if (!ctx.here && !new RegExp(PC).test(low)) return null;
  if (new RegExp(`^(?:(?:how (?:do|can) (?:i|you)|can (?:i|you)|i want to|let me) )?(?:let (?:you|wingman) (?:use|control|see|onto)|(?:use|control|take over|work on)|give (?:you|wingman) (?:access to|control (?:of|over))) ${MINE}$`).test(low.replace(/^please /, "").replace(/,? please$/, ""))) return { do: "how" };

  // "How do I clean my laptop screen" is a question about computers, not something to do on theirs.
  if (/^(?:how (?:do|does|did|to|much|many|long|old|can i|come)|show me how|tell me how|teach me|why (?:is|does|did) my|where can i|what(?:'s| is) the best)\b/.test(u)) return null;
  // The machine itself.
  if (new RegExp(`^lock ${MINE}(?:'s screen| screen)?$`).test(u) || ctx.here && /^lock (?:the|my|this) screen$/.test(u)) return { do: "lock" };
  if (new RegExp(`^(?:put|send) ${MINE} to sleep$|^(?:sleep|suspend) ${MINE}$`).test(u)) return { do: "sleep" };
  if (new RegExp(`^(?:what(?:'s| is) (?:on|in) (?:${MINE}'s |my |the )clipboard(?: on ${MINE})?|what did i (?:just )?copy on ${MINE})$`).test(u) && (ctx.here || new RegExp(PC).test(u))) return { do: "pasted" };
  // Its screen, with whatever they want to know about it.
  const SCREEN = `(?:${MINE}(?:'s)? (?:screens?|displays?|monitors?)|(?:the |my )?(?:screens?|displays?|monitors?) (?:of|on) ${MINE})`, seen = new RegExp(`\\b${SCREEN}\\b`);
  if (seen.test(u) || ctx.here && /\b(?:on|at|of|see) (?:my|the|this) screens?\b/.test(u)) {
    if (/^(?:show me|show|send me|get me|take|grab|capture)\b/.test(u) && !/\band\b|\bwhat\b/.test(u)) return { do: "look", ask: "", show: true };
    if (/^(?:what|who|where|which|why|how|is|are|do|does|did|can|look|see|read|check|tell|explain|summari[sz]e|help|translate)\b/.test(u)) return { do: "look", ask: orig };
  }
  if ((m = u.match(new RegExp(`^look at ${MINE} and (.+)$`)))) return { do: "look", ask: m[1]! };

  // Something of here goes there.
  if ((m = u.match(new RegExp(`^(?:put|save|send|copy|move|drop|transfer) (?!me |us )(.+?) (?:on|to|onto|over to|down to) ${MINE}$`)))) { const what = orig.slice(u.indexOf(m[1]!), u.indexOf(m[1]!) + m[1]!.length); return /\b(?:sleep|text|message|link|address|url|this page|that page)\b/.test(m[1]!) ? null : { do: "save", what }; }

  // "On my computer" is said, or they sit at it.
  const at = u.match(new RegExp(`^(.+?),? (on|from|off|in) ${MINE}$`)) ?? null, first = at ? null : u.match(new RegExp(`^on ${MINE},? (.+)$`)), on = !!(at || first), core = at ? at[1]! : first ? first[1]! : u, from = at?.[2] === "from" || at?.[2] === "off", own = u.replace(new RegExp(`\\b${MINE}(?:'s)?\\b`), "the"), about = own !== u;
  const say = (part: string) => { const i = low.indexOf(part); return i < 0 ? part : raw.slice(i, i + part.length); };
  if (on || about || ctx.here) {
    for (const x of new Set([core, own.replace(/^((?:un)?mute|silence) the$/, "$1").replace(/^turn (up|down) the$/, "turn the volume $1").replace(/^turn the (up|down)$/, "turn the volume $1")])) {
      if (x === u && !ctx.here) continue; const d = dial(x);
      if (d?.what === "volume") return { do: "volume", ...(d.mute !== undefined ? { mute: d.mute } : d.to !== undefined ? { to: Math.round(d.to * 100) } : { by: Math.round((d.by ?? 0) * 100) }) }; if (d?.what === "sound") return { do: "media", what: "playpause" };
      if (/^(?:skip(?: (?:this|the|that))?(?: (?:song|track|one))?|(?:play )?(?:the )?next (?:song|track|one))$/.test(x)) return { do: "media", what: "next" }; if (/^(?:play )?(?:the )?(?:previous|last) (?:song|track)(?: again)?$|^go back (?:a|one) (?:song|track)$/.test(x)) return { do: "media", what: "previous" };
      if (/^(?:play|start) (?:the |my |some )?music$/.test(x)) return { do: "media", what: "playpause" };
    }
  }
  if (!on && !ctx.here) return null;
  // Said to be done with its mouse and keys. Nothing here may do it on the iPad instead.
  if (/^(?:type|click|press|tap|scroll|double[- ]click|right[- ]click|fill (?:in|out)|select|tick|check the|uncheck|hit)\b/.test(core) && (on || ctx.known?.(core.match(/ (?:in|into|inside|on|to) (?:the |my )?([\w .&+'-]{2,30})$/)?.[1] ?? ""))) return { do: "use", goal: say(core) };
  if (/^(?:what(?:'s| is| apps? (?:is|are)| do i have| have i got)|which apps? (?:is|are)|what programs are) (?:currently )?(?:open|running)(?: right now)?$/.test(core)) return { do: "apps" };
  if ((m = core.match(/^(?:open|show me|show|go to)(?: up)? (?:my |the )?(downloads?|desktop|documents|pictures|movies|videos|music) folder$/))) return { do: "folder", folder: FOLDERS[m[1]!]! };
  // "A new folder called Receipts in my documents." Without a place it is the desktop, where they see it.
  if (on && (m = core.match(/^(?:make|create|add|start)(?: me)? (?:a |an )?(?:new )?folder (?:called|named|for) (.+?)(?: (?:in|on|inside) (?:my |the )?(downloads?|desktop|documents|pictures|movies|videos|music)(?: folder)?)?$/)) && !/\band\b.*\b(?:put|move|copy|send|save)\b/.test(m[1]!)) return { do: "make", name: say(m[1]!).replace(/^["“']|["”']$/g, ""), folder: FOLDERS[m[2] ?? "desktop"]! };
  if ((m = core.match(/^(?:what(?:'s| is| are| files are)|show me(?: what's)?|show|list|open)(?: (?:in|on))? (?:the files (?:in|on) )?(?:my |the )?(downloads?|desktop|documents|pictures|movies|videos)(?: folder)?$/)) && !(m[0].startsWith("open") || !on && /^(?:pictures|videos)$/.test(m[1]!))) return { do: "list", folder: FOLDERS[m[1]!]! };
  // A tab, a window or a document is closed inside its app, which stays.
  if (on && /^close (?:.* (?:in|on|of) \S|(?:the|this|that|my|all|every|other)?(?: \w+)? ?(?:tabs?|windows?|documents?|dialog|pop-?up|sidebar|call)\b)/.test(core)) return { do: "use", goal: say(core) };
  if ((m = core.match(/^(?:quit|close|exit|force quit)(?: out of)? (.+)$/)) && (on || core.startsWith("quit"))) return /^(?:it|this|that|everything|all.*)$/.test(m[1]!) ? null : { do: "quit", app: say(m[1]!).replace(/^(?:the|my) /i, "").replace(/ app$/i, "") };
  if ((m = core.match(/^(?:delete|trash|throw (?:away|out)|remove|bin) (.+)$/)) && on) { const f = sought(m[1]!); return f && (f.words || f.last) ? { do: "bin", file: f, what: say(m[1]!) } : null; }
  if (/^send (?!me\b|us\b|over\b|the\b|my\b|a\b|an\b|this\b|that\b|it\b|those\b|all\b)\S+ (?:the|my|a|an|this|that|those|all) /.test(core)) return null; // to somebody else
  if ((m = core.match(/^(?:send|give|bring|fetch|grab|get|copy|pull|transfer|download|hand)(?: me| over| us)? (.+?)(?: over| to (?:me|you|here|this|my ipad|the ipad|my iphone|my phone))?$/)) && (from || on && /^(?:send|fetch|grab|bring|pull)/.test(core) && !/ to (?!me|you|here|this|my i|the i|my phone)/.test(core))) { const f = sought(m[1]!); return f ? { do: "send", file: f, what: say(m[1]!) } : null; }
  if ((m = core.match(/^(?:find|look for|search for|locate|where(?:'s| is| are)|where did i (?:put|save)|do i (?:still )?have)(?: me)? (.+)$/)) && (on || FILEY.test(m[1]!) && /^(?:find|where|locate|look for)/.test(core) && !/\b(?:online|on the (?:web|internet)|near|template|for sale)\b/.test(core))) { const f = sought(m[1]!); return f ? { do: "find", file: f, what: say(m[1]!) } : null; }
  if ((m = core.match(on ? /^(?:open|launch|start|bring up|pull up|show me|show|go to|switch to|run|play)(?: up)? (.+)$/ : /^(?:open|launch|switch to|bring up|pull up)(?: up)? (.+)$/))) {
    const what = say(m[1]!).replace(/^(?:the|my) (?=\S+ app$)/i, "").replace(/ app$/i, ""); if (/\band\b.+\b(?:type|write|click|send|make|create|search|find|tell)\b/.test(m[1]!) || /^(?:it|this|that|them|those|up)$/.test(m[1]!)) return null;
    // "My budget in Excel" is a file. The app only says what it opens with.
    const inApp = m[1]!.match(/^(.+) (?:in|with|using) ([\w .&+'-]{2,30})$/); if (inApp && ctx.known?.(inApp[2]!)) { const f = sought(inApp[1]!); if (f) return { do: "open", what: say(inApp[1]!), file: f }; }
    const f = FILEY.test(m[1]!) || /\.[a-z0-9]{2,5}$/.test(m[1]!) && !/\.(?:com|org|net|io|app|dev|ai|co|gov|edu|us|tv|me)$/.test(m[1]!) ? sought(m[1]!) : null;
    // Sitting there without saying so, only what is there by that name counts: "pull up my schedule" and "switch to Spanish" are something else.
    if (!on && !f && !ctx.known?.(what) && !/^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(what)) return null; if (!on && f && /^(?:the |my |an? )?(?:e-?mails?|messages?|texts?|notes?)\b/.test(m[1]!)) return null; if (/\band\b/.test(m[1]!) && /\b(?:it|them|then)\b/.test(m[1]!)) return null;
    return { do: "open", what, ...(f ? { file: f } : {}) };
  }
  return null;
}
/** "Open Slack on my computer every weekday at 9", "lock my computer in ten minutes": the same words with a time in them. */
export function deskLater(said: string, now: number, tz: string, ctx: DeskCtx = {}): Later | null {
  const s = said.replace(/[’]/g, "'").replace(/(\d|[ap]\.?m\.?|noon|midnight|day|morning|evening|night|minutes?|hours?),/gi, "$1").replace(/\s+/g, " ").trim().replace(/[.!?]+$/, ""); if (s.length > 200 || !ctx.here && !new RegExp(`\\b${MINE}\\b`, "i").test(s) || !CLOCKED.test(s) && !/\b(?:in|after) .+\b(?:minutes?|mins?|hours?|hrs?)\b/i.test(s)) return null;
  const w = when(s, now, tz), ask = w && deskWords(w.rest.replace(/^[, ]+|[, ]+$/g, "").replace(/ ,/g, ","), { ...ctx, shown: undefined }); return w && ask && timely(ask) ? { do: "later", ask, at: w.at, ...(w.every ? { every: w.every } : {}) } : null;
}
export const timely = (a: DeskAsk): a is Timely => /^(?:open|folder|quit|volume|media|lock|sleep)$/.test(a.do) && !(a.do === "open" && (a.file || a.shown !== undefined));
/** "open Slack on your Mac": what will be done, for a list and for the answer. */
export function sayTimely(a: Timely, word: string): string {
  const on = `on your ${word}`; switch (a.do) {
    case "open": return `open ${a.what} ${on}`; case "folder": return `open ${a.folder.replace(/^~\//, "")} ${on}`; case "quit": return `close ${a.app} ${on}`; case "lock": return `lock your ${word}`; case "sleep": return `put your ${word} to sleep`;
    case "volume": return a.mute !== undefined ? `${a.mute ? "mute" : "unmute"} your ${word}` : a.to !== undefined ? `set the volume ${on} to ${a.to} percent` : `turn the volume ${on} ${(a.by ?? 0) < 0 ? "down" : "up"}`;
    case "media": return a.what === "playpause" ? `play or pause the music ${on}` : `play the ${a.what} song ${on}`; }
}

const PCS = "(?:my|our) (?:\\w+ )?(?:computer|mac(?: ?book)?|imac|pc|laptop)", PLACES = "(?:(?:my|our|the) (?:downloads?(?: folder)?|desktop)|(?:(?:my|our|the) )?(?:downloads|documents|pictures|movies|videos|music) folder)";
const SORTS = "sort|tidy|organi[sz]e|clean(?: up)?|move|rename|arrange|declutter|file away", LOOKS_AT = "watch|look|check|find|read|get|go through|search|keep an eye|monitor|scan|open|collect|use|see|list|track|put|save|send";
/** What its owner lets an agent do on their computer, by one message of theirs. Only that computer or its own folders count, never a drive on the web or the
 *  agent's own folder. A no wins over a yes in the same message, and "ask me first" is a no to doing it alone. Undefined: nothing was said about it. */
export function letsAgent(said: string): { look?: boolean; move?: boolean } {
  const out: { look?: boolean; move?: boolean } = {};
  for (const raw of said.replace(/[’]/g, "'").split(/[.!?\n]+/)) {
    const s = raw.replace(/\b(?:but |and )?(?:don't|do not|never|without) delet\w+(?: (?:any|a)\w*)?/gi, " "), own = new RegExp(`\\b(?:(?:on|in|from|to|onto|of) ${PCS}|${PLACES})\\b`, "i").test(s), whole = new RegExp(`\\b(?:keep|${SORTS}) ${PCS}\\b`, "i").test(s), sorts = new RegExp(`\\b(?:${SORTS})(?:ing|s)?\\b|\\b(?:moving|renaming|tidying|organi[sz]ing|arranging)\\b|\\b(?:tidy|clean|sorted|organi[sz]ed|in order)\\b`, "i").test(s);
    if (/^\s*if you (?:can't|cannot|can not)\b/i.test(s)) continue;
    if (/\b(?:stop|don't|do not|never|no longer|not|without|leave|except|unless|hands off|stay (?:off|away|out)|ask (?:me|first)|check with me)\b/i.test(s)) {
      if (!own && !new RegExp(`\\b(?:files?|folders?|${PCS})\\b`, "i").test(s)) continue; const all = /\b(?:touch|leave|hands off|stay|use|using|access)\b/i.test(s); if (sorts || all) out.move = false; if (!sorts || all) out.look = out.move = false; continue;
    }
    if (/\b(?:google|drive|dropbox|notion|onedrive|icloud|sharepoint|slack|gmail|figma|github|your (?:own )?(?:folder|computer|files))\b/i.test(s)) continue;
    if ((own || whole) && sorts) { out.move ??= true; out.look ??= true; } else if (own && new RegExp(`\\b(?:${LOOKS_AT})\\b`, "i").test(s)) out.look ??= true;
  }
  return out;
}
