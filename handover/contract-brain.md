# What the brain sends (being built at the same time; use exactly these shapes)

All under the usual sign-in. Old fields stay as they are.

GET /v1/home  -> now also `groups: Group[]` (same as GET /v1/groups)
GET /v1/agents (and in home) -> each agent also has
  bird: { shape, kin }            // names from web/flock.js. Always there. Wingman's own session (own: true) has the wings mark instead.
GET /v1/agents/:slug -> agentView + messages + cards, and also
  routines: [{ id: "m1"|"t12"|"w3", title, when: "Every weekday at 8:00", task, on, next: ms|null, last: ms|null, kind: "time"|"event", schedule: "weekdays 08:00"|null }]
  notes: [{ id: number, text, from: "You said it" | "It noticed" | "From an email from Dana" ..., at: ms, until: ms|null }]
  apps: [{ id: "gmail", name: "Gmail", use: "all"|"read"|"off" }]     // only apps that are connected; empty when none
PATCH /v1/agents/:slug also takes  bird: {shape, kin}   and   apps: { gmail: "read" }
POST /v1/agents/:slug/copy -> the new agent's view (same job, look and notes, no history)
POST   /v1/agents/:slug/routines        { say: "check prices every Monday at 9" }  -> { routine } or 400 { error: plain words }   (one sentence; the brain reads the time)
PATCH  /v1/agents/:slug/routines/:id    { on?: bool, title?, task?, schedule? } -> { routine }
POST   /v1/agents/:slug/routines/:id/run -> { ok: true }
DELETE /v1/agents/:slug/routines/:id    -> { ok: true }
POST   /v1/agents/:slug/notes           { text } -> { note }
PATCH  /v1/agents/:slug/notes/:id       { text } -> { note }
DELETE /v1/agents/:slug/notes/:id       -> { ok: true }

Group = { slug, name, about, answers: "lead"|"all"|"named", lead: slug|null, members: [slug], status: "idle"|"working"|"waiting",
          step: "Rivet: Reading the page"|null, last: { who: "owner"|"agent"|"note", agent: slug|null, text, ts }|null, unseen: number, at: ms }
GET    /v1/groups -> Group[]
POST   /v1/groups                { name, members: [slug], about?, answers?, lead?, say? } -> Group    (2 to 8 members; 400 { error })
GET    /v1/groups/:slug?n=60  -> Group & { messages: [{ id, ts, who: "owner"|"agent"|"note", agent: slug|null, text, to: [slug | "you"] }], asks: ["a12"] }
         // asks: ids of open questions of its members that belong to this group; the same ids as in home.approvals
PATCH  /v1/groups/:slug          { name?, about?, members?, answers?, lead? } -> Group
DELETE /v1/groups/:slug          -> { ok: true }     // the agents stay
POST   /v1/groups/:slug/say      { text } -> { ok: true }
POST   /v1/groups/:slug/seen     -> { ok: true }
POST   /v1/groups/:slug/stop     -> { ok: true }     // everybody in it stops what they do for it
The live stream sends { type: "groups" } when something there changed, as { type: "agents" } for agents.

In a group's texts, @Name (a member's name, may have spaces) and @you are mentions: show them tinted (the agent's colour, @you in the accent).
Who answers: lead = one of them leads and hands out the work; all = everybody answers; named = only who is named with @.

New card kind under an answer: { kind: "crew", title?, rows: [{ slug, did: string, needs: string|null }] }   // the morning table: who did what, what needs you
