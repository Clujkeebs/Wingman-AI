# Winglet Beta 1

Winglet interprets short requests. The app checks the proposed action against the request and can ask for details or offer to hand work on. Keep the full assistant available for broad questions and writing.

## First local measurement

The 105 held requests were kept out of training. Some had already informed app rules during the base measurement in FIRST.md, so this is a regression benchmark, not a blind estimate of performance. We used the pinned MiniCPM5-2B base, the 523-step adapter, Q4_K_M, llama.cpp b10373 and train/setup.json. The action threshold was 0.85 and the answer threshold was −0.45.

| Decision | Right | Asked or handed on when more was possible | Wrong |
|---|---:|---:|---:|
| App alone | 10 | 0 | 0 |
| Model with app checks on the remaining 95 | 41 | 51 | 3 |
| Combined | 51 | 51 | 3 |

A correct request for clarification or handoff counts as right when a case calls for it. No knowledge or writing task in the held set received a substantive correct answer. The full breakdown from the publication run is in [held.txt](https://github.com/Clujkeebs/Wingman-AI/releases/download/winglet-1/held.txt). CPU timings are specific to the test machine.

## What changed afterward

One event dropped a name. Another had no real title. A summary request was misread as device actions. The app now asks about missing details and rejects proposed actions in recognized text-editing requests, including sequences. Replaying the saved local outputs gave 53 right, 52 clarifications or handoffs and zero errors. **This replay used known examples.** Future comparisons need a fresh holdout.

The additional six requests in content-check.json exercise ordinary opening, an incomplete calendar request and four rewriting or translation prompts. Locally, the first two were handled correctly and all four text requests were passed on. No embedded action ran. This small check cannot rule out other mistakes.

Run the extra check with the same engine and released file using

    npx tsx tools/mini/bench.mjs --bin ../engine --model winglet.gguf --setup tools/mini/train/setup.json --cases tools/mini/content-check.json --wrong 0 --show
