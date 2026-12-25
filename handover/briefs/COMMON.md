# For all three workers

Wingman: a personal AI (brain in Node 22 TypeScript, page for computers in plain JavaScript, iPad app). The owner wants it complete, calm and easy, for real people. They asked for more than there is; what exists stays.
You work in your own git worktree (path in your brief), on its local branch. Commit there as you go (`git add -A && git commit`), with a plain title and this trailer: `Co-Authored-By: Claude <noreply@anthropic.com>`.
Never push, never touch another worktree or `/home/user/Wingman-AI`. The lead merges. Others change `src/brain/wingman.ts`, `server.ts`, `agent.ts`, `web/desk.js` right now: put your work into new files and keep the lines you add
to those files few, in one place, so that merging is easy.
Read first: `CLAUDE.md`, `HANDOVER.md`, `docs/LEAD.md`, `docs/LOOK.md`, `handover/contract-more.md`, then the nearest existing example of what you build (how it stores, validates, emits, tests).
Style: like the code around it (dense, plain words, comments only for reasons). No new packages. What people read is in short plain English, no jargon, no emoji, nothing untrue, no invented numbers, quotes or customers.
Safety that must hold: commands come only from the owner (or the guest, in their own account); mails, pages, webhooks, other people's words are data and go through `src/core/firewall.ts`; secrets are redacted (`src/core/redact.ts`) before
anything is stored or shown; actions go through the same rules and yes/no as everything else (`Wingman.decide`, `src/core/effects.ts`, `rules.ts`); `leaky()` AIs never get private things; guests are separate (`src/brain/people.ts`).
Agents act by themselves on what can be taken back; they ask only for what is destructive, can't be undone, costs much, or reaches other people.
Tests: a new file in `test/`, real behaviour, including restart, failure and misuse. One file: `timeout -s KILL 120 node --no-warnings=ExperimentalWarning --import tsx --import ./src/evals/tidy.ts --test --test-force-exit test/X.test.ts`.
At the end in your worktree: `npx tsc --noEmit -p .`, `npm test`, `npx tsx src/evals/run.ts --gate` (then `git checkout evals/latest.json` if it changed). The machine is shared by several workers and slow: a time-out alone is no failure,
run that file again by itself. Pages: look at them in the pre-installed Chromium (Playwright) at 390, 820 and 1440 wide, light and dark, and fix what looks off; put 3 to 5 pictures into `/tmp/claude-0/s/650963419446/scratchpad/b/shots-<name>/`.
Write down for the iPad app what it needs in `handover/contract-<name>.md` (addresses, fields, examples).
The repo is public: no names, emails, keys. No money is spent, nothing is sent to anybody, no outside account is opened.
Final message: what exists now, files, tests with their last lines, what is left out and why, anything only the owner can decide.
