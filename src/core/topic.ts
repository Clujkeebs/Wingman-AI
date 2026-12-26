// Only the owner's words establish a topic. Otherwise an invented example in a reply
// can keep pulling itself back into every request. Never use this to decide permissions.
const common = new Set("the and for you your are was what when where who how why can could would should will please just not now this that these those with from into about have has had get got give make made open opening show tell say said want need like use using app apps ipad new all any some one two its does did done doing dont let lets there here then than them they him her his out off over under more most much many very really also too see look find take put set start stop close back next last first time today tomorrow okay hey hello wingman write create build help draft give send plan website site".split(" "));
export function subject(text: string) {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(t => !common.has(t)));
}
export function overlap(a: string, b: string) {
  const terms = subject(a);
  return [...subject(b)].filter(t => terms.has(t)).length;
}
export function continuation(text: string) {
  return /\b(?:it|its|that|this|those|these|them|the same|the previous|the last|the other|the (?:first|second|third|fourth|fifth|last) (?:one|item|option)|your answer|you said)\b|^(?:and|then|also|again|yes|no|okay|ok|continue|go on|try again|more|shorter|longer|instead|what about|how about|the (?:first|second|third)|keep going)\b/i.test(text.trim());
}
export function following(now: string, previous: string, answer = "") {
  return continuation(now) || !!overlap(now, previous) || /\?\s*$/.test(answer) && !/^(?:hello|hi|hey|thanks|thank you)\b/i.test(now.trim()) && now.split(/\s+/).length < 4 && !now.includes("?");
}
/** Walk back only through adjacent related exchanges. Cuts off a chain when the subject changes. */
export function thread<T>(rows: T[], goal: string, ask: (r: T) => string, reply: (r: T) => string) {
  let i = rows.length, current = goal;
  while (i > 0 && rows.length - i < 4) {
    const then = ask(rows[i - 1]!);
    if (!following(current, then, reply(rows[i - 1]!))) break;
    current = then;
    i--;
  }
  return rows.slice(i);
}
