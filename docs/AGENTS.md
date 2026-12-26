# Agents, coding sessions, and Wingman changing itself

The owner talks to one voice. Everything that takes longer than a moment becomes an agent, and the owner never has to manage it.

"What are my agents doing?", "how is Scout doing?", "does anyone need me?": answered at once, who waits for you first, with each one live under
it (`src/core/doing.ts`).

"Stop Scout", "pause it until Monday", "have Scout run every weekday at 7", "run Scout tomorrow at 9", "rename Scout to Price Hawk",
"mute Scout", "delete Scout", "what did Scout find?": done at once and without a model (`src/core/steer.ts`, `src/brain/crew.ts`). "It" is
the agent the last answer was about. On an agent's own page the name is left out. Pausing, hours, names, quiet and deleting can be undone for
a day; what a deleted agent knew and where it was signed in is erased only then, or as soon as a new one takes its name. Nothing that is
said about an agent is ever done on the screen.

## What an agent is (`core/agents.ts`, `brain/team.ts`)

A name, a job, a schedule if it needs one, a folder of its own on the server and one conversation that is carried on for as
long as it exists. It runs as its own Claude session, separate from the voice, so it never slows a spoken request. What the
owner says to it while it works reaches it between two steps. After a restart it carries on where it was.

- "Make an agent called Scout that …", "tell Scout to …", "what's Scout doing", "pause Scout", "Scout, check every morning at 8".
- A coding session is an agent with a repository: it works on its own branch and runs the project's own checks.
- It starts from what Tact knows about the owner: who they are, their projects, rules and what is still open.

## A system user for each (`brain/apart.ts`)

On a server that runs as root, which the Docker image does, every agent of the owner works as a system user of its own, 10001
and up. It owns its folder, with its home in `.home`, and can read nothing else of the owner's: not the database, sign-ins or
backups, not another agent's folder, not what the server was started with. `test/apart.test.ts` and `test/apart-keys.test.ts` try all of that with the real
Claude Code. Git commands of the server in such a folder run as the agent too, since a repository can bring programs along.

- It can't install system packages. `npm i -g`, `pip install` and `playwright install` go into places of its own.
- Its home holds its conversations and sign-ins, so git ignores it and `publish_site` leaves it out. What goes online is read with
  the agent's own rights, and so is everything else Wingman does in its folder: a link in there leads nowhere it can't go itself.
- GitHub: no agent is started with the owner's sign-in. One with a repository reaches that repository through a small server on
  this machine (`GitRelay`), which adds the sign-in and lets a push through only to the agent's own branch. `gh` is not signed in;
  pull requests and checks go through the GitHub connection, and so does putting a file straight into a repository, which asks.
- What pays for it stays here too, the plan's sign-in and every key (docs/AIS.md).
- Wingman's own coding session is the exception: it stays with Wingman's user, and its commits go through `ship.ts`.
- When the disk or the machine can't do this, the agent does not run. It says why, and so do the log and the audit
  (`agent.refused`). `WINGMAN_AGENT_USERS=off` is the only way to run agents without it, as Wingman's own user.
- Files from before, or from a time with it off, become the agent's at its next start, and its conversation goes on.
- Tests use system users of their own (30001 and up), because Wingman runs them on the server where the real ones live.

## Its own browser (`hands/browser.ts`)

Every agent has a private Chromium window on the server, for pages that need clicking, forms or a sign-in. It reads a page as
numbered lines and answers with numbers, the way the iPad's screen is used, and each step goes through the same `judge`: "Place
order", "Send" and the like ask first, looking around does not. What a page says is scanned like every other text from outside.

- The owner sees it live on the agent's page and can take over. That is also how they sign in: an agent can never type a
  password or a code, and what the owner types there is not logged and not shown to a model: such a field reads "(filled)".
- What a button does is judged at the moment it is pressed, by every name it has: the words on it, its label, and for an icon what
  the page's code calls it. Return counts as the button of the form around the cursor, a choice in a list as a button too.
- A yes to a card is for that site and exactly what the card said. Another amount asks again.
- Sign-ins are kept for each agent until it is removed. Three windows are open at most; one that nobody uses for ten minutes closes,
  those of agents at work or waiting last. When the agent waits for the owner, its page stays on the card and opens again on a tap.
- Only public addresses. The browser goes out through `hands/gate.ts`, which looks up each name itself and connects to exactly the
  address it checked. So no redirect, frame, socket or changing name leads into the server's own network.
- It can take a picture of a page, whole or as it stands, to judge how it looks. The picture is saved in its folder, to hand over.
  Not where the owner typed something, and not of pages on their iPad.
- Chromium comes with the image (`Dockerfile`). Without it only the pages on the iPad are left, and the tool says so.

## Pages on the iPad (`hands/pad.ts`, `ios/Wingman/App/Pages.swift`)

Some sites turn a server away, and most know nobody there. So the app has pages of its own: web views that stand behind its window, up to
four, each kept fifteen minutes after its last use. `browser` with `on: "ipad"` uses them for an agent, and Wingman itself has only these.

- They are read by the same scripts as the browser on the server and pass the same gate: buying, sending and deleting ask. The scripts
  run in a world of their own, apart from the page's code. `tools/pad-scripts.ts` writes them down for `PagesTests.swift`, which runs
  them on Apple's engine.
- `sign_in` puts the page in front of the owner, who signs in on the real site. Nothing reads the page meanwhile. For Wingman it opens
  at once, because they are talking with it; an agent's waits in the agent's room. "I’m signed in" tells whoever waited to go on.
- The app tells the server the names of the sites, nothing else. Settings, Apps and accounts lists them and signs out of each.
- Only addresses on the internet, checked by the server and again by the app. A page gets no camera, no microphone and no download.
- What the owner types in a page themselves is marked there (`EAR`) and never read. While their cursor is in it, nothing else uses it.
- The sheet names the site that answered, not the one that was asked for, and only a page with https can ask for a sign-in.
- A yes is for what they saw. After it the button is looked at again, and an amount has to be the same. Return in a field that is not a
  search counts as sending. "Yes, and don't ask again" holds for one agent, one kind of thing and one site (`agent:free:<id>`).
- A step is over when the next page is there. If that takes too long the answer says that it was done and must not be repeated. Without
  an answer it says that it may have been done.
- Each page belongs to the device it was opened on, and opens where the owner is signed in on that site.
- Is Wingman closed on the iPad, the agent says what waits, and starts again when it is open (`padWaits`).
- Not known yet: how long iPadOS keeps such a page running while another app is in front. Google refuses its own sign-in in there.

## The owner's day, without the screen (`ios/Wingman/App/DeviceTools.swift`)

`my_day` reads and changes the iPad's calendar, Reminders and contacts through Apple's own interfaces. The server asks the app over
its open connection and the app answers; nothing opens and nothing moves on the screen, so agents can use it while the owner does
something else. Adding and changing are free, removing an event asks. iOS asks the owner once for each of the three, and only while
Wingman is in front, so the first time it says so. With the app closed it says that too, instead of falling back to the screen.

## What is around the owner (`core/around.ts`, `brain/around.ts`, `ios/Wingman/App/Around.swift`)

"What's the weather tomorrow", "do I need an umbrella", "where's the nearest post office" and "how much battery do I have" are answered
from facts, without a model and without the screen. The app tells the town and a position rounded to one digit, searches Apple's map,
and reads its battery and storage. The forecast comes from api.weather.gov in the US and api.met.no elsewhere, which hear the rounded
position only. `around` is the same for a model. What was shown last stays at hand for a quarter of an hour, for "call them".

## When an agent asks

It goes on with the rest and asks once, on the iPad and in its conversation. The question waits for days and holds nothing up.

- Money, access, public posts, mail or messages, and deleting ask, unless the owner gave this agent that right.
- The iPad: only when the owner spoke of it, or after a yes. It never takes the screen from them unasked.
- Something it read that looks like orders is one question for the whole job. What leaves still asks after a yes, in the browser too:
  long addresses, addresses with a query on another site, and typing into a page.
- Files in its own folder never ask.
- A picture can't be read for orders. After it saw one, also its own, an agent's work in its folder goes on without an alarm, and what
  reaches others asks each time: mail and posts even where they are allowed for good, commands and programs that use the network, long addresses.
- A question is in words: who gets it, how much, every part of a command. The exact command stands under it and is never read aloud.
  Looking something up with a command does not ask (`sendsOut` in `core/effects.ts`).
- An agent that got there another way takes its question back. When it cannot go on, it asks one short thing.
- Nothing is made up. A missing fact is left out or stands as a [blank], and a page with the usual stand-ins does not go online.

## Wingman changing itself (`brain/ship.ts`)

"The app isn't working well like this" starts a session on Wingman's own repository, with what was really said, what ran, how
long it took and what came back. The session only commits. Outside it, Wingman:

1. puts the commits on top of what is live now;
2. refuses anything that looks like a key;
3. asks for a yes when the change touches what protects the owner, or when the session read something suspicious;
4. runs the install, the type check, all tests and the eval gate in a fresh copy;
5. puts it live, says so, and keeps the version before: "undo that change".

A failed check goes back to the session, three times at most. An app change is released once its build is green and then
shows up on the iPad as an update. It needs GitHub connected; until then the change waits and says so.

## Looking ahead (`lookAhead` in `brain/wingman.ts`)

Twice a day it checks what is open and what happened, prepares what helps, and offers at most two things. A yes, spoken or on
the notification, does it. Settings, What it may do alone turns it off. It is off until they turn it on: nothing shows up that nobody
asked for.

## What reaches the owner (`core/notices.ts`)

One place decides. The same thing never rings twice, small news arrives together, nights are quiet (10 PM to 8 AM unless
changed) for someone who sleeps, not for someone who asked for something a moment ago, and a reminder always rings. The iPad rings reminders by itself, also when Wingman or the server is off. While the
app is closed iOS opens it for a moment now and then to look; the web page can get push messages once they are turned on there.

## Trying it

`npx tsx src/evals/team-live.ts --only=agent|code|self` runs each of these with the real model, sealed from every real
account. `self` goes the whole way on a copy of the repository and cannot reach GitHub.

## One sentence is enough

"Make an agent that…", said or typed on the page for a new one, becomes an agent in about two seconds: a small model writes down its
name, its job, what to do right now and, when it repeats, the time (`src/brain/hire.ts`). It starts in the same moment, also when it
only repeats, so that there is something to see. When no model answers it starts with the sentence as it is. `POST /v1/agents/make`.
Under the answer stands who took it on, live.

## Launch a product

Open an agent’s details in Wingman Web. Choose **Lock in on something** and **Launch an app**. Describe the audience, first useful feature and distribution limits. On iPad ask the agent directly, for example “Build and launch a seed tracker for gardeners. Use the launch plan, keep going through testing and prepare the posts and outreach for review.”

The checklist covers the brief, working version, tests, launch page and SEO, article and social posts, ad experiment, outreach and follow-up, and a review of the results. It starts with 24 rounds and a two-day deadline unless you set different limits. A goal can finish early or stop if it stalls. Each launch milestone needs a recorded result. An agent can use a colleague for an independent job while it continues its own work.

* **Use my rules** keeps existing permissions. A goal gives no new account access or permission to spend.
* **Review actions** asks again for consequential tool actions by that agent during that goal, including ones covered by standing send permissions. Other agents keep their own rules.
* A draft is still a draft. Publication, ads, outreach and calendar invitations need connected services and the appropriate permissions. Check receipts and results before counting a launch as live.

## Wake an agent

In Routines, **On new email** and **After a teammate** fill in editable examples. Save only the task you want. Examples include “When an email from team@example.org arrives, prepare a reply” and “When Scout finishes, check the launch page against the brief.” Switch off a routine to stop future wake-ups. Routines are independent of a goal and stay until you change them.

A connected server checks eligible inbox threads about every three minutes while a mail rule is active. This is polling, with limits on recent threads and categories. The newest message per thread is considered. Any new email and exact sender filters need no AI classifier. An address is a filter, never proof of identity. Message contents are external data. Suspicious messages go to the owner. More general requests use the classifier. A rule pauses after 20 firings in one UTC day.

Completion rules run on a successful final answer. Intermediate rounds, questions, errors and unfinished goals do not start downstream agents. A repeating chain cannot be configured to wake itself through another agent.
