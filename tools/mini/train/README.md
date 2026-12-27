# How Winglet is made

Winglet Beta 2 adds a second training pass to Beta 1. The original adapter is kept for reproduction. The release workflow merges tasks.safetensors. It runs on the iPad or iPhone itself, costs nothing and works without the internet.
For action requests it proposes a structured command, an answer or a handoff. For writing, build 95 can ask either model for text with the action decoder disabled. See [the experiments](../RESULTS.md) for the separate tests.
The app checks every order against the owner's own words before anything happens (`src/core/mini.ts`).

**Base:** [MiniCPM5-2B](https://huggingface.co/openbmb/MiniCPM5-2B) by OpenBMB, Apache 2.0. Winglet is that model with a small learned addition
(`winglet.safetensors`), made smaller to 4 bits.

**What it learned from**

| | What | Where from |
|---|---|---|
| Orders | People's own sentences to an assistant, in English, German, Spanish and French | [MASSIVE 1.1](https://github.com/alexa/massive) by Amazon, CC BY 4.0 |
| What those don't have | Several things at once, "don't", things nobody can know, work for agents | written from patterns in `extra.mts` |
| Answers | Its own answers to people's questions, filtered for agreement across three replies, scored by a second model and reviewed manually. A sample of the others teaches it to hand off. | `says.py` |

Nobody's Wingman data is in it: no private messages, recordings, screens or credentials. The public corpus includes names.

**Make it again** (Python 3.11 with torch, transformers and safetensors; Node 22; llama.cpp in `$LLAMA`; everything lands in `$WINGLET`, or `.winglet`)

    npx tsx tools/mini/train/commands.mts     # the recorded sentences, as orders that the app's own checks accept
    npx tsx tools/mini/train/extra.mts
    python tools/mini/train/says.py ask base.gguf && python tools/mini/train/says.py judge larger.gguf
    python tools/mini/train/curate.py
    npx tsx tools/mini/train/set.mts .72
    npx tsx tools/mini/bench.mjs --split held --against "$WINGLET/set.json"
    python tools/mini/train/train.py "$WINGLET/base" "$WINGLET/set.json" "$WINGLET/out" --every 200
    python tools/mini/train/calibrate.py "$WINGLET/base" "$WINGLET/set.json" > "$WINGLET/calibration.txt"
    "$LLAMA/llama-imatrix" -m "$WINGLET/base.gguf" -f "$WINGLET/calibration.txt" -t 4 --chunks 16 -o tools/mini/train/winglet.imatrix.gguf
    cp "$WINGLET/out/best.safetensors" tools/mini/train/winglet.safetensors

The base in the workflow is pinned. For generation and calibration use the Q4_K_M file in FIRST.md. The independent grader for this run was Qwen3-4B Q4_K_M, revision bc640142c66e1fdd12af0bd68f40445458f3869b. The engine version was b10373. Reviewed question and answer pairs are identified by SHA-256 of the question, newline and first answer in reviewed.txt. Generation can vary. Newly generated answers need fresh review.

The first run considered 371 questions. 48 were time-sensitive and skipped generation. Of 323 graded triples, 48 passed the automated filters. Manual review retained 33. The final training set had 3,572 examples (312,432 tokens, including 60,196 target tokens). The overlap check found no near matches to the 105 held cases.

Raise release/winglet to build, evaluate and publish. The workflow uses the prompt, grammar and confidence limits in setup.json. Before publication both workflows require nine complete suites with zero wrong decisions and at least the published baseline of correct results in each. See ../check-scores.sh for the counts. Artifacts include the raw results. The planning, conversation, context, transfer, everyday, multilingual field and spoken transcript tests run via ../regression.sh. An honest handoff counts separately. After publication, copy the measured settings and exact release metadata into src/core/mini.json and the iOS catalogue. Regenerate the bundle with node tools/mini/bundle.mjs.

## Winglet Quick

Quick starts from the Qwen team's [Qwen3-0.6B](https://huggingface.co/Qwen/Qwen3-0.6B/tree/c1899de289a04d12100db370d81485cdf75e47ca), Apache 2.0. It uses the same 3,572 training examples and the credits above. Its tokenizer gives 317,278 tokens, including 59,354 target tokens. The adapter in quick.safetensors was fitted from layer 10 for 533 updates. Final sampled validation loss was 0.1268. The workflow winglet-quick.yml merges the adapter and uses Q4_K_M without an importance matrix. Increase release/winglet-quick to publish a new version.

    python tools/mini/train/train.py "$WINGLET/quick" "$WINGLET/set.json" "$WINGLET/quick-out" --from 10 --every 200 --threads 4

## Winglet Beta 2

Start with the first adapter from commit 226e943. work.py mixes 420 examples from the first lesson with 414 authored examples covering task lists, priorities, short snippets and when to defer. No user data is included. The added code examples teach text responses only. This is another fine-tuning pass with fresh optimizer state.

    python tools/mini/train/work.py "$WINGLET/set.json" "$WINGLET/work.json"
    python tools/mini/train/train.py "$WINGLET/base" "$WINGLET/work.json" "$WINGLET/work-out" --resume tools/mini/train/winglet.safetensors --lr 0.00008 --every 200 --threads 4

Use the work-check.json cases separately from the original held split. Both sets now include examples that informed deterministic app rules. The overlap check found zero near matches to either training set on the 26 new prompts.
