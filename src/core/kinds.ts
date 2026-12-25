// Which kinds of action a few words of the owner name: "send texts" is sending, "post on Instagram" posting. One person, one thing or one
// amount is more special than a kind, and gives none.
import type { EffectKind } from "./effects.js";
export type Kind = Extract<EffectKind, "send" | "post" | "delete" | "buy">;
const ANY = "(?:(?:any|a|an|my|the|all|people|someone|somebody|anyone|anybody|others|it|them|out|new|more|other|public|social|media|online|in|on|to|for|me|as|every|each) ?)*";
const VERBS: [RegExp, Kind[]][] = [
  [new RegExp(`^(?:send(?:s|ing)?|text(?:s|ing)?|e-?mail(?:s|ing)?|mail(?:s|ing)?|messag(?:e|es|ing)|repl(?:y|ies|ying)|answer(?:s|ing)?|writ(?:e|es|ing))\\b ?${ANY}(?:(?:texts?|messages?|e-?mails?|mails?|dms?|repl(?:y|ies)|answers?|anything|things|stuff|something|offers?|buyers?|customers?|people)(?: and | or )?)*${ANY}$`), ["send"]],
  [new RegExp(`^(?:post(?:s|ing)?|publish(?:es|ing)?|tweet(?:s|ing)?|shar(?:e|es|ing))\\b ?${ANY}(?:posts?|anything|things|stuff|something|instagram|tiktok|facebook|twitter|x|threads|linkedin)?${ANY}$`), ["post"]],
  [new RegExp(`^(?:delet(?:e|es|ing)|remov(?:e|es|ing)|eras(?:e|es|ing)|throw(?:s|ing)? away)\\b ?${ANY}(?:anything|things|stuff|something|files?|photos?|e?-?mails?|messages?)?$`), ["delete"]],
  [new RegExp(`^(?:buy(?:s|ing)?|order(?:s|ing)?|pay(?:s|ing)?|purchas(?:e|es|ing)|spend(?:s|ing)?)\\b ?${ANY}(?:anything|things|stuff|something|money)?$`), ["buy"]],
  [/^(?:do(?:es|ing)? (?:anything|everything|things|stuff|something|it|that|all of it)|act(?:s|ing)?|do(?:es|ing)? (?:its|your|the) (?:job|work))$/, ["send", "post", "delete"]],
];
/** What a few words let happen: "send texts and post" is sending and posting. Empty: something more special than that, like one person. */
export function kindsOf(words: string): Kind[] {
  const w = words.toLowerCase().replace(/[.,!?]/g, "").replace(/\s+/g, " ").trim(), one = (s: string) => VERBS.find(v => v[0].test(s.trim()))?.[1] ?? []; const whole = one(w); if (whole.length) return whole;
  const parts = w.split(/ (?:and|or) /).map(one); return parts.length > 1 && parts.every(p => p.length) ? [...new Set(parts.flat())] : [];
}
