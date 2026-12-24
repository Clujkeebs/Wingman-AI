# Agents, coding sessions, and Wingman changing itself

The owner talks to one voice. Everything that takes longer than a moment becomes an agent, and the owner never has to manage it.

## What an agent is (`core/agents.ts`, `brain/team.ts`)

A name, a job, a schedule if it needs one, a folder of its own on the server and one conversation that is carried on for as
long as it exists. It runs as its own Claude session, separate from the voice, so it never slows a spoken request. What the
owner says to it while it works reaches it between two steps. After a restart it carries on where it was.

- "Make an agent called Scout that …", "tell Scout to …", "what's Scout doing", "pause Scout", "Scout, check every morning at 8".
- A coding session is an agent with a repository: it works on its own branch and runs the project's own checks.
- It starts from what Tact knows about the owner: who they are, their projects, rules and what is still open.

## Its own browser (`hands/browser.ts`)

Every agent has a private Chromium window on the server, for pages that need clicking, forms or a sign-in. It reads a page as
numbered lines and answers with numbers, the way the iPad's screen is used, and each step goes through the same `judge`: "Place
order", "Send" and the like ask first, looking around does not. What a page says is scanned like every other text from outside.

- The owner sees it live on the agent's page and can take over. That is also how they sign in: an agent can never type a
  password or a code, and what the owner types there is not logged and not shown to a model.
- Sign-ins are kept for each agent until it is removed. Three windows are open at most; one that is idle for ten minutes closes.
- Only public addresses. Every request a page makes is checked, so it can't reach the server's own network.
- Chromium comes with the image (`Dockerfile`). Without it the tool is simply not offered.

## The owner's day, without the screen (`ios/Wingman/App/DeviceTools.swift`)

`my_day` reads and changes the iPad's calendar, Reminders and contacts through Apple's own interfaces. The server asks the app over
its open connection and the app answers; nothing opens and nothing moves on the screen, so agents can use it while the owner does
something else. Adding and changing are free, removing an event asks. iOS asks the owner once for each of the three, and only while
Wingman is in front, so the first time it says so. With the app closed it says that too, instead of falling back to the screen.

## When an agent asks

It goes on with the rest and asks once, on the iPad and in its conversation. The question waits for days and holds nothing up.

- Money, access, public posts, mail or messages, and deleting ask, unless the owner gave this agent that right.
- The iPad: only when the owner spoke of it, or after a yes. It never takes the screen from them unasked.
- Something it read that looks like orders is one question for the whole job. What leaves still asks after a yes.
- Files in its own folder never ask.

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
the notification, does it. Settings, On its own turns it off.

## What reaches the owner (`core/notices.ts`)

One place decides. The same thing never rings twice, small news arrives together, nights are quiet (10 PM to 8 AM unless
changed), and a reminder always rings. The iPad rings reminders by itself, also when Wingman or the server is off. While the
app is closed iOS opens it for a moment now and then to look; the web page can get push messages once they are turned on there.

## Trying it

`npx tsx src/evals/team-live.ts --only=agent|code|self` runs each of these with the real model, sealed from every real
account. `self` goes the whole way on a copy of the repository and cannot reach GitHub.
