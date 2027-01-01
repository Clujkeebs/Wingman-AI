/** Read-only advice. These records never become tools, scopes, or permission grants. */
export const methods = ["auto", "off", "review", "debug", "test", "build", "ideate", "research", "organize", "draft", "compare", "summarize"] as const;
export type Method = typeof methods[number];
type Key = Exclude<Method, "auto" | "off">;
const guides: Record<Key, { title: string; cue: RegExp; detail: string }> = {
  review: {
    title: "Read-only review", cue: /\b(code review|pull request|(?:review|audit) (?:the |this )?(?:diff|code|patch|changes)|read.only review)\b/i,
    detail: "Use read-only inspection. Leave files unchanged. Tie each finding to a file, a trigger, its impact and a way to verify it. Distinguish observed failures from risks."
  },
  debug: {
    title: "Debug a failure", cue: /\b(debug|fix (?:the |this |a )?(?:bug|crash|failure|regression)|broken build|reproduce (?:the |this )?(?:bug|crash))\b/i,
    detail: "Record a failing input or test first. Trace its cause. If edits are in scope, make the smallest reversible change. Compare the same check before and after and name checks you could not run."
  },
  test: {
    title: "Test behavior", cue: /\b(regression tests?|unit tests?|integration tests?|test coverage|test plan)\b/i,
    detail: "Identify an observable outcome. Cover success, rejection and interrupted retry with synthetic data. Separate simulated behavior from results on a device."
  },
  build: {
    title: "Implement a change", cue: /\b(implement|refactor|build (?:the |an? )?(?:app|prototype|feature))\b/i,
    detail: "Inspect project instructions and existing changes. Isolate the smallest useful slice, check real entry points, and report the diff and test outcomes. Keep deployment separate."
  },
  ideate: {
    title: "Develop ideas", cue: /\b(ideate|brainstorm|reinvent|generate ideas|new ideas|design alternatives)\b/i,
    detail: "Compare genuinely different options against the owner's constraints. Pick one, produce a usable artifact or a testable experiment, then revise it using evidence. Never invent participants, results or elapsed work."
  },
  research: {
    title: "Check sources", cue: /\b(research|fact.check|verify (?:the )?sources|cite sources)\b/i,
    detail: "Check primary sources where available. Link each material claim to a source actually read and record its date. Mark conflicts, missing access and unresolved claims."
  },
  organize: {
    title: "Break down work", cue: /\b(project plan|task list|organize (?:the |my )?tasks|prioritize|milestones|backlog)\b/i,
    detail: "Order tasks by dependencies. Attach an observable acceptance check to each, keep unknown owners and dates open and identify the next unblocked task."
  },
  draft: {
    title: "Write a draft", cue: /\b(draft (?:an? |the )?(?:email|reply|letter|message)|rewrite|rephrase)\b/i,
    detail: "Prepare an unsent draft. Check names, prices, quantities, dates, time zones, negations and exclusions against the source. Mark missing facts."
  },
  compare: {
    title: "Compare options", cue: /\b(compare|pros and cons|trade.offs|rank options)\b/i,
    detail: "Use the same criteria for each option. Show evidence and unknowns, the strongest objection to the recommendation, and what could change the decision."
  },
  summarize: {
    title: "Summarize material", cue: /\b(summari[sz]e|key takeaways|meeting notes)\b/i,
    detail: "Use only the supplied material. Separate decisions, open questions and responsibilities. Preserve qualifiers and attribution and flag missing material."
  }
};
export const missionSkills = methods.slice(2).map(id => {
  const { title, detail } = guides[id as Key];
  return { id, title, detail };
});

const requestedWork = /^(?:review|audit|inspect|look over|do (?:an?|the|this)|fix|diagnose|investigate|find|check|cover|prepare|plan|write|give|make|add|create|design|run|build|generate|suggest|come up with|propose|what (?:are|new)|rank|sort|organi[sz]e|turn|outline|list|break down|pick|weigh|lay out|show|pull|extract)\b/;

/** Resolve once for the mission. Ambiguous tasks can always continue without advice. */
export function chooseMethod(what: string, method: Method = "auto"): Key | undefined {
  if (method === "off") return;
  if (method !== "auto") return method;
  // A reported phrase or an object of a different operation isn't a request
  // for that skill. Mask examples for selection only, never for execution.
  const text = what.toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
  if (/\b(don't|do not|never|avoid|no skill|ignore|cancel|stop|no longer|not|didn't)\b/.test(text)) return;
  const body = text.replace(/“[^”]*”|"[^"]*"|\x60[^\x60]*\x60|(?:^|\s)'[^']*'(?=\s|[.,!?;:]|$)/g," … ")
    .replace(/^(?:(?:can|could|would|will) you |i (?:want|need) you to |i (?:need|want|would like) (?:an? )?|i'd like (?:you to |an? )?)/,"")
    .replace(/^please[, ]+/,"").replace(/^help me /,"");
  const matches = (Object.keys(guides) as Key[]).filter(key => guides[key].cue.test(body));
  const key = matches[0];
  if (!key || matches.length !== 1) return;
  const phrase = guides[key].cue.exec(body)!;
  if (phrase.index === 0) {
    return /^(?:\?| (?:is|are|was|were|means?|sounds?)\b)/.test(body.slice(phrase[0].length)) ? undefined : key;
  }
  // For example, "prepare a test plan" implies testing. "Send the
  // test plan" and "where's the test plan?" provide no such evidence.
  return requestedWork.test(body) ? key : undefined;
}

export function skillAdvice(id: unknown): string {
  const selected = missionSkills.find(s => s.id === id);
  return selected ? " Mission skill (" + selected.title + "). " + selected.detail +
    " This method grants no permission. Follow the current request and permission checks." : "";
}
