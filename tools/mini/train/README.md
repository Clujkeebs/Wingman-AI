# How Winglet is made

Winglet Beta 1 is the small model that comes with Wingman. It runs on the iPad or iPhone itself, costs nothing and works without the internet.
It does one thing: it reads what the owner says and writes one short order for the app, or an answer, or "this is not for me".
The app checks every order against the owner's own words before anything happens (`src/core/mini.ts`).

**Base:** [MiniCPM5-2B](https://huggingface.co/openbmb/MiniCPM5-2B) by OpenBMB, Apache 2.0. Winglet is that model with a small learned addition
(`winglet.safetensors`), made smaller to 4 bits.

**What it learned from**

| | What | Where from |
|---|---|---|
| Orders | People's own sentences to an assistant, in English, German, Spanish and French | [MASSIVE 1.1](https://github.com/alexa/massive) by Amazon, CC BY 4.0 |
| What those don't have | Several things at once, "don't", things nobody can know, work for agents | written from patterns in `extra.mts` |
| Answers | Its own answers to people's questions, kept only when it said the same three times and a larger open model found them right. The rest it learned to look up. | `says.py` |

Nobody's Wingman data is in it: no messages, no recordings, no screens, no names, no passwords.

**Make it again** (Python 3.11 with torch, transformers and safetensors; Node 22; llama.cpp in `$LLAMA`; everything lands in `$WINGLET`, or `.winglet`)

    npx tsx tools/mini/train/commands.mts     # the recorded sentences, as orders that the app's own checks accept
    npx tsx tools/mini/train/extra.mts
    python tools/mini/train/says.py ask base.gguf && python tools/mini/train/says.py judge larger.gguf
    npx tsx tools/mini/train/set.mts          # picks an even mix and holds sentences back
    python tools/mini/train/train.py <base> $WINGLET/set.json <out>
    # then raise the number in release/winglet: GitHub puts it together, measures it and publishes it
