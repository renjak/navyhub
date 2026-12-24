#!/usr/bin/env python3
"""HUT KRI Alamang-644: place the chosen narration clips on the video timeline, build the processed VO bus, duck the original audio
(music) under it with an explicit gain envelope (so the crew chant at 62-66 s is left untouched), mix, loudness-normalise, mux with the
untouched video stream. Usage: build.py [out.mp4]"""
import json, os, re, subprocess, sys, wave
import numpy as np
HERE = os.path.abspath(os.environ.get("HUT_WORK", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "work"))); os.chdir(HERE)
SR = 48000; DUR = float(os.environ.get("HUT_DUR", "82.012")); SRC = os.environ.get("HUT_SRC", "src.mp4")
OUT = sys.argv[1] if len(sys.argv) > 1 else "HUT-KRI-Alamang-644-v2.mp4"
# id, wav, speech onset in the video (s), gain dB, max internal pause (s) or None, release of the ducking after this clip (s)
VIDEO = os.environ.get("HUT_VIDEO", "edit/video-v2.mp4")
# id, wav, speech onset in the video (s), gain dB, max internal pause (s) or None, release of the ducking after this clip (s), extra ducking hold after the clip (s)
PLAN = json.loads(os.environ["HUT_PLAN"]) if os.environ.get("HUT_PLAN") else [
    ["p1", "takes2/p1-6.wav", 0.95, 0.0, None, 0.35, 0.45],
    ["c3", "takes2/c3-1.wav", 67.90, 0.0, None, 0.30, 0.0],
    ["n9", "takes2/m8-1.wav", 76.35, 0.5, None, 0.30, 0.0],
    ["n10", "takes2/n10-3.wav", 79.15, 1.0, None, 0.45, 0.0]]
MUSIC_BASE_DB = float(os.environ.get("MUS_DB", "-1.5")); DUCK_DB = float(os.environ.get("DUCK_DB", "10.5"))
LOOKAHEAD = 0.06; ATTACK = float(os.environ.get("HUT_ATTACK", "0.05")); BRIDGE = float(os.environ.get("HUT_BRIDGE", "0.60"))  # s: ducking starts before the voice, falls with this time constant, bridges gaps shorter than BRIDGE
PRE = float(os.environ.get("HUT_PRE", "0")); FADE = float(os.environ.get("HUT_FADE", "0.012"))   # s: extra ducking before each entry (release unchanged); clip fade in/out
def run(cmd, **k): return subprocess.run(cmd, capture_output=True, text=True, check=True, **k)
def load(path):
    w = wave.open(path); x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float64) / 32768; return x, w.getframerate()
def clean_take(x, sr, name=""):
    """Gemini TTS (22 Dec 2026) appends 3960 samples (0.165 s) of full-scale garbage after the speech and starts with a ~1 ms click.
    Strip the trailer (only when it matches the signature) and silence the first 3 ms."""
    n_tail = int(round(0.165 * sr)); x = x.copy()
    if len(x) > n_tail + sr // 10 and np.abs(x[-n_tail:]).max() > 0.8 and np.abs(x[-n_tail - int(0.02 * sr):-n_tail]).max() < 0.3: x = x[:-n_tail]
    else: print("WARNING: no TTS trailer found in", name)
    x[:int(0.003 * sr)] = 0.0
    return x
def deess(x, sr, split=(4200.0, 5600.0), thr_rel_db=-11.0, ratio=3.0, max_red_db=7.0):
    """Gentle split-band de-esser (zero phase). The band above ~5 kHz is turned down only while its level exceeds
    (active speech RMS + thr_rel_db); at most max_red_db. Returns (y, reduction_dB_per_sample)."""
    n = len(x); X = np.fft.rfft(x); f = np.fft.rfftfreq(n, 1 / sr)
    w = np.clip((f - split[0]) / (split[1] - split[0]), 0, 1); w = 0.5 - 0.5 * np.cos(np.pi * w)
    hf = np.fft.irfft(X * w, n); lf = x - hf
    k = int(0.004 * sr); env = np.sqrt(np.convolve(hf ** 2, np.ones(k) / k, mode="same") + 1e-12)
    fr = int(0.02 * sr); m = n // fr; rms = np.sqrt(np.mean(x[:m * fr].reshape(m, fr) ** 2, axis=1)); ref = np.sqrt(np.mean(rms[rms > 0.02] ** 2)) if (rms > 0.02).any() else 0.1
    over = 20 * np.log10(env / (ref * 10 ** (thr_rel_db / 20)) + 1e-12); red = np.clip(over * (1 - 1 / ratio), 0, max_red_db)
    # smooth the gain: fast attack (1 ms), slower release (35 ms), run at 1 kHz control rate
    c = int(sr / 1000); r = red[:n // c * c].reshape(-1, c).max(axis=1); g = np.zeros(len(r)); cur = 0.0
    for i in range(len(r)):
        tau = 0.001 if r[i] > cur else 0.035
        cur += (r[i] - cur) * (1 - np.exp(-0.001 / tau)); g[i] = cur
    ga = np.interp(np.arange(n) / sr, (np.arange(len(g)) + 0.5) / 1000, g)
    return lf + hf * 10 ** (-ga / 20), ga
def to48(x, sr):
    if sr == SR: return x
    p = subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "f64le", "-ar", str(sr), "-ac", "1", "-i", "-", "-f", "f64le", "-ar", str(SR), "-ac", "1", "-af", "aresample=resampler=soxr", "-"],
                       input=x.astype("<f8").tobytes(), capture_output=True, check=True)
    return np.frombuffer(p.stdout, "<f8")
def frames_db(x, fr):
    n = len(x) // fr; return 20 * np.log10(np.sqrt(np.mean(x[:n * fr].reshape(n, fr) ** 2, axis=1)) + 1e-12)
def trim(x, thr_db=-46, lead=0.04, tail=0.14):
    fr = int(SR * 0.01); db = frames_db(x, fr); idx = np.where(db > thr_db)[0]
    a = max(0, idx[0] * fr - int(lead * SR)); b = min(len(x), (idx[-1] + 1) * fr + int(tail * SR)); return x[a:b], (idx[0] * fr - a) / SR
def shorten_pauses(x, max_pause, thr_db=-46, xf=0.012):
    """cut the middle out of silences longer than max_pause (keeps the speech untouched)"""
    fr = int(SR * 0.01); db = frames_db(x, fr); on = db > thr_db; out = []; i = 0; n = len(db); pos = 0
    while i < n:
        if on[i]: i += 1; continue
        j = i
        while j < n and not on[j]: j += 1
        if (j - i) * 0.01 > max_pause and i > 0 and j < n:
            keep = int(max_pause * 100); cut_a = (i + keep // 2) * fr; cut_b = (j - (keep - keep // 2)) * fr
            out.append(x[pos:cut_a]); pos = cut_b;
        i = j
    out.append(x[pos:])
    if len(out) == 1: return x
    f = int(xf * SR); y = out[0]
    for seg in out[1:]:
        fo = np.linspace(1, 0, f); fi = 1 - fo; y = np.concatenate([y[:-f], y[-f:] * fo + seg[:f] * fi, seg[f:]])
    return y
bus = np.zeros(int(round(DUR * SR))); act = np.zeros(len(bus), bool); timeline = []
rel = np.full(int(DUR * 1000) + 1, 0.30)                        # per-ms release time of the ducking
for sid, path, onset, gdb, maxp, release, hold in PLAN:
    x, sr = load(path); x = clean_take(x, sr, path); x = to48(x, sr); x, lead = trim(x)
    if maxp: x = shorten_pauses(x, maxp); x, lead = trim(x)
    fr = int(SR * 0.02); v = frames_db(x, fr); v = 10 ** (v / 20); loud = np.sqrt(np.mean(v[v > np.percentile(v, 35)] ** 2))
    x = x * (0.095 / loud) * 10 ** (gdb / 20)
    f = int(FADE * SR); x[:f] *= np.linspace(0, 1, f); x[-f:] *= np.linspace(1, 0, f)
    start = int(round((onset - lead) * SR)); end = start + len(x); assert 0 <= start and end <= len(bus), (sid, start, end, len(bus))
    assert not act[start:end].any(), f"{sid} overlaps another clip"
    bus[start:end] += x
    hold_n = int(hold * SR)
    d = frames_db(x, int(SR * 0.01)) > -50; mask = np.repeat(d, int(SR * 0.01)); act[start:start + len(mask)] |= mask
    if hold_n: act[end:end + hold_n] = True
    e = onset + (len(x) / SR - lead); timeline.append((sid, path, round(onset, 2), round(e, 2)))
    k = int(e * 1000); rel[k:k + 3000] = np.where(np.arange(len(rel[k:k + 3000])) < int(release * 1000) + 900, release, rel[k:k + 3000])
print("segment  take                         onset   end")
for t in timeline: print("%-8s %-28s %6.2f %6.2f" % t)
gaps = [timeline[i + 1][2] - timeline[i][3] for i in range(len(timeline) - 1)]; print("gaps between clips:", " ".join(f"{g:.2f}" for g in gaps))
json.dump(timeline, open("timeline2.json", "w"))
raw = "vo-raw.wav"
with wave.open(raw, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(bus, -1, 1) * 32767).astype(np.int16).tobytes())
# ---- VO chain: EQ + compression (ffmpeg), light room reverb (numpy), two-pass loudnorm to -16 LUFS
EQ = os.environ.get("HUT_EQ") or "highpass=f=85,lowpass=f=15000,equalizer=f=250:t=q:w=1:g=-1.5,equalizer=f=3200:t=q:w=1:g=2.2,acompressor=threshold=0.0501:ratio=3:attack=8:release=150:makeup=1"
run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-af", EQ, "-ar", str(SR), "-ac", "1", "vo-eq.wav"])
x, _ = load("vo-eq.wav")
if os.environ.get("HUT_DEESS", "0") != "0":      # "thr_rel_dB,ratio,max_reduction_dB", e.g. "-4,4,8"; "0" = off (v2 was built without)
    _t, _r, _m = (float(v) for v in os.environ["HUT_DEESS"].split(","))
    x, _ga = deess(x, SR, thr_rel_db=_t, ratio=_r, max_red_db=_m); print("de-esser: max reduction %.1f dB, active %.1f s" % (_ga.max(), (_ga > 1.0).sum() / SR))
rng = np.random.default_rng(7); n = int(0.95 * SR); t = np.arange(n) / SR
spec = rng.standard_normal(n // 2 + 1) + 1j * rng.standard_normal(n // 2 + 1); fq = np.fft.rfftfreq(n, 1 / SR)
band = np.exp(-0.5 * (np.log2(np.maximum(fq, 1) / 1400) / 1.5) ** 2); ir = np.fft.irfft(spec * band, n) * np.exp(-6.9 * t / 0.55)
ir = np.concatenate([np.zeros(int(0.014 * SR)), ir]); ir /= np.sqrt(np.sum(ir ** 2))
N = 1 << int(np.ceil(np.log2(len(x) + len(ir)))); wet = np.fft.irfft(np.fft.rfft(x, N) * np.fft.rfft(ir, N), N)[:len(x)]
vo = x + 0.10 * wet
# loudnorm (dynamic mode) ramps its gain up after leading silence, which made the first sentence 8-10 dB too quiet when the narration
# started at 8 s. Normalise the VO bus without the leading silence and pad it back afterwards.
LEAD = max(0, int((min(t[2] for t in timeline) - 0.5) * SR))
with wave.open("vo-pre.wav", "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(vo[LEAD:], -1, 1) * 32767).astype(np.int16).tobytes())
def lnj(path, I, TP, LRA):
    r = run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", f"loudnorm=I={I}:TP={TP}:LRA={LRA}:print_format=json", "-f", "null", "-"]).stderr
    return json.loads(r[r.rindex("{"):r.rindex("}") + 1])
def ln2(src, dst, I, TP, LRA, pcm="pcm_s16le", ac=1):
    j = lnj(src, I, TP, LRA)
    af = (f"loudnorm=I={I}:TP={TP}:LRA={LRA}:measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}:measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true")
    run(["ffmpeg", "-y", "-loglevel", "error", "-i", src, "-af", af, "-ar", str(SR), "-ac", str(ac), "-c:a", pcm, dst]); return j, lnj(dst, I, TP, LRA)
j, k = ln2("vo-pre.wav", "vo.wav", float(os.environ.get("VO_LUFS", "-17.5")), -1.5, 7)
print("VO bus  before I=%s TP=%s | after I=%s TP=%s LRA=%s" % (j["input_i"], j["input_tp"], k["input_i"], k["input_tp"], k["input_lra"]))
if LEAD:
    with wave.open("vo.wav") as w: _vo = np.frombuffer(w.readframes(w.getnframes()), np.int16)
    with wave.open("vo.wav", "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(np.concatenate([np.zeros(LEAD, np.int16), _vo]).tobytes())
# ---- original audio (music): EQ pocket for the voice, then the explicit ducking envelope
run(["ffmpeg", "-y", "-loglevel", "error", "-i", SRC, "-vn", "-af", "aresample=48000,equalizer=f=2800:t=q:w=0.9:g=-2.5", "-ac", "2", "-c:a", "pcm_f32le", "mus.wav"])
m = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", "mus.wav", "-f", "f32le", "-ac", "2", "-"], capture_output=True, check=True).stdout
mus = np.frombuffer(m, "<f4").reshape(-1, 2).astype(np.float64); L = len(bus); mus = np.pad(mus, ((0, max(0, L - len(mus))), (0, 0)))[:L]
# control rate 1 kHz
ms = int(SR / 1000); a1 = act[:len(act) // ms * ms].reshape(-1, ms).any(axis=1)
# bridge short gaps
i = 0; n1 = len(a1)
while i < n1:
    if a1[i]: i += 1; continue
    j2 = i
    while j2 < n1 and not a1[j2]: j2 += 1
    if i > 0 and j2 < n1 and (j2 - i) < BRIDGE * 1000: a1[i:j2] = True
    i = j2
if PRE > 0:
    for _i in np.nonzero(a1[1:] & ~a1[:-1])[0]: a1[max(0, _i - int(PRE * 1000)):_i + 1] = True
if os.environ.get("HUT_NODUCK"):   # "from,to" s: never lower the source here (crew chant), whatever the pre-ducking says
    _a, _b = (int(float(v) * 1000) for v in os.environ["HUT_NODUCK"].split(",")); a1[_a:_b] = False
tgt = np.where(a1, -DUCK_DB, 0.0); la = int(LOOKAHEAD * 1000); tgt = np.concatenate([tgt[la:], np.full(la, 0.0)])
g = np.zeros(n1); cur = 0.0
for i in range(n1):
    tau = ATTACK if tgt[i] < cur else rel[min(i, len(rel) - 1)]
    cur += (tgt[i] - cur) * (1 - np.exp(-0.001 / max(tau, 1e-3))); g[i] = cur
gain = 10 ** ((g + MUSIC_BASE_DB) / 20); gain_a = np.interp(np.arange(L) / SR, (np.arange(n1) + 0.5) / 1000, gain)
voice, _ = load("vo.wav"); voice = np.pad(voice, (0, max(0, L - len(voice))))[:L]
fin = int(0.12 * SR); mus[:fin] *= np.linspace(0, 1, fin)[:, None]
mix = mus * gain_a[:, None] + voice[:, None]
with wave.open("mix-pre.wav", "wb") as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(mix, -1, 1) * 32767).astype(np.int16).reshape(-1).tobytes())
j, k = ln2("mix-pre.wav", "mix-final.wav", -14.0, -1.5, 9, ac=2)
print("MIX     before I=%s TP=%s LRA=%s | after I=%s TP=%s LRA=%s" % (j["input_i"], j["input_tp"], j["input_lra"], k["input_i"], k["input_tp"], k["input_lra"]))
# how flat was the final loudness stage? (gain mix-final / mix-pre per second, where there is signal)
_a, _ = load("mix-pre.wav"); _b, _ = load("mix-final.wav"); _w = 2 * SR; _n = min(len(_a), len(_b)) // _w   # interleaved stereo: 2*SR samples = 1 s
_r = lambda y, i: np.sqrt(np.mean(y[i * _w:(i + 1) * _w] ** 2)) + 1e-9
_g = [20 * np.log10(_r(_b, i) / _r(_a, i)) for i in range(_n) if _r(_a, i) > 0.01]
print("final loudness stage gain per second: min %.1f dB, median %.1f dB, max %.1f dB" % (min(_g), float(np.median(_g)), max(_g)))
FINAL = "mix-final.wav"
if os.environ.get("HUT_BOOST_DB"):   # louder master than the -14 LUFS mix, peaks held by a limiter
    FINAL = "mix-loud.wav"; run(["ffmpeg", "-y", "-loglevel", "error", "-i", "mix-final.wav", "-af", "volume=%sdB,alimiter=limit=0.84:attack=5:release=90:level=false" % os.environ["HUT_BOOST_DB"], "-ar", str(SR), "-c:a", "pcm_s16le", FINAL])
run(["ffmpeg", "-y", "-loglevel", "error", "-i", VIDEO, "-i", FINAL, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "2",
     "-movflags", "+faststart", "-t", str(DUR), "-metadata", "title=HUT ke-13 KRI Alamang-644", OUT])
print("wrote", OUT, os.path.getsize(OUT) // 1024, "KB")
# music level report under the voice
db = lambda a: 20 * np.log10(np.sqrt(np.mean(a ** 2)) + 1e-12)
print("seg   music-gain-under-voice(dB)")
for sid, _, a, b in timeline:
    A, B = int(a * SR), int(b * SR); print(f"{sid:4s} {20 * np.log10(np.mean(gain_a[A:B])):6.1f}")
CHANT = os.environ.get("HUT_CHANT", "62,66" if 81.5 < DUR < 82.5 else "")  # "from,to" in seconds: crew chant in the source that no narration may cover
if CHANT:
    c0, c1 = [float(v) for v in CHANT.split(",")]; cw = (int(c0 * SR), int(c1 * SR))
    print("chant window %.2f-%.2f s gain: %.1f dB (should be about %.1f)" % (c0, c1, 20 * np.log10(np.mean(gain_a[cw[0]:cw[1]])), MUSIC_BASE_DB))
    for sid, _, a, b in timeline:
        if a < c1 and b > c0: print("WARNING: narration clip %s (%.2f-%.2f) overlaps the chant window" % (sid, a, b))
