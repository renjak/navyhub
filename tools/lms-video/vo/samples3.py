#!/usr/bin/env python3
"""Voice samples in the training-class style (owner, 1 Dec 2026: premium professional class). Usage: samples3.py OUTDIR VOICE..."""
import sys, os, time, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import say
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
sc = {s["id"]: s["text"] for s in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "script.json")))["scenes"]}
TXT = sc["tujuan"] + " " + sc["masuk"]
for i, v in enumerate(sys.argv[2:]):
    if i: time.sleep(22)
    print("==", v, flush=True)
    say.say(v, TXT, os.path.join(out, f"kelas-{v}.wav"), tries=3)
