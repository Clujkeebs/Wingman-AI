// What is said to let a computer of theirs in, or to sign it out (brain/doors.ts). Six digits alone count only while a page shows some.
const DIGIT: Record<string, string> = { zero: "0", oh: "0", o: "0", one: "1", two: "2", to: "2", too: "2", three: "3", four: "4", for: "4", five: "5", six: "6", seven: "7", eight: "8", ate: "8", nine: "9" };
const PCS = "computers?|macs?|macbooks?|pcs?|laptops?|desktops?|chromebooks?|browsers?|windows(?: (?:computer|pc|laptop|machine))?", PC = `(?:${PCS})`;
export type DoorAsk = { do: "open"; code: string } | { do: "how" } | { do: "list" } | { do: "close" };
/** "Connect my computer, 482 913". `asked`: a page shows digits right now, so the digits alone are enough. */
export function doorWords(said: string, asked: boolean): DoorAsk | null {
  const u = said.toLowerCase().replace(/[’]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
  if (new RegExp(`^(?:can you |please )?(?:sign|log) (?:out (?:of )?)?(?:my |the |all (?:of )?my |all |every )?(?:other )?${PC}(?: out)?(?: please)?$|^(?:disconnect|unlink|sign out) (?:my |the |all (?:of )?my |all )?(?:other )?${PC}$|^(?:sign|log) me out (?:of|on|from) (?:my |the |all (?:of )?my |all )?(?:other )?${PC}$`).test(u) && /\bout\b|disconnect|unlink/.test(u)) return { do: "close" };
  if (new RegExp(`^(?:which|what) ${PC} (?:are|is) (?:signed in|logged in|connected)$|^(?:is|are) (?:my |any )?${PC} (?:signed in|connected)$`).test(u)) return { do: "list" };
  const about = new RegExp(`\\b${PC}\\b`).test(u) || /\bcode\b/.test(u), start = /\b(?:connect|sign in|log in|sign|link|add|pair|set up|use|let)\b/.test(u);
  // The digits as they are written down: "482 913", "482913", "four eight two nine one three".
  const tail = u.replace(new RegExp(`^(?:(?:please|can you|connect|sign in|log in|sign|link|add|pair|let|in|on|to|with|my|the|new|this|other|it|is|it's|says|shows|here|here's|code|number|and|${PCS}|wingman)(?= |$) ?)+`), ""), code = tail.split(" ").map(w => /^\d+$/.test(w) ? w : DIGIT[w] ?? "x").join("");
  if (/^\d{6}$/.test(code) && (asked || about && start)) return { do: "open", code };
  if (new RegExp(`^(?:can (?:you|i) |how (?:do|can) (?:i|you) |i want to |let me )?(?:connect|sign in|link|add|pair|use|set up|open) (?:(?:you|wingman|this|it) (?:on|with|to) )?(?:my |a |the |another )?(?:other |second |new |windows )?${PC}(?: too| as well)?$`).test(u)) return { do: "how" };
  return null;
}
