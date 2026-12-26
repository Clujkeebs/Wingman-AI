"""Build the mix of factual answers and referrals from the independent checks."""
import hashlib
import json
import os
import random
import re
from pathlib import Path

folder = Path(os.getenv("WINGLET", ".winglet"))
rows = json.loads((folder / "judged.json").read_text())
uncertain = re.compile(r"\?|\b(?:i|my|me|you|your|we|ich|du|mein|je|mon|vous|yo|mi|tu|usted|unsure|maybe|unknown|probably|depends|sorry|cannot|not sure|don't know)\b", re.I)
sensitive = re.compile(r"\b(?:cure|dose|medicine|medical|doctor|health|suicid\w*|injur\w*|drugs?|invest\w*|diagnos\w*|pregnan\w*|sex\w*|politic\w*|religio\w*|kill\w*)\b|https?://|@|[<>]", re.I)
# Manual check after grading. If a new generation differs it needs review again.
reviewed = set(Path(__file__).with_name("reviewed.txt").read_text().splitlines())
answers, referrals = [], []
for row in rows:
    values = row.get("answers", [])
    text = values[0] if values else ""
    item = {k: row[k] for k in ("lang", "intent", "said")}
    if (len(values) == 3 and row["ends"] == ["stop"] * 3
            and row.get("right", 0) >= .97 and row.get("same", 0) >= .9
            and hashlib.sha256((row["said"] + "\n" + text).encode()).hexdigest() in reviewed
            and 2 < len(text) <= 200 and "\n" not in text
            and not uncertain.search(text) and not sensitive.search(row["said"] + " " + text)):
        answers.append(dict(item, out={"do": "say", "text": text}))
    else:
        referrals.append(dict(item, out={"do": "pass", "why": "web"}))
rng = random.Random(17)
rng.shuffle(referrals)
result = answers + referrals[:max(60, len(answers))]
rng.shuffle(result)
print(len(answers), "answers,", len(result) - len(answers), "referrals")
(folder / "says.json").write_text(json.dumps(result, ensure_ascii=False))
