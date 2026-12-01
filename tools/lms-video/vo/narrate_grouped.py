#!/usr/bin/env python3
"""Narration within the free-tier TTS budget (gemini-3.8-flash-tts: 10 requests/day).
Scenes are grouped into a few TTS requests; each group is checked by transcription (other models, see say.QA_MODELS),
then split back into scenes at the silence nearest each scene boundary, and every part is checked again
(text ratio, word count, first/last words). Resumable: groups whose scene files exist are skipped.
Usage: VO_STYLE=trainer narrate_grouped.py VOICE OUTDIR [max_tts_requests_today]
Writes OUTDIR/<scene>.wav, OUTDIR/durations.json, OUTDIR/groups/<n>-try<k>.wav, OUTDIR/budget.json."""
import sys, os, json, time, wave, difflib, datetime
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import say
GROUPS = [["intro", "tujuan", "masuk"], ["dasbor"], ["logbook", "rangkuman"], ["teknis", "stock"],
          ["personnel", "archive", "pengumuman"], ["penutup"]]
voice, out = sys.argv[1], sys.argv[2]
MAX = int(sys.argv[3]) if len(sys.argv) > 3 else 10
os.makedirs(os.path.join(out, "groups"), exist_ok=True)
scenes = {s["id"]: s["text"] for s in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "script.json")))["scenes"]}
assert sorted(sum(GROUPS, [])) == sorted(scenes), "GROUPS must cover every scene exactly once"
bpath = os.path.join(out, "budget.json"); today = datetime.datetime.utcnow().strftime("%Y-%m-%d")
budget = json.load(open(bpath)) if os.path.exists(bpath) else {}
if budget.get("day") != today: budget = {"day": today, "used": 0}
dpath = os.path.join(out, "durations.json"); durations = json.load(open(dpath)) if os.path.exists(dpath) else {}

def read(p):
    w = wave.open(p); sr = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    return x, sr
def write(p, x, sr):
    with wave.open(p, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())
def gaps(x, sr, min_len=0.16):
    hop = int(0.01 * sr); n = len(x) // hop
    rms = np.sqrt(np.mean(x[: n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12)
    thr = np.percentile(rms, 95) * 10 ** (-32 / 20)
    sil = rms < thr; out_, i = [], 0
    while i < n:
        if sil[i]:
            j = i
            while j < n and sil[j]: j += 1
            if (j - i) * 0.01 >= min_len and i > 0 and j < n: out_.append(((i + j) / 2 * 0.01, (j - i) * 0.01))
            i = j
        else: i += 1
    return out_
def trim(x, sr, pad=0.12):
    hop = int(0.01 * sr); n = len(x) // hop
    rms = np.sqrt(np.mean(x[: n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12); thr = np.percentile(rms, 95) * 10 ** (-32 / 20)
    on = np.where(rms >= thr)[0]
    if not len(on): return x
    a = max(0, on[0] * hop - int(pad * sr)); b = min(len(x), (on[-1] + 1) * hop + int(pad * sr)); return x[a:b]
def check(path, text, strict=True):
    want = say.norm(text); got = say.norm(say.transcribe(path))
    r = difflib.SequenceMatcher(None, want, got).ratio()
    head = difflib.SequenceMatcher(None, want[:4], got[:4]).ratio(); tail = difflib.SequenceMatcher(None, want[-4:], got[-4:]).ratio()
    ok = r >= (0.93 if strict else 0.9) and abs(len(got) - len(want)) <= max(2, len(want) * 0.08) and head >= 0.7 and tail >= 0.7
    return ok, f"ratio={r:.3f} words {len(got)}/{len(want)} head={head:.2f} tail={tail:.2f}"

for gi, ids in enumerate(GROUPS):
    if all(os.path.exists(os.path.join(out, i + ".wav")) and i in durations for i in ids): print(f"group {gi}: done", flush=True); continue
    text = "\n\n".join(scenes[i] for i in ids); done = False
    for k in range(3):
        if budget["used"] >= MAX: print(f"TTS budget for {today} used ({budget['used']}/{MAX}) — run again after the daily reset.", flush=True); sys.exit(2)
        gp = os.path.join(out, "groups", f"{gi}-try{k}.wav")
        try:
            budget["used"] += 1; json.dump(budget, open(bpath, "w"))
            dur = say.tts(voice, text, gp)
        except Exception as e:
            print(f"group {gi} try {k}: TTS error {e}", flush=True)
            if "429" in str(e): print("TTS quota exhausted — run again after the daily reset.", flush=True); sys.exit(2)
            time.sleep(25); continue
        time.sleep(2)
        ok, info = check(gp, text)
        print(f"group {gi} try {k}: {dur:.1f}s {info} {'OK' if ok else 'RETRY'}", flush=True)
        if not ok: time.sleep(22); continue
        x, sr = read(gp); x = trim(x, sr)
        if len(ids) == 1:
            write(os.path.join(out, ids[0] + ".wav"), x, sr); durations[ids[0]] = round(len(x) / sr, 3); done = True; break
        # split at scene boundaries: candidate silences ranked by distance to the expected time, longer gaps first
        G = gaps(x, sr); total = sum(len(say.norm(scenes[i])) for i in ids); T = len(x) / sr
        cut, start, okall, acc = [], 0.0, True, 0
        for bi in range(len(ids) - 1):
            acc += len(say.norm(scenes[ids[bi]])); exp = T * acc / total
            cands = sorted([g for g in G if g[0] > start + 1.0], key=lambda g: abs(g[0] - exp) - 0.8 * g[1])[:4]
            found = False
            for c in cands:
                seg = x[int(start * sr):int(c[0] * sr)]; sp = os.path.join(out, f"_seg.wav"); write(sp, trim(seg, sr), sr)
                sok, sinfo = check(sp, scenes[ids[bi]], strict=False)
                print(f"  {ids[bi]}: cut {c[0]:.2f}s (exp {exp:.2f}, gap {c[1]:.2f}s) {sinfo} {'OK' if sok else 'no'}", flush=True)
                if sok: cut.append(c[0]); start = c[0]; found = True; break
            if not found: okall = False; break
        if okall:
            seg = x[int(start * sr):]; sp = os.path.join(out, "_seg.wav"); write(sp, trim(seg, sr), sr)
            sok, sinfo = check(sp, scenes[ids[-1]], strict=False)
            print(f"  {ids[-1]}: tail {sinfo} {'OK' if sok else 'no'}", flush=True); okall = sok
        if not okall: print(f"group {gi}: split failed, regenerating", flush=True); time.sleep(22); continue
        bounds = [0.0] + cut + [T]
        for i, sid in enumerate(ids):
            seg = trim(x[int(bounds[i] * sr):int(bounds[i + 1] * sr)], sr)
            write(os.path.join(out, sid + ".wav"), seg, sr); durations[sid] = round(len(seg) / sr, 3)
        done = True; break
    json.dump(durations, open(dpath, "w"), indent=1)
    if not done: print(f"group {gi}: FAILED after retries", flush=True)
    time.sleep(22)
print("durations:", durations, "| TTS used today:", budget["used"], flush=True)
