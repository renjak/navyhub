#!/usr/bin/env python3
"""ALNAV DMS LMS video — audio mix: narration clips on the plan + soft generated music + interface sounds, music ducked
under the voice; writes mix-raw.wav (48 kHz mono) and Indonesian subtitles (SRT) timed from the pause alignment.
Usage: mix.py VO_DIR SFX_JSON OUT_DIR
  VO_DIR   : <scene>.wav (48 kHz, from finalize.py) + plan.json (scene/build-data.js: voStart, cmap, sents)
  SFX_JSON : cue times exported from the scene (export-tl.js): whoosh, scroll, click, pop, chime, end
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
    if sr != SR: x = np.interp(np.linspace(0, len(x) - 1, int(len(x) * SR / sr)), np.arange(len(x)), x).astype(np.float32)
    f = int(.012 * SR); x[:f] *= np.linspace(0, 1, f); x[-f:] *= np.linspace(1, 0, f); return x

def speech_rms(x):
    hop = int(.02 * SR); n = len(x) // hop
    r = np.sqrt(np.mean(x[: n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12)
    return float(np.sqrt(np.mean(r[r >= np.percentile(r, 95) * 10 ** (-30 / 20)] ** 2)))

# ---------- narration: every scene at the same speech level, soft peak limiting ----------
V = np.zeros(N, np.float32)
TARGET = 10 ** (-21 / 20)
for p in plan:
    x = load(os.path.join(vo_dir, p["id"] + ".wav")); x = x * (TARGET / max(1e-6, speech_rms(x)))
    x = np.tanh(x * 1.6) / 1.6 * 1.02                      # gentle saturation of the loudest peaks only
    i = int(p["voStart"] * SR); V[i:i + len(x)] += x[:max(0, N - i)]
V *= 0.80 / max(1e-6, np.abs(V).max())

# ---------- music: soft ambient pop, 90 BPM, D major; the progression and the arpeggio change per chapter ----------
BPM = 90; beat = 60 / BPM; bar = 4 * beat
def hz(m): return 440 * 2 ** ((m - 69) / 12)
PROG = {  # MIDI voicings, one chord per bar
  "A": [[50, 57, 62, 66], [47, 54, 59, 62], [43, 50, 55, 59], [45, 52, 57, 61]],   # D  Bm G  A
  "B": [[43, 50, 55, 59], [50, 57, 62, 66], [52, 55, 59, 64], [45, 52, 57, 61]],   # G  D  Em A
  "C": [[47, 54, 59, 62], [43, 50, 55, 59], [50, 57, 62, 66], [45, 52, 57, 61]],   # Bm G  D  A
}
ARP = {"A": [0, 2, 1, 3, 2, 1, 3, 2], "B": [0, 1, 2, 3, 2, 3, 1, 2], "C": [3, 2, 1, 0, 1, 2, 3, 1]}
ORDER = ["A", "A", "B", "A", "C", "B", "A", "C", "B", "A", "C", "A"]              # one entry per scene of the plan
def section_at(tt):
    k = 0
    for i, p in enumerate(plan):
        if tt >= p["start"]: k = i
    return ORDER[k % len(ORDER)], k
n_bars = int(DUR / bar) + 2
bar_sec = []
for b in range(n_bars):
    name, k = section_at(b * bar + 0.01)
    bar_sec.append((name, k))
M = np.zeros(N, np.float32)
first_bar = {}
for b, (name, k) in enumerate(bar_sec): first_bar.setdefault(k, b)
for b in range(n_bars):
    name, k = bar_sec[b]; rel = b - first_bar[k]; ch = PROG[name][rel % 4]
    t0 = b * bar; i0, i1 = int(t0 * SR), min(N, int((t0 + bar + 0.6) * SR))
    if i0 >= N: break
    tt = t[i0:i1] - t0
    # pad: detuned soft tones, slow attack
    env = np.clip(tt / 0.9, 0, 1) * np.clip((bar + 0.6 - tt) / 0.9, 0, 1)
    s = np.zeros_like(tt)
    for m in ch:
        f = hz(m)
        for det in (-0.12, 0.12): s += np.sin(2 * np.pi * f * (1 + det / 100) * tt) * 0.5 + 0.12 * np.sin(2 * np.pi * 2 * f * tt + 0.7)
    M[i0:i1] += 0.045 * s * env
    # bass: root, one octave down, on beat 1 and a soft pick-up on beat 3
    for bt, g in ((0, 0.050), (2, 0.030)):
        j0 = int((t0 + bt * beat) * SR); j1 = min(N, j0 + int(1.4 * SR))
        if j0 >= N: continue
        tb = np.arange(j1 - j0) / SR; f = hz(ch[0] - 12)
        M[j0:j1] += g * np.sin(2 * np.pi * f * tb) * np.exp(-tb * 2.2) * np.clip(tb / 0.01, 0, 1)
    # arpeggio (8th notes); the last scene and the opening leave more air (every other note)
    pat = ARP[name]; sparse = plan[k]["id"] in ("intro", "rangkuman")
    for e in range(8):
        if sparse and e % 2: continue
        ts = t0 + e * beat / 2; j0 = int(ts * SR); j1 = min(N, j0 + int(1.6 * SR))
        if j0 >= N: continue
        ta = np.arange(j1 - j0) / SR; f = hz(ch[pat[e] % 4] + 12)
        a = (np.sin(2 * np.pi * f * ta) + 0.35 * np.sin(2 * np.pi * 2 * f * ta) + 0.12 * np.sin(2 * np.pi * 3 * f * ta)) * np.exp(-ta * 3.2) * np.clip(ta / 0.006, 0, 1)
        M[j0:j1] += 0.030 * (0.55 + 0.25 * (e % 2 == 0)) * a
    # light shaker on the off-beats, very soft kick on beats 1 and 3 (not in the opening bars)
    if plan[k]["id"] != "intro":
        for e in range(8):
            j0 = int((t0 + e * beat / 2) * SR)
            if j0 >= N: continue
            if e % 2 == 1:
                Ls = int(.07 * SR); nz = rng.standard_normal(Ls).astype(np.float32); nz = np.diff(np.concatenate([[0], nz]))
                seg = nz[:max(0, N - j0)]; M[j0:j0 + len(seg)] += 0.006 * seg * np.exp(-np.arange(len(seg)) / SR * 45)
            if e % 4 == 0:
                Lk = int(.25 * SR); tk = np.arange(Lk) / SR; fk = 95 * np.exp(-tk * 18) + 45
                kick = (np.sin(2 * np.pi * np.cumsum(fk) / SR) * np.exp(-tk * 14))[:max(0, N - j0)]
                M[j0:j0 + len(kick)] += 0.05 * kick
kk = np.ones(int(.0015 * SR)) / int(.0015 * SR); M = np.convolve(M, kk, "same").astype(np.float32)
M *= np.clip(t / 2.5, 0, 1) * np.clip((DUR - t) / 4.0, 0, 1)
# ducking under the narration (smoothed envelope): the music sits clearly behind the voice and breathes in the gaps
win = int(.05 * SR); e = np.sqrt(np.convolve(V ** 2, np.ones(win) / win, "same"))
duck = np.clip(e / 0.02, 0, 1); duck = np.convolve(duck, np.ones(int(.45 * SR)) / int(.45 * SR), "same")
M *= (1 - 0.74 * duck)

# ---------- interface sounds ----------
S = np.zeros(N, np.float32)
def add(i, s, g):
    if i < 0 or i >= N: return
    S[i:i + len(s)] += g * s[:N - i]
for c in sfx.get("whoosh", []):
    L = int(1.0 * SR); n = rng.standard_normal(L).astype(np.float32)
    for _ in range(3): n = np.convolve(n, np.ones(9) / 9, "same")
    tt = np.arange(L) / L; add(max(0, int((c - 0.5) * SR)), n * np.sin(np.pi * tt) ** 2, 0.085)
for c in sfx.get("scroll", []):
    L = int(0.6 * SR); n = rng.standard_normal(L).astype(np.float32)
    for _ in range(5): n = np.convolve(n, np.ones(13) / 13, "same")
    tt = np.arange(L) / L; add(max(0, int((c - 0.3) * SR)), n * np.sin(np.pi * tt) ** 2, 0.06)
for c in sfx.get("click", []):
    L = int(.05 * SR); tt = np.arange(L) / SR
    s = (np.sin(2 * np.pi * 2200 * tt) * 0.5 + rng.standard_normal(L) * 0.3) * np.exp(-tt * 120)
    add(int(c * SR), s.astype(np.float32), 0.085)
for c in sfx.get("pop", []):
    L = int(.09 * SR); tt = np.arange(L) / SR
    s = np.sin(2 * np.pi * (760 + 500 * tt / 0.09) * tt) * np.exp(-tt * 55) * np.clip(tt / 0.004, 0, 1)
    add(int(c * SR), s.astype(np.float32), 0.022)
for c in sfx.get("chime", []):
    L = int(2.2 * SR); tt = np.arange(L) / SR; s = np.zeros(L)
    for m, d in ((74, 0), (78, .08), (81, .16), (86, .24)):
        j = int(d * SR); f = hz(m); seg = tt[: L - j]
        s[j:] += np.sin(2 * np.pi * f * seg) * np.exp(-seg * 2.4)
    add(int(c * SR), s.astype(np.float32), 0.05)

if os.environ.get("STEMS"):   # separate tracks for level checks: voice.wav, music.wav (after ducking), sfx.wav
    for name, x in (("voice", V), ("music", 0.85 * M), ("sfx", S)):
        with wave.open(os.path.join(out_dir, name + ".wav"), "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())
mix = V + 0.85 * M + S
mix = np.tanh(mix * 1.05) * 0.95
pcm = (np.clip(mix, -1, 1) * 32767).astype(np.int16)
with wave.open(os.path.join(out_dir, "mix-raw.wav"), "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())

# ---------- subtitles: normal spelling, one or two lines of <= 42 characters, timed from the alignment ----------
BACK = [("al-nav dé-em-és", "ALNAV DMS"), ("ka-er-i", "KRI"), ("bé-em-ka-gé", "BMKG"), ("pé-ha-es-té", "PHST"),
        ("nevi-hab titik ep", "navyhub.app"), ("Navy Hub dot app", "navyhub.app"), ("en-em-é-a", "NMEA"), ("giro", "gyro"), ("enam empat empat", "644")]
def clean(s):
    for a, b in BACK: s = s.replace(a, b)
    return s
def fmt(x): x = max(0.0, x); h = int(x // 3600); m = int(x % 3600 // 60); s = x % 60; return f"{h:02d}:{m:02d}:{int(s):02d},{int(round((s - int(s)) * 1000)) % 1000:03d}"
def t_at(p, c):  # time of character c of the scene text
    k = c / p["step"]; k0 = min(int(k), len(p["cmap"]) - 1); k1 = min(k0 + 1, len(p["cmap"]) - 1)
    return p["voStart"] + p["cmap"][k0] + (p["cmap"][k1] - p["cmap"][k0]) * (k - int(k))
cues = []
for p in plan:
    text = p["text"]
    for sn in p["sents"]:
        a, b = sn["a"], sn["b"]; sent = text[a:b]
        # split the sentence into chunks of at most two 42-character lines, preferably after a comma or colon
        words = [(m.start(), m.group()) for m in re.finditer(r"\S+", sent)]
        chunks, cur, cur_len = [], [], 0
        for off, wd in words:
            L = len(clean(wd))
            if cur and cur_len + 1 + L > 80: chunks.append(cur); cur, cur_len = [], 0
            cur.append((off, wd)); cur_len += L + (1 if cur_len else 0)
            if cur_len > 50 and wd[-1] in ",;:" : chunks.append(cur); cur, cur_len = [], 0
        if cur: chunks.append(cur)
        if len(chunks) > 1 and sum(len(w) for _, w in chunks[-1]) < 14:      # no orphan last chunk
            chunks[-2] += chunks[-1]; chunks.pop()
        for ci, ck in enumerate(chunks):
            c0 = a + ck[0][0]; c1 = a + ck[-1][0] + len(ck[-1][1])
            t0 = p["voStart"] + sn["t0"] if ci == 0 else t_at(p, c0)
            t1 = p["voStart"] + sn["t1"] if ci == len(chunks) - 1 else t_at(p, c1)
            line = clean(" ".join(w for _, w in ck)); ws = line.split()
            if len(line) > 42 and len(ws) > 1:                                   # two balanced lines, word order kept
                best = min(range(1, len(ws)), key=lambda i: (max(len(" ".join(ws[:i])), len(" ".join(ws[i:]))) > 42, abs(len(" ".join(ws[:i])) - len(" ".join(ws[i:])))))
                line = " ".join(ws[:best]) + "\n" + " ".join(ws[best:])
            cues.append([t0, max(t1 + 0.15, t0 + 0.9), line])
for i in range(len(cues) - 1): cues[i][1] = min(cues[i][1], cues[i + 1][0] - 0.04)
with open(os.path.join(out_dir, "panduan-alnav-dms.srt"), "w", encoding="utf-8") as f:
    for i, (a, b, s) in enumerate(cues, 1): f.write(f"{i}\n{fmt(a)} --> {fmt(b)}\n{s}\n\n")
print("mix-raw.wav", round(DUR, 2), "s;", len(cues), "subtitle cues; longest line", max(len(l) for _, _, s in cues for l in s.split("\n")))
