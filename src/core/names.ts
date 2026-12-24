// Names of people: how sure we are that what was heard is a name on the screen, and where a name belongs in a sentence.
const key = (s: string) => s.normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").toLowerCase().trim();
/** Spellings that sound the same. Vowels stay: Tim is not Tom. */
const sound = (s: string) => s.replace(/th/g, "t").replace(/ph/g, "f").replace(/ck/g, "k").replace(/(.)\1+/g, "$1");
const first = (s: string) => key(s).split(" ")[0]!;

/** 4 the whole name, 3 the first name, 2 the first name by sound, 0 somebody else. A guess by the phone ("Maybe:") or a group is never a person. */
export function tier(heard: string, shown: string): 0 | 2 | 3 | 4 {
  const a = key(heard), b = key(shown);
  if (!a || !b || /^maybe:/.test(b)) return 0;
  if (a === b) return 4;
  if (/,|&| and |\d+ (people|others)/.test(b)) return 0;
  if (first(b) === a) return 3;
  return !a.includes(" ") && sound(first(b)) === sound(a) ? 2 : 0;
}
/** Close enough to ask about, never to open. */
export function near(heard: string, shown: string): boolean {
  const bones = (s: string) => sound(first(s)).replace(/(?!^)[aeiouy]/g, "");
  return !/^maybe:|,|&| and |\d+ (people|others)/.test(key(shown)) && bones(heard) === bones(shown);
}

/** The words that come right before a name, as in ios/Wingman/App/Names.swift. */
const BEFORE = /(?:^|\s)(?:(?:texts?|messages?|chats?|convo|conversations?|threads?|dms?|calls?|facetimes?|emails?) (?:with|to)|(?:reply|respond|write|text back|get back) to|(?:texts?|messages?|emails?|calls?|dms?) from|send (?:it|this|that|a text|a message|an email|a dm|a photo|money) to)$/i;
const VERB = /(?:^|[.!?,]\s*|\b(?:please|can you|could you|then|and|to|i|i'll|just|okay|ok|wingman) )(?:text|call|message|facetime|dm|email|imessage|whatsapp|ring|phone|tell|ask|remind)$/i;
const AFTER = /^(?:\s*(?:$|[.,!?;:\n])|\s+(?:and|or|that|about|to|on|in|at|for|saying|says?|if|when|where|because|please|then|now|today|tonight|tomorrow|daily|every|again|back|i|i'm|i'll|im|we|we're|he|she|they|is|from|with|a|an|the|my|this)\b)/i;
/** Whether a person's name belongs between these two pieces of a sentence. "texts with ___", not "help with ___". */
export const nameFits = (before: string, after: string) => {
  const b = before.replace(/’/g, "'").replace(/\s+$/, "");
  return (BEFORE.test(b) || VERB.test(b)) && AFTER.test(after.replace(/’/g, "'"));
};

// Everyday words that are also what a name gets misheard as, and the words nobody wants changed.
const COMMON = new Set(`the be to of and a in that have i it for not on with he as you do at this but his by from they we say her she or an will my one all would there their what so up out if about who get which go me
when make can like time no just him know take people into year your good some could them see other than then now look only come its over think also back after use two how our work first well way even new want because any
these give day most us math mat matte mate mark bill rob bob jack art drew dawn faith hope grace joy rose lily iris ivy may april june august summer autumn amber ruby pearl jade crystal melody harmony star sky heather
holly hazel olive ginger pepper rich frank grant miles max chase chance hunter mason taylor baker cook carter fisher miller parker porter walker ward dean duke earl king prince guy buddy jean gene pat sue ray don
john dick nick pete peat jerry gill gym jam gem josh jock cole coal clay cliff glen heath lance neil kneel norm wade wayne wane reed read red dale brook brooks forest woods stone rock sandy sunny misty stormy lane
page paige maze mace case cars car care can't men man many money mary marry merry very carry cherry sherry shell shelly bell belle belly ben bend been bin den dan dance than tan ten tim team tom time tame tone tony tiny
any annie ant aunt and ann can kane cane ken kin kim came calm come sam same some seem sum sean shown shone shaun lee leave leaf leigh lie lay leo lion law lawn lauren learn luke look luck lock kate cake kit kitty city
school help home house phone call text message email note list plan order store class test game team book food water music movie party meeting office doctor coach teacher friend mom dad baby dog cat`.split(/\s+/));
export const isCommonWord = (s: string) => COMMON.has(key(s));
