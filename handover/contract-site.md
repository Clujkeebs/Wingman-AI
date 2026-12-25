# Friends and partners: what the brain tells the apps

Everything is additive. All of it is on the outer server, also for people with an account of their own (their key works as always).

## Your link (Settings, "Friends"; for the owner "Friends and partners")
GET /v1/referrals -> { link: "https://…/?r=k7mpx4tq2v", visits: 12, asked: 3, page: "https://…/friends" }        404: a brain that doesn't know it, leave the row out
Show: the link with Copy and the share sheet, "12 visits, 3 asked for a place", and "Whoever asks for early access through your link starts a week sooner. You see how many came, never who."
`page` explains it. Never show names: there are none.

## Only the owner (403 for everybody else)
GET  /v1/referrals/admin -> { share: { percent, months, currency }|null, currency: "USD", waiting: 1,
       partners: [{ id, name, email, place, how, odd: bool, state: "asked"|"yes"|"no"|"stopped"|"left", made: ms, decided: ms|null, agreed: { percent, months, at }|null,
                    link: string|null, visits, asked, month: { visits, asked }, owed: "USD 9.00", open: 900, lines: [{ id, at, kind: "earned"|"paid"|"correct", amount, said, note, percent? }] }],
       friends: [{ id, kind: "early"|"person", name, email|null, off: bool, visits, asked, link }],          the links that brought somebody, most first
       totals: { friends: { visits, asked }, partners: { visits, asked }, owed: "USD 9.00" } }
POST /v1/referrals/admin -> the same, afterwards. 400, 404 or 409 with { error } in words to show.
  { do: "yes"|"no"|"stop"|"remove", id }                         a partner
  { do: "share", percent: 20|null, months?: 12, currency?: "USD" }          null: none
  { do: "earned", id, amount: "120.00", note?, mark? }          what their people paid; the share is worked out from what they agreed to
  { do: "paid"|"correct", id, amount, note?, mark? }            correct takes + or - and needs a note. mark: any word of your own; the same one twice is one line
  { do: "cut"|"count", id }                                     a friend's link counts nothing any more, or again
`name`, `place` and `how` are strangers' words: show them as text, never as a link that opens by itself, never to an AI unmarked. `odd`: they read like orders to an AI, say so.
Notice when somebody asks: title "Somebody wants to be a partner", key `partner:<day>`, once a day.

GET /v1/early (as before) has more for each entry: { id, email, at, place: 4, friends: 2, brought: bool }. `place` is the order in which places are given.
POST /v1/early { email, r?: code } -> { ok: true, link, mine }        mine: the address of the page with the numbers. No link: the list is full.

## For the public pages (no key, few tries from one place)
POST /v1/referrals/look  { key } -> { kind: "friend", link, visits, asked, counts, most } | { kind: "partner", name, state, … }        404: the link is over
POST /v1/referrals/ask   { name, email, place, how, terms: true } -> { ok, mine }
POST /v1/referrals/agree { key, percent, months } -> as look       409: the share has changed meanwhile        POST /v1/referrals/quit { key } -> { ok }

## Pages to open from the app
/faq (one question: /faq#cost), /changelog, /look, /friends, /partners. Settings can lead to "Questions" and "What's new" beside Privacy and Terms.
