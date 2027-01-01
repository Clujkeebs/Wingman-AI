export { planDraft, planningAdvice } from "./planning.js";
import { withdrawal } from "../core/withdrawal.js";
// Winglet: the small open model that comes with the app and runs on the device itself. It only says what it would do. Whether that may happen
// is decided here, by comparing it with the owner's own words: what they didn't say is never done. This file runs in the app as it is (bundled into
// ios/Wingman/Local/mini.js by tools/mini/bundle.mjs), so the tests here test what ships. No network, no clock and no model in it.
import { appLinks } from "../hands/links.js";
import { agenda, onList, span as days, tellAgenda, tellList, tellNext, tellTodos, type Agenda } from "./agenda.js";
import { around, far, tellDevice } from "./around.js";
import { clock, tellDay, tellTime, zoneOf } from "./clock.js";
import { dial, dialed, type Dial } from "./dials.js";
import { plainly } from "./plainly.js";
export { orderFollowUp } from "./order.js";
import { accessQuestion, offlineOnly, declinesLookup as declineInstruction, privateTerms, requestedSearch, topic as publicTopic } from "./research.js";
export { references, privateTerms } from "./research.js";
// Swift calls this again on edited terms at the network boundary. A local
// explanation may be answerable while the same text is barred from leaving.
export const declinesLookup = (text:string) => offlineOnly(text) || declineInstruction(text);
import { orderedAnswer } from "./order.js";
import { quantityAnswer } from "./quantities.js";
import { figures, sums } from "./sums.js";
import { tune, tuned, type Tune } from "./tunes.js";
import { english, plain, timeIn, type Time } from "./abroad.js";
import { duration, mentionsRepeat, sayWhen, scheduleQuestion, when } from "./when.js";
import MINI from "./mini.json" with { type: "json" };

export type Why = "web" | "person" | "screen" | "files" | "hard" | "other" | "unsure";
/** One thing to do with Apple's own interfaces: what the app's DeviceTools understands. */
export interface Step { do: string; tool: string; args: Record<string, unknown>; /** It leaves something behind, like an entry. */ changes: boolean; at?: number; every?: string; /** What they asked, for saying what came of it. */ ask?: any }
export type Plan = { do: "say" | "ask"; text: string } | { do: "pass"; why: Why } | { do: "run"; steps: Step[] };
/** What the owner said, the newest last, and what was answered last. */
export interface Heard { said: string[]; answer?: string }

const flat = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/ß/g, "ss").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
/** Words that carry nothing, and the ones people leave out: "we need milk" is "Buy milk". */
const SMALL = new Set("a an the and or to of for in on at my your our me i it is by with from some any his her their this that buy get go do take der die das den dem ein eine einen im am und zu mein meine kaufen el la los las un una y mi mis tu su al con para comprar le les des du de et mon ma mes au aux acheter".split(" "));
/** Is every word of this theirs? A word may change its ending: "calling" is "call". */
export function theirs(s: string, said: string): boolean {
  const all = flat(said), words = all.split(" "); return flat(s).split(" ").every(w => /^\d+$/.test(w) ? words.includes(w) || words.includes(NUMBERS[Number(w)] ?? "-") : SMALL.has(w) || words.includes(w) || w.length > 3 && all.includes(w) || /[^\u0000-\u024f]/.test(w) && all.includes(w) || words.some(x => x.length > 3 && x.slice(0, 4) === w.slice(0, 4) || x.length > 4 && w.length > 4 && stem(x) === stem(w)));
}
/** "Pagué" is "pagar": what is left without the ending of a verb. */
const stem = (w: string) => w.replace(/(?<=.{3})(?:ando|iendo|ar|er|ir|ue|en|te|e|o|a|t)$/, "");
/** A length alone ("20 minutes", "for half an hour") is that long from now. */
const time = (s: string, now: number, tz: string, alarm: boolean, whole = s): Time | null => { const t = english(s.trim().replace(/[.,!?]+$/, ""), now, tz, whole), long = duration(t.toLowerCase().replace(/^(?:for|in|of) /, "").replace(/ from now$/, "")); return long ? { at: now + long, rest: "" } : timeIn(t, now, tz, alarm, whole); };
const LONG = /\s(?:for|of|fur|por|de|pour) ((?:an?|half an?|\d+(?:\.\d+)?|one|two|three|four|five|ten|fifteen|twenty|thirty|forty|forty[ -]five|sixty|ninety)(?: and a half)? (?:seconds?|secs?|minutes?|mins?|hours?|hrs?)(?: and (?:a half|\d+ minutes?))?)\b/gi;
/** In their words, in that order. "Remind me tomorrow to call mum at 9" has "tomorrow at 9" in it. */
/** The words of a sentence that say when. */
const WHENS = /\b(?:today|tonight|tomorrow|(?:sun|mon|tues|wednes|thurs|fri|satur)day|morning|afternoon|evening|noon|midnight|weekday|weekend|\d{1,2}:\d\d|(?<=\b(?:at|by|around) )\d{1,2}|\d{1,2}(?= ?[ap]\.?m\b)|[ap]\.?m)\b/gi;
const inOrder = (s: string, said: string) => { const words = flat(said).split(" "); let i = -1; return flat(s).split(" ").every(w => (i = words.indexOf(w, i + 1)) >= 0); };

const START = "^(?:(?:hey|hi|ok|okay|so|um|uh|and|also|please|pls|bitte|wingman|well|yeah)[, ]+)*";
/** It sounds like an order and is none, or it is the opposite of one. */
const NOT = new RegExp(`${START}(?:cancel|delete|remove|clear|undo|forget|skip)\\b|\\b(?:don'?t|do not|never|dont|no need to|not going to|didn'?t|instead of)\\b(?! (?:let me )?forget)|\\b(?:nicht|kein(?:e|en|en)?)\\b(?! vergessen)|\\bno (?:me |le )?(?:pongas|crees|recuerdes|anadas|agregues|apuntes|bajes|subas|aumentes|reduzcas)\\b|\\bne .{1,20} pas\\b`, "i");
const ASKS = new RegExp(`${START}(?:how|why|what|what'?s|which|who|whose|where|when|did|does|is|are|was|were(?! (?:out|low|running|all out|nearly|almost)\\b)|should|may i|can i|could i|do i|do you|have i|wie|warum|wieso|wer|wo|wann|welche\\w*|como|por que|que|quien|cuando|comment|pourquoi|qui|quand|est ce)\\b`, "i");
const WORDS_WORK = new RegExp(`${START}(?:can you |could you )?(?:summari[sz]e|resume (?:este|esta|el|la|lo|esto)|resumir|traduc[ei]|traduire|traduis|ubersetze|fasse zusammen|translate|rewrite|rephrase|shorten|explain|proofread|correct|fix|reply|answer|read|write|draft|describe|say|spell|define|continue|make (?:this|it) (?:shorter|nicer|better|friendlier))\\b`, "i");
// Treat text being edited or quoted as data, even when it looks like a list of device commands.
function textTask(said: string): boolean {
  const words = plain(said.trim());
  return WORDS_WORK.test(words) || /^(?:.{0,45}\b)?(?:summari[sz]e|translate|rewrite|rephrase|proofread|summary of|explain this|check this|analy[sz]e this)\b/.test(words)
    || /^(?:forwarded |copied |pasted )?(?:e-?mail|message|text|note|article|transcript|webpage)(?: from .{1,60})?\s*[:\n]/.test(words);
}
/** Things that are in the evening unless they say another time. */
const EVENING = /\b(?:dinner|supper|date night|drinks|party|concert|gig|movies?|cinema|theat(?:er|re)|abendessen|abendbrot|kino|konzert|feier|cena|cenar|fiesta|concierto|cine|diner|souper|soiree|cinema|spectacle)\b/;
/** What is true only today. A model that was made months ago can't know it, and a small one makes it up. */
const TODAYS = /\b(?:weather|forecast|raining|snowing|temperature (?:outside|in|today|now)|news|headlines?|scores?|who won|who'?s winning|stock|share price|price of|how much (?:is|does|are)|cheapest|exchange rate|traffic|flights?|latest|newest|right now|currently|open (?:now|today|late)|today'?s|this week'?s|near me|wetter|regnet|nachrichten|aktuell\w*|clima|tiempo hace|noticias|precio de|meteo|actualites|prix d[eu])\b/i;
function marketQuote(input: string): boolean {
  return /^what(?:'s| is| are) (?:the going rate for |.{1,80} (?:trading (?:at|for)|selling for|worth (?:today|now|currently))\b)/.test(input.trim().toLowerCase().replace(/’/g, "'").replace(/\s+/g, " "));
}
// A public lookup is a separate, user-confirmed operation. A generated
// plan must not skip it and execute only the later instruction. Match the
// request at its start so explanations and quoted examples stay prose.
/** Local text output only. A code request must never enter the tool decoder.
 * Execution needs a separate, capable workspace and an explicit decision. */
export function codeRequest(input: string): "draft" | "execution" | "" {
  const t = input.trim().toLowerCase().replace(/\s+/g," ")
    .replace(/^(?:please )?(?:(?:can|could|would|will) you (?:please )?)?(?:help me )?/,"");
  const match = /^(code|implement|program|write|draft|generate|create|make|build|refactor|debug) (?:me )?(?:(?:a|an|the|this|my) )?(.+)$/.exec(t);
  if (!match) return "";
  const what = match[2]!;
  if (/^((?:short|simple|sample) )*script (?:for|about|where|starring) (?:a |an |the |my |our )?(?:short |youtube |tv )?(?:film|movie|video|show|play|episode|ad|podcast|commercial|skit)\b/.test(what)) return "";
  if (!/^(?:(?:short|small|simple|one[ -]page|sample|basic|example|single[ -]file) )*(?:swift(?:ui)?|typescript|javascript|python|html|css|sql|rust|kotlin|react|function|script|unit test|code snippet|web page|website)\b/.test(what)
      && !/\bin (?:swift(?:ui)?|typescript|javascript|python|html|css|sql|rust|kotlin|react)\b/.test(what)) return "";
  if (/\b(?:publish|deploy|execute|push|commit|install|upload|run|merge|send|delete|pay|charge|buy|transfer)\b|\b(?:my|our|this) (?:repo(?:sitory)?|computer|files?|project|server|account)\b/.test(what)) return "execution";
  return "draft";
}

// Preserve the text for display. Only the clause boundary detector ignores
// quoted words, so a query like “press return and open Maps” stays searchable.
function querySyntax(input: string): string {
  return input.replace(/"[^"\n]*"|“[^”\n]*”/gu, " subject ")
    .replace(/\bopen[ -]source\b/gi, "opensource");
}

function openingQuestion(text: string): boolean {
  return /^check (?:if|whether) .{1,90} (?:is|are) (?:still )?(?:open|closed|running|delayed)\b/.test(text);
}

function compoundLookup(input: string): boolean {
  const words = querySyntax(input).toLowerCase()
    .normalize("NFKD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim()
    .replace(/^(?:hey wingman |wingman )?(?:please )?(?:(?:can|could|would|will) you (?:please )?)?/, "");
  const explicit = /^(?:(?:go )?search|look up|(?:look|check) online|(?:check|browse|use) the (?:web|internet)|browse (?:online|wikipedia|bing news)|go online|google|do (?:a web|an internet) search)\b/.test(words);
  const discover = /^(?:find|get(?: me)?|look for|read|give me|show me|check|compare|research)\b/.test(words);
  if (!explicit && !discover) return false;
  // Only split a second instruction. “Find my calendar” isn't a web
  // request. A trailing “online” can qualify the combined instruction.
  const action = /\b(?:and|then|also|afterwards)\b\s*(?:(?:then|afterwards|please) ){0,3}(?:open|launch|send|share|forward|post|publish|purchase|buy|sell|order|call|delete|add|set|remind|schedule|run|install|reserve)\b/;
  // "and email encryption" is a subject. "then email…" or "and email
  // me the list" is a second instruction.
  const ambiguous = /\b(?:(?:then|also|afterwards) (?:please )?(?:book|email|text|pay)|and (?:please )?(?:email|text|book|pay) (?:(?:[\p{L}'-]+ )?(?:a|an|the|it|that|this)|one|two|them|my|our|for|me|us|him|her|online))\b/u;
  const clauses = flat(words.replace(/[&;.!?,:—–]+(?=\s|$)/g, " and "));
  // An action with a destination or object belongs to a separate request.
  // Keep noun phrases such as "upload and download speeds" searchable.
  const followUp = /\b(?:and|then|also|afterwards) (?:(?:then|please) ){0,2}(?:(?:download|save|print) (?:a|an|the|it|this|them|those|all|each|one)|(?:create|make) (?:a |an |the )?(?:reminder|event|alert|appointment|task|calendar entry)|put (?:it|that|them) (?:in|on) (?:my |the )?calendar)\b/;
  const boundary = action.exec(clauses) ?? ambiguous.exec(clauses) ?? followUp.exec(clauses);
  if (!boundary) return false;
  if (explicit || /\b(?:online|on the (?:web|internet))$/.test(clauses)) return true;
  // Punctuation in "..., then book it" introduces an extra "and" above.
  const subject = clauses.slice(0,boundary.index).trimEnd().replace(/ and$/, "");
  // Keep a recognized read request distinct from a second action even
  // when the subject is a ferry timetable rather than an explicit web query.
  if (openingQuestion(subject) || requestedSearch(subject)) return true;
  return /\b(?:online|web|internet|headlines?|news|weather|forecast|prices?|fares?|rates?|docs|documentation|official|websites?|links?|guides?|near me|flights?|trains?|hotels?|hostels?|restaurants?|tickets?|buses|under|below)\b/.test(subject);
}

export function topic(input: string): string {
  return compoundLookup(input) || withdrawal(input) ? "" : publicTopic(input);
}

/**
 * Used only after the exact device shortcuts. Never grants a tool, opens a site
 * or supplies a query. "lookup" offers a review step, "question" is prose only.
 * "access" explains the search controls without attempting a lookup.
 */
export function conversation(input: string): "question" | "lookup" | "access" | "other" {
  if (accessQuestion(input)) return "access";
  if (declineInstruction(input) || compoundLookup(input) || withdrawal(input)) return "other";
  const q = input.trim().toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ")
    .replace(/^(?:please |(?:can|could|would) you (?:please )?)(?=explain |tell me |describe |look up |look online |search |find |show me |look for |check online |check (?:if|whether) )/, "");
  if (!q || /\b(?:my|our|your|this) (?:next |last |open |reading |bank |private )?(?:calendar|appointments?|schedule|events?|alarms?|timers?|reminders?|list|screen|clipboard|contacts?|messages?|inbox|emails?|mail|photos?|files?|location|notifications?|account|tasks?)\b/.test(q)
      || /\b(?:and|then|also|afterwards) (?:then )?(?:send|call|buy|sell|post|publish|order|open|delete|add|remind|set|schedule|install|run)\b/.test(querySyntax(q))
      || /^(?:what(?:'s| is) (?:the )?time|what time is it|what(?:'s| is) [-+.$\d])/.test(q)) return "other";

  if (/^(?:do not|don't|never) (?:use the (?:internet|web)|look up|go online|check online|search)\b/.test(q)) return "other";
  if (offlineOnly(input)) return /^(?:explain|what|how|why|who|when|which|can i|is|are|tell me|describe)\b/.test(q) ? "question" : "other";
  if (requestedSearch(input)) return "lookup";
  // These are invitations to edit a search, never permission to send it.
  if (/^(?:search (?:the (?:web|internet|news) |online |for |news )|look (?:up |online for )|check online for |google )/.test(q)) return "lookup";
  const personal = /\b(?:my|our|from me)\b/.test(q);
  const searchRequest = /^(?:find |look for |show me |check (?:if|whether) )/.test(q);
  const publicResource = openingQuestion(q) || /\b(?:sources?|official|guides?|tutorials?|documentation|docs|links?|recipe|in stock|availability|sales|best deal|background on)\b/.test(q);
  const headlines = /^(?:read |give me |show me )?(?:the )?(?:(?:latest|breaking|recent|today'?s|this week'?s) )?(?:top )?(?:news|headlines?|updates (?:on|about)|coverage of|reports on)\b/.test(q);
  // A trailing noun like "headlines" does not override a verb like "mute".
  const livePrice = /^what(?:'s| is| are) (?:the )?(?:current|live|latest) [\p{L}\d -]{1,48} (?:prices?|fares?|rates?)\b/u.test(q);
  const bulletin = livePrice || /^(?:new developments in |current (?:price|value|rate|cost) of )/.test(q);
  if (!personal && (marketQuote(q) || headlines || bulletin || searchRequest && publicResource)) return "lookup";

  const asks = /^(?:(?:and |but )?(?:what|why|who|where|when|which|how|is|are|was|were|has|does|do|did|could|can|would|will|should)\b|explain\b|tell me\b|describe\b)/.test(q)
    || /^have\b.*\?$/.test(q);
  if (/^(?:can|could|would) you (?:please )?help me understand\b/.test(q) &&
      !/\b(?:send|pay|set|schedule|create|buy|open|book|order|post|publish|delete|live|current|today)\b/.test(q)) return "question";
  if (/^(?:can|could|would|will) you\b/.test(q)) return "other";
  if ((asks || /^(?:find |any |show me )/.test(q)) &&
      (/\b(?:latest|newest|right now|today|currently|last night|yesterday|tonight|near me|this (?:week|month|morning|afternoon|evening)|breaking news|headlines|updates on|available yet|who won|who's winning|live (?:score|price|rate|exchange)|current (?:price|value|status|rate|exchange|cost|market)|price of|trading at|worth now)\b/.test(q)
       || /\b(?:weather|forecast|traffic|score|news|floor price|exchange rate|how much (?:is|does|are))\b/.test(q)
          && !/^why (?:does|do) (?:the )?news\b/.test(q)
          && !/^(?:explain |what (?:does|is a[n]?) |how (?:do|does) |how did |(?:is|are|does|do) .{1,60} ever )/.test(q))) return "lookup";

  if (asks || /^[a-z][a-z0-9-]{1,24}\?$/.test(q) && !/^(?:yes|no|ok|stop|cancel|open|send|undo|again|continue|confirm|approve|delete)\?/.test(q)) return "question";
  return "other";
}
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const text = (v: unknown, most = 200) => typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, most) : "";
const iso = (at: number) => new Date(at).toISOString().replace(/\.\d+Z$/, "Z");
const Title = (s: string) => s.replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, "").replace(/^(?:to|that i (?:have|need) to|zu|que) /i, "").replace(/^./u, c => c.toUpperCase());

/** The words it is asked with, the form it answers in, and how sure it has to be. Measured together with the model: tools/mini/RESULTS.md. */
export const SETUP: { system: string; grammar: string; limit: number; sayLimit?: number; model: { file: string; bytes: number; sha256: string; [k: string]: unknown } } = MINI;
/** All of it at once, as the app asks: was it sure enough, and may it happen? */
export function judge(raw: string, pieces: Piece[], heard: Heard, now: number, tz: string): Plan { const p = plan(raw, heard, now, tz); return p.do === "pass" || p.do === "ask" || sure(pieces) >= SETUP.limit && (p.do !== "say" || calm(pieces) >= (SETUP.sayLimit ?? -99)) ? p : { do: "pass", why: p.do === "say" ? "hard" : "unsure" }; }
/** An answer from before as it would have written it, so that it goes on in the same form. */
export const form = (answer: string): string => answer ? JSON.stringify({ do: "say", text: answer.replace(/\s+/g, " ").slice(0, 600) }) : "";
export const undoes = (s: string): boolean => new RegExp(`${START}(?:undo(?: (?:that|it|this))?|take (?:that|it) back|never ?mind(?: that)?|no,? undo (?:that|it)|mach das ruckgangig|ruckgangig|deshaz(?:lo)?|annule(?: ca)?)[.!]*$`, "i").test(plain(s).trim());

/** A correction at the end of a single utterance takes precedence over its first clause.
 *  A standalone undo still belongs to the undo handler. Never complete a missing title. */
export { agentIntent } from "./withdrawal.js";
export const checkIntent = (text: string): string => withdrawal(text) ?? "";
export function holdCommand(said: string): string | null {
  const held = withdrawal(said); if (held) return held;
  const t = flat(said).replace(/^(?:hey wingman |wingman )?(?:please )?/, "");
  if (/\s(?:never ?mind|(?:no|wait|actually|sorry) (?:please )?(?:stop|cancel(?: it| that)?|forget (?:it|that)|don t(?: do (?:it|that))?|do not(?: do (?:it|that))?|never ?mind))$/.test(t))
    return "I didn’t run that.";
  if (/^(?:(?:can|could|would) you (?:please )?)?(?:remind me|i need a reminder|(?:add|set|create) (?:me )?(?:a )?reminder)(?: to| about| of| that| for)?$/.test(t))
    return "I need the rest of the reminder. What should I remind you about?";
  if (/^(?:add|create|put|make)\b.*\b(?:item|task|list|event|reminder|note|timer|alarm)\b.*\b(?:called|named|titled)$/.test(t))
    return "I need a name. What should I call it?";
  return null;
}

// Kept separate from the dictation preflight. A paired server has
// different capabilities. This only governs the local shortcut and judge.
function localHold(said: string): string | null {
  if (declineInstruction(said)) return "I didn’t run a search.";
  const held = holdCommand(said);
  if (held) return held;
  // The speech normalizer strips "maybe". Check an unresolved suggestion
  // before either the instant shortcut or the model can treat it as consent.
  if (/^(?:(?:hey|wingman|well|so|please) )*maybe (?:open|launch|start|go to|pull up|bring up|switch to)\b/.test(flat(said)))
    return "Nothing opened. To launch an app now, say “Open” and its name.";
  return compoundLookup(said)
    ? "Nothing ran. Ask me to search first, then decide what to do with the results." : null;
}

/** What needs no model: sums, the clock, the calendar, the list, sound and light, plain reminders and timers. The same code answers these on the
 *  server, right every time and at once. Null: it is something else, or not certain. */
export function first(said: string, now: number, tz: string): Plan | null {
  const held = localHold(said); if (held) return { do: "say", text: held };
  const own = plainly(said), t = own.replace(/[.!?]+$/, "").trim(), u = t.toLowerCase().replace(/’/g, "'"), say = (text: string | null): Plan | null => text ? { do: "say", text } : null, run = (...steps: Step[]): Plan => ({ do: "run", steps }), does = (d: string, tool: string, args: Record<string, unknown>, more: Partial<Step> = {}): Step => ({ do: d, tool, args, changes: false, ...more });
  if (!u || u.length > 200 || NOT.test(plain(u))) return null;
  if (textTask(said)) {
    // Only an entire read-only list request can pass the quotation guard.
    if (!/^read (?:(?:back )?(?:the )?(?:items|tasks) (?:on|in) |me )?(?:my|the|our) [a-z'-]+(?: [a-z'-]+)? list(?:,? please)?$/.test(u)) return null;
    const a = agenda(u, t);
    return a?.what === "list" ? run(does("todos", "todos", { list: a.on }, { ask: a })) : null;
  }
  // Ordinary device commands work with either model, even when none is loaded.
  if (/^(?:what can you do(?: offline| locally| on this (?:device|ipad|iphone))?|help me get started)$/.test(u))
    return say("I can check your calendar, add reminders, set timers and open apps. With a model installed, I can also write drafts, plans and code.");
  if (/^(?:which|what) (?:tasks|reminders|to-?dos|items) (?:are (?:left|open|unfinished|remaining)|remain|do i (?:still )?have)$/.test(u))
    return run(does("todos", "todos", {}, { ask: { what: "todos" } }));
  const under = u.match(/^(?:which|what) (?:items|tasks|reminders) (?:remain|are left) (?:under|on|in) (?:my |the )?([a-z'-]{2,36})(?: list)?$/);
  if (under) return run(does("todos", "todos", { list: under[1] }, { ask: { what: "list", on: under[1]! } }));
  const pair = t.match(/^(?:add|make|create) (?:two|2) (?:tasks|reminders|to-?dos)[,:]? ([^,;:!?]{2,70}) and ([^,;:!?]{2,70})$/i);
  if (pair && !WHENS_IN.test(u) && pair[1]!.toLowerCase() !== pair[2]!.toLowerCase() &&
      pair.slice(1).every(x => !/\b(and|then|or|if|unless|list|every|after|before|when|instead|cancel|stop|except)\b/i.test(x)))
    return run(...pair.slice(1).map(title => does("todo", "add_todo", { title: Title(title) }, { changes: true })));
  const single = t.match(/^(?:add|make|create|new|set) (?:me )?(?:(?:a|one) )?(?:task|reminder|to-?do)(?: (?:called|named|to|for)|:) (.{2,140})$/i);
  if (single && !/\b(?:list|then|and|instead|cancel|delete|every|unless|if|when|after|before)\b/i.test(single[1]!)) {
    const proposed = first("Remind me to " + single[1], now, tz);
    if (proposed?.do === "run" && proposed.steps.length === 1 && proposed.steps[0]?.tool === "add_todo") return proposed;
  }
  const copy = t.match(/^copy (?:the (?:words|text) |this(?: text)?: )([^;\n]{1,160})$/i);
  if (copy && !/\b(?:clipboard|my|from (?:the |my )?(?:screen|file|photos|notes|email)|and then|and (?:send|paste|open|post|add)|it|this|that|them|last (?:answer|message))\b/i.test(copy[1]!)
      && !/[.!?]$/.test(own)) return run(does("copy", "copy", { text: copy[1] }, { changes: true }));
  const quantity = orderedAnswer(said) ?? quantityAnswer(u);
  if (quantity) return say(quantity);
  const greeting = u.match(/^(hi|hello|hey|good morning|good afternoon|good evening)(?:,? (?:there|wingman|winglet))?$/);
  if (greeting) return say(`${Title(greeting[1]!)}! What would you like to work on?`);
  if (/^(?:thanks|thank you)(?: so much| a lot)?$/.test(u)) return say("You’re welcome!");
  if (/^(?:(?:show|read|list)(?: me)? (?:all )?(?:my |the )?alarms|(?:do i have|are there)(?: any)? alarms(?: set)?|what alarms (?:do i have|are set)|which alarms are (?:on|set|enabled))$/.test(u))
    return run(does("alarms", "alarm", { do: "list" }));
  const sum = sums(u.replace(/^tell me (?:what|how much) /, "")); if (sum) return say(sum); if (/^what(?:'s| is) the time$|^what time is it$|^time$|^wie spat ist es$|^que hora es$|^quelle heure est il$/.test(plain(u).replace(/[-']/g, m => m === "'" ? m : " "))) return say(`It’s ${new Date(now).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" })}.`);
  if (/^what(?:'s| is) (?:the |today'?s )?(?:date|day)(?: (?:is it )?today)?$|^what day is (?:it|today)$/.test(u)) return say(`It’s ${new Date(now).toLocaleDateString("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric" })}.`); const c = clock(u.replace(/^how late is it in /, "what time is it in "), figures); if (c) { if (c.what === "time") { const z = zoneOf(c.place); return z ? say(tellTime(c.place, z, tz, now)) : null; } return c.what === "until" || c.what === "weekday" ? say(tellDay(c, tz, now)) : null; }
  if (/\b(?:lights?|lamps?|colou?rs?) (?:in|of) (?:the|my)\b|\b(?:new|email) contact\b|^play (?:twenty questions|a game)\b/.test(u)) return null; const d = dial(u); if (d) return run(does("dial", "dial", d.what === "sound" ? { turn: "sound", play: d.play } : d.what === "light" ? { turn: "light", on: d.on } : { turn: d.what, ...(d.to != null ? { to: d.to } : {}), ...(d.by != null ? { by: d.by } : {}), ...(d.mute != null ? { mute: d.mute } : {}) }, { ask: d })); const m = tune(u, t); if (m) return run(does("music", "music", { ...m }, { ask: m }));
  const o = around(u); if (o) return o.what === "device" ? run(does("device", "around", { do: "device" }, { ask: o })) : o.what === "near" && !o.go ? run(does("find", "around", { do: "near", what: o.of, nearest: o.nearest })) : o.what === "way" && o.to ? run(does("way", "around", { do: "way", to: o.to, walking: o.walk }, { ask: o })) : null;
  const open = u.match(/^(?:open|launch|start|go to) (?:up )?(?:the |my )?(.{2,40}?)(?: app)?$/), urls = open ? appLinks(open[1]!) : []; if (urls.length) return run(does("open", "open", { urls, name: t.slice(-open![1]!.length - (/ app$/i.test(t) ? 4 : 0)).replace(/ app$/i, "") }));
  const long = t.match(/^(?:(?:set|start|make|give me|begin)(?: me)?(?: an?| the)? )?(?:(.{4,40}?) timer|timer (?:for|of|on) (.{4,40}))$/i) ?? t.match(/^(?:set|start|make|give me)(?: me)? (?:a|the) timer (?:for|of|on) ()(.{4,40})$/i), ms = long ? duration(figures((long[1] || long[2])!.toLowerCase().replace(/-/g, " "))) : null; if (ms) return run(does("alarm", "alarm", { do: "set", at: iso(now + ms), title: "" }, { changes: true, at: now + ms }));
  const wake = t.match(/^(?:wake me(?: up)?|(?:set|make)(?: me)?(?: an?| the)? alarm)(?: for)? (.{1,40})$/i); if (wake) { const p = plan(JSON.stringify({ do: "alarm", when: wake[1], title: "" }), { said: [t] }, now, tz); return p.do === "run" ? p : null; }
  const mind = t.match(/^(?:remind me|i need a reminder|set (?:me )?a reminder) (?:to |about |of |that )?(.{2,160})$/i); if (mind && !mentionsRepeat(mind[1]!) && !/\b(?:when|if|after|before|until|unless|and (?:then )?(?:set|wake|call|text|open|play|add|put|remind))\b/i.test(mind[1]!)) { const at = when(mind[1]!, now, tz), title = Title(at ? at.rest : mind[1]!); return title.length < 2 || at && when(title, now, tz) || !at && WHENS_IN.test(mind[1]!) || /^(?:this|that|it|these|those)\b(?: \w+)?$|^(?:something|a thing|one thing)$|^(?:i|how|what|who|why|where|(?:the |my )?(?:reminders|alarms))\b/i.test(title) ? null : run(does("todo", "add_todo", { title, ...(at ? { due: iso(at.at) } : {}) }, { changes: true, ...(at ? { at: at.at } : {}) })); }
  const a = agenda(u, t); if (!a) return null;
  if (a.what === "agenda") { const s = days(a, now, tz), look = does("events", "events", { from: iso(s.from), to: iso(s.to) }, { ask: { ...a, s } }); return a.todo ? run({ ...look, ask: { ...look.ask, todo: false } }, does("todos", "todos", {}, { ask: { what: "todos" } })) : run(look); }
  if (a.what === "next") return run(does("events", "events", { from: iso(now), to: iso(now + 7 * 86_400_000) }, { ask: a })); if (a.what === "todos") return run(does("todos", "todos", {}, { ask: a })); if (a.what === "list") return run(does("todos", "todos", { list: a.on }, { ask: a }));
  if (a.what === "add") { const at = a.due ? when(a.due, now, tz) : null; return a.due && (!at || at.rest) ? null : run(does("todo", "add_todo", { title: a.title, ...(at ? { due: iso(at.at) } : {}) }, { changes: true, ...(at ? { at: at.at } : {}) })); }
  if (a.what === "onlist") return a.titles.length > 12 ? null : run(...a.titles.map(x => does("todo", "add_todo", { title: Title(x), list: a.on }, { changes: true }))); if (a.what === "done") return run(does("done", "finish", { title: a.which }, { changes: true })); return null;
}
const WHENS_IN = /\b(?:today|tonight|tomorrow|(?:sun|mon|tues|wednes|thurs|fri|satur)day|morning|afternoon|evening|noon|midnight|weekend|next|later|\d{1,2}(?::\d\d)?|(?:january|february|march|april|june|july|august|september|october|november|december)|(?:first|second|third|\w+th) of)\b/i;

/** From what the model wrote to what may happen. Anything that isn't surely what they meant becomes a question or goes to the larger AI. */
export function plan(raw: string, heard: Heard, now: number, tz: string): Plan {
  const held = localHold(heard.said.at(-1) ?? ""); if (held) return { do: "say", text: held };
  let a: any; try { a = JSON.parse(raw); } catch { const t = sofar(raw).trim(); a = t.length > 60 ? { do: "say", text: `${t.replace(/\s+\S*$/, "")} …` } : null; } const pass = (why: Why): Plan => ({ do: "pass", why }); if (!a || typeof a !== "object") return pass("unsure");
  if (a.do === "say") { const t = typeof a.text === "string" ? a.text.trim() : "", said = heard.said.at(-1) ?? ""; return !t ? pass("unsure") : TODAYS.test(plain(said)) && !WORDS_WORK.test(plain(said)) && said.length < 300 ? pass("web") : { do: "say", text: t }; } if (a.do === "ask") { const t = text(a.text, 300); return t ? { do: "ask", text: t } : pass("unsure"); }
  if (a.do === "pass") return pass(/^(?:web|person|screen|files|hard|other)$/.test(a.why) ? a.why : "other");
  if (textTask(heard.said.at(-1) ?? "")) return pass("unsure");
  // A public lookup belongs to the review sheet even if a caller skips
  // the shortcut pass and supplies a confident device-tool proposal.
  const current = heard.said.at(-1) ?? "";
  if (/^(?:search|google|browse|look|find|show|check|research|compare|go online|use the)\b/i.test(plainly(current)) && conversation(current) === "lookup") return pass("web");
  const list: any[] = a.do === "steps" ? Array.isArray(a.list) ? a.list : [] : [a]; if (!list.length || list.length > 4 || list.some(x => !x || typeof x !== "object" || /^(?:steps|ask|pass|say)$/.test(x.do))) return pass("unsure");
  const request = plain(heard.said.at(-1) ?? "");
  if (/^(?:please )?(?:open|launch) .+ and (?:then )?(?:add|put|set|remind|play|start)\b/.test(request)
      && (list.length < 2 || list[0]?.do !== "open")) return pass("unsure");
  const steps: Step[] = []; for (const x of list) { const s = step(x, heard, now, tz, list.length === 1); if ("tool" in s) steps.push(s); else return s.do === "say" && list.length > 1 ? pass("other") : s; }
  if (steps.some(s => s.tool === "open") && !opensMatch(current, steps)) return pass("unsure");
  // The same twice, or a sentence with one thing in it that became several, is a slip.
  if (new Set(steps.map(s => JSON.stringify([s.tool, s.args]))).size < steps.length) return pass("unsure"); return { do: "run", steps };
}

// Keep lookup of a proposed destination identical to the lookup of the
// user's words. No fuzzy title matching or app name from an earlier turn.
function openDestination(what: string) {
  const name = plain(what).replace(/^(?:the|my|l|die|das|den|der|meine?|la|el|le|les|los|mis?|mon|mes) /, "").replace(/ app$/, "");
  const settings = /^(?:bluetooth|wi ?-?fi|wlan|airplane mode|flugmodus|notifications|battery|screen time|vpn)$/.test(name)
    || /^(?:(?:bluetooth|wi ?-?fi|wlan|airplane mode|notifications|battery|screen time|vpn|display|privacy|general|accessibility|keyboard|sound|location|cellular|mobile data|security) )?(?:settings?|einstellungen|ajustes|reglages)$/.test(name);
  const urls = appLinks(OWN_NAMES[name] ?? (settings ? "settings" : name));
  return { urls, name: settings ? "Settings" : what };
}

// Proposals only narrow an utterance. Never derive an additional step
// from the text. Check every destination before handing out any steps.
function opensMatch(said: string, steps: Step[]): boolean {
  const seen = new Set<string>();
  const launch = /^(?:open(?: up)?|launch|go to|start|bring up|pull up|switch to|offne(?: mal)?|starte|ouvre|lance|abre|inicia) /;
  const words = plain(plainly(said)).replace(/[.?!]+$/, "")
    .replace(/^i (?:want|need) to (?:pair|connect|configure|adjust) [^,;]+, (?=bring up )/, "");
  const parts = words.split(/\s*[,;]\s*(?:(?:and )?then |and )?| (?:and then|then|and|und|et|y) /);
  if (parts.length !== steps.length) return false;
  for (const [i, s] of steps.entries()) {
    const clause = parts[i]!.replace(/^please /, "");
    const explicit = launch.test(clause);
    const target = openDestination(clause.replace(launch, ""));
    if (s.tool !== "open") {
      // Dropping one requested opening or replacing it with another tool
      // isn't an acceptable partial result.
      if (explicit || target.urls.length) return false;
      continue;
    }
    if (!explicit && steps[i-1]?.tool !== "open") return false;
    // “Remind me to pack and open Maps” can be a single reminder title.
    if (steps.slice(0,i).some(p => /^(?:todo|event|alarm|copy)$/.test(p.do))) return false;
    if (!target.urls.length || JSON.stringify(s.args.urls) !== JSON.stringify(target.urls)) return false;
    for (const url of target.urls) {
      if (seen.has(url)) return false;
      seen.add(url);
    }
  }
  return true;
}

function step(a: any, heard: Heard, now: number, tz: string, only: boolean): Step | Plan {
  const pass = (why: Why): Plan => ({ do: "pass", why }), ask = (t: string): Plan => ({ do: "ask", text: t }), said = heard.said.at(-1) ?? "", all = heard.said.slice(-3).join(" . "), title = text(a.title), what = text(a.what), place = text(a.place), list = text(a.list, 60).replace(/^(?:my|the) | list$/gi, "");
  if ([title, /^(?:music|open|find)$/.test(a.do) ? what : "", place, list].some(s => s && !theirs(s, all))) return pass("unsure"); const does = (tool: string, args: Record<string, unknown>, more: Partial<Step> = {}): Step => ({ do: String(a.do), tool, args, changes: false, ...more });
  if (/^(?:open|copy|music|dial)$/.test(a.do) && (NOT.test(plain(said)) || ASKS.test(plain(said)))) return pass("unsure");
  if (/^(?:todo|event|alarm|done)$/.test(a.do) && (NOT.test(plain(said)) || ASKS.test(plain(said)) || WORDS_WORK.test(plain(said)) || said.length > 400 || /\n/.test(said.trim()))) return pass("unsure");
  // The time: their words, read by the clock here. The whole sentence has to give the same one, or something was left out.
  let t: Time | null = null; const w = text(a.when, 80), alarm = a.do === "alarm";
  if (/^(?:todo|event|alarm)$/.test(a.do)) {
    if (alarm) {
      const clarify = scheduleQuestion(said, true);
      if (clarify) return ask(clarify);
    }
    if (w && !inOrder(w, all)) return pass("unsure"); t = w ? time(w, now, tz, alarm, said) : null;
    // "Before March", "when I'm home": no moment, but worth keeping in their words.
    if (a.do === "todo" && !t && title && /^(?:before|after|when|once|until|by the|bis|vor|nach|wenn|sobald|antes|despues|cuando|avant|apres|quand)\b/i.test(plain(w))) return does("add_todo", { title: `${Title(title)} ${w}`, ...(list ? { list } : {}) }, { changes: true });
    // Nobody has dinner at seven in the morning: a bare hour from one to seven in the calendar is after noon.
    if (a.do === "event" && t && !/\b(?:[ap]m|morning|noon|midnight)\b|\d ?[ap]\.? ?m\b|\b(?:0\d|1[3-9]|2\d):\d\d\b/i.test(english(w, now, tz, said)) && /\b(?:at |by |around )?[1-7](?::\d\d)?\b/.test(english(w, now, tz, said)) && Number(new Date(t.at).toLocaleTimeString("en-US", { timeZone: tz, hour: "2-digit", hourCycle: "h23" })) < 8) t = { ...t, at: t.at + 12 * 3_600_000 };
    // And nobody has dinner at eight in the morning.
    if (a.do === "event" && t && EVENING.test(plain(`${title} ${said}`)) && !/\b(?:[ap]m|morning|noon|midnight|breakfast|brunch)\b|\d ?[ap]\.? ?m\b|\b(?:0\d|1[3-9]|2\d):\d\d\b/i.test(english(w, now, tz, said))) { const h = Number(new Date(t.at).toLocaleTimeString("en-US", { timeZone: tz, hour: "2-digit", hourCycle: "h23" })); if (h >= 5 && h < 12 && new RegExp(`\\b0?${h}(?::\\d\\d)?\\b`).test(english(w, now, tz, said))) t = { ...t, at: t.at + 12 * 3_600_000 }; }
    if (w && (!t || t.rest && !/^(?:on|at|by|um|am|a|el|the|le|la)$/i.test(t.rest))) return ask("When exactly? Say it like “tomorrow at 9”.");
    // "For 20 minutes" is when a timer rings, and how long a meeting takes.
    if (only) { const e = english(said, now, tz).replace(LONG, alarm ? " in $1" : " "), s = time(e, now, tz, alarm); if (s && !t) t = s; else if (s && t && (Math.abs(s.at - t.at) > 60_000 || s.every !== t.every) && ((e.match(WHENS) ?? []).some(x => !flat(english(w, now, tz, said)).split(" ").includes(flat(x))) || s.every !== t.every)) return ask("When exactly? I heard more than one time."); }
    // Nobody asks to be woken at half past six in the evening without saying so.
    const words = english(only ? said : w, now, tz, said); if (alarm && t && !t.every && /\b(?:wake|get up|weck|despiert|reveill|levant)/i.test(plain(said)) && !/\b(?:[ap]\.?m|noon|afternoon|evening|tonight|abend|tarde|noche|soir)\b|\d ?[ap]\.?m\b|\b(?:minutes?|hours?)\b/i.test(words)) { const c = words.match(/\b(\d{1,2})(:\d\d)?\b/), early = c && Number(c[1]) < 12 ? when(`at ${c[1]}${c[2] ?? ""} am`, now, tz) : null; if (early && !/tomorrow|day\b/i.test(words)) t = early; }
    if ((mentionsRepeat(said) || /\b(?:jeden|jede|cada|chaque|tous les)\b/i.test(said)) && !(alarm && t?.every)) return pass("other"); // what repeats is made by the server, except alarms
  }
  if (a.do === "event") {
    if (/^(?:an? |the )?(?:event|appointment|calendar entry|termin|evento|evenement)$/i.test(plain(title))) return ask("What should I call the event?");
    // Do not silently drop a named companion from the calendar entry.
    const companion = plain(said).match(/\b(?:with|con|mit|avec)\s+([\p{L}'-]+)/u)?.[1];
    if (companion && !plain(title + " " + place).split(/[^\p{L}'-]+/u).includes(companion)) return ask("What full title should I put on the calendar?");
  }
  const name = Title(title && t ? stripped(title, now, tz) : title);
  if (a.do === "event" && (/^(?:for|on|at|in|the|an? event|appointment|calendar entry)$/i.test(name) || when(name, now, tz)?.rest === ""))
    return ask("What should I call the event?");
  if (a.do === "todo") {
    if (/\b(?:in|on|to) (?:my |the )?calendar\b/i.test(said) && !/\b(?:remind|reminder|to-?do|task)\b/i.test(said)) return pass("unsure");
    if (/^(?:something|a thing|one thing|this|that|it|una cosa|algo|une chose|quelque chose|etwas)$/i.test(flat(name))) return ask("What should I remind you of?");
  }
  // Closing a task changes existing data. A paraphrase may select a different reminder.
  if (a.do === "done" && !inOrder(title, all)) return ask("Which exact reminder should I check off?");
  if (a.do === "todos" && list) {
    const named = flat(said).match(/\b(?:on|in|from) (?:the |my )?([a-z0-9-]+) list\b/);
    if (named && flat(list) !== named[1]) return pass("unsure");
  }
  switch (a.do) {
    case "todo": return name ? does("add_todo", { title: name, ...(t ? { due: iso(t.at) } : {}), ...(list && !/^reminders?$/i.test(list) ? { list } : {}) }, { changes: true, ...(t ? { at: t.at } : {}) }) : ask("What should I remind you of?");
    case "todos": return does("todos", list && !/^(?:reminders?|to ?dos?|tasks?)$/i.test(list) ? { list } : {});
    case "done": return title ? does("finish", { title }, { changes: true }) : ask("Which one is done?");
    case "event": { if (!name) return ask("What is it called?"); if (!t) return ask("When is it?"); const m = [...` ${english(said, now, tz)}`.toLowerCase().matchAll(LONG)][0], long = m ? duration(m[1]!) : typeof a.minutes === "number" && a.minutes > 0 && a.minutes <= 1440 && theirs(String(a.minutes), said) ? a.minutes * 60_000 : null; return does("add_event", { title: name, start: iso(t.at), end: iso(t.at + (long ?? 3_600_000)), ...(place ? { place } : {}) }, { changes: true, at: t.at }); }
    case "events": { const s = asked(w && inOrder(w, all) ? w : "", said, now, tz); return s ? does("events", { from: iso(s[0]), to: iso(s[1]) }) : pass("other"); }
    case "alarm": { if (!t) return ask("For what time?"); const day = DAYS[new Date(t.at).getUTCDay()]!, repeat = t.every === "day" ? DAYS : t.every === "weekday" ? DAYS.slice(1, 6) : t.every === "week" ? [localDay(t.at, tz) ?? day] : []; return does("alarm", { do: "set", at: iso(t.at), title: name && !/^(?:alarm|timer|wecker|alarma|reveil)$/i.test(plain(name)) ? name : "", ...(repeat.length ? { repeat } : {}) }, { changes: true, at: t.at, ...(t.every ? { every: t.every } : {}) }); }
    case "alarms": return does("alarm", { do: "list" });
    case "music": return a.turn === "play" && what && !/^(?:music|some music|musik|musica|musique|song|the music)$/i.test(plain(what)) ? does("music", { do: "play", what }) : /^(?:play|pause)$/.test(a.turn) ? does("dial", { turn: "sound", play: a.turn === "play" }) : /^(?:next|back|now)$/.test(a.turn) ? does("music", { do: a.turn }, a.turn === "now" ? { ask: { do: "now" } } : {}) : pass("unsure");
    case "dial": {
      // A relative adjustment cannot silently become the opposite, mute or maximum.
      const direction = plain(said).match(/\b(baja|reduce|sube|aumenta)(?: un poco)? (el volumen|el brillo|la intensidad de (?:la |mi )?pantalla)\b(?! (?:a|al|hasta|un \d|\d))/);
      if (direction && (direction[2] === "el volumen" ? "volume" : "brightness") === a.what
        && a.to !== (/^(?:baja|reduce)$/.test(direction[1]!) ? "down" : "up")) return pass("unsure");
      // A request about playback or pairing does not authorize changing the system volume.
      if (a.what === "volume" && !/\b(?:volume|sound|louder|loud|quieter|softer|mute|unmute|silent|laut(?:er|starke)?|leiser|ton|stumm|volumen|sonido|silencio|son|fort|sourdine)\b/.test(plain(said))) return pass("unsure");
      const to = text(a.to, 10).toLowerCase(), n = /^\d{1,3}$/.test(to) ? Number(to) : null; if (!/^(?:volume|brightness|light)$/.test(a.what) || n !== null && (n > 100 || !theirs(to, said) && !(n === 50 && /\b(?:half|halb|halbe|mitad|moitie)\b/.test(plain(said))))) return pass("unsure");
      if (a.what === "light") return /^(?:on|off)$/.test(to) ? does("dial", { turn: "light", on: to === "on" }) : pass("unsure"); const by = to === "up" ? 0.15 : to === "down" ? -0.15 : null; return does("dial", { turn: a.what, ...(by !== null ? { by } : n !== null ? { to: n / 100 } : to === "max" || to === "on" && a.what === "brightness" ? { to: 1 } : to === "off" ? a.what === "volume" ? { mute: true } : { to: 0 } : to === "on" ? { mute: false } : { by: 0 }) }); }
    case "open": {
      if (!what) return ask("Which app?");
      const target = openDestination(what);
      return target.urls.length ? does("open", target) : pass("screen");
    }
    case "find": return what ? does("around", { do: "near", what, nearest: true }) : ask("What are you looking for?");
    case "copy": { const t = typeof a.text === "string" ? a.text.trim() : "", from = flat(`${all} ${heard.answer ?? ""}`); return t && from.includes(flat(t)) ? does("copy", { text: t }) : t ? pass("unsure") : ask("What should I copy?"); }
    // The model only says what they want to know. The answer is worked out here.
    case "clock": { const p = place.replace(/^(?:the |in |der |die |das |la |le |el |en |a |à )+/i, ""), z = p ? zoneOf(p) : tz; return z ? { do: "say", text: p ? tellTime(p, z, tz, now) : `It’s ${new Date(now).toLocaleString("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })}.` } : pass("web"); }
    case "sum": { const x = text(a.text), n = x && theirs(x, said) ? sums(x.toLowerCase().replace(/[.!?]+$/, "")) : null; return n ? { do: "say", text: n } : pass("hard"); }
    default: return pass("other");
  }
}
/** What Apple calls its apps elsewhere. */
const OWN_NAMES: Record<string, string> = { karten: "maps", kalender: "calendar", notizen: "notes", nachrichten: "messages", fotos: "photos", musik: "music", kamera: "camera", rechner: "calculator", taschenrechner: "calculator", uhr: "clock", wetter: "weather", erinnerungen: "reminders", dateien: "files", kontakte: "contacts", mapas: "maps", calendario: "calendar", notas: "notes", mensajes: "messages", musica: "music", camara: "camera", calculadora: "calculator", reloj: "clock", tiempo: "weather", recordatorios: "reminders", archivos: "files", contactos: "contacts", plans: "maps", calendrier: "calendar", "appareil photo": "camera", calculette: "calculator", horloge: "clock", meteo: "weather", rappels: "reminders", fichiers: "files", musique: "music" };
const localDay = (at: number, tz: string) => { try { return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(at).toLowerCase().slice(0, 3); } catch { return null; } };
/** "Call mum tomorrow at 9" is "Call mum": the time stands beside it. */
const stripped = (s: string, now: number, tz: string) => { const t = when(english(s, now, tz), now, tz); return t && t.rest && english(s, now, tz) === s ? t.rest : s; };
/** Which days they ask about: today unless they say another. */
function asked(w: string, said: string, now: number, tz: string): [number, number] | null {
  const s = english(w || said, now, tz).toLowerCase(), hour = 3_600_000, clock = when("at midnight", now, tz)!.at, today = clock - 24 * hour, days = (from: number, n: number): [number, number] => [Math.max(from, now - 12 * hour), from + n * 24 * hour];
  if (/\b(?:last|yesterday|ago|gestern|ayer|hier)\b/.test(s)) return null; if (/\bnext week\b/.test(s)) { const d = DAYS.indexOf(localDay(now, tz) ?? "mon"); return days(today + ((8 - d) % 7 || 7) * 24 * hour, 7); } if (/\b(?:this week|week|woche|semana|semaine|next few days|coming days)\b/.test(s)) return days(today, 7); if (/\b(?:month|monat|mes|mois)\b/.test(s)) return days(today, 31); if (/\bweekend\b/.test(s)) { const d = DAYS.indexOf(localDay(now, tz) ?? "mon"); return days(today + (d === 0 ? 0 : 6 - d) * 24 * hour, d === 0 ? 1 : 2); }
  const day = s.match(/\b(?:tomorrow|(?:next |on |this )?(?:sun|mon|tues|wednes|thurs|fri|satur)day)\b/)?.[0]; if (day) { const t = when(`${day} at 11 am`, now, tz) ?? null; return t ? days(t.at - 11 * hour, 1) : null; } if (/\bnext (?:meeting|event|appointment|thing)\b|\bnachster? termin\b/.test(s) || /\bnext (?:meeting|event|appointment|thing)\b/i.test(said)) return days(today, 14); return days(today, 1);
}

/** The one of these they mean by its name. Two that fit as well are none. */
export function match(title: string, rows: { id: string; title: string }[]): { id: string; title: string } | null {
  const t = flat(title);
  if (!t) return null;
  const exact = rows.filter(r => flat(r.title) === t);
  if (exact.length) return exact.length === 1 ? exact[0]! : null;
  const words = t.split(" ").filter(w => !SMALL.has(w)).map(w => w.replace(/(?<=.{4})ing$/, ""));
  if (!words.length) return null;
  const fit = rows.filter(r => {
    const have = flat(r.title).split(" ");
    return words.every(w => have.includes(w) || have.includes(w + "ing"));
  });
  return fit.length === 1 ? fit[0]! : null;
}
const and = (l: string[]) => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`;
/** What happened, from what the device answered. The model has no part in this. */
export function told(s: Step, result: any, now: number, tz: string): string {
  if (s.ask) { const all: any[] = Array.isArray(result) ? result.map(r => ({ ...r, allDay: !!r.all_day })) : [], q = s.ask; if (s.do === "events") return q.what === "next" ? tellNext(all, tz, now) : tellAgenda(q, all, q.s, tz, now).say; if (s.do === "todos") return q.what === "list" ? tellList(q.on, onList(all, q.on)) : tellTodos(all, tz, now).say; if (s.do === "dial") return dialed(q as Dial, result); if (s.do === "music") return tuned(q as Tune, result); if (s.do === "device") return tellDevice(q.of, result ?? {});
    if (s.do === "way") return `${result?.minutes >= 60 ? `${Math.floor(result.minutes / 60)} h ${result.minutes % 60} min` : `${result?.minutes} minutes`} ${s.args.walking ? "on foot" : "by car"} to ${result?.name || s.args.to}${result?.meters ? `, ${far(result.meters)}` : ""}.`; }
  const at = s.at ? sayWhen(s.at, now, tz, true) : "", rows: any[] = Array.isArray(result) ? result : [], day = (t: string) => sayWhen(Date.parse(t), Math.min(now, Date.parse(t) - 1), tz, true);
  switch (s.do) {
    case "todo": return `“${s.args.title}” is ${s.args.list && !/^reminders?$/i.test(String(s.args.list)) ? `on your ${String(s.args.list).replace(/ list$/i, "")} list` : "in Reminders"}${at ? `, ${at}` : ""}.`;
    case "todos": return rows.length ? `${rows.length === 1 ? "One thing" : `${rows.length} things`} to do: ${and(rows.slice(0, 8).map(r => r.title))}${rows.length > 8 ? `, and ${rows.length - 8} more` : ""}.` : "Nothing is open.";
    case "done": return `“${result?.title || s.args.title}” is done.`; case "event": return `“${s.args.title}” is in your calendar, ${at}.`;
    case "events": return rows.length ? and(rows.slice(0, 8).map(r => r.all_day ? `${r.title} all day` : `${r.title} ${day(r.start)}`)).replace(/^./u, c => c.toUpperCase()) + (rows.length > 8 ? `, and ${rows.length - 8} more` : "") + "." : "Nothing is in your calendar then.";
    case "alarm": return s.every ? `It rings ${s.every === "day" ? "every day" : s.every === "weekday" ? "every weekday" : "every week"}, first ${at}.` : s.at! - now < 6 * 3_600_000 && s.at! - now < 3_600_000 ? `It rings ${sayWhen(s.at!, now, tz)}.` : `It rings ${at}.`;
    case "alarms": return rows.length ? `${rows.length === 1 ? "One alarm" : `${rows.length} alarms`}: ${and(rows.slice(0, 8).map(r => `${r.title || "Alarm"}${r.at ? ` ${day(r.at)}` : ""}`))}.` : "No alarm is set.";
    case "find": return rows.length ? and(rows.slice(0, 3).map(r => `${r.name}${r.address ? `, ${r.address}` : ""}${r.meters ? ` (${r.meters < 1000 ? `${Math.round(r.meters / 10) * 10} m` : `${(r.meters / 1000).toFixed(1)} km`})` : ""}`)) + "." : "I found nothing like that near you.";
    case "open": return result?.how === "opened" ? `${String(s.args.name).replace(/^./u, c => c.toUpperCase())} is open.` : result?.how === "waits" ? "Tap the notification to open it." : `I couldn’t open ${s.args.name} on this device.`; case "copy": return "Copied."; case "music": return s.args.play === false ? "Paused." : s.tool === "dial" && result === "nothing" ? "Nothing was paused here." : "OK."; default: return "Done.";
  }
}
/** Beyond it: said plainly, with what would help. */
export const sorry = (why: Why, alone: "private" | "offline" | "bare" | "alone"): string => {
  const what = { web: "That needs the internet", person: "I don’t send or buy anything by myself on this device", screen: "I can’t work in that app from here", files: "I can’t work with files here", hard: "That is too much for the small model on this device, and I’d rather say so than guess", other: "I can’t do that by myself on this device", unsure: "I’m not sure I got that right, so I did nothing" }[why];
  return `${what}. ${alone === "private" ? "Turn Private off, and the larger AI does it." : alone === "alone" ? why === "unsure" ? "Say it in other words." : "Connect a server in Settings, and it does that." : alone === "bare" ? "Connect a larger AI in Settings, Your AIs, and it does that." : why === "unsure" ? "Say it in other words, or ask again when your server can be reached." : "Ask again when your server can be reached."}`;
};
export interface Piece { text: string; /** How likely the model held it, as a natural logarithm. */ sure: number }
/** How sure it was of what to do: the likelihood of the word after "do", with its end: "todo" and "todos" begin the same. */
export function sure(pieces: Piece[]): number { let raw = "", sum = 0; for (const p of pieces) { const had = raw; raw += p.text; const from = had.search(/"do"\s*:\s*"/), word = from < 0 ? "" : had.slice(from).replace(/^"do"\s*:\s*"/, ""); if (from >= 0 && !word.includes('"')) sum += p.sure; else if (from >= 0) break; } return Math.exp(sum); }
/** How firmly it held what it told: the mean over the least likely tenth of its words, at least one. */
export function calm(pieces: Piece[]): number { let raw = ""; const words: number[] = []; for (const p of pieces) { if (/"text"\s*:\s*"/.test(raw)) words.push(p.sure); raw += p.text; } const low = words.sort((a, b) => a - b).slice(0, Math.max(1, Math.ceil(words.length / 10))); return low.length ? low.reduce((a, b) => a + b, 0) / low.length : 0; }
/** The words of an answer while it is still being written. */
export function sofar(raw: string): string { const m = raw.match(/^\{\s*"do"\s*:\s*"say"\s*,\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)/s); if (!m) return ""; const s = m[1]!.replace(/\\u[0-9a-fA-F]{0,3}$/, ""); try { return JSON.parse(`"${s}"`).replace(/^\s+/, ""); } catch { return ""; } }

// A three-way local suggestion for which source to show first. This cannot
// trigger networking, change the chat model, or authorize anything.
import suggestion from "./search-choice.json" with { type: "json" };
export function preferredSource(text: string): string | null {
  if (!text.trim() || text.length > 512 || privateTerms(text) || offlineOnly(text)) return null;
  const kind = conversation(text);
  if (kind === "other" || kind === "access") return null;
  const requested = requestedSearch(text);
  if (requested?.source) return requested.source;
  if (requested && !requested.terms) return null;
  if (marketQuote(text)) return "web";
  // Explicit browsing destinations beat a model suggestion. A browser search
  // is user-operated and cannot supply evidence to a chat on its own.
  if (/^(?:please |(?:can|could|would) you )?(?:search the (?:web|internet)|look online for)\b/i.test(text.trim()) ||
      /\b(?:official (?:docs|documentation|link|website)|in stock|best deal|available yet|website)\b/i.test(text)) return "web";
  if (/^(?:search (?:the )?news |(?:read |give me |show me )?(?:the )?(?:latest |breaking |recent )?(?:news|headlines?)\b)/i.test(text.trim())) return "news";
  // Only select an index after a lookup is established. An explicit
  // destination wins above. A guide or timetable isn't a headline.
  if (kind === "lookup") {
    if (!publicTopic(text)) return null;
    const q = text.trim().replace(/’/g, "'").replace(/\s+/g," ")
      .replace(/^(?:please )?(?:(?:can|could|would|will) you (?:please )?)?/i, "");
    if (/\b(?:news|headlines?|announcements?|coverage of|press coverage|(?:new|recent|latest) developments|breaking stories)\b/i.test(q)
        && !/\b(?:hours|guides?|instructions|how to)\b/i.test(q)) return "news";
    if (requested?.terms || /^(?:search (?:for |online )|google |(?:look|check) online for |look up |look for |check (?:if|whether) |find (?:me )?(?:an? |the )?(?:guide|manual|tutorial)\b)/i.test(q)
        || /\b(?:weather|forecast|timetables?|opening hours|traffic|departures?|arrivals?|exchange rate|running (?:tomorrow|today|tonight)|what time (?:does|do|is)|(?:current|live|latest) (?:\w+ ){1,4}(?:prices?|fares?|rates?))\b/i.test(q)) return "web";
  }
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const keys = new Set<string>();
  for (let i=0; i<words.length; i++) {
    keys.add(":" + words[i]);
    if (i) keys.add(":" + words[i-1] + " " + words[i]);
  }
  const logits = suggestion.labels.map(() => 0);
  const coefficients: Record<string,number[]> = suggestion.weights;
  for (const key of keys) {
    const values = coefficients[key];
    if (values) values.forEach((w, i) => { logits[i] += w / suggestion.scale; });
  }
  const scores = logits.map(v => Math.exp(v));
  const top = Math.max(...scores);
  return top / scores.reduce((a,b) => a+b,0) >= suggestion.threshold ? suggestion.labels[scores.indexOf(top)] : null;
}
