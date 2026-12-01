#!/usr/bin/env python3
"""Listen to the narration again: cut every sentence (long ones at commas) from the scene wavs, let two transcription models
write down what they hear and compare it with the script. Abbreviations must match EXACTLY (PHST is not PHSTD; the first
review missed that because say.norm() accepts a 4-letter prefix), other words fuzzily. Only differences that appear inside
the chunk are listed (the first and last word of a window can be clipped). Models disagree with each other now and then,
so look at a chunk where BOTH models differ in the same way first.
Usage: vo_review.py VO_DIR [OUT.json]     VO_DIR holds <scene>.wav (48 kHz, from finalize.py) and plan.json (build-data.js)
Env:   REVIEW_MODELS (default gemini-3.5-flash,gemini-flash-lite-latest)"""
import sys, os, re, json, io, wave, base64, time, difflib, urllib.error, concurrent.futures as cf
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "vo"))
import say, calib
VO = sys.argv[1]; OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(VO, "vo_review.json")
MODELS = os.environ.get("REVIEW_MODELS", "gemini-3.5-flash,gemini-flash-lite-latest").split(",")
plan = json.load(open(os.path.join(VO, "plan.json")))
SPOKEN = [("al-nav dé-em-és", "ALNAV DMS"), ("ka-er-i", "KRI"), ("bé-em-ka-gé", "BMKG"), ("pé-ha-es-té", "PHST"), ("nevi-hab titik ep", "navyhub.app"), ("Navy Hub dot app", "navyhub.app"),
          ("en-em-é-a", "NMEA"), ("enam empat empat", "644")]
STRICT = {"alnav", "dms", "kri", "bmkg", "phst", "nmea", "644", "gps"}          # tokens that must be heard exactly
PROMPT = ("Transkripsikan ucapan dalam audio ini kata demi kata, persis seperti yang diucapkan (jangan memperbaiki atau melengkapi). "
          "Singkatan yang dieja per huruf tulis sebagai huruf-huruf besar tanpa spasi (contoh: PHST, BMKG). Tulis hanya transkripnya.")
WAV = {}
def b64(sid, t0, t1):
    if sid not in WAV:
        w = wave.open(os.path.join(VO, sid + ".wav")); WAV[sid] = (np.frombuffer(w.readframes(w.getnframes()), np.int16), w.getframerate())
    x, sr = WAV[sid]; a = max(0, int(t0 * sr)); b = min(len(x), int(t1 * sr)); buf = io.BytesIO()
    with wave.open(buf, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(x[a:b].tobytes())
    return base64.b64encode(buf.getvalue()).decode()
def ask(model, data):
    for k in range(6):
        try:
            d = say.post(model, {"contents": [{"parts": [{"inlineData": {"mimeType": "audio/wav", "data": data}}, {"text": PROMPT}]}]}, timeout=90)
            return " ".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"]).strip()
        except urllib.error.HTTPError as e:
            if e.code == 429: time.sleep(3 * (k + 1)); continue
            return f"[HTTP {e.code}]"
        except Exception: time.sleep(1.5)
    return "[failed]"
def expected(s):
    for a, b in SPOKEN: s = s.replace(a, b)
    return s
def tokens(s):
    t = re.sub(r"[^a-z0-9 ]+", " ", s.lower().replace("-", " ")).split(); out, run = [], []
    for w in t + [""]:                                   # "p h s t" -> "phst"
        if len(w) == 1 and w.isalpha(): run.append(w); continue
        if run: out.append("".join(run)); run = []
        if w: out.append(w)
    return out
def close(e, h):
    if e == h: return True
    if e in STRICT or h in STRICT: return False
    k = min(4, len(e), len(h))
    return (k >= 3 and e[:k] == h[:k]) or difflib.SequenceMatcher(None, e, h).ratio() >= 0.8
def align(e, h):
    n, m = len(e), len(h); D = [[0] * (m + 1) for _ in range(n + 1)]; B = [[None] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1): D[i][0] = i; B[i][0] = "d"
    for j in range(m + 1): D[0][j] = j; B[0][j] = "i"
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            c = 0 if close(e[i - 1], h[j - 1]) else 1; best = (D[i - 1][j - 1] + c, "m" if c == 0 else "s")
            if D[i - 1][j] + 1 < best[0]: best = (D[i - 1][j] + 1, "d")
            if D[i][j - 1] + 1 < best[0]: best = (D[i][j - 1] + 1, "i")
            D[i][j], B[i][j] = best
    i, j, ops = n, m, []
    while i > 0 or j > 0:
        o = B[i][j]
        if o in ("m", "s"): ops.append((o, e[i - 1], h[j - 1])); i -= 1; j -= 1
        elif o == "d": ops.append(("d", e[i - 1], None)); i -= 1
        else: ops.append(("i", None, h[j - 1])); j -= 1
    return ops[::-1]
chunks = []
for p in plan:
    text = p["text"]
    for sn in p["sents"]:
        a, b = sn["a"], sn["b"]; pieces = [(a, b)]
        if sn["t1"] - sn["t0"] > 6.5:
            cuts = [a] + [a + m.end() for m in re.finditer(r"[,:;]\s", text[a:b])] + [b]; pieces = []; cur = cuts[0]
            for c in cuts[1:]:
                if calib.ctime(p["cmap"], p["step"], c) - calib.ctime(p["cmap"], p["step"], cur) >= 3.0 or c == b: pieces.append((cur, c)); cur = c
        for c0, c1 in pieces:
            t0 = calib.ctime(p["cmap"], p["step"], c0); t1 = calib.ctime(p["cmap"], p["step"], c1) if c1 < len(text) else p["vo"]
            chunks.append({"sid": p["id"], "t0": max(0, t0 - 0.25), "t1": min(p["vo"], t1 + 0.35), "text": text[c0:c1].strip(), "at": round(p["voStart"] + t0, 1)})
print(len(chunks), "chunks,", len(MODELS), "models")
with cf.ThreadPoolExecutor(10) as ex:
    futs = [ex.submit(lambda ch, m: (ch, m, ask(m, b64(ch["sid"], ch["t0"], ch["t1"]))), ch, m) for ch in chunks for m in MODELS]
    for f in cf.as_completed(futs):
        ch, m, t = f.result(); ch.setdefault("heard", {})[m] = t
json.dump(chunks, open(OUT, "w"), ensure_ascii=False, indent=1)
flag = 0
for ch in chunks:
    e = tokens(expected(ch["text"]).replace("ALNAV DMS", "alnav dms")); res = {}
    for m, t in ch["heard"].items():
        ops = align(e, tokens(t)); res[m] = [(o[1], o[2]) for k, o in enumerate(ops) if o[0] != "m" and 0 < k < len(ops) - 1]
    both = [o for o in res[MODELS[0]] if all(o in res[m] for m in MODELS[1:])]
    if both or any(res.values()):
        flag += 1; print(f"[{ch['sid']:10s} @{ch['at']:6.1f}s] {'BOTH ' if both else '     '}" + " | ".join(f"{m[7:14]} {res[m]}" for m in MODELS))
print(f"{flag} of {len(chunks)} chunks differ in some model; chunks marked BOTH differ in the same way in every model -> check these first")
