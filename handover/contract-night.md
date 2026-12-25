# Tonight on iPad

Use the signed-in account. All paths are under `/v1/night`. Dates are Unix milliseconds except ISO strings inside device arguments.

GET the base for on, hours, share, starts, ends, items, offers, computers, usage and last. POST `{"what":"Compare three desks","agent":"scout"}` to add, omitting agent to choose automatically. DELETE `/:id` to remove. POST `/start`, `/end`, or `/up` on foreground activity. POST `/settings` with `{"from":"23:00","to":"07:00","share":50}`. Computer wake permission is separate, e.g. `{"awake":{"door":1,"on":true}}`.

GET `/report` for say, done, waits, missed, usage and devices. POST decisions to `/v1/confirm` with id and ok. A wait without an id needs a reply in chat. POST `/report/:id/seen` after presenting it.

## Short background work

Only advertise capabilities with permission. GET `/device?device=ipad&can=day,todo,event&secs=30`. Each piece has id, do, args, secs and until. Skip expired work. For a write, look up args.mark in EventKit first and save that URL with the entry to prevent duplicates. Model sorting and file downloads are optional. See PIECES and BACK in `src/core/night.ts` for the exact schemas.

POST `/device` with `{"device":"ipad","done":[{"id":1,"ok":true,"value":{"id":"local-id","new":true}}]}`. If time expires, use ok false and left true. Schedule another opportunity using again. iPadOS decides whether the app runs.
