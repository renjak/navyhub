#!/usr/bin/env python3
"""Generate one narration clip with QA: Gemini TTS -> transcribe -> compare with the script; retry until it matches.
Usage: say.py VOICE "text" out.wav [max_tries]
The style instruction is English (it is not read aloud); the text is Indonesian. Pronunciation hints may be written
phonetically in the text (e.g. "bé-em-ka-gé"); the comparison normalises those."""
import sys, os, re, json, time, base64, difflib, subprocess, urllib.request, urllib.error, wave
TTS_MODEL = os.environ.get("TTS_MODEL", "gemini-3.8-flash-tts")
# Style direction. Gemini TTS has no system instruction ("Developer instruction is not enabled for this model") and it
# often reads a free-text instruction aloud ("Say the following in the voice of ...: <text>" was read aloud 2/2, the old
# "... Read only the text after the line 'TEKS:'" prefix about half of the time, which looked like a half-speed take).
# The structured form below (audio profile / director's notes / transcript) was read correctly 2/2 in the same test
# (1 Dec 2026) - only the transcript is spoken. The pace gate in say() still rejects any take that contains extra speech.
STYLES = {
  "calm": ("A warm, calm and friendly Indonesian female training instructor.",
           "Style: patient, friendly, reassuring; natural and human, never robotic.\nPacing: relaxed and natural, with natural pauses between sentences."),
  "energetic": ("An enthusiastic, upbeat and confident Indonesian female presenter of a modern training video.",
                "Style: bright, smiling and energetic; lively intonation with clear emphasis on key words; natural and human, never robotic or monotone.\n"
                "Pacing: slightly brisk but smooth, with short natural pauses."),
  "presenter": ("An enthusiastic, upbeat and confident Indonesian female presenter of a premium training video.",
                "Style: bright, smiling and energetic; lively, expressive intonation with clear emphasis on key words; warm and professional; "
                "natural and human, never flat, robotic or monotone.\nPacing: moderate, clear and lively - never rushed - with short natural pauses between sentences."),
  "trainer": ("A professional Indonesian female narrator of a premium e-learning training course.",
              "Style: warm, enthusiastic and confident - bright, smiling energy and lively intonation with clear emphasis on key terms - "
              "while keeping a polished, formal, professional tone and clear diction; natural and human, never robotic or monotone.\n"
              "Pacing: one steady, natural, moderately brisk pace from the first word to the last; short natural pauses between sentences."),
}
PROFILE, NOTES = STYLES[os.environ.get("VO_STYLE", "presenter")]
LANG = os.environ.get("VO_LANG", "Indonesian. Read the transcript exactly as written, once.")   # the language line of the director's notes
EXTRA = os.environ.get("VO_EXTRA_NOTES", "")     # e.g. a pronunciation note; stays inside the director's notes (never spoken)
TEMPLATE = os.environ.get("VO_TEMPLATE", "") == "1"
def prompt(text):
    # 22 Dec 2026: gemini-3.8-flash-tts no longer obeys the structured template - it ad-libs extra speech (30-43 s clips for one
    # short sentence) - and ANY style prefix, Indonesian or English ("Dengan tegas dan berwibawa:", "Say firmly and proudly:"), is
    # read aloud (12/12 takes). Plain text is spoken exactly, so that is the default; style comes from the voice choice and the
    # punctuation only. VO_TEMPLATE=1 brings the old template back. The transcription check can hide a read-aloud instruction,
    # so the duration / pace gate is the real guard.
    if not TEMPLATE: return text
    return ("# AUDIO PROFILE\n" + PROFILE + "\n\n## DIRECTOR'S NOTES\n" + NOTES +
            "\nLanguage: " + LANG + ((" " + EXTRA) if EXTRA else "") + "\n\n## TRANSCRIPT\n" + text)
ALIASES = {"bé-em-ka-gé": "bmkg", "pé-ha-es-té": "phst", "ka-er-i": "kri", "al-nav dé-em-és": "alnav dms", "nevi-hab": "navyhub", "navy hub dot app": "navyhub app", "navyhub.app": "navyhub app",
           "titik ep": "app", "stok": "stock", "personel": "personnel", "arsip": "archive", "materil": "materiil", "en-em-é-a": "nmea", "wedder sistem": "weather system", "spid log": "speed log", "weather sistem": "weather system", "en em é a": "nmea", "644": "enam empat empat", "ke-er-i": "kri", "kri": "kri"}
API = "https://generativelanguage.googleapis.com/v1beta/models/"
def post(model, body, timeout=300):
    req = urllib.request.Request(API + model + ":generateContent", data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json", "x-goog-api-key": "proxy-injected"})
    return json.load(urllib.request.urlopen(req, timeout=timeout))
def clean_pcm(pcm, rate):
    """gemini-3.8-flash-tts (seen 22 Dec 2026) puts a ~1 ms click at the start of every clip and 3960 samples (0.165 s) of full-scale
    garbage after the speech. Cut both: the tail only when it matches the signature (loud tail, quiet audio just before it)."""
    import array, sys
    a = array.array("h"); a.frombytes(pcm)
    if sys.byteorder == "big": a.byteswap()
    n = round(0.165 * rate)
    if len(a) > n + rate // 10 and max(map(abs, a[-n:])) > 26000 and max(map(abs, a[-n - rate // 50:-n])) < 9800: del a[-n:]
    for i in range(min(len(a), round(0.003 * rate))): a[i] = 0
    if sys.byteorder == "big": a.byteswap()
    return a.tobytes()
def tts(voice, text, out):
    body = {"contents": [{"parts": [{"text": prompt(text)}]}],
            "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}}}
    part = post(TTS_MODEL, body)["candidates"][0]["content"]["parts"][0]["inlineData"]
    pcm = base64.b64decode(part["data"]); rate = 24000
    if "rate=" in part.get("mimeType", ""): rate = int(part["mimeType"].split("rate=")[1].split(";")[0])
    pcm = clean_pcm(pcm, rate)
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
PACE_MIN, PACE_MAX = float(os.environ.get("PACE_MIN", "14.8")), float(os.environ.get("PACE_MAX", "20.0"))
SLEEP = float(os.environ.get("TTS_SLEEP", "6"))  # paid tier: short pause between requests
def pace(path, text):
    """Characters (letters/digits of the normalised text) per VOICED second; silence is excluded."""
    import numpy as np
    w = wave.open(path); sr = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    hop = int(0.02 * sr); n = len(x) // hop
    if n < 5: return 0.0
    rms = np.sqrt(np.mean(x[: n * hop].reshape(n, hop) ** 2, axis=1) + 1e-12)
    voiced = float((rms >= np.percentile(rms, 95) * 10 ** (-32 / 20)).sum()) * 0.02
    return sum(len(wd) for wd in norm(text)) / max(voiced, 0.1)
def say(voice, text, out, tries=6):
    """TTS with QA: the transcript must match the script AND the pace must be inside [PACE_MIN, PACE_MAX]."""
    want = norm(text)
    for i in range(tries):
        if i: time.sleep(SLEEP)
        try:
            dur = tts(voice, text, out)
            cps = pace(out, text)
            if not (PACE_MIN <= cps <= PACE_MAX):  # cheap check first: no transcription request for a wrong-pace take
                print(f'try {i+1}: {dur:.1f}s pace={cps:.1f} cps outside {PACE_MIN}-{PACE_MAX} RETRY', flush=True); continue
            time.sleep(1); got = norm(transcribe(out))
        except Exception as e:
            print(f'try {i+1}: error {e}', flush=True); time.sleep(20); continue
        ratio = difflib.SequenceMatcher(None, want, got).ratio()
        ok = ratio >= 0.93 and abs(len(got) - len(want)) <= max(2, len(want) * 0.08)
        print(f'try {i+1}: {dur:.1f}s pace={cps:.1f} ratio={ratio:.3f} words {len(got)}/{len(want)} {"OK" if ok else "RETRY"}', flush=True)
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
