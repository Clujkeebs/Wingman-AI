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

## Winglet Beta 2 and Quick Beta 1

CPU measurements using the compressed downloads, llama.cpp b10373 and four threads. Both models share the same grammar and limits. Time is median generation request time on this cloud host, with the model loaded, excluding app-only requests. No iPad timings yet.

| 105 regression cases | App rules right | Model plus checks right | Deferred | Wrong | Median |
|---|---:|---:|---:|---:|---:|
| First beta | 11 | 43 | 51 | 0 | 1.0 s |
| Task beta 2 | 11 | 56 | 38 | 0 | 1.1 s |
| Quick beta 1 | 11 | 44 | 50 | 0 | 0.3 s |

| 26 additional English work checks | App rules right | Model plus checks right | Deferred | Wrong |
|---|---:|---:|---:|---:|
| First beta | 9 | 6 | 10 | 1 |
| Task beta 2 | 9 | 12 | 5 | 0 |
| Quick beta 1 | 9 | 5 | 12 | 0 |

These are replays with revised app checks. Before reviewing failures Quick scored 53/48/4 on the original set and 12/12/2 on work. The task model was measured after the first fixes at 67/34/4 and 20/6/0 respectively. The checks now reject spurious volume changes, incomplete compound requests, missing event titles and ambiguous reminders. Simple time comparisons use arithmetic in the app. Zero wrong in a replay does not establish real-world safety. Right includes appropriate refusals and questions.

The task model passed four short code examples by pattern matching. No generated code was executed. All four original reasoning requests deferred, including an incorrect comparison that the confidence check caught. The app now handles one of those cases itself. Quick deferred all four coding prompts. Use a larger connected model for substantial work. The 26 checks were screened for training overlap, then used for debugging. Use new material to estimate generalization.

## New prompts after freezing the candidate

After pushing e464096, I wrote 24 more English prompts in transfer.json. No near overlaps with either training set were detected. These results are the first runs, with no changes to the models or app checks. Five prompts were handled by the app alone. The six restraint cases count as correct for a question or a handoff. The sample is small and written by the developer, and does not measure device operations.

| Model | Everyday | Tasks | Code | Reasoning | Restraint | Correct | Deferred | Wrong | Median model request |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Task beta 2 | 3/6 | 5/6 | 2/3 | 0/3 | 6/6 | 16 | 8 | 0 | 1.1 s |
| Quick beta 1 | 2/6 | 4/6 | 0/3 | 0/3 | 6/6 | 12 | 12 | 0 | 0.3 s |

For example, the task model suggested four boxes to pack 17 cups at four per box. The app rejected the answer on confidence. Neither model is reliable for open-ended reasoning. Timings are for these small requests on the same four-thread CPU, with no network or actual device action included.

    npx tsx tools/mini/bench.mjs --cases tools/mini/transfer.json --bin "$LLAMA" --model "$WINGLET/work.gguf" --out "$WINGLET/work-transfer.json" --show
    npx tsx tools/mini/bench.mjs --cases tools/mini/transfer.json --bin "$LLAMA" --model "$WINGLET/quick.gguf" --out "$WINGLET/quick-transfer.json" --show

## Local planning checks after build 86

The two downloaded models and confidence limits are unchanged. The app now works out simple time budgets, batch durations and container counts. It also recognizes additional ways to ask for arithmetic, the local time in another city, list contents and playback controls. These changes apply to both models.

| Check | Task beta 2 right / deferred / wrong | Quick beta 1 right / deferred / wrong |
|---|---:|---:|
| 105 original cases, replay | 67 / 38 / 0 | 55 / 50 / 0 |
| 26 work cases, replay | 21 / 5 / 0 | 14 / 12 / 0 |
| 24 transfer cases, replay after reviewing these examples | 22 / 2 / 0 | 18 / 6 / 0 |
| 18 planning cases, first run | 14 / 4 / 0 | 13 / 5 / 0 |
| 16 planning cases after removing two near matches | 12 / 4 / 0 | 12 / 4 / 0 |

The app handled eight of the eighteen planning requests before invoking either model. Five restraint prompts count an appropriate deferral as correct. The task training set had two near matches, p10 (checking off headphones, handled directly) and p13 (SQL). Quick had none at the benchmark threshold. Excluding both from both scores leaves seven app answers, five correct model decisions and four deferrals each. Both deferred the Python and JavaScript examples, the timed call and a multiplication word problem. These developer-written cases measure specific behavior and include variants of the patterns just added. They cannot establish general reasoning ability. No generated code or device actions ran.

The compressed files ran on two CPU threads, with the full tests sharing the host. To reproduce with llama.cpp b10373 and the released files, run from the project root.

    for model in work quick
    do
      npx tsx tools/mini/bench.mjs --cases tools/mini/planning-check.json --threads 2 --bin "$LLAMA" --model "$WINGLET/$model.gguf" --show
    done

## Small conversations and list ordering

The app can now handle simple ordering, comparison, counting, selecting an item from a numbered reply, and another pair of numbers after a comparison. The weights and thresholds are unchanged. Only a relevant recent exchange is considered for a follow-up. The benchmark supplies this history directly. History selection has separate unit tests.

| Requests | Task Beta 2 correct / deferred / wrong | Quick Beta 1 correct / deferred / wrong |
|---|---:|---:|
| context-check, before the list changes | 9 / 2 / 1 | 2 / 10 / 0 |
| context-check, replay after the changes | 10 / 2 / 0 | 6 / 6 / 0 |
| conversation-check, first run on new wording | 10 / 2 / 0 | 8 / 4 / 0 |

The task model repeated an unordered flower list as the answer. The app now sorts that kind of list directly. The new set exercises these features deliberately. Seven of the twelve new requests were handled entirely by local rules. On the five remaining requests the larger model provided three accepted answers, Quick just one. Both deferred a geography question and a bus capacity question. These are small app checks, unrelated to general model rankings. Device actions were evaluated as proposed steps. Speech, device permissions and performance on a real iPad are separate checks.

    for model in work quick
    do
      npx tsx tools/mini/bench.mjs --cases tools/mini/conversation-check.json --threads 1 --bin "$LLAMA" --model "$WINGLET/$model.gguf" --show
    done
