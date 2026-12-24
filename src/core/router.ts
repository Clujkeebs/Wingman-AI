// The fast router: decides the lane for an utterance with no model call (deterministic word matching,
// after Kestrel router.rs/context.rs and Freefall instant.py). Trivial intents compile straight to
// hand steps; only real reasoning reaches a big model.
export type Lane =
  | { lane: "direct"; steps: Step[]; say: string }          // no model: URL scheme / Shortcut / app launch
  | { lane: "local"; op: "hello" | "thanks" | "time" | "date"; goal: string; say: string } // answered on the brain, no model
  | { lane: "control"; op: "stop" | "kill" | "pause" | "resume" | "status"; say: string }
  | { lane: "replay"; recipe: string; params: Record<string, string>; say: string }
  | { lane: "screen"; goal: string; say: string; op?: "thread"; name?: string } // cheap fast model drives the screen; "thread" opens one person's texts with no model
  | { lane: "quick"; goal: string; say: string }             // short answer / small tool use, Claude or fast model
  | { lane: "autopilot"; goal: string; say: string }         // big: hand off
  | { lane: "memory"; op: "remember" | "forget"; text: string; say: string }
  | { lane: "project"; op: "run"; name: string; say: string }
  | { lane: "project"; op: "create"; name: string; goal: string; say: string }
  | { lane: "rule"; text: string; say: string }
  | { lane: "teach"; op: "start" | "stop"; name: string; say: string }
  | { lane: "flow"; op: "type"; text: string; submit: boolean; say: string }               // Flow: clean dictation, type it where the cursor is
  | { lane: "flow"; op: "dictionary" | "snippet"; key: string; value: string; say: string };

export type Step = { tool: string; args: Record<string, unknown> };

/** His name at the start, in the spellings speech recognition gives it. */
const WAKE = /^[\s,.!?]*(?:(?:hey|hay|hi|ok|okay|yo)[\s,.!]+)?wing[\s-]?(?:man|men|mann)\b[\s,.!?:]*/i;
export const unwake = (s: string) => s.replace(WAKE, "");
const norm = (s: string) => unwake(s).toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").replace(/[.!?]+$/, "").trim();

const SITE: Record<string, string> = {
  youtube: "https://m.youtube.com", gmail: "https://mail.google.com", github: "https://github.com", reddit: "https://www.reddit.com", ebay: "https://www.ebay.com", amazon: "https://www.amazon.com", claude: "https://claude.ai", "google docs": "https://docs.google.com", railway: "https://railway.com/dashboard",
};
const SITE_NAME: Record<string, string> = { youtube: "YouTube", github: "GitHub", ebay: "eBay" };
/** Words after "texts with" that are not a person. */
const NOT_NAME = /^(?:today|yesterday|this|last|the|a|an|my|me|you|him|her|them|it|us|that|these|those|someone|somebody|anyone|everyone|everybody|claude|chatgpt|wingman|slack|telegram|whatsapp|instagram|discord|unread|new|both|all|every|people)\b/i;
const NOT_IN_NAME = / (?:and|about|on|regarding|to|for|in|at|that|saying)(?: |$)/i;
const APP_ALIASES: Record<string, string> = { settings: "Settings", camera: "Camera", photos: "Photos", notes: "Notes", safari: "Safari", mail: "Mail", messages: "Messages", music: "Music", maps: "Maps", calendar: "Calendar", files: "Files", shortcuts: "Shortcuts", calculator: "Calculator", clock: "Clock", reminders: "Reminders" };

const BIG = /\b(build|make me|create (a|an|my)|design|launch|grow|advertis|market(ing)?|landing page|website|research|write (a|an|my) (plan|post|blog|essay|report|proposal)|every (day|morning|night|week)|each (day|week)|until|campaign|outreach|sponsor|partnership|deploy|refactor|fix the bug|pull request|\bpr\b|ship)\b/;
const DEVICE = /\b(on (my|the) (iphone|phone)|tap|text|message|imessage|reply|dm|send|call|facetime|scroll|on (my|the) ipad|in (the )?app|post (it|this)|like|follow|check my (messages|notifications|screen)|play|pause|turn (on|off)|volume|brightness|wifi|bluetooth|airplane)\b/;

export function route(utterance: string, ctx: { lastGoal?: string; recipes?: { name: string; intent: string }[]; teaching?: boolean } = {}): Lane {
  const u = norm(utterance).replace(/\s+on (my|the) (iphone|phone|ipad)$/, "");   // which device is picked before routing
  if (!u) return { lane: "control", op: "status", say: "I'm here." };
  if (/^(stop|stop everything|kill( it| switch)?|abort|emergency stop)$/.test(u)) return { lane: "control", op: "kill", say: "Stopped everything." };
  if (/^(cancel|never ?mind|forget it|stop that)$/.test(u)) return { lane: "control", op: "stop", say: "Cancelled." };
  if (/^(pause( autopilot)?|hold on)$/.test(u)) return { lane: "control", op: "pause", say: "Paused." };
  if (/^(resume|continue|go on|keep going)( autopilot)?$/.test(u)) return { lane: "control", op: "resume", say: "Resuming." };
  if (/^(status|what are you doing|what's (running|going on)|how's it going)$/.test(u)) return { lane: "control", op: "status", say: "" };

  let m: RegExpMatchArray | null;
  // memory keeps the owner's own casing and punctuation
  const said = unwake(utterance).trim();
  if ((m = said.match(/^(?:please\s+)?remember(?:\s+that)?[,:]?\s+(.+?)\.?$/i))) return { lane: "memory", op: "remember", text: m[1], say: "Got it." };
  if ((m = said.match(/^(?:please\s+)?forget(?:\s+that)?(?:\s+about)?[,:]?\s+(.+?)\.?$/i)) && !/^(it|that|everything)$/i.test(m[1])) return { lane: "memory", op: "forget", text: m[1], say: "Forgotten." };
  if ((m = said.match(/^(?:new|create|make|start a new) project[,:]?\s+(.+?)\s*[:\-–]\s*(.+)$/i))) return { lane: "project", op: "create", name: m[1].trim(), goal: m[2].trim(), say: `Project ${m[1].trim()} created.` };
  if ((m = u.match(/^(?:(?:go |start )?work(?:ing)? on|run|start|kick off) (?:the |my )?(?:project )?(.+?) (?:project )?(?:right )?now$/)) || (m = u.match(/^run (?:the |my )?project (.+)$/))) return { lane: "project", op: "run", name: m[1], say: "On it." };
  if ((m = u.match(/^(always|never) (ask( me)? before|let you|do) (.+)$/)) || (m = u.match(/^(new rule|rule)[: ]+(.+)$/))) return { lane: "rule", text: u, say: "Rule card drafted. Tap to approve." };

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
  if ((m = u.match(/^(watch me|teach( you)?|learn( this)?|i'll show you)( how( to)?)?[: ]*(.*)$/))) return { lane: "teach", op: "start", name: m[6] || "untitled", say: "Watching. Do it, then say done." };
  if (/^(done|that's it|stop watching|done teaching|got it\?)$/.test(u) && ctx.teaching) return { lane: "teach", op: "stop", name: "", say: "Learned it." };
  if (/^(go )?home( screen)?$/.test(u)) return { lane: "direct", steps: [{ tool: "home", args: {} }], say: "Home." };
  if ((m = u.match(/^(?:scroll|page) (down|up)(?: a (?:bit|little))?$/))) return { lane: "direct", steps: [{ tool: "swipe", args: { direction: m[1] === "down" ? "up" : "down" } }], say: "Scrolled." };
  if ((m = u.match(/^(?:scroll|go|jump) (?:all the way )?(?:to )?(?:the )?(top|bottom)(?: of (?:the|this) (?:page|screen))?$/)) || (m = u.match(/^scroll all the way (up|down)$/)))
    return { lane: "direct", steps: [{ tool: "scroll_end", args: { edge: /top|up/.test(m[1]) ? "top" : "bottom" } }], say: /top|up/.test(m[1]) ? "Top." : "Bottom." };
  if (/^(go )?back( (a|one) (page|screen))?$/.test(u)) return { lane: "direct", steps: [{ tool: "go_back", args: {} }], say: "Back." };
  // Texts, or one person's texts. Only opening: anything else to do there goes to the screen model with its approvals.
  const cased = raw.replace(/’/g, "'").replace(/\s+/g, " ").replace(/,? please[.!?]*$/i, "").replace(/[.!?]+$/, "").trim();
  const thread = (name: string): Lane => ({ lane: "screen", op: "thread", name, goal: cased, say: `Opening your texts with ${/[A-Z]/.test(name) ? name : titleCase(name)}.` });
  if ((m = cased.match(/^(?:go to|open|show me|pull up) (?:my |the )?(?:texts?|text messages|messages?|imessages?)(?: (?:with|from) ([a-z][\w'.-]*(?: [a-z][\w'.-]*){0,2}))?$/i))) {
    if (!m[1]) return { lane: "direct", steps: [{ tool: "open_app", args: { app: "Messages" } }], say: "Opening Messages." };
    if (!NOT_NAME.test(m[1]) && !NOT_IN_NAME.test(m[1])) return thread(m[1]);
  }
  if ((m = cased.match(/^(?:go to|open|show me|pull up) ([a-z]+(?: [a-z]+)?)'s (?:texts?|messages?)$/i))) return NOT_NAME.test(m[1]) ? { lane: "quick", goal: raw, say: "" } : thread(m[1]);
  if ((m = u.match(/^(open|launch|start|go to|pull up) (the )?(.+?)( app)?$/))) {
    const target = m[3];
    if (Object.hasOwn(SITE, target)) { const name = SITE_NAME[target] ?? titleCase(target); return { lane: "direct", steps: [{ tool: "open_site", args: { name, url: SITE[target] } }], say: `Opening ${name}.` }; }
    if (/^https?:\/\/|\.(com|org|io|app|dev|net)\b/.test(target)) return { lane: "direct", steps: [{ tool: "open_url", args: { url: target.startsWith("http") ? target : `https://${target}` } }], say: "Opening it." };
    if (target.split(" ").length <= 3 && !DEVICE.test(target) && !BIG.test(target)) return { lane: "direct", steps: [{ tool: "open_app", args: { app: APP_ALIASES[target] ?? titleCase(target) } }], say: `Opening ${titleCase(target)}.` };
  }
  if ((m = u.match(/^(set (a |an )?)?timer (for )?(.+)$/)) || (m = u.match(/^(.+) timer$/))) return { lane: "direct", steps: [{ tool: "run_shortcut", args: { name: "Wingman Timer", input: (m[4] ?? m[1]).trim() } }], say: "Timer set." };
  if ((m = u.match(/^(set (an |my )?)?alarm (for )?(.+)$/))) return { lane: "direct", steps: [{ tool: "run_shortcut", args: { name: "Wingman Alarm", input: m[4] } }], say: "Alarm set." };
  if ((m = u.match(/^remind me (to )?(.+)$/))) return { lane: "direct", steps: [{ tool: "run_shortcut", args: { name: "Wingman Reminder", input: m[2] } }], say: "I'll remind you." };
  if ((m = u.match(/^(turn (on|off) )?(do not disturb|focus|dnd)( (on|off))?$/))) return { lane: "direct", steps: [{ tool: "run_shortcut", args: { name: "Wingman Focus", input: m[2] ?? m[5] ?? "toggle" } }], say: "Done." };
  if ((m = u.match(/^(directions|navigate|take me) to (.+)$/))) return { lane: "direct", steps: [{ tool: "open_url", args: { url: `maps://?daddr=${encodeURIComponent(m[2])}` } }], say: "Directions up." };
  if ((m = u.match(/^(search|google) (for )?(.+?)( on (youtube|ebay|amazon|reddit))?$/)) || (m = u.match(/^(find|look up|look for)( me)? (?!(?:my|our|out|what|how|who|why|where|when|if|whether)\b)(.+?)( on (youtube|ebay|amazon|reddit))$/))) {
    const q = encodeURIComponent(m[3]); const site = m[5];
    const url = site === "youtube" ? `https://m.youtube.com/results?search_query=${q}` : site === "ebay" ? `https://www.ebay.com/sch/i.html?_nkw=${q}` : site === "amazon" ? `https://www.amazon.com/s?k=${q}` : site === "reddit" ? `https://www.reddit.com/search/?q=${q}` : `https://www.google.com/search?q=${q}`;
    return { lane: "direct", steps: [{ tool: "open_url", args: { url } }], say: "Searching." };
  }
  if ((m = u.match(/^run (the )?(.+?) shortcut$/)) || (m = u.match(/^run shortcut (.+)$/))) return { lane: "direct", steps: [{ tool: "run_shortcut", args: { name: titleCase(m[2] ?? m[1]) } }], say: "Running it." };

  // "do that again (but for eBay)" — reuse the last goal with a substitution
  if ((m = u.match(/^(do (that|it) again|again|same thing)( but (for|with|on) (.+))?$/)) && ctx.lastGoal) {
    const swap = m[5];
    const goal = swap ? substitute(ctx.lastGoal, swap) : ctx.lastGoal;
    return route(goal, { ...ctx, lastGoal: undefined }).lane === "direct" ? route(goal, {}) : { lane: DEVICE.test(goal) ? "screen" : "quick", goal, say: "On it." };
  }

  const recipe = ctx.recipes?.find(r => r.intent === u);
  if (recipe) return { lane: "replay", recipe: recipe.name, params: {}, say: "On it." };

  const small = u.replace(/,? (?:wingman|please)$/, ""), op = /^(hi|hello|hey|hi there|hello there|hey there|good (morning|afternoon|evening)|yo|sup|hiya|what's up)$/.test(small) ? "hello"
    : /^(thanks|thank you|thanks a lot|thank you (so|very) much|thx)$/.test(small) ? "thanks"
    : /^(what time is it|what's the time|what is the time|tell me the time)( now| right now)?$/.test(small) ? "time"
    : /^(what day is it|what's the date|what is the date|what's today's date|what is today's date|today's date)( today)?$/.test(small) ? "date" : null;
  if (op) return { lane: "local", op, goal: utterance.trim(), say: "" };

  if ((m = said.match(/^(?:put (?:it|this) on autopilot|autopilot)\b[: ,]*([\s\S]*)$/i))) return { lane: "autopilot", goal: m[1].trim() || ctx.lastGoal || u, say: "On it, putting it on Autopilot." };
  // Big requests are not routed by keyword: the main Claude session decides whether to do it now or hand it off.
  if (DEVICE.test(u)) return { lane: "screen", goal: utterance.trim(), say: "On it." };
  return { lane: "quick", goal: utterance.trim(), say: "" };
}

const titleCase = (s: string) => s.replace(/(^|[\s-])\w/g, c => c.toUpperCase());
function substitute(goal: string, swap: string): string {
  const sites = Object.keys(SITE).concat(Object.keys(APP_ALIASES));
  for (const s of sites) if (new RegExp(`\\b${s}\\b`, "i").test(goal)) return goal.replace(new RegExp(`\\b${s}\\b`, "ig"), swap);
  return `${goal} (this time for ${swap})`;
}
