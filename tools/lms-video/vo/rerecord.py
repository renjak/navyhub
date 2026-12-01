#!/usr/bin/env python3
"""Record several takes of ONE short passage (to replace a sentence in an existing scene), check each one and print the
numbers needed to choose: pace gate (a take that also speaks the director's notes is far too slow), two transcription models,
the strict phrase checks given with --need (regular expressions that must appear in the transcript, e.g. '\\bnavy\\b' for an
English pronunciation), and the prosody (median F0, pitch range) to compare with the scene it goes into.
Usage: rerecord.py VOICE "text" OUTDIR [takes=6] [--need REGEX ...] [--sub 'REGEX=>REPL' ...]
  --sub  rewrites BOTH the script text and the transcripts before they are compared (e.g. 'navy hub dot app=>navyhub app')
Env:   VO_EXTRA_NOTES (added to the director's notes), VO_STYLE, TARGET_F0 (default 207)
Writes OUTDIR/take-<n>.wav (24 kHz) and OUTDIR/takes.json."""
import sys, os, re, json, time, difflib, concurrent.futures as cf
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import say, prosody
args = sys.argv[1:]; need, subs, pos = [], [], []
i = 0
while i < len(args):
    if args[i] == "--need": need.append(args[i + 1]); i += 2
    elif args[i] == "--sub": subs.append(args[i + 1].split("=>", 1)); i += 2
    else: pos.append(args[i]); i += 1
voice, text, out = pos[0], pos[1], pos[2]; TAKES = int(pos[3]) if len(pos) > 3 else 6
TARGET_F0 = float(os.environ.get("TARGET_F0", "207")); os.makedirs(out, exist_ok=True)
def prep(s):
    s = s.lower()
    for a, b in subs: s = re.sub(a.lower(), b.lower(), s)
    return say.norm(s)
want = prep(text)
ASR = ["gemini-3.5-flash", "gemini-flash-lite-latest"]
PROMPT = "Transkripsikan ucapan dalam audio ini kata demi kata, persis seperti yang diucapkan. Tulis hanya transkripnya."
def asr(m, path):
    import base64
    data = base64.b64encode(open(path, "rb").read()).decode()
    for k in range(4):
        try:
            d = say.post(m, {"contents": [{"parts": [{"inlineData": {"mimeType": "audio/wav", "data": data}}, {"text": PROMPT}]}]}, timeout=90)
            return " ".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"]).strip()
        except Exception as e:
            if "429" in str(e): time.sleep(3 * (k + 1))
            else: time.sleep(1.5)
    return ""
rows = []
for n in range(1, TAKES + 1):
    path = os.path.join(out, f"take-{n}.wav")
    try:
        dur = say.tts(voice, text, path)
    except Exception as e:
        print(f"take {n}: TTS error {str(e)[:120]}", flush=True)
        if "429" in str(e): print("quota exhausted - stop"); break
        time.sleep(10); continue
    cps = say.pace(path, text); st = prosody.stats(path)
    with cf.ThreadPoolExecutor(2) as ex: heard = list(ex.map(lambda m: asr(m, path), ASR))
    ratios = [difflib.SequenceMatcher(None, want, prep(h)).ratio() for h in heard]
    needs = [all(re.search(r, h, re.I) for r in need) for h in heard]
    valid = say.PACE_MIN <= cps <= say.PACE_MAX and max(ratios) >= 0.93 and any(needs if need else [True])
    score = (min(st["st_range"], 15.0) - 11.0) - abs(st["f0"] - TARGET_F0) / 8.0 - max(0, 15 - cps) * 0.8 - max(0, cps - 18.5) * 0.6 if st else -9
    rows.append({"take": n, "path": path, "dur": round(dur, 2), "pace": round(cps, 2), "f0": round(st["f0"], 1) if st else None,
                 "range": round(st["st_range"], 2) if st else None, "ratio": [round(r, 3) for r in ratios], "need": needs, "valid": valid, "score": round(score, 2), "heard": heard})
    print(f"take {n}: {dur:5.2f}s pace {cps:5.2f} F0 {st['f0']:5.1f} range {st['st_range']:5.2f} st | ratio {ratios[0]:.2f}/{ratios[1]:.2f} need {needs} | {'VALID' if valid else 'invalid'} score {score:+.2f}", flush=True)
    for h in heard: print("      heard:", h[:150], flush=True)
    time.sleep(say.SLEEP)
json.dump(rows, open(os.path.join(out, "takes.json"), "w"), ensure_ascii=False, indent=1)
ok = [r for r in rows if r["valid"]]
print("best valid:", max(ok, key=lambda r: r["score"])["take"] if ok else "none")
