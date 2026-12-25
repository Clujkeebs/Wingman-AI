# Automations
A real automation layer. Today: `src/brain/whens.ts` ("when this happens, do that": mail, meeting, small app, agent done), `src/brain/routines.ts` and `src/core/jobs.ts`/`schedule.ts` (cron), `src/core/recipes.ts`, `flow.ts`. Read them; build on them; what people
have set up there keeps working and shows up in the same list.
Build `src/core/flows.ts` (types, checks, the engine; no brain in it, easy to test) and `src/brain/flows.ts` (triggers, actions, addresses), plus the page `web/flows.js` ("Automations").
- Starts (`on`): schedule (cron or words), webhook (own address with a mark that can't be guessed and can be renewed, optional signature check, limits, body is data), mail that fits, calendar entry about to start, a file added or changed (their files; a
  folder of an agent), number in a small app, agent done, another automation done, app event (keep the list short and real), by hand (button, voice, page, API).
- Steps: `ask` (one quick AI answer into a variable), `agent` (a named agent does a job, the flow waits for what it says), `mail` (a DRAFT, always; sending is its own setting and asks), `doc` (make or change a file or note), `call` (an API: https, public hosts only,
  reuse the reach guard; keys by name from the secrets, never shown), `copy` (clean text on their clipboard/copy surface), `code` (a script or terminal command in an agent's fenced-off workspace, see `apart.ts`), `table`, `tell`, `set`, `if`/`else`, `each` (bounded),
  `wait`, `approve` (they say yes or no; it waits, with an end), `run` (another automation; no circles).
- Variables `{{start.subject}}`, `{{name.text}}`, `{{set.x}}` with a few plain filters; conditions in a small safe language (look at `formula` in `minis.ts`); no eval. Everything from outside stays marked as data all the way into prompts, addresses and commands: nothing from
  outside may become a command line, a host or a recipient without a yes.
- Each step: tries again (times, growing pauses), time limit, what happens when it fails (stop, go on, tell me). Each automation: at most so many runs a day, one at a time or several, permissions (what it may reach) shown in words and checked by code.
- Stored runs with every step's start, end, result (cut, redacted), tries, why it stopped. After a restart a run goes on where it was, and a step that already changed something is not done twice (a key per run and step; the same webhook delivery or mail starts one run only).
- Versions: every change is a new one, a run says which it used, any one can be brought back. Test run: goes through everything with sample data and says what WOULD happen, changing nothing.
- When one keeps failing it is paused after some failures and they are told once, with what to do. Numbers for watching: runs, failures, time, next one, waiting for a yes.
- Made by talking: a tool for the AI (make, change, show, test, turn on/off, run, explain why it failed) that turns a sentence into a checked automation and reads it back in one sentence. By hand on the page: from a template or empty, steps as a simple list, test button, runs with
  their steps, versions. 10 templates that are useful on day one (morning overview, mails that need an answer as drafts, before a meeting, new file into a short version, web form into a table and a draft, watch a page or price, weekly round-up of what agents did, invoice due, backup of a table, an agent is done and another checks it).
- `docs/AUTOMATIONS.md`: short, with examples that work as written.
