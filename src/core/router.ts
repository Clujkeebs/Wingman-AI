// The fast router: what needs no model at all (deterministic word matching, after Kestrel router.rs/context.rs and
// Freefall instant.py). It only takes a sentence it cannot get wrong: "open Safari" is an app, "go to my orders" is not.
// Everything about the iPad that needs understanding goes to the screen model with the conversation and the screen,
// and only real reasoning reaches a big model. A lane that turns out wrong hands over to the next one; it never ends
// the request.
import { agenda, type Agenda } from "./agenda.js";
import { around, pick, type Around } from "./around.js";
import { clock, type Clock } from "./clock.js";
import { dial, type Dial } from "./dials.js";
import { tune, type Tune } from "./tunes.js";
import { doingWords } from "./doing.js";
import { finds, plain } from "./finds.js";
import { live, type Live } from "./live.js";
import { photos, type Photos } from "./photos.js";
import { begun, hushed, plainly, unlike } from "./plainly.js";
import { reach, type Reach } from "./reach.js";
import { amend, type Timed } from "./amend.js";
import { aboutPc, deskLater, deskWords, type DeskAsk } from "./desk.js";
import { doorWords, type DoorAsk } from "./doorway.js";
import { duration, when } from "./when.js";
import { AGAIN, chance, rings, type Rings } from "./rings.js";
import { figures, sums } from "./sums.js";
import { voicing, type Voicing } from "./voicing.js";
import { lockWords, type Ask } from "./lockin.js";
import { wish, type Wish } from "./wishes.js";
import { clearing, room, type Room } from "./rooms.js";
import { steer, type Steer, type Team } from "./steer.js";
import { nightWords, type NightAsk, type NightCtx } from "./night.js";
export type Lane =
  | { lane: "round"; question: string; goal: string; say: string } // one question to all of the owner's AIs
  | { lane: "notes"; op: "start" | "stop" | "pause" | "resume"; title: string; say: string } // listen to the room and write along
  | { lane: "eyes"; op: "open" | "list" | "close" | "paper" | "watch"; about: string; app: string; ask: string; say: string } // the camera: ask about what is there, or hold things up for a list
  | { lane: "offers"; say: string }                            // "what can you do?"
  | { lane: "back"; say: string }                              // what Wingman just did, turned around
  | { lane: "lock"; ask: Ask; goal: string; say: string }    // a stretch of time for one thing
  | { lane: "direct"; steps: Step[]; say: string }          // no model: URL scheme / Shortcut / app launch
  | { lane: "music"; tune: Tune; goal: string; say: string } // their music, played by the app itself
  | { lane: "dial"; dial: Dial; goal: string; say: string } // volume, brightness, what is playing: the app itself, no model
  | { lane: "voice"; ask: Voicing; goal: string; say: string } // how Wingman itself speaks, no model
  | { lane: "clock"; ask: Clock; goal: string; say: string } // the time elsewhere, days until, the sun, a rate or a price
  | { lane: "live"; ask: Live; goal: string; say: string } // a score, when they play next, the news: read at the source
  | { lane: "photos"; ask: Photos; goal: string; say: string } // their own pictures, found, shown or deleted on the device
  | { lane: "around"; ask: Around; goal: string; say: string } // the weather, what is near, the battery: facts, no model
  | { lane: "day"; ask: Agenda; goal: string; say: string } // their calendar and their list, no model
  | { lane: "reach"; ask: Reach; goal: string; say: string } // a call or a text to somebody in their contacts, ready to go
  | { lane: "rings"; ask: Rings; goal: string; say: string } // the timers, alarms and reminders that are set
  | { lane: "door"; ask: DoorAsk; goal: string; say: string } // a computer of theirs comes in, or goes
  | { lane: "desk"; ask: DeskAsk; goal: string; say: string } // something on their own Mac or PC
  | { lane: "amend"; at: number; goal: string; say: string } // another time for what was set a moment ago
  | { lane: "local"; op: "hello" | "thanks" | "time" | "date" | "sum" | "again"; goal: string; say: string } // answered on the brain, no model
  | { lane: "control"; op: "stop" | "kill" | "pause" | "resume" | "status" | "letgo" | "hold" | "taps" | "untap"; say: string; /** Whose status: one agent by name, or all of them. */ who?: string } // letgo and hold: the helper that uses the screen
  | { lane: "control"; op: "yes" | "no"; say: string; /** What he said after the no. */ then?: string } // answers the open question
  | { lane: "replay"; recipe: string; params: Record<string, string>; say: string }
  | { lane: "screen"; goal: string; say: string; op?: "thread"; name?: string; /** Nothing in the words says it is about the iPad. */ guess?: boolean } // the small model drives the screen; "thread" opens one person's texts with no model
  | { lane: "quick"; goal: string; say: string }             // short answer / small tool use, Claude or fast model
  | { lane: "autopilot"; goal: string; say: string }         // big: hand off
  | { lane: "memory"; op: "remember" | "forget"; text: string; say: string }
  | { lane: "project"; op: "run"; name: string; say: string }
  | { lane: "project"; op: "create"; name: string; goal: string; say: string }
  | { lane: "rule"; text: string; say: string }
  | { lane: "remind"; kind: "timer" | "alarm" | "reminder"; text: string; goal: string; say: string } // Wingman's own, no model and no other app
  | { lane: "room"; room: Room; goal: string; say: string }                    // a place inside Wingman itself: the app goes there
  | { lane: "wish"; wish: Wish; goal: string; say: string }                    // how Wingman should behave: quiet, brief, what needs a yes
  | { lane: "gone"; minis: string[]; goal: string; say: string }               // a small app they made here goes, and can come back
  | { lane: "crew"; ask: Steer; goal: string; say: string }                    // stop, pause, reschedule, rename or remove his agents, or hear what one found: no model
  | { lane: "team"; agent: string; text: string; goal: string; say: string }   // said to one of his agents by name
  | { lane: "hire"; goal: string; say: string }                                 // wants an agent; empty: did not say for what
  | { lane: "self"; op: "improve" | "undo"; text: string; say: string }         // about Wingman itself
  | { lane: "teach"; op: "start" | "stop"; name: string; say: string }
  | { lane: "night"; ask: NightAsk; goal: string; say: string }                 // tonight's list, good night, and what came of it
  | { lane: "flow"; op: "type"; text: string; submit: boolean; say: string }               // Flow: clean dictation, type it where the cursor is
  | { lane: "flow"; op: "dictionary" | "snippet"; key: string; value: string; say: string };

/** The whole sentence asks what there is to ask. "What can you do about my rent?" is a question of its own. */
const HELP = /^(?:so )?(?:what (?:all |else )?can (?:you|i|wingman) (?:all |even |actually )?(?:do|say|ask(?: you)?|ask for)(?: (?:for me|here|now|with (?:you|this|wingman)))?|what are you able to do|(?:show|tell) me what you can do|what are you (?:good )?for|help)$/;
export type Step = { tool: string; args: Record<string, unknown> };

/** His name at the start, in the spellings speech recognition gives it. */
const WAKE = /^[\s,.!?]*(?:(?:hey|hay|hi|ok|okay|yo)[\s,.!]+)?wing[\s-]?(?:man|men|mann)\b[\s,.!?:]*/i;
export const unwake = (s: string) => s.replace(WAKE, "");
/** Sounds people make before they start. They mean nothing, and they hide the first real word. */
const FILLER = /^(?:(?:um+|uh+|er+|hmm+|oh|ah|so|well|okay|ok|alright|all right|hey|right|yeah|and|then|now|please|like|you know what|you know|let's see|i want you to|i need you to|i'd like you to|can you|could you|would you|will you|just|go ahead and)\b[\s,.]*)+(?=\S)/i;
const unfill = (s: string) => s.replace(/(?<=\s),?\s*\b(?:um+|uh+|er+|hmm+)\b,?/gi, "").replace(FILLER, "").replace(/\s+/g, " ").trim() || s;
const norm = (s: string) => unwake(s).toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").replace(/[.!?]+$/, "").trim();

const SITE: Record<string, string> = {
  youtube: "https://m.youtube.com", gmail: "https://mail.google.com", github: "https://github.com", reddit: "https://www.reddit.com", ebay: "https://www.ebay.com", amazon: "https://www.amazon.com", claude: "https://claude.ai", "google docs": "https://docs.google.com", railway: "https://railway.com/dashboard",
};
const SITE_NAME: Record<string, string> = { youtube: "YouTube", github: "GitHub", ebay: "eBay" };
/** Words after "texts with" that are not a person. */
const NOT_NAME = /^(?:today|yesterday|this|last|the|a|an|my|me|you|him|her|them|it|us|that|these|those|someone|somebody|anyone|everyone|everybody|claude|chatgpt|wingman|slack|telegram|whatsapp|instagram|discord|unread|new|both|all|every|people)\b/i;
const NOT_IN_NAME = / (?:and|about|on|regarding|to|for|in|at|that|saying)(?: |$)/i;
/** Names that are an app and nothing else, so opening them needs no look at the screen first. */
const APPS = ["Spotify", "Netflix", "Instagram", "Facebook", "Messenger", "WhatsApp", "Telegram", "Discord", "Slack", "TikTok", "Snapchat", "Twitter", "Pinterest", "LinkedIn", "Zoom", "Uber", "Uber Eats", "Lyft", "DoorDash", "Instacart", "Venmo", "PayPal", "Cash App", "Etsy", "Walmart", "Target", "Temu", "Shein", "Best Buy", "Notion", "Goodnotes", "Notability", "Procreate", "Canva", "Figma", "Duolingo", "Quizlet", "Canvas Student", "Google Classroom", "Google Maps", "Google Drive", "Google Calendar", "Google Photos", "Google Chrome", "Chrome", "Firefox", "Outlook", "OneNote", "Microsoft Teams", "Twitch", "Hulu", "Disney Plus", "Max", "Prime Video", "Audible", "Kindle", "Goodreads", "Strava", "Airbnb", "Expedia", "Waze", "ChatGPT", "Perplexity", "Roblox", "Minecraft", "Steam", "Robinhood", "Coinbase", "FaceTime", "App Store", "Apple TV", "Podcasts", "Books", "News", "Stocks", "Weather", "Voice Memos", "Freeform", "Find My", "Home", "Health", "Contacts", "Freefall", "SideStore", "Wingman", "WireGuard"];
/** App names that are also the name of a page in many apps. "Go to messages" while in eBay means eBay's. */
const PLACES = /^(?:settings|messages|home|search|calendar|news|health|books|photos|files|music|notes|contacts|canvas|target|max|shortcuts|clock|reminders|maps|mail|stocks|weather|podcasts|slack channel)$/;
const APP_NAMES = new Map(APPS.map(a => [a.toLowerCase().replace(/ /g, ""), a]));
const APP_ALIASES: Record<string, string> = { settings: "Settings", camera: "Camera", photos: "Photos", notes: "Notes", safari: "Safari", mail: "Mail", messages: "Messages", music: "Music", maps: "Maps", calendar: "Calendar", files: "Files", shortcuts: "Shortcuts", calculator: "Calculator", clock: "Clock", reminders: "Reminders" };

const BIG = /\b(build|make me|create (a|an|my)|design|launch|grow|advertis|market(ing)?|landing page|website|research|write (a|an|my) (plan|post|blog|essay|report|proposal)|every (day|morning|night|week)|each (day|week)|until|campaign|outreach|sponsor|partnership|deploy|refactor|fix the bug|pull request|\bpr\b|ship)\b/;
const DEVICE = /\b(on (my|the) (iphone|phone)|tap|text|message|imessage|reply|dm|send|call|facetime|scroll|on (my|the) ipad|in (the )?app|post (it|this)|like|follow|check my (messages|notifications|screen)|play|pause|turn (on|off)|volume|brightness|wifi|bluetooth|airplane)\b/;

/** "Every Friday send me my sales": something to set up, not something to do on the screen now. */
const REPEATS = /\b(?:every|each) (?:other )?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|weekday|weekend|month|hour|\d+ (?:minutes|hours|days)|few (?:minutes|hours|days))s?\b|^(?:when(?:ever)?|as soon as|once) (?:my|the|an?|any|some(?:one|body)|it|he|she|they|scout|i) .+?,? (?:tell|text|send|remind|let|notify|ping|email|message|warn|ring) me\b/;

/** What an agent is told to do. Anything else after its name is said about it, or about somebody of that name. */
const DO = "check|look|find|search|watch|also|only|add|stop|start|include|ignore|skip|try|use|send|e-?mail|text|message|tell|ask|write|get|open|read|compare|focus|keep|update|report|post|track|collect|remember|forget|don't|do|list|answer|reply|draft|book|order|monitor|pay attention|be (?:quick|careful|more|less|nice|honest)|give me|show me|make (?:me|a|an|it|sure|the)|go (?:to|on|through|over|back)|call it|let me know|summarize|explain|research|buy|sell|price|offer|cancel|delete|remove|sort|save|download|upload|build|fix|test|review|change|set|switch|move|take";
/** Names that are something else first: such an agent is spoken to with a comma, or with "tell". */
const COMMON = /^(?:music|e?-?mails?|notes?|calendar|reminders?|messages?|texts?|photos?|news|weather|lights?|timers?|alarms?|camera|maps?|home|settings|files?|clock|phone|call|search|find|open|play|check|watch|trips?|cards?|inbox|shared)$/i;
/** One new agent, and what it is for. Several at once, or a change to one that is there, is for the model that knows them. */
const HIRE = /^(?:(?:please|can you|could you|hey|okay|ok|now|i want you to|i need you to|i'd like you to|let's|go ahead and)[ ,]+)*(?:(?:make|create|set up|build|spin up|give me|new)(?: me| us)?(?: an?| another| one more)?(?: new)?(?: (?!(?:the|my|our|this|that|your|his|her|their|its)\b)[\w-]+)? (?:agent|bot|helper|worker)|(?:start|launch|get me|hire|add|i want|i need|i'd like)(?: me| us)?(?: an?| another| one more)?(?: new)?(?: (?!(?:the|my|our|this|that|your|his|her|their|its)\b)[\w-]+(?= \w+ (?:that|which|who)\b))? (?:agent|bot|helper|worker))\b[,:.!?]?\s*((?:(?:it|that|which|who|to(?! (?:the|my|our|a|an|this)\b)|for|called|named|and|whose|with|where|when|every|on)\b|["“])[\s\S]*|)$/i;

/** What is going on around a sentence. */
export interface RouteCtx { lastGoal?: string; recipes?: { name: string; intent: string }[]; teaching?: boolean;
  /** The app in front, when it was seen lately. */
  app?: string;
  /** Something was done on the iPad in the last few minutes, so a short sentence is probably about that. */
  active?: boolean;
  /** A question to the owner is open: what it asks, and what it would do. */
  question?: string; questionDoes?: string[];
  /** now: the last answer did something that can be taken back. maybe: an older one did. */
  back?: "now" | "maybe";
  /** A computer shows six digits right now. */
  door?: boolean;
  /** Their own computer: they sit at one that Wingman may use, and the files of the last answer. */
  desk?: { here: boolean; shown: readonly string[]; known?: (name: string) => boolean };
  /** The last answer set something with a time, so "make that noon" is about it. */
  timed?: Timed;
  /** Wingman is writing along in the room. */
  notes?: boolean;
  /** Designs were shown a moment ago, so "the second one" is one of them. */
  looks?: boolean;
  /** A list is being written with the camera. */
  eyes?: boolean;
  /** They show something with these words: the camera is open, or a photo goes along. */
  sees?: boolean;
  /** The app can turn the volume and the brightness itself. */
  dials?: boolean;
  /** The app there can play their music by itself. */
  music?: boolean;
  /** The names of Wingman's voices, and whether it was changed a moment ago, so that "another one" is about it. */
  voices?: readonly string[]; voicing?: boolean;
  /** Their photos can be found on the device; shown: some were a moment ago. */
  photos?: "there" | "shown";
  /** It can tell the town, look on the map and read its battery. */
  around?: boolean;
  /** How many places were shown a moment ago, for "take me to the second one". */
  places?: number;
  /** People can be looked up in their contacts, and a call or a message opened. */
  reach?: boolean;
  /** Their calendar or their list can be read. */
  day?: boolean;
  /** For times in what he says, and whether he is locked in now. */
  lock?: { on: boolean; now: number; tz: string; rest?: boolean; mine?: string[] };
  /** His agents, to know when one is spoken to. */
  agents?: { slug: string; name: string }[];
  /** The same, with what it takes to steer them: their hours, and which one the talk was about. */
  crew?: Team;
  /** The small apps they made here, the newest first. */
  minis?: { slug: string; title: string }[];
  /** Tonight's list, and whether the night is on. */
  night?: NightCtx;
  /** Is this the name of an app that is known to be here? */
  knownApp?: (name: string) => boolean }

/** It is about the very page they are looking at, or asks to touch it. Everything else can be done from anywhere. */
export function onThisScreen(said: string, /** Something was done on the screen a moment ago, so "send it" is about that. */ active = false): boolean {
  const u = unfill(norm(said)), all = norm(said);
  return /^(?:tap|click|press|touch|hit|swipe|scroll|zoom|pinch|drag|paste|submit|refresh|reload|back|go back|page (?:up|down))\b/.test(u)
    || (active && /^(?:select|pick|choose|open|like|unlike|follow|unfollow|share|reply|close|dismiss|play|pause|skip|mute|unmute|turn|send|save|read|delete|check|fill|answer) (?:(?:this|that|it|these|those)\b.*|(?:\w+ ){1,3}?(?:this|that|it|these|those|here)(?: (?:one|on|off|in|up|out|please|now|again|to|with)\b.*)?)$/.test(all))
    || (active && /\b(?:the )?(?:first|second|third|last|top|bottom) (?:one|result|item|post|video|message|link|button|row)\b/.test(u)) // else it is one of a list in the talk
    || /^(?:like|unlike|follow|unfollow|share|save|skip|close) (?:this|that)\b/.test(all)
    || /\b(?:on|in|at|from) (?:my|the|this) (?:screen|page|window|tab)\b|\b(?:this|that|the) (?:button|page|screen|window|tab|menu|field|box|popup)\b|\bwhat(?:'s| is| am i)\b.*\b(?:(?<!\b(?:around|round|near|from|by) )here|looking at)\b|\bin front of (?:me|you)\b/.test(u);
}
/** The first app or site a sentence names: "in eBay go to my orders", "open Spotify and play jazz". */
export const namesApp = (said: string, known?: (name: string) => boolean): boolean => {
  // "Messages" and "settings" are also pages of most apps, so those only count as "the Messages app".
  const w = norm(said).replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/), app = (n: string, next?: string) => ((!PLACES.test(n) && n !== "find my") || next === "app") && !!certainApp(n, known);
  if (/\b(?:texts?|messages?|imessages?) (?:with|from|to) \S/.test(norm(said))) return true; // somebody's texts are in Messages, wherever they are now
  return w.some((_, i) => app(w[i]!, w[i + 1]) || (!!w[i + 1] && app(`${w[i]} ${w[i + 1]}`, w[i + 2])));
};

const tight = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** The app or site this name certainly means. Speech spells names in its own ways: "e bay", "you tube". */
export function certainApp(target: string, known?: (name: string) => boolean): { site: string } | { app: string } | null {
  const t = target.toLowerCase().trim(), k = tight(t);
  const site = Object.keys(SITE).find(s => tight(s) === k);
  if (site) return { site };
  if (Object.hasOwn(APP_ALIASES, t)) return { app: APP_ALIASES[t]! };
  const name = APP_NAMES.get(k);
  if (name) return { app: name };
  return known?.(t) ? { app: titleCase(t) } : null;
}
/** In an app that did not come with the iPad, one with pages of its own. */
const inApp = (ctx: RouteCtx) => !!ctx.app && ctx.app.includes(".") && ctx.app !== "com.apple.springboard";
const inside = (ctx: RouteCtx) => !!ctx.app && !/^com\.apple\./.test(ctx.app) && ctx.app.includes(".");
const openIt = (a: { site: string } | { app: string }): Lane => {
  if ("app" in a) return { lane: "direct", steps: [{ tool: "open_app", args: { app: a.app } }], say: `Opening ${a.app}.` };
  const name = SITE_NAME[a.site] ?? titleCase(a.site);
  return { lane: "direct", steps: [{ tool: "open_site", args: { name, url: SITE[a.site] } }], say: `Opening ${name}.` };
};

const YES = /^(?:(?:yes|yeah|yep|yup|yea|sure|ok|okay|approved?|allow(?: it)?|go ahead|go for it|do it|confirm(?:ed)?|correct|please do|absolutely|sounds good|that's (?:right|fine|ok)|it's (?:fine|ok)|always)(?:,? (?:please|go ahead|do it|that's fine|sure|yes|wingman|(?:and )?(?:always|every time|from now on|you don't have to ask|(?:don't|never|stop) ask(?:ing)?(?: me)?(?: again| any ?more| every time)?)))*)$/;
const NO = /^(?:no|nope|nah|don't|do not|no thanks|no thank you|deny|decline|not now|don't do (?:it|that)|no don't|not that|leave it|skip it)$/;
/** He takes back what was just done or asked for. */
export const CORRECTS = /^(?:no\b|nope\b|wait\b|not (?:that|this|the)\b|wrong\b|that's (?:wrong|not)|i (?:said|meant)\b|actually\b|instead\b|stop\b)/i;
const ACT = /^(?:also )*(?:open|get rid|go|goto|show|take me|bring|pull up|get me to|navigate|switch|jump|move|tap|press|click|hit|select|choose|pick|scroll|swipe|close|find|search|look for|look up|sort|filter|order (?:by|them|these|it by)|put (?:it|them|these|those|this|that)|turn|toggle|enable|disable|set|change|make it|add|save|delete|remove|clear|archive|mark|check|read|play|pause|skip|reply|answer|send|text|write (?:him|her|them|back)|type|copy|paste|share|post|buy|pay|check ?out|get|let|log|track|view|see|expand|zoom|rotate|refresh|reload|undo|redo|mute|unmute|star|flag|pin|tell (?!me\b)|ask (?!me\b)|email|message|call|facetime|track|log)\b/;
const ASKS = /^(?:what|what's|whats|who|who's|whose|why|how|how's|when|when's|where|where's|which|is|are|was|were|do|does|did|has|have|can|could|should|will|would|am|any)\b/;
const POINTS = /\b(?:this|that|these|those|here|there|screen|page|it|its|it's|they|them|their|he|she|him|her|his|the (?:first|second|third|last|top|other|next) one|one|ones|do i have|in (?:the|this) app)\b/;
/** He says that Wingman itself is not good, or asks it to change itself. Only when he names it, talks to it, or says that "the app"
 *  does not work well: "this page isn't working" with eBay open is about eBay, and "Wingman, don't open that" is an order. */
export function aboutWingman(utterance: string, u: string): boolean {
  if (/^(?:please |can you |could you )?(?:improve|fix|change|update|upgrade) (?:yourself|wingman|your (?:own )?(?:code|app|voice|settings))\b/.test(u)) return true;
  const t = utterance.trim().toLowerCase().replace(/[‘’]/g, "'").replace(/[,.!]+/g, " ").replace(/\s+/g, " ").trim();
  if (/\?$/.test(t) || t.split(" ").length < 3) return false;
  const m = t.match(/^(?:(?:hey|ok|okay|so|also|and|but|btw|by the way|honestly|i think|i feel like) )*(wingman|(?:the|this) (?:wingman )?app|(?:the wingman|your) (?:app|voice|bubble|cursor|pointer|listening|hearing|answers?|replies|notifications?|home screen)|you(?:'re|r)?)(?:'s)? (.+)$/);
  if (!m) return false;
  const who = m[1]!, rest = m[2]!;
  // Work to go on with, a place he is in, a question or praise is not a complaint: "you're in the wrong app, open eBay", "it is working well now".
  if (/^(?:in|on|at) (?:the|my|a|this|that)\b|\b(?:tapped|opened|clicked|picked|chose|typed|pressed|sent|deleted|selected|bought)\b|^not (?:done|finished)\b|\bkeep (?:going|working)\b|\bgo back\b/.test(rest) && !/\b(?:always|keeps|every time|again and again)\b|\bkeep (?!going|working)/.test(rest)) return false;
  if (/^(?:should|can|could|would|do|does|did|didn't|don't|have|haven't|will|won't|shall|what|when|where|who|why|how) (?:i|we|my|he|she|they|it|that|this|the|you)\b/.test(rest)) return false;
  if (/^(?:is|are|works?|working|runs?|sounds?|looks?|feels?)\b.*\b(?:well|great|good|fine|perfect(?:ly)?|better|nice|amazing)\b/.test(rest) && !/\b(?:not|never|too|but|except)\b|n't\b/.test(rest)) return false;
  const bad = /\b(?:slow|laggy|broken|wrong|bug|buggy|bugs|terrible|stupid|annoying|ass|sucks?|bad|crash(?:es|ed|ing)?|fr(?:oze|eezes?|eezing|ozen)|goofy|weird|ugly|awful|useless)\b/;
  if (who.startsWith("you") && !who.startsWith("your ")) // spoken to: only when it is about how it works
    return /\b(?:isn't|is not|not|doesn't|didn't|don't|can't|keeps?|too|so|always|never|still|really)\b|^\S+ing\b/.test(rest) && /\b(?:working|work|listen(?:ing)?|hear(?:ing)?|voice|bubble|app)\b/.test(rest) || bad.test(rest) && !/^(?:can|could|should|must|need)\b/.test(rest);
  // Said about it, in the third person: a complaint or a wish. Not "the app isn't loading, close it": that is work to do.
  if (/(?:,|\band\b|\bso\b|\bthen\b)\s*(?:please )?(?:close|open|quit|restart|reload|refresh|go|try|tap|press|switch|delete|remove|uninstall)\b/.test(utterance.toLowerCase())) return false;
  // "Hey Wingman, the voice sounds bad": the sentence after the name says what is meant.
  if (who === "wingman" && /^(?:(?:the|your) (?:app|voice|bubble|cursor|pointer|listening|hearing|answers?|replies|notifications?)|you(?:'re|r)?)\b/.test(rest)) return aboutWingman(rest.replace(/^the /, "your "), rest);
  if (/^(?:is|are|was|isn't|aren't) (?:it|that|there|this|these|he|she|they|my|the|your|a|an|any)\b/.test(rest)) return false; // a question to it
  const says = /^(?:(?:is|are|was|feels?|looks?|sounds?|seems?) (?:not |still |really |too |so |very |kinda |kind of |pretty |a bit |a little |always )*\w|(?:isn't|aren't|wasn't|doesn't|does not|didn't|did not|won't|can't|cannot|keeps?|kept|stopped|stops|takes|took|needs? to|should(?:n't)?)\b|(?:never|always) \w+s\b)/;
  const more = who.startsWith("your ") && /\b(?:too|not|never|always|\w+n't)\b/.test(rest);
  if (!says.test(rest) && !more) return false;
  if (/^(?:the|this) app$/.test(who)) return /\b(?:working|work|listen(?:ing)?|understand\w*|hear(?:ing)?|respond\w*|answer\w*)\b/.test(rest) && /\b(?:well|like this|right|properly|good|me)\b/.test(rest); // only what no other app does
  return !/^(?:is|are|was|feels?|looks?|sounds?|seems?)\b/.test(rest) || bad.test(rest) || /\b(?:not|too|\w+n't)\b/.test(rest);
}

/** Making, writing or working something out: not a matter of tapping. */
const WRITES = /^(?:please )?(?:write|draft|compose|summari[sz]e|translate|calculate|research|brainstorm|explain|define|convert|recommend|suggest)\b/;
const MAKES = /^(?:please |can you |could you )*(?:write|draft|compose|create|build|design|summari[sz]e|translate|calculate|plan|research|brainstorm|explain|tell me|give me|list|compare|recommend|suggest|define|convert|find me|work on|help me)\b/;

/** Apple's notice stays for as long as the helper runs, so what he says about it is about the helper. */
const THING = "(?:my |the |this )?(?:ipad|iphone|phone|screen)", NOTICE = "(?:the |that |this )?(?:stupid |annoying )?(?:automation(?: is)?(?: running)?|watermark|screen control|control)(?: (?:thing|label|notice|watermark|sign|banner|message|text))?";
const LETGO = new RegExp(`^(?:let go(?: of ${THING})?|stop (?:controlling|using) ${THING})$`);
/** For good: then nothing starts it any more. */
const UNTAP = new RegExp(`^(?:(?:turn off|switch off|stop|end|hide|get rid of|take away|remove|close|lose) ${NOTICE}|${NOTICE} off|(?:never|don't|do not) (?:ever )?(?:use|control|tap (?:on|in)) ${THING}(?: again| any ?more)?)$`);
const HOLD = new RegExp(`^(?:(?:keep|leave) (?:the )?(?:screen )?control (?:on|running)|stay in control|(?:keep|take) (?:hold|control) of ${THING})$`);
/** From then on it may tap in other apps, whenever nothing else gets there. */
const TAPS = /^(?:(?:turn|switch) (?:on (?:the )?(?:screen )?control|(?:the )?(?:screen )?control (?:back )?on)|(?:you (?:can|may) |i (?:allow|let) you (?:to )?)(?:tap|use my screen|control my (?:screen|ipad|iphone|phone))(?: (?:in|inside) my (?:other )?apps)?(?: (?:again|from now on|now))?)$/;

const ROOM = "(?:meeting|class|lecture|lesson|seminar|call|phone call|conversation|talk|interview|discussion|webinar|sermon|speech|appointment|presentation|session)";
/** "Take notes", "listen to this lecture and write it down". Not "take a note: buy milk", and not notes on a subject that somebody has to look up. */
export function notesWords(said: string, on: boolean): { op: "start" | "stop" | "pause" | "resume"; title: string } | null {
  const t = said.replace(/[.!?]+$/, "").replace(/’/g, "'").replace(/^(?:(?:please|okay|ok|now|and|can you|could you|will you|would you|i want you to|i need you to)[, ]+)+/i, "").replace(/(?:[, ]+(?:please|now|for me|right now))+$/i, "").trim(), is = (re: string) => new RegExp(`^${re}$`, "i").test(t);
  if (on) {
    if (is(`(?:stop|end|finish|quit)(?: (?:taking|with|writing|the|my|these|this|down|meeting|class|lecture))* ?(?:notes?|note[- ]taking|recording|listening(?: (?:in|along|to (?:the|this) ${ROOM}))?|writing(?: (?:along|down|it down|everything down))?)(?:,? and (?:summari[sz]e|write (?:it|them|that) up|(?:give|send|show) me (?:the |a )?(?:notes|summary|short version))(?: it| them)?)?`) || is(`(?:(?:the|this) )?${ROOM}(?:'s| is| has)(?: now)? (?:over|done|finished|ended)`) || is("(?:that's|that is) (?:it|all)(?: (?:for|with) the notes)?") || is("we(?:'re| are) (?:done|finished)(?: here)?")) return { op: "stop", title: "" };
    if (is("(?:pause|hold)(?: (?:taking|the|my|with))* ?(?:notes?|recording|listening)")) return { op: "pause", title: "" };
    if (is("(?:resume|continue|go on(?: with)?|keep)(?: (?:taking|the|my|with))* ?(?:notes?|recording|listening)")) return { op: "resume", title: "" };
  }
  const start = { op: "start" as const, title: "" };
  if (is("(?:start |begin )?(?:take|taking) (?:some |the )?(?:meeting |class |lecture )?(?:notes|minutes)(?: for (?:this|the) (?:meeting|class|lecture|call))?") || is("(?:start|begin) (?:the |my )?(?:meeting |class |lecture )?(?:notes|note[- ]taking)") || is("(?:listen(?: in| along)?|sit in) and (?:take notes|write (?:it|everything|along)(?: down)?)")
    || is("(?:write|note|take) down (?:everything|what)(?: that)? (?:they|we|he|she|is|people|everybody|everyone|gets)(?:'re|'s| are| is)?(?: being)?(?: (?:say|says|saying|said|talk about|talking about|discuss|discussing))")) return start;
  // This meeting, the budget meeting, my chemistry class: one that is going on. Not the last one or the next one.
  const which = `(?:this|the|my|our|today's) ((?:[\\w'&-]+ ){0,5}?${ROOM})`, m = t.match(new RegExp(`^(?:start |begin )?(?:(?:take|taking) (?:the )?(?:notes|minutes) (?:in|of|on|for|during|from|at)|(?:make|making|write|writing) (?:the )?(?:notes|minutes) (?:of|from|in|during)) ${which}(?: with [\\w' ]{2,40})?$`, "i"))
    ?? t.match(new RegExp(`^(?:listen(?: in)?(?: to| on)?|record|sit in on|write down|write along (?:in|with)|transcribe|follow along with) ${which}(?: and (?:take notes|write (?:it|everything) down|tell me what (?:matters|was said)|(?:give|send) me (?:the )?(?:notes|a summary)|summari[sz]e it))?$`, "i"));
  if (!m) return null;
  const what = m[1]!.trim(); if (/\b(?:last|next|previous|first|second|upcoming|yesterday's|yesterday|tomorrow's|tomorrow|workout|training|phone's|recorded|old|new)\b/i.test(what) || (/^(?:appointment|presentation|speech|session)$/i.test(what) && !/\b(?:this|the) \w+/i.test(t))) return null;
  return { ...start, title: / /.test(what) ? what[0]!.toUpperCase() + what.slice(1) : "" }; // "this meeting" is no name, "the budget meeting" is
}

/** The camera, asked for in words that can't mean something else: "scan these cards", "what am I holding?", "let me show you something". `on`: a list is open. */
export function eyesWords(said: string, on: boolean, sees = false): { op: "open" | "list" | "close" | "paper" | "watch"; about: string; app: string; ask: string } | null {
  const whole = said.replace(/’/g, "'").trim(), t = whole.replace(/[.!?]+$/, "").replace(/^(?:(?:please|okay|ok|now|and|so|hey|can you|could you|will you|would you|i want you to|i need you to|i want to|i need to|help me|let's|let me)[, ]+)+/i, "").replace(/(?:[, ]+(?:please|now|for me|right now))+$/i, "").trim(), is = (re: string) => new RegExp(`^${re}$`, "i").test(t), none = { about: "", app: "", ask: "" };
  if (on && (is("(?:stop|end|finish|quit|close)(?: (?:the|my|this|with the|with))? ?(?:scan|scanning|list|counting|camera)") || is("(?:that's|that was|that is|those are|those were) (?:all(?: of (?:them|it))?|it|everything|the last (?:one|of them))(?: for (?:now|today))?") || is("(?:i'm|we're|i am|we are|all) (?:done|finished)(?: (?:scanning|with (?:them|these|the list|the \\w+)))?") || is("done"))) return { op: "close", ...none };
  if (on && is("(?:stop|quit|end) (?:watching|looking)(?: (?:it|this|that|now))?")) return { op: "close", ...none };
  // "Keep an eye on this and tell me when it boils." Something that will happen in front of the camera: not a question about what
  // is there ("tell me if this is real"), and without the camera open never what may be a price, a page or a job elsewhere.
  const eye = "(?:watch|keep (?:an|your) eyes? on|look after|guard) (this|it|that|here|.+?)(?: for me)?(?:,? and |, )", tell = "(?:tell|warn|call|alert|ping|wake|notify) me|(?:let me )?know|shout|say something", with_ = "(?: (?:with|through|using) (?:the|my|your) camera)?";
  const w = t.match(new RegExp(`^${eye}(?:${tell}) (?:when|once|if|as soon as|the moment|before) (.+?)${with_}$`, "i")), later = w ? null : t.match(new RegExp(`^(?:${tell}) (?:when|once|as soon as|the moment) (.+?)${with_}$`, "i"));
  const it = w?.[1] ?? "", what = w?.[2] ?? later?.[1] ?? "", front = /^(?:this|it|that|here)$/i.test(it), cam = / camera$/i.test(t);
  if (what && (sees || cam || front) && !/\b(?:prices?|sale|stock|sells?|sold|costs?|mails?|e-?mails?|writes?|answers?|repl(?:y|ies)|texts?|calls?|messages?|releases?|tickets?|websites?|pages?|online|auction|bids?|news|score|game|minutes?|hours?|o'clock|tomorrow|today|was|were|did|you(?:'re| are| know)?|i (?:get|arrive|leave|am|'m))\b/i.test(`${it} ${what}`)
    && (sees || cam || !/\b(?:done|finished|ready|over|complete|completed|works?|passes|fails?|upload\w*|download\w*|build|deploy\w*|loads?|loaded|updates?|installed|changes)\b/i.test(what)) && (w || !/^(?:this|that|these|those) (?:is|are)\b/i.test(what))) return { op: "watch", ...none, about: `${what}${it && !front ? ` (${it})` : ""}` };
  if (is("(?:close|turn off|switch off|shut off|stop) (?:your|wingman's) (?:camera|eyes)") || ((on || sees) && is("(?:close|turn off|switch off|shut off|stop) the camera"))) return { op: "close", ...none };
  if (is("(?:open|turn on|switch on|start|use) (?:your|the wingman|wingman's) (?:camera|eyes)") || is("(?:look|see) through (?:the|my|your|this) camera") || is("(?:use|open) (?:the |my )?camera (?:and|to) (?:look|see)(?: at (?:this|it|what i have))?") || is("(?:show you (?:something|this|what i (?:have|got|mean)))") || /^i(?:'ll| will|'m going to| am going to|'d like to)? show you (?:something|this)$/i.test(t)) return { op: "open", ...none };
  if (is("(?:what(?:'s| is) (?:this|that|it)|what|who) (?:is )?(?:(?:that |which )?(?:i'm|i am|am i) holding(?: up)?|in my hands?)(?: (?:here|up|right now|in my hands?))*") || is("what am i holding(?: up)?(?: in my hands?)?") || is("(?:look at|read|tell me (?:about|what)|what(?:'s| is)(?: this)?|how much is) (?:this |the thing |what )?(?:is )?(?:thing |one )?(?:that )?(?:i'm|i am) holding(?: up)?(?: in my hands?)?(?: worth)?") || is("(?:scan|read) (?:this |the |a )?(?:qr|bar) ?code")) return { op: "open", ...none, ask: whole };
  if (!/\b(?:web|home|landing|front|about|start|login|product) ?pages?\b/i.test(t) && is("(?:scan|digiti[sz]e|make a pdf of|take a scan of) (?:this |the |a |an |my |these |some )?(?:\\w+ )?(?:document|page|paper|letter|contract|form|homework|worksheet|handout|paperwork|bill)s?")) return { op: "paper", ...none };
  // "Scan my cards into the inventory": things one can hold, and never what lies on a screen or a network.
  const m = t.match(/^(?:scan|catalog(?:ue)?|inventory|take inventory of) ((?:my|these|those|this|the|all|some|a few|a bunch of)\b.+)$/i) ?? t.match(/^(?:make|write|start|build)(?: me)? (?:a |an )?(?:list|inventory|catalog(?:ue)?) of ((?:the |these |those |my |all )?.+?)(?:,? (?:that )?(?:while |as |when )?(?:i(?:'ll| will|'m going to|'m|)?|i) ?(?:show(?:ing)?|hold(?:ing)?)(?: you| up| them| these| to you)*|,? (?:with|using|from) (?:the|my|your) camera)$/i) ?? t.match(/^(?:write|put) down (.+?)(?:,? (?:that )?(?:while |as )?i (?:show you|hold up|hold them up))$/i);
  if (!m || /\b(?:qr|bar ?codes?|codes?|inbox|e-?mails?|mail|messages?|texts?|calendar|network|wi-?fi|web ?pages?|web|websites?|sites?|internet|(?:home|landing|front) ?pages?|contacts|(?:bank )?accounts?|transactions?|reminders?|schedule|feed|slack|discord|tabs?|history|pdfs?|links?|url|server|system|news|repo(?:sitory)?|apps?|files?|folders?|computer|downloads?|screen|screenshots?|photos? (?:library|app)|article|log ?in|out|hours|time|market|competit\w+|listings?|prices?|ebay|amazon|for .+|\$?\d+ (?:dollars|bucks))\b/i.test(m[1]!)) return null;
  const into = m[1]!.match(/^(.+?) (?:in ?to|to|on to) (?:my |the |our )?(.{2,40}?)(?: (?:app|list))?$/i);
  return { op: "list", about: whole.replace(/^[^a-z]+/i, ""), app: into?.[2]?.trim() ?? "", ask: "" };
}

/** The whole sentence first. Only when no rule knew it, it is looked at again without what people say around a request. A model always hears every word. */
export function route(utterance: string, ctx: RouteCtx = {}): Lane {
  const l = found(utterance, ctx);
  // What is to happen on their Mac or PC never happens on the iPad instead. What the quick way doesn't know, the model does, with that computer as a tool.
  if (!ctx.teaching && /^(?:screen|direct|dial|music|flow|photos|voice|around|reach|local)$/.test(l.lane) && aboutPc(unwake(utterance))) return { lane: "quick", goal: utterance.trim(), say: "" };
  // What is said about their agents or the small apps they made here is never something to do on the screen.
  return l.lane === "screen" && !ctx.teaching && (ctx.crew?.agents.length && ABOUT_AGENTS(ctx.crew).test(utterance) || ctx.minis?.length && ABOUT_MINIS(ctx.minis).test(utterance)) ? { lane: "quick", goal: l.goal, say: "" } : l;
}
const safe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** "My runs", "the runs app", and a title of two words by itself. */
const ABOUT_MINIS = (l: { title: string }[]) => new RegExp(l.map(m => m.title.trim()).filter(t => t.length > 2).map(t => / /.test(t) ? `\\b${safe(t)}\\b` : `\\bmy ${safe(t)}\\b|\\b${safe(t)} (?:app|list|tracker)\\b`).join("|") || "$^", "i");
const ABOUT_AGENTS = (t: Team) => new RegExp(`\\b(?:(?:my|the|that|this|which|an?|another|all) (?:\\w+ )?agents?|${t.agents.filter(a => !t.else?.(a.name.toLowerCase())).map(a => a.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") || "$^"})\\b`, "i");
function found(utterance: string, ctx: RouteCtx): Lane {
  const whole = ways(utterance, ctx), own = unwake(utterance).trim(); if (ctx.question !== undefined || ctx.teaching || utterance.length > 400) return whole;
  // A reminder whose time can't be read is no reminder yet: "at like 8 tonight".
  const works = (l: Lane) => l.lane !== "remind" || (l.kind === "timer" ? !!duration(l.text) : !!when(l.kind === "alarm" ? `at ${l.text}` : l.text, ctx.lock?.now ?? Date.now(), ctx.lock?.tz ?? "America/New_York") || l.kind === "alarm" && !!when(l.text, ctx.lock?.now ?? Date.now(), ctx.lock?.tz ?? "America/New_York")), open = (l: Lane) => l.lane === "quick" || l.lane === "screen" || !works(l);
  // The same request with a clean text: nobody wants to read "uh ten minutes". What goes to somebody else keeps its "like".
  const quiet = hushed(own), clean = unlike(quiet); for (const s of new Set([clean, quiet])) if (s !== own && (s === clean ? /^(?:remind|memory|hire|around|direct)$/ : /^(?:reach|team)$/).test(whole.lane)) { const l = ways(s, ctx); if (l.lane === whole.lane && works(l)) return l; }
  if (!open(whole)) return whole;
  for (const s of new Set([clean, unlike(begun(own)), begun(own), plainly(own)])) {
    if (s === own) continue; const l = ways(s, ctx); if (open(l) || !AT_ONCE.test(l.lane)) continue;
    // Taken off or kept for good only when the words say so by themselves: "can you cancel reminders?" and "so remember that restaurant" are talk.
    if (l.lane === "rings" && l.ask.what === "off" && !/\b(?:my|the|this|that|all|every|both)\b/i.test(s)) continue;
    if (l.lane === "memory" && (l.op === "forget" || /\b(?:can|could|would|will|do|did) (?:you|u)\b|\?\s*$/i.test(own) || !/\b(?:is|are|was|i'm|i am|like|likes|love|hate|prefer|allergic|have|has|need|want)\b|'s\b/i.test(l.text))) continue;
    if (l.lane === "reach" && s !== begun(own)) continue; // a message keeps its words
    return l;
  }
  return whole;
}
/** What may start by itself in a sentence that was looked at again. */
const AT_ONCE = /^(?:direct|control|local|dial|music|voice|clock|photos|live|around|day|remind|rings|amend|lock|hire|memory|offers|reach|crew|room|gone|wish|desk)$/;
function ways(utterance: string, ctx: RouteCtx = {}): Lane {
  const u = norm(utterance).replace(/\s+on (my|the) (iphone|phone|ipad)$/, "");   // which device is picked before routing
  if (!u) return { lane: "control", op: "status", say: "I'm here." };
  if (ctx.question !== undefined) {
    const q = u.replace(/,/g, "").replace(/^(?:(?:um+|uh+|er+|hmm+|oh|well|so|like)\b ?)+(?=\S)/, ""); // "um, yeah"
    if (YES.test(q) || sameVerb(q, ctx.questionDoes ?? [])) return { lane: "control", op: "yes", say: "" };
    if (NO.test(q)) return { lane: "control", op: "no", say: "" };
    const more = unwake(utterance).trim().match(/^(?:no|nope|nah|wait|actually)\b[\s,.]+(.{3,})$/i);
    if (more) return { lane: "control", op: "no", say: "", then: more[1]! };
  }
  if (!ctx.teaching) { const ask = doorWords(unwake(utterance), !!ctx.door); if (ask) return { lane: "door", ask, goal: utterance.trim(), say: "" }; }
  // "Tidy up my Mac tonight" is for the night, before it is for the Mac.
  if (ctx.night && !ctx.teaching) { const ask = nightWords(unwake(utterance), { ...ctx.night, agents: ctx.agents }); if (ask) return { lane: "night", ask, goal: unwake(utterance).trim(), say: "" }; }
  // "On my computer" is about that one, whatever else the words could mean here. Sitting at it, they leave that out, and what Wingman itself has goes first.
  if (!ctx.teaching) { const ask = deskWords(unwake(utterance)) ?? (ctx.lock ? deskLater(unwake(utterance), ctx.lock.now, ctx.lock.tz, ctx.desk) : null); if (ask) return { lane: "desk", ask, goal: utterance.trim(), say: "" }; }
  if (ctx.timed && ctx.lock && !ctx.teaching && ctx.question === undefined) { const at = amend(unwake(utterance), ctx.timed, ctx.lock.now, ctx.lock.tz); if (at) return { lane: "amend", at, goal: utterance.trim(), say: "" }; }
  // The same without "um", "okay" and "can you", when what is left is plain by itself.
  const bare = unfill(u);
  if (bare !== u && ctx.question === undefined) { const l = route(bare, ctx); if (l.lane === "direct" || l.lane === "control" || l.lane === "local" || l.lane === "dial" || l.lane === "music" || l.lane === "voice" || l.lane === "clock" || l.lane === "photos" || l.lane === "live" || l.lane === "around" || l.lane === "day" || l.lane === "crew" || l.lane === "room" || l.lane === "gone" || l.lane === "wish" || l.lane === "desk") return l; }
  // "No, open Mail": the correction is over once the rest is plain by itself. Otherwise the model hears all of it.
  const rest = u.match(/^(?:(?:no|nope|wait|actually|sorry|never ?mind|forget (?:it|about it)|scratch that|i said|i meant|no i said|no i meant)\b[,. ]*)+(.{3,})$/);
  if (rest) { const l = route(rest[1]!, { ...ctx, question: undefined }); if (l.lane === "direct" || l.lane === "crew") return l; if (/^(?:never ?mind|forget|scratch)/.test(u)) return l.lane === "memory" || l.lane === "control" ? { lane: "screen", goal: utterance.trim(), say: "On it." } : l; }
  if (ctx.crew && !ctx.teaching) { const ask = steer(unwake(utterance), ctx.crew); if (ask) return { lane: "crew", ask, goal: utterance.trim(), say: "" }; }
  if (ctx.minis && !ctx.teaching) { const r = room(unwake(utterance), ctx.minis); if (r) return { lane: "room", room: r, goal: utterance.trim(), say: "" }; const g = clearing(unwake(utterance), ctx.minis); if (g) return { lane: "gone", minis: g, goal: utterance.trim(), say: "" }; }
  if (ctx.desk && !ctx.teaching) { const ask = deskWords(unwake(utterance), ctx.desk); if (ask) return { lane: "desk", ask, goal: utterance.trim(), say: "" }; }
  if (ctx.dials && !ctx.teaching) { const d = dial(u); if (d) return { lane: "dial", dial: d, goal: utterance.trim(), say: "" }; }
  if (ctx.music && !ctx.teaching && ctx.question === undefined) { const t = tune(u, unwake(utterance)); if (t) return { lane: "music", tune: t, goal: utterance.trim(), say: "" }; }
  if (!ctx.teaching) { const v = voicing(u, !!ctx.voicing, ctx.voices); if (v) return { lane: "voice", ask: v, goal: utterance.trim(), say: "" }; }
  if (!ctx.teaching) { const w = wish(unwake(utterance), ctx.lock?.now ?? Date.now(), ctx.lock?.tz ?? "America/New_York"); if (w && !(w.what === "unhush" && ctx.lock?.on) && !(w.what === "hush" && ctx.lock && lockWords(unwake(utterance).trim(), ctx.lock.on, ctx.lock.now, ctx.lock.tz, ctx.lock.rest, ctx.lock.mine))) return { lane: "wish", wish: w, goal: utterance.trim(), say: "" }; }
  if (!ctx.teaching) { const c = clock(u, figures); if (c) return { lane: "clock", ask: c, goal: utterance.trim(), say: "" };
    const l = live(u); if (l) return { lane: "live", ask: l, goal: utterance.trim(), say: "" };
    const p = ctx.photos ? photos(u, ctx.lock?.now ?? Date.now(), ctx.lock?.tz ?? "America/New_York", ctx.photos === "shown") : null; if (p && (!inside(ctx) || /\b(?:my|our|i|we|those|these|them)\b/.test(u))) return { lane: "photos", ask: p, goal: utterance.trim(), say: "" }; }
  if (ctx.around && !ctx.teaching) { const ask = around(u) ?? (ctx.places ? pick(u, ctx.places) : null); if (ask) return { lane: "around", ask, goal: utterance.trim(), say: "" }; }
  if (ctx.day && !ctx.teaching && !ctx.eyes) { const ask = agenda(u, unwake(utterance).trim()); if (ask && !(ask.what === "event" && ctx.agents?.some(a => ask.text.toLowerCase().startsWith(a.name.toLowerCase())))) return { lane: "day", ask, goal: utterance.trim(), say: "" }; }
  if (ctx.reach && !ctx.teaching) { const ask = reach(unwake(utterance)); if (ask && !ctx.agents?.some(a => a.name.toLowerCase() === ask.who.toLowerCase())) return { lane: "reach", ask, goal: utterance.trim(), say: "" }; }
  if (/^(stop|stop everything|kill( it| switch)?|abort|emergency stop)$/.test(u)) return { lane: "control", op: "kill", say: "Stopped everything." };
  if (/^(cancel|never ?mind|forget it|stop that)$/.test(u)) return { lane: "control", op: "stop", say: "Cancelled." };
  // In a break, "resume" and "I'm back" are about the session.
  if (ctx.lock?.rest && !ctx.teaching) { const ask = lockWords(utterance.trim(), true, ctx.lock.now, ctx.lock.tz, true); if (ask?.op === "resume") return { lane: "lock", ask, goal: utterance.trim(), say: "" }; }
  if (/^(?:pause|resume|continue)$/.test(u) && inside(ctx)) return { lane: "screen", goal: utterance.trim(), say: "On it.", guess: true }; // the music, not Wingman's own work
  if (/^(pause( autopilot)?|hold on)$/.test(u)) return { lane: "control", op: "pause", say: "Paused." };
  if (/^(resume|continue|go on|keep going)( autopilot)?$/.test(u)) return { lane: "control", op: "resume", say: "Resuming." };
  if (LETGO.test(u)) return { lane: "control", op: "letgo", say: "" };
  if (HOLD.test(u)) return { lane: "control", op: "hold", say: "" };
  if (UNTAP.test(u)) return { lane: "control", op: "untap", say: "" };
  if (TAPS.test(u)) return { lane: "control", op: "taps", say: "" };
  { const d = ctx.teaching ? null : doingWords(u, (ctx.agents ?? []).map(a => a.name), !ctx.crew?.loose || /\b(?:doing|up to|working)\b/.test(u) ? ctx.crew?.agents.find(a => a.slug === ctx.crew?.near)?.name : undefined); if (d) return { lane: "control", op: "status", say: "", who: d.who ?? "all" }; }
  if (/^(status|what are you doing|what's (running|going on)|how's it going)$/.test(u)) return { lane: "control", op: "status", say: "" };

  let m: RegExpMatchArray | null;
  // memory keeps the owner's own casing and punctuation
  const said = unwake(utterance).trim();
  if ((m = said.match(/^(?:please\s+)?remember(?:\s+(?:for (?:later|the future|next time)(?: on)?|from now on))?(?:\s+that)?[,:]?\s+(.+?)\.?$/i))) {
    const what = m[1]!.replace(/^(?:this|it)\s*[:,]\s*/i, "");
    if (/^how i (?:do )?(?:this|it|that)$/i.test(what)) return { lane: "teach", op: "start", name: "untitled", say: "Watching. Do it, then say done." };
    // "Remember to ship it at 9" is a reminder. "Remember this" and "remember what I just said" need somebody who knows the talk, and what was sold belongs with the numbers.
    if (/^to /i.test(what) && !/^to (?:always|never|not|only)\b|\b(?:you|every time|whenever|from now on)\b/i.test(what)) return /\b(?:today|tomorrow|tonight|this (?:morning|afternoon|evening)|(?:mon|tues|wednes|thurs|fri|satur|sun)day|at \d|at noon|in (?:an?|\d+) (?:minutes?|hours?|days?))\b/i.test(what) ? { lane: "remind", kind: "reminder", text: what, goal: utterance.trim(), say: "" } : { lane: "quick", goal: utterance.trim(), say: "" };
    if (/^(?:this|that|it|these|those|them|what|when|where|who|why|how)\b/i.test(what) && !/\b(?:is|are|was)\b .*\d/.test(what) || /\bi (?:just )?(?:sold|bought|paid|spent|earned|made|lent|owe)\b.*\d/i.test(what)) return { lane: "quick", goal: utterance.trim(), say: "" };
    return { lane: "memory", op: "remember", text: what, say: "Got it." };
  }
  if ((m = said.match(/^(?:please\s+)?(?:(?:take|make)\s+(?:me\s+)?a\s+(?:quick\s+)?note(?:\s+to\s+(?:self|myself))?(?:\s+that\b|\s*[:,])|note(?:\s+to\s+(?:self|myself)\s*[:,]?|\s+that\b|\s*:)|jot\s+down(?:\s+that\b|\s*[:,])?)\s+(.{3,}?)\.?$/i))) return { lane: "memory", op: "remember", text: m[1]![0]!.toUpperCase() + m[1]!.slice(1), say: "Noted." };
  if ((m = said.match(/^(?:please\s+)?forget(?:\s+that)?(?:\s+about)?[,:]?\s+(.+?)\.?$/i)) && !/^(it|that|everything)$/i.test(m[1])) return { lane: "memory", op: "forget", text: m[1], say: "Forgotten." };
  // To one of his agents by name: "tell Scout to check Reddit too", "Scout, stop looking at that".
  if (ctx.agents?.length) {
    const names = ctx.agents.map(a => a.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).sort((a, b) => b.length - a.length).join("|");
    const t = said.match(new RegExp(`^(?:please )?(?:(?:tell|ask|have|get|let) (?:my |the )?(${names})(?: agent| bot)?,? (?:to |that |about )?|(?:hey |ok |okay )?(${names})[,:] )((?:no|ok)\\b.*|.{3,})$`, "i"))
      // "Scout check Walmart too", "make Scout look at Walmart as well": to it as well, when it is told something and not talked about.
      ?? said.match(new RegExp(`^(?:please )?(?:(?:make) (?:my |the )?(${names}) |(?:hey |ok |okay )?(${names}) (?:(?:should|must|has to|needs to|can you|could you|please) )?)((?:${DO})\\b .{2,})$`, "i"));
    if (t && /^and /i.test(t[3]!) && ctx.agents.some(a => t[3]!.toLowerCase().startsWith(`and ${a.name.toLowerCase()}`))) return { lane: "quick", goal: utterance.trim(), say: "" }; // two of them together
    if (t && (t[2] == null || /^[^,:]*[,:]/.test(said) || !ctx.crew?.else?.(t[2].toLowerCase()) && !COMMON.test(t[2]))) { const who = (t[1] ?? t[2])!.toLowerCase(), a = ctx.agents.find(x => x.name.toLowerCase() === who); if (a) return { lane: "team", agent: a.slug, text: t[3]![0]!.toUpperCase() + t[3]!.slice(1), goal: said, say: "" }; }
  }
  // "Have an agent look into flights", "put an agent on it": a new one too. "Somebody" may be a person, so that is thought about.
  if (!ctx.teaching && /^(?:(?:please|can you|could you|i want you to|i need you to|let's|go ahead and)[ ,]+)*(?:have|put|let|send|use|get (?=another|one more|a new)) ?(?:an?|another|a new|one more) (?:new )?(?:agent|bot|helper) (?!(?:that|which|who)\b.*\b(?:is|are) \w+ing\b)(?:to |on |onto )?.{4,}/i.test(said) && !/^\W*(?:have|get|put|let|send|use) (?:an?|another) (?:new )?(?:agent|bot|helper) on (?:it|this|that)$/i.test(said.replace(/[.!?]+$/, ""))) return { lane: "hire", goal: said, say: "" };
  if (!ctx.teaching && /^(?:(?:please|can you|could you|i want you to|i need you to)[ ,]+)*(?:have|get|put|find|let) (?:me )?(?:someone|somebody) /i.test(said)) return { lane: "quick", goal: utterance.trim(), say: "" };
  // "Make me an agent that watches flats in Boston": one sentence, and it works.
  if (!ctx.teaching && (m = said.match(HIRE))) { const rest = m[1]!.trim().replace(/[.!?]+$/, ""); if (!rest) return { lane: "hire", goal: "", say: "" }; if (rest.split(/\s+/).length > 1) return { lane: "hire", goal: said, say: "" }; }
  const undo = !!ctx.back && !ctx.teaching && /^(?:(?:no|never ?mind|wait|oops|actually)[, ]+)*(?:please )?(?:undo|undo (?:that|it|this|them|all of (?:that|it)|the last (?:one|thing))|(?:take|put) (?:that|it|them|this) back)(?: (?:again|please|then))*$/.test(u);
  if (undo && (ctx.back === "now" || !ctx.active)) return ctx.back === "now" ? { lane: "back", say: "" } : { lane: "quick", goal: utterance.trim(), say: "" };
  if (/^(?:undo|take back|revert|roll back) (?:that|the last|your last|the) (?:change|update|improvement)(?: (?:you made|to yourself|to wingman))?$/.test(u)) return { lane: "self", op: "undo", text: said, say: "" };
  if (ctx.lock && !ctx.teaching) { const ask = lockWords(said, ctx.lock.on, ctx.lock.now, ctx.lock.tz, ctx.lock.rest, ctx.lock.mine); if (ask) return { lane: "lock", ask, goal: said, say: "" }; }
  if (!ctx.teaching) { const e = eyesWords(said, !!ctx.eyes, !!ctx.sees); if (e) return { lane: "eyes", ...e, say: "" }; }
  if (!ctx.teaching) { const n = notesWords(said, !!ctx.notes); if (n) return { lane: "notes", ...n, say: "" }; if (ctx.notes && notesWords(said.replace(/,? and .*$/i, ""), true)?.op === "stop") return { lane: "quick", goal: utterance.trim(), say: "" }; } // "stop the notes and text Lena": both
  if (aboutWingman(utterance, u)) return { lane: "self", op: "improve", text: said, say: "" };
  if ((m = said.match(/^(?:new|create|make|start a new) project[,:]?\s+(.+?)\s*[:\-–]\s*(.+)$/i))) return { lane: "project", op: "create", name: m[1].trim(), goal: m[2].trim(), say: `Project ${m[1].trim()} created.` };
  if ((m = u.match(/^(?:(?:go |start )?work(?:ing)? on|run|start|kick off) (?:the |my )?(?:project )?(.+?) (?:project )?(?:right )?now$/)) || (m = u.match(/^run (?:the |my )?project (.+)$/))) return { lane: "project", op: "run", name: m[1], say: "On it." };
  // In their own words, because every agent reads it later. Not while something is open that "never" may be about.
  if (/^(?:always|never) (?:ask(?: me)? before|let you|do) .+$|^(?:new rule[: ]+|rule: ?|rule (?=never|always|ask|don't|no )).+$|^(?:always )?ask me (?:first )?before (?:you )?(?:ever )?(?:send|text|e-?mail|message|reply|write|post|publish|share|buy|order|pay|spend|delete|remove|open|use|call|book|answer|contact) .+$|^(?:never|don't ever|do not ever) (?:ever )?(?:send|text|e-?mail|message|reply|respond|write|post|publish|share|buy|order|pay|spend|delete|remove|open|use|touch|call|book|answer|contact|tell|give|sign|log) .+$/.test(u) && !/^(?:never|don't ever) give up\b|\b(?:it|that|this|them|those|these|there)(?: (?:again|anymore|any more))?$/.test(u) && !/^ask me before (?:\d|noon|tomorrow|tonight)/.test(u)) return { lane: "rule", text: said, say: "" };

  // Flow: "type ..." / "write this: ..." puts cleaned text in the focused field; dictionary and snippets teach it words.
  const raw = said.replace(/\s*\bon (my|the) (iphone|phone|ipad)\b[.!]?\s*$/i, "");
  if ((m = raw.match(/^(?:type|dictate)(?: this| that| out)?[:,]?\s+([\s\S]+?)(\s*,?\s+and (?:send|submit|hit enter|press enter)( it)?)?[.!]?$/i)) || (m = raw.match(/^write (?:this|that|out|down|on the screen)[:,]?\s+([\s\S]+?)(\s*,?\s+and (?:send|submit|hit enter|press enter)( it)?)?[.!]?$/i)))
    return { lane: "flow", op: "type", text: m[1], submit: !!m[2], say: "Typing." };
  if ((m = raw.match(/^(?:add|teach|learn|save) (?:the word |the name )?["“]?(.+?)["”]? (?:to|in) (?:my |the )?(?:dictionary|vocabulary|vocab)[.!]?$/i)))
    return { lane: "flow", op: "dictionary", key: m[1].toLowerCase(), value: m[1], say: `Added ${m[1]}.` };
  if ((m = raw.match(/^when i say ["“]?(.+?)["”]?(?: in (?:my |a )?(?:texts?|messages?))?,? i mean ["“]?(.+?)["”]?[.!]?$/i)))
    return { lane: "flow", op: "dictionary", key: m[1].toLowerCase(), value: m[2], say: `Got it. ${m[1]} means ${m[2]}.` };
  if ((m = raw.match(/^when i say ["“]?(.+?)["”]?,? (?:type|write|insert|expand(?: it)? to|paste) ["“]?([\s\S]+?)["”]?[.!]?$/i)))
    return { lane: "flow", op: "snippet", key: m[1].toLowerCase(), value: m[2], say: `Snippet saved: ${m[1]}.` };
  // They show it, Wingman learns. "Teach me how to grade cards" and "learn Spanish with me" are the other way round.
  if ((m = u.match(/^(?:(?:let me |i(?:'ll| will| want to|'m going to|'m gonna| can) )?(?:teach you(?: something)?(?: how(?: to)?)?|show you how (?:to|i(?: do)?)(?= )|show you how(?= (?:it's|it is) done$))|watch (?:me(?: do)?(?= |$)|how i(?: do)?(?= ))|learn (?:how (?:to|i(?: do)?)|this|from me)|remember how i(?: do)?|record (?:what|how) i do)(?:[: ]+(.*))?$/))) return { lane: "teach", op: "start", name: (m[1] ?? "").replace(/^(?:this|it|that)$/, "") || "untitled", say: "Watching. Do it, then say done." };
  if (/^(done|that's it|stop watching|done teaching|got it\?)$/.test(u) && ctx.teaching) return { lane: "teach", op: "stop", name: "", say: "Learned it." };
  if (/^(go )?home( screen)?$/.test(u)) return { lane: "direct", steps: [{ tool: "home", args: {} }], say: "Home." };
  if ((m = u.match(/^(?:scroll|page) (down|up)(?: a (?:bit|little))?$/))) return { lane: "direct", steps: [{ tool: "swipe", args: { direction: m[1] === "down" ? "up" : "down" } }], say: "Scrolled." };
  if ((m = u.match(/^(?:scroll|go|jump) (?:all the way )?(?:to )?(?:the )?(top|bottom)(?: of (?:the|this) (?:page|screen))?$/)) || (m = u.match(/^scroll all the way (up|down)$/)))
    return { lane: "direct", steps: [{ tool: "scroll_end", args: { edge: /top|up/.test(m[1]) ? "top" : "bottom" } }], say: /top|up/.test(m[1]) ? "Top." : "Bottom." };
  if (/^(?:please )?(?:(?:go|take me|head) )?back(?: (?:a|one) (?:page|screen|step))?(?: please| now)?$|^(?:go to )?(?:the )?previous (?:page|screen)$/.test(u)) return { lane: "direct", steps: [{ tool: "go_back", args: {} }], say: "Back." };
  // Texts, or one person's texts. Only opening: anything else to do there goes to the screen model with its approvals.
  const cased = raw.replace(/’/g, "'").replace(/\s+/g, " ").replace(/,? please[.!?]*$/i, "").replace(/[.!?]+$/, "").trim();
  const thread = (name: string): Lane => ({ lane: "screen", op: "thread", name, goal: cased, say: `Opening your texts with ${/[A-Z]/.test(name) ? name : titleCase(name)}.` });
  if ((m = cased.match(/^(?:go to|open|show me|pull up) (?:my |the )?(?:texts?|text messages|messages?|imessages?)(?: (?:with|from) ([a-z][\w'.-]*(?: [a-z][\w'.-]*){0,2}))?$/i))) {
    if (!m[1] && inside(ctx) && /^go/i.test(cased) && !/text/i.test(cased)) return { lane: "screen", goal: utterance.trim(), say: "On it." };
    if (!m[1]) return { lane: "direct", steps: [{ tool: "open_app", args: { app: "Messages" } }], say: "Opening Messages." };
    if (!NOT_NAME.test(m[1]) && !NOT_IN_NAME.test(m[1])) return thread(m[1]);
  }
  if ((m = cased.match(/^(?:go to|open|show me|pull up) ([a-z]+(?: [a-z]+)?)'s (?:texts?|messages?)$/i))) return NOT_NAME.test(m[1]) ? { lane: "quick", goal: raw, say: "" } : thread(m[1]);
  if ((m = u.match(/^(?:(?:please|now|then|and|okay|ok|just) )*(?:open(?: up)?|launch|start|go (?:back |over )?to|go into|pull up|switch (?:back |over )?to|bring up|take me (?:back )?to|jump to|show me|get back to|back to) (?:the |my )?(.+?)( app)?(?: (?:please|now|for me|again))*$/))) {
    const target = m[1]!, sure = certainApp(target, ctx.knownApp);
    if (sure && !(inside(ctx) && PLACES.test(target) && !m[2] && !/^(?:\w+ )*(?:open|launch|switch)/.test(u))) return openIt(sure);
    if (/^https?:\/\/|^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(com|org|io|app|dev|net|edu|gov)\b/.test(target)) return { lane: "direct", steps: [{ tool: "open_url", args: { url: target.startsWith("http") ? target : `https://${target}` } }], say: "Opening it." };
    // "the X app" says so itself. Anything else may be a place in the app in front, so the screen decides.
    if (m[2] && target.split(" ").length <= 3) return { lane: "direct", steps: [{ tool: "open_app", args: { app: titleCase(target) } }], say: `Opening ${titleCase(target)}.` };
  }
  // "Ask all my AIs which laptop is best." With "that" or "it" in front, a model that knows the talk puts the question first.
  if ((m = said.match(/^(?:please |can you |could you )?(?:ask|check with|hear from) (?:all|every|each|both)(?: one)?(?: of)?(?: (?:my|the|our))?(?: other)? (?:ais?|a\.i\.'?s?|models)\b[,:]?\s+(?=(?:if|whether|about|what|which|who|when|where|why|how|is|are|do|does|did|can|could|should|would|will)\b)(?:about |whether |if )?(\S[\s\S]{7,})$/i)) && !/^(?:this|that|it|these|those|them|the same|what (?:they|you) think)\b/i.test(m[1]!)) return { lane: "round", question: m[1]!.trim(), goal: utterance.trim(), say: "" };
  if (!ctx.teaching) { const ask = rings(u); if (ask) return { lane: "rings", ask, goal: utterance.trim(), say: "" }; }
  const goalOf = utterance.trim(), mind = (kind: "timer" | "alarm" | "reminder", text: string): Lane => ({ lane: "remind", kind, text, goal: goalOf, say: "" });
  if ((m = u.match(/^(?:set|start|put on|give me)? ?(?:a |an |me a )?(?:timer|countdown) (?:for |of )?(.+)$/)) || (m = u.match(/^(?:set|start|put on|give me)? ?(?:a |an )?(.+?) timer((?: for| called) .+)?$/))) return mind("timer", (m[1]! + (m[2] ?? "")).trim());
  if ((m = u.match(/^(?:set (?:an |my )?)?alarm (?:for |at )?(.+)$/)) || (m = u.match(/^wake me (?:up )?(?:at )?(.+)$/))) return mind("alarm", m[1]!);
  if ((m = said.match(/^(?:please |can you |could you )?remind me (.+?)[.!?]?$/i))) return mind("reminder", m[1]!);
  if ((m = u.match(/^(turn (on|off) )?(do not disturb|focus|dnd)( (on|off))?$/))) return { lane: "screen", goal: `Turn ${m[2] ?? m[5] ?? "on"} Do Not Disturb in Settings, under Focus`, say: "On it." };
  // "Take me to my badges" is a page. Directions are for the open road: asked for by that name, or with nothing open.
  if ((m = u.match(/^(directions|navigate|drive me|drive) to (.+)$/)) || (!ctx.app && (m = u.match(/^(take me) to (.+)$/)))) return { lane: "direct", steps: [{ tool: "open_url", args: { url: `maps://?daddr=${encodeURIComponent(m[2])}` } }], say: "Directions up." };
  const web = !ctx.app || /mobilesafari|chrome|springboard/i.test(ctx.app), found = ctx.teaching ? null : finds(u); if (found) return { lane: "direct", steps: [{ tool: "open_url", args: { url: found.url } }], say: found.say };
  // "Search for keycaps" while eBay is open means in eBay.
  if ((m = u.match(/^(search|google) (for )?(.+?)( on (youtube|ebay|amazon|reddit))?$/)) && !web && m[1] === "search" && !m[5]) return { lane: "screen", goal: utterance.trim(), say: "On it." };
  if (((m = u.match(/^(search|google) (?:the web )?(for )?(.+?)( on (youtube|ebay|amazon|reddit))?$/)) && !(m[1] === "search" && /^(?:in |through |on |all )?(?:my|our|this|that|these|those)\b/.test(m[3]!)) && plain(m[3]!)) || (/mobilesafari/i.test(ctx.app ?? "") && (m = u.match(/^(look up|look for|find) ()(.+?)()()$/)) && !POINTS.test(m[3]!))) {
    const q = encodeURIComponent(m[3]); const site = m[5];
    const url = site === "youtube" ? `https://m.youtube.com/results?search_query=${q}` : site === "ebay" ? `https://www.ebay.com/sch/i.html?_nkw=${q}` : site === "amazon" ? `https://www.amazon.com/s?k=${q}` : site === "reddit" ? `https://www.reddit.com/search/?q=${q}` : `https://www.google.com/search?q=${q}`;
    return { lane: "direct", steps: [{ tool: "open_url", args: { url } }], say: "Searching." };
  }
  // An app of their own plays only what is tapped there, so this ends at the list. That is one tap away, and at once.
  if ((m = cased.match(/^play (?:me )?(?:some |the )?(.{2,80}?) on (spotify|apple music|youtube music|youtube|you tube|soundcloud|netflix)$/i)) && !/^(?:this|that|it|music|something|anything|next)\b/i.test(m[1]!)) {
    const [name, at] = ({ spotify: ["Spotify", "https://open.spotify.com/search/"], "apple music": ["Apple Music", "https://music.apple.com/us/search?term="], "youtube music": ["YouTube Music", "https://music.youtube.com/search?q="], youtube: ["YouTube", "https://www.youtube.com/results?search_query="], "you tube": ["YouTube", "https://www.youtube.com/results?search_query="], soundcloud: ["SoundCloud", "https://soundcloud.com/search?q="], netflix: ["Netflix", "https://www.netflix.com/search?q="] } as Record<string, [string, string]>)[m[2]!.toLowerCase()]!;
    return { lane: "direct", steps: [{ tool: "open_url", args: { url: at + encodeURIComponent(m[1]!) } }], say: `Here is ${m[1]!} on ${name}. Tap the one you want.` };
  }
  if ((m = u.match(/^run (the )?(.+?) shortcut$/)) || (m = u.match(/^run shortcut (.+)$/))) return { lane: "direct", steps: [{ tool: "run_shortcut", args: { name: titleCase(m[2] ?? m[1]) } }], say: "Running it." };

  // "do that again (but for eBay)" — reuse the last goal with a substitution
  if ((m = u.match(/^(do (that|it) again|again|same thing)( but (for|with|on) (.+))?$/)) && ctx.lastGoal) {
    const swap = m[5];
    const goal = swap ? substitute(ctx.lastGoal, swap) : ctx.lastGoal;
    return route(goal, { ...ctx, lastGoal: undefined }).lane === "direct" ? route(goal, { knownApp: ctx.knownApp }) : { lane: DEVICE.test(goal) ? "screen" : "quick", goal, say: "On it." };
  }

  const recipe = ctx.recipes?.find(r => r.intent === u.replace(/[^a-z0-9 ]/g, ""));
  if (recipe) return { lane: "replay", recipe: recipe.name, params: {}, say: "On it." };

  const small = u.replace(/,? (?:wingman|please)$/, ""), op = /^(hi|hello|hey|hi there|hello there|hey there|good (morning|afternoon|evening)|yo|sup|hiya|what's up)$/.test(small) ? "hello"
    : /^(thanks|thank you|thanks a lot|thank you (so|very) much|thx)$/.test(small) ? "thanks"
    : /^(what time is it|what's the time|what is the time|tell me the time)( now| right now)?$/.test(small) ? "time"
    : /^(what day is it|what's the date|what is the date|what's today's date|what is today's date|today's date)( today)?$/.test(small) ? "date" : null;
  if (HELP.test(small)) return { lane: "offers", say: "" };
  if (op) return { lane: "local", op, goal: utterance.trim(), say: "" };
  if (!ctx.teaching && AGAIN.test(small)) return { lane: "local", op: "again", goal: utterance.trim(), say: "" };
  if (!ctx.teaching) { const sum = sums(small) ?? chance(small); if (sum) return { lane: "local", op: "sum", goal: utterance.trim(), say: sum }; }

  if ((m = said.match(/^(?:put (?:it|this) on autopilot|autopilot)\b[: ,]*([\s\S]*)$/i))) return { lane: "autopilot", goal: m[1].trim() || ctx.lastGoal || u, say: "On it, putting it on Autopilot." };
  // Big requests are not routed by keyword: the main Claude session decides whether to do it now or hand it off.
  const goal = utterance.trim(), screen = (guess?: boolean): Lane => ({ lane: "screen", goal, say: "On it.", ...(guess ? { guess } : {}) }), quick: Lane = { lane: "quick", goal, say: "" };
  if (/\b(?:agents?|bots?|coding session|claude code|codex|repo|repository|codebase|pull request)\b/.test(u) && /\b(?:make|create|start|set up|build|new|spin up|give me|launch|have|run|stop|pause|resume|delete|remove|change|how|what|which|show|list|status|tell|ask|open a|fix|work on|continue)\b/.test(u)) return quick;
  // The button under a design, and what is said about the ones on the page.
  if (/^change [“"][^”"]+[”"]:/i.test(goal) || (ctx.looks && /\b(?:first|second|third|fourth|last|middle) (?:one|version|design|page|flyer|poster|sign|slide|post|card|invitation|menu)\b|\b(?:version|design|number) (?:one|two|three|four|[1-4])\b/.test(u))) return quick;
  if (REPEATS.test(u)) return quick;
  // "Teach me how to grade cards", "quiz me on the presidents": a talk. "Teach me how to do this" is about what is open.
  if (/^(?:(?:can|could) you )?(?:teach me|explain|quiz me|tutor me|help me (?:learn|understand|study)|i want to learn|learn \w+ with me)\b/.test(u) && !POINTS.test(bare)) return quick;
  if (BIG.test(u) && !(ctx.active && ACT.test(bare))) return DEVICE.test(u) ? screen() : quick;
  if (WRITES.test(bare) && !POINTS.test(bare)) return DEVICE.test(u) ? screen() : quick;
  if (DEVICE.test(u) && !ASKS.test(bare)) return screen();
  const home = !ctx.app || ctx.app === "com.apple.springboard";
  // With an app open, a question is about that app until the screen model says otherwise. It hands over in half a second.
  if (ASKS.test(bare)) return /\b(?:time is it|it (?:going to|gonna) (?:rain|snow)|the weather)\b/.test(u) ? quick : DEVICE.test(u) || !home || (ctx.active && POINTS.test(bare)) ? screen(true) : quick;
  if (!ctx.app && MAKES.test(bare)) return quick;
  if (ACT.test(bare) || CORRECTS.test(u)) return screen(!ctx.active);
  // He is holding the iPad: anything else short enough to be about it goes there first too.
  return ctx.app && !MAKES.test(bare) && u.split(" ").length <= 14 ? screen(true) : !home && u.split(" ").length <= 20 ? screen(true) : quick;
}
/** "Send it" is a yes to a question about sending, and to nothing else. What the question quotes from the screen does not count. */
const SAYS: Record<string, string[]> = { send: ["send", "post"], text: ["send"], post: ["post"], share: ["post", "grant", "send"], publish: ["post"], buy: ["buy"], pay: ["buy"], order: ["buy"], subscribe: ["buy"], delete: ["delete"], remove: ["delete"], allow: ["grant"], confirm: ["*"], tap: ["*"] };
function sameVerb(u: string, does: string[]) {
  const m = u.match(/^(?:yes,? |yeah,? |ok,? |okay,? )?(send|text|post|buy|pay|delete|remove|share|publish|order|allow|confirm|tap|subscribe)(?: (?:it|that|this|for it|them|now))?(?: please)?$/), k = m && SAYS[m[1]!];
  return !!k && (k[0] === "*" || does.some(d => k.includes(d)));
}

const titleCase = (s: string) => s.replace(/(^|[\s-])\w/g, c => c.toUpperCase());
function substitute(goal: string, swap: string): string {
  const sites = Object.keys(SITE).concat(Object.keys(APP_ALIASES));
  for (const s of sites) if (new RegExp(`\\b${s}\\b`, "i").test(goal)) return goal.replace(new RegExp(`\\b${s}\\b`, "ig"), swap);
  return `${goal} (this time for ${swap})`;
}
