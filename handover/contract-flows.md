# Automations on iPad

Use the signed-in account and JSON under `/v1/flows`. Show errors from `error`.

- GET the base for `flows` and older `others`. GET `/templates`, `/parts` and `/stats` for choices and totals.
- POST `/make` with `{"text":"Every Monday at 9 remind me to plan the week"}` or `/template` with `{"id":"…","with":{}}`. Both return a proposal. POST `/check` with `{"spec":…}` and present `says`, `lines` and **all** of `reach` before saving. POST `/test` with a spec or id and optional sample `start`.
- POST the base to save after confirmation. Example payload follows.

```json
{"spec":{"title":"Ready","on":{"kind":"hand"},"steps":[{"do":"tell","text":"Ready for the week"}]},"on":true}
```

- GET `/:id` for spec, reach, address, log, versions and manual inputs. Keep address and secret out of logs. POST `/:id` with `on` or a replacement `spec`. POST `/:id/run` with `{"input":{}}`. POST `/:id/restore` with `{"n":1}` or `/:id/renew` to rotate webhook credentials.
- GET `/runs/:run` for steps. POST `/runs/:run/stop` or `/runs/:run/retry`. DELETE `/:id` and undo via POST `/:id/back`.
