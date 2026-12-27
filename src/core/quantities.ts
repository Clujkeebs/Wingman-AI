// Offline answers for small planning questions. Exact, complete sentences only.
// Never turn durations or quantities into events, reminders or purchases.
export function quantityAnswer(s: string): string | null {
  // Dictation can produce digits or number words, and omit punctuation.
  const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  const spoken = s.replace(/\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g, w => String(words.indexOf(w)));
  const groups = spoken.match(/^(\d{1,5}) ([a-z]{2,24}) (?:hold|contain|have) (\d{1,5}) ([a-z]{2,24}) each[.,]? how many \4 (?:altogether|in total|in all)$/);
  if (groups) return String(Number(groups[1]) * Number(groups[3])) + " " + groups[4] + ".";
  const left = spoken.match(/^i have (\d{1,6}) ([a-z]{2,24}) and i (?:use|sell|give away) (\d{1,6})[.,]? how many (?:\2 )?are left$/);
  if (left && Number(left[1]) >= Number(left[3])) return String(Number(left[1]) - Number(left[3])) + " left.";
  const seats = spoken.match(/^how many ([a-z]{2,20})s (?:do (?:i|we) need )?for (\d{1,6}) (?:people|passengers|guests) if each \1 seats ([1-9]\d{0,4})$/);
  if (seats) {
    const count = Math.ceil(Number(seats[2]) / Number(seats[3]));
    return String(count) + " " + seats[1] + (count === 1 ? "." : "s.");
  }
  const fit = s.match(/^(?:a |an |the |my )?[a-z ]{1,36} takes (\d{1,4}) minutes?[.,] i have (\d{1,4}) minutes?[.,] (?:will|does|can) (?:it|that) fit$/)
    ?? s.match(/^(?:can (?:i|we) fit|will) (?:a |an |the |my )?(\d{1,4})[- ]minute [a-z]{2,24}(?: fit)? (?:in|into|within) (?:a |an |the |my )?(\d{1,4})[- ]minutes?(?: break| window| slot| gap| block)?$/);
  if (fit) {
    const spare = Number(fit[2]) - Number(fit[1]);
    const amount = Math.abs(spare) + (Math.abs(spare) === 1 ? " minute" : " minutes");
    return spare < 0 ? `No, you’re ${amount} short.` : spare ? `Yes, with ${amount} to spare.` : "Yes, it fits exactly.";
  }
  const trips = s.match(/^(?:a|an|the|our|my) [a-z]{2,24} (?:can carry|carries|holds|fits) ([1-9]\d{0,5}) ([a-z]{2,24}) (?:at a time|per trip)[.,] how many trips (?:will|would) (\d{1,7}) ([a-z]{2,24}) take$/);
  if (trips && trips[2] === trips[4]) {
    const count = Math.ceil(Number(trips[3]) / Number(trips[1]));
    return count === 1 ? "1 trip." : count + " trips.";
  }
  const per = s.match(/^(?:a|an|each|one) ([a-z]{2,20}) (?:holds|fits|seats|contains|carries) ([1-9]\d{0,5}) ([a-z]{2,20})[.,] how many ([a-z]{2,22}) (?:(?:do (?:i|we) need )?for|to (?:hold|carry|seat)) (\d{1,7}) ([a-z]{2,20})$/);
  if (per) {
    const [, unit, count, items, units, , target] = per;
    if (items !== target || units !== unit + (/(?:s|x|z|ch|sh)$/.test(unit!) ? "es" : "s")) return null;
    const n = Math.ceil(Number(per[5]) / Number(count));
    const extra = n * Number(count) - Number(per[5]);
    return `${n} ${n === 1 ? unit : units}. ${extra ? `Room for ${extra} more.` : "That fits exactly."}`;
  }
  const batch = s.match(/^(\d{1,5}) ([a-z]{2,20}) (?:take|at) (\d{1,4}) minutes? each[.,] (?:how long (?:is that|in total)|how many minutes (?:is that|in total|altogether))$/);
  if (batch) {
    const total = Number(batch[1]) * Number(batch[3]);
    return `${total} minute${total === 1 ? "" : "s"} in total.`;
  }
  return null;
}
