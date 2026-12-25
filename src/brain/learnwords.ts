// The words of learning.ts: what a tap means for the next time, and which part of Wingman a request belonged to.
import type { Why } from "../core/signals.js";

/** One rule for each tap. It stands in front of every later run of whoever it was said to, and can be taken away like every other rule. */
export const RULE: Record<Why, string> = {
  long: "Keep it short: the result first, in one or two sentences. More only when they ask.",
  wrong: "Check a fact at its source before you state it, and say so when you aren’t sure.",
  undone: "Never say that something is done before you have looked at it and seen that it is.",
  other: "Read what they asked once more before you answer, and do exactly that. When it can mean two things, say which one you took.",
  slow: "Be quick: do lookups at the same time, leave out what they didn’t ask for, and stop when you have what they need.",
};
/** What they hear after a tap. */
export const TELLS: Record<Why, string> = { long: "Noted. Shorter from now on.", wrong: "Noted. It checks facts first from now on.", undone: "Noted. It looks whether it’s really done from now on.", other: "Noted. It reads what you asked twice from now on.", slow: "Noted. It leaves out what you didn’t ask for from now on." };
/** The same tap as a sentence of theirs, for doing it again. */
export const SAID: Record<Why, string> = { long: "That’s too long. Make it shorter.", wrong: "That’s wrong.", undone: "You didn’t do it. Do it now.", other: "That’s not what I asked for.", slow: "That took too long." };

const AREAS: Record<string, string> = { screen: "screen", direct: "screen", replay: "screen", flow: "screen", remind: "reminders", rings: "reminders", clock: "reminders", day: "reminders", amend: "reminders", music: "music", dial: "music", voice: "music", desk: "computer", door: "computer", team: "agents", crew: "agents", hire: "agents", autopilot: "agents", "project-day": "agents" };
export const areaOf = (lane: string): string => AREAS[lane] ?? "answers";
export const agentsArea = (agent: number): string => `agent:${agent}`;
/** Ends that say nothing about how Wingman works: they stopped it, something isn't connected, a plan is used up, a device is off. */
export const OUTSIDE = /\bstopped\b|cancel|moved on|you said no|needs your ok|connect(?:ed)?\b|\bsign(?:ed)?[ -]in|in settings|set up|can.t be reached|not reachable|isn.t (?:there|on|running|answering)|not running|offline|is away|asleep|no (?:ai|internet)\b|limit (?:was|is)|used up|busy or capped|out of steps$|cut off|new conversation|something private|restarted/i;
