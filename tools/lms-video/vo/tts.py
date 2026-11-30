#!/usr/bin/env python3
# Gemini TTS -> wav (ALNAV DMS LMS video, from tools/promo-video/vo/tts.py).
# Usage: tts.py MODEL VOICE textfile out.wav   (API key is injected by the network proxy; never in code or chat)
import sys, json, base64, urllib.request, wave
model, voice, tf, out = sys.argv[1:5]
text = open(tf).read()
body = {"contents": [{"parts": [{"text": text}]}],
        "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}}}
req = urllib.request.Request(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent", data=json.dumps(body).encode(),
                             headers={"Content-Type": "application/json", "x-goog-api-key": "proxy-injected"})
try:
    d = json.load(urllib.request.urlopen(req, timeout=300))
except urllib.error.HTTPError as e:
    print("HTTP", e.code, e.read()[:500].decode(errors="ignore")); sys.exit(1)
part = d["candidates"][0]["content"]["parts"][0]["inlineData"]
pcm = base64.b64decode(part["data"]); rate = 24000
if "rate=" in part.get("mimeType", ""): rate = int(part["mimeType"].split("rate=")[1].split(";")[0])
with wave.open(out, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm)
print(out, round(len(pcm) / 2 / rate, 2), "s", part.get("mimeType"))
