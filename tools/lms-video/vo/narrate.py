#!/usr/bin/env python3
"""Generate every narration clip of vo/script.json with one voice (QA via say.say). Usage: narrate.py VOICE OUTDIR [scene ids...]
Writes OUTDIR/<id>.wav and OUTDIR/durations.json. Skips scenes whose WAV already exists unless named explicitly."""
import sys, os, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import say
voice, out = sys.argv[1], sys.argv[2]; only = set(sys.argv[3:])
os.makedirs(out, exist_ok=True)
script = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "script.json")))
dpath = os.path.join(out, "durations.json")
durs = json.load(open(dpath)) if os.path.exists(dpath) else {}
first = True
for sc in script["scenes"]:
    wav = os.path.join(out, sc["id"] + ".wav")
    if (only and sc["id"] not in only) or (not only and os.path.exists(wav) and sc["id"] in durs): continue
    if not first: time.sleep(say.SLEEP)
    first = False
    print("==", sc["id"], flush=True)
    d = say.say(voice, sc["text"], wav)
    if d is None: print("FAILED", sc["id"], flush=True); continue
    durs[sc["id"]] = round(d, 3)
    json.dump(durs, open(dpath, "w"), indent=1)
print(json.dumps(durs, indent=1))
