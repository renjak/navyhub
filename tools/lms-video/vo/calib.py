#!/usr/bin/env python3
"""Calibrate the narration alignment (align.json) against measured word start times.

Why: the pause / syllable alignment of align.py is good on average but wrong by 1-2 s where a pause was matched to the
wrong sentence boundary. A transcription model can tell what the FIRST word of a short audio window is, so for an
anchor word we cut windows that start at s = 0.2 s steps and look for the largest s that still starts with the word:
that is (almost) the moment the word begins. The measured times are then used as a monotone piecewise-linear correction
of the alignment of every scene, so sentence times, cue times and timeline anchors all follow the recording.

Steps (all results of the model are cached in asr-cache.jsonl, so a rerun costs nothing):
  calib.py anchors  BASE_DIR OUT_DIR                      -> OUT_DIR/anchors.json   (which words to measure)
  calib.py scan     BASE_DIR OUT_DIR [WORKERS=16]         -> OUT_DIR/measured.json  (coarse 0.2 s scan + 0.05 s refinement)
  calib.py apply    BASE_DIR OUT_DIR NEW_ALIGN.json [--holdout=0.25] -> calibrated align.json (+ validation on held-out anchors)
BASE_DIR holds <scene>.wav, align.json (the alignment to correct) and VARIANTS (env, comma separated plan.json dirs)
give extra guesses for the search range. Usage of the result: copy NEW_ALIGN.json to <vo dir>/align.json and rerun
scene/build-data.js, scene/export-tl.js and vo/mix.py (nothing in the audio changes)."""
import sys, os, re, json, io, wave, base64, time, random, threading, urllib.error, concurrent.futures as cf
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import say

STEP, FINE, WIN = 0.1, 0.05, 1.6         # coarse grid, refinement grid, window length (s)
MODELS = os.environ.get("CALIB_MODELS", "gemini-3.5-flash,gemini-flash-lite-latest").split(",")   # first = the model of the cache
EDGE_BIAS = 0.10                          # the model still recognises a word whose first ~0.1 s is cut off
DEAD = float(os.environ.get("CALIB_DEAD", "0.10"))   # a measured offset smaller than the measuring noise is not believed
GAP_MAX = 4.5                             # at least one anchor every GAP_MAX seconds of narration
STOP = set("yang dari pada akan atau dengan juga untuk serta bagi oleh dalam agar saat maka hanya telah sudah ini itu adalah dapat bisa "
           "lebih setiap semua tidak lalu kemudian sebagai tersebut ketika karena sehingga antara dapat sama masih para".split())
ENG = set("logbook archive personnel stock dashboard weather speed sounder echo log server admin online system".split())
BACK = [("al-nav dé-em-és", "ALNAV DMS"), ("ka-er-i", "KRI"), ("bé-em-ka-gé", "BMKG"), ("pé-ha-es-té", "PHST"),
        ("nevi-hab titik ep", "navyhub.app"), ("Navy Hub dot app", "navyhub.app"), ("en-em-é-a", "NMEA"), ("giro", "gyro"), ("enam empat empat", "644")]


def load_plan(d):
    return {p["id"]: p for p in json.load(open(os.path.join(d, "plan.json")))}


def ctime(cmap, step, c):
    k = c / step; k0 = min(int(k), len(cmap) - 1); k1 = min(k0 + 1, len(cmap) - 1)
    return cmap[k0] + (cmap[k1] - cmap[k0]) * (k - int(k))


def words(text, start=0):
    return [(start + m.start(), m.group()) for m in re.finditer(r"\S+", text[start:])]


def eligible(w):
    w = w.strip(".,;:!?\"'()").lower()
    return bool(re.fullmatch(r"[a-z]{4,}", w)) and w not in STOP and w not in ENG


def anchor_at(text, c, span=4):
    """First eligible word at or after char c (within `span` words) -> (char index, token, token2)."""
    ws = words(text, c)
    for i, (off, w) in enumerate(ws[:span]):
        if eligible(w):
            t = say.norm(w)
            if len(t) != 1: continue
            t2 = None
            if i + 1 < len(ws) and re.fullmatch(r"[a-zA-Z]{3,}[.,;:!?]?", ws[i + 1][1]):
                n2 = say.norm(ws[i + 1][1]); t2 = n2[0] if len(n2) == 1 else None
            return off, t[0], t2
    return None


def cue_starts(text, sents):
    """Character index where every subtitle cue starts: the same chunking as vo/mix.py."""
    def clean(s):
        for a, b in BACK: s = s.replace(a, b)
        return s
    out = []
    for sn in sents:
        a, b = sn["a"], sn["b"]; sent = text[a:b]
        wl = [(m.start(), m.group()) for m in re.finditer(r"\S+", sent)]
        chunks, cur, cur_len = [], [], 0
        for off, wd in wl:
            L = len(clean(wd))
            if cur and cur_len + 1 + L > 80: chunks.append(cur); cur, cur_len = [], 0
            cur.append((off, wd)); cur_len += L + (1 if cur_len else 0)
            if cur_len > 50 and wd[-1] in ",;:": chunks.append(cur); cur, cur_len = [], 0
        if cur: chunks.append(cur)
        if len(chunks) > 1 and sum(len(w) for _, w in chunks[-1]) < 14:
            chunks[-2] += chunks[-1]; chunks.pop()
        out += [a + ck[0][0] for ck in chunks]
    return out


def build_anchors(base, outdir):
    script = {s["id"]: s for s in json.load(open(os.path.join(HERE, "script.json")))["scenes"]}
    align = json.load(open(os.path.join(base, "align.json")))
    variants = [load_plan(d) for d in os.environ.get("VARIANTS", "").split(",") if d]
    tl = open(os.path.join(HERE, "..", "scene", "timeline.js"), encoding="utf-8").read()
    phr = {}
    for m in re.finditer(r'\bat\("(\w+)",\s*"([^"]+)"', tl):
        phr.setdefault(m.group(1), set()).add(m.group(2))
    out = []
    for sid, sc in script.items():
        text, al = sc["text"], align[sid]; targets = {}
        for sn in al["sents"]: targets.setdefault(sn["a"], "sent")
        for c in cue_starts(text, al["sents"]): targets.setdefault(c, "cue")
        for ph in phr.get(sid, ()):
            i = text.lower().find(ph.lower())
            if i >= 0: targets.setdefault(i, "tl")
        found = {}
        for c, kind in targets.items():
            a = anchor_at(text, c)
            if a:
                found.setdefault(a[0], {"sid": sid, "c": a[0], "tok": a[1], "tok2": a[2], "kinds": set()})["kinds"].add(kind)
        # fill gaps longer than GAP_MAX with the eligible word nearest to the middle of the gap
        for _ in range(60):
            cs = sorted(found); ts = [ctime(al["cmap"], al["step"], c) for c in cs]
            pts = [0.0] + ts + [al["dur"]]; cc = [0] + cs + [len(text)]
            gaps = [(pts[k + 1] - pts[k], k) for k in range(len(pts) - 1) if pts[k + 1] - pts[k] > GAP_MAX]
            if not gaps: break
            _, k = max(gaps); mid = (pts[k] + pts[k + 1]) / 2; best = None
            for off, w in words(text, cc[k]):
                if off >= cc[k + 1]: break
                if off > cc[k] and eligible(w):
                    t = ctime(al["cmap"], al["step"], off)
                    if pts[k] + 0.8 < t < pts[k + 1] - 0.8 and (best is None or abs(t - mid) < best[0]): best = (abs(t - mid), off)
            a = anchor_at(text, best[1], 1) if best else None
            if not a: break
            found.setdefault(a[0], {"sid": sid, "c": a[0], "tok": a[1], "tok2": a[2], "kinds": set()})["kinds"].add("fill")
        for c in sorted(found):
            a = found[c]; ts = [ctime(al["cmap"], al["step"], c)] + [ctime(v[sid]["cmap"], v[sid]["step"], c) for v in variants if sid in v]
            a["base"] = round(ts[0], 3); a["lo"] = round(min(ts) - 0.7, 3); a["hi"] = round(max(ts) + 0.7, 3); a["kinds"] = sorted(a["kinds"])
            out.append(a)
    os.makedirs(outdir, exist_ok=True)
    json.dump(out, open(os.path.join(outdir, "anchors.json"), "w"), indent=1, ensure_ascii=False)
    n = {s: sum(1 for a in out if a["sid"] == s) for s in script}
    print(len(out), "anchors", n)
    return out


# ───────────────────────── measuring ─────────────────────────
class Asr:
    def __init__(self, base, outdir, workers):
        self.base, self.path, self.workers = base, os.path.join(outdir, f"asr-cache-{MODELS[0]}.jsonl"), workers
        self.cache, self.lock, self.wav = {}, threading.Lock(), {}
        if os.path.exists(self.path):
            for line in open(self.path):
                try: r = json.loads(line); self.cache[(r["sid"], r["s"])] = r["toks"]
                except Exception: pass
        self.fh = open(self.path, "a"); self.done = 0; self.t0 = time.time()

    def audio(self, sid):
        if sid not in self.wav:
            w = wave.open(os.path.join(self.base, sid + ".wav")); self.wav[sid] = (np.frombuffer(w.readframes(w.getnframes()), np.int16), w.getframerate())
        return self.wav[sid]

    def b64(self, sid, s):
        x, sr = self.audio(sid); a = max(0, int(s * sr)); b = min(len(x), int((s + WIN) * sr)); buf = io.BytesIO()
        with wave.open(buf, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(x[a:b].tobytes())
        return base64.b64encode(buf.getvalue()).decode()

    def one(self, sid, s):
        data, last = self.b64(sid, s), None
        body = {"contents": [{"parts": [{"inlineData": {"mimeType": "audio/wav", "data": data}},
                {"text": "Transkripsikan ucapan dalam audio ini kata demi kata, apa adanya. Tulis hanya transkripnya."}]}]}
        for model in MODELS:
            for k in range(4):
                try:
                    d = say.post(model, body, timeout=90)
                    return model, say.norm(" ".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"]))
                except urllib.error.HTTPError as e:
                    last = e
                    if e.code == 429: time.sleep(3 * (k + 1)); continue      # rate limit: wait, same model
                    break                                                   # model gone / refused: next model
                except Exception as e: last = e; time.sleep(1.5 * (k + 1))
        raise last

    def need(self, pairs):
        todo = sorted({(sid, round(s, 3)) for sid, s in pairs if (sid, round(s, 3)) not in self.cache})
        if not todo: return
        print(f"  {len(todo)} requests ...", flush=True)
        def job(p):
            model, toks = self.one(*p)
            with self.lock:
                self.cache[p] = toks; self.fh.write(json.dumps({"sid": p[0], "s": p[1], "model": model, "toks": toks}, ensure_ascii=False) + "\n"); self.fh.flush(); self.done += 1
                if self.done % 500 == 0: print(f"    {self.done} done, {time.time() - self.t0:.0f} s", flush=True)
        with cf.ThreadPoolExecutor(self.workers) as ex:
            for f in cf.as_completed([ex.submit(job, p) for p in todo]):
                try: f.result()
                except Exception as e: print("    request failed:", str(e)[:100], flush=True)


def tm(a, b, n):
    k = min(n, len(a), len(b)); return a == b or (k >= 3 and a[:k] == b[:k])


def passes(a, toks):
    if not toks or not tm(a["tok"], toks[0], 4): return False
    return a["tok2"] is None or (len(toks) > 1 and tm(a["tok2"], toks[1], 3))


def lattice(lo, hi, step):
    k0 = int(np.ceil(lo / step - 1e-9)); k1 = int(np.floor(hi / step + 1e-9)); return [round(k * step, 3) for k in range(max(0, k0), k1 + 1)]


def main_cluster(a, asr, dur):
    """Grid starts (ascending) of the main run of windows that begin with the anchor word; [] if none does. The right end
    is where the word starts to be cut off (the model still recognises a word whose first 0.1-0.3 s are missing, more so
    for long words); the left end is where the previous word stops being the first word."""
    pts = [s for s in lattice(a["lo"], min(a["hi"], dur), STEP) if (a["sid"], s) in asr.cache]
    ok = [s for s in pts if passes(a, asr.cache[(a["sid"], s)])]
    if not ok: return []
    clusters, cur = [], [ok[0]]
    for s in ok[1:]:
        if s - cur[-1] <= 2 * STEP + 1e-6: cur.append(s)      # one failing grid point inside a cluster is allowed
        else: clusters.append(cur); cur = [s]
    clusters.append(cur)
    return max(clusters, key=lambda c: (len(c), -abs(np.mean(c) - a["base"])))


def refine_edge(a, asr, r):
    m = 0
    for k in (1,):
        t = (a["sid"], round(r + FINE * k, 3)); toks = asr.cache.get(t)
        if toks is not None and passes(a, toks): m = k
        else: break
    return r + FINE * m


def onsets(base, sid):
    """Times where speech starts after a real pause (>= 0.12 s below -38 dB, then a jump to > -25 dB)."""
    import parselmouth
    it = parselmouth.Sound(os.path.join(base, sid + ".wav")).to_intensity(minimum_pitch=100, time_step=0.01)
    t, v = it.xs(), it.values[0]; v = v - v.max(); out = []; low = 0
    for i in range(len(v)):
        if v[i] <= -38: low += 1
        else:
            if low >= 12 and v[i:i + 8].max() > -25: out.append(float(t[i]))      # first frame that leaves the pause (speech within 80 ms)
            low = 0
    return out


def scan(base, outdir, workers):
    anchors = json.load(open(os.path.join(outdir, "anchors.json"))); asr = Asr(base, outdir, workers)
    dur = {s: json.load(open(os.path.join(base, "align.json")))[s]["dur"] for s in {a["sid"] for a in anchors}}
    print("coarse scan"); asr.need([(a["sid"], s) for a in anchors for s in lattice(a["lo"], min(a["hi"], dur[a["sid"]]), STEP)])
    miss = [a for a in anchors if not main_cluster(a, asr, dur[a["sid"]])]
    if miss:
        print(f"{len(miss)} anchors without a hit, widening their range by 1.6 s")
        for a in miss: a["lo"] = round(max(0, a["lo"] - 1.6), 3); a["hi"] = round(a["hi"] + 1.6, 3)
        asr.need([(a["sid"], s) for a in miss for s in lattice(a["lo"], min(a["hi"], dur[a["sid"]]), STEP)])
    print("refinement"); clus = {}
    for a in anchors:
        c = main_cluster(a, asr, dur[a["sid"]])
        if c: clus[(a["sid"], a["c"])] = c
    asr.need([(a["sid"], clus[(a["sid"], a["c"])][-1] + FINE) for a in anchors if (a["sid"], a["c"]) in clus])
    ons = {sid: onsets(base, sid) for sid in dur}; res = []
    texts = {sc["id"]: sc["text"] for sc in json.load(open(os.path.join(HERE, "script.json")))["scenes"]}
    for a in anchors:
        c = clus.get((a["sid"], a["c"]))
        if not c: a["T"] = None; a["status"] = "no hit"; res.append(a); continue
        L, R = c[0], refine_edge(a, asr, c[-1]); b = a["base"]
        L_known = L > a["lo"] + STEP / 2 and L > 0.05                        # else the pass region runs past the searched range
        Lc = (L - 0.05) if L_known else -1e9
        a["L"], a["R"] = (round(L, 3) if L_known else None), round(R, 3)
        after_pause = bool(re.search(r"[.,;:!?]\s*$", texts[a["sid"]][:a["c"]]))      # only then a pause precedes the word itself
        cand = [o for o in ons[a["sid"]] if max(Lc, R - 0.8) <= o <= R + 0.03] if after_pause else []
        if cand: a["T"], a["status"] = round(max(cand), 3), "onset"
        elif b < Lc: a["T"], a["status"] = round(L, 3), "later"              # the base alignment says too early
        elif b > R: a["T"], a["status"] = round(max(Lc, R - EDGE_BIAS), 3), "earlier"   # ... too late
        else: a["T"], a["status"] = b, "consistent"
        res.append(a)
    json.dump(res, open(os.path.join(outdir, "measured.json"), "w"), indent=1, ensure_ascii=False)
    n = lambda s: sum(1 for a in res if a["status"] == s)
    print(f"measured {len(res) - n('no hit')} of {len(res)} anchors: {n('onset')} at a pause onset, {n('consistent')} consistent with the base alignment, "
          f"{n('later')} later and {n('earlier')} earlier than the base alignment says, {n('no hit')} not heard")


# ───────────────────────── applying ─────────────────────────
def warp_scene(al, pts):
    """pts: [(base time, measured time)] increasing -> function base time -> corrected time."""
    b = np.array([p[0] for p in pts]); T = np.array([p[1] for p in pts]); e = T - b
    def W(t):
        t = np.asarray(t, float); out = t + np.interp(t, b, e)
        return np.clip(out, 0.0, al["dur"])
    return W


def clean_points(al, items):
    """Keep a strictly increasing set of (b, T): drop anchors that contradict their neighbours. A time found at a pause onset
    (accurate to ~0.03 s) is never dropped for looking odd: a real local misalignment looks like an outlier."""
    items = sorted(items, key=lambda x: x[0]); med = float(np.median([T - b for b, T, _ in items])) if items else 0.0
    precise = lambda a: a.get("status") == "onset"
    keep = []
    for b, T, a in items:
        while keep and T <= keep[-1][1] + 0.05:
            prev = keep[-1]
            if precise(a) and not precise(prev[2]): keep.pop()
            elif precise(prev[2]) and not precise(a): break
            elif abs((T - b) - med) < abs((prev[1] - prev[0]) - med): keep.pop()
            else: break
        if keep and T <= keep[-1][1] + 0.05: continue
        keep.append((b, T, a))
    changed = True
    while changed and len(keep) >= 3:                                   # isolated outliers (not the precise ones)
        changed = False
        for i in range(1, len(keep) - 1):
            if precise(keep[i][2]): continue
            (b0, T0, _), (b1, T1, _), (b2, T2, _) = keep[i - 1], keep[i], keep[i + 1]
            e0, e1, e2 = T0 - b0, T1 - b1, T2 - b2
            if abs(e1 - (e0 + (e2 - e0) * (b1 - b0) / max(b2 - b0, 1e-6))) > 0.9 and abs(e0 - e2) < 0.5: keep.pop(i); changed = True; break
    return keep


def apply(base, outdir, new_path, holdout):
    align = json.load(open(os.path.join(base, "align.json"))); meas = [a for a in json.load(open(os.path.join(outdir, "measured.json"))) if a.get("T") is not None]
    rnd = random.Random(7); held = set()
    if holdout > 0:
        for sid in align:
            xs = [a for a in meas if a["sid"] == sid]; rnd.shuffle(xs); held |= {(a["sid"], a["c"]) for a in xs[:int(round(len(xs) * holdout))]}
    new, dropped = json.loads(json.dumps(align)), []
    stats = {"base": [], "cal": []}
    for sid, al in align.items():
        xs = [a for a in meas if a["sid"] == sid and (a["sid"], a["c"]) not in held]
        def believe(b, T, st): d = T - b; return b + float(np.sign(d)) * max(0.0, abs(d) - (0.04 if st == "onset" else DEAD))
        items = []
        for a in xs:
            b = ctime(al["cmap"], al["step"], a["c"]); items.append((b, believe(b, a["T"], a["status"]), a))
        keep = clean_points(al, items); dropped += [a for _, _, a in items if a not in [k[2] for k in keep]]
        if not keep: continue
        W = warp_scene(al, [(b, T) for b, T, _ in keep])
        n = new[sid]; n["cmap"] = [round(float(W(x)), 3) for x in al["cmap"]]
        for i, sn in enumerate(n["sents"]):
            sn["t0"] = round(float(W(al["sents"][i]["t0"])), 3); sn["t1"] = round(float(W(al["sents"][i]["t1"])), 3)
        for i in range(len(n["sents"]) - 1): n["sents"][i]["t1"] = round(min(n["sents"][i]["t1"], n["sents"][i + 1]["t0"] - 0.03), 3)
        for i in range(1, len(n["cmap"])): n["cmap"][i] = max(n["cmap"][i], n["cmap"][i - 1])
        for a in meas:
            if a["sid"] == sid and (a["sid"], a["c"]) in held:
                b = ctime(al["cmap"], al["step"], a["c"]); stats["base"].append(abs(a["T"] - b)); stats["cal"].append(abs(a["T"] - float(W(b))))
    json.dump(new, open(new_path, "w"), indent=1)
    print(f"{len(meas)} measured anchors; {len(dropped)} dropped as inconsistent: " + ", ".join(f"{a['sid']}:{a['tok']}" for a in dropped))
    if holdout > 0 and stats["base"]:
        for k in ("base", "cal"):
            e = np.array(stats[k]); print(f"held-out {k:4s}: {len(e)} anchors  median {np.median(e):.2f} s  mean {e.mean():.2f} s  p90 {np.percentile(e, 90):.2f} s  max {e.max():.2f} s  within 0.3 s: {int((e <= 0.3).sum())}/{len(e)}")
    else:
        allb = [abs(a["T"] - ctime(align[a["sid"]]["cmap"], align[a["sid"]]["step"], a["c"])) for a in meas]
        print(f"all anchors, base alignment vs measured: median {np.median(allb):.2f} s mean {np.mean(allb):.2f} s p90 {np.percentile(allb, 90):.2f} s max {np.max(allb):.2f} s")


if __name__ == "__main__":
    cmd, base, outdir = sys.argv[1], sys.argv[2], sys.argv[3]
    if cmd == "anchors": build_anchors(base, outdir)
    elif cmd == "scan": scan(base, outdir, int(sys.argv[4]) if len(sys.argv) > 4 else 16)
    elif cmd == "apply":
        ho = 0.0
        for x in sys.argv[5:]:
            if x.startswith("--holdout="): ho = float(x.split("=")[1])
        apply(base, outdir, sys.argv[4], ho)
