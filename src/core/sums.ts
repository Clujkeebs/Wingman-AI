// "What's 15 percent of 240", "split 86 dollars by 4 with a 20 percent tip", "how many ounces in a pound", "72 fahrenheit in celsius":
// worked out here, right every time, without a model and without waiting.
const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"], TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const small = `(?:(?:${TENS.slice(2).join("|")})(?:[- ](?:${ONES.slice(1, 10).join("|")}))?|${[...ONES].reverse().join("|")})`, WORDS = new RegExp(`\\b(?:a |an )?(?:${small}|hundred|thousand|million|billion)(?:(?: and |[- ])(?:${small}|hundred|thousand|million|billion))*\\b`, "g");
const value = (s: string): number => { let sum = 0, part = 0; for (const w of s.split(/[- ]+/)) { const o = ONES.indexOf(w), t = TENS.indexOf(w); if (w === "and") continue; if (w === "a" || w === "an") part = 1; else if (o >= 0) part += o; else if (t > 1) part += t * 10; else if (w === "hundred") part = (part || 1) * 100; else { sum += (part || 1) * (w === "thousand" ? 1e3 : w === "million" ? 1e6 : 1e9); part = 0; } } return sum + part; };
/** "twenty five" is 25, "1,200" is 1200, "two point five" is 2.5. */
export const figures = (s: string): string => s.replace(/(\d),(?=\d{3}\b)/g, "$1").replace(WORDS, w => String(value(w.trim()))).replace(/(\d+) point (\d+)(?: (\d))?(?: (\d))?/g, (_a, a, b, c = "", d = "") => `${a}.${b}${c}${d}`).replace(/(\d+(?:\.\d+)?) (thousand|million|billion)\b/g, (_a, n, w) => String(Number(n) * (w === "thousand" ? 1e3 : w === "million" ? 1e6 : 1e9))).replace(/(\d+) and a half\b/g, "$1.5");

/** At most four digits that matter behind the point, and "about" when some were left out. */
const out = (n: number): { text: string; about: boolean } => { const r = Math.abs(n) >= 100 ? 2 : Math.abs(n) >= 1 ? 2 : 4, x = Number(n.toFixed(r)); return { text: x.toLocaleString("en-US", { maximumFractionDigits: r }), about: Math.abs(x - n) > Math.abs(n) * 1e-9 }; };
const tell = (n: number) => { const o = out(n); return `${o.about ? "about " : ""}${o.text}`; }, money = (n: number) => { const x = Math.round(n * 100) / 100; return `$${x.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(x) ? 0 : 2, maximumFractionDigits: 2 })}`; };
const cap = (s: string) => `${s[0]!.toUpperCase()}${s.slice(1)}.`;

/** Plus, minus, times, divided by, powers and roots, in the usual order. Null: it is something else. */
function reckon(s: string): number | null {
  const t = s.replace(/\bsquare root of (\d+(?:\.\d+)?)/g, (_a, n) => String(Math.sqrt(Number(n)))).replace(/\bsquared\b/g, "^ 2").replace(/\bcubed\b/g, "^ 3").replace(/\b(?:plus|added to)\b/g, "+").replace(/\b(?:minus|less|take away)\b/g, "-").replace(/\b(?:times|multiplied by|x)\b/g, "*").replace(/\b(?:divided by|over)\b|÷/g, "/").replace(/×/g, "*").replace(/\bto the power of\b/g, "^").replace(/(\d)x(?=\d)/g, "$1*");
  const bits = t.match(/\d+(?:\.\d+)?|[-+*/^()]/g) ?? []; if (t.replace(/\d+(?:\.\d+)?|[-+*/^()]|\s/g, "") || bits.length < 1) return null; let i = 0;
  const atom = (): number => { const b = bits[i++]; if (b === "(") { const v = sum(); if (bits[i++] !== ")") throw 0; return v; } if (b === "-") return -atom(); if (!b || !/^\d/.test(b)) throw 0; return Number(b); }, power = (): number => { const a = atom(); if (bits[i] === "^") { i++; return a ** power(); } return a; };
  const part = (): number => { let a = power(); while (bits[i] === "*" || bits[i] === "/") { const o = bits[i++], b = power(); if (o === "/" && b === 0) throw 0; a = o === "*" ? a * b : a / b; } return a; }, sum = (): number => { let a = part(); while (bits[i] === "+" || bits[i] === "-") { const o = bits[i++], b = part(); a = o === "+" ? a + b : a - b; } return a; };
  try { const v = sum(); return i === bits.length && Number.isFinite(v) && Math.abs(v) < 1e15 ? v : null; } catch { return null; }
}

/** kind, how many of the first one it is, and what it is called. */
const UNITS: [string, number, string, string, RegExp][] = [
  ["length", 0.001, "millimeter", "millimeters", /^(?:mm|millimet(?:er|re)s?)$/], ["length", 0.01, "centimeter", "centimeters", /^(?:cm|centimet(?:er|re)s?)$/], ["length", 1, "meter", "meters", /^(?:m|met(?:er|re)s?)$/], ["length", 1000, "kilometer", "kilometers", /^(?:km|kilomet(?:er|re)s?|k's|klicks?)$/], ["length", 0.0254, "inch", "inches", /^(?:in|inch(?:es)?)$/], ["length", 0.3048, "foot", "feet", /^(?:ft|foot|feet)$/], ["length", 0.9144, "yard", "yards", /^(?:yd|yards?)$/], ["length", 1609.344, "mile", "miles", /^(?:mi|miles?)$/],
  ["weight", 0.001, "milligram", "milligrams", /^(?:mg|milligrams?)$/], ["weight", 1, "gram", "grams", /^(?:g|grams?)$/], ["weight", 1000, "kilogram", "kilograms", /^(?:kg|kilos?|kilograms?)$/], ["weight", 28.349523125, "ounce", "ounces", /^(?:oz|ounces?)$/], ["weight", 453.59237, "pound", "pounds", /^(?:lbs?|pounds?)$/], ["weight", 6350.29318, "stone", "stone", /^stones?$/], ["weight", 907184.74, "ton", "tons", /^tons?$/],
  ["volume", 1, "milliliter", "milliliters", /^(?:ml|millilit(?:er|re)s?)$/], ["volume", 1000, "liter", "liters", /^(?:l|lit(?:er|re)s?)$/], ["volume", 4.92892159375, "teaspoon", "teaspoons", /^(?:tsp|teaspoons?)$/], ["volume", 14.78676478125, "tablespoon", "tablespoons", /^(?:tbsp|tablespoons?)$/], ["volume", 29.5735295625, "fluid ounce", "fluid ounces", /^(?:fl oz|fluid ounces?|oz|ounces?)$/], ["volume", 236.5882365, "cup", "cups", /^cups?$/], ["volume", 473.176473, "pint", "pints", /^pints?$/], ["volume", 946.352946, "quart", "quarts", /^quarts?$/], ["volume", 3785.411784, "gallon", "gallons", /^gallons?$/],
  ["time", 1, "second", "seconds", /^(?:secs?|seconds?)$/], ["time", 60, "minute", "minutes", /^(?:mins?|minutes?)$/], ["time", 3600, "hour", "hours", /^(?:hrs?|hours?)$/], ["time", 86400, "day", "days", /^days?$/], ["time", 604800, "week", "weeks", /^weeks?$/],
  ["speed", 1, "kilometer per hour", "kilometers per hour", /^(?:km\/?h|kph|kilomet(?:er|re)s? (?:per|an) hour)$/], ["speed", 1.609344, "mile per hour", "miles per hour", /^(?:mph|miles? (?:per|an) hour)$/],
  ["data", 1, "megabyte", "megabytes", /^(?:mb|megabytes?)$/], ["data", 1000, "gigabyte", "gigabytes", /^(?:gb|gigs?|gigabytes?)$/], ["data", 1e6, "terabyte", "terabytes", /^(?:tb|terabytes?)$/],
  ["heat", 1, "degree Celsius", "degrees Celsius", /^(?:(?:degrees? )?(?:c|celsius|centigrade))$/], ["heat", 2, "degree Fahrenheit", "degrees Fahrenheit", /^(?:(?:degrees? )?(?:f|fahrenheit))$/],
];
function convert(n: number, from: string, to: string): string | null {
  for (const a of UNITS) if (a[4].test(from)) for (const b of UNITS) if (b[0] === a[0] && b !== a && b[4].test(to)) {
    const v = a[0] === "heat" ? a[1] === 1 ? n * 1.8 + 32 : (n - 32) / 1.8 : n * a[1] / b[1], r = a[0] === "heat" ? { text: String(Math.round(v)), about: false } : out(v); return cap(`${out(n).text} ${n === 1 ? a[2] : a[3]} ${n === 1 ? "is" : a[0] === "heat" ? "is" : "are"} ${r.about ? "about " : ""}${r.text} ${r.text === "1" ? b[2] : b[3]}`);
  }
  return null;
}

/** `u`: lower case, without the full stop. Null: no sum, or one that is not certain. */
export function sums(u: string): string | null {
  if (!/\d|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|half|a|an)\b/.test(u) || u.length > 140) return null;
  const s = figures(u.replace(/(?:,)? (?:please|for me|again)$/, "")).replace(/(\d) ?%/g, "$1 percent").replace(/\s+/g, " ").replace(/^(?:what(?:'?s| is| are)|how much(?:'?s| is| are)|calculate|compute|work out|solve|tell me|can you (?:calculate|work out)|so)\s+/, "").replace(/\s+(?:equals?|is)$/, "").trim(), N = "(\\d+(?:\\.\\d+)?)", D = `\\$?${N}(?: dollars?| bucks| euros?| pounds?)?`; let m: RegExpMatchArray | null;
  if ((m = s.match(new RegExp(`^(?:the )?(?:tip (?:on|for) ${D} (?:at|with) ${N} percent|(?:a )?${N} percent tip (?:on|for|of) ${D})$`)))) { const bill = Number(m[1] ?? m[4]), p = Number(m[2] ?? m[3]), t = bill * p / 100; return `${money(t)}, so ${money(bill + t)} in all.`; }
  if ((m = s.match(new RegExp(`^(?:split|divide|share) ${D} (?:by|between|among|with|into|across|for) (\\d+)(?: people| ways| of us| friends| persons)?(?:,? (?:with|plus|and|including)(?: a)? ${N} percent tip)?$`)))) { const k = Number(m[2]), all = Number(m[1]) * (1 + Number(m[3] ?? 0) / 100); return k > 0 ? `${money(all / k)} each${m[3] ? `, from ${money(all)} with the tip` : ""}.` : null; }
  if ((m = s.match(new RegExp(`^${N} percent (?:of|from) ${D}$`)))) return `${cap(tell(Number(m[1]) * Number(m[2]) / 100))}`;
  if ((m = s.match(new RegExp(`^${N} percent off(?: of)? ${D}$`))) || (m = s.match(new RegExp(`^${D} (?:with )?${N} percent off$`)))) { const off = /^\d+(?:\.\d+)? percent/.test(s), p = Number(off ? m[1] : m[2]), v = Number(off ? m[2] : m[1]); return `${money(v * (1 - p / 100))}. You save ${money(v * p / 100)}.`; }
  if ((m = s.match(new RegExp(`^${D} (plus|minus|\\+|-|and) ${N} percent$`)))) return cap(tell(Number(m[1]) * (1 + (/minus|-/.test(m[2]!) ? -1 : 1) * Number(m[3]) / 100)));
  if ((m = s.match(new RegExp(`^(?:what )?percent(?:age)? of ${D} is ${D}$`)))) return Number(m[1]) ? cap(`${tell(Number(m[2]) / Number(m[1]) * 100)} percent`) : null; if ((m = s.match(new RegExp(`^${D} (?:is )?(?:what|which) percent(?:age)? of ${D}$`)))) return Number(m[2]) ? cap(`${tell(Number(m[1]) / Number(m[2]) * 100)} percent`) : null;
  const UNIT = "([a-z][a-z/' ]{0,28}?)"; if ((m = s.match(new RegExp(`^how many ${UNIT} (?:are )?(?:there )?(?:in|is|are|make|to) (?:(an?) |${N} ?)${UNIT}$`)))) return convert(m[2] ? 1 : Number(m[3]), m[4]!, m[1]!);
  if ((m = s.match(new RegExp(`^(?:convert )?${N} ?${UNIT} (?:in|to|into|as) ${UNIT}$`)))) return convert(Number(m[1]), m[2]!, m[3]!);
  // A bare number or a date is no sum: there has to be something to work out.
  if (!/\b(?:plus|minus|times|multiplied by|divided by|over|squared|cubed|root|power|take away|added to|less)\b|\d ?[-+*/x^×÷] ?\d/.test(s) || /^\d+[-/]\d+(?:[-/]\d+)?$/.test(s)) return null;
  const v = reckon(s.replace(/^the /, "")); return v == null ? null : cap(tell(v));
}
