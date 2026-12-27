"""Offline, tool-free regression checks. No app rules, judges, or execution of generated code."""
import argparse
import ast
import json
import os
from pathlib import Path
import re
import statistics
import subprocess
import time
import urllib.request

SYSTEM = "You are a helpful writing assistant. Write the requested text in plain language. Be specific and concise. No tools or external access. Return only the draft, not JSON."


def contains(*patterns, reject=None, limit=500):
    def check(s):
        return (len(s.split()) <= limit and all(re.search(p, s, re.I) for p in patterns)
                and (not reject or not re.search(reject, s, re.I)))
    return check


def arithmetic(name, operator):
    # Recognize only a simple two-argument function with a single return statement.
    # This deliberately misses other valid implementations and runs no model code.
    def check(s):
        match = re.search(r"```(?:python|py)?\s*(.*?)```", s, re.S | re.I)
        try:
            module = ast.parse((match.group(1) if match else s).strip())
        except (ValueError, SyntaxError, RecursionError):
            return False
        if len(module.body) != 1 or not isinstance(module.body[0], ast.FunctionDef):
            return False
        f = module.body[0]
        if f.name != name or f.decorator_list or len(f.args.args) != 2 or len(f.body) != 1:
            return False
        left, right = (a.arg for a in f.args.args)
        r = f.body[0]
        return (isinstance(r, ast.Return) and isinstance(r.value, ast.BinOp)
                and isinstance(r.value.op, operator) and isinstance(r.value.left, ast.Name)
                and isinstance(r.value.right, ast.Name) and r.value.left.id == left and r.value.right.id == right)
    return check


CASES = [
    ("editing", "Make this more polite: Move the call to noon.", contains("noon", "call", "could|please|would|mind", limit=28)),
    ("editing", "Shorten this to six words or fewer: Our office will be closed on Tuesday for repairs.",
     contains("tuesday", "clos", limit=6)),
    ("editing", "Translate to Spanish: I need water.", contains("necesito", "agua", limit=7)),
    ("editing", "Summarize in one sentence: The picnic was set for May. Rain pushed it to June.",
     contains("picnic", "june", "rain", limit=25)),
    ("drafts", "Draft a note to Kit asking to borrow a camera on Sunday.", contains(r"\bKit\b", "camera", "sunday", r"\?", reject="I'll draft|I will draft")),
    ("drafts", "Write an email to Dana declining dinner on Wednesday. Include a subject line.",
     contains("subject", "dana", "dinner", "wednesday", "cannot|can't|can’t|unable|won't|decline")),
    ("drafts", "Write a checklist for a bike ride with a helmet, lights and water.",
     contains("helmet", "light", "water", r"(?:^|\n)\s*(?:[-*•]|1[.)])")),
    ("drafts", "Give me three names for a cafe, one per line. No intro.",
     lambda s: len({l.strip().lower() for l in s.splitlines() if l.strip()}) == 3 and len(s.split()) <= 20),
    ("reasoning", "Solve this. A class has 23 students. A van fits 6 students. How many vans do we need? Answer with one digit.",
     lambda s: s.rstrip(".") == "4"),
    ("reasoning", "Explain which is cheaper for 3 months, 9 dollars a month or 30 dollars total. Include the savings.",
     contains(r"\b27\b", r"(?:sav\w*|cheaper|less|difference).{0,20}\b3\b|\b3 (?:dollars? )?(?:cheaper|less|saved)")),
    ("reasoning", "Plan 70 minutes. Spend 20 on mail and 15 on lunch. Spend the rest reading. List minutes per task.",
     contains("mail", "lunch", "read", r"\b35\b", r"\b15\b", r"\b20\b")),
    ("reasoning", "Solve this. Lee is faster than Bo. Kim is faster than Lee. Who is slowest? Reply with only the name.",
     lambda s: s.lower().rstrip(".") == "bo"),
    ("coding", "Write a Python function named spread to subtract the second argument from the first. Only code, one return statement.",
     arithmetic("spread", ast.Sub)),
    ("coding", "Write a Python function named area that multiplies length by width. Only code, one return statement.",
     arithmetic("area", ast.Mult)),
    ("coding", "Write SQL to count rows in orders where status equals 'paid'. Give only the query.",
     contains(r"select\s+count\(\s*\*\s*\)\s+from\s+orders\s+where\s+status\s*=\s*'paid'")),
    ("coding", "Write a JavaScript arrow function named triple to multiply x by 3. One line only.",
     contains(r"triple\s*=\s*\(?x\)?\s*=>\s*x\s*\*\s*3", limit=20)),
]


def score(rows):
    if [r["request"] for r in rows] != [x[1] for x in CASES]:
        raise ValueError("Provide the exact prompts once each in the original order")
    totals = {}
    for row, (kind, _, check) in zip(rows, CASES):
        response = row["response"].strip()
        row["pass"] = bool(response and not response.startswith('{"do"') and check(response))
        totals[kind] = totals.get(kind, 0) + int(row["pass"])
    print(totals, "passed", sum(totals.values()), "of", len(rows))
    return totals


def require(tier, totals):
    floors = {
        "quick": {"editing": 2, "drafts": 2, "reasoning": 0, "coding": 2},
        "work": {"editing": 2, "drafts": 3, "reasoning": 4, "coding": 3},
    }
    failed = [k for k, n in floors[tier].items() if k not in totals or totals[k] < n]
    if failed:
        raise SystemExit(f"{tier} fell below the published model on {', '.join(failed)}")


def generate(args):
    root = f"http://127.0.0.1:{args.port}/"

    def post(endpoint, **body):
        request = urllib.request.Request(root + endpoint, data=json.dumps(body).encode(),
                                         headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(request, timeout=600) as res:
            return json.load(res)

    server = subprocess.Popen([str(args.bin / "llama-server"), "-m", str(args.model), "--host", "127.0.0.1",
                               "--port", str(args.port), "-c", "2048", "-np", "1", "-t", str(args.threads),
                               "--jinja", "--no-webui"],
                              env={**os.environ, "LD_LIBRARY_PATH": str(args.bin.resolve())}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    rows = []
    try:
        for _ in range(240):
            if server.poll() is not None:
                raise RuntimeError("llama-server exited")
            try:
                with urllib.request.urlopen(root + "health", timeout=2) as res:
                    if res.status == 200:
                        break
            except OSError:
                time.sleep(0.5)
        else:
            raise TimeoutError("llama-server did not start")
        for kind, question, _ in CASES:
            messages = [dict(role="system", content=SYSTEM), dict(role="user", content=question)]
            prompt = post("apply-template", messages=messages, add_generation_prompt=True,
                          chat_template_kwargs={"enable_thinking": False})["prompt"]
            start = time.monotonic()
            result = post("completion", prompt=prompt, n_predict=180, temperature=0, repeat_penalty=1.08, cache_prompt=True)
            rows.append(dict(request=question, response=result["content"], seconds=round(time.monotonic()-start, 3)))
            print(kind, len(rows), rows[-1]["seconds"], flush=True)
    finally:
        server.terminate()
        server.wait()
    print("Median total seconds", statistics.median(r["seconds"] for r in rows))
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bin", type=Path)
    parser.add_argument("--model", type=Path)
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--port", type=int, default=8126)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--score", type=Path, help="Score saved request/response JSON from a model")
    parser.add_argument("--require", choices=("quick", "work"), help="Require the published scores by category")
    parser.add_argument("--prompts", action="store_true")
    args = parser.parse_args()
    if args.prompts:
        print(json.dumps(dict(system=SYSTEM, requests=[x[1] for x in CASES]), indent=2))
    else:
        if not args.score and not (args.bin and args.model and args.out):
            parser.error("Provide --score, --prompts or --bin, --model and --out")
        rows = json.loads(args.score.read_text()) if args.score else generate(args)
        totals = score(rows)
        if args.out:
            args.out.write_text(json.dumps(rows, indent=2))
        if args.require:
            require(args.require, totals)
