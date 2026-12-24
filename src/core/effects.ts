// What an action on the screen would really do. Approvals are decided here, from the control about to be used and the
// screen around it, never from the words of a request or a plan. Opening, reading, searching and scrolling do nothing
// that lasts, so they have no effect and never ask. Deterministic on purpose: no model gets to say "this is harmless".
import type { Element } from "../ictrl/pagesource.js";

export type EffectKind =
  | "buy"      // money leaves
  | "send"     // someone gets a message, a call or an invitation
  | "post"     // others can see it
  | "delete"   // something is gone
  | "grant"    // someone or something gets access
  | "secret"   // a password or a one-time code is typed
  | "unclear"; // nobody can tell what it does, at a place where it matters

export interface OnScreen { app: string; elements: Element[]; alert?: string; keyboard?: boolean }
export interface Doing {
  op: "tap" | "type" | "enter" | "open" | "url" | "swipe" | "home" | "shortcut";
  /** The control under the finger, as the device describes it. */
  control?: Pick<Element, "kind" | "text">;
  text?: string;
  screen?: OnScreen | null;
  /** The field that has the cursor, when known. */
  field?: string;
  /** What the model itself says this does. It can only add care, never take it away. */
  declared?: EffectKind;
  /** What the owner asked for, in their words. It can only settle small things (a like, a call), never money, messages or deleting. */
  asked?: string;
}
export interface Effect { kind: EffectKind; why: string }

/** Apps wrap names in marks nobody sees. A mark must not hide a word. */
const clean = (s = "") => s.normalize("NFKC").replace(/[\p{Cf}\u034f\ufe00-\ufe0f]/gu, "").replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
/** The words on the control itself: a value or a second line is about it, not on it. */
const face = (t: string) => clean(t).split(/ = |, | \| /)[0]!.toLowerCase().replace(/[.…!:]+$/, "").trim();
const words = (s: string) => s.split(" ").filter(Boolean).length;
const MONEY = /(?:[$€£¥]\s?\d|\b\d+[.,]\d{2}\s?(?:usd|eur|gbp|€|£)|\b(?:usd|eur|gbp)\s?\d)/i;

const BUY = /^(?:(?:yes,? )?(?:buy|purchase|pay|donate|tip|subscribe|rent|pre-?order)(?: it)?(?: now| today)?$|buy (?:it )?now\b|buy with\b|buy (?:for|\d)|pay (?:now|with|\$|€|£|\d|securely|in full|bill|balance)|(?:confirm|review|agree|continue|submit)(?:,| and| &) (?:pay|buy|order|purchase|subscribe)|(?:place|submit|complete|confirm|send)(?: your| my| the)? (?:order|purchase|payment|bid|offer|donation|booking|reservation)|order now$|(?:place )?bid (?:now|\$|€|£|\d)|place (?:a )?bid$|bid$|1-click|slide to (?:pay|buy|order)|swipe to (?:pay|buy|order)|double[- ]click to pay|(?:start|begin) (?:my |your )?(?:free )?(?:trial|membership|subscription)|try (?:it )?(?:free|for free)|(?:go|get|upgrade to|unlock|try) (?:pro|premium|plus|gold|ultra|unlimited)\b|upgrade(?: now| plan)?$|add (?:money|funds|cash)|(?:send|transfer|withdraw|deposit|request|wire|cash out)(?: money| funds| cash| \$.*| €.*| £.*)$|transfer$|withdraw$|top up|reload \$|book now$|reserve now$|check ?out with\b|(?:express|shop|apple|google|amazon) (?:pay|checkout)$)/;
/** Places that show purchases. Looking at them costs nothing. */
const LOOKS = /\b(?:history|details?|methods?|settings|summary|again|options|activity|receipts?|status|folder|protection|policy|help|guide|later|list|info|terms)$/;
const SEND = /^(?:send(?: (?:now|it|message|text|email|reply|invites?|invitation|request|all|anyway|later|without subject|code|link|copy|photo|to .{1,40}))?|send, .*|resend|unsend|invite(?: (?:people|friends|someone|all|to .{1,40}))?|send as .*|reply all and send|rsvp|accept invitation|decline invitation|submit application|apply now|submit assignment|turn in|hand in)$/;
const CALL = /^(?:call|(?:audio|video|voice|facetime|wi-?fi) call|facetime(?: audio| video)?|call back|dial|start (?:a )?call|join call|call .{1,40}|emergency call|sos)$/;
const POST = /^(?:(?:post|publish|tweet|post now|publish now|go live|share now|post (?:reply|comment|story|all|to .{1,40})|submit (?:feedback|review|comment|post|report|rating)|add to (?:your )?story|share to .{1,40}|share (?:post|reel|story)|post review|retweet|repost|list (?:it|item) now|list it|list your item|publish listing|leave review))$/;
const SOCIAL = /^(?:like|love|heart|upvote|downvote|follow|unfollow|friend|add friend|unfriend|subscribe|join|connect|vote|react|block|report|mute)$/;
const DELETE = /^(?:(?:yes,? )?(?:delete|remove|erase|trash|discard|clear|wipe|destroy|uninstall|deactivate|unsend|undo send|empty)(?: (?!folder|items?$|mailbox|settings|history$).{1,40})?|(?:delete|clear|erase) (?:history|items?)|move to (?:trash|bin)|(?:empty|clear) (?:trash|bin)|bin|reset(?: .{1,40})?|close (?:my )?account|cancel (?:order|subscription|membership|booking|reservation|plan|appointment|event|listing)|end listing|leave (?:group|conversation|chat|team|server)|sign out of all.*|restore|factory reset.*|offload app|delete app|remove app)$/;
const GRANT = /^(?:allow(?! (?:fewer|less)).*|always allow|authori[sz]e.*|grant.*|give (?:access|permission).*|trust(?: .*)?|install(?: now| anyway| profile)?|approve(?: .*)?|share (?:my )?(?:location|contacts?|password).*|(?:turn on|enable|start) (?:location|screen) (?:sharing|recording|services)|share screen|start broadcast|add (?:account|collaborator|member|people|user)s?|make (?:admin|owner|public)|accept request|pair|unlock with .*|use (?:passkey|face id|touch id))$/;
const DECLINES = /^(?:don't|do not|not now|never|deny$|decline$|no$|no,? thanks|cancel$|skip\b|later$|maybe later|keep\b|back$|go back$|close$|dismiss|ask app not)/;
/** Says yes to whatever the screen is asking. What it does is on the screen, not on the button. */
const CONFIRMS = /^(?:ok(?:ay)?|yes|confirm|continue|proceed|submit|agree|i agree|accept(?: all)?|done|apply|finish|next|go|got it|sure|complete|sign|activate|enable|turn on|swipe|slide.*|double.*|→|➤|➡|›)$/;
const PRICE_ONLY = /^(?:get|open|free)?\s*[$€£¥]\s?\d[\d.,]*(?:\s?(?:usd|a month|\/mo(?:nth)?|per month|\/yr))?$/;

const COMPOSE = /\b(?:imessage|text message|message|reply|comment|write a|say something|add a comment|what's happening|post|caption|tell others|note to seller|send a message|body|subject|to:|chat|status update)\b/i;
const FINDS = /\b(?:search|find|filter|address|url|website|look up|go to|jump|where to|destination|title|name|notes?|label|location|starts?|ends?)\b/i;
const CHATS = /MobileSMS|whatsapp|telegram|discord|slack|messenger|instagram|snapchat|signal|teams|wechat|mail|outlook|gmail|twitter|threads|facebook|tiktok|reddit/i;
const PAYING = /\b(?:order total|total due|grand total|amount due|place your order|confirm and pay|payment method|pay with|billed|auto-?renew|recurring|per month|a month|checkout|subscription|your bid|purchase)\b/i;
const ERASING = /\b(?:delete|erase|remove|permanently|cannot be undone|can't be undone|will be lost|discard|uninstall|cancel your|unsubscribe)\b/i;
const SENDING = /\b(?:send (?:this|to|as)|will be sent|recipients?|publish|post this|everyone will|share with|submit your)\b/i;
const ACCESS = /\b(?:would like (?:to|access)|wants? (?:to )?access|allow .{1,60} to|permission|access to your|sign in to|authorize|trust this)\b/i;

const isField = (k: string) => /^(?:TextField|TextView|SecureTextField|SearchField)$/.test(k);
/** A long line is something to read (a message, a listing, a row), whatever words are in it. */
const isContent = (kind: string, text: string) => /^(?:Cell|StaticText|Link|Image|Other)$/.test(kind) && (words(clean(text)) > 5 || /, /.test(clean(text)));

/** Is a price or a total part of what this screen is about to do? */
const payingScreen = (s?: OnScreen | null) => !!s && s.elements.some(e => PAYING.test(clean(e.text))) && s.elements.some(e => MONEY.test(clean(e.text)));
/** From, to and an amount: a transfer about to happen. */
const amountScreen = (s?: OnScreen | null) => !!s && s.elements.some(e => MONEY.test(clean(e.text))) && s.elements.some(e => /^(?:from|to|amount|payee|recipient|account|review|you(?:'re| are) (?:sending|paying|moving))\b/i.test(clean(e.text)));
/** Ways in: codes, keys and links that open a door or a document, and people who are added to it. */
const KEYS = /^(?:(?:create|add|generate|issue|make|share|send|new|copy|get|enable|turn on|activate)\b.*\b(?:code|key|pass|passkey|link|token|access|guest|user|member|person|people|collaborator|admin|owner|permission|sharing)s?|(?:unlock|open|disarm|disable)\b.*\b(?:door|gate|garage|lock|alarm|security|protection)|unlock|disarm|make (?:it )?public|anyone with the link|add to (?:household|family|group|team))$/;
const composed = (s?: OnScreen | null) => !!s?.elements.some(e => isField(e.kind) && e.kind !== "SearchField" && / = \S/.test(e.text) && !FINDS.test(e.text.split(" = ")[0]!));
const said = (asked: string | undefined, re: RegExp) => !!asked && re.test(clean(asked).toLowerCase());

function onTap(d: Doing): Effect[] {
  const kind = d.control?.kind ?? "", raw = clean(d.control?.text ?? d.text ?? ""), f = face(raw), s = d.screen, out: Effect[] = [];
  const add = (k: EffectKind, why: string) => { if (!out.some(e => e.kind === k)) out.push({ kind: k, why }); };
  if (isField(kind)) return out; // only puts the cursor there
  if (s?.alert !== undefined && !DECLINES.test(f)) add("grant", "a system prompt is asking for permission");
  if (!f || /^#?\d+$|^[\d.]+,[\d.]+$/.test(raw) && !kind) {
    if (payingScreen(s) || composed(s)) add("unclear", "a button without a name, where money or a message is waiting");
    return out;
  }
  if (DECLINES.test(f)) return out;
  // A folder or a mailbox called Trash is a place. A button called Trash throws something away.
  const row = /^(?:Cell|StaticText|Tab|Icon)$/.test(kind), place = row && /^(?:trash|bin|sent|drafts?|deleted items|recently deleted|reset|posts?|likes?|friends?|orders?|purchases?|calls?|transfers?|transfer or reset .*|payments?)$/.test(f);
  if (place || isContent(kind, raw)) {
    if (MONEY.test(f) && BUY.test(f)) add("buy", `"${f}" spends money`);
    return out;
  }
  if (!LOOKS.test(f)) {
    if (BUY.test(f) || PRICE_ONLY.test(f)) add("buy", `"${f}" spends money`);
    else if (MONEY.test(raw) && /^(?:Button|Link|Cell)$/.test(kind) && /\b(?:pro|premium|plus|month|year|week|subscribe|trial|unlock|buy|pay|order|upgrade)\b/i.test(raw)) add("buy", `"${f}" has a price on it`);
  }
  // Words for "do it" on a page about an amount, whatever this app calls it.
  if (/^(?:submit|confirm|complete|finish|place|make|approve|authori[sz]e|move|transfer|pay|send|add|withdraw|deposit|load|reload|bet|bid|offer|request|schedule|tip|donate|give|cash|exchange|convert|trade|sell|invest)\b/.test(f) && !LOOKS.test(f)) {
    if (MONEY.test(raw) || /\b(?:transfer|payment|money|funds|order|purchase|deposit|withdrawal|trade|wager)$/.test(f)) add("buy", `"${f}" moves money`);
    else if (amountScreen(s) && /^(?:submit|confirm|complete|approve|authori[sz]e|move|transfer|withdraw|deposit|send|schedule)\b/.test(f)) add("buy", `"${f}" moves money`);
    else if (/^submit\b/.test(f) && !/\b(?:search|filter|query)$/.test(f) && !POST.test(f) && f !== "submit") add("send", `"${f}" hands it in`);
  }
  if (KEYS.test(f)) add("grant", `"${f}" lets someone in`);
  if (SEND.test(f)) add("send", `"${f}" sends it`);
  if (CALL.test(f) && !said(d.asked, /\b(?:call|facetime|ring|dial|phone)\b/)) add("send", `"${f}" calls someone`);
  if (POST.test(f)) add("post", `"${f}" makes it public`);
  if (SOCIAL.test(f) && !said(d.asked, new RegExp(`\\b${f.split(" ").at(-1)}\\b`))) add("post", `"${f}" shows others what you did`);
  if (DELETE.test(f) && !(f === "clear" && (s?.keyboard || s?.elements.some(e => e.kind === "SearchField"))) && !/^(?:clear|remove|reset) (?:text|search|filters?|sort)/.test(f) && f !== "clear text") add("delete", `"${f}" takes something away`);
  if (GRANT.test(f)) add("grant", `"${f}" gives access`);
  // Reply, Share and Comment open something first. Once there is text to go out, the same word sends it.
  if (/^(?:reply|share|comment|done|save)$/.test(f) && f !== "save" && f !== "done" && composed(s)) add("post", `"${f}" sends what was written`);
  if (/^(?:arrow up|up arrow|paper ?plane|submit|enter|return)$/.test(f) && (composed(s) || (s && CHATS.test(s.app)))) add("send", `"${f}" sends what was written`);
  if (kind === "Switch" && s && /Preferences/i.test(s.app) && s.elements.some(e => /^(?:location services|camera|microphone|contacts|photos|tracking|bluetooth sharing|local network|screen recording|full access|accessibility)$/i.test(face(e.text)) && e.y < 90)) add("grant", "a switch that gives an app access");
  // A yes to a question: the question says what it does.
  if (CONFIRMS.test(f) && s && !out.length) {
    const about = s.elements.filter(e => !isContent(e.kind, e.text) || /\?/.test(e.text)).map(e => clean(e.text)).join(" \n "), all = s.elements.map(e => clean(e.text)).join(" \n ");
    const final = !/^(?:next|continue|proceed|go|got it|done)$/.test(f);
    if (payingScreen(s) && final) add("buy", `"${f}" agrees to pay`);
    if (s.elements.length < 14 || /\?/.test(about)) {
      if (ERASING.test(about) && /\?|undone|permanently/i.test(all)) add("delete", `"${f}" agrees to delete it`);
      if (SENDING.test(about) && final) add("send", `"${f}" agrees to send it`);
      if (ACCESS.test(about)) add("grant", `"${f}" agrees to give access`);
    }
  }
  return out;
}

const SECRET_TEXT = /\b(?:password|passcode|pin|verification code|security code|one[- ]time code|2fa(?: code)?|otp|cvv|cvc|social security(?: number)?|ssn)\b\s*(?:is|was|:|=|to)\s*\S/i;
const SECRET_FIELD = /\b(?:password|passcode|pin\b|verification code|security code|one[- ]time|2fa|otp|cvv|cvc|card number|social security)/i;

function onType(d: Doing): Effect[] {
  const secure = d.control?.kind === "SecureTextField" || SECRET_FIELD.test(clean(d.field ?? ""));
  return secure || SECRET_TEXT.test(clean(d.text)) ? [{ kind: "secret", why: "a password or a code" }] : [];
}

/** Return does what the field is for: it searches, or it sends. */
function onReturn(d: Doing): Effect[] {
  const field = clean(d.field ?? ""), s = d.screen;
  if (d.control?.kind === "SearchField" || (field && FINDS.test(field) && !COMPOSE.test(field))) return [];
  if (field ? COMPOSE.test(field) : s && CHATS.test(s.app) && !s.elements.some(e => e.kind === "SearchField" && / = \S/.test(e.text)))
    return [{ kind: /comment|happening|caption|status/i.test(field) ? "post" : "send", why: "Return sends what was written" }];
  if (payingScreen(s)) return [{ kind: "unclear", why: "Return on a payment screen" }];
  return [];
}

function onLink(url = "", asked?: string): Effect[] {
  const u = clean(url);
  if (/^(?:tel|telprompt|facetime|facetime-audio):/i.test(u)) return said(asked, /\b(?:call|facetime|ring|dial|phone)\b/) ? [] : [{ kind: "send", why: "it calls someone" }];
  if (/^(?:venmo|cashapp|paypal|squarecash):.*(?:pay|send|amount)/i.test(u)) return [{ kind: "buy", why: "it starts a payment" }];
  if (/^itms-services:/i.test(u)) return [{ kind: "grant", why: "it installs something" }];
  return [];
}

export function effectsOf(d: Doing): Effect[] {
  const seen = effectsSeen(d), k = d.declared;
  // A row or a field that the model is nervous about is still only a row or a field.
  if (!k || seen.length || (d.op === "tap" && (isField(d.control?.kind ?? "") || isContent(d.control?.kind ?? "", clean(d.control?.text)) || DECLINES.test(face(d.control?.text ?? "")) || LOOKS.test(face(d.control?.text ?? ""))))) return seen;
  return [{ kind: k, why: `"${face(d.control?.text ?? d.text ?? "")}" is the step that does it` }];
}
function effectsSeen(d: Doing): Effect[] {
  switch (d.op) {
    case "tap": return onTap(d);
    case "type": return onType(d);
    case "enter": return onReturn(d);
    case "url": return onLink(d.text, d.asked);
    // A shortcut can do anything, and its name is all there is to see.
    case "shortcut": return onTap({ ...d, op: "tap", control: { kind: "Button", text: d.text ?? "" } });
    default: return [];
  }
}

/** A tool of a connected service: its own name says what it does. The words in its input are content. */
const VERB: [RegExp, EffectKind][] = [
  [/^(?:buy|pay|purchase|charge|checkout|transfer|refund|payout|withdraw|subscribe|order|donate|bid|invoice)$/, "buy"],
  [/^(?:send|reply|forward|invite|email|message|dm|call|sms|notify|submit|schedule_send|respond)$/, "send"],
  [/^(?:post|publish|tweet|comment|share|announce|broadcast|release|merge|deploy)$/, "post"],
  [/^(?:delete|remove|trash|erase|destroy|purge|archive_project|drop|wipe|revoke|cancel|reset|terminate)$/, "delete"],
  [/^(?:grant|authorize|permit|unlock|collaborator|permission|permissions|role)$/, "grant"],
];
export function toolEffects(name: string, input?: any): Effect[] {
  if (name === "Bash") {
    const c = clean(String(input?.command ?? ""));
    if (/\brm\s+-[a-z]*[rf]|\bgit\s+push\b.*(?:--force|-f\b|--delete)|\bgit\s+(?:reset\s+--hard|clean\s+-)|\b(?:drop|truncate)\s+(?:table|database)|\bdelete\s+from\b|\bshred\b|\bmkfs|-X\s*DELETE|\b(?:railway|vercel|netlify|gh)\b.*\b(?:delete|remove|rm|down|destroy)\b/i.test(c)) return [{ kind: "delete", why: "the command deletes something" }];
    if (/\b(?:sendmail|mail\s+-s|twilio|gh\s+(?:pr|issue)\s+(?:comment|create|merge|close))\b/i.test(c)) return [{ kind: "post", why: "the command writes to others" }];
    return [];
  }
  const m = name.match(/^(?:mcp__)?(.+?)__(.+)$/);
  if (!m || m[1] === "wingman" || m[1] === "hands") return [];
  const parts = m[2]!.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (/^(?:get|list|search|read|find|fetch|query|describe|show|check|view|lookup|count|draft)$/.test(parts[0] ?? "") || (parts.includes("draft") && !parts.includes("send") && !parts.includes("delete"))) return [];
  const out: Effect[] = [];
  for (const [re, kind] of VERB) if (parts.some(p => re.test(p))) out.push({ kind, why: `${m[2]!.replace(/[_-]+/g, " ")} (${m[1]!.replace(/[_-]+/g, " ")})` });
  return out;
}

const PLAIN = /^(?:the|and|for|you|your|open|go|show|tap|please|this|that|one|with|from|into|now|next|okay|yes|continue|submit|done|more)$/;
const stem = (t: string) => (clean(t).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(w => !PLAIN.test(w)).map(w => w.slice(0, 5));
/** The owner said the words that are on this control, so using it is their choice and not the screen's. */
export function ownerNamed(asked: string | undefined, control: string): boolean {
  const have = new Set(stem(asked ?? "")), want = stem(face(control));
  return want.length > 0 && !CONFIRMS.test(face(control)) && want.filter(w => have.has(w)).length * 2 >= want.length;
}

const FOLLOWS = /^(?:(?:yes|yeah|ok|okay|sure|please|now|then|and|just)[ ,]+)*(?:do it|do that|go ahead|go for it|finish(?: it| up)?|submit(?: it)?|confirm(?: it)?|continue|again|try again|yes|ok(?:ay)?|sure|done)\b/i;
const WANTS: Record<EffectKind, RegExp> = {
  buy: /\b(?:move|put|bucks|dollars|\$ ?\d+|buy|pay|paid|purchase|order(?! history| by| number| details?)|re-?order|check ?out|subscribe|upgrade|get (?!to\b|back\b|out\b|rid\b)|book|reserve|bid|donate|tip|rent|top up|transfer|send|withdraw|deposit|trial|pro\b|premium)/i,
  send: /\b(?:send|text|tell|repl(?:y|ies)|respond|answer|message|dm|email|mail|write|invite|forward|let \w+(?: \w+)? know|ask|say|share|call|facetime|ring|dial|thank|wish|rsvp|apply|submit|turn in|hand in|unsend)\b/i,
  post: /\b(?:post|publish|share|tweet|comment|repl(?:y|ies)|review|feedback|like|heart|love|follow|unfollow|join|vote|upvote|list|sell|repost|story|react|friend|subscribe|connect|block|report|mute|rate|rating|send|write|say)\b/i,
  delete: /\b(?:delete|remove|erase|trash|bin|throw|get rid|clear|discard|cancel|uninstall|wipe|empty|leave|close|reset|restore|unsend|undo|take (?:it|that|this|them) (?:off|out|away|down)|end|drop|clean)\b/i,
  grant: /\b(?:allow|let|give|grant|make|create|get|open|unlock|disarm|code|key|link|invite|send|public|access|permission|share|turn on|enable|install|trust|connect|authori[sz]e|approve|accept|add|pair|sign in|log ?in|unlock|download|use my|join|set ?up|update)\b/i,
  secret: /./, unclear: /./,
};
/** Only wants to see something. "Show me my sent mail" sends nothing, whatever words are in it. */
const LOOKING = /^(?:(?:um+|uh+|oh|so|okay|ok|now|then|and|please|just|can you|could you|no|wait|actually|never ?mind|forget it)[ ,.]+)*(?:show|open|go (?!ahead)|take me|bring|pull up|check(?! ?out)|read|see|view|find|look|search|scroll|what|who|which|where|when|why|how|is|are|do|does|did)\b/i;
/** Do the owner's words call for this? When they do not, the tap is the model's mistake, and asking about it would only bother them. */
export function callsFor(kinds: EffectKind[], said: string[]): boolean {
  const last = clean(said.at(-1)), words = clean(FOLLOWS.test(last) ? said.join(" ") : last);
  if (LOOKING.test(last) && !FOLLOWS.test(last) && !/\b(?:and|then|so i can)\b/i.test(last)) return false;
  return kinds.every(k => WANTS[k].test(words));
}
