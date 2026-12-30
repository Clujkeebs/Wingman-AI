// No network or action authority. These helpers also run inside JavaScriptCore.
// The iPad asks the owner before submitting a query to a fixed public endpoint.
import { scan } from "./firewall.js";
import { redactPrivate, sensitiveFact } from "./redact.js";

export function privateTerms(input: string): boolean {
  const words = input.normalize("NFKC").replace(/\s+/g, " ");
  return /[\p{Cf}\p{Cc}]/u.test(input) || sensitiveFact(input) || (words !== input && redactPrivate(words, false) !== words) ||
    /\b(?:my|our) (?:[a-z-]+ ){0,2}(?:calendar|schedule|contacts?|accounts?|emails?|inbox|messages?|wallet|address|files?|password|token|keys?|notes?|passport|credit card|debit card|routing number|bank details|medical records?|health records?|diagnosis|tax id|balance|ssn|location|verification code|security code|login code|passcode|phone number|recovery phrase|seed phrase)\b|[^\s@]+@[^\s@]+|\b(?:https?:\/\/|www\.)\S+|\b0x[0-9a-f]{40,}\b/i.test(words) ||
    /\b(?:seed phrase|recovery phrase|private key|security code|login code|verification code|api[ _-]?key)\s*[:=]/i.test(words);
}
// A capability question doesn't contain a search subject or grant network access.
export function accessQuestion(input: string): boolean {
  const q = input.trim().toLowerCase().replace(/\s+/g, " ").replace(/wi[ ‐‑-]?fi/g, "wifi");
  return /^(?:are you (?:online|connected to (?:the )?(?:internet|web|wifi))|can you (?:go online|search online|(?:use|search|browse|access) (?:the )?(?:internet|web|wifi))|do you have (?:access to (?:the )?(?:internet|web|wifi)|(?:internet|web|wifi) access))[.?!]*$/.test(q);
}

// Keep an offline question answerable, but never turn it into a proposed network request.
export function offlineOnly(input:string): boolean {
  const words=input.replace(/\s+/g," ").replace(/’/g,"'");
  return /\b(?:without (?:using |accessing |searching |browsing )?(?:the )?(?:internet|web|network)|without going online|offline only|only offline|no (?:web|internet|online) (?:access|search(?:es)?|lookups?|browsing)|no internet)\b/i.test(words)
    || /(?:^|[.!?,;:]\s*|\bbut\s+)(?:please )?(?:don't|do not|never) (?:go online|use (?:the )?(?:web|internet)|browse|search|look (?:it )?up)\b/i.test(words);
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
export function requestedSearch(input: string): SearchDraft | null {
  if (!input || input.length > 512 || offlineOnly(input)) return null;
  const words = input.trim().replace(/’/g, "'").replace(/[.?!]+$/, "").replace(/\s+/g, " ")
    .replace(/^(?:please )?(?:(?:can|could|would|will) you (?:please )?)?/i, "");
  if (/^search the (?:web|internet)(?: for me)?$/i.test(words)) return {terms: "", source: "web"};
  if (/^(?:look (?:it|this|that) up|check (?:it |this |that )?online|search online)(?: for me)?$/i.test(words)) return {terms: ""};

  // The purpose of an online lookup is often introduced with "to" or
  // "and". Strip only the request, never qualifiers such as "if ... left".
  // Only reading verbs qualify. Buying, posting and sending are separate.
  const instruction = /^(go online and|use the (?:web|internet) to) (look up|research|find|explain|check|search for) (.+)$/i.exec(words);
  const purpose = /^(?:(?:look|search|check|browse) online|(?:search|browse|check) the (?:web|internet)|go online)(?: for me)? (?:to|and) (?:look up|research|find|check|search for|see(?= (?:if|whether)\b)) (.+)$/i.exec(words);
  if (purpose && !instruction) {
    return {terms: purpose[1]!, source: "web"};
  }

  // Only an explicit lookup can name the service at the end. A question
  // *about* Wikipedia or a request to write headlines is still ordinary text.
  const trailing = /^(?:look up|search for) (.+?) on (wikipedia|bing news|the web|the internet)(?: for me)?$/i.exec(words);
  const explicit = /^(?:search (wikipedia|bing news|the web|the internet)|check the (?:web|internet)|browse (?:the (?:web|internet)|online)|do (?:a web|an internet) search) for (.+)$/i.exec(words);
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
    .replace(/^(?:get(?: me)?|show me|give me|find|look up|read|check) /i, "");
  const news = /^(?:the )?(?:(?:current|recent|most recent|latest|breaking|today's|this week's) )?(?:top )?(?:news(?: stories)?|headlines)(?: for me)? (?:on|about|for) (.+)$/i.exec(bulletin);
  if (news) return {terms: news[1]!, source: "news"};
  if (!instruction) return null;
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
export function references(kind: "reference" | "news", data: unknown): Citation[] | null {
  if (!data || typeof data !== "object" || (kind !== "reference" && kind !== "news")) return null;
  const entries = (data as Record<string, unknown>)[kind === "reference" ? "pages" : "articles"];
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
      if ("publisher" in row || "published" in row) {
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
