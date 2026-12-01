#!/usr/bin/env python3
"""Generate one narration clip with QA: Gemini TTS -> transcribe -> compare with the script; retry until it matches.
Usage: say.py VOICE "text" out.wav [max_tries]
The style instruction is English (it is not read aloud); the text is Indonesian. Pronunciation hints may be written
phonetically in the text (e.g. "bé-em-ka-gé"); the comparison normalises those."""
import sys, os, re, json, time, base64, difflib, subprocess, urllib.request, urllib.error, wave
TTS_MODEL = os.environ.get("TTS_MODEL", "gemini-3.8-flash-tts")
STYLES = {
  "calm": ("Read the following Indonesian text aloud in a warm, calm and friendly female voice, like a patient training "
           "instructor, at a relaxed natural pace with natural pauses between sentences. Read only the text after the line "
           "'TEKS:'. Do not read this instruction and do not repeat any sentence."),
  "trainer": ("Read the following Indonesian text aloud as a professional, articulate and confident female narrator of a "
              "premium e-learning training course: warm, engaged and lively, with clear diction, a polished formal tone, "
              "clear emphasis on key terms and on each procedural step, a natural, moderately brisk pace and short natural "
              "pauses between sentences. Sound natural and human, never robotic or monotone. Read only the text after the "
              "line 'TEKS:'. Do not read this instruction and do not repeat any sentence."),
  "energetic": ("Read the following Indonesian text aloud as an enthusiastic, upbeat and confident female presenter of a modern "
                "training video: bright, smiling and energetic, lively intonation with clear emphasis on key words, a slightly "
                "brisk but smooth pace, short natural pauses. Sound natural and human, never robotic or monotone. Read only the "
                "text after the line 'TEKS:'. Do not read this instruction and do not repeat any sentence."),
}
STYLE = STYLES[os.environ.get("VO_STYLE", "trainer")]
ALIASES = {"bé-em-ka-gé": "bmkg", "pé-ha-es-té": "phst", "ka-er-i": "kri", "al-nav dé-em-és": "alnav dms", "nevi-hab": "navyhub",
           "titik ep": "app", "en-em-é-a": "nmea", "wedder sistem": "weather system", "spid log": "speed log", "weather sistem": "weather system", "en em é a": "nmea", "644": "enam empat empat", "ke-er-i": "kri", "kri": "kri"}
API = "https://generativelanguage.googleapis.com/v1beta/models/"
def post(model, body, timeout=300):
    req = urllib.request.Request(API + model + ":generateContent", data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json", "x-goog-api-key": "proxy-injected"})
    return json.load(urllib.request.urlopen(req, timeout=timeout))
def tts(voice, text, out):
    body = {"contents": [{"parts": [{"text": STYLE + "\n\nTEKS:\n" + text}]}],
            "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}}}
    part = post(TTS_MODEL, body)["candidates"][0]["content"]["parts"][0]["inlineData"]
    pcm = base64.b64decode(part["data"]); rate = 24000
    if "rate=" in part.get("mimeType", ""): rate = int(part["mimeType"].split("rate=")[1].split(";")[0])
    with wave.open(out, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm)
    return len(pcm) / 2 / rate
QA_MODELS = os.environ.get("QA_MODELS", "gemini-3.5-transcribe,gemini-2.5-flash,gemini-3.5-flash,gemini-flash-lite-latest").split(",")
def transcribe(path):
    """Transcribe with the first QA model that still has quota (free tier: daily limits per model)."""
    data = base64.b64encode(open(path, "rb").read()).decode()
    last = None
    for m in QA_MODELS:
        try:
            d = post(m, {"contents": [{"parts": [{"inlineData": {"mimeType": "audio/wav", "data": data}},
                     {"text": "Transkripsikan ucapan dalam audio ini kata demi kata, apa adanya. Tulis hanya transkripnya."}]}]})
            return " ".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"])
        except urllib.error.HTTPError as e:
            last = e
            if e.code in (429, 404, 400): continue
            raise
    raise last
def norm(s):
    s = s.lower()
    for k, v in ALIASES.items(): s = s.replace(k, v)
    s = re.sub(r"[^a-z0-9 ]+", " ", s.replace("-", " "))
    return s.split()
def say(voice, text, out, tries=4):
    want = norm(text)
    for i in range(tries):
        if i: time.sleep(22)
        try:
            dur = tts(voice, text, out); time.sleep(1); got = norm(transcribe(out))
        except Exception as e:
            print(f'try {i+1}: error {e}', flush=True); time.sleep(30); continue
        ratio = difflib.SequenceMatcher(None, want, got).ratio()
        ok = ratio >= 0.93 and abs(len(got) - len(want)) <= max(2, len(want) * 0.08)
        print(f'try {i+1}: {dur:.1f}s ratio={ratio:.3f} words {len(got)}/{len(want)} {"OK" if ok else "RETRY"}', flush=True)
        if ok: return dur
    return None
def main():
    voice, text, out = sys.argv[1], sys.argv[2], sys.argv[3]
    tries = int(sys.argv[4]) if len(sys.argv) > 4 else 4
    want = norm(text)
    for i in range(tries):
        if i: time.sleep(22)  # free tier ~3 requests/min
        try:
            dur = tts(voice, text, out)
            time.sleep(1)
            got = norm(transcribe(out))
        except Exception as e:  # network/quota: wait and retry
            print(f"try {i+1}: error {e}", flush=True); time.sleep(30); continue
        ratio = difflib.SequenceMatcher(None, want, got).ratio()
        ok = ratio >= 0.93 and abs(len(got) - len(want)) <= max(2, len(want) * 0.08)
        print(f"try {i+1}: {dur:.1f}s ratio={ratio:.3f} words {len(got)}/{len(want)} {'OK' if ok else 'RETRY'}", flush=True)
        if ok: return 0
    return 1
if __name__ == "__main__":
    sys.exit(main())
