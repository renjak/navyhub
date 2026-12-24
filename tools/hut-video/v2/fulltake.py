#!/usr/bin/env python3
"""Record the whole narration as ONE continuous take per attempt (smoother than sentence-by-sentence), then split it at the longest
pauses into s1..sN. Usage: HUT_WORK=<work dir> HUT_VOICE=Algenib python3 fulltake.py <out dir> <take numbers, e.g. 1,2,3> <vo2 keys...>
Writes full-<n>.wav and s<k>-<n>.wav (24 kHz mono, TTS click/noise trailer removed). Existing takes are not re-recorded (quota).
Always transcribe every piece afterwards: a take can sound fine and still say the ship's name wrong."""
import base64, os, sys, time, wave
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import vo2, say
out, takes, keys = sys.argv[1], [int(v) for v in sys.argv[2].split(",")], sys.argv[3:]
os.makedirs(out, exist_ok=True)
text = "\n\n".join(vo2.SEGS[k] for k in keys)

def save(path, x, sr):
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(x.astype(np.int16).tobytes())

for i in takes:
    path = f"{out}/full-{i}.wav"
    if not os.path.exists(path):
        body = {"contents": [{"parts": [{"text": text}]}], "generationConfig": {"responseModalities": ["AUDIO"],
                "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": vo2.VOICE}}}}}
        d = say.post(vo2.MODEL, body, timeout=420)
        x = np.frombuffer(base64.b64decode(d["candidates"][0]["content"]["parts"][0]["inlineData"]["data"]), np.int16).copy()
        if np.sqrt(np.mean((x[-3960:] / 32768.0) ** 2)) > 0.2: x = x[:-3960]
        x[:72] = 0; save(path, x, 24000); time.sleep(5)
    with wave.open(path) as w:
        sr = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), np.int16)
    fr = sr // 100; n = len(x) // fr
    on = 20 * np.log10(np.sqrt(((x[:n * fr] / 32768.0).reshape(n, fr) ** 2).mean(1)) + 1e-12) > -46
    idx = np.where(on)[0]; a, b = idx[0], idx[-1] + 1
    pauses = []; k = a
    while k < b:
        if not on[k]:
            j = k
            while j < b and not on[j]: j += 1
            if j - k >= 15: pauses.append((j - k, k, j))
            k = j
        else: k += 1
    cuts = sorted(sorted(pauses, reverse=True)[:len(keys) - 1], key=lambda p: p[1])
    bounds = [a] + [v for p in cuts for v in (p[1], p[2])] + [b]
    for m in range(len(keys)):
        s, e = bounds[2 * m], bounds[2 * m + 1]
        save(f"{out}/s{m + 1}-{i}.wav", x[max(0, s - 4) * fr:(e + 14) * fr], sr)
        print("take %d s%d %.2f s" % (i, m + 1, (e - s) / 100), flush=True)
