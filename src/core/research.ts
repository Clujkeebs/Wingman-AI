// No network or action authority. These helpers also run inside JavaScriptCore.
// The iPad asks the owner before submitting a query to a fixed public endpoint.
import { scan } from "./firewall.js";
import { redactPrivate, sensitiveFact } from "./redact.js";

// Apply to the original text and to any edits in the search sheet. Labels
// alone ("how a booking reference works") aren't personal identifiers.
function travelRecord(words: string): boolean {
  if (/\b(?:my|our) (?:[\p{L}\d'-]+ ){0,3}(?:confirmations?|bookings?|reservations?|itinerar(?:y|ies)|boarding pass(?:es)?|record locator|frequent flyer number|tracking (?:number|code)|private trip details)\b/iu.test(words)) return true;
  const code = /\b(?:(?:confirmation|booking|reservation|itinerary|tracking) (?:code|number|reference|id)|record locator)\b\s*(?:([:=#]|is\b|no\b\.?)\s*)?([a-z0-9-]{4,})\b/gi;
  let match: RegExpExecArray | null;
  while ((match = code.exec(words))) {
    const value = match[2]!;
    // Punctuation, digits, capitalized codes and bare six-letter travel
    // locators are high risk. Preserve common generic searches by name.
    if (match[1] || /\d/.test(value) || /^[A-Z]{4,}$/.test(value) ||
        (/^[a-z]{6}$/i.test(value) && !/^(?:format|lookup|policy|search)$/i.test(value))) return true;
  }
  return false;
}

export function privateTerms(input: string): boolean {
  const words = input.normalize("NFKC").replace(/\s+/g, " ");
  return /[\p{Cf}\p{Cc}]/u.test(input) || sensitiveFact(input) || (words !== input && redactPrivate(words, false) !== words) ||
    /\b(?:my|our) (?:[a-z-]+ ){0,2}(?:calendar|schedule|contacts?|accounts?|emails?|inbox|messages?|wallet|address|files?|password|token|keys?|notes?|passport|credit card|debit card|routing number|bank details|medical records?|health records?|diagnosis|tax id|balance|ssn|location|verification code|security code|login code|passcode|phone number|recovery phrase|seed phrase)\b|[^\s@]+@[^\s@]+|\b(?:https?:\/\/|www\.)\S+|\b0x[0-9a-f]{40,}\b/i.test(words) ||
    // Treat the owner's documents and purchases as private even when
    // the instruction around them asks for a public website.
    /\b(?:my|our) (?:[\p{L}\d'’-]+ ){0,4}(?:orders?|purchases?|refunds?|invoices?|receipts?|payments?|statements?|bills?|balances?|loyalty points|downloads?|folders?|history|tax returns?|flight details|id|number|reference|identifier|registration|record|vin|license plate|license|identification|card)\b/iu.test(words) ||
    travelRecord(words) ||
    /\b(?:seed phrase|recovery phrase|private key|security code|login code|verification code|api[ _-]?key)\s*[:=]/i.test(words);
}
// A capability question doesn't contain a search subject or grant network access.
export function accessQuestion(input: string): boolean {
  // Only a complete capability question can reach the help answer. Never
  // consume a search subject, an account name or a second instruction.
  const q = input.trim().toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ")
    .replace(/wi[ ‐‑-]?fi/g, "wifi").replace(/[.?!]+$/, "")
    .replace(/\b(?:winglet(?: [23])?(?: beta)?|wingman|(?:the|your) app)\b/g, "this app")
    .replace(/ (?:currently|still) /, " ").replace(/ (?:right now|now|today|currently|at the moment)$/, "");
  const ability = /^(?:(?:can|could) (?:you|this app)|are you able to) (.+)$/.exec(q);
  if (ability) {
    const use = ability[1]!.replace(/(?: right now)? or are you offline$/, "");
    return /^(?:go online|get online|(?:(?:go|get) on|connect to) (?:the )?(?:web|internet|wifi)|browse(?: online)?|search online|(?:check|use|search|browse|access) (?:the )?(?:internet|web|wifi|websites?|google(?: search)?|bing))$/.test(use)
      || /^look (?:stuff|things|information) up (?:online|on the (?:web|internet))$/.test(use);
  }
  return /^(?:do you|does this app) have (?:a (?:web )?browser|(?:access|a connection) to (?:the )?(?:internet|web|wifi)|(?:internet|web|wifi|online) access|(?:an? (?:working )?)?(?:internet|wifi)(?: connection)?)$/.test(q)
    || /^does this app support web search$/.test(q)
    || /^(?:are you|is this app) (?:online|offline|connected(?: to (?:the )?(?:internet|web|wifi))?)$/.test(q)
    || /^is (?:your (?:search|internet connection)|(?:your )?(?:web search|internet|wifi)) (?:working|available|connected)$/.test(q)
    || /^why (?:isn't your (?:web search|internet|wifi) working|is your (?:web search|internet|wifi) not working|aren't you online)$/.test(q)
    || /^why (?:can't (?:you|this app)|can (?:you|this app) not) (?:go online|(?:access|connect to) (?:the )?(?:internet|web|wifi))$/.test(q);
}

// Keep an offline question answerable, but never turn it into a proposed network request.
export function offlineOnly(input:string): boolean {
  const words = input.trim().replace(/\s+/g," ").replace(/’/g,"'").replace(/wi[ ‐‑-]?fi/gi,"wifi")
    .replace(/\b(don't|do not|never) actually /gi, "$1 ");
  if (/\b(?:without (?:using |accessing |searching |browsing |checking )?(?:the )?(?:internet|web|network)|without (?:going online|searching online|(?:doing )?an? (?:online|web) search)|offline only|only offline|no (?:web|internet|online) (?:access|search(?:es)?|lookups?|browsing)|no internet)\b/i.test(words)) return true;
  // Speech may have no punctuation. Check the start of each instruction,
  // including corrections, without interpreting the subject of "look up how
  // to stay offline" as a second instruction.
  const clauses = words.split(/[.!?,;:—–]+|\b(?:but|actually|wait|instead|on second thought|i mean|correction)\b/i);
  return clauses.some(part => {
    const instruction = part.trim().replace(/^(?:except )?(?:please |just )?/i, "");
    const rule = instruction.replace(/^no (?:please |just )?/i,"");
    return /^(?:(?:stay|remain|keep (?:it|this|this answer|the answer|the whole thing)) (?:offline|on (?:this|the) device)|on[- ]device only)\b/i.test(rule)
      || /^(?:no (?:network|web search|browsing)\b|(?:offline|no (?:wifi|web))(?: please| this time)?$)/i.test(instruction)
      || /^(?:use only|only use|use|answer (?:only )?(?:using|from|with)) (?:what you (?:already )?know|information you (?:already )?know|your (?:own|existing) knowledge)\b/i.test(instruction)
      || /^(?:don't|do not|never) (?:go online|(?:use|access|connect to|check) (?:the )?(?:web|internet|network|wifi)|open (?:a |the )?browser|browse|search|look (?:it |anything )?up|do (?:a |an )?(?:web |online )?search)\b/i.test(rule);
  });
}

// A stand-alone instruction to skip a lookup isn't a query. Do not consume
// the rest of a multi-sentence question or change any network preference.
export function declinesLookup(input: string): boolean {
  const words = input.trim().replace(/’/g, "'").replace(/[.?!]+$/, "").replace(/\s+/g, " ");
  if (/^(?:please )?(?:(?:can|could|would|will) you (?:please )?)?(?:search|check|find|look up|research|google|browse)\b/i.test(words) &&
      (offlineOnly(words) || /\b(?:don't|do not|never) (?:go online|use (?:the )?(?:web|internet)|browse|search|look (?:it )?up)\b/i.test(words))) return true;
  return /^(?:please )?(?:do not|don't|never) (?:browse (?:online|the web|the internet)|go online|(?:look|check) online|check the (?:web|internet)|look (?:(?:it|this|that) )?up|search(?: online| the (?:web|internet))?|google)\b/i.test(words)
    && !/[.!?,;:]|\b(?:then|instead|just|but|and)\b/i.test(words);
}

// One parse for all three decisions: show the review, suggest a source and
// prefill only the public subject. Never resolve a pronoun using chat history.
type SearchDraft = { terms: string; source?: "news" | "reference" | "web" };
// A request for public listings can use the existing editable search sheet.
// Keep every constraint in the subject. Never infer an order or a booking.
function publicListing(words: string): string | null {
  const request = /^(?:find(?: me)?|show me|look for|compare|check|look up) (.+)$/i.exec(words);
  if (!request) return null;
  const terms = request[1]!;
  if (terms.length > 160 || privateTerms(words)) return null;
  // Match the object of a read request, not any mention of a train, ticket
  // or hotel. An attachment, a prior booking or another command is not a listing.
  if (/[;!?"“”]|\.(?:\s|$)|\b(?:i|my|our|your|mine|this|that|these|those|them|above|attached|pasted|uploaded|files?|messages?|receipts?|chat|bookings?|reservations?|inbox|history|screen|screenshots?)\b/i.test(terms)) return null;
  // Ignore the transport noun only in the command check. Preserve the user's
  // full words for review and keep a second scheduling instruction blocked.
  const commands = terms.replace(/\b(?:bus|train|ferry|rail|tram|shuttle|flight) schedule\b/i, "timetable");
  if (/\b(?:then|instead|actually|cancel|stop|never|don't|do not|email|alert|add|set|send|buy|order|pay|purchase|book|reserve|schedule|call|install|delete|publish|post|run|open|charge|news|headlines?)\b/i.test(commands)) return null;
  const item = terms.replace(/^(?:a|an|the|some) /i, "");
  // Keep both endpoints of an itinerary. Otherwise do not consume a second request.
  if (/\b(?:or|and)\b/i.test(item.replace(/\bbetween [\p{L} .'-]{1,50}? and (?=[\p{L}])/iu, ""))) return null;
  const object = item.replace(/^(?:(?:cheap|cheapest|affordable|low-cost|discounted|late|early|direct|return|overnight|round[ -]trip|one[ -]way|nonstop|official) ){1,2}/i, "");
  const product = /^(?:flights?|airfares?|hotels?|hostels?|motels?|trains?|buses|bus|fares?|timetables?|restaurants?|cafes?|(?:museum|theater|theatre|concert|rail|train|bus|flight) tickets?|coupons?|deals?|passes|prices?(?= (?:of|for|on) )|(?:user|service|repair|maintenance) manuals?)\b/i.exec(object);
  const listing = product && /^(?:$| (?:to|of|for|with|after|before|from|in|at|near|between|on|next|around|leaving|tomorrow|today|tonight|under|below)\b)/i.test(object.slice(product[0].length));
  const budget = /^[\p{L}\d +'-]{1,65} (?:under|below|less than|up to|at most)\s*(?:[$£€¥]\s*\d|\d+(?:[.,]\d+)?\s*(?:usd|eur|gbp|dollars?|pounds?|euros?)\b)/iu.test(item);
  const transit = /^(?:bus|train|ferry|rail|tram|shuttle|flight) (?:schedules?|timetables?|times|connections?)\b/i.test(object);
  const quote = /^(?:current|live|latest) [\p{L}\d -]{1,48} (?:prices?|fares?|rates?)\b/iu.test(item);
  return listing || budget || transit || quote ? terms : null;
}

export function requestedSearch(input: string): SearchDraft | null {
  if (!input || input.length > 512 || offlineOnly(input)) return null;
  const words = input.trim().replace(/’/g, "'").replace(/[.?!]+$/, "").replace(/\s+/g, " ")
    .replace(/^(?:please )?(?:(?:can|could|would|will) you (?:please )?)?/i, "")
    .replace(/^go (?=search (?:the )?(?:web|internet)\b)/i, "");
  if (/^search the (?:web|internet)(?: for me)?$/i.test(words)) return {terms: "", source: "web"};
  if (/^(?:look (?:it|this|that) up|check (?:it |this |that )?online|search online)(?: for me)?$/i.test(words)) return {terms: ""};

  // An explicit public destination at the end can introduce a search
  // without a product list. Don't turn a reference to earlier private
  // material, a second instruction, or a correction into a query.
  const online = /^(?:find(?: me)?|look for|show me|research) (.+?) (?:online|on the (?:web|internet))$/i.exec(words);
  if (online && !privateTerms(words) && !/[;.!?]|\b(?:my|our|their|your|mine|this|that|these|those|it|them|previous|attached|account|messages?|files?|bookings?|reservations?|then|instead|actually|cancel|stop|never|do not|don't)\b/i.test(online[1]!)) {
    return {terms: online[1]!, source: "web"};
  }

  // The purpose of an online lookup is often introduced with "to" or
  // "and". Strip only the request, never qualifiers such as "if ... left".
  // Only reading verbs qualify. Buying, posting and sending are separate.
  const instruction = /^(go online and|use the (?:web|internet) to) (look up|research|find|explain|check|search for) (.+)$/i.exec(words);
  const purpose = /^(?:(?:look|search|check|browse) online|(?:search|browse|check) the (?:web|internet)|go online)(?: for me)? (?:to|and) (?:look up|research|find|check|search for|see(?= (?:if|whether)\b)) (.+)$/i.exec(words);
  if (purpose && !instruction) {
    const subject = purpose[1]!.replace(/^me /i, "");
    return {terms: /^(?:something|anything|it|this|that)$/i.test(subject) ? "" : subject, source: "web"};
  }

  // Only an explicit lookup can name the service at the end. A question
  // *about* Wikipedia or a request to write headlines is still ordinary text.
  const trailing = /^(?:look up|search for) (.+?) on (wikipedia|bing news|the web|the internet)(?: for me)?$/i.exec(words);
  const explicit = /^(?:(?:search|browse) (wikipedia|bing news|the web|the internet)|check the (?:web|internet)|browse (?:the (?:web|internet)|online)|do (?:a web|an internet) search) for (.+)$/i.exec(words);
  if (trailing || explicit) {
    const service = (trailing?.[2] ?? explicit?.[1])?.toLowerCase();
    return {terms: (trailing?.[1] ?? explicit?.[2])!, source: service === "wikipedia" ? "reference" : service === "bing news" ? "news" : "web"};
  }
  const quote = /^(?:check|show me|find) (?:the )?(?:live|current|latest) (.{1,80} (?:prices?|fares?|rates?))$/i.exec(words);
  if (quote) return {terms: quote[1]!, source: "web"};
  const price = /^what(?:'s| is| are) (?:the )?current prices?(?: (?:for|of) (.+))?$/i.exec(words);
  if (price) return {terms: price[1] ?? "", source: "web"};
  const selling = /^how much (?:is|are) (.+ selling for(?: right)? now)$/i.exec(words);
  if (selling) return {terms: selling[1]!, source: "web"};

  // "Get" on its own isn't a search instruction. Require a news request
  // before extracting a subject. Keep articles in names like "the Beatles".
  const bulletin = (instruction?.[3] ?? words)
    .replace(/^(?:go online and|use the (?:web|internet) to) (?=get )/i, "")
    .replace(/^(?:get(?: me)?|show me|give me|find|look up|read|check(?: for)?) /i, "");
  const news = /^(?:the )?(?:(?:current|recent|most recent|latest|breaking|today's|this week's) )?(?:top )?(?:news(?: stories)?|headlines)(?: for me)? (?:on|about|for) (.+)$/i.exec(bulletin);
  if (news) return {terms: news[1]!, source: "news"};
  if (!instruction) {
    const terms = publicListing(words);
    return terms ? {terms, source: "web"} : null;
  }
  const subject = instruction[3]!;
  if (/web/i.test(instruction[1]!)) return {terms: subject, source: "web"};
  if (/^explain$/i.test(instruction[2]!)) return {terms: subject, source: "reference"};
  return {terms: subject};
}

export function topic(question: string): string {
  const words = question.trim().replace(/’/g, "'").replace(/\s+/g, " ");
  if (!words || words.length > 512 || privateTerms(question) || offlineOnly(words) || declinesLookup(words) || accessQuestion(words)) return "";
  const lookup = /^(?:please )?(?:(?:can|could|would) you (?:please )?)?(?:look up|(?:look|check) online for) (.+)$/i.exec(words.replace(/[.?!]+$/, ""));
  const subject = requestedSearch(words)?.terms ?? lookup?.[1]?.replace(/ for me$/i, "") ?? words.replace(/[.?!]+$/, "")
    .replace(/^(?:please |(?:can|could|would) you (?:please )?)?/i, "")
    .replace(/^(?:(?:look|check) online for |search (?:the )?news (?:for |on |about )?|(?:read |show me |give me )?(?:the )?(?:latest |recent |breaking )?(?:news|headlines|updates|reports|coverage|developments) (?:on|of|about|for|in) )/i, "")
    .replace(/^(?:look up |search (?:the (?:internet|web) |online )?(?:for )?|google |tell me about |explain |what(?:'s| is| are) |how (?:does|do) |can i (?:make|lose) money (?:in |with |from )?)/i, "")
    .replace(/^(?:the )?(?:latest |current )?(?:news (?:about |on )?|price of |on )?/i, "")
    .replace(/ (?:work|today|right now)$/i, "").trim();
  return /^(?:(?:and|what|how) (?:about )?)?(?:and|that|it|them|this|today|now|these|those)$/i.test(subject)
    || subject.length > 160 ? "" : subject;
}

type Citation = {title: string; detail: string; url: string};
function clean(value: unknown, length: number) {
  return typeof value === "string" ? value.slice(0,2048).replace(/<[^>]*>/g, "").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, "&").replace(/&nbsp;/gi, " ")
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0,length) : "";
}
export function references(kind: "reference" | "news" | "web", data: unknown): Citation[] | null {
  if (!data || typeof data !== "object" || (kind !== "reference" && kind !== "news" && kind !== "web")) return null;
  const entries = (data as Record<string, unknown>)[kind === "reference" ? "pages" : kind === "web" ? "results" : "articles"];
  if (!Array.isArray(entries)) return null;
  const found: Citation[] = [];
  for (const row of entries.slice(0, 20)) {
    if (!row || typeof row !== "object") continue;
    const title = clean(row.title, 170);
    if (!title) continue;
    let detail: string, url: string;
    if (kind === "reference") {
      if (!Number.isSafeInteger(row.id) || row.id <= 0) continue;
      url = "https://en.wikipedia.org/?curid=" + row.id;
      detail = clean(row.excerpt, 480);
      if (!detail) continue;
    } else {
      url = row.url;
      // Display as a link only. Do not fetch arbitrary addresses or import scripts.
      if (typeof url !== "string" || url.length > 1500 || /[\s\\\u0000-\u001f]/.test(url)
          || !/^https:\/\/(?:[a-z0-9-]+\.)+(?!local\b|localhost\b|internal\b)[a-z]{2,63}(?:\/|$)/i.test(url)) continue;
      if (kind === "web") {
        // Do not import an index redirect or display markup as a source.
        if (/^https:\/\/(?:[a-z0-9-]+\.)*bing\.com(?:\/|$)/i.test(url) || /%00/i.test(url)) continue;
        detail = clean(row.excerpt, 480);
        if (!detail) continue;
      } else if ("publisher" in row || "published" in row) {
        const name = clean(row.publisher, 100);
        const day = row.published;
        if (!name || typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
        const utc = Date.parse(day + "T00:00:00Z");
        if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== day || scan(name).flagged) continue;
        detail = name + " · Published " + day + " UTC";
      } else {
        const d = typeof row.seendate === "string" && row.seendate.match(/^(\d{4})(\d\d)(\d\d)T\d{6}Z$/);
        detail = d ? `Indexed ${d[1]}-${d[2]}-${d[3]} UTC` : "Headline only";
      }
    }
    const heading = scan(title), body = scan(detail);
    if (heading.flagged || body.flagged || scan(title + " " + detail).flagged) continue;
    if (!found.some(f => f.url === url || f.title === title)) found.push({title: heading.text, detail: body.text, url});
    if (found.length === 4) break;
  }
  return found;
}
