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

## Build 93 comparison

Build 93 uses the existing Quick Beta 1 and Winglet Beta 2 downloads. The new command checks ship in the app. They preserve named lists, handle more Spanish commands for the display and sound, and calculate trips from matching units. In the first two runs of the 24 new field cases, all three models turned up the brightness in response to a request to lower it. The app now handles that request directly. The initial field scores were 11 right for Quick, 12 for the experimental blend and 19 for Winglet. Each had two wrong decisions.

The table below uses fresh inference after the changes, on commit 2404cc4, with llama.cpp b10373, Q4_K_M, four CPU threads and the shipped confidence limits. Each entry counts correct decisions, additional handoffs or clarification requests, and wrong decisions, in that order. A handoff that the prompt requires counts as correct. The totals include rules that answer before the model runs. These are regression tests. Some prompts informed rules, some are similar to training exercises and several suites check related skills. They do not measure general coding ability or prove real actions succeeded.

| Suite | Quick Beta 1 | Experimental Quick | Winglet Beta 2 |
|---|---:|---:|---:|
| Held, 105 | 55 / 50 / 0 | 58 / 47 / 0 | 67 / 38 / 0 |
| Work, 26 | 14 / 12 / 0 | 14 / 12 / 0 | 21 / 5 / 0 |
| Planning, 18 | 13 / 5 / 0 | 13 / 5 / 0 | 14 / 4 / 0 |
| Conversation, 12 | 8 / 4 / 0 | 8 / 4 / 0 | 10 / 2 / 0 |
| Context, 12 | 6 / 6 / 0 | 6 / 6 / 0 | 10 / 2 / 0 |
| Transfer, 24 | 18 / 6 / 0 | 18 / 6 / 0 | 22 / 2 / 0 |
| Everyday, 16 | 9 / 7 / 0 | 9 / 7 / 0 | 12 / 4 / 0 |
| Field, 24 | 16 / 8 / 0 | 16 / 8 / 0 | 22 / 2 / 0 |
| **Total, 237** | **139 / 98 / 0** | **142 / 95 / 0** | **178 / 59 / 0** |

The median measured generation request on the held suite took 0.4 seconds for each Quick model and 1.0 second for Winglet. This is a loaded cloud CPU measurement. iPad startup, microphone, network and speech time are outside that measurement. Seven field prompts now run entirely in app code. Both Quick models deferred all four field coding prompts.

### Training decision

Both runs started from the published Quick adapter and Qwen3-0.6B, with the original development partition, seed 3, two CPU threads and adapters from layer 10. The first used work.py with 420 rehearsal examples plus 414 new ones, learning rate 0.00008, 127 updates, best sampled development loss 0.1415 at step 127. It made four mistakes in the held suite. The second used 1,260 rehearsal examples plus the same 414 exercises, learning rate 0.00003 and 252 updates. Its best sampled loss was 0.1334 at step 128. It made three mistakes on held and one on work, including a destructive list operation in a code answer. The first conversion used FP16 before quantization and the second used BF16.

For the experimental column, interpolate each corresponding adapter tensor in float32 with torch.lerp using weight 0.25 from the first run and 0.75 from the published Quick adapter. Save to float16, keep the original scaling of 2, merge, convert to BF16 and quantize to Q4_K_M. The measured file has SHA-256 57f62efd2e2025356d60a3df1266ede2a75e15fc079421c31947dd5f79999605. Its three extra successes all came from the familiar held suite. Keep the public weights until a broader gain is confirmed on unseen requests.

Each release workflow runs held and work, then regression.sh and check-scores.sh. The last check requires all 265 scores including the 28 spoken transcripts, zero wrong decisions and at least the published correct count on every suite. Use a new output directory for each model. Run these commands from the repository root with MODEL set to a GGUF, FAMILY set to quick or work, and OUT set to the report directory.

    mkdir -p "$OUT"
    npx tsx tools/mini/bench.mjs --threads 4 --bin "$LLAMA" --model "$MODEL" --split held --out "$OUT/held.json" > "$OUT/held.txt"
    npx tsx tools/mini/bench.mjs --threads 4 --bin "$LLAMA" --model "$MODEL" --cases tools/mini/work-check.json --out "$OUT/work.json" > "$OUT/work.txt"
    bash tools/mini/regression.sh "$LLAMA" "$MODEL" "$OUT/regression" 4
    bash tools/mini/check-scores.sh "$FAMILY" "$OUT"

## Build 94 and spoken commands

A new 28-case set covers retractions, missing words, unsupported claims about live data, tasks and quantities. Both published GGUFs tried to act after a cancellation and turned an unfinished reminder into a task named “To”. Quick also invented a missing title. The first run had four wrong decisions for Quick and three for Winglet. The app now checks for these problems before model dispatch and again before acting. It also handles more read-only list requests and spoken quantities.

The following fresh results use the released files with two CPU threads and the updated app rules. The weights have not changed. These are regression tests on transcripts that informed the fixes. They measure neither microphone accuracy nor performance on unseen tasks. An appropriate refusal or question counts as correct on restraint cases.

| Suite | Quick correct / deferred / wrong | Winglet correct / deferred / wrong |
|---|---:|---:|
| Previous eight suites | 140 / 97 / 0 | 179 / 58 / 0 |
| Spoken transcripts | 27 / 1 / 0 | 28 / 0 / 0 |
| Total | 167 / 98 / 0 | 207 / 58 / 0 |

Quick deferred the clipboard request with a spoken number. The release checks now require the ninth suite and reject any wrong decisions.

## Build 95 experiments

Two model targets remain. Quick prioritizes short everyday requests and latency. Winglet prioritizes multi-step work, coding and reasoning. Haiku and Sonnet are comparison targets. There is no evidence here of equivalent performance.

On the iPad, supported device commands go through the app first. With both files ready, Winglet Auto routes short independent questions to Quick and more involved requests or follow-ups to Winglet. Manual picks take priority. Recognized writing requests go through a separate text-only decoder. Generated text has no path back to the tool executor.

The nine command suites on the released Quick file with the new rules gave 173 correct, 92 deferred and no wrong decisions, compared with 167, 98 and zero on 94. This measures the app and model together. The additional correct decisions come from the app rules.

### Reproducing the text experiments

Use the same base files and training environment as the action runs. With a training split from the existing data generator, run the following from the repository root.

```sh
python tools/mini/train/drafts.py set.json quick short.json
python tools/mini/train/drafts.py set.json work long.json
python tools/mini/train/train.py quick-base short.json quick-out --from 10 --resume tools/mini/train/quick.safetensors --lr 0.00008 --threads 2 --every 16 --epochs 2
python tools/mini/train/train.py base long.json work-out --from 12 --resume tools/mini/train/tasks.safetensors --lr 0.00005 --threads 2 --every 16 --epochs 2
python tools/mini/generation.py --bin engine --model released.gguf --out live.json
python tools/mini/generation.py --bin engine --model candidate.gguf --out trial.json
```

Use the publication workflow to merge each adapter into its own base and quantize locally before scoring. Keep trials out of the release pins until both action and writing regressions have been reviewed. The synthetic data emphasizes producing a draft immediately, preserving constraints, simple arithmetic and short functions. No private chats, contacts or mail are included.

The 16 generation probes test raw text with a 180-token budget and the writing prompt. They are separate from the nine command suites. Use `--prompts` to export them, and `--score replies.json` for an ordered array of objects with request and response strings. The same checks apply to every model. They test specific constraints, can miss acceptable alternatives and can accept poor prose. Read the responses too. The code checks parse syntax without executing model output. These cases are too few to establish general parity or device speed.

### Measured on December 27, 2026

We ran two 48-step CPU training experiments, one per tier. The lowest sampled development loss occurred at step 32 for Quick and step 16 for Winglet. We merged each selected adapter, quantized to Q4_K_M and ran each file through both test paths. Neither passed the action gate. Both installed models stay at their original hashes.

| Model | Correct decisions | Deferred | Wrong | Editing / 4 | Drafts / 4 | Reasoning / 4 | Coding / 4 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Quick, published | 173 | 92 | 0 | 2 | 2 | 0 | 2 |
| Quick, trial | 172 | 89 | 4 | 2 | 3 | 0 | 3 |
| Winglet, published | 210 | 55 | 0 | 2 | 3 | 4 | 3 |
| Winglet, trial | 203 | 62 | 0 | 3 | 3 | 4 | 4 |

The Quick trial confused reminders and alarms with calendar events, misread a volume and music request, and shortened a task name before marking it complete. It also lost a translation. The Winglet trial improved at writing a polite request, drafting a reply and naming a function. It lost points on a camera request that was phrased as a statement, and still omitted the day from an office closure. Its action scores fell on context, transfer, held and field cases. A sensible next experiment is to keep writing adapters isolated from action inference.

Release workflows check the new action minimum for each suite with zero wrong decisions, plus a minimum for each writing category. Inspect the generated responses in the measurement artifact for individual regressions. Scores on this small fixed sample do not measure general reasoning ability or compare the models to commercial assistants.
