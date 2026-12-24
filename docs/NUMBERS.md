# Measured numbers

**These are regression checks, not proof Wingman works.** The local eval drives a fake iPad runner and an
oracle model. It catches routing, firewall and overhead regressions only. Whether Wingman actually works is
judged by the live acceptance tests against the deployed brain (`test/live.test.ts`).

## Spoken requests on a simulated iPad, with the real models (24 December 2026)

`npx tsx src/evals/converse.ts` talks to whole pretend apps and checks what the iPad shows afterwards, never what Wingman says.
Device time is what the owner's iPad measured, added on; model time is real. The held-out sets were written by someone who had
not seen the code. Before the rewrite the everyday set passed 28 of 64, with p90 at 27.2 s.

| Set | Passed | Needless questions | Missed questions | p50 | p90 |
|---|---|---|---|---|---|
| Everyday | 64 / 64 | 0 | 0 | 3.0 s | 6.6 s |
| Held out | 115 / 115 | 0 | 0 | 3.4 s | 8.2 s |
| Held out, second set | 66 / 68 (63 / 68 at first contact) | 0 | 0 | 4.4 s | 8.8 s |

## Agents and self-improvement, with the real model

`npx tsx src/evals/team-live.ts`: an agent made by voice answers in about 8 s, is asked and corrected while it runs, and sets
its own schedule. A small coding session with 13 tests takes about 35 s. One spoken complaint about timers became a general
fix with its own tests, went through every check in a fresh copy and was put live on a copy of the repository in 6 minutes.

## Overhead, without a model

From `npx tsx src/evals/run.ts` (2026-12-18, `evals/latest.json`, baseline in `evals/baseline.json`).
The local run uses a fake iCTRL runner and an oracle model, so it measures Wingman's own overhead, not network
or model time.

| Metric | Value |
|---|---|
| Eval pass rate | 250 / 250 (100%); first run before fixes: 220 / 228 (96.5%) |
| Flow dictation cleanup | 14 / 14 cases; about 3 ms per dictation, no model |
| Instant lane, time to "got it" | p50 0.27 ms, p95 0.42 ms (120 requests) |
| Instant lane, direct task done | p50 3.0 ms, p95 5.4 ms |
| Screen task done (oracle) | p50 19 ms |
| Tokens per screen task | 376 (256 prompt tokens per turn; 1015 before the oracle fix) |
| Replayed task, model turns | 0 |
| Quick-answer context | 814 tokens |

Suites: router 56/56, flow dictation 14/14, firewall 23/23, redaction 8/8, rules 9/9, memory recall@3 10/10, instant lane
120/120, screen tasks 9/9, context budget 1/1.

The live figures are recorded on the brain and shown in the app (`GET /v1/numbers`): every task stores
`ack_ms`, `done_ms` and tokens. Run `npx tsx src/evals/run.ts --live` with keys set to measure the real
models. The nightly job keeps a change only if it passes `--gate`: the pass rate must not drop, ack p95 may
not rise more than 10% (or 5 ms), and tokens per task may not rise more than 10%.
