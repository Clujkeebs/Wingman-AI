"""Synthetic writing curriculum with action rehearsal. Run with set.json quick|work output.json."""
import json
import random
import sys
from pathlib import Path

source, tier, output = sys.argv[1:]
if tier not in {"quick", "work"}:
    raise SystemExit("expected quick or work")
data = json.loads(Path(source).read_text())
rng = random.Random(95)
prompt = "You are a helpful writing assistant. Write the requested text in plain language. Be specific and concise. No tools or external access. Return only the draft, not JSON."


def pair(request, response, **context):
    return dict(system=prompt, said=request, text=response, **context)


short, long = [], []
for name, thing, day in [
    ("Mina", "menu", "Monday"), ("Jules", "invoice", "Tuesday"),
    ("Ali", "blueprint", "Wednesday"), ("Ravi", "outline", "Thursday"),
    ("Alex", "photo", "Saturday"), ("Jo", "sample", "Sunday"),
]:
    short.extend([
        pair(f"Make this warmer: I need the {thing} by {day}.",
             f"Could you please send the {thing} by {day}? Thanks for your help!"),
        pair(f"Draft an email to {name} to check in on the {thing}.",
             f"Subject: Checking in on the {thing}\n\nHi {name},\n\nHow is the {thing} coming along? Let me know if you need anything from me.\n\nThanks!"),
        pair(f"Shorten this: Would it be possible for you, {name}, to meet with me on {day}?",
             f"{name}, can we meet on {day}?"),
        pair(f"Write a reply saying {day} works. One sentence.", f"{day} works for me, thanks!"),
        pair(f"Summarize: {name} finished the {thing}. We still need a review before {day}.",
             f"{name} finished the {thing}, which needs review before {day}."),
        pair("Make it shorter", f"Thanks for the {thing}, {name}!",
             before=f"Write a thank you to {name} for the {thing}.",
             answer=f"Hi {name}, thank you for taking the time to share the {thing} with me."),
    ])
for minutes, first, review in [(45, 15, 5), (55, 10, 5), (60, 20, 10), (80, 25, 5), (90, 15, 10), (110, 30, 10)]:
    middle = minutes - first - review
    long.append(pair(f"Plan {minutes} minutes for research, a first draft and review. Research takes {first} minutes and review takes {review}.",
                     f"1. Research: {first} min\n2. First draft: {middle} min\n3. Review: {review} min\nTotal: {first} + {middle} + {review} = {minutes} minutes."))
for n in [2, 3, 5, 7, 8]:
    long.extend([
        pair(f"Write a Python function named scale that multiplies each value by {n}.",
             f"def scale(values):\n    return [x * {n} for x in values]"),
        pair(f"Explain how many boxes of {n} we need for {4*n+1} books.",
             f"Five boxes. Four hold {4*n} books, leaving one book for the fifth box."),
        pair(f"Write JavaScript to keep scores of at least {n}. Return only code.",
             f"const passing = scores.filter(score => score >= {n});"),
        pair(f"Compare a {n} dollar weekly plan with a {n*4+2} dollar pass for four weeks.",
             f"The weekly plan costs 4 × {n} = {n*4} dollars. It saves $2 over the four-week pass."),
    ])
long.extend([
    pair("Plan a meeting when the team is free. I haven't shared availability.",
         "When is everyone available, and how long should the meeting last?"),
    pair("Write a launch checklist for a new online store.",
         "1. Test checkout with a test order.\n2. Check shipping and tax rates.\n3. Verify the return policy and contact details.\n4. Test on a phone.\n5. Publish and check the live checkout."),
    pair("Debug this Python: def twice(x): return x + 2",
         "Adding 2 increases the value by two. To double it, multiply by two.\n\ndef twice(x):\n    return x * 2"),
    pair("Draft a reply to a customer asking for a refund. We need their order number.",
         "Thanks for reaching out. Could you share your order number so we can review the refund request?"),
])
practice = short + long + (short if tier == "quick" else long)
data["train"] = practice + rng.sample(data["train"], 60)
data["dev"] = [
    pair("Make this polite: Give me the file.", "Could you share the file, please?"),
    pair("Write a subject line for a delivery delay.", "Update on your delivery"),
    pair("Shorten this: In my opinion I think we should go.", "We should go."),
    pair("Write Python to square a number.", "def square(x):\n    return x * x"),
    pair("Plan a 30-minute walk with a 5-minute rest.", "Walk for 25 minutes and rest for 5 minutes."),
    pair("Draft an invite for lunch at noon.", "Would you like to join me for lunch at noon?"),
] + rng.sample(data["dev"], 18)
Path(output).write_text(json.dumps(data, ensure_ascii=False))
