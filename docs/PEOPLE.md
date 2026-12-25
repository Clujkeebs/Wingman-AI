# Other people on the server

The owner can invite someone: Settings, People, a name, and a link that works once for two weeks. Until the first invitation is
made there is nothing to join. The link opens a page that connects the app; opening the page alone uses nothing up.

Each person gets a Wingman of their own (`brain/people.ts`), and the wall around it is the operating system's:

- **Its own process**, started with an empty environment. Only a short list of harmless variables is passed on, so the owner's
  plan sign-in, keys, tokens and linked accounts are not there to be found.
- **Its own system user** (20000 and up) and a folder only that user can open. At start the server closes its own files to
  every other user, so a guest's agent with a shell can read neither the owner's database nor another guest's.
- **Its own key inside.** The app holds one key, kept here only as a hash. The server swaps it for the inner key of that process,
  so neither works in the other's place.

What a guest brings is their own AI: a key from any service (docs/AIS.md), their ChatGPT sign-in, or a model on their device. The
owner's plan is never used for them. The spoken voice and speech recognition are shared, because one model in memory serves
everybody; what is said is not kept.

The owner sees names, when someone was last here, and can pause or remove them. There is no page that shows what is in a guest's
Wingman. Removing, or the guest's own "Delete my Wingman", deletes the folder.

Somebody with an account has a link for friends under Settings, Friends ([how it counts](SITE.md#friends)). It leads to the early access list and
lets nobody in by itself.

Limits: 25 people, eight awake at once; one who was away for three days sleeps until the next request. They share the server's
memory, disk and network, so this is for people the owner knows, not for the public.

`test/people.test.ts` starts real processes under real users and tries the ways in.
