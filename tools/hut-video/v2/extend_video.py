#!/usr/bin/env python3
"""extend_video.py <newest cut> <earlier cut> <out.mp4> : lengthen the owner's 82.7 s cut to 90.00 s (4500 frames at 50 fps), frame-exact.
Recipe (frame numbers by decode order; R = newest cut, O = the owner's earlier 96 s cut):
  +103  cannon-firing shot from O, placed where O had it (after the hull-number pass, before the cannon scene)
  +12   hold of the still photo "boat at night",  +12 hold of the still photo "detained on boat"
  +113  O's version of the flash transition with the "hailing" shot the newest cut dropped; the aerial shot then starts clean as in O
  = +240 frames (4.800 s = three bars of the music) before the crew chant;  +126 frames hold of the static end card.
Picture is re-encoded once (x264 CRF 16); nothing else is touched."""
import sys, subprocess, numpy as np
R, O, OUT = sys.argv[1:4]; W, H = 1280, 720; FB = W * H * 3 // 2
RECIPE = [("R", 0, 1264), ("O", 926, 1029), ("R", 1264, 1675), ("hold", 1674, 12), ("R", 1675, 1711), ("hold", 1710, 12), ("R", 1711, 1791),
          ("O", 1362, 1502), ("R", 1818, 4070), ("hold", 4069, 126), ("R", 4070, 4134)]
def grab(p, a, b):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-vf", f"select='between(n,{a},{b - 1})'", "-fps_mode", "passthrough", "-pix_fmt", "yuv420p", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    assert len(raw) == (b - a) * FB, (len(raw) / FB, b - a); return [raw[i * FB:(i + 1) * FB] for i in range(b - a)]
old = {(a, b): grab(O, a, b) for k, a, b in RECIPE if k == "O"}
dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", R, "-fps_mode", "passthrough", "-pix_fmt", "yuv420p", "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "yuv420p", "-s", f"{W}x{H}", "-r", "50", "-i", "-", "-an", "-c:v", "libx264", "-preset", "slow", "-crf", "16",
                        "-profile:v", "high", "-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv", "-movflags", "+faststart", OUT], stdin=subprocess.PIPE)
pos = 0; cur = None; n = 0; log = []
def ref(i):                       # sequential reader of the newest cut
    global pos, cur
    while pos <= i:
        cur = dec.stdout.read(FB); assert len(cur) == FB, "newest cut ended at frame %d" % pos; pos += 1
    assert pos == i + 1; return cur
def luma(b): return np.frombuffer(b, np.uint8, W * H).astype(np.float32)
prev = None
for k, a, b in RECIPE:
    start = n
    if k == "R":
        for i in range(a, b): f = ref(i); enc.stdin.write(f); n += 1
        first = None
    elif k == "O":
        fr = old[(a, b)]
        for f in fr: enc.stdin.write(f); n += 1
        if (a, b) == (1362, 1502):   # how well does the last borrowed aerial frame continue into the newest cut?
            nxt = ref(1818 - 1); d_join = float(np.abs(luma(fr[-1]) - luma(nxt)).mean()); log.append("aerial join: last borrowed frame vs the frame it replaces: mean abs luma diff %.2f (mean %.1f vs %.1f)" % (d_join, luma(fr[-1]).mean(), luma(nxt).mean()))
    else:
        f = ref(a) if pos == a + 1 else None; assert f is not None, (k, a, pos)
        for _ in range(b): enc.stdin.write(f); n += 1
    log.append("%-4s %5d..%-5d -> new frames %5d..%-5d (%6.2f-%6.2f s)" % (k, a, (b - 1) if k != "hold" else a, start, n - 1, start / 50, n / 50))
rest = dec.stdout.read(FB); assert rest == b"", "newest cut has frames after the recipe"
enc.stdin.close(); assert enc.wait() == 0; dec.wait()
print("\n".join(log)); print("frames written:", n, "= %.2f s" % (n / 50))
