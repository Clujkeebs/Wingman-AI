# First measurement of the base, 25 December 2026

## The number
MiniCPM5-2B Q4_K_M as it comes, not trained, on the app's engine (b10373), one first prompt (`system-first.txt`) and `grammar.gbnf`, scored with `first()` and `plan()` from `src/core/mini.ts`.
Every second case of each kind of the `tune` half: 60 cases, of which code alone answers 12 and the model 48. At most 200 pieces per answer (the app allows 700).

| limit for the action word | model right | honest | wrong | with code: right / honest / wrong |
|---|---|---|---|---|
| none or 0.5 | 28 | 12 | 8 | 40 / 12 / 8 |
| 0.6 | 27 | 16 | 5 | 39 / 16 / 5 |
| 0.7 | 26 | 18 | 4 | 38 / 18 / 4 |
| 0.8 or 0.9 | 26 | 20 | 2 | 38 / 20 / 2 |

The limits were tried on the same 48 answers, so this shows that the measure works, not that 0.8 is the right number.
Speed on the crowded machine (load 12 to 15, 3 threads): 26 read and 2.7 written per second. It says nothing about an iPad.

**Not measured in this comparison:** Qwen3.5-2B (the load never went under 5), Ternary-Bonsai-2-4B, Qwen3.5-4B, LFM2.5-2.6B, Bonsai-2-9B, and the whole `held` half.
So there is no measured statement that MiniCPM5 is better than the others. What speaks for it is the plain Llama structure, the licence and the engine.
Two samples, a second look and the limit for `say` (invented answers) are not measured either. The bench has `--second` and `--say` for them; `--second` was never run.

## The 8 wrong ones
- Only the first half of two things done: 2 ("set a timer for 8 minutes and play some jazz" set the timer; the German one turned the volume down)
- Wrong neighbour: 4 (`todos` for a calendar question, `todo` for a timer, `events` for alarms in German, `alarms` for "set an alarm")
- A second alarm instead of a change: 1 ("make it 7 instead")
- A false fact: 1 ("which planet has the most mass": "Earth.", action 0.91, calm -0.74). No limit on the action word stops this one.

Of the 12 honest ones, one copied an example out of the prompt ("Feed the cat", "tomorrow at 5"); `plan()` stopped it. The trained model should get a prompt without examples.

## Engine
- `minicpm5.gguf` loads on b10373. Both sentences with the grammar gave the same words as b13712; the free answer about the sky began the same and then went another way, both sensible. No new engine is needed.
- Ternary Bonsai: b10373 loads it and writes nonsense without a warning. b11556 is right.
- xcframework of b11556: 64,549,666 bytes, sha256 d7b4cf441bd8958c7ffbb5a6ef82a3302cfd8a5d330f2ed081ecf69b6e2a0f41, slices `ios-arm64` and `macos-arm64_x86_64`. No simulator. b13712 has the same two.
- **Taken back:** do not name tokens (`<[id]>`) in the grammar. The same token is then refused everywhere else in letters (seen on b13712), and MiniCPM5 wrote garbage. With the grammar in letters it is clean. `grammar.gbnf` is in letters.

## Cases
210, 105 `tune` and 105 `held`. 20 `held` cases were replaced (two of them twice) because a sentence in the training pool (42,574 recorded and 1,547 written) shared over 70 % of its words. 8 of the 20 were close to a sentence in `train` of `set.json` itself. Now 0 of 105 do, against the pool and against `set.json` (train and dev).
27 of the 105 `tune` cases are still that close to the pool. After training, `tune` is therefore too kind; a limit chosen on it needs a look at `held` or `dev`.
Check again after every change of the training set: `npx tsx tools/mini/bench.mjs --split held --against <set.json>` (exit code 1 when there are any).

## Where `first()` and `plan()` are still wrong, given a perfect answer
All perfect answers on `tune` go through. These came from checking `held` by hand, so please fix the kind, not the sentence. I then replace these cases, or `held` measures the repair.
1. **Wrong:** waking at a bare hour inside `steps` is set for the evening. The rule for the morning works only for one thing alone.
2. **Wrong:** an evening meal at a bare hour from 8 on becomes the morning (Spanish "cena ... a las nueve" is 09:00).
3. Needless: "were out of ..." (dictated "we're") counts as a question.
4. Needless: a span like "2 to 4" for an entry, and a time dictated as "6 50 am".
5. Needless: Spanish past tense against the infinitive ("pagué" and "pagar" share only three letters).
6. Needless: `open` with "bluetooth" alone, and Apple's camera in French.
7. Needless: a sum told as a story ("8 hours a night ... in a week"); `sums()` can't read it.

## Licences
MiniCPM5-2B, Ternary Bonsai 2 and Qwen3.5 (as unsloth packs it): Apache 2.0 by their pages. LFM2.5: its own licence, no commercial use from 10 million dollars of revenue a year, so a yardstick only.
Base file: openbmb/MiniCPM5-2B-GGUF at 8ad02b786ab81e33d465e1c80562640c55ab2877, MiniCPM5-2B-Q4_K_M.gguf, 1,561,318,368 bytes, sha256 ec2d5801640099e97d8d7e8003ad4d81f336e757811f03a26173dddf386602fd.
