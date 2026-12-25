# One lead, many at work

How the owner talks to one Wingman while agents work behind it. This says what is built, what is not, and why. File names point to the code.

## In short

You talk to Wingman. Wingman answers at once, does small things itself and hands bigger ones to agents. Agents run beside each other, each with
its own computer, list, notes and tables. What you write while they work never stops them, unless it has to. One board shows who does what.

## 1. Who does what

| Part | Job | Where |
|---|---|---|
| Router | Knows in milliseconds, without an AI, what many requests are ("stop Scout", "next song", "what did everybody do") | `src/core/router.ts` |
| Lead (Wingman) | Talks to you, keeps the thread, answers, makes and steers agents | `src/brain/wingman.ts`, `agent.ts` |
| Desk | Decides what your message means for a busy agent: answer, wait, or go in now | `weigh` in `src/brain/board.ts` |
| Sharpener | Puts dictated words in order before an agent reads them, and may never change a fact | `src/brain/sharpen.ts`, `keepsFacts` in `src/core/gauge.ts` |
| Gauge and Auto | How big is it, how hard should it think, which AI does it | `src/core/gauge.ts`, `src/brain/auto.ts` |
| Agents | Do the work: research, mail, shopping, code | `src/brain/team.ts` |
| Groups | Agents hand work to each other and ask each other | `src/brain/groups.ts` |
| Run log | What every run was asked, how it ended, what it cost, written by code and not by the agent | `src/core/runs.ts` |
| Tact | Memory across all your AIs: rules, lessons, open asks, skills | `src/brain/core.ts` |

A coding chat is no way around this: a coding session is an agent like the others, with the same queue, board, questions and stop.

## 2. The way of a message

1. You say something. The router takes it when it is clear. Otherwise the lead reads it.
2. For an agent that is idle: the message is stored, the gauge sizes it, the sharpener puts it in order when it is long and rushed.
3. The agent starts with four things in front of it: where it stands (time, last runs, its list, usage), Tact's rules and skills for this kind of work, your
   words, and the same in order. Where the two differ, your words count.
4. It works. Its steps go to the board. Questions and yes/no asks go to you once, on every device, and it goes on with the rest meanwhile.
5. It ends. Code writes down how. You hear the result in at most three sentences.

What the sharpener may not do is checked in code and not left to its good will: every number, link, address, name, quote and "not" has to come
through, no number may be added, and "maybe" may not become "must". Otherwise it is thrown away. "What it was told" is in the message's menu.

## 3. What is stored

| Table | Holds |
|---|---|
| `agents` | name, job, kind, state, its AI, its conversation |
| `agent_msgs` | who said what, `taken` (has it read it), `told` (the words in order) |
| `queue` | jobs: queued, running, done, failed, cancelled, with attempts |
| `agent_runs` | each run: why, asked, start, end, outcome, steps, failures, tokens, put right by you |
| `agent_items` | its own list: what, how it knows it is done, proof |
| `agent_tables`, `agent_rows` | data it keeps |
| `asks` | open yes/no questions, and what they are about |
| `groups`, `group_msgs`, `group_turns` | threads of several agents, whose turn it is |
| kv `agent:goal:<id>` | what it is locked in on, round, limit, how it ended |

States on the board: blocked, running, queued, failed, done, paused, idle.

## 4. What you see

- **The talk** with Wingman in the middle. The board beside it on a wide screen, one tap away on a small one.
- **The board**, one row each: what it is on, the step right now, how many parts are done, what blocks it, what comes next, the newest files. Blocked first, idle folded away. Looking reads the log and never touches an agent.
- **An agent's page**: its talk, what it is locked in on, its list, routines, notes, tables, apps, its browser live, how it has been doing.

## 5. Interruptions

| You write | What happens |
|---|---|
| "How far are you?" | Answered from the board at once. The agent never notices |
| "When you're done, also find a case" | Waits, marked "reads this when it's done with that". Take it back or send it in now |
| "No, the blue one", "stop", "not eBay" | Goes in between two steps |
| "Scout, stop" | Ends the run. It can go on later: its conversation, files, list and notes stay |

If the server restarts, a running agent carries on where it was. When an AI is used up in the middle, Auto lets another one go on. Four agents
run at the same time by default (`WINGMAN_PARALLEL`), the rest wait their turn.

## 6. Proactive, without noise

- A question or a blocker rings. A result shows once. Rounds of a locked-in agent and talk between two agents don't ring at all.
- An offer has to quote words the agent really read in that run, else code refuses it. Two a day at most.
- Agents decide small things and say what they assumed. They ask only what nobody else can answer.
- Notices you leave unread four times in a row stop ringing for that agent.

## 7. Payments

**Don't build a payment system now.** Two different things hide behind the word:

1. **An agent pays for you in a shop.** Yes, as a small, strict path: a card stays in the iPad's Keychain, each payment shows shop and amount and asks for
   your face, the number goes into that one page and is stored nowhere else. States: asked, approved or refused, paid, receipt kept. Money is asked about
   every time and can't be allowed for good.
2. **People pay you for Wingman.** Later, with Stripe's own page and invoices, so no card number ever touches this server.

Milestones, escrow and invoices between people are a business of their own, with licences and duties. Only if you decide to be a marketplace.

## 8. What is open

- Built and live: router, lead, agents, groups, run log, goals, tables, desk, sharpener, gauge, Auto, usage, board (data). Being built: the board and the rest on the iPad and in the web app, logins, cards, hosting with accounts.
- The desk decides by rules. A sentence it doesn't know waits, which is the safe side: nothing is lost, and "Tell it now" is one tap.
- The sharpener costs one short AI call for long messages, and none for short ones.
- Everything runs on one server. That is right for one person and a handful of guests. For thousands of people the queue and the agents' computers have to move to machines of their own.
- Decisions that are yours: whether strangers get their own server or a place on yours (that changes the privacy policy and the cost), and when it costs money.
