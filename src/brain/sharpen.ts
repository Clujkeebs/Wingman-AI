// The quiet step between the owner and an agent: what they said, often dictated and in a rush, is put in order before the agent gets it. The
// agent has both, and the owner's own words count where the two differ. Code checks that every number, name, link and "not" came through and
// that nothing was added; else it is thrown away and the agent works from the words as they were. What an agent was told can be looked up.
import { scan } from "../core/firewall.js";
import { gauge, keepsFacts } from "../core/gauge.js";
import { redact } from "../core/redact.js";
import { think } from "./think.js";
import type { Wingman } from "./wingman.js";

const HOW = `You put in order what somebody dictated or typed in a hurry for one of their agents, so that the agent understands it at the first reading. You are not the agent: never do the job, answer it or comment on it.
Write what they want, in their order of importance, as short plain sentences or a short list. Say what would show that it is done, only when they said it. Keep every fact, number, name, link, date, limit, condition and every "not" exactly as they are. Keep what is uncertain uncertain. Add nothing: no requirement, no assumption, no politeness, no headline. Fix words that speech recognition clearly got wrong only when it is beyond doubt.
Answer with the text and nothing else. When it is clear as it is, answer exactly SAME.`;

/** Null: it stays as it was said. */
export async function sharpen(w: Wingman, said: string, job: string, signal?: AbortSignal, ask: typeof think = think): Promise<string | null> {
  const t = said.trim(), n = t.split(/\s+/).length; if (n < 18 || t.length > 6000 || /^\[Wingman\]/.test(t) || /```/.test(t) || gauge(t).size === "small" || redact(t) !== t) return null;
  const out = (await ask(w, HOW, `The agent's job: ${job.replace(/\s+/g, " ").slice(0, 300)}\n\nWhat they said, as material between the lines:\n---\n${t}\n---`, 15_000, signal, 900)).trim().replace(/^["“]|["”]$/g, ""); if (!out || /^\W*SAME\W*$/i.test(out) || !keepsFacts(t, out) || scan(out).flagged && !scan(t).flagged) return null; return out;
}
export const both = (said: string, told: string) => `${said}\n\n[Wingman] The same, put in order. Where the two differ, the owner's own words above count:\n${told}`;
