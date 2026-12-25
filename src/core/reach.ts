// "Call Nate", "FaceTime mom", "text Lena that I'm ten minutes late": the person comes from their contacts, and iOS shows the call or
// the message ready to go. The last tap is always theirs. What has to be put into other words first goes to a model.
export interface Reach { how: "call" | "facetime" | "text"; who: string; words: string }
const LEAD = "(?:(?:please|can you|could you|will you|hey|okay|ok|now|and|um+|uh+|just|go ahead and)[, ]+)*", KIN = /^(?:mom|mum|mommy|dad|daddy|grandma|grandpa|granny|nana|sis|bro)$/i;
/** No person: a thing, a group, somebody who has to be looked up elsewhere, or a phrase. */
const NOBODY = /^(?:it|this|that|these|those|them|him|her|us|you|me|a|an|some|any|every\w*|all|both|back|again|off|out|in|for|when|if|number|customer|support|the (?:first|second|third|last|next|one|number|store|shop|police|restaurant|doctor'?s office)|my (?:last|next|first|bank|credit|insurance|internet|phone|lawyer's office)|uber|lyft|taxi|cab|claude|chatgpt|wingman|siri|everyone|everybody|someone|somebody|people|and|or)\b/i;
const person = (s: string): string | null => { const n = s.replace(/^[:,\s]+|[\s,.!?]+$/g, "").replace(/^(?:audio|video) /i, "").replace(/ back$/i, "").replace(/^(?:my|the) (?=[a-z]+$)/i, "").replace(/^my (?:best |good |old )?(?:friend|buddy|cousin|brother|sister|roommate|co-?worker|neighbou?r|teacher|coach|boss|girlfriend|boyfriend|wife|husband) (?=\S)/i, ""); return !n || NOBODY.test(s.trim()) || n.split(/\s+/).length > 3 || / (?:later|soon|today|tonight|tomorrow|again|instead|first)$/i.test(n) || /\b(?:and|or|about|to|with|at|from|office|department|service|i|i'm|i'll|i've|we|we're|we'll|it's|is|are|am|will|can|be)\b|[^\p{L}\p{M}'’ .-]/iu.test(n) ? null : n; };

export function reach(said: string): Reach | null {
  const whole = said.replace(/’/g, "'").replace(/\s+/g, " ").trim().replace(/\.+$/, ""), t = whole.replace(/[!?]+$/, ""); let m: RegExpMatchArray | null;
  if ((m = t.match(new RegExp(`^${LEAD}(?:call|phone|ring|dial):? (\\+?[\\d (). -]{3,20})(?: please)?$`, "i"))) && (m[1]!.match(/\d/g) ?? []).length >= 3) return { how: "call", who: m[1]!.replace(/[^\d+]/g, ""), words: "" };
  if ((m = t.match(new RegExp(`^${LEAD}(?:face ?time)(?: with)?:? (.{2,40}?)(?: (?:please|now|for me|on my ipad))*$`, "i"))) || (m = t.match(new RegExp(`^${LEAD}(?:call|video ?call):? (.{2,40}?) (?:on|with|over|via) face ?time$`, "i")))) { const who = person(m[1]!); return who ? { how: "facetime", who, words: "" } : null; }
  if ((m = t.match(new RegExp(`^${LEAD}(?:(?:call|phone|ring|dial)(?: up)?:? (.{2,40}?)|give (.{2,40}?) a (?:call|ring))(?: (?:please|now|for me|on (?:my|the) (?:phone|cell|mobile)))*$`, "i")))) { const who = person(m[1] ?? m[2]!); if (/\bphone\b/i.test(t.split(" ")[0]!) && who && !/^\p{Lu}/u.test(who) && !KIN.test(who)) return null; return who ? { how: "call", who, words: "" } : null; } // "phone case ideas"
  const lead = `^${LEAD}(?:text|message|imessage|(?:send|shoot) (?:a |an )?(?:text|message|imessage) to)`;
  if ((m = whole.match(new RegExp(`${lead} (.{2,40}?)(?: that|,? saying(?: that)?|,? and (?:say|tell (?:him|her|them))(?: that)?|:|,) (.{2,600})$`, "i")))) return text(person(m[1]!), m[2]!);
  // Without a word in between, the name ends where the small letters or an "I" begin.
  if ((m = whole.match(new RegExp(`${lead} ((?:my )?[\\p{L}'-]+)( \\p{Lu}[\\p{L}'-]+)? (.{2,600})$`, "iu")))) { const two = m[2]?.trim(), more = !!two && /^\p{Lu}\p{Ll}/u.test(two) && !/^(?:I|I'\w+|Ok|Okay|Hey|Hi|Yes|No|Happy|Merry|Good|Thanks|Thank|See|Can|Could|Do|Did|Are|Is|Will|What|When|Where|How|Why|The|We|My|On|Just|Sorry|Love|Congrats)$/.test(two); return text(person(more ? `${m[1]} ${two}` : m[1]!), more || !two ? m[3]! : `${two} ${m[3]}`, true); }
  return null;
}
/** Words that can go out as they were said. "Tell her I love her" can't. */
function text(who: string | null, words: string, bare = false): Reach | null {
  const w = words.trim().replace(/^(?:that|:) /i, ""); if (!who || (bare && !KIN.test(who) && !/^\p{Lu}/u.test(who)) || /\b(?:he|him|his|she|her|hers|they|them|their|himself|herself)\b/i.test(w)) return null;
  if (/^(?:if|whether)\b/i.test(w) || bare && /^(?:to|about|when|what|where|how|why|who|asking|for|back|back about|the|a|an|this|that|it|my \w+$|something|and)\b/i.test(w)) return null; return { how: "text", who, words: w[0]!.toUpperCase() + w.slice(1) };
}

export interface Person { name: string; phones?: string[]; emails?: string[] }
/** The ones that fit best. More than one: they have to say which. */
export function fits(who: string, all: Person[]): Person[] {
  const k = who.toLowerCase(), words = (p: Person) => p.name.toLowerCase().split(/\s+/), best = [(p: Person) => p.name.toLowerCase() === k, (p: Person) => words(p)[0] === k, (p: Person) => words(p).includes(k), (p: Person) => p.name.toLowerCase().includes(k), () => true];
  for (const b of best) { const hit = all.filter(b); if (hit.length) return hit; } return [];
}
