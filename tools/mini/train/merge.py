# Adds what was learned to the base model and writes a full one: python merge.py <base folder> <learned.safetensors> <out folder>
import json, os, shutil, sys
import torch
from safetensors import safe_open
from safetensors.torch import load_file, save_file
base, learned, out = sys.argv[1:4]; os.makedirs(out, exist_ok=True); L = load_file(learned); k = float(safe_open(learned, "pt").metadata()["k"]); left = {n[:-2] for n in L if n.endswith(".A")}
for f in os.listdir(base):
    if not f.endswith(".safetensors"):
        if os.path.isfile(f"{base}/{f}"): shutil.copy(f"{base}/{f}", out)
        continue
    W = load_file(f"{base}/{f}")
    for name in list(W):
        n = name.removesuffix(".weight")
        if n in left: W[name] = (W[name].float() + k * (L[n + ".B"].float() @ L[n + ".A"].float())).to(torch.bfloat16); left.discard(n)
    save_file(W, f"{out}/{f}", metadata={"format": "pt"})
assert not left, f"not in the base: {sorted(left)[:3]}"; print("merged", len(L) // 2, "layers into", out)
