#!/usr/bin/env python3
"""Prepare the chosen narration takes for the mix: trim the silence at both ends, bring every scene to one common
pace (high-quality time-stretch, at most a few percent) and to one common register (formant-preserving pitch shift of
at most about one semitone: takes of long passages come out lower than short ones), then resample to 48 kHz.
Usage: finalize.py SRC_DIR OUT_DIR [target_cps] [target_f0_hz]        env TARGET_F0 (default 204), NO_PITCH=1 to skip
  SRC_DIR/<scene>.wav (24 kHz takes from narrate_best.py) -> OUT_DIR/<scene>.wav (48 kHz) + durations.json + pace.json
The pace is characters per voiced second (say.pace). Default target = median of the scenes; change limited to -6..+8 %."""
import sys, os, json, wave, subprocess
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import say, prosody
src, out = sys.argv[1], sys.argv[2]
TARGET_F0 = float(sys.argv[4]) if len(sys.argv) > 4 else float(os.environ.get("TARGET_F0", "204"))
os.makedirs(out, exist_ok=True)
script = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "script.json")))["scenes"]
PAD = 0.12
def trimmed(path):
    w = wave.open(path); sr = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    hop = int(0.01 * sr); n = len(x) // hop
    rms = np.sqrt(np.mean(x[: n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12); on = np.where(rms >= np.percentile(rms, 95) * 10 ** (-34 / 20))[0]
    a = max(0, on[0] * hop - int(PAD * sr)); b = min(len(x), (on[-1] + 1) * hop + int(PAD * sr))
    return x[a:b], sr
paces = {}
for sc in script:
    p = os.path.join(src, sc["id"] + ".wav")
    if os.path.exists(p): paces[sc["id"]] = say.pace(p, sc["text"])
target = float(sys.argv[3]) if len(sys.argv) > 3 and float(sys.argv[3]) > 0 else float(np.median(list(paces.values())))
durs, rep = {}, {}
for sc in script:
    sid = sc["id"]
    if sid not in paces: print("missing", sid); continue
    x, sr = trimmed(os.path.join(src, sid + ".wav"))
    tmp = os.path.join(out, "_" + sid + ".wav")
    with wave.open(tmp, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())
    f = float(np.clip(target / paces[sid], 0.94, 1.08))
    if abs(f - 1) < 0.012: f = 1.0
    st0 = prosody.stats(tmp); f0 = st0["f0"] if st0 else TARGET_F0
    semis = 0.0 if os.environ.get("NO_PITCH") else float(np.clip(12 * np.log2(TARGET_F0 / f0), -0.8, 1.4))
    if abs(semis) < 0.3: semis = 0.0
    rb = []
    if f != 1.0: rb.append(f"tempo={f:.4f}")
    if semis: rb.append(f"pitch={2 ** (semis / 12):.5f}")
    af = (("rubberband=" + ":".join(rb) + ":formant=preserved:pitchq=quality,") if rb else "") + "highpass=f=70,aresample=48000:resampler=soxr"
    dst = os.path.join(out, sid + ".wav")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", tmp, "-af", af, "-ac", "1", "-c:a", "pcm_s16le", dst], check=True)
    os.remove(tmp)
    w = wave.open(dst); durs[sid] = round(w.getnframes() / w.getframerate(), 3)
    st1 = prosody.stats(dst)
    rep[sid] = {"pace_before": round(paces[sid], 2), "tempo": round(f, 4), "pace_after": round(say.pace(dst, sc["text"]), 2), "dur": durs[sid],
                "f0_before": round(f0, 1), "semitones": round(semis, 2), "f0_after": round(st1["f0"], 1) if st1 else None, "range_after": round(st1["st_range"], 2) if st1 else None}
    print(f"{sid:11s} pace {paces[sid]:5.2f} -> x{f:.3f} -> {rep[sid]['pace_after']:5.2f} | F0 {f0:5.1f} Hz {semis:+.2f} st -> {rep[sid]['f0_after']} Hz, range {rep[sid]['range_after']} st | {durs[sid]:6.2f}s")
json.dump(durs, open(os.path.join(out, "durations.json"), "w"), indent=1)
json.dump({"target": round(target, 2), "target_f0": TARGET_F0, "scenes": rep}, open(os.path.join(out, "pace.json"), "w"), indent=1)
print(f"target pace {target:.2f} cps; narration total {sum(durs.values()):.1f}s")
