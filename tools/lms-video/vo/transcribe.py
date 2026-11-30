#!/usr/bin/env python3
"""QA: transcribe a WAV with Gemini (checks that style instructions are not read aloud and words are pronounced)."""
import sys, json, base64, urllib.request
model = "gemini-3.5-transcribe"
for path in sys.argv[1:]:
    data = base64.b64encode(open(path, "rb").read()).decode()
    body = {"contents": [{"parts": [{"inlineData": {"mimeType": "audio/wav", "data": data}},
                                    {"text": "Transkripsikan ucapan dalam audio ini kata demi kata, apa adanya."}]}]}
    req = urllib.request.Request(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                                 data=json.dumps(body).encode(), headers={"Content-Type": "application/json", "x-goog-api-key": "proxy-injected"})
    try:
        d = json.load(urllib.request.urlopen(req, timeout=300))
        print(path.split("/")[-1], "::", " ".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"]).strip())
    except urllib.error.HTTPError as e:
        print(path, "HTTP", e.code, e.read()[:300].decode(errors="ignore"))
