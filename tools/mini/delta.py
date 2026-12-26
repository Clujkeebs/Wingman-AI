"""Winglet update for equally sized GGUFs. WLD1, then 1 MiB blocks in order.
Each little-endian UInt32 is the number of raw DEFLATE bytes for old XOR new.
Zero copies an unchanged block. Check the exact two versions before publication.
"""
import hashlib
from pathlib import Path
import struct
import sys
import zlib

BLOCK = 1 << 20

def difference(x, y):
    return (int.from_bytes(x, "little") ^ int.from_bytes(y, "little")).to_bytes(len(y), "little")

def build(old, new, dest):
    with open(old, "rb") as a, open(new, "rb") as b, open(dest, "xb") as out:
        out.write(b"WLD1")
        while True:
            x, y = a.read(BLOCK), b.read(BLOCK)
            if len(x) != len(y):
                raise ValueError("weights must match in size")
            if not y:
                break
            data = zlib.compress(difference(x, y), level=3, wbits=-15) if x != y else b""
            out.write(struct.pack("<I", len(data)))
            out.write(data)

def verify(old, new, patch):
    with open(old, "rb") as a, open(new, "rb") as b, open(patch, "rb") as p:
        if p.read(4) != b"WLD1":
            raise ValueError("wrong format")
        while x := a.read(BLOCK):
            size, = struct.unpack("<I", p.read(4))
            if size > BLOCK * 2:
                raise ValueError("bad block")
            y = difference(x, zlib.decompress(p.read(size), -15)) if size else x
            if len(y) != len(x) or y != b.read(BLOCK):
                raise ValueError("output mismatch")
        if b.read(1) or p.read(1):
            raise ValueError("trailing data")

if __name__ == "__main__":
    old, new, patch = map(Path, sys.argv[1:])
    if not patch.exists():
        build(old, new, patch)
    verify(old, new, patch)
    for path in (old, new, patch):
        with path.open("rb") as f:
            print(path.name, path.stat().st_size, hashlib.file_digest(f, "sha256").hexdigest())
