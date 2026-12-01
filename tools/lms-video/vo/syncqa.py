#!/usr/bin/env python3
"""Independent check of the word timing used by the storyboard (vo/align.py -> plan.json cmap).
The storyboard triggers its highlights at at("scene","phrase") = cmap time of the phrase. This script takes every such
anchor of scene/timeline.js (up to PER scenes anchors per scene), cuts the narration into a short window that STARTS at
the planned time shifted by d (d = -0.6 ... +0.6 s) and asks a transcription model what it hears. The window catches the
phrase's first word cleanly only when it starts at (or just before) the real start T of that word, so the set of shifts
that pass brackets T - t. Result per anchor: estimated error T - t in seconds (positive = the word comes LATER than planned).
(Model word timestamps were tried first and are unusable: for long clips they drift by seconds.)
Usage: syncqa.py VO_DIR [PER=2] [WORKERS=6]"""
import sys, os, re, json, base64, wave, io, time, concurrent.futures as cf
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import say
HERE = os.path.dirname(os.path.abspath(__file__)); vo = sys.argv[1]
PER = int(sys.argv[2]) if len(sys.argv) > 2 else 2; WORKERS = int(sys.argv[3]) if len(sys.argv) > 3 else 6
plan = {p["id"]: p for p in json.load(open(os.path.join(vo, "plan.json")))}
src = open(os.path.join(HERE, "..", "scene", "timeline.js"), encoding="utf-8").read()
seen, anchors = set(), []
for m in re.finditer(r'\bat\("(\w+)",\s*"([^"]+)"', src):
    sid, phrase = m.group(1), m.group(2)
    if (sid, phrase) in seen or sid not in plan: continue
    seen.add((sid, phrase)); text = plan[sid]["text"]; i = text.lower().find(phrase.lower())
    toks = say.norm(phrase)
    if i < 0 or not toks or len(toks[0]) < 4: continue
    anchors.append({"sid": sid, "phrase": phrase, "c": i, "tok": toks[0], "next": (say.norm(text[i:i + 60]) + [""])[1]})
byscene = {}
for a in anchors: byscene.setdefault(a["sid"], []).append(a)
pick = []
for sid, L in byscene.items():
    L.sort(key=lambda a: a["c"])
    n = min(PER, len(L)); idx = sorted({int(round(k * (len(L) - 1) / max(1, n - 1))) for k in range(n)}) if n > 1 else [len(L) // 2]
    pick += [L[k] for k in idx]
def cmap_time(p, c):
    k = c / p["step"]; k0 = min(int(k), len(p["cmap"]) - 1); k1 = min(k0 + 1, len(p["cmap"]) - 1)
    return p["cmap"][k0] + (p["cmap"][k1] - p["cmap"][k0]) * (k - int(k))
cache = {}
def load(sid):
    if sid not in cache:
        w = wave.open(os.path.join(vo, sid + ".wav")); cache[sid] = (np.frombuffer(w.readframes(w.getnframes()), np.int16), w.getframerate())
    return cache[sid]
def window_b64(sid, t0, dur):
    x, sr = load(sid); a = max(0, int(t0 * sr)); b = min(len(x), int((t0 + dur) * sr)); buf = io.BytesIO()
    with wave.open(buf, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(x[a:b].tobytes())
    return base64.b64encode(buf.getvalue()).decode()
def transcribe(b64):
    last = None
    for model in say.QA_MODELS:
        for attempt in range(2):
            try:
                d = say.post(model, {"contents": [{"parts": [{"inlineData": {"mimeType": "audio/wav", "data": b64}},
                        {"text": "Transkripsikan ucapan dalam audio ini kata demi kata, apa adanya. Tulis hanya transkripnya."}]}]}, timeout=90)
                return " ".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"])
            except Exception as e: last = e; time.sleep(1.5)
    raise last
SHIFTS = [-0.6, -0.4, -0.2, 0.0, 0.2, 0.4, 0.6]; WIN = 1.3
def job(a, d):
    p = plan[a["sid"]]; t = cmap_time(p, a["c"]); toks = say.norm(transcribe(window_b64(a["sid"], max(0, t + d), WIN)))
    ok = bool(toks) and (toks[0] == a["tok"] or (len(toks[0]) >= 4 and toks[0][:4] == a["tok"][:4]))
    return a, d, ok, toks[:3]
res = {id(a): {} for a in pick}
with cf.ThreadPoolExecutor(WORKERS) as ex:
    futs = [ex.submit(job, a, d) for a in pick for d in SHIFTS]
    for f in cf.as_completed(futs):
        try: a, d, ok, toks = f.result(); res[id(a)][d] = (ok, toks)
        except Exception as e: print("request failed:", str(e)[:100])
errs = []
print(f"{len(pick)} anchors, shifts {SHIFTS}, window {WIN}s")
for a in pick:
    r = res[id(a)]; good = [d for d in SHIFTS if r.get(d, (False,))[0]]
    t = cmap_time(plan[a["sid"]], a["c"])
    line = "".join("█" if r.get(d, (False,))[0] else "·" for d in SHIFTS)
    if good:
        est = -float(np.mean(good))                 # window start d passes  <=>  t + d is just before T  =>  T - t ≈ d_pass
        est = float(np.mean(good)); errs.append(est)
        print(f"  {a['sid']:11s} t={t:6.2f}s  {a['phrase'][:28]:28s} pass {line}  start error ≈ {est:+.2f}s")
    else: print(f"  {a['sid']:11s} t={t:6.2f}s  {a['phrase'][:28]:28s} pass {line}  (no shift recognised the word)")
if errs:
    e = np.array(errs); print(f"anchors measured {len(e)}/{len(pick)}: median {np.median(e):+.2f}s, mean {e.mean():+.2f}s, |error| p90 {np.percentile(np.abs(e), 90):.2f}s, max |error| {np.abs(e).max():.2f}s   (positive = real word comes later than the plan)")
