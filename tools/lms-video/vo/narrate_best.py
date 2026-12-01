#!/usr/bin/env python3
"""Narration in short chunks with several takes each; the liveliest valid take wins (the agent cannot listen, so it
measures). Long passages come out lower and flatter (median F0 about 185 Hz for 100+ words against about 208 Hz for
30-60 words, 1 Dec 2026), so every scene is split at sentence ends into chunks of at most CHUNK_WORDS words.
A take is VALID when (1) its pace is inside the band - a take that also speaks the style notes is far below it -,
(2) its transcript matches the chunk. Among valid takes the one closest to the owner's chosen sample wins:
Zephyr "energik" sample: median F0 219 Hz, pitch range (5-95 %) 13.2 semitones, pace 15.6 chars per voiced second.
score = (range - 11) - |F0 - TARGET_F0| / 8 - pace penalty outside 15..18.5.
Usage: VO_STYLE=presenter narrate_best.py VOICE OUTDIR [takes=4] [scene ids...]
Writes OUTDIR/<id>.wav (chunks joined with a natural pause), durations.json, takes.json; all takes stay in OUTDIR/takes/.
Resumable: chunks that already have a chosen take are not generated again."""
import sys, os, re, json, time, wave, difflib
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import say, prosody
voice, out = sys.argv[1], sys.argv[2]
TAKES = int(sys.argv[3]) if len(sys.argv) > 3 and sys.argv[3].isdigit() else 4
only = set(a for a in sys.argv[3:] if not a.isdigit())
TARGET_F0 = float(os.environ.get("TARGET_F0", "210"))
CHUNK_WORDS = int(os.environ.get("CHUNK_WORDS", "50"))
PAUSE = float(os.environ.get("CHUNK_PAUSE", "0.42"))
os.makedirs(os.path.join(out, "takes"), exist_ok=True)
script = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "script.json")))
dpath, tpath = os.path.join(out, "durations.json"), os.path.join(out, "takes.json")
durs = json.load(open(dpath)) if os.path.exists(dpath) else {}
log = json.load(open(tpath)) if os.path.exists(tpath) else {}

def chunks_of(text):
    sents = re.findall(r"[^.!?]+[.!?]+(?:\s+|$)", text) or [text]
    n_words = len(text.split()); k = max(1, round(n_words / CHUNK_WORDS + 0.25)); per = n_words / k
    out_, cur, cw = [], [], 0
    for s in sents:
        w = len(s.split())
        if cur and cw + w / 2 > per and len(out_) < k - 1: out_.append("".join(cur).strip()); cur, cw = [], 0
        cur.append(s); cw += w
    if cur: out_.append("".join(cur).strip())
    return out_

def score(st, cps):
    pen = max(0.0, 15.0 - cps) * 0.8 + max(0.0, cps - 18.5) * 0.6
    return (min(st["st_range"], 15.0) - 11.0) - abs(st["f0"] - TARGET_F0) / 8.0 - pen

def read_trim(path, pad=0.05):
    w = wave.open(path); sr = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    hop = int(0.01 * sr); n = len(x) // hop
    rms = np.sqrt(np.mean(x[: n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12); on = np.where(rms >= np.percentile(rms, 95) * 10 ** (-34 / 20))[0]
    a = max(0, on[0] * hop - int(pad * sr)); b = min(len(x), (on[-1] + 1) * hop + int(pad * sr))
    y = x[a:b].copy(); f = int(0.008 * sr); y[:f] *= np.linspace(0, 1, f); y[-f:] *= np.linspace(1, 0, f)
    return y, sr

for sc in script["scenes"]:
    sid = sc["id"]
    if (only and sid not in only) or (not only and sid in durs and os.path.exists(os.path.join(out, sid + ".wav"))): continue
    parts = chunks_of(sc["text"]); entry = log.get(sid) if log.get(sid, {}).get("chunks") and len(log[sid]["chunks"]) == len(parts) else {"chunks": [None] * len(parts)}
    print(f"== {sid}: {len(parts)} chunk(s) " + " | ".join(str(len(p.split())) + "w" for p in parts), flush=True)
    for ci, text in enumerate(parts):
        if entry["chunks"][ci] and entry["chunks"][ci].get("text") == text and os.path.exists(entry["chunks"][ci]["path"]): continue
        want = say.norm(text); cands = []; tries = 0; pmin = 12.3 if len(want) <= 20 else say.PACE_MIN
        while len(cands) < TAKES and tries < TAKES + 5:
            tries += 1
            path = os.path.join(out, "takes", f"{sid}.{ci}-{tries}.wav")
            try:
                dur = say.tts(voice, text, path); cps = say.pace(path, text)
                if not (pmin <= cps <= 22.0):
                    print(f"  [{ci}] take {tries}: {dur:.1f}s pace={cps:.1f} outside band (extra speech or dragging) - rejected", flush=True); time.sleep(say.SLEEP); continue
                time.sleep(1); got = say.norm(say.transcribe(path))
            except Exception as e:
                print(f"  [{ci}] take {tries}: error {e}", flush=True); time.sleep(15); continue
            ratio = difflib.SequenceMatcher(None, want, got).ratio()
            ok = ratio >= 0.93 and abs(len(got) - len(want)) <= max(1, len(want) * 0.08)
            st = prosody.stats(path)
            if not ok or not st:
                print(f"  [{ci}] take {tries}: {dur:.1f}s pace={cps:.1f} ratio={ratio:.3f} words {len(got)}/{len(want)} - text mismatch, rejected", flush=True); time.sleep(say.SLEEP); continue
            s = score(st, cps)
            cands.append({"take": tries, "path": path, "dur": round(dur, 3), "pace": round(cps, 2), "f0": round(st["f0"], 1), "range": round(st["st_range"], 2), "ratio": round(ratio, 3), "score": round(s, 2)})
            print(f"  [{ci}] take {tries}: {dur:.1f}s pace={cps:.1f} F0={st['f0']:.0f} Hz range={st['st_range']:.1f} st ratio={ratio:.3f} score={s:.2f}", flush=True)
            if s >= 1.0 and abs(st["f0"] - TARGET_F0) <= 14: break    # as lively as the owner's sample: good enough
            time.sleep(say.SLEEP)
        if not cands: print(f"  [{ci}] FAILED", flush=True); entry["chunks"][ci] = None; continue
        best = max(cands, key=lambda c: c["score"]); best = dict(best, text=text, takes=cands)
        entry["chunks"][ci] = best; log[sid] = entry; json.dump(log, open(tpath, "w"), indent=1)
        print(f"  [{ci}] -> take {best['take']} (F0 {best['f0']} Hz, range {best['range']} st, pace {best['pace']})", flush=True)
    if any(c is None for c in entry["chunks"]): print("  scene incomplete:", sid, flush=True); continue
    segs, sr = [], 24000
    for ci, c in enumerate(entry["chunks"]):
        y, sr = read_trim(c["path"]); segs.append(y)
        if ci < len(entry["chunks"]) - 1: segs.append(np.zeros(int(PAUSE * sr), np.float32))
    x = np.concatenate(segs)
    with wave.open(os.path.join(out, sid + ".wav"), "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())
    durs[sid] = round(len(x) / sr, 3); json.dump(durs, open(dpath, "w"), indent=1)
print(json.dumps(durs))
