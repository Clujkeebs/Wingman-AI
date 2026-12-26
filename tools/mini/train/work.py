"""Train on everyday tasks alongside a repeatable sample of earlier commands."""
import json
import random
import argparse

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("dataset")
parser.add_argument("output")
parser.add_argument("--rehearsal", type=int, default=420,
                    help="Number of original training examples to retain (default 420)")
args = parser.parse_args()
rng = random.Random(42)
with open(args.dataset) as src:
    dataset = json.load(src)
# Rehearse the first lesson alongside new tasks. Keep its dev partition unchanged.
if not 0 <= args.rehearsal <= len(dataset["train"]):
    parser.error("rehearsal must fit in the training partition")
# Preserve the exact original stream used for the generated exercises.
rows = rng.sample(dataset["train"], min(len(dataset["train"]), 420))
if args.rehearsal != 420:
    rows = random.Random(42).sample(dataset["train"], args.rehearsal)


def teach(prompt, action):
    if isinstance(action, str):
        action = dict(do="say", text=action)
    rows.append(dict(said=prompt, text=json.dumps(action, separators=(",", ":")),
                     lang="en", intent=action["do"], device=rng.choice(["iPad", "iPhone"])))


def task(title, when="", group=""):
    return dict(do="todo", title=title, when=when, list=group)


groups = {
    "office": ["print the agenda", "book a room", "update the slides", "send the minutes"],
    "garden": ["water the basil", "trim the hedge", "order seeds", "plant the tomatoes"],
    "home": ["clean the kitchen", "change the sheets", "do the laundry", "feed the cat"],
    "launch": ["draft a post", "review the copy", "check the links", "record a demo"],
    "moving": ["pack the books", "label the boxes", "confirm the van", "return the keys"],
    "trip": ["check the passport", "charge the camera", "pack a coat", "print the tickets"],
    "shop": ["check inventory", "print the price tags", "count the stock", "update the catalog"],
    "project": ["fix the bug", "run the tests", "review the patch", "write the docs"],
}
for group, titles in groups.items():
    for i, title in enumerate(titles):
        when = rng.choice(["tonight", "tomorrow at noon", "on Friday", "in 30 minutes"])
        teach(rng.choice(["Make a task to ", "I need to remember to ", "New to-do: ", "Add a reminder to "]) + title, task(title))
        teach(f"Remember to {title} {when}", task(title, when))
        teach(f"Put {title} on my {group} list", task(title, group=group))
        teach(rng.choice([f"Check off {title}", f"Mark {title} as done", f"I finished the task {title}"]), dict(do="done", title=title))
        teach(f"Don't check off {title} yet", dict(do="pass", why="other"))
        second = titles[(i + 1) % len(titles)]
        teach(f"Add two reminders: {title} and {second}", dict(do="steps", list=[task(title), task(second)]))
    for prompt in ("Read my {} list", "What's left under {}?", "Show the remaining {} tasks"):
        teach(prompt.format(group), dict(do="todos", list=group))
    teach(f"Help me plan the {group} work: {', '.join(titles)}.",
          "Here’s a checklist:\n" + "\n".join(f"- {t.capitalize()}" for t in titles))
for prompt in ("Any to-dos?", "Show my unfinished tasks", "Read back the reminders", "What do I still need to do?", "Show outstanding tasks"):
    teach(prompt, dict(do="todos", list=""))
for prompt in ("Which alarms are on?", "Are any alarms enabled?", "Read my alarms", "Show the alarms I've set", "List all alarms"):
    teach(prompt, dict(do="alarms"))
for prompt in ("Hi there", "Hello Winglet", "Good afternoon", "Hey how are you?", "Morning!", "Hello again"):
    teach(prompt, "Hi! What would you like to work on?")
for prompt in ("Thanks a lot", "Thank you for that", "That's helpful"):
    teach(prompt, "You're welcome!")

for thing in ("report", "application", "proposal", "request", "assignment"):
    for other in ("newsletter", "cleanup", "survey"):
        for first in (True, False):
            pair = [f"the {thing} due today", f"the {other} due next week"]
            teach("What should I tackle first, " + " or ".join(pair if first else reversed(pair)) + "?",
                  f"Start with the {thing}. It’s due today. The {other} can wait until next week.")
for a, b in (("bake the cake", "ice it"), ("test the build", "ship it"), ("collect the data", "analyze it"),
             ("buy paint", "paint the wall"), ("read the draft", "edit it"), ("write the article", "publish it")):
    teach(f"I need to {a} before I {b}. What should I do first?", f"{a.capitalize()} first, then {b}.")
    teach(f"I can only {b} after I {a}. What comes first?", f"{a.capitalize()} first, then {b}.")
for minutes in (10, 20, 25, 30, 40, 50, 60):
    for length in (5, 10, 25, 30, 45, 60):
        left = minutes - length
        answer = f"Yes, with {left} minutes to spare." if left > 0 else "Yes, it fits exactly." if not left else f"No, you’re {-left} minutes short."
        teach(f"I have {minutes} minutes. Can I fit in a {length} minute meeting?", answer)

for name in ("items", "users", "files", "tasks", "events", "products", "books", "rows"):
    teach(f"Python: get the first item of {name}", f"{name}[0] if {name} else None")
    teach(f"How do I get the last item of {name} in Python?", f"{name}[-1] if {name} else None")
    teach(f"Python code to sort {name} without changing it", f"sorted({name})")
    teach(f"Count the elements in {name} in Python", f"len({name})")
    teach(f"Get the length of {name} in JavaScript", f"{name}.length")
    teach(f"SQL to count all records in {name}", f"SELECT COUNT(*) FROM {name};")
    teach(f"SQL for the first 5 rows of {name} ordered by id", f"SELECT * FROM {name} ORDER BY id LIMIT 5;")
    teach(f"How can I remove duplicates from {name} in JavaScript?", f"const unique = [...new Set({name})];")
    teach(f"Fix this Python loop: for x in {name} print(x)", f"for x in {name}:\n    print(x)")
for name, op in (("double", "* 2"), ("square", "* x"), ("increment", "+ 1"), ("halve", "/ 2"), ("negate", "* -1")):
    teach(f"Write a Python function to {name} a number", f"def {name}(x):\n    return x {op}")
    teach(f"Show me how to {name} a number in JavaScript", f"const {name} = x => x {op};")
for prompt in ("Deploy this project", "Run my tests", "Fix my repo", "Read my Python file", "Build and release the app"):
    teach(prompt, dict(do="pass", why="files"))
dataset["train"] = rows
with open(args.output, "w") as out:
    json.dump(dataset, out)
print(len(rows), "training rows")
