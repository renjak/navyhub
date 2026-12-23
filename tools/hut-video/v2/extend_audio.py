#!/usr/bin/env python3
"""extend_audio.py <src audio/video> <out.wav> <total seconds> [splice seconds]
Lengthen the music bed by exactly three bars (4.800 s at 150 bpm) by repeating the three bars before the splice point, then pad the
(already silent) end to the requested length. Without a splice time it lists the best places (where the music matches itself 4.8 s earlier)."""
import sys, subprocess, numpy as np, wave
src, out, total = sys.argv[1], sys.argv[2], float(sys.argv[3]); SR = 44100; L = int(round(4.8 * SR))
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-vn", "-ar", str(SR), "-ac", "2", "-f", "f32le", "-"], capture_output=True, check=True).stdout
a = np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64); m = a.mean(1)
def ncc(x, y): x = x - x.mean(); y = y - y.mean(); return float((x * y).sum() / (np.sqrt((x * x).sum() * (y * y).sum()) + 1e-12))
def match(t, half): P = int(t * SR); w = int(half * SR); return ncc(m[P - w:P + w], m[P - L - w:P - L + w])
if len(sys.argv) < 5:
    ts = np.arange(18, 46, 0.02); c = np.array([match(t, 0.15) for t in ts]); wide = np.array([match(t, 0.8) for t in ts])
    pk = [i for i in range(2, len(ts) - 2) if c[i] == c[i - 2:i + 3].max()]; pk.sort(key=lambda i: -(c[i] + wide[i]))
    for i in pk[:14]: print("splice at %.2f s: match +-0.15 s %.3f, +-0.8 s %.3f" % (ts[i], c[i], wide[i]))
    sys.exit()
t0 = float(sys.argv[4]); P = int(round(t0 * SR))
# move the join to the nearest zero-difference point within +-10 ms and cross-fade 30 ms
d = np.abs(m[P - 441:P + 441] - m[P - L - 441:P - L + 441]); k = np.convolve(d, np.ones(220) / 220, "same"); P += int(k.argmin()) - 441
w = int(0.015 * SR); r = np.linspace(0, 1, 2 * w)[:, None]; fi, fo = np.sin(r * np.pi / 2) ** 2, np.cos(r * np.pi / 2) ** 2
o = np.concatenate([a[:P - w], a[P - w:P + w] * fo + a[P - L - w:P - L + w] * fi, a[P - L + w:]])
assert len(o) == len(a) + L
n = int(round(total * SR)); tail = np.abs(o[n:]).max() if len(o) > n else 0.0
o = np.concatenate([o, np.zeros((max(0, n - len(o)), 2))])[:n]
pcm = (np.clip(o, -1, 1) * 32767).round().astype("<i2")
with wave.open(out, "wb") as f: f.setnchannels(2); f.setsampwidth(2); f.setframerate(SR); f.writeframes(pcm.tobytes())
print("join at %.4f s (music from %.4f s plays again), cross-fade 30 ms, local match %.3f" % (P / SR, (P - L) / SR, match(P / SR, 0.15)))
print("length %.4f s -> %.4f s; cut off at the end: peak %.6f" % (len(a) / SR, n / SR, tail))
