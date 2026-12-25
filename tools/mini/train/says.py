# python says.py ask <its own base.gguf> | python says.py judge <a larger model.gguf>   (LLAMA=folder with llama-server)
# What Winglet may answer by itself: its own answers to people's real questions, kept only when it says the same every time and a larger model finds them right. The rest it learns to look up.
import json, random, re, subprocess, sys, time, urllib.request, os
from concurrent.futures import ThreadPoolExecutor
D = os.environ.get("WINGLET", ".winglet"); random.seed(5); phase = sys.argv[1]
NOW = re.compile(r"\b(now|today|tonight|tomorrow|yesterday|current\w*|latest|recent\w*|new|this (week|month|year|morning|evening)|last (week|month|year|night)|next|still|alive|married|single|dating|wife|husband|girlfriend|boyfriend|net worth|worth|how old|age of|price|cost|stock|score|won|winner|election|president|prime minister|minister|governor|mayor|king|queen|ceo|population|news|weather|temperature|forecast|traffic|open|near|nearest|local|distance|download|website|search|google|web|internet|online|look ?up|find|biography|movies? of|songs? of|albums?|records? of|hobby|bra|salary|richest|heute|aktuell\w*|jetzt|präsident\w*|wetter|preis|verheiratet|wie alt|hoy|actual\w*|presidente|precio|tiempo hace|casad\w+|cuántos años|aujourd|actuel\w*|président\w*|prix|météo|marié\w*|quel âge)\b", re.I)
MINE = re.compile(r"\b(my|mine|i|i'm|me|we|our|mein\w*|ich|wir|mi|mis|yo|mon|ma|mes|je)\b", re.I)
def ask(port, messages, n, temp, seed=1, probs=0, stop=None):
    b = {"messages": messages, "max_tokens": n, "temperature": temp, "seed": seed, "chat_template_kwargs": {"enable_thinking": False}, **({"logprobs": True, "top_logprobs": probs} if probs else {}), **({"stop": stop} if stop else {})}
    r = urllib.request.Request(f"http://127.0.0.1:{port}/v1/chat/completions", json.dumps(b).encode(), {"content-type": "application/json"}); return json.load(urllib.request.urlopen(r, timeout=900))["choices"][0]
def serve(model, port, slots):
    p = subprocess.Popen(["nice", "-n", "10", os.environ["LLAMA"] + "/llama-server", "-m", model, "--host", "127.0.0.1", "--port", str(port), "-c", str(1024 * slots), "-np", str(slots), "-t", "4", "--jinja", "--no-webui"], stdout=subprocess.DEVNULL, stderr=open(f"{D}/serve-{port}.log", "w"))
    for _ in range(300):
        try:
            if urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=2).status == 200: return p
        except Exception: time.sleep(1)
    raise SystemExit("the server didn't start")
if phase == "ask":
    by = {}
    for loc, l in (("en-US", "en"), ("de-DE", "de"), ("es-ES", "es"), ("fr-FR", "fr")):
        for line in open(f"{D}/1.1/data/{loc}.jsonl"):
            r = json.loads(line)
            if r["intent"] in ("qa_factoid", "qa_definition", "general_quirky", "cooking_recipe", "general_joke", "general_greet"): by.setdefault((l, r["intent"]), []).append((r["id"], re.sub(r"^(?:(?:hey|hi|ok|okay) )?(?:olly|alexa|siri|google)[, ]+|[, ]+olly$", "", r["utt"], flags=re.I).strip()))
    rows, want = [], {"qa_factoid": (230, 34), "qa_definition": (150, 24), "general_quirky": (120, 22), "cooking_recipe": (90, 14), "general_joke": (12, 4), "general_greet": (16, 6)}
    for (l, i), qs in by.items():
        random.shuffle(qs); seen = set(); n = want[i][0 if l == "en" else 1]
        for id, q in qs:
            if n <= 0: break
            if len(q.split()) < (1 if i == "general_greet" else 3) or q in seen or re.search(r"\b(this|that|these|dish|object|topic|item)\b", q) and i != "general_quirky": continue
            seen.add(q); n -= 1; rows.append({"said": q, "lang": l, "intent": i})
    LANG = {"en": "English", "de": "German", "es": "Spanish", "fr": "French"}
    sysm = lambda l: f"You are Winglet, the small, honest helper in the Wingman app. Answer in {LANG[l]}, in one or two short sentences, warm and plain, without lists, emoji or questions back. You have no body, no past and no opinions on politics, and you say so kindly. When you are not sure of a fact, answer only: I don't know."
    srv = serve(sys.argv[2], 8101, 4); done = [0]; t0 = time.time()
    def one(r):
        if NOW.search(r["said"]) and r["intent"] in ("qa_factoid", "qa_definition", "cooking_recipe"): r["web"] = True
        else:
            m = [{"role": "system", "content": sysm(r["lang"])}, {"role": "user", "content": r["said"]}]; k = 3 if r["intent"].startswith("qa_") else 1; r["answers"] = []
            for s in range(k):
                c = ask(8101, m, 90, 0 if s == 0 else 0.8, s); r["answers"].append(c["message"]["content"].strip()); r.setdefault("ends", []).append(c["finish_reason"])
        done[0] += 1
        if done[0] % 25 == 0: print(done[0], "/", len(rows), f"{time.time() - t0:.0f}s", flush=True); json.dump(rows, open(f"{D}/answers.json", "w"), ensure_ascii=False)
    try:
        with ThreadPoolExecutor(4) as ex: list(ex.map(one, rows))
    finally: srv.terminate()
    json.dump(rows, open(f"{D}/answers.json", "w"), ensure_ascii=False); print("done", len(rows), sum(1 for r in rows if r.get("web")))
if phase == "judge":
    rows = json.load(open(f"{D}/answers.json")); todo = [r for r in rows if r.get("answers")]; srv = serve(sys.argv[2], 8102, 2); t0 = time.time(); done = [0]
    def yes(text):
        c = ask(8102, [{"role": "user", "content": text + "\nReply with one word: yes or no."}], 1, 0, probs=8); y = n = 0.0
        for p in c["logprobs"]["content"][0]["top_logprobs"]:
            w = p["token"].strip().lower(); v = 2.718281828 ** p["logprob"]; y += v if w == "yes" else 0; n += v if w == "no" else 0
        return y / (y + n) if y + n else 0
    def one(r):
        a = r["answers"]; r["right"] = yes(f"Someone asked: \"{r['said']}\"\nThe answer they got: \"{a[0]}\"\nIs everything in this answer true, and does it answer what they asked?")
        if len(a) > 1: r["same"] = min(yes(f"Question: \"{r['said']}\"\nAnswer A: \"{a[0]}\"\nAnswer B: \"{b}\"\nDo both answers say the same facts, with nothing that contradicts?") for b in a[1:])
        done[0] += 1
        if done[0] % 25 == 0: print(done[0], "/", len(todo), f"{time.time() - t0:.0f}s", flush=True); json.dump(rows, open(f"{D}/judged.json", "w"), ensure_ascii=False)
    try:
        with ThreadPoolExecutor(2) as ex: list(ex.map(one, todo))
    finally: srv.terminate()
    json.dump(rows, open(f"{D}/judged.json", "w"), ensure_ascii=False); print("done")
