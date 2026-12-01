#!/usr/bin/env python3
"""Compare two alignments (plan.json of A = old, B = new) against the recording.
For every anchor at("scene","phrase") of scene/timeline.js whose planned time differs between A and B (plus a few controls)
the narration is cut into windows that start at s = ... (step 0.2 s) and a transcription model says whether the window
starts with the phrase's first word. The largest start s that still catches the word cleanly is ~ the real start T of the word.
Output per anchor: error of A and of B (T - planned time; positive = the word comes later than planned).
Usage: syncqa2.py DIR_A DIR_B [max_anchors=44] [workers=8]   (both dirs hold the same <scene>.wav; plan.json each)"""
import sys, os, re, json, base64, wave, io, time, concurrent.futures as cf
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import say
HERE = os.path.dirname(os.path.abspath(__file__)); A, B = sys.argv[1], sys.argv[2]
MAXA = int(sys.argv[3]) if len(sys.argv) > 3 else 44; WORKERS = int(sys.argv[4]) if len(sys.argv) > 4 else 8
PA = {p["id"]: p for p in json.load(open(os.path.join(A, "plan.json")))}; PB = {p["id"]: p for p in json.load(open(os.path.join(B, "plan.json")))}
def cmap_time(p, c):
    k = c / p["step"]; k0 = min(int(k), len(p["cmap"]) - 1); k1 = min(k0 + 1, len(p["cmap"]) - 1)
    return p["cmap"][k0] + (p["cmap"][k1] - p["cmap"][k0]) * (k - int(k))
src = open(os.path.join(HERE, "..", "scene", "timeline.js"), encoding="utf-8").read()
seen, anchors = set(), []
for m in re.finditer(r'\bat\("(\w+)",\s*"([^"]+)"', src):
    sid, phrase = m.group(1), m.group(2)
    if (sid, phrase) in seen or sid not in PA: continue
    seen.add((sid, phrase)); text = PA[sid]["text"]; i = text.lower().find(phrase.lower()); toks = say.norm(phrase)
    if i < 0 or not toks or len(toks[0]) < 4: continue
    anchors.append({"sid": sid, "phrase": phrase, "c": i, "tok": toks[0], "tA": cmap_time(PA[sid], i), "tB": cmap_time(PB[sid], i)})
diff = sorted([a for a in anchors if abs(a["tA"] - a["tB"]) >= 0.2], key=lambda a: -abs(a["tA"] - a["tB"]))
ctrl = [a for a in anchors if abs(a["tA"] - a["tB"]) < 0.2][::max(1, len(anchors) // 10)][:8]
pick = (diff[:MAXA - len(ctrl)] if len(diff) + len(ctrl) > MAXA else diff) + ctrl
print(f"{len(anchors)} anchors, {len(diff)} differ by >= 0.2 s; testing {len(pick)}")
cache = {}
def load(sid):
    if sid not in cache:
        w = wave.open(os.path.join(A, sid + ".wav")); cache[sid] = (np.frombuffer(w.readframes(w.getnframes()), np.int16), w.getframerate())
    return cache[sid]
def b64(sid, t0, dur):
    x, sr = load(sid); a = max(0, int(t0 * sr)); b = min(len(x), int((t0 + dur) * sr)); buf = io.BytesIO()
    with wave.open(buf, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(x[a:b].tobytes())
    return base64.b64encode(buf.getvalue()).decode()
def transcribe(data):
    last = None
    for model in say.QA_MODELS:
        for _ in range(2):
            try:
                d = say.post(model, {"contents": [{"parts": [{"inlineData": {"mimeType": "audio/wav", "data": data}},
                    {"text": "Transkripsikan ucapan dalam audio ini kata demi kata, apa adanya. Tulis hanya transkripnya."}]}]}, timeout=90)
                return " ".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"])
            except Exception as e: last = e; time.sleep(1.5)
    raise last
def job(a, s):
    toks = say.norm(transcribe(b64(a["sid"], max(0.0, s), 1.3)))
    return a, s, bool(toks) and (toks[0] == a["tok"] or (len(toks[0]) >= 4 and toks[0][:4] == a["tok"][:4]))
jobs = []
for a in pick:
    lo = min(a["tA"], a["tB"]) - 0.8; hi = max(a["tA"], a["tB"]) + 0.8
    a["grid"] = [round(lo + 0.2 * k, 3) for k in range(int((hi - lo) / 0.2) + 1)]; a["pass"] = {}
    jobs += [(a, s) for s in a["grid"]]
print(len(jobs), "requests")
with cf.ThreadPoolExecutor(WORKERS) as ex:
    for f in cf.as_completed([ex.submit(job, a, s) for a, s in jobs]):
        try: a, s, ok = f.result(); a["pass"][s] = ok
        except Exception as e: print("request failed:", str(e)[:90])
eA, eB = [], []
for a in pick:
    g = a["grid"]; ps = [s for s in g if a["pass"].get(s)]
    if not ps: print(f"  {a['sid']:10s} {a['phrase'][:26]:26s} plan A {a['tA']:6.2f}  plan B {a['tB']:6.2f}   (word not recognised in any window)"); continue
    # largest passing start inside the longest contiguous run of passes
    runs, cur = [], [ps[0]]
    for s in ps[1:]:
        if abs(s - cur[-1] - 0.2) < 1e-6: cur.append(s)
        else: runs.append(cur); cur = [s]
    runs.append(cur); run = max(runs, key=len); T = run[-1] + 0.03
    eA.append(T - a["tA"]); eB.append(T - a["tB"])
    line = "".join("█" if a["pass"].get(s) else "·" for s in g)
    print(f"  {a['sid']:10s} {a['phrase'][:26]:26s} A {a['tA']:6.2f} B {a['tB']:6.2f}  real≈{T:6.2f}   errA {T - a['tA']:+.2f}  errB {T - a['tB']:+.2f}   {line}")
for name, e in (("A (previous)", eA), ("B (new)", eB)):
    e = np.array(e); print(f"{name:13s}: {len(e)} anchors  median |err| {np.median(np.abs(e)):.2f}s  mean |err| {np.abs(e).mean():.2f}s  p90 {np.percentile(np.abs(e), 90):.2f}s  max {np.abs(e).max():.2f}s  median signed {np.median(e):+.2f}s")
