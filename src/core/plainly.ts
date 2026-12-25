// People talk with "um", "like" and "real quick", start twice and end with "or something". None of it changes what they want, and all of
// it hides a plain request from the rules that answer at once. This takes it out, for those rules only: a model always hears every word.
const START = /^(?:(?:um+|uh+|er+|hmm+|oh|ah|so|well|okay|ok|alright|all right|hey|yo|bro|dude|man|right|yeah|and|then|now|please|like(?! (?:this|that|it|these|those|the|his|her|their)\b)|basically|actually|seriously|honestly|wait|maybe|just|you know what|you know|let's see|listen|i want you to|i need you to|i'd like you to|i was wondering if you could|(?:can|could|would|will) (?:you|u)(?: (?:please|maybe|just|quickly))?|go ahead and)\b[\s,.]*)+(?=\S)/i;
const END = /[,\s]+(?:real quick|really quick|right quick|quickly|or something(?: like that)?|or whatever|and stuff(?: like that)?|and things|you know|bro|dude|man|yo|if you can|when you can|for me|please|thanks|thank you)[.?!]*$/i;
/** Said twice in a row: "I need you to I need you to", "what's what's". One word alone counts only when nobody doubles it on purpose. */
const TWICE = /\b((?:[\w'’]+ ){2,6}?)\1+/gi, ONCE = /\b(what's|what|the|a|an|i|i'm|to|and|my|can|is|in|for|you|it|that|we|of|on|set|if)(?: \1\b)+/gi;
const UM = /,?\s*\b(?:um+|uh+|er+|hmm+)\b,?(?=\s|$)/gi;

/** Without what comes before the request: the words of a message to somebody stay as they are. */
export function begun(said: string): string {
  let s = said.replace(/[’]/g, "'").trim().replace(/^(?:(?:um+|uh+|er+|hmm+)\b[\s,.]*)+/i, ""), was = "";
  while (was !== s) { was = s; s = s.replace(TWICE, "$1").replace(START, ""); }
  return s.trim() || said.trim();
}
/** The request alone, in the words the rules know. */
export function plainly(said: string): string {
  let s = begun(begun(said).replace(UM, "").replace(/\s+/g, " ")).replace(ONCE, "$1").replace(/, like,? /gi, " ")
    .replace(/\b(for|at|in|about|set|around|within|every|until|till|find me|make me|get me|give me|show me|want|need) like (?!(?:it|this|that|them|these|those)\b)/gi, "$1 ").replace(/\band like (?=(?:tells?|let|then|maybe|also|reminds?|sends?|texts?|shows?|puts?|adds?)\b)/gi, "and ")
    .replace(/\bgonna\b/gi, "going to").replace(/\bwanna\b/gi, "want to").replace(/\bgotta\b/gi, "have to").replace(/\blemme\b/gi, "let me").replace(/\bgimme\b/gi, "give me").replace(/\bwhats\b/gi, "what's"), was = "";
  while (was !== s) { was = s; s = s.replace(END, ""); }
  return begun(s).replace(/\s+/g, " ").trim() || said.trim();
}
