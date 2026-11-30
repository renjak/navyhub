#!/usr/bin/env python3
# Lyria music via Gemini API (key injected by proxy). Usage: music.py MODEL out_prefix
import sys, json, base64, urllib.request
model, out = sys.argv[1:3]
prompt = ("Instrumental corporate tech promo underscore, 60 seconds, about 100 BPM, no vocals. "
          "0-13s: dark, tense ambient pads and a soft ticking pulse. 13-17s: rising swell into a bright reveal hit. "
          "17-55s: confident, modern, optimistic electronic-orchestral groove with light percussion, warm synth plucks and subtle strings, "
          "steady and uncluttered so a voice-over sits on top. 55-60s: final uplifting chord, then a clean ending with a short tail.")
body = {"contents": [{"parts": [{"text": prompt}]}]}
req = urllib.request.Request(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent", data=json.dumps(body).encode(),
                             headers={"Content-Type": "application/json", "x-goog-api-key": "proxy-injected"})
try: d = json.load(urllib.request.urlopen(req, timeout=600))
except urllib.error.HTTPError as e: print("HTTP", e.code, e.read()[:600].decode(errors="ignore")); sys.exit(1)
for i, p in enumerate(d["candidates"][0]["content"]["parts"]):
    if "inlineData" in p:
        mt = p["inlineData"]["mimeType"]; ext = "mp3" if "mp" in mt else "wav"
        open(f"{out}-{i}.{ext}", "wb").write(base64.b64decode(p["inlineData"]["data"])); print("wrote", f"{out}-{i}.{ext}", mt)
    elif "text" in p: print("text:", p["text"][:300])
