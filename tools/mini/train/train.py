# Trains the small model on Wingman's own commands: a low-rank addition to its upper layers, in half precision on the processor.
# python train.py <base folder> <set.json> <out folder> [--from 12] [--rank 16] [--lr 2e-4] [--epochs 1] [--tokens 640] [--steps N] [--threads 4]
import argparse, json, math, os, random, sys, time
import torch, torch.nn as nn, torch.nn.functional as F
from safetensors.torch import save_file
from transformers import AutoModelForCausalLM, AutoTokenizer
p = argparse.ArgumentParser(); p.add_argument("base"); p.add_argument("data"); p.add_argument("out"); p.add_argument("--from", dest="lo", type=int, default=12); p.add_argument("--rank", type=int, default=16); p.add_argument("--lr", type=float, default=2e-4); p.add_argument("--epochs", type=float, default=1); p.add_argument("--tokens", type=int, default=640); p.add_argument("--steps", type=int, default=0); p.add_argument("--threads", type=int, default=4); p.add_argument("--every", type=int, default=50); p.add_argument("--resume", help="Adapter for the same base, layers and rank"); a = p.parse_args()
torch.set_num_threads(a.threads); torch.manual_seed(3); random.seed(3); os.makedirs(a.out, exist_ok=True)
S = json.load(open(a.data)); system = S["system"]
tok = AutoTokenizer.from_pretrained(a.base); model = AutoModelForCausalLM.from_pretrained(a.base, dtype=torch.bfloat16, attn_implementation="sdpa"); model.config.use_cache = False
for q in model.parameters(): q.requires_grad_(False)
class Low(nn.Module):
    """A fixed layer and what it learns beside it."""
    def __init__(s, of, r):
        super().__init__(); s.of = of; s.k = 2.0; s.A = nn.Parameter((torch.randn(r, of.in_features) / math.sqrt(of.in_features)).to(torch.bfloat16)); s.B = nn.Parameter(torch.zeros(of.out_features, r, dtype=torch.bfloat16))
    def forward(s, x): return s.of(x) + F.linear(F.linear(x, s.A), s.B) * s.k
layers = model.model.layers; low = {}
for i, l in enumerate(layers):
    if i < a.lo: continue
    for part, names in ((l.self_attn, ("q_proj", "v_proj", "o_proj")), (l.mlp, ("up_proj", "down_proj"))):
        for n in names: m = Low(getattr(part, n), a.rank); setattr(part, n, m); low[f"model.layers.{i}.{'self_attn' if part is l.self_attn else 'mlp'}.{n}"] = m
if a.resume:
    from safetensors import safe_open
    with safe_open(a.resume, framework="pt") as saved, torch.no_grad():
        expected = {f"{key}.{name}": getattr(layer, name) for key, layer in low.items() for name in "AB"}
        if set(saved.keys()) != set(expected) or float(saved.metadata()["k"]) != 2.0:
            raise ValueError("Adapter layers or scale differ")
        for key, target in expected.items():
            value = saved.get_tensor(key)
            if value.shape != target.shape:
                raise ValueError(f"Adapter shape differs at {key}")
            target.copy_(value)
work = [q for m in low.values() for q in (m.A, m.B)]; full = [q.detach().float().clone().requires_grad_(True) for q in work]
opt = torch.optim.AdamW(full, lr=a.lr, betas=(0.9, 0.99), weight_decay=0.01)
def example(e):
    talk = [{"role": "system", "content": e.get("system", system).replace("{today}", e.get("today", S["today"])).replace("{device}", e.get("device", "iPad"))}] + ([{"role": "user", "content": e["before"]}, {"role": "assistant", "content": e.get("answer") or ""}] if e.get("before") else []) + [{"role": "user", "content": e["said"]}]
    head = tok.apply_chat_template(talk, tokenize=False, add_generation_prompt=True, enable_thinking=False); ids = tok(head, add_special_tokens=False)["input_ids"]; out = tok(e["text"] + S["end"], add_special_tokens=False)["input_ids"]; return ids, out
rows = [example(e) for e in S["train"]]; dev = [example(e) for e in S["dev"]]
print("examples", len(rows), "tokens", sum(len(x) + len(y) for x, y in rows), "taught", sum(len(y) for _, y in rows), "first:", repr(tok.decode(rows[0][0] + rows[0][1])), flush=True)
def batches(rs, shuffle):
    order = sorted(range(len(rs)), key=lambda i: len(rs[i][0]) + len(rs[i][1]) + (random.random() * 6 if shuffle else 0)); out, now = [], []
    for i in order:
        n = len(rs[i][0]) + len(rs[i][1])
        if now and n * (len(now) + 1) > a.tokens: out.append(now); now = []
        now.append(i)
    out.append(now); random.shuffle(out) if shuffle else None; return out
def loss_of(rs, idx):
    n = max(len(rs[i][0]) + len(rs[i][1]) for i in idx); ids = torch.zeros(len(idx), n, dtype=torch.long); mask = torch.zeros(len(idx), n, dtype=torch.long); where, want = [], []
    for r, i in enumerate(idx):
        x, y = rs[i]; ids[r, :len(x) + len(y)] = torch.tensor(x + y); mask[r, :len(x) + len(y)] = 1; where += [(r, len(x) - 1 + k) for k in range(len(y))]; want += y
    h = model.model(input_ids=ids, attention_mask=mask).last_hidden_state; h = h[[w[0] for w in where], [w[1] for w in where]]; g = model.lm_head(h).float(); return F.cross_entropy(g, torch.tensor(want)), len(want)
def save(name):
    save_file({f"{k}.{n}": full[2 * i + j].detach().to(torch.float16).contiguous() for i, k in enumerate(low) for j, n in enumerate("AB")}, f"{a.out}/{name}.safetensors", metadata={"k": "2.0", "base": os.path.basename(a.base.rstrip("/"))})
def held():
    with torch.no_grad(): s = [loss_of(dev, b) for b in batches(dev, False)[::3]]; return sum(float(l) * n for l, n in s) / sum(n for _, n in s)
plan = [b for e in range(math.ceil(a.epochs)) for b in batches(rows, True)]; total = min(a.steps or 10**9, int(len(plan) * a.epochs / math.ceil(a.epochs))); best, t0, seen, run = 9e9, time.time(), 0, None
print("steps", total, flush=True)
for step, idx in enumerate(plan[:total]):
    for g in opt.param_groups: g["lr"] = a.lr * min(1, (step + 1) / 20) * (0.05 + 0.95 * 0.5 * (1 + math.cos(math.pi * step / total)))
    l, n = loss_of(rows, idx); l.backward(); seen += sum(len(rows[i][0]) + len(rows[i][1]) for i in idx)
    for q, w in zip(full, work): q.grad = w.grad.float(); w.grad = None
    nn.utils.clip_grad_norm_(full, 1.0); opt.step(); opt.zero_grad(set_to_none=True)
    with torch.no_grad():
        for q, w in zip(full, work): w.copy_(q)
    run = float(l) if run is None else run * 0.95 + float(l) * 0.05
    if step < 5 or step % 10 == 9: print(f"{step + 1}/{total} loss {float(l):.3f} mean {run:.3f} {seen / (time.time() - t0):.1f} tok/s, left {(time.time() - t0) / (step + 1) * (total - step - 1) / 60:.0f} min", flush=True)
    if step % a.every == a.every - 1 or step == total - 1:
        h = held(); print(f"  held {h:.4f} after {step + 1}", flush=True)
        if h < best: best = h; save("best")
print("done", best, flush=True)
