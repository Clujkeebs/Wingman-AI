// "What are my agents doing?", "how is Scout doing?", "what are you doing?": known here already, so it is said at once and in plain words.
// Who waits for them comes first, then who works, then what is done, and the quiet ones only when nothing else is there to tell.
export interface Working { name: string; status: "idle" | "working" | "waiting" | "paused"; /** What it does this moment: "Comparing three stores". */ step?: string | null; /** What it asks, when it waits. */ asks?: string | null; last?: { who: string; text: string; ts: number } | null; unseen?: number; failed?: boolean; /** When it runs next, already in words. */ next?: string | null; /** When its pause ends, already in words. */ until?: string | null }

/** `null`: not a question of this kind. `who`: about that one only. */
export function doingWords(u: string, names: readonly string[]): { who?: string } | null {
  const s = u.replace(/[?,]/g, "").replace(/ (?:right now|now|at the moment|today|please|currently)$/, "").replace(/^(?:so|hey|and|okay|ok|tell me|can you tell me) /, "");
  if (/^(?:what(?:'?s| is| are)|how(?:'?s| is| are)|show me|open|check on|check|status of|any news from) (?:all )?(?:of )?(?:my|the|your) (?:agents?|bots?|helpers?|team)(?: (?:doing|up to|working on|at|status|running|coming along))*$|^(?:what(?:'?s| is) (?:everyone|everybody|the team)|who(?:'?s| is)) (?:doing what|working on what|working on|working|doing|up to|busy)$|^(?:which|what) agents (?:are|is|do i have)(?: (?:running|working|busy|active|on|there))?$|^(?:is|are) (?:anyone|anybody|any agents?|any of my agents?|my agents) (?:working|running|busy|done|finished|still working)$|^(?:is )?(?:anything|any of them|something) (?:still )?(?:running|going on|happening|being worked on)$|^what(?:'?s| is) (?:still |being )?(?:running|worked on|in progress)$|^(?:do|does) (?:anyone|any agents?|any of my agents?|my agents) need (?:me|anything|something)$/.test(s)) return {};
  if (!names.length) return null; const N = `(${names.map(n => n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).sort((a, b) => b.length - a.length).join("|")})`;
  const m = s.match(new RegExp(`^(?:(?:what|how)(?:'?s| is) (?:my |the )?${N}(?: agent)? (?:doing|up to|working on|at|coming along|getting on|going|busy with)|is (?:my |the )?${N}(?: agent)? (?:done|finished|still working|still running|working|running|ready|busy)(?: yet)?|(?:check on|status of) (?:my |the )?${N}(?: agent)?|did (?:my |the )?${N}(?: agent)? finish(?: yet)?|${N} (?:how(?:'?s| is) it (?:going|coming along)|how are you doing|what are you (?:doing|working on|up to)|are you (?:done|finished|still working)(?: yet)?|status|status update)|ask ${N} (?:how (?:it(?:'?s| is)|far (?:it|he|she) is|things are) ?(?:going|coming along)?|what (?:it|he|she)(?:'?s| is) (?:doing|working on|up to)|(?:if|whether) (?:it|he|she)(?:'?s| is) (?:done|finished)(?: yet)?))$`)), who = m && (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6]); return who ? { who } : null;
}

const first = (s: string, n = 150) => { const t = s.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "").replace(/[*_`#>|]+/g, "").replace(/\s+/g, " ").trim(), one = t.match(/^.{12,}?[.!?](?= |$)/)?.[0] ?? t; return one.length > n ? `${one.slice(0, n - 1).replace(/\s+\S*$/, "")}…` : one; };
const end = (s: string) => /[.!?…]["”’]?$/.test(s) ? s : `${s}.`, low = (s: string) => s[0]!.toLowerCase() + s.slice(1);
/** It says itself that it didn't get there. "Is done" in front of that would be wrong. */
export const fellShort = (said: string) => { const one = said.trim().match(/^[^\n]*?[.!?](?= |$)/)?.[0] ?? said; return /^\W*(?:sorry[,.]? )?(?:(?:so far |today |this time )?(?:i|we) (?:couldn['’]?t|could not|can['’]?t(?! (?:believe|wait|recommend|say enough|complain))|cannot|wasn['’]?t able to|was not able to|didn['’]?t manage)|(?:today|this|the)['’]?s? [^.]{0,40}(?:hasn['’]?t|has not|wasn['’]?t) been (?:sent|done|finished|made|posted|checked|published|delivered))\b/i.test(one) && !/[,;] (?:so|but|and) (?:i|it|instead)\b(?! (?:don['’]?t|do not|have no|can['’]?t|couldn['’]?t|still))/i.test(one); };
/** One of them in a sentence. */
export function tellOne(a: Working): string {
  if (a.status === "waiting") return a.asks ? `${a.name} waits for your answer: ${end(first(a.asks))}` : `${a.name} waits for your answer.`;
  if (a.status === "working") return a.step && /^[A-Z][a-z]*ing\b/.test(a.step) ? `${a.name} is ${end(low(first(a.step, 90)))}` : `${a.name} is working on it.`;
  if (a.status === "paused") return `${a.name} is paused${a.until ? ` until ${a.until}` : ""}.`; const next = a.next ? ` It runs again ${a.next}.` : "";
  if (a.failed && a.last) return `${a.name} stopped: ${end(first(a.last.text.replace(/^I stopped: /, "")))}${next}`;
  return a.last?.who === "agent" ? `${a.name} ${fellShort(a.last.text) ? "didn't get it all done" : "is done"}. ${end(first(a.last.text))}${next}` : `${a.name} has nothing to do right now.${next}`;
}
/** `mine`: what Wingman itself is on, in their words. */
export function tellDoing(all: Working[], mine: string[] = [], self = false): string {
  const out: string[] = []; if (mine.length) out.push(`I'm on ${mine.slice(0, 2).map(t => `“${first(t, 60)}”`).join(" and ")}.`); else if (self) out.push(all.some(a => /^(?:waiting|working)$/.test(a.status)) ? "I'm ready when you are." : "Nothing right now.");
  if (!all.length) return out.length && (self || mine.length) ? out.join(" ") : "You have no agents yet. Say what one should do, and it starts.";
  const kind = (f: (a: Working) => boolean) => all.filter(f), waits = kind(a => a.status === "waiting"), works = kind(a => a.status === "working"), news = kind(a => a.status === "idle" && !!a.unseen && a.last?.who === "agent"), quiet = all.filter(a => !waits.includes(a) && !works.includes(a) && !news.includes(a));
  const said = [...waits, ...works, ...news].slice(0, 5), more = waits.length + works.length + news.length - said.length; out.push(...said.map(tellOne)); if (more > 0) out.push(`And ${more} more.`);
  // Nobody has anything to tell: then it is enough to know that, and who comes back when.
  if (!said.length && !self) { const back = quiet.find(a => a.next && a.status === "idle"); out.push(quiet.length === 1 ? tellOne(quiet[0]!) : `${quiet.every(a => a.status === "paused") ? `All ${quiet.length} are paused` : `None of your ${quiet.length} agents is working right now`}.${back ? ` ${back.name} runs again ${back.next}.` : ""}`); } return out.join(" ");
}
