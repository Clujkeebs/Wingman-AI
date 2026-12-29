"""A suggestion for the search form only. No execution, provider or route permission.
Run from repo root with Python 3 and numpy. No model, prompt logs or network input.
"""
import json
import re
from collections import Counter
from pathlib import Path
import numpy as np

# Keep subjects and polite lead-ins perfectly balanced across destinations.
subjects = ("coffee", "water", "gaming", "electric cars", "houseplants", "cricket", "tea",
            "parrots", "spices", "e-books", "cycling", "plastic", "trains", "hospitality",
            "chairs", "diving", "technology", "tomatoes", "penguins", "greenhouses")
templates = {
"reference": """
What is X
How does X work
How did X start
Tell me the origins of X
When did X start
Why does X matter
Describe the process of X
Who invented X and why
Tell me about X
What's the difference between X and Y
What are the advantages of X
What is meant by X
Explain the science of X
What are the dangers of X
Is X usually safe
Look up X history
Can a person earn a living with X
How can I learn about X
What role does X play
What does X mean
Search for a definition of X
Is X the same as Y
What makes X different
How do people use X
What are examples of X
What is the purpose of X
Where does X come from
Why is X so popular
Can you explain X simply
Find a historical overview of X
""",
"news": """
Latest stories on X
New developments in X
Have there been any announcements concerning X
What made news in X
What changed for X this week
Search current events for X
Recent press coverage on X
Latest news for X
Tell me what's happening with X
Find X updates
Top headlines in X
What was reported on X last night
What's the latest on X
What happened yesterday with X
Who won the X event
Give me a news briefing on X
Find articles on X this month
Has the X bill passed
Today's X headlines
Has there been an announcement about X
Why was X in the press
Find new research published on X
Look up yesterday's X stories
What did the company announce about X
Did any reporters cover X this morning
Find out about the X recall
What's going on with X recently
Any recent changes in X
Is there an update on X
Latest results of the X election
""",
"web": """
Open the X website
What is the price of X
Check availability of X
Where is X in stock
Find out the cost of X now
What is X worth
Find the current X rate
How much for X
Where to buy X
X prices near me
Today's weather in X
Find a supplier for X
What's the score of X right now
Is X open
Search official documentation for X
Find a link to the X site
Show me a tutorial for X
Where can I download X
X forecast for today
Look up the hours for X
Check live X listings
What time does X close today
Where are X sold
Look for X deals
Show a recipe for X
Is the X store open this morning
Compare X fares
Search for X tickets
Find X in my area
Look up the X schedule
"""
}
def generate():
    for cls, rows in enumerate(templates.values()):
        for row in rows.strip().splitlines():
            for i, subject in enumerate(subjects):
                for prefix in ("", "Please "):
                    yield prefix + row.replace("X", subject).replace("Y", subjects[(i+3)%len(subjects)]), cls

def features(q):
    words = re.findall("[a-z0-9]+",q.lower())
    return set([":"+x for x in words]+[":"+a+" "+b for a,b in zip(words,words[1:])])

def train():
    data=list(generate())
    counts=Counter(f for text,_ in data for f in features(text))
    slots=sorted(f for f in counts if counts[f]>=30 and not any(w in f[1:].split() for s in subjects for w in s.split()))
    X=np.array([[float(f in fs) for f in slots] for fs in (features(q) for q,_ in data)],dtype=np.float64)
    y=np.eye(len(templates))[[i for _,i in data]]
    W=np.zeros((len(slots),3))
    # Regularized multinomial logistic regression, deterministic full batches.
    for _ in range(360):
        p=np.exp(X@W)
        p/=p.sum(axis=1,keepdims=True)
        W-=1.2*((X.T@(p-y))/len(X)+.0015*W)
    quantized=np.clip(np.rint(W*48),-127,127).astype(int)
    weights={f:v.tolist() for f,v in zip(slots,quantized) if max(abs(v))>=8}
    body=dict(labels=list(templates),scale=48,threshold=.72,weights=weights)
    path=Path("src/core/search-choice.json")
    path.write_text(json.dumps(body,separators=(",",":"))+"\n")
    print(len(data),"synthetic examples,",len(set(q for q,_ in data)),"unique,",len(weights),"features,",path.stat().st_size,"bytes")
if __name__=="__main__": train()
