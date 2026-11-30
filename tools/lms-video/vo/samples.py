#!/usr/bin/env python3
"""Make one voice sample per candidate female voice (Gemini TTS free tier: ~3 requests/min, so wait between calls)."""
import subprocess, sys, time, os
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
model = os.environ.get("TTS_MODEL", "gemini-3.8-flash-tts")
voices = sys.argv[2:] or ["Sulafat", "Despina", "Vindemiatrix", "Achernar"]
here = os.path.dirname(os.path.abspath(__file__))
for i, v in enumerate(voices):
    if i: time.sleep(22)
    wav = os.path.join(out, f"sample-{v}.wav")
    r = subprocess.run([sys.executable, os.path.join(here, "tts.py"), model, v, os.path.join(here, "sample.txt"), wav], capture_output=True, text=True)
    print(v, r.stdout.strip(), r.stderr.strip()[-300:], flush=True)
