// People talk with "um", "like" and "real quick", start twice and end with "or something". None of it changes what they want, and all of
// it hides a plain request from the rules that answer at once. The whole sentence always comes first; this is for one that no rule knew.
const START = /^(?:(?:oh|ah|so|well|okay|ok|alright|all right|hey|yo|bro|dude|man|right|yeah|and|then|now|please|like(?! (?:this|that|it|these|those|the|his|her|their)\b)|basically|actually|seriously|honestly|wait|maybe|just|you know what|you know|let's see|i want you to|i need you to|i'd like you to|i was wondering if you could|(?:can|could|would|will) (?:you|u)(?: (?:please|maybe|just|quickly))?|go ahead and)\b[\s,.]*)+(?=\S)/i;
const END = /[,\s]+(?:real quick|really quick|right quick|or something(?: like that)?|or whatever|and stuff(?: like that)?|you know|bro|dude|if you can|when you can|for me|please)[.?!]*$/i;
/** Started twice: "I need you to I need you to". Only at the very start, and never numbers: "415 415" is said on purpose. */
const TWICE = /^((?:[a-z'’]+ ){2,6}?)\1+/i, ONCE = /\b(what's|what|the|a|an|i|i'm|to|and|my|can|is|in|for|you|it|that|we|of|on|set|if)(?: \1\b)+/g;

/** Without the sounds in between. "ER" is a place and "Er" a name, so only what is nothing but a sound. */
export const hushed = (said: string): string => said.replace(/^(?:(?:[Uu]+h+m*|[Uu]+m+|[Hh]mm+|[Ee]rm+)\b[\s,.]*)+(?=\S)/, "").replace(/,?\s+(?:u+h+m*|u+m+|hmm+|erm+)\b,?(?=\s)/g, "").trim() || said.trim();
/** "At like 8", "find me like a pizza place": in front of a number or a thing it says nothing. */
export const unlike = (said: string): string => said.replace(/\b(for|at|in|about|around|within|until|till|set|find me|make me|get me|give me|show me) like (?=(?:an?|the|some|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|half)\b)/gi, "$1 ");
/** Without what comes before the request: every other word stays as it is. */
export function begun(said: string): string {
  let s = hushed(said.replace(/[’]/g, "'")), was = "";
  while (was !== s) { was = s; s = s.replace(TWICE, "$1").replace(START, ""); }
  return s.trim() || said.trim();
}
/** The request alone, in the words the rules know. */
export function plainly(said: string): string {
  let s = begun(said).replace(ONCE, "$1").replace(/, like,? /g, " ")
    .replace(/\b(for|at|in|about|set|around|within|every|until|till|find me|make me|get me|give me|show me|want|need) like (?!(?:it|this|that|them|these|those)\b)/gi, "$1 ").replace(/\band like (?=(?:tells?|let|then|maybe|also|reminds?|sends?|texts?|shows?|puts?|adds?)\b)/gi, "and ")
    .replace(/\bgonna\b/gi, "going to").replace(/\bwanna\b/gi, "want to").replace(/\bgotta\b/gi, "have to").replace(/\blemme\b/gi, "let me").replace(/\bgimme\b/gi, "give me").replace(/\bwhats\b/gi, "what's"), was = "";
  while (was !== s) { was = s; s = s.replace(END, ""); }
  return s.replace(/\s+/g, " ").trim() || said.trim();
}
