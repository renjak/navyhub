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
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import syl
HERE = os.path.dirname(os.path.abspath(__file__))
USE_NUCLEI = os.environ.get("ALIGN", "hybrid") != "pause"     # ALIGN=pause|hybrid|global (default hybrid)
ONSET = 0.07                                                    # a word starts ~70 ms before its first vowel nucleus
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
    n_nuc = n_fall = 0
    if USE_NUCLEI:
        # sentence by sentence: map the expected syllable nuclei of the text onto the nuclei found in the recording
        nuc = syl.detect_nuclei(x, sr); exp = syl.expected_nuclei(text)
        words = [m.start() for m in re.finditer(r"\S+", text)] + [m.start() for m in re.finditer(r"(?<=-)[^\s-]", text)]
        words = sorted(set(words))
        gaps_all = gaps_of(v, 0.12)
        for (c0, _, f0), (c1, f1, _) in zip(anchors[:-1], anchors[1:]):
            ta, tb = f0 * HOP, f1 * HOP
            # split the sentence into phrases at its commas: the K longest pauses inside are taken as the comma pauses
            cs = [c for c in commas if c0 < c < c1]
            pg = [(a_ * HOP, b_ * HOP) for a_, b_ in gaps_all if a_ * HOP > ta + 0.2 and b_ * HOP < tb - 0.2]
            segs = [(c0, c1, ta, tb)]
            if cs and len(pg) >= len(cs):
                chosen = sorted(sorted(pg, key=lambda g_: -(g_[1] - g_[0]))[:len(cs)])
                segs, pc, pt = [], c0, ta
                for c_, (ga, gb) in zip(cs, chosen): segs.append((pc, c_, pt, ga)); pc, pt = c_, gb
                segs.append((pc, c1, pt, tb))
            for (s0, s1, t_a, t_b) in segs:
                q = [p_ for p_ in exp if s0 <= p_ < s1]; nu = nuc[(nuc >= t_a - 0.04) & (nuc <= t_b + 0.04)]
                S, Nn = len(q), len(nu)
                okc = S >= 2 and Nn >= 2 and 0.75 <= Nn / S <= 1.3
                if os.environ.get("ALIGN_DEBUG"): print(f"     phrase chars {s0}-{s1} {t_a:.2f}-{t_b:.2f}s syllables expected {S} detected {Nn}" + ("" if okc else "  -> FALLBACK") + f"  «{text[s0:s1].strip()[:44]}»")
                if not okc: n_fall += 1; continue
                m = np.round(np.arange(S) * (Nn - 1) / (S - 1)).astype(int) if Nn != S else np.arange(S)
                tn = nu[m]                                      # time of every expected syllable nucleus
                kc, kt = [s0, s1], [t_a, t_b]
                for j, p_ in enumerate(q): kc.append(p_); kt.append(float(tn[j]))
                for w_ in words:
                    if not (s0 <= w_ < s1): continue
                    j = next((j for j, p_ in enumerate(q) if p_ >= w_), None)
                    if j is None: continue
                    lo = (float(tn[j - 1]) + 0.04) if j > 0 and q[j - 1] < w_ else t_a
                    kc.append(w_); kt.append(max(float(tn[j]) - ONSET, min(lo, float(tn[j]) - 0.02)))
                order = np.argsort(kc, kind="stable"); kc = np.array(kc)[order]; kt = np.maximum.accumulate(np.array(kt)[order])
                times[s0:s1 + 1] = np.interp(np.arange(s0, s1 + 1), kc, kt)
                n_nuc += 1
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
           "commas": len(commas), "matched_commas": len(fine), "nuclei_sentences": n_nuc, "fallback_sentences": n_fall}
    if report:
        for c, f1, f2 in mono:
            print(f"   {f1*HOP:6.2f}-{f2*HOP:6.2f}s  …{text[max(0,c-28):c]!r}")
    return out

def _dp_match(strength, nuc):
    """Align S expected syllables (strength[j] = 0/1/2 = no/comma/sentence boundary before syllable j) with N detected nuclei.
    Returns (list of nucleus index or None per syllable, cost)."""
    S, N = len(strength), len(nuc)
    exc = np.zeros(N); exc[1:] = np.maximum(0.0, np.diff(nuc) - 0.24)          # pause beyond the normal syllable spacing
    INF = 1e9; dp = np.full((S + 1, N + 1), INF); bk = np.zeros((S + 1, N + 1), np.int8); dp[0, 0] = 0.0
    for j in range(S + 1):
        for i in range(N + 1):
            c = dp[j, i]
            if c >= INF: continue
            if i < N and c + 1.0 < dp[j, i + 1]: dp[j, i + 1] = c + 1.0; bk[j, i + 1] = 2                 # spurious nucleus
            if j < S:
                if c + 1.0 < dp[j + 1, i]: dp[j + 1, i] = c + 1.0; bk[j + 1, i + 1 - 1] = 1                # syllable without nucleus
                if i < N:
                    st = strength[j]; e = exc[i] if j > 0 else 0.0
                    mc = (st * max(0.0, (0.20 if st >= 2 else 0.12) - e) * 5.0) if st > 0 else (max(0.0, e - 0.08) * 6.0)
                    if c + mc < dp[j + 1, i + 1]: dp[j + 1, i + 1] = c + mc; bk[j + 1, i + 1] = 3             # match
    j, i = S, N; out = [None] * S
    while j > 0 or i > 0:
        b = bk[j, i]
        if b == 3: out[j - 1] = i - 1; j -= 1; i -= 1
        elif b == 1: j -= 1
        elif b == 2: i -= 1
        else: break
    return out, float(dp[S, N])

def align_dp(text, x, sr, report=False):
    """Hybrid: sentence boundaries from the long pauses (matched to the punctuation by predicted position, as in align()),
    inside every sentence the expected syllable nuclei are aligned with the detected ones (_dp_match). A sentence whose nucleus
    count is far from the expected one keeps the letter-weight estimate."""
    v = voiced_mask(x, sr); n = len(v); on = np.where(v)[0]; first, last = int(on[0]), int(on[-1]) + 1
    cumv = np.concatenate([[0], np.cumsum(v)]) * HOP
    V = cumv[last] - cumv[first]; w = spoken_weight(text); cw = np.concatenate([[0], np.cumsum(w)]); W = cw[-1]
    vt = lambda k: cumv[k] - cumv[first]
    sent_ends = [m.end() for m in re.finditer(r"[.!?:](?=\s|$)", text)]
    if not sent_ends or sent_ends[-1] < len(text.rstrip()): sent_ends.append(len(text))
    inner = sent_ends[:-1]; long_g = gaps_of(v, 0.22)
    m1 = match([cw[c] / W * V for c in inner], [vt(a_) for a_, b_ in long_g], tol=max(1.6, 0.06 * V))
    anchors = [(0, first, first)] + [(c, long_g[j][0], long_g[j][1]) for c, j in zip(inner, m1) if j is not None] + [(len(text), last, last)]
    nuc = syl.detect_nuclei(x, sr); exp = syl.expected_nuclei(text)
    if len(exp) < 3 or len(nuc) < 3 or not (0.75 <= len(nuc) / len(exp) <= 1.3): return None
    words = sorted(set([m.start() for m in re.finditer(r"\S+", text)] + [m.start() for m in re.finditer(r"(?<=-)[^\s-]", text)]))
    L = len(text); kc, kt = [0, L], [first * HOP, last * HOP]
    mapped = fallback = unmatched = 0
    for (c0, _, f0), (c1, f1, _) in zip(anchors[:-1], anchors[1:]):
        ta, tb = f0 * HOP, f1 * HOP
        q = [p_ for p_ in exp if c0 <= p_ < c1]; nu = nuc[(nuc >= ta - 0.04) & (nuc <= tb + 0.04)]
        kc += [c0, c1]; kt += [ta, tb]
        S, Nn = len(q), len(nu)
        if S < 2 or Nn < 2 or not (0.7 <= Nn / S <= 1.35):
            fallback += 1                                                         # letter weights inside this sentence
            for w_ in words:
                if c0 <= w_ < c1: kc.append(w_); kt.append(ta + (cw[w_] - cw[c0]) / max(cw[c1] - cw[c0], 1e-9) * (tb - ta))
            continue
        strength = [0.0] * S
        for j in range(1, S):
            seg = text[q[j - 1]:q[j]]
            strength[j] = 2.0 if re.search(r"[.!?:]", seg) else (1.0 if re.search(r"[,;]", seg) else 0.0)
        mt, cost = _dp_match(strength, nu)
        okj = [j for j, t in enumerate(mt) if t is not None]
        if len(okj) < 0.6 * S:
            fallback += 1
            for w_ in words:
                if c0 <= w_ < c1: kc.append(w_); kt.append(ta + (cw[w_] - cw[c0]) / max(cw[c1] - cw[c0], 1e-9) * (tb - ta))
            continue
        mapped += 1; unmatched += S - len(okj)
        tm = [float(nu[t]) if t is not None else None for t in mt]
        for j in range(S):                                                        # interpolate syllables without a nucleus
            if tm[j] is None:
                lo = max((k for k in okj if k < j), default=None); hi = min((k for k in okj if k > j), default=None)
                if lo is None: tm[j] = tm[hi] - 0.17 * (hi - j)
                elif hi is None: tm[j] = tm[lo] + 0.17 * (j - lo)
                else: tm[j] = tm[lo] + (tm[hi] - tm[lo]) * (j - lo) / (hi - lo)
        for j, p_ in enumerate(q): kc.append(p_); kt.append(tm[j])
        for w_ in words:
            if not (c0 <= w_ < c1): continue
            j = next((j for j, p_ in enumerate(q) if p_ >= w_), None)
            if j is None: continue
            lo = tm[j - 1] + 0.04 if j > 0 and q[j - 1] < w_ else ta
            kc.append(w_); kt.append(max(tm[j] - ONSET, min(lo, tm[j] - 0.02)))
    order = np.argsort(kc, kind="stable"); kc = np.array(kc)[order]; kt = np.maximum.accumulate(np.array(kt)[order])
    times = np.interp(np.arange(L + 1), kc, kt)
    sents, a_ = [], 0
    for b_ in sent_ends:
        t0 = next((f2 * HOP for c, f1, f2 in anchors if c == a_), float(times[a_])); t1 = next((f1 * HOP for c, f1, f2 in anchors if c == b_), float(times[b_]))
        sents.append({"a": a_, "b": b_, "t0": round(float(t0), 3), "t1": round(float(max(t1, t0 + 0.2)), 3)}); a_ = b_
        while a_ < L and text[a_] == " ": a_ += 1
    out = {"dur": round(len(x) / sr, 3), "first": round(first * HOP, 3), "last": round(last * HOP, 3), "step": STEP,
           "cmap": [round(float(t), 3) for t in times[::STEP]] + ([round(float(times[-1]), 3)] if L % STEP else []),
           "sents": sents, "method": "syllable-dp", "syllables": len(exp), "nuclei": len(nuc), "unmatched_syllables": unmatched,
           "sentence_intervals": len(anchors) - 1, "mapped_intervals": mapped, "fallback_intervals": fallback,
           "anchors": 0, "sentence_ends": len(inner), "matched_sentence_ends": sum(j is not None for j in m1), "commas": 0, "matched_commas": 0}
    if report: print(f"   sentences {len(anchors) - 1}: syllable-aligned {mapped}, letter-weight fallback {fallback}; syllables {len(exp)}, nuclei {len(nuc)}, unmatched {unmatched}")
    return out

def align_global(text, x, sr, report=False):
    """Whole-scene alignment: expected syllable nuclei <-> detected nuclei in ONE dynamic programme (no sentence anchors needed);
    punctuation expects a pause, an unexpected pause is penalised (see _dp_match). Sentence times come from the result."""
    v = voiced_mask(x, sr); on = np.where(v)[0]; first, last = int(on[0]), int(on[-1]) + 1
    nuc = syl.detect_nuclei(x, sr); exp = syl.expected_nuclei(text); S, N = len(exp), len(nuc)
    if S < 3 or N < 3 or not (0.75 <= N / S <= 1.3): return None
    strength = [0.0] * S
    for j in range(1, S):
        seg = text[exp[j - 1]:exp[j]]
        strength[j] = 2.0 if re.search(r"[.!?:]", seg) else (1.0 if re.search(r"[,;]", seg) else 0.0)
    mt, cost = _dp_match(strength, nuc); okj = [j for j, t in enumerate(mt) if t is not None]
    if len(okj) < 0.7 * S: return None
    tm = [float(nuc[t]) if t is not None else None for t in mt]
    for j in range(S):
        if tm[j] is None:
            lo = max((k for k in okj if k < j), default=None); hi = min((k for k in okj if k > j), default=None)
            if lo is None: tm[j] = tm[hi] - 0.17 * (hi - j)
            elif hi is None: tm[j] = tm[lo] + 0.17 * (j - lo)
            else: tm[j] = tm[lo] + (tm[hi] - tm[lo]) * (j - lo) / (hi - lo)
    words = sorted(set([m.start() for m in re.finditer(r"\S+", text)] + [m.start() for m in re.finditer(r"(?<=-)[^\s-]", text)]))
    L = len(text); kc, kt = [0, L], [first * HOP, last * HOP]
    for j, c in enumerate(exp): kc.append(c); kt.append(tm[j])
    for w_ in words:
        j = next((j for j, c in enumerate(exp) if c >= w_), None)
        if j is None: continue
        lo = tm[j - 1] + 0.04 if j > 0 and exp[j - 1] < w_ else first * HOP
        kc.append(w_); kt.append(max(tm[j] - ONSET, min(lo, tm[j] - 0.02)))
    order = np.argsort(kc, kind="stable"); kc = np.array(kc)[order]; kt = np.maximum.accumulate(np.array(kt)[order])
    times = np.interp(np.arange(L + 1), kc, kt); cum = np.concatenate([[0], np.cumsum(v)])
    def voiced_end_after(t):
        f = int(t / HOP)
        while f < last and cum[min(len(v), f + 10)] - cum[f] > 0: f += 1
        return min(f, last) * HOP
    sent_ends = [m.end() for m in re.finditer(r"[.!?:](?=\s|$)", text)]
    if not sent_ends or sent_ends[-1] < len(text.rstrip()): sent_ends.append(len(text))
    sents, a_ = [], 0
    for b_ in sent_ends:
        ks = [k for k, c in enumerate(exp) if a_ <= c < b_]
        t0 = float(times[a_]); t1 = voiced_end_after(tm[ks[-1]]) if ks else float(times[b_])
        sents.append({"a": a_, "b": b_, "t0": round(t0, 3), "t1": round(float(max(t1, t0 + 0.2)), 3)}); a_ = b_
        while a_ < L and text[a_] == " ": a_ += 1
    out = {"dur": round(len(x) / sr, 3), "first": round(first * HOP, 3), "last": round(last * HOP, 3), "step": STEP,
           "cmap": [round(float(t), 3) for t in times[::STEP]] + ([round(float(times[-1]), 3)] if L % STEP else []),
           "sents": sents, "method": "syllable-dp", "syllables": S, "nuclei": N, "unmatched_syllables": S - len(okj),
           "sentence_intervals": len(sent_ends), "mapped_intervals": len(sent_ends), "fallback_intervals": 0,
           "anchors": 0, "sentence_ends": len(sent_ends) - 1, "matched_sentence_ends": len(sent_ends) - 1, "commas": 0, "matched_commas": 0}
    if report: print(f"   whole-scene alignment: syllables {S}, nuclei {N}, unmatched {S - len(okj)}, cost {cost:.1f}")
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
        METHOD = os.environ.get("ALIGN", "hybrid")
        r = ((align_global if METHOD == "global" else align_dp)(sc["text"], x, sr, report) if METHOD in ("hybrid", "global") else None) or align(sc["text"], x, sr, report)
        res[sc["id"]] = r
        if r.get("method") == "syllable-dp": print(f"{sc['id']:11s} {r['dur']:6.2f}s  syllable DP per sentence: {r['mapped_intervals']}/{r['sentence_intervals']} aligned (fallback {r['fallback_intervals']}), {r['syllables']} expected / {r['nuclei']} detected, {r['unmatched_syllables']} unmatched")
        else: print(f"{sc['id']:11s} {r['dur']:6.2f}s  PAUSE method (DP not applicable)  sentence ends {r['matched_sentence_ends']}/{r['sentence_ends']}  commas {r['matched_commas']}/{r['commas']}")
    json.dump(res, open(os.path.join(vo, "align.json"), "w"))
if __name__ == "__main__":
    main()
