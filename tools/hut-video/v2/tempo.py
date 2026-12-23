#!/usr/bin/env python3
"""tempo.py <factor> <take.wav> [...] : strip the TTS click/noise trailer, then speed the take up slightly (pitch kept, ffmpeg atempo).
Writes takes2/T-<name>.wav next to the source. Used when the narration has to fit a shorter cut."""
import sys, os, wave, subprocess, numpy as np
fac = float(sys.argv[1])
for p in sys.argv[2:]:
    w = wave.open(p); sr = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), np.int16).copy(); w.close()
    if np.sqrt(np.mean((x[-3960:] / 32768.0) ** 2)) > 0.2: x = x[:-3960]          # full-scale noise trailer of gemini-3.8-flash-tts
    x[:72] = 0                                                                      # ~1 ms click at the start
    tmp = p[:-4] + ".tmp.wav"; out = os.path.join(os.path.dirname(p), "T-" + os.path.basename(p))
    with wave.open(tmp, "wb") as o: o.setnchannels(1); o.setsampwidth(2); o.setframerate(sr); o.writeframes(x.tobytes())
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", tmp, "-af", f"atempo={fac}", "-ar", str(sr), "-ac", "1", "-c:a", "pcm_s16le", out], check=True)
    os.remove(tmp); d0 = len(x) / sr; d1 = wave.open(out).getnframes() / sr; print(f"{os.path.basename(out)} {d0:.2f}s -> {d1:.2f}s")
