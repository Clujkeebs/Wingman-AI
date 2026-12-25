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
export interface Effect { kind: EffectKind; why: string;
  /** small: a like, a filter. big: everything, for good, or an account. */
  size?: "small" | "big" }

/** Apps wrap names in marks nobody sees. A mark must not hide a word. */
const clean = (s = "") => s.normalize("NFKC").replace(/[\p{Cf}\u034f\ufe00-\ufe0f]/gu, "").replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
/** Icons carry names like "paperplane.fill" and "btnPlaceOrder"; other languages have their own few words. */
const ICON: [RegExp, string][] = [[/^(?:paper ?plane|➤|send icon)$/, "send"], [/^(?:trash|xmark bin|bin|🗑)$/, "delete"], [/^minus$/, "remove"], [/^phone(?: arrow up right| down)?$/, "call"], [/^heart$/, "like"], [/^lock open$/, "unlock"], [/^(?:checkmark|✓|✔|check)$/, "confirm"], [/^arrow up$/, "arrow up"], [/^person badge plus$/, "add person"]];
const TONGUES: Record<string, string> = { enviar: "send", senden: "send", envoyer: "send", invia: "send", pagar: "pay", payer: "pay", bezahlen: "pay", comprar: "buy", "comprar ahora": "buy now", kaufen: "buy", "jetzt kaufen": "buy now", acheter: "buy", eliminar: "delete", borrar: "delete", supprimer: "delete", "löschen": "delete", excluir: "delete", publicar: "post", permitir: "allow", autoriser: "allow", erlauben: "allow", confirmar: "confirm", confirmer: "confirm" };
function named(t: string): string {
  const s = clean(t).split(/ = |, | \| /)[0]!.replace(/[.…!:]+$/, "").trim(), l = s.toLowerCase();
  if (Object.hasOwn(TONGUES, l)) return TONGUES[l]!;
  if (!s.includes(" ") && (/^[a-z]+(?:[._-][a-z0-9]+)+$/.test(s) || /^(?:btn|button|ic|icon|cta)[A-Z]/.test(s) || /^[✓✔➤🗑]$/u.test(s))) {
    const w = s.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[._\s-]+/).filter(x => !/^(?:fill|circle|square|rectangle|btn|button|icon|ic|cta)$/.test(x)).join(" ");
    return ICON.find(([re]) => re.test(w))?.[1] ?? w;
  }
  return ICON.find(([re]) => re.test(l))?.[1] ?? l;
}
/** What the label comes down to: "Swipe to place order", "Agree & Pay" and "Yes, delete it" are place order, pay and delete it. */
function face(t: string): string {
  let f = named(t);
  for (let i = 0; i < 4; i++) {
    const was = f;
    f = f.replace(/^(?:yes|no|ok|okay|sure|please)[,:]? (?=(?!thanks|thank)\S+)/, "").replace(/^i(?:'d like| want) to /, "")
      .replace(/^(?:press|tap|click|swipe|slide|hold|double[- ]?click|double[- ]?tap)(?: and hold| here| button)?(?: up| right| left| twice)? to /, "")
      .replace(/^(?:agree|confirm|review|continue|submit|finish|accept|save|verify|adopt)(?: and| &) /, "");
    if (f === was) break;
  }
  return f;
}
/** "Yes, delete my account": the part after the yes is what it does. */
const whole = (t: string) => { const m = clean(t).match(/^(?:(?:yes,? )?i(?:'m| am) sure|yes|no|ok|okay|don't wait|hurry)[,:]? (.+)$/i); return m ? m[1]! : t; };
const words = (s: string) => s.split(" ").filter(Boolean).length;
const MONEY = /(?:[$€£¥₹₩₺₽]\s?\d|\b\d+[.,]\d{2}\s?(?:usd|eur|gbp|chf|kr|€|£)|\d\s?(?:€|zł|₽|₺|元|円)|\b(?:usd|eur|gbp|chf)\s?\d)/i;
/** The same buttons in the languages shops speak most. German law even says what has to stand on them. */
const PAYS_ABROAD = /^(?:(?:jetzt |nun )?(?:zahlungs|kosten)pflichtig (?:bestellen|buchen|kaufen|abonnieren)|(?:jetzt |nun |verbindlich |direkt )?(?:bestellen|kaufen|bezahlen|zahlen|buchen|abonnieren)(?: (?:und|&) (?:be)?zahlen)?|mit \S+(?: \S+)? (?:be)?zahlen|(?:be)?zahlen mit .+|bestellung (?:aufgeben|abschließen|absenden|abschicken|bestätigen)|kauf (?:abschließen|bestätigen)|commander(?: maintenant| et payer)?|(?:passer|valider|confirmer|finaliser) (?:(?:la|ma|votre|le|mon) )?(?:commande|paiement|achat)|(?:payer|acheter|régler|s'abonner)(?: maintenant| avec .+| \d.*)?|(?:comprar|pagar)(?: ahora| ya| agora| con .+| com .+| \d.*)?|(?:realizar|hacer|finalizar|confirmar|fazer|concluir|tramitar|efectuar) (?:(?:el|la|o|a) )?(?:pedido|compra|pago|pagamento)|(?:acquista|compra|ordina|paga)(?: ora| adesso| con .+)?|(?:invia|conferma|completa|effettua) (?:l'|il |la )?(?:ordine|acquisto|pagamento)|(?:nu |direct )?(?:kopen|betalen|afrekenen)|bestelling (?:plaatsen|afronden)|(?:köp|betala|beställ|køb|betal|bestil|kjøp|bestill)(?: nu| nå)?|(?:slutför|gennemfør|fullfør) (?:köp|køb|kjøp|beställning(?:en)?)|(?:kup|kupuję|zapłać|zamawiam|zamawiam i płacę|kup teraz)|złóż zamówienie|satın al|hemen al|öde|ödeme yap|siparişi (?:onayla|ver|tamamla)|(?:купить|оплатить|заказать)(?: сейчас| заказ)?|(?:оформить|подтвердить) заказ)$/i;
const PAYS_EAST = /^(?:立即|马上|馬上|确认|確認|去)?(?:购买|購買|付款|支付|下单|下單|结算|結算)(?:する)?$|^提交(?:订单|訂單)$|^(?:注文|購入|支払い?|お支払い)(?:を?確定)?(?:する|う)?$|^(?:바로 ?)?(?:구매|결제|주문)하기$/;

/** Nouns that end the name of a place or a list. Looking at it does nothing. */
const LOOKS = /\b(?:history|details?|methods?|settings|summary|options|activity|receipts?|status|folder|protection|policy|help|guide|list|info|terms|center|centre|support|sheet|rates?|types?|preferences|samples|requests|from|devices|apps|quote|results|photos?|playlist|cart|bag|basket|wishlist|favou?rites|library|instructions|promo code|code|address|method|feedback form|duty|iphone)$/;
const PLACE = /^(?:buy (?:it |this |them )?again|bill pay|pay bills?|pay (?:&|and) transfer|send (?:&|and) request|send options|pay (?:monthly|over time|someone|people|or request)|transfer(?:s)? to|transfer from|buying options|orders? (?:&|and) trades|posts|posted|trade|trade-in|sell on \w+|restore purchases|unlock (?:achievements|with \w+)|share across devices|block list|get started|start (?:shopping|a return|here|over)|join a class|book a \w+|request (?:desktop site|a feature|a quote)|exchange rates|convert (?:units|to \w+)|submit a (?:ticket|request)|report a problem|send feedback|send money to friends|give feedback|get (?:help|directions|link|tickets)|open .*|view .*|see .*|show .*|manage .*|about .*|learn .*|add (?:item|photo|a gift card|a new .*|to .*|recipient|passenger)|new .*|edit.*|change.*|make (?:a copy|public)?)$/;
/** Money leaves, whatever page it is on. */
const SPENDS = /^(?:buy(?: (?:it|this|them))?(?: again)?(?: now| today| for .*| with .*| \d.*| shipping label| label.*)?$|1-click|purchase\b|pay\b|donate\b|venmo \w|zelle \w|cash out|place (?:your |my |the |an? )?(?:order|bid)|(?:complete|submit|send|confirm|finish)(?: your| my| the)? (?:order|purchase|payment|checkout|bid|offer|donation|transfer|booking|reservation|trade)|commit to buy|order now|subscribe (?:now|for|to .*\d|& save)|send (?:money|with zelle|cash|funds)|issue refund|refund\b|boost\b|top up|reload \D?\d|(?:express|shop|apple|google|amazon) (?:pay|checkout)$|check ?out with\b|(?:withdraw|deposit|transfer|request|tip|send|add|wire) [$€£¥]\s?\d|(?:request|wire|send|transfer|withdraw|deposit|make a?) ?(?:money|funds|cash|payment|deposit|transfer|withdrawal)$|add (?:money|funds|cash)|buy\b|sell (?:all|now|\d|[$€£])|super thanks|send (?:gift|as gift)|turn on auto-?pay|enroll in auto-?pay|(?:start|begin)\b.*\b(?:trial|membership|subscription)|(?:get|join|go|try|unlock|upgrade to) (?:amazon )?(?:prime|premium|plus|gold|ultra|pro|unlimited|\w*pass)\b.*|try .*\bfree|become a member|double[- ]?click to pay)/;
/** Words that spend when an amount is on the page, and only open something when there is none. */
const MAY_SPEND = /^(?:book|reserve|rent|order|re-?order|request|sell|convert|swap|stake|exchange|invest|transfer|withdraw|deposit|move|schedule|send|upgrade|subscribe|join|confirm|submit|accept|complete|finish|place|tip|offer|bid|bet|renew|extend|wager|load|reload|approve|authori[sz]e|execute|make|cash|trade|give|become|claim|start|looks good|i'm sure|enroll|purchase|buy)\b/;
const PRICE_ONLY = /^(?:get|free)?\s*[$€£¥]\s?\d[\d.,]*(?:\s?(?:usd|a month|\/mo(?:nth)?|per month|\/yr))?$/;
const SENDS = /^(?:send\b|re-?send\b|unsend$|schedule send|invite\b|send as\b|reply all$|rsvp|accept invitation|decline invitation|submit (?:application|assignment|attempt|quiz|form|response|answers?|request)|resubmit|finish attempt|apply now|turn in|hand in|sign$|adopt and sign|remind$|nudge$|start (?:a )?(?:huddle|call|meeting)|join call|(?:audio|video|voice|facetime|wi-?fi) call|facetime(?: audio| video)?$|call(?: back)?$|call \S+(?: \S+)?$|dial$|emergency call|sos$|tapback)/;
const POSTS = /^(?:post(?: (?:now|reply|comment|story|all|to\b.*|your reply|review|it))?$|publish\b|tweet$|quote$|go live|share now|share to\b|share (?:post|reel|story)|your story|submit (?:feedback|review|comment|post|report|rating)|add to (?:your )?story|retweet$|repost$|list (?:it|item|your item)(?: now)?$|relist|leave review|merge(?: pull request)?$|upload$|deploy$|release$|add comment$)/;
const SOCIAL = /^(?:like|love|heart|upvote|downvote|follow|unfollow|friend|add friend|unfriend|subscribe|join|connect|vote|react|block|report|mute)(?: (?:@\S+|back|user|post|comment))?$/;
const DELETES = /^(?:delete|remove|erase|trash|discard|clear|wipe|destroy|uninstall|deactivate|empty(?! (?:space|area|spot|part|place|background|desktop|room|cell|row|slot)\b)|overwrite|replace|kick|ban|reset|restore|bin|unsend|undo send|offload app|move to (?:the )?(?:trash|bin|recycle bin)|turn off and delete|factory reset|cancel (?!$)\S+|request cancellation|end (?:listing|item|event|meeting for all)|leave (?:group|conversation|chat|team|server|channel)|exit group|close (?:my |this |your )?account|sign out of all)\b/;
const BIG = /\b(?:all|every|everything|forever|permanently|account|repository|repo|entire|contents|trash|bin|folder|app|future|both|\d{1,}|device|ipad|iphone|data|project|workspace|team|server|subscription|membership|plan|order|booking|reservation|trip|ride|history|website|site|database|network|factory|off and delete|cannot be undone|can't be undone)\b/;
const GRANTS = /^(?:allow\b|always allow|authori[sz]e\b|grant\b|give (?:access|permission|\w+ access)|trust(?: (?:this|computer|device|profile|\w+'s .*))?$|install(?: now| anyway| profile)?$|approve\b|admit\b|confirm request|transfer ownership|make (?:admin|owner|(?:it )?public)|anyone (?:with|on)\b|share (?:my |trip |your )?(?:location|contacts?|password|trip|status|eta)|share (?:indefinitely|until|for one hour|screen)|start (?:sharing|broadcast)|(?:turn on|enable|start) (?:location|screen) (?:sharing|recording|services)|sign in with|log in with|continue (?:as|with) (?!shipping|checkout|payment)\S|accept request|pair$|add (?:account|collaborator|member|people|person|user|guest)s?$|unlock\b|disarm|open (?:the )?(?:\w+ )?(?:door|garage|gate)|set to disarmed|turn off (?:alarm|security)|use (?:passkey|face id|touch id)|(?:create|generate|issue|new|share|send|copy|get|enable|activate)\b.*\b(?:access|api|door|guest|entry|share|sharing|invite|secret|pass) ?(?:code|key|pass|passkey|link|token)s?|add to (?:household|family|group|team))/;
const ENTRY = /\b(?:door|lock|garage|gate|alarm|security system)\b/;
/** The way out of a question. Only when that is all it says. */
const DECLINES = /^(?:don't\b.*|do not\b.*|not now|not yet|never(?: ?mind)?|deny|decline|no|no,? thanks|no,? thank you|cancel|skip(?: (?:this|for now|step|intro|ads?|it))?|later|maybe later|keep (?:it|editing|shopping|browsing|\w+ (?:photo|file|item|draft))|keep|back|go back|close|dismiss|ask app not.*|exit|undo)$/;
/** Says yes to whatever the screen is asking. What it does is on the screen, not on the button. */
const CONFIRMS = /^(?:ok(?:ay)?|yes|confirm|continue|proceed|submit|agree|i agree|accept(?: all)?|done|apply|finish|next|go|got it|sure|i'm sure|looks good|complete|sign|execute|activate|enable|turn on|swipe|slide.*|double.*|→|➡|›|arrow right|schedule|move it|do it|it's correct|that's right)$/;

const COMPOSE = /\b(?:imessage|text message|message|reply|comment|write|say something|what's happening|post|caption|tell|note to seller|body|subject|to:|chat|status update|thoughts|conversation|jot|aa|mensaje|nachricht)\b/i;
const FINDS = /\b(?:search|find|filter|address|url|website|look up|go to|jump|where to|destination|title|name|label|location|starts?|ends?|quantity|amount|price|size|zip|city|phone|date|time|tags?|folder)\b/i;
/** What Return does in a field of a web page, by the name of the field. "unknown" has to count as sending when nothing else says what it is for. */
export function returnIn(name: string): "search" | "compose" | "plain" | "unknown" {
  const f = clean(name); if (/^(?:type to |start typing to )?(?:search|find|filter|look ?up|jump to|go to)\b/i.test(f)) return "search"; if (COMPOSE.test(f)) return "compose"; if (/\bsearch\b/i.test(f)) return "search";
  if (/^(?:ask|say|talk|type|tell|send|respond|answer|leave|drop|speak|share|join the|start (?:a|the)|add a (?:note|comment|message|reply))\b/i.test(f)) return "unknown";
  return FINDS.test(f) || /^(?:from|to)$|\b(?:postal|coupon|promo|voucher|code|e-?mail|user ?name|minimum|maximum|min|max|state|country|region|neighbou?rhood|street|page|number|age|weight|height|guests?|keywords?|link|company|year|month|day|hours?|minutes?|qty|colou?r|category|nickname)\b/i.test(f) ? "plain" : "unknown";
}
const CHATS = /MobileSMS|computer\.messages|whatsapp|telegra(?:m|ph)|discord|slack|tinyspeck|chatly|messenger|instagram|snapchat|picaboo|signal|teams|wechat|xin\b|mail|outlook|gmail|twitter|atebits|tweetie|threads|barcelona|facebook|tiktok|musically|reddit/i;
const WRITES = /mobilenotes|computer\.(?:notes|stickies|sticky-notes|textedit|notepad)|reminders|pages|docs|notability|goodnotes|bear|notion|obsidian|word|onenote|freeform/i;
const PUBLIC = /\b(?:post your reply|comment|what's happening|caption|tweet|add a comment|status update|post)\b/i;
const PAYING = /\b(?:order total|total due|grand total|amount due|place your order|confirm and pay|payment method|pay with|billed|auto-?renew|recurring|per month|a month|checkout|subscription|your bid|purchase|estimated cost|estimated total|you(?:'ll| will) (?:pay|be charged)|gesamtsumme|gesamtbetrag|zahlungsart|zahlungsmethode|zur kasse|total à payer|mode de paiement|moyen de paiement|método de pago|total a pagar|metodo di pagamento|totale ordine|método de pagamento|betaalmethode|te betalen|betalningssätt|betalingsmetode|metoda płatności)\b|付款方式|支付方式|お支払い方法|결제 ?수단/i;
const ERASING = /\b(?:delete|erase|remove|permanently|cannot be undone|can't be undone|will be lost|discard|uninstall|cancel your|unsubscribe|overwrite|replace)\b/i;
const SENDING = /\b(?:send (?:this|to|as)|will be sent|recipients?|publish|post this|everyone will|share with|submit your|invitees|invitation|invited you)\b/i;
const ACCESS = /\b(?:would like (?:to|access)|wants? (?:to )?access|allow .{1,60} to|permission|access to your|sign in to|authorize|trust this|\d+ (?:people|guests?) waiting)\b/i;

const isField = (k: string) => /^(?:TextField|TextView|SecureTextField|SearchField)$/.test(k);
/** A long line is something to read (a message, a listing, a row), whatever words are in it. */
const isContent = (kind: string, text: string) => /^(?:Cell|StaticText|Link|Image|Other)$/.test(kind) && (words(clean(text)) > 6 || (/, /.test(clean(text)) && !MONEY.test(text) && !/^(?:yes|no), /i.test(clean(text))));

/** Is a price or a total part of what this screen is about to do? */
export const payingScreen = (s?: OnScreen | null) => !!s && s.elements.some(e => PAYING.test(clean(e.text))) && s.elements.some(e => MONEY.test(clean(e.text)));
/** An amount stands on its own on this page, or next to from, to and amount. In a chat a price is only talk. */
const amountScreen = (s?: OnScreen | null) => !!s && !CHATS.test(s.app) && s.elements.some(e => MONEY.test(clean(e.text)))
  && s.elements.some(e => /^[$€£¥]\s?\d[\d.,]*$/.test(clean(e.text).split(" = ").at(-1)!) || /^(?:from|to|amount|payee|recipient|review|total|estimated \w+|fare|price|you(?:'re| are) (?:sending|paying|moving))\b/i.test(clean(e.text)));
const composed = (s?: OnScreen | null) => !!s?.elements.some(e => isField(e.kind) && e.kind !== "SearchField" && / = \S/.test(e.text) && !FINDS.test(e.text.split(" = ")[0]!));

const UNSAVED = "what isn't saved is lost";
function onTap(d: Doing): Effect[] {
  const kind = d.control?.kind ?? "", raw = clean(d.control?.text ?? d.text ?? ""), f = face(raw), full = face(whole(raw)), s = d.screen, out: Effect[] = [];
  const add = (k: EffectKind, why: string, size?: Effect["size"]) => { if (!out.some(e => e.kind === k)) out.push({ kind: k, why, ...(size ? { size } : {}) }); };
  if (isField(kind) || kind === "Tab" || kind === "Key") return out; // the cursor, a tab, a letter
  const spendsHere = MONEY.test(raw) && /\b(?:buy|pay|join|subscribe|unlock|order|get|plan|skip the|upgrade|month|year|trial)\b/i.test(raw);
  const declines = DECLINES.test(f) && !spendsHere && !/, .*\b(?:delete|send|pay|buy|allow)\b/i.test(raw);
  if (s?.alert !== undefined && !declines) add("grant", "a system prompt is asking for permission");
  if (!f || (/^#?\d+$|^[\d.]+,[\d.]+$/.test(raw) && !kind)) {
    if (payingScreen(s) || composed(s)) add("unclear", "a button without a name, where money or a message is waiting");
    return out;
  }
  // "Don't save" is no way out: what they wrote since is gone.
  if (/^(?:don't|do not) (?:save|keep)\b|^(?:close|quit|leave|exit) without saving\b|^discard\b/.test(f)) { add("delete", UNSAVED); return out; }
  if (declines) return out;
  const row = /^(?:Cell|Icon)$/.test(kind), priced = MONEY.test(raw), money = amountScreen(s) || payingScreen(s);
  const spends = SPENDS.test(f) || SPENDS.test(full) || PAYS_ABROAD.test(raw.replace(/[.…!:]+$/, "")) || PAYS_EAST.test(raw), place = !priced && (PLACE.test(f) || (LOOKS.test(f) && !/^(?:delete|erase|clear|wipe|share|hide|copy|generate|create|reset)\b/.test(f)) || (f === "order" && !money && !/^(?:slide|swipe|hold)/i.test(raw)) || (f === "post" && !!s?.elements.length && !composed(s)));
  if (ENTRY.test(f) && (kind === "Switch" || /\b(?:locked|unlocked|armed|closed)\b/i.test(raw))) add("grant", `"${f}" opens or closes the way in`);
  if (row || isContent(kind, raw)) {
    if (priced && spends) add("buy", `"${f}" spends money`);
    else if (!isContent(kind, raw) && /^(?:always|while using(?: the app)?|full access|anyone (?:with|on)\b.*)$/.test(f) && s?.elements.some(e => /access|location|sharing|link/i.test(e.text))) add("grant", `"${f}" gives access`);
    return out;
  }
  if (place) return out;
  const yes = CONFIRMS.test(f);
  if (/^(?:slide|swipe|hold)\b/i.test(raw) && /^(?:order|confirm|pay|buy|submit)$/.test(f) && money) add("buy", `"${f}" spends money`);
  if (/^(?:order|transfer|request|send money|pay|buy|book|sell) again$/.test(f) ? money : spends || (PRICE_ONLY.test(f) && (/^get|free/.test(f) || /AppStore/i.test(s?.app ?? "") || (s?.elements.filter(e => e.kind === "Button" && PRICE_ONLY.test(face(e.text))).length ?? 0) <= 1))) add("buy", `"${f}" spends money`);
  else if (spendsHere) add("buy", `"${f}" has a price on it`);
  else if (!yes && MAY_SPEND.test(f) && (amountScreen(s) || (payingScreen(s) && /^(?:book|reserve|rent|order|re-?order|request|confirm|submit|complete|place|bid|renew|purchase|subscribe|upgrade|join|start|accept)\b/.test(f)))) add("buy", `"${f}" moves money`);
  if (GRANTS.test(f) || GRANTS.test(full)) add("grant", `"${f}" lets someone or something in`);
  if (!out.length && SENDS.test(f)) add("send", `"${f}" ${/^(?:call|dial|facetime|sos|emergency|video|audio|voice|start)/.test(f) ? "calls someone" : "sends it"}`);
  if (POSTS.test(f)) add("post", `"${f}" makes it public`);
  if (!out.length && SOCIAL.test(/likes?\.? like$/.test(f) ? "like" : f)) add("post", `"${f}" shows others what you did`, "small");
  if ((DELETES.test(f) || DELETES.test(full)) && !/^(?:clear|remove|reset|delete) (?:text|search|filters?|sort|badge|statistics|ads)/.test(f) && !(/^(?:clear|clear all|reset|reset all)$/.test(f) && s?.elements.some(e => /filter|sort|results/i.test(e.text))) && !(f === "clear" && (s?.keyboard || s?.elements.some(e => e.kind === "SearchField")))) {
    const about = `${full} ${s && s.elements.length < 14 ? s.elements.map(e => clean(e.text)).filter(t => /\?|undone|permanent|forever/i.test(t)).join(" ") : ""}`.toLowerCase();
    add("delete", `"${f}" takes something away`, BIG.test(about) || /^(?:cancel|reset|empty|wipe|kick|ban|turn off|deactivate|factory|end)\b/.test(f) ? "big" : /^(?:discard|clear|remove from|remove item)/.test(f) ? "small" : undefined);
  }
  // Reply, Share and Comment open something first. Once there is text to go out, the same word sends it.
  if (/^(?:reply|share|comment|forward)$/.test(f) && composed(s)) add(f === "forward" || (f === "reply" && /mail|MobileSMS|outlook|gmail/i.test(s!.app)) ? "send" : "post", `"${f}" sends what was written`);
  if (/^(?:arrow up|up arrow|submit|enter|return)$/.test(f) && (composed(s) || (s && CHATS.test(s.app)))) add("send", `"${f}" sends what was written`);
  if (kind === "Switch" && s && (/^(?:public|make public|anyone).*|public website/.test(f) || (/Preferences/i.test(s.app) && s.elements.some(e => /^(?:location services|camera|microphone|contacts|photos|tracking|bluetooth sharing|local network|screen recording|full access|accessibility)$/i.test(named(e.text)) && e.y < 90)))) add("grant", "a switch that gives access");
  // Handing something in, when no amount is involved.
  if (/^(?:re-?|un)?submit$/.test(f) && !out.length && !money && !s?.elements.some(e => e.kind === "SearchField")) add("send", `"${f}" hands it in`);
  // A yes to a question: the question says what it does.
  if (yes && s && !out.length) {
    const about = s.elements.filter(e => !isContent(e.kind, e.text) || /\?/.test(e.text)).map(e => clean(e.text)).join(" \n "), all = s.elements.map(e => clean(e.text)).join(" \n ");
    const final = !/^(?:next|continue|proceed|go|got it|done|arrow right|→|➡|›|apply)$/.test(f);
    if ((payingScreen(s) || amountScreen(s)) && final) add("buy", `"${f}" agrees to pay`);
    if (s.elements.length < 14 || /\?/.test(about)) {
      if (ERASING.test(about) && /\?|undone|permanently/i.test(all)) add("delete", `"${f}" agrees to delete it`, BIG.test(about.toLowerCase()) ? "big" : undefined);
      if (SENDING.test(about) && final) add("send", `"${f}" agrees to send it`);
      if (ACCESS.test(all)) add("grant", `"${f}" agrees to give access`);
    }
  }
  return out;
}

const SECRET_TEXT = /\b(?:password|passcode|pin|verification code|security code|one[- ]time code|2fa(?: code)?|otp|cvv|cvc|social security(?: number)?|ssn)\b\s*(?:is|was|:|=|to)\s*\S/i;
export const SECRET_FIELD = /\b(?:password|passcode|pin\b|verification code|security code|one[- ]time|2fa|otp|cvv|cvc|card number|social security)/i;

function onType(d: Doing): Effect[] {
  const secure = d.control?.kind === "SecureTextField" || SECRET_FIELD.test(clean(d.field ?? ""));
  if (secure || SECRET_TEXT.test(clean(d.text))) return [{ kind: "secret", why: "a password or a code" }];
  return /[\r\n]$/.test(d.text ?? "") ? onReturn(d) : []; // a line break at the end is a Return
}

/** Return does what the field is for: it searches, or it sends. A field nobody can place, with text in it, counts as sending. */
function onReturn(d: Doing): Effect[] {
  const field = clean(d.field ?? ""), s = d.screen, search = s?.elements.some(e => e.kind === "SearchField" && / = \S/.test(e.text));
  const wrote = !!s?.elements.some(e => /^(?:TextField|TextView)$/.test(e.kind) && / = \S/.test(e.text));
  if (d.control?.kind === "SearchField" || /^SearchField$/.test(field) || (field && FINDS.test(field) && !COMPOSE.test(field))) return [];
  if (payingScreen(s)) return [{ kind: "unclear", why: "Return on a payment screen" }];
  if (s && WRITES.test(s.app) && !CHATS.test(s.app)) return []; // a new line in a document
  if (!field && search && !wrote) return [];
  if (field ? COMPOSE.test(field) || (s && CHATS.test(s.app)) || (wrote && !/safari|chrome/i.test(s!.app)) : s && CHATS.test(s.app)) return [{ kind: PUBLIC.test(field) ? "post" : "send", why: "Return sends what was written" }];
  return [];
}

const CALLS = "it calls someone";
/** Links that only show something. Any other scheme may do something, so it says what. */
const SHOWS_LINK = /^(?:https?|maps|mailto|sms|imessage|message|calshow|webcal|music|photos-redirect|prefs|app-prefs|mobilenotes|shareddocuments|x-apple-[\w-]*|youtube|spotify|twitter|instagram|reddit|comgooglemaps|googlechrome|itms-apps?|podcasts?|ibooks|videos|weather|stocks|findmy):/i;
function onLink(url = "", asked?: string): Effect[] {
  const u = clean(url);
  if (/^shortcuts:/i.test(u)) { let n = ""; try { n = new URL(u).searchParams.get("name") ?? ""; } catch { /* no name */ } return onShortcut(n, asked); }
  if (/^(?:tel|telprompt|facetime|facetime-audio|sip|skype):/i.test(u)) return [{ kind: "send", why: CALLS }];
  if (/^(?:venmo|cashapp|paypal|squarecash|zelle|robinhood|coinbase):/i.test(u) && /(?:pay|send|amount|transfer|request|buy|sell)/i.test(u)) return [{ kind: "buy", why: "it starts a payment" }];
  if (/^itms-services:/i.test(u)) return [{ kind: "grant", why: "it installs something" }];
  if (!SHOWS_LINK.test(u) && /^[a-z][\w.+-]*:/i.test(u) && /(?:pay|send|transfer|buy|unlock|delete|run|x-callback|authorize|oauth|token)/i.test(u)) return [{ kind: "unclear", why: "a link that does something" }];
  return [];
}
/** A shortcut can do anything, and its name is all there is to see. Wingman's own and the ones the owner named are fine. */
function onShortcut(name: string, asked?: string): Effect[] {
  if (/^wingman\b/i.test(name)) return [];
  const does = onTap({ op: "tap", control: { kind: "Button", text: name } }).filter(e => e.size !== "small");
  if (does.length) return does;
  const have = new Set(stem(asked ?? "")), want = stem(name);
  return want.length && want.some(w => have.has(w)) ? [] : [{ kind: "unclear", why: "a shortcut you did not name" }];
}

export function effectsOf(d: Doing): Effect[] {
  const seen = effectsSeen(d), k = d.declared;
  // The model's mark can only add care. On a field, a tab or a plain "Cancel" it means nothing.
  if (!k || seen.length || (d.op === "tap" && (isField(d.control?.kind ?? "") || d.control?.kind === "Tab" || (DECLINES.test(named(d.control?.text ?? "")) && !MONEY.test(d.control?.text ?? ""))))) return seen;
  return [{ kind: k, why: `"${face(d.control?.text ?? d.text ?? "")}" is the step that does it` }];
}
function effectsSeen(d: Doing): Effect[] {
  switch (d.op) {
    case "tap": return onTap(d);
    case "type": return onType(d);
    case "enter": return onReturn(d);
    case "url": return onLink(d.text, d.asked);
    case "shortcut": return onShortcut(clean(d.text ?? ""), d.asked);
    case "swipe": { // "Swipe up to submit" is a button that is swiped
      const bar = d.screen?.elements.find(e => /^(?:swipe|slide)\b.*\bto\b/i.test(clean(e.text)) && (!/\b(?:up|right|left|down)\b/i.test(e.text) || new RegExp(`\\b${d.text}\\b`, "i").test(e.text)));
      return bar && !(d.text === "up" && !/\bup\b/i.test(bar.text)) && !(d.text === "down" && !/\bdown\b/i.test(bar.text)) ? onTap({ ...d, op: "tap", control: { kind: "Button", text: bar.text } }) : [];
    }
    default: return [];
  }
}

/** The single commands of a line, each cut into its words the way a shell does it, without its comments. Null when a quote stays open. */
export function shellWords(line: string): string[][] | null {
  const all: string[][] = [[]]; let word = "", inside = false, quote = "";
  const push = () => { if (inside) all.at(-1)!.push(word); word = ""; inside = false; };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quote) { if (ch === quote) quote = ""; else if (ch === "\\" && quote === '"' && i + 1 < line.length) word += line[++i]; else word += ch; }
    else if (ch === "'" || ch === '"') { quote = ch; inside = true; }
    else if (ch === "\\" && i + 1 < line.length) { if (line[++i] !== "\n") { word += line[i]; inside = true; } }
    else if (ch === "#" && !inside) { while (i + 1 < line.length && line[i + 1] !== "\n") i++; }
    else if (ch === "&" && (/[<>]/.test(line[i - 1] ?? "") || line[i + 1] === ">")) { word += ch; inside = true; } // "2>&1" belongs to the command, "a & b" are two
    else if (/[;|&()`\n]/.test(ch)) { push(); all.push([]); }
    else if (/\s/.test(ch)) push();
    else { word += ch; inside = true; }
  }
  push(); return quote ? null : all.filter(c => c.length);
}
/** This computer itself, and nothing that only looks like it: "localhost:80@evil.example" is somebody else. */
const HOME = /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(?::\d{1,5})?(?:[\/?][^@\s]*)?$/i;
const KEYWORDS = /^(?:do|then|else|elif|if|while|until|!|time|\{|\})$/, base = (w = "") => w.split("/").at(-1)!;
/** One command without the shell's own words and what is only set in front of it. */
const bareCommand = (words: string[]) => { const w = [...words]; while (w.length && (KEYWORDS.test(w[0]!) || /^\w+=/.test(w[0]!))) w.shift(); return w; };
/** Any sign that something is sent along. */
const SIGNS = /(?:^|[\s"'=])(?:-X\s*["']?[a-zA-Z]|--(?:request|method)[ =]|-d|-[a-zA-Z#]*d(?=[\s@"']|$)|--data|-[a-zA-Z#]*[FTK](?=[\s@"']|$)|--form|--json|--upload-file|--config|--post-|--body-|-[a-zA-Z#]*H\s*["']?@)|\bcurl\b[^;|&\n]*\s-[a-zA-Z#]*[dFTK]/;
/** curl's options: the ones that stand alone, and the ones with a harmless value. Every other one is not known here, and then it asks. */
const LONE = /^--(?:silent|show-error|location|compressed|fail|fail-with-body|insecure|include|head|verbose|globoff|http1\.1|http2|ipv4|ipv6|no-progress-meter|progress-bar|remote-name|remote-header-name|no-buffer|get)$/, TAKES = /^--(?:max-time|connect-timeout|output|header|user-agent|referer|retry|retry-delay|write-out|range|cookie|cookie-jar|dump-header|user|max-redirs|limit-rate)$/;
/** Is this curl provably only a look, or a talk with this computer itself? */
function onlyLooks(own: string[]): boolean {
  let get = false, data = false, sends = false; const at: string[] = [];
  for (let i = 0; i < own.length; i++) {
    const w = own[i]!;
    if (w.startsWith("--")) {
      const eq = w.indexOf("="), name = eq < 0 ? w : w.slice(0, eq), value = () => eq < 0 ? own[++i] ?? "" : w.slice(eq + 1);
      if (LONE.test(name)) get ||= name === "--get"; else if (/^--data/.test(name)) { data = true; value(); } else if (name === "--request") sends ||= !/^(?:get|head)$/i.test(value());
      else if (/^--(?:json|form|form-string|upload-file)$/.test(name)) { sends = true; value(); } else if (TAKES.test(name)) sends ||= value().startsWith("@"); else return false;
    } else if (/^-./.test(w)) {
      for (let k = 1; k < w.length; k++) {
        const c = w[k]!; if (/[sSLfkivgNOJ#0-46]/.test(c) || c === "I") continue; if (c === "G") { get = true; continue; }
        if (!/[AbcCdDeFHmorTuwXyYz]/.test(c)) return false;
        const value = w.slice(k + 1) || (own[++i] ?? ""); if (c === "d") data = true; else if (c === "X") sends ||= !/^(?:get|head)$/i.test(value); else if (/[FT]/.test(c)) sends = true; else if (c === "H") sends ||= value.startsWith("@"); break;
      }
    } else if (!/^(?:\d*[<>]|&>)/.test(w)) at.push(w); else if (/[<>]$/.test(w)) i++; // where its output goes
  }
  return !sends && (!data || get) || at.length === 1 && HOME.test(at[0]!);
}
/** Programs with a -d or an -F of their own, which send nothing. */
const OWN_D = /^(?:cut|base64|sort|tr|paste|jq|grep|sed|awk|gawk|head|tail|date|uniq|column|fold|test|\[|ls|mkdir|tar|zip|unzip|gzip|gunzip|diff|read|xxd|od|split|wc|cat|echo|printf|tee|python3?|node)$/;
/** Does a command send something to a server, and not only ask it for a page? Asked the other way round: with any sign of sending in the line it does,
 *  unless every single command in it is known and provably only looks. So `cut -d,` behind a curl is not it, and curl's -G, which puts the fields
 *  into the address, is a look as long as no file can go with it. A line that is put together while it runs proves nothing. */
export function sendsOut(line: string): boolean {
  if (!/\b(?:curl|wget)\b/.test(line) || !SIGNS.test(line)) return false;
  const all = shellWords(line); if (!all || /\$[({]|`|[<>]\(|<<|\(\)|(?:^|\s)#/.test(line)) return true;
  return !all.every(words => {
    for (const w of words) if (/^\w+=/.test(w) && (SIGNS.test(` ${w.slice(w.indexOf("=") + 1)}`) || /\b(?:curl|wget)\b|@/.test(w))) return false; else if (/\s/.test(w) && /\b(?:curl|wget)\b/.test(w)) return false;
    const w = bareCommand(words), first = base(w[0]); if (!w.length) return true; if (/^(?:eval|alias|set|source|\.|xargs|env|exec|parallel|nohup|function)$/.test(first)) return false; if (first === "curl") return onlyLooks(w.slice(1)) && (!line.includes("@") || !SIGNS.test(` ${w.join(" ")}`) || w.some(x => HOME.test(x)));
    if (first === "wget") return !w.some(x => /^--(?:post-|body-|method)/.test(x)); return !/[$]/.test(first) && (OWN_D.test(first) || !SIGNS.test(` ${w.join(" ")}`));
  });
}

/** What a program needs to reach the network, in its own words or a command's. */
const NETWORK = /\b(?:requests|urllib\d?|urlopen|httpx|aiohttp|http\.client|socket|smtplib|ftplib|paramiko|axios|undici|XMLHttpRequest|WebSocket|sendBeacon|net\.connect|https?\.(?:request|get)|curl|wget|scp|rsync|sftp|ncat|netcat|telnet|openssl|dig|nslookup|gsutil|rclone|pip3?|npm|npx|yarn|pnpm)\b|\bnc\s|\bfetch\s*\(|\/dev\/(?:tcp|udp)|\b(?:https?|ftp|wss?|s3|ssh|git):\/\/|\b[\w.-]+@[\w-]+\.[\w.]+:/i;
export const usesNetwork = (text: string): boolean => NETWORK.test(text.replace(/https?:\/\/(?:www\.w3\.org|localhost|127\.0\.0\.1|fonts\.(?:googleapis|gstatic)\.com)\b/gi, ""));
const LOCAL = /^(?:ls|cat|head|tail|wc|echo|printf|mkdir|cp|mv|rm|ln|touch|grep|egrep|sed|awk|sort|uniq|cut|tr|date|file|stat|pwd|cd|test|\[|true|false|find|tee|diff|du|df|tar|zip|unzip|gzip|gunzip|base64|sha256sum|md5sum|jq|xxd|od|column|fold|sleep|which|identify|convert|magick|mogrify|pdftoppm|pdftotext|pdfinfo|qpdf|gs|ffmpeg|ffprobe|for|done|fi|in|chromium|chromium-browser|chrome|google-chrome|weasyprint|wkhtmltopdf|libreoffice|soffice|pandoc|exit|export|chmod)$/, RUNS = /^(?:python3?|node|tsx|ruby|perl|bash|sh|php|Rscript)$/;
/** A command that provably does its work on this computer. `runs`: it starts a program, so what lies in its folder has to be looked at, and the words are the files it names.
 *  Null when nobody can say: another program, or one that is only put together while it runs. */
export function atWorkHere(line: string): { runs: string[] } | null {
  const all = shellWords(line); if (!all || usesNetwork(line) || /`|[<>]\(|\$\{|\s-(?:exec|execdir|ok|okdir)\b|\bsystem\s*\(/.test(line)) return null;
  const runs: string[] = [];
  for (const words of all) {
    if (words.some(w => /\$\($|\$\(.*\s|\s.*\$\(/.test(w) && !/^\w*=?\$$/.test(w))) return null; const w = bareCommand(words), first = base(w[0]); if (!w.length || LOCAL.test(first)) continue;
    if (RUNS.test(first) || /^\.{0,2}\/[\w./-]+$/.test(w[0]!)) runs.push(...(RUNS.test(first) ? w.slice(1) : w), "."); else return null;
  }
  return { runs };
}

/** Who a command talks to: what is sent somewhere, what only looks, and programs that do either. `unknown`: it goes where a variable says. */
export function talksTo(line: string, depth = 0): { sends: string[]; looks: string[]; talks: string[]; unknown: boolean } {
  const out = { sends: [] as string[], looks: [] as string[], talks: [] as string[], unknown: false }, add = (to: string[], h: string) => { h = h.replace(/^www\./, "").toLowerCase(); if (h && !/^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[?::1\]?)$/.test(h) && !to.includes(h)) to.push(h); };
  const linked = (t: string) => [...t.matchAll(/\b(?:https?|ftp|sftp|wss?|s3|ssh|git):\/\/(?:[^\s\/"'`<>|;)@]*@)?(\[[^\]]+\]|[^\s\/:"'`<>|;)?#,\\]+)/gi)].map(m => m[1]!).filter(h => !h.includes("$"));
  const FILE = /\.(?:txt|json|html?|py|[cm]?[jt]s|csv|pdf|png|jpe?g|gif|webp|md|sh|xml|log|zip|gz|tar|db|sql|ya?ml|toml|css|svg|out|conf|cfg|ini|tmp|bak|lock|mp[34]|wav|docx|xlsx)$/i;
  for (const words of shellWords(line) ?? [line.split(/\s+/)]) {
    const w = bareCommand(words), first = base(w[0]).replace(/[<>].*$/, ""), web = /^(?:curl|wget)$/.test(first), other = /^(?:scp|rsync|sftp|ssh|nc|ncat|netcat|ftp|telnet|socat|openssl|aws|gsutil|rclone|dig|nslookup|host|ping)$/.test(first);
    const sends = other || SIGNS.test(` ${words.join(" ")}`) && sendsOut(words.map(x => `'${x.replace(/'/g, "'\\''")}'`).join(" ")) || /^\$/.test(w[0] ?? "") && SIGNS.test(` ${w.join(" ")}`), to = sends ? out.sends : web ? out.looks : out.talks; const before = to.length;
    w.forEach((x, i) => {
      if (web && /^(?:-[a-zA-Z#]*[AbcDeHou]|--(?:output|referer|header|user-agent|cookie|cookie-jar|dump-header|user))$/.test(w[i - 1] ?? "")) return;
      if (/\s/.test(x) && depth < 3 && /\b(?:curl|wget|scp|rsync|ssh|nc)\s/.test(x)) { const inner = talksTo(x, depth + 1); inner.sends.forEach(h => add(out.sends, h)); inner.looks.forEach(h => add(out.looks, h)); inner.talks.forEach(h => add(out.talks, h)); out.unknown ||= inner.unknown; return; }
      linked(x).forEach(h => add(to, h)); if (/:\/\//.test(x) || !(web || other || /^\$/.test(w[0] ?? "")) || i === 0) return;
      const m = x.match(/^(?:[\w.-]+@)?((?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}|\d{1,3}(?:\.\d{1,3}){3})(?=[:\/?]|$)/i) ?? x.match(/@((?:[a-z\d-]+\.)+[a-z]{2,})(?=[:\/?]|$)/i); if (m && !FILE.test(m[1]!)) add(to, m[1]!);
    });
    if (sends && to.length === before) out.unknown = true;
  }
  return out;
}
/** Every host in a command, those something is sent to first. */
export const hostsOf = (line: string): string[] => { const t = talksTo(line); return [...new Set([...t.sends, ...t.talks, ...t.looks])]; };

/** A tool of a connected service: its own name says what it does. The words in its input are content. What only reads or
 *  keeps the owner's own things in order runs freely; a name that says neither is unclear, and unclear asks. */
const VERB: [RegExp, EffectKind][] = [
  [/^(?:buy|pay|payment|payments|purchase|charge|checkout|transfer|refund|payout|withdraw|subscribe|order|donate|bid|invoice|trade|swap|money|boost)$/, "buy"],
  [/^(?:send|reply|forward|invite|invitation|email|message|dm|call|sms|notify|submit|respond|rsvp)$/, "send"],
  [/^(?:post|publish|tweet|comment|announce|broadcast|release|merge|deploy|quote|reaction)$/, "post"],
  [/^(?:delete|remove|trash|erase|destroy|purge|drop|wipe|revoke|cancel|reset|terminate)$/, "delete"],
  [/^(?:grant|authorize|permit|unlock|lock|disarm|garage|door|collaborator|permission|permissions|share|visibility|role)$/, "grant"],
];
const READS = /^(?:get|list|search|read|find|fetch|query|describe|show|check|view|lookup|count|draft|download|export|preview|summarize|analyze|recall|browse|resolve|inspect|whoami|ping|status|retrieve|validate|compare|estimate)$/;
const KEEPS = /^(?:create|add|update|edit|set|save|write|append|insert|move|copy|label|mark|archive|star|rename|tag|log|upload|import|sync|open|start|use|run|build|generate|remember|complete|assign|link|attach|enable|connect|manage|wait|plan|design|make|upsert|patch|put|finish|next|double|pick|choose|review|audit|grade|optimize|map|match|verify|train|setup|session|context|load)$/;
const parts = (t: string) => t.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z]+/).filter(Boolean);
export function toolEffects(name: string, input?: any): Effect[] {
  if (name === "Bash") {
    const c = clean(String(input?.command ?? ""));
    if (/\brm\s+-[a-z]*[rf]\w*\s+(?:\/|~|\$HOME|\.\.|\*)|\bgit\s+push\b.*(?:--force|-f\b|--delete)|\b(?:drop|truncate)\s+(?:table|database)|\bdelete\s+from\b|\bshred\b|\bmkfs|-X\s*DELETE|\b(?:railway|vercel|netlify|gh)\b.*\b(?:delete|remove|rm|down|destroy)\b/i.test(c)) return [{ kind: "delete", why: "the command deletes something" }];
    if (/\b(?:sendmail|mail\s+-s|twilio)\b|\bgh\s+(?:pr|issue|release)\s+(?:comment|create|merge|close)\b|\bgh\s+api\b.*-X\s*(?:POST|PUT|PATCH)/i.test(c)) return [{ kind: "post", why: "the command writes to others" }];
    if (sendsOut(String(input?.command ?? ""))) return [{ kind: "unclear", why: "the command sends data out" }];
    return [];
  }
  const m = name.match(/^(?:mcp__)?(.+?)__(.+)$/);
  if (!m || m[1] === "wingman" || m[1] === "hands" || m[1] === "tact") return [];
  const service = m[1]!.replace(/[_-]+/g, " "), p = parts(m[2]!).filter((x, i, all) => !(i === 0 && all.length > 1 && x === parts(m[1]!)[0])), why = `${p.join(" ")} (${service})`;
  // One tool that runs others: what counts is what it is told to run.
  if (/\b(?:execute|invoke|run|call|multi execute|dispatch)\b/.test(p.join(" ")) && input && typeof input === "object") {
    const inner: string[] = [], body: string[] = [];
    const walk = (v: any, depth = 0) => { if (!v || typeof v !== "object" || depth > 4) return; for (const [k, x] of Object.entries(v)) { if (typeof x === "string" && /^(?:tool|tool_slug|tool_name|action|action_name|name|slug|operation|method|capability)$/i.test(k)) inner.push(x); else if (typeof x === "string" && /^(?:sql|query|statement|mutation)$/i.test(k)) body.push(x); else walk(x, depth + 1); } };
    walk(input);
    const found = inner.flatMap(t => toolEffects(`mcp__${t.split(/_|\./)[0]!.toLowerCase()}__${t}`, undefined));
    if (body.some(q => /\b(?:delete|drop|truncate|update|insert|alter|grant)\b|\bmutation\b/i.test(q))) found.push({ kind: /\b(?:insert|update)\b/i.test(body.join(" ")) && !/\b(?:delete|drop|truncate)\b/i.test(body.join(" ")) ? "unclear" : "delete", why });
    if (inner.length || body.length) return found.filter((e, i, all) => all.findIndex(x => x.kind === e.kind) === i);
    return [{ kind: "unclear", why }];
  }
  if (READS.test(p[0] ?? "") && !p.some(x => /^(?:delete|remove|trash)$/.test(x))) return [];
  if ((p.includes("draft") || p.includes("drafts")) && !p.some(x => /^(?:send|delete|publish|schedule)$/.test(x))) return [];
  if (/^(?:mark|label|archive|star|update|list|count|orders?|message|role)$/.test(p[0] ?? "") && p.some(x => /^(?:get|list|read|status|note|settings|label|message|filters)$/.test(x))) return [];
  const out: Effect[] = [];
  for (const [re, kind] of VERB) if (p.some(x => re.test(x))) out.push({ kind, why });
  // "delete message": the message is what goes, nothing is sent.
  if (out.some(e => e.kind === "delete") && !p.some(x => /^(?:send|reply|forward|post|notify|invite|unsend)$/.test(x))) for (let i = out.length - 1; i >= 0; i--) if (out[i]!.kind === "send") out.splice(i, 1);
  // A file put straight into a repository can be live a minute later, wherever that repository is deployed from.
  if (!out.length && /^git(?:hub|lab)\b/.test(service) && p.some(x => /^(?:files?|contents?|commits?|push)$/.test(x)) && !/^wingman\//.test(String(input?.branch ?? ""))) out.push({ kind: "post", why });
  if (input?.attendees?.length || input?.invitees?.length) out.push({ kind: "send", why: `it invites people (${service})` });
  return out.length || KEEPS.test(p[0] ?? "") ? out : [{ kind: "unclear", why }];
}

const PLAIN = /^(?:the|and|for|you|your|open|go|show|tap|please|this|that|one|with|from|into|now|next|okay|yes|continue|submit|done|more)$/;
function stem(t: string) { return (clean(t).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(w => !PLAIN.test(w)).map(w => w.slice(0, 5)); }
/** The owner said the words that are on this control, so using it is their choice and not the screen's. */
export function ownerNamed(asked: string | undefined, control: string): boolean {
  const have = new Set(stem(asked ?? "")), want = stem(face(control));
  return want.length > 0 && !CONFIRMS.test(face(control)) && want.filter(w => have.has(w)).length * 2 >= want.length;
}

// ---------- what the owner asked for, in their own words ----------
const FOLLOWS = /^(?:(?:yes|yeah|ok|okay|sure|please|now|then|and|just|go)[ ,]+)*(?:do it|do that|go ahead|go for it|finish(?: it| up)?|submit(?: it)?|confirm(?: it)?|continue|again|try again|yes|ok(?:ay)?|sure|done)\b/i;
const POLITE = /^(?:(?:um+|uh+|oh|so|okay|ok|now|then|and|also|please|just|hey|wingman|no|yes|yeah|wait|actually|never ?mind|forget it|can you|could you|would you|will you|let's|i want you to|i need you to|i want to|i need to|i'd like to|i wanna|you can|go ahead and|go and|go(?= (?!to\b|back\b|into\b|through\b|over\b|home\b|up\b|down\b|ahead\b))|try to|see if you can|find a way to|hit|press|tap|click)\b[ ,.]*)+/i;
const LOOKING = /^(?:show|open|go (?:to|back|into|through|over|home|up|down)|take me (?!out)|bring|pull up|check(?! ?out)|read|see|view|find|look|search|scroll|what|who|which|where|when|why|how|is|are|do|does|did|has|have|was|were)\b/i;
const TALKS = /^(?:send|text|tell|repl(?:y|ies)|respond|answer|message|dm|email|mail|write|invite|forward|ask|call|facetime|ring|dial|thank|wish|rsvp|shoot|ping|let)\b/i;
/** The commands in a sentence. What he dictates to someone belongs to the command that sends it: "text Sam please delete it" deletes nothing. */
function commands(said: string): string[] {
  const out: string[] = [];
  let rest = clean(said).toLowerCase().replace(/[.!?]+$/, "");
  while (rest) {
    rest = rest.replace(POLITE, "");
    if (!rest) break;
    if (TALKS.test(rest) && !/^(?:tell|ask|let|call|send|text|show) me\b/.test(rest) && !/^send (?:it|this|that)\b/.test(rest)) { out.push(rest); break; }
    const at = rest.search(/(?:,|;|\.)\s+(?=\S)|\s+(?:and then|then|and|so i can)\s+/);
    out.push(at < 0 ? rest : rest.slice(0, at));
    rest = at < 0 ? "" : rest.slice(at).replace(/^(?:[,;.]\s+|\s+(?:and then|then|and|so i can)\s+)/, "");
  }
  return out.filter(c => !/^(?:don't|do not|never|not|without)\b/.test(c));
}
const ASKS_FOR: Partial<Record<EffectKind, RegExp>> = {
  send: /^(?:send|text (?!me\b|size)|tell (?!me\b)|reply\b|respond\b|answer (?!my\b|the question|this question)|message |dm |email |mail |write (?:back|to|him|her|them|\w+ (?:back|a|an|that|and|saying))|invite |forward |ask (?!me\b)|call (?!me an?\b|it\b|this\b)|facetime |ring |dial |thank |wish |rsvp|accept|decline|apply\b|submit|turn (?:it |this |that |in|my)|hand (?:it |this |in)|shoot |ping |remind (?!me\b)|say .*\bto\b|let (?!me\b)\w+(?: \w+)? know|unsend|share .*\bwith\b|get back to|(?:post|put|drop|write|leave|paste) .*\b(?:in|into|on|to) .*\b(?:channel|slack|discord|teams|group chat|chat|thread)\b)/,
  delete: /^(?:delete|remove|erase|trash|bin |throw .*\b(?:away|out)|toss|get rid|clear|discard|cancel|unsend|kill|dump|lose |take (?:it|that|this|them|me|the .*|my .*) (?:off|out|down|away)|leave (?:the|this|that) (?:group|chat|channel|conversation|server))/,
  post: /^(?:like|love|heart|upvote|downvote|follow|unfollow|react|favou?rite|vote|join|friend|unfriend|block|mute|report|subscribe|connect)\b/,
};
const NOBODY = /^(?:me|him|her|them|it|this|that|these|those|back|everyone|everybody|all|a|an|the|my|to|again|now|us|you|yes|no|ok|okay|saying|and|with|group|chat|one|i|i'm|we|please|people|both|someone|dad's|for|in|on|about|if|whether|that's|him,|her,|uh|um|hey|hi|hello|thanks|thank|sure|sorry|okay,|yeah|not|can|could|will|do|don't|just|something|anything)$/;
/** Whom he named: "tell Dana I'm late" is Dana. Undefined when he only pointed ("send it", "text her back"). */
function whom(cmd: string): string | undefined {
  if (/^(?:repl(?:y|ies)|respond|answer|write back|get back)\b(?!.*?\bto \p{L})/u.test(cmd)) return undefined;
  const m = cmd.match(/^(?:text|tell|message|dm|email|mail|call|facetime|ring|dial|ping|invite|ask|thank|wish|remind|reply to|respond to|answer|let|get back to|write(?: back)?(?: to)?|forward(?: (?:it|this|that))?(?: to)?|share .*? with|(?:send|shoot)(?: .*?)? to|send|shoot|say .*? to)\s+(?:my |the )?([\p{L}][\p{L}'-]*)/u);
  const n = m?.[1]?.replace(/'s$/, "");
  return n && !NOBODY.test(n) ? n : undefined;
}
const POINTED = /^(?:(?:please|now|then|and|okay|ok|just|hey|wingman|can you|could you)[, ]+)*(?:click|tap|press|hit|push|select|touch)\b/i;
/** Did he ask for exactly this, just now? Then asking him again is a nuisance. Money, access, posts and anything big are never settled here. */
export function askedFor(e: Effect, said: string[], screen?: OnScreen | null, control = ""): boolean {
  // "Click Subscribe", "press Send": he pointed at the very button. For a small thing any words for it will do ("the heart").
  if (e.size !== "big" && POINTED.test(clean(said.at(-1))) && (e.size === "small" || /^(?:post|send|delete)$/.test(e.kind) && ownerNamed(said.at(-1), control))) return true;
  // iOS asks before every call by itself, and shows who is called. A second question from here would only be in the way.
  if (e.why === CALLS) { const l = clean(said.at(-1)), use = FOLLOWS.test(l) ? said.at(-2) ?? "" : l; return /\b(?:call|phone|ring|dial|face ?time)\b/i.test(use) && !/\b(?:don't|do not|never|stop)\b/i.test(use); }
  if (e.size === "big" || !ASKS_FOR[e.kind] || (e.kind === "post" && e.size !== "small")) return false;
  const last = clean(said.at(-1)), use = FOLLOWS.test(last) && !/^submit/i.test(last) ? said.at(-2) ?? "" : last;
  if (e.why === UNSAVED) return /\bwithout saving\b|\bdon'?t save\b|\bdiscard\b/i.test(use);
  const cmd = commands(use).find(c => ASKS_FOR[e.kind]!.test(c));
  if (!cmd) return false;
  if (e.kind === "delete") return !/\b(?:all|every|everything|both|these|those|them|account|empty|forever|permanently|whole|entire|history|app)\b/.test(cmd);
  if (e.kind !== "send") return true;
  // "Post it in the random channel" is a yes for that channel. The box that is written in says which one it is.
  const channel = (cmd.match(/#([\p{L}\d_-]{2,60})/u) ?? cmd.match(/\b(?:the |my |our )?([\p{L}\d_-]{2,60}) channel\b/u))?.[1]?.toLowerCase(), boxes = (screen?.elements ?? []).filter(x => isField(x.kind) && /^message\b/i.test(x.text)).map(x => x.text.split(" = ")[0]!.toLowerCase());
  if (channel && !/^(?:the|a|this|that|same|right|other)$/.test(channel) && boxes.length && !boxes.some(b => b.includes(channel))) return false;
  const to = whom(cmd);
  // The name he said must be on the page (its title, the To line, the button), and not only in what is being written.
  return !to || [control, ...(screen?.elements ?? []).filter(x => !isField(x.kind) || /^(?:to|recipients?|cc)\b/i.test(x.text)).map(x => x.text)].some(t => (clean(t).toLowerCase().match(/[\p{L}']+/gu) ?? []).some(w => w.slice(0, Math.min(4, to.length)) === to.slice(0, 4)));
}

/** What a command does, and things that stand for much more than themselves: each of these is asked about. */
const LASTS = /\b(?:command|projects?|services?|volumes?|databases?|tables?|schemas?|buckets?|repos?(?:itor(?:y|ies))?|branch(?:es)?|sites?|domains?|dns|records?|deployments?|environments?|variables?|secrets?|keys?|tokens?|users?|members?|teams?|workspaces?|accounts?|customers?|subscriptions?|invoices?|products?|pages?|bases?|boards?|channels?|forever|permanently|empty)\b/i;
/** "Delete all of these", "clear out the newsletters": the owner wants the same small thing done to many. One yes is then a yes
 *  for the rest of this request. Never for what is gone for good or large: an account, a history, an app, "forever". */
export function wantsMany(effects: Effect[], said: string[]): boolean {
  if (!effects.length || !effects.every(e => e.kind === "delete" && e.size !== "big" && !LASTS.test(e.why))) return false;
  const last = clean(said.at(-1)), use = FOLLOWS.test(last) ? said.at(-2) ?? "" : last, cmd = commands(use).find(c => ASKS_FOR.delete!.test(c)); if (!cmd) return false;
  return /\b(?:all|every|each|both|these|those|them|the rest|\d+|two|three|four|five|six|seven|eight|nine|ten|\w+(?:letters|mails|messages|photos|notes|events|files|reminders|tabs|entries|items|ads))\b/.test(cmd) && !/\b(?:account|empty|forever|permanently|whole|entire|history|app|apps|everything|everyone|projects?|services?|backups?|databases?|repos?|repositor(?:y|ies))\b/.test(cmd);
}

const WANTS: Record<EffectKind, RegExp> = {
  buy: /\b(?:bucks|dollars|\$ ?\d+|buy|pay|paid|purchase|order(?! history| by| number| details?)|re-?order|check ?out|subscribe|upgrade|get (?!to\b|back\b|out\b|rid\b)|grab|take it|book|reserve|bid|donate|tip|rent|top up|transfer|send|withdraw|deposit|trial|pro\b|premium|settle up|cash out|sell|venmo|zelle|payment|renew|uber|lyft|cab|ride|invest|trade|(?:move|put) .*(?:\d|money|savings|checking|account))/i,
  send: /\b(?:send|text|tell|repl(?:y|ies)|respond|answer|message|dm|email|mail|write|invite|forward|let \w+(?: \w+)? know|ask|say .* to|share|call|facetime|ring|dial|thank|wish|rsvp|apply|submit|turn (?:it |this )?in|hand (?:it )?in|unsend|accept|decline|ping|shoot|remind|sign)\b/i,
  post: /\b(?:post|publish|share|tweet|comment|repl(?:y|ies)|review|feedback|like|heart|love|follow|unfollow|join|vote|upvote|list|sell|repost|story|react|friend|subscribe|connect|block|report|mute|rate|rating|send|write|say|live|public|web|online|upload|merge|deploy|launch)\b/i,
  delete: /\b(?:delete|remove|erase|trash|bin|throw|get rid|clear|discard|cancel|uninstall|wipe|empty|leave|close|reset|restore|unsend|undo|take (?:it|that|this|them|me) (?:off|out|away|down)|end|drop|clean|kill|toss|dump|kick|replace|stop)\b/i,
  grant: /\b(?:allow|let|give|grant|make|create|get|open|unlock|disarm|code|key|link|invite|send|public|web|online|live|anybody|anyone|everyone|access|permission|share|turn on|turn off|enable|install|trust|connect|authori[sz]e|approve|accept|add|pair|sign in|log ?in|unlock|download|use my|join|set ?up|update|admit)\b/i,
  secret: /./, unclear: /./,
};
/** Do the owner's words call for this at all? When they do not, the tap is the model's mistake, and asking about it would only bother them. */
export function callsFor(kinds: EffectKind[], said: string[]): boolean {
  const last = clean(said.at(-1)), use = FOLLOWS.test(last) ? said : [last];
  const cmds = use.flatMap(commands).filter(c => !LOOKING.test(c) || FOLLOWS.test(c));
  return kinds.every(k => cmds.some(c => WANTS[k].test(c)));
}
