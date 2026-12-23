# Which footage do the owner's earlier cuts contain that the newest cut (reference) does not?  usage: match.py ref.mp4 other.mp4 [...]
import subprocess, sys, numpy as np
FPS = 10
def sig(p):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-vf", f"fps={FPS},scale=32:18,format=gray", "-f", "rawvideo", "-"], capture_output=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, 576).astype(np.float32)
ref = sig(sys.argv[1]); print("ref frames", len(ref))
for p in sys.argv[2:]:
    o = sig(p); d = np.abs(o[:, None, :] - ref[None, :, :]).mean(2); best = d.argmin(1); dist = d.min(1)
    print("\n==", p.split("/")[-2] + "/" + p.split("/")[-1], "frames", len(o))
    i = 0
    while i < len(o):
        ok = dist[i] < 7; j = i
        while j + 1 < len(o) and (dist[j + 1] < 7) == ok and (not ok or abs((best[j + 1] - best[j]) - 1) <= 3): j += 1
        if ok: print("  %6.1f-%6.1f  = ref %6.1f-%6.1f   (%.1fs vs %.1fs)" % (i / FPS, (j + 1) / FPS, best[i] / FPS, (best[j] + 1) / FPS, (j + 1 - i) / FPS, (best[j] + 1 - best[i]) / FPS))
        else: print("  %6.1f-%6.1f  NOT IN REF (%.1fs)  nearest ref %.1f dist %.1f" % (i / FPS, (j + 1) / FPS, (j + 1 - i) / FPS, best[i] / FPS, dist[i:j + 1].mean()))
        i = j + 1
