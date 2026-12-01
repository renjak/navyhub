#!/usr/bin/env python3
"""ALNAV DMS LMS video — audio mix: narration clips on the plan + soft generated music + transition/click sounds,
music ducked under the voice; writes mix.wav and Indonesian subtitles (SRT).
Usage: mix.py VO_DIR SFX_JSON OUT_DIR
  VO_DIR   : <scene>.wav from narrate.py + plan.json from scene/build-data.js
  SFX_JSON : {"whoosh":[t...], "click":[t...], "chime":[t...], "end": seconds} exported from the scene (export-tl.js)
No external music: everything is synthesised here (no copyrighted material)."""
import sys, os, json, re, wave
import numpy as np
SR = 48000
vo_dir, sfx_path, out_dir = sys.argv[1:4]
os.makedirs(out_dir, exist_ok=True)
plan = json.load(open(os.path.join(vo_dir, "plan.json")))
sfx = json.load(open(sfx_path))
DUR = float(sfx.get("end", plan[-1]["end"]))
N = int(DUR * SR); t = np.arange(N) / SR
rng = np.random.default_rng(644)

def load(p):
    w = wave.open(p); sr = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    if sr != SR: x = np.interp(np.linspace(0, len(x) - 1, int(len(x) * SR / sr)), np.arange(len(x)), x)
    f = int(.012 * SR); x[:f] *= np.linspace(0, 1, f); x[-f:] *= np.linspace(1, 0, f); return x

# ---------- narration ----------
V = np.zeros(N, np.float32)
for p in plan:
    x = load(os.path.join(vo_dir, p["id"] + ".wav")); i = int(p["voStart"] * SR); V[i:i + len(x)] += x[:max(0, N - i)]
V *= 0.89 / max(1e-6, np.abs(V).max())

# ---------- music: soft ambient pop in D major, 90 BPM, progression D - Bm - G - A ----------
BPM = 90; beat = 60 / BPM; bar = 4 * beat
def hz(m): return 440 * 2 ** ((m - 69) / 12)
CH = [[50, 57, 62, 66], [47, 54, 59, 62], [43, 50, 55, 59], [45, 52, 57, 61]]  # MIDI voicings
M = np.zeros(N, np.float32)
# pads: detuned soft tones with slow attack per bar, low-passed
for b in range(int(DUR / bar) + 2):
    t0 = b * bar; ch = CH[b % 4]
    i0, i1 = int(t0 * SR), min(N, int((t0 + bar + 0.6) * SR))
    if i0 >= N: break
    tt = t[i0:i1] - t0
    env = np.clip(tt / 0.9, 0, 1) * np.clip((bar + 0.6 - tt) / 0.9, 0, 1)
    s = np.zeros_like(tt)
    for m in ch:
        f = hz(m)
        for det in (-0.12, 0.12):
            s += np.sin(2 * np.pi * f * (1 + det / 100) * tt) * 0.5 + 0.12 * np.sin(2 * np.pi * 2 * f * tt + 0.7)
    M[i0:i1] += 0.045 * s * env
# piano-like arpeggio (8th notes), soft
arp_pat = [0, 2, 1, 3, 2, 1, 3, 2]
for k in range(int(DUR / (beat / 2)) + 1):
    t0 = k * beat / 2; b = int(t0 // bar); ch = CH[b % 4]
    m = ch[arp_pat[k % 8] % 4] + 12
    i0, i1 = int(t0 * SR), min(N, int((t0 + 1.6) * SR))
    if i0 >= N: break
    tt = t[i0:i1] - t0; f = hz(m)
    env = np.exp(-tt * 3.2) * np.clip(tt / 0.006, 0, 1)
    s = (np.sin(2 * np.pi * f * tt) + 0.35 * np.sin(2 * np.pi * 2 * f * tt) + 0.12 * np.sin(2 * np.pi * 3 * f * tt)) * env
    vel = 0.55 + 0.25 * (k % 2 == 0)
    M[i0:i1] += 0.030 * vel * s
# light shaker on off-beats + very soft kick on beats 1 and 3
for k in range(int(DUR / (beat / 2)) + 1):
    t0 = k * beat / 2; i0 = int(t0 * SR)
    if i0 >= N: break
    if k % 2 == 1:
        L = int(.07 * SR); n = rng.standard_normal(L).astype(np.float32); n = np.diff(np.concatenate([[0], n]))
        M[i0:i0 + L] += 0.006 * n[:max(0, N - i0)] * np.exp(-np.arange(L)[:max(0, N - i0)] / SR * 45)
    if k % 4 == 0:
        L = int(.25 * SR); tt = np.arange(L) / SR; f = 95 * np.exp(-tt * 18) + 45
        kick = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 14)
        M[i0:i0 + L] += 0.05 * kick[:max(0, N - i0)]
# gentle low-pass (moving average) + intro swell + outro fade
k = np.ones(int(.0015 * SR)) / int(.0015 * SR); M = np.convolve(M, k, "same").astype(np.float32)
M *= np.clip(t / 2.5, 0, 1) * np.clip((DUR - t) / 3.5, 0, 1)
# ducking under narration (smoothed envelope)
win = int(.05 * SR); e = np.sqrt(np.convolve(V ** 2, np.ones(win) / win, "same"))
duck = np.clip(e / 0.02, 0, 1); duck = np.convolve(duck, np.ones(int(.35 * SR)) / int(.35 * SR), "same")
M *= (1 - 0.72 * duck)

# ---------- sound effects ----------
S = np.zeros(N, np.float32)
def add(i, s, g):
    if i >= N: return
    S[i:i + len(s)] += g * s[:N - i]
for c in sfx.get("whoosh", []):
    L = int(1.0 * SR); n = rng.standard_normal(L).astype(np.float32)
    for _ in range(3): n = np.convolve(n, np.ones(9) / 9, "same")
    tt = np.arange(L) / L; env = np.sin(np.pi * tt) ** 2
    add(max(0, int((c - 0.5) * SR)), n * env, 0.10)
for c in sfx.get("click", []):
    L = int(.05 * SR); tt = np.arange(L) / SR
    s = (np.sin(2 * np.pi * 2200 * tt) * 0.5 + rng.standard_normal(L) * 0.3) * np.exp(-tt * 120)
    add(int(c * SR), s.astype(np.float32), 0.10)
for c in sfx.get("chime", []):
    L = int(2.2 * SR); tt = np.arange(L) / SR; s = np.zeros(L)
    for m, d in ((74, 0), (78, .08), (81, .16), (86, .24)):
        j = int(d * SR); f = hz(m); seg = tt[: L - j]
        s[j:] += np.sin(2 * np.pi * f * seg) * np.exp(-seg * 2.4)
    add(int(c * SR), s.astype(np.float32), 0.05)

mix = V + 0.85 * M + S
mix = np.tanh(mix * 1.05) * 0.95
pcm = (np.clip(mix, -1, 1) * 32767).astype(np.int16)
raw = os.path.join(out_dir, "mix-raw.wav")
with wave.open(raw, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())

# ---------- subtitles (normal spelling, ≤ 2 lines of ≤ 44 chars) ----------
BACK = [("al-nav dé-em-és", "ALNAV DMS"), ("ka-er-i", "KRI"), ("bé-em-ka-gé", "BMKG"), ("pé-ha-es-té", "PHST"),
        ("nevi-hab titik ep", "navyhub.app"), ("en-em-é-a", "NMEA"), ("giro", "gyro"), ("enam empat empat", "644")]
def clean(s):
    for a, b in BACK: s = s.replace(a, b)
    return s
def fmt(x): h = int(x // 3600); m = int(x % 3600 // 60); s = x % 60; return f"{h:02d}:{m:02d}:{int(s):02d},{int((s - int(s)) * 1000):03d}"
cues = []
for p in plan:
    text = clean(p["text"]); sents = re.findall(r"[^.!?]+[.!?]", text) or [text]
    total = sum(len(s) for s in sents); t0 = p["voStart"]
    for s in sents:
        s = s.strip(); d = p["vo"] * len(s) / total
        words, lines, cur = s.split(), [], ""
        for w_ in words:
            if len(cur) + len(w_) + 1 > 44 and cur: lines.append(cur); cur = w_
            else: cur = (cur + " " + w_).strip()
        lines.append(cur)
        chunks = [lines[i:i + 2] for i in range(0, len(lines), 2)]
        for ck in chunks:
            dd = d * sum(len(l) for l in ck) / max(1, sum(len(l) for l in lines))
            cues.append((t0, t0 + dd, "\n".join(ck))); t0 += dd
with open(os.path.join(out_dir, "panduan-alnav-dms.srt"), "w", encoding="utf-8") as f:
    for i, (a, b, s) in enumerate(cues, 1): f.write(f"{i}\n{fmt(a)} --> {fmt(b)}\n{s}\n\n")
print("mix-raw.wav", round(DUR, 2), "s;", len(cues), "subtitle cues")
