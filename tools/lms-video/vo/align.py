#!/usr/bin/env python3
"""Word/picture sync without a speech recogniser (the container cannot download one): pause alignment.
For every narration clip the pauses are detected and matched to the punctuation of the script
  pass 1: sentence ends (. ! ? :)  <->  long pauses, predicted in VOICED time (pauses themselves do not shift the estimate)
  pass 2: commas/semicolons inside each sentence  <->  the shorter pauses of that sentence
Between two matched anchors the position is interpolated over voiced time only. Result per scene:
  cmap  : time (s, from clip start) at every STEP-th character of the script text  -> timeline.js at(id, phrase)
  sents : [{a, b, t0, t1}] character range and time range of every sentence      -> subtitles
Usage: align.py VO_DIR            (reads vo/script.json and VO_DIR/<id>.wav, writes VO_DIR/align.json)
       align.py VO_DIR --report   (also prints the anchors of every scene)"""
import sys, os, re, json, wave
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
STEP = 2
HOP = 0.01

def load(path):
    w = wave.open(path); sr = w.getframerate()
    x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    return x, sr

def voiced_mask(x, sr):
    hop = int(HOP * sr); n = len(x) // hop
    rms = np.sqrt(np.mean(x[: n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12)
    thr = np.percentile(rms, 95) * 10 ** (-34 / 20)
    v = rms >= thr
    # close holes shorter than 60 ms (plosives) so they do not count as pauses
    i = 0
    while i < n:
        if not v[i]:
            j = i
            while j < n and not v[j]: j += 1
            if i > 0 and j < n and (j - i) * HOP < 0.06: v[i:j] = True
            i = j
        else: i += 1
    return v

def gaps_of(v, min_len):
    out, n, i = [], len(v), 0
    on = np.where(v)[0]
    if not len(on): return out
    first, last = on[0], on[-1]
    i = first
    while i <= last:
        if not v[i]:
            j = i
            while j <= last and not v[j]: j += 1
            if (j - i) * HOP >= min_len: out.append((i, j))
            i = j
        else: i += 1
    return out

def spoken_weight(text):
    """Per-character weight ~ speaking time: letters/digits count 1, spaces 0.25, punctuation 0."""
    w = np.zeros(len(text))
    for i, ch in enumerate(text):
        if ch.isalnum(): w[i] = 1.0
        elif ch == " ": w[i] = 0.25
        elif ch == "-": w[i] = 0.15
    return w

def match(pred, cand, tol):
    """Monotonic one-to-one matching of predicted positions to candidate positions (both sorted), max |diff| <= tol.
    Dynamic programme: minimise sum of |diff| for matched pairs + tol for every unmatched prediction."""
    P, C = len(pred), len(cand)
    INF = 1e9
    cost = np.full((P + 1, C + 1), INF); cost[0, :] = 0
    back = np.zeros((P + 1, C + 1), np.int8)
    for i in range(1, P + 1):
        cost[i, 0] = cost[i - 1, 0] + tol; back[i, 0] = 1
        for j in range(1, C + 1):
            best, b = cost[i - 1, j] + tol, 1                      # prediction i unmatched
            if cost[i, j - 1] < best: best, b = cost[i, j - 1], 2  # candidate j unused
            d = abs(pred[i - 1] - cand[j - 1])
            if d <= tol and cost[i - 1, j - 1] + d < best: best, b = cost[i - 1, j - 1] + d, 3
            cost[i, j], back[i, j] = best, b
    res, i, j = [None] * P, P, C
    while i > 0:
        b = back[i, j]
        if b == 3: res[i - 1] = j - 1; i -= 1; j -= 1
        elif b == 2: j -= 1
        else: i -= 1
    return res

def align(text, x, sr, report=False):
    v = voiced_mask(x, sr); n = len(v)
    on = np.where(v)[0]; first, last = int(on[0]), int(on[-1]) + 1
    cumv = np.concatenate([[0], np.cumsum(v)]) * HOP          # voiced seconds before frame k
    V = cumv[last] - cumv[first]
    w = spoken_weight(text); cw = np.concatenate([[0], np.cumsum(w)]); W = cw[-1]
    frac = lambda c: cw[c] / W                                # spoken fraction before character c
    vt = lambda k: cumv[k] - cumv[first]                      # voiced seconds (from first voiced frame) before frame k
    def frame_at_voiced(tv):                                   # first frame where voiced time reaches tv
        return int(np.searchsorted(cumv, tv + cumv[first], side="left"))
    # --- punctuation
    sent_ends = [m.end() for m in re.finditer(r"[.!?:](?=\s|$)", text)]
    if not sent_ends or sent_ends[-1] < len(text.rstrip()): sent_ends.append(len(text))
    commas = [m.end() for m in re.finditer(r"[,;](?=\s)", text)]
    # --- pass 1: sentence ends <-> long pauses
    long_g = gaps_of(v, 0.22)
    inner = sent_ends[:-1]
    pred = [frac(c) * V for c in inner]
    cand = [vt(a) for a, b in long_g]
    m1 = match(pred, cand, tol=max(1.6, 0.06 * V))
    anchors = [(0, first, first)]                               # (char index, frame where the previous part ends, frame where the next starts)
    for c, j in zip(inner, m1):
        if j is not None: anchors.append((c, long_g[j][0], long_g[j][1]))
    anchors.append((len(text), last, last))
    # --- pass 2: commas inside each sentence <-> short pauses
    short_g = gaps_of(v, 0.10)
    used = {a for _, a, _ in anchors}
    fine = []
    matched_ends = {c for c, _, _ in anchors}
    minor = sorted(set(commas) | {c for c in inner if c not in matched_ends})   # commas + sentence ends spoken without a long pause
    for (c0, _, f0), (c1, f1, _) in zip(anchors[:-1], anchors[1:]):
        cs = [c for c in minor if c0 < c < c1]
        gs = [(a, b) for a, b in short_g if f0 < a and b < f1 and a not in used]
        if not cs or not gs: continue
        seg_v = vt(f1) - vt(f0); seg_w = cw[c1] - cw[c0]
        if seg_v <= 0 or seg_w <= 0: continue
        pred2 = [(cw[c] - cw[c0]) / seg_w * seg_v for c in cs]
        cand2 = [vt(a) - vt(f0) for a, b in gs]
        m2 = match(pred2, cand2, tol=0.45)
        for c, j in zip(cs, m2):
            if j is not None: fine.append((c, gs[j][0], gs[j][1]))
    allA = sorted(anchors + fine)
    # keep it strictly monotonic in time
    mono = [allA[0]]
    for a in allA[1:]:
        if a[1] >= mono[-1][2] and a[0] > mono[-1][0]: mono.append(a)
    if mono[-1][0] != len(text): mono.append((len(text), last, last))
    # --- character -> time map (voiced-time interpolation between anchors)
    L = len(text); times = np.zeros(L + 1)
    for (c0, _, f0), (c1, f1, _) in zip(mono[:-1], mono[1:]):
        seg_w = max(cw[c1] - cw[c0], 1e-9); v0, v1 = vt(f0), vt(f1)
        for c in range(c0, c1 + 1):
            tv = v0 + (cw[c] - cw[c0]) / seg_w * (v1 - v0)
            k = min(max(frame_at_voiced(tv), f0), f1)
            times[c] = k * HOP
    times = np.maximum.accumulate(times)
    sents, a = [], 0
    for b in sent_ends:
        # sentence starts at its first voiced frame after the previous pause, ends where the pause begins
        t0 = next((f2 * HOP for c, f1, f2 in mono if c == a), times[a])
        t1 = next((f1 * HOP for c, f1, f2 in mono if c == b), times[b])
        sents.append({"a": a, "b": b, "t0": round(float(t0), 3), "t1": round(float(t1), 3)})
        a = b
        while a < L and text[a] == " ": a += 1
    out = {"dur": round(len(x) / sr, 3), "first": round(first * HOP, 3), "last": round(last * HOP, 3), "step": STEP,
           "cmap": [round(float(t), 3) for t in times[::STEP]] + ([round(float(times[-1]), 3)] if L % STEP else []),
           "sents": sents, "anchors": len(mono) - 2, "sentence_ends": len(inner), "matched_sentence_ends": sum(j is not None for j in m1),
           "commas": len(commas), "matched_commas": len(fine)}
    if report:
        for c, f1, f2 in mono:
            print(f"   {f1*HOP:6.2f}-{f2*HOP:6.2f}s  …{text[max(0,c-28):c]!r}")
    return out

def main():
    vo = sys.argv[1]; report = "--report" in sys.argv
    script = json.load(open(os.path.join(HERE, "script.json")))
    res = {}
    for sc in script["scenes"]:
        p = os.path.join(vo, sc["id"] + ".wav")
        if not os.path.exists(p): print("missing", sc["id"]); continue
        x, sr = load(p)
        if report: print("==", sc["id"])
        r = align(sc["text"], x, sr, report)
        res[sc["id"]] = r
        print(f"{sc['id']:11s} {r['dur']:6.2f}s  sentence ends {r['matched_sentence_ends']}/{r['sentence_ends']}  commas {r['matched_commas']}/{r['commas']}")
    json.dump(res, open(os.path.join(vo, "align.json"), "w"))
if __name__ == "__main__":
    main()
