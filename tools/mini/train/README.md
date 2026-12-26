# How Winglet is made

Winglet Beta 1 is the small model available for download in Wingman. It runs on the iPad or iPhone itself, costs nothing and works without the internet.
It does one thing: it reads what the owner says and writes one short order for the app, or an answer, or "this is not for me".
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

Raise release/winglet to build, evaluate and publish. The workflow uses the prompt, grammar and confidence limits in setup.json. It requires every held case, at most eight errors and at least 50 correct overall. An honest handoff counts separately. After publication, copy the measured settings and exact release metadata into src/core/mini.json and the iOS catalogue. Regenerate the bundle with node tools/mini/bundle.mjs.
