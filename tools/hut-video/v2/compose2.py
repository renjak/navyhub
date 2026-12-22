#!/usr/bin/env python3
"""Compose the HUT v2 picture: stabilised opening, theme-ordered middle, original closing. Reads prepared clips (prep2.py), blends dissolves, writes video-only mp4.
Frame numbers are on the source timeline (82.012 s, 2460 frames, 29.9956 fps); the audio track is kept as is (mix is built separately)."""
import cv2, numpy as np, subprocess, sys, os, json
import os as _os; WORK = _os.environ.get("HUT_WORK", _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "..", "work")); WORK = _os.path.abspath(WORK); EDIT = _os.path.join(WORK, "edit"); os.makedirs(os.path.join(EDIT, "clips"), exist_ok=True); os.chdir(EDIT)
FPSS = "615000/20503"; NT = 2460; W, H = 1280, 720
OUT = sys.argv[1] if len(sys.argv) > 1 else "video-v2.mp4"
# (clip, T start frame, planned frames, dissolve-in frames)
FIXED = [("A2a", 0, 56, 0), ("A1", 56, 43, 0), ("A2b", 99, 80, 0), ("B", 179, 167, 0),
         ("D", 342, 40, 4), ("GAR", 378, 32, 4), ("G", 406, 28, 4), ("HI", 434, 172, 0)]
# action + cinema chain, positions follow from (frames, dissolve-in) so the chain ends exactly where the closing block (source 1117..) fades in
CHAIN = [("N2", 40, 0), ("N4", 40, 0), ("N3", 16, 0), ("K", 107, 6), ("O1", 30, 0), ("P", 92, 6), ("L", 41, 6), ("O2", 29, 6),
         ("J1", 42, 6), ("J2", 45, 0), ("J3", 67, 0)]
EDL = list(FIXED); _t = 606
for _n, _m, _d in CHAIN:
    _t -= _d; EDL.append((_n, _t, _m, _d)); _t += _m
assert _t == 1125, _t
EDL.append(("Q", 1117, 1343, 8))
FADE_IN = 18
class Clip:
    def __init__(s, name):
        s.name = name; s.frames = []
        if name == "GAR": return
        c = cv2.VideoCapture(f"clips/{name}.mkv")
        while True:
            ok, f = c.read()
            if not ok: break
            s.frames.append(f)
        c.release()
    def get(s, k):
        if s.name == "GAR": return gar(k)
        return s.frames[min(k, len(s.frames) - 1)]
def gar_frame():
    p = "clips/gar_src.png"
    if not os.path.exists(p): subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", "../src.mp4", "-vf", "select=eq(n\\,416)", "-frames:v", "1", p], check=True)
    return cv2.imread(p)
_G = None
def gar(k, n=32, z0=1.0, z1=1.075, cx=0.50 * W, cy=0.62 * H):
    global _G
    if _G is None: _G = gar_frame()
    t = min(1.0, k / (n - 1)); t = t * t * (3 - 2 * t)           # smoothstep
    s = z0 + (z1 - z0) * t
    M = np.array([[s, 0, cx * (1 - s)], [0, s, cy * (1 - s)]], np.float32)
    return cv2.warpAffine(_G, M, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
def make_clips():
    # H/I and the closing are straight cuts of the source
    for name, a, b in (("HI", 434, 606), ("Q", 1117, 2460)):
        if not os.path.exists(f"clips/{name}.mkv"):
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", "../src.mp4", "-vf", f"trim=start_frame={a}:end_frame={b},setpts=PTS-STARTPTS", "-an", "-c:v", "libx264", "-crf", "8", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-r", FPSS, f"clips/{name}.mkv"], check=True)
make_clips()
clips = {n: Clip(n) for n in {e[0] for e in EDL}}
for n, c in clips.items():
    if n != "GAR": print(f"{n:4s} {len(c.frames)} frames", flush=True)
enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", FPSS, "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", "15",
                        "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.1", "-movflags", "+faststart", "-r", FPSS, OUT], stdin=subprocess.PIPE)
for t in range(NT):
    act = [(n, t - s) for (n, s, m, d) in EDL if s <= t < s + m]
    assert act, f"no clip at frame {t}"
    n1, k1 = act[0]
    if len(act) == 1: f = clips[n1].get(k1).astype(np.float32)
    else:
        assert len(act) == 2, (t, act)
        (na, ka), (nb, kb) = act
        d = next(d for (n, s, m, d) in EDL if n == nb)
        a = min(1.0, (kb + 0.5) / d) if d else 1.0
        f = clips[na].get(ka).astype(np.float32) * (1 - a) + clips[nb].get(kb).astype(np.float32) * a
    if t < FADE_IN: f *= (t + 1) / FADE_IN
    enc.stdin.write(np.clip(f, 0, 255).astype(np.uint8).tobytes())
enc.stdin.close(); enc.wait()
print("wrote", OUT, os.path.getsize(OUT) // 1024, "KB")
