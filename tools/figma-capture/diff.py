"""Pixel-diff live screenshots against renders of the frozen HTML."""
import sys
from PIL import Image
import numpy as np

d = sys.argv[1] if len(sys.argv) > 1 else "out/"
for s in ["desktop", "ipad-l", "ipad-p", "phone"]:
    a = Image.open(d + f"live-{s}.png").convert("RGB")
    b = Image.open(d + f"frozen-{s}.png").convert("RGB")
    w, h = min(a.size[0], b.size[0]), min(a.size[1], b.size[1])
    A = np.asarray(a.crop((0, 0, w, h))).astype(int)
    B = np.asarray(b.crop((0, 0, w, h))).astype(int)
    diff = np.abs(A - B).max(axis=2)
    bad = diff > 40
    rows = np.where(bad.mean(axis=1) > 0.02)[0]
    print(f"{s}: live {a.size} frozen {b.size} | pixels >40: {bad.mean()*100:.2f}% | mean abs {np.abs(A-B).mean():.2f}"
          f" | rows with >2% bad: {len(rows)}" + (f" (first {rows[:1]}, last {rows[-1:]})" if len(rows) else ""))
    Image.fromarray((bad * 255).astype("uint8")).save(d + f"diff-{s}.png")
