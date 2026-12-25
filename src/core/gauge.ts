// How big a thing is, before anybody starts on it: from that come the AI that does it, how hard it thinks and how careful it is. In code, from
// the words and from how it went before, so it costs nothing and is the same every time.
export type Size = "small" | "normal" | "big";
export interface Gauge { size: Size; effort: "low" | "medium" | "high" | "xhigh"; /** For the owner and the log. */ why: string; /** It is about things of theirs that must not reach an AI that keeps what it reads. */ personal: boolean }

const BIG = /\b(?:build|design|architect\w*|refactor|rewrite|migrat\w+|debug|investigate|analy[sz]e|research|compare|plan|strategy|prove|optimi[sz]e|from scratch|step by step|end to end|whole|entire|every (?:page|file|one of)|deep(?:ly| dive)?|thorough\w*|contract|legal|tax(?:es)?|business plan|essay|report|website|app|database|system|algorithm|security)\b/gi;
const SMALL = /^(?:(?:please|can you|could you|hey|ok|just)[, ]+)*(?:what(?:'s| is| time)|when|who|where|is|are|did|do|does|how (?:much|many|old|far|tall|long)|remind|set|open|play|show|tell me|check|look up|find me the|translate|spell|define|convert|add|say|send)\b/i;
const PERSONAL = /\b(?:my|mine|our|me|i)\b[^.?!]{0,60}\b(?:e?-?mails?|inbox|messages?|texts?|calendar|schedule|appointments?|meetings?|contacts?|address|phone|numbers?|photos?|pictures|notes?|files?|documents?|passwords?|logins?|accounts?|banks?|money|salary|cards?|health|doctor|medical|medication|school|grades?|teacher|boss|friends?|mom|mother|dad|father|parents?|brother|sister|kids?|son|daughter|girlfriend|boyfriend|wife|husband|partner|location|home|birthday|invoices?|receipts?|orders?|purchases?|customers?|clients?|insurance|rent|lease|landlord|mortgage|loans?|debts?|credit|tax(?:es)?|paycheck|wages?|income|savings|investments?|lawyer|attorney|court|divorce|custody|therap(?:y|ist)|prescriptions?|pills?|hospital|surgery|symptoms?|allerg(?:y|ies)|pregnan\w+|weight|passport|visa|licen[cs]e|family|wedding|roommates?|neighbou?rs?|coworkers?|colleagues?|employer|job|resume|cv)\b|\b(?:mein\w*|unser\w*|mis?|nuestr[oa]s?|mon|ma|mes|nos|notre)\b[^.?!]{0,40}\b(?:mails?|nachrichten|termine?|kalender|konto|bank|geld|gehalt|karte|arzt|ärztin|gesundheit|schule|chef|mutter|vater|frau|mann|kinder|adresse|passw\w+|versicherung|miete|steuern?|correos?|mensajes|citas?|calendario|cuenta|banco|dinero|sueldo|tarjeta|médic[oa]|salud|escuela|jefe|madre|padre|espos[oa]|hij[oa]s?|dirección|contraseña|seguro|alquiler|impuestos|messages|rendez-vous|calendrier|compte|banque|argent|salaire|carte|médecin|santé|école|patron|mère|père|femme|mari|enfants|mot de passe|assurance|loyer|impôts)(?![\p{L}])|\b(?:my ex|password|ssn|social security|credit card|iban|diagnos\w+)\b/iu;

/** `again`: how often this went wrong before, one after the other, or was put right by them. */
export function gauge(text: string, o: { code?: boolean; goal?: boolean; routine?: boolean; again?: number; pictures?: boolean } = {}): Gauge {
  const t = text.replace(/\s+/g, " ").trim(), words = t ? t.split(" ").length : 0, big = new Set((t.match(BIG) ?? []).map(w => w.toLowerCase())).size, asks = (t.match(/[?]|\band (?:then|also)\b|;|\n\s*(?:[-*]|\d+[.)])/g) ?? []).length, why: string[] = [];
  let n = 0; if (words > 60) { n += 2; why.push("a long request"); } else if (words > 25) n++; if (big > 1) { n += big > 2 ? 3 : 2; why.push("real work in several parts"); } else if (big) { n++; why.push("more than a lookup"); } if (asks > 2) { n++; why.push("several things at once"); } if (o.code) { n += 2; why.push("code"); } if (o.goal) { n++; why.push("locked in"); }
  if (SMALL.test(t) && words <= 16 && !big && !o.code) n -= 1; if (o.routine && !o.code && big < 2) { n -= 1; why.push("a routine"); } const size: Size = n >= 3 ? "big" : n >= 1 ? "normal" : "small", again = Math.min(2, o.again ?? 0); if (again) why.push("it went wrong before");
  const step = (["small", "normal", "big"] as const).indexOf(size) + again;
  return { size: step >= 2 ? "big" : step === 1 ? "normal" : "small", effort: (["low", "medium", "high", "xhigh"] as const)[Math.min(3, step)]!, why: why.slice(0, 2).join(", ") || (size === "small" ? "a quick one" : "a normal job"), personal: PERSONAL.test(t) || !!o.pictures };
}

/** What a model can do, roughly, by its name: 3 for the strong ones, 1 for the small and free ones. */
export function strength(model: string): 1 | 2 | 3 {
  const m = model.toLowerCase(); if (/:free|\/free|-free\b|nano|tiny|lite|1\.?[0-9]?b\b|[34]b\b|7b\b|8b\b/.test(m)) return 1;
  if (/opus|fable|gpt-[5-9](?!.*(?:mini|nano))|o[3-9](?!.*mini)|gemini.*(?:pro|ultra)|grok-[4-9](?!.*fast)|deepseek.*(?:r\d|v[4-9])|glm-[5-9]|kimi-k[2-9]|sonnet|qwen.*max|llama.*405b/.test(m)) return 3; return 2;
}

/** Numbers, links, names, quotes and every "not" have to come through when somebody's words are put in order. */
export function keepsFacts(said: string, told: string): boolean {
  const flat = (s: string) => s.toLowerCase().replace(/[\u2019']/g, "").replace(/\s+/g, " "), a = flat(said), b = flat(told); if (!told.trim() || told.length > Math.max(400, said.length * 2.2)) return false;
  const all = (re: RegExp, s: string) => (s.match(re) ?? []).map(x => x.toLowerCase().replace(/[.,;:!?)]+$/, "")), hard = [...all(/https?:\/\/\S+/gi, said), ...all(/[\w.+-]+@[\w-]+\.[\w.]+/g, said), ...all(/\d[\d.,:/-]*/g, said).map(x => x.replace(/[.,:/-]+$/, ""))]; if (hard.some(x => x && !b.includes(x))) return false;
  if (all(/\d[\d.,:/-]*/g, told).map(x => x.replace(/[.,:/-]+$/, "")).some(x => x.length > 1 && !a.includes(x))) return false; // a number that nobody said
  const names = [...said.matchAll(/(?<=[a-z,;] )\p{Lu}[\p{L}\p{N}]{2,}/gu)].map(m => m[0].toLowerCase()); if (names.some(x => !b.includes(x))) return false; for (const q of said.matchAll(/["“]([^"”]{2,200})["”]/g)) if (!b.includes(flat(q[1]!))) return false;
  const no = (s: string) => (s.match(/\b(?:not|no|never|without|except|only|unless|dont|doesnt|cant|wont|shouldnt|isnt|arent|didnt|nothing|none|stop|avoid|neither)\b/g) ?? []).length, na = no(a), nb = no(b); if (na && !nb || na >= 3 && nb < na / 2) return false;
  const maybe = (s: string) => /\b(?:maybe|perhaps|if possible|not sure|i think|could|might)\b/.test(s); return !(maybe(a) && !maybe(b) && !/\b(?:optional|ideally|consider|possibl|preferab|uncertain|unsure)/.test(b));
}
