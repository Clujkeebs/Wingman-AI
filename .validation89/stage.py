"""Copy only reviewed bytes into a fresh scratch folder. No symlinked parents."""
from pathlib import Path
import hashlib, json, sys, os
def stage(src, dst, manifest):
    src=Path(src).resolve(strict=True)
    dst=Path(dst)
    if dst.exists(): raise ValueError("needs a fresh scratch directory")
    def digest(b): return hashlib.sha256(b).hexdigest()
    raw=Path(manifest).read_bytes()
    if digest(raw)!="c851618df73a50ead944bd4eb766e20077c1bf1ad1791935a265724c96752ae5": raise ValueError("validation manifest changed")
    spec=json.loads(raw)
    actual={str(f.relative_to(src)) for f in (src/"ios").rglob("*") if f.is_file() or f.is_symlink()}
    if actual!={k for k in spec if k.startswith("ios/")}: raise ValueError("iOS file set differs. Use a clean source export.")
    dst.mkdir()
    for k,(sha,mode) in spec.items():
        f=src/k
        if f.resolve(strict=True)!=f or not f.is_file(): raise ValueError("invalid source "+k)
        data=f.read_bytes()
        if digest(data)!=sha: raise ValueError("source mismatch "+k)
        target=dst/k
        target.parent.mkdir(exist_ok=True,parents=True)
        target.write_bytes(data)
        target.chmod(mode)
    print("Matched",len(spec),"reviewed files.")
if __name__=="__main__":stage(sys.argv[1],sys.argv[2],Path(__file__).with_name("native.json"))
