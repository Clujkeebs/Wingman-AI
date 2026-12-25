// Which bird an agent is: its shape from what it does, its colour from what nobody else has. The drawings are in web/flock.js.
export const SHAPES = ["pip", "owl", "duck", "flamingo", "toucan", "penguin", "pelican", "cockatoo", "kiwi", "woodpecker"] as const;
export const KINS = ["cobalt", "tangerine", "raspberry", "leaf", "violet", "sun", "lagoon", "brick"] as const;
export interface Bird { shape: string; kin: string }
export const isBird = (b: any): b is Bird => !!b && SHAPES.includes(b.shape) && KINS.includes(b.kin);
const FITS: [string, RegExp][] = [["pelican", /\b(?:e?mails?|inbox|repl(?:y|ies)|messages?|post(?:age|al)?|parcels?|deliver\w*|newsletter)\b/], ["flamingo", /\b(?:trips?|travel\w*|flights?|hotels?|holidays?|vacation|restaurants?|events?|social|instagram|tiktok)\b/],
  ["owl", /\b(?:research\w*|stud(?:y|ies)|learn\w*|read(?:s|ing)?|school|class|law|science|facts?|check\w*|review\w*)\b/], ["kiwi", /\b(?:pric\w+|deals?|cheap\w*|find\w*|search\w*|look(?:s|ing)? for|listings?|apartments?|jobs?|watch\w*|track\w*)\b/],
  ["toucan", /\b(?:writ\w+|drafts?|blog|captions?|content|ads?|copy|script\w*|story|stories)\b/], ["cockatoo", /\b(?:news|headlines?|tells? me|alerts?|what's new|scores?|weather)\b/], ["penguin", /\b(?:plan\w*|calendar|schedul\w*|invoices?|money|books?|budget|tax(?:es)?|receipts?|account\w*)\b/], ["duck", /\b(?:shop|store|orders?|sell\w*|sales?|customers?|buyers?|stock|inventory)\b/]];
export function birdFor(name: string, job: string, code: boolean, taken: Bird[]): Bird {
  // Its name says more than its job, and the first thing in the job more than the last.
  const n = name.toLowerCase(), j = job.toLowerCase(), first = FITS.map(([s, r]) => ({ s, at: n.search(r) >= 0 ? -1 : j.search(r), hit: r.test(n) || r.test(j) })).filter(x => x.hit).sort((a, b) => a.at - b.at)[0]?.s;
  const sum = [...name].reduce((x, c) => x + c.codePointAt(0)!, 0), shape = code ? "woodpecker" : first ?? ["pip", "duck", "penguin", "cockatoo", "owl"][sum % 5]!, used = new Map<string, number>(); for (const t of taken) used.set(t.kin, (used.get(t.kin) ?? 0) + 1);
  // Two of the same shape never have the same colour while there is another one.
  const kin = [...KINS].map((k, i) => ({ k, n: (used.get(k) ?? 0) * 10 + (taken.some(t => t.shape === shape && t.kin === k) ? 100 : 0) + (i - sum % KINS.length + KINS.length) % KINS.length / 10 })).sort((a, b) => a.n - b.n)[0]!.k; return { shape, kin };
}
