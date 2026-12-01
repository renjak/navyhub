#!/usr/bin/env python3
"""Syllable helpers for the word alignment (vo/align.py).
expected_nuclei(text)  : character index of every syllable nucleus of an Indonesian text (each vowel letter is a nucleus,
                         except the diphthongs ai / au / oi which count once; hyphens of the phonetic respellings such as
                         "bé-em-ka-gé" simply separate syllables; digits and punctuation are ignored).
detect_nuclei(x, sr)   : times (s) of syllable nuclei found in the recording = peaks of the smoothed intensity contour that
                         are voiced and separated by a dip of at least DIP dB (after De Jong & Wempe, 2009)."""
import numpy as np
VOW = set("aeiouéèêëóòôíìîúùûáàâ")
# English words of the script as the TTS speaks them (offsets of the nucleus letters inside the word); Indonesian spelling
# rules would count too many syllables for them
EN = {"logbook": (1, 5), "archive": (0, 4), "speed": (2,), "sounder": (1, 5), "weather": (1, 5), "system": (1, 4), "stock": (2,),
      "personnel": (1, 4, 7), "echo": (0, 3), "log": (1,), "server": (1, 4), "admin": (0, 3), "online": (0, 3, 5)}
def expected_nuclei(text):
    """Character index of every syllable nucleus. Each vowel letter is a nucleus except the diphthongs ai / au / oi;
    the English words listed in EN use their spoken nuclei."""
    import re
    pos = []
    for m in re.finditer(r"[^\W\d_]+", text):
        w = m.group(); low = w.lower()
        if low in EN: pos += [m.start() + o for o in EN[low]]; continue
        i = 0; n = len(low)
        while i < n:
            if low[i] in VOW:
                pos.append(m.start() + i)
                if i + 1 < n and low[i:i + 2] in ("ai", "au", "oi"): i += 1
            i += 1
    return pos
def detect_nuclei(x, sr, dip=0.6, rel=27.0):
    import parselmouth
    snd = parselmouth.Sound(x.astype(np.float64), sampling_frequency=sr)
    inten = snd.to_intensity(minimum_pitch=80.0, time_step=0.005)
    iv = np.array(inten.values[0]); ts = np.array(inten.xs())
    k = 5; iv = np.convolve(np.pad(iv, (k // 2, k // 2), mode="edge"), np.ones(k) / k, mode="valid")      # ~25 ms smoothing
    pitch = snd.to_pitch(time_step=0.005, pitch_floor=75, pitch_ceiling=520)
    f0 = np.array(pitch.selected_array["frequency"]); pt = np.array(pitch.xs())
    top = np.percentile(iv, 98)
    cand = [i for i in range(1, len(iv) - 1) if iv[i] > iv[i - 1] and iv[i] >= iv[i + 1] and iv[i] > top - rel]
    keep = []
    for i in cand:
        j = int(np.searchsorted(pt, ts[i]))
        if not (0 <= j < len(f0) and f0[max(0, j - 3):j + 4].max() > 0): continue                          # must be voiced
        if keep:
            last = keep[-1]; valley = iv[last:i + 1].min()
            if valley <= min(iv[last], iv[i]) - dip and ts[i] - ts[last] >= 0.07: keep.append(i)
            elif iv[i] > iv[last] and ts[i] - ts[last] < 0.07 or (valley > min(iv[last], iv[i]) - dip and iv[i] > iv[last]): keep[-1] = i
        else: keep.append(i)
    return ts[keep]
if __name__ == "__main__":
    import sys, json, os, wave
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    vo = sys.argv[1]
    script = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "script.json")))["scenes"]
    for sc in script:
        p = os.path.join(vo, sc["id"] + ".wav")
        if not os.path.exists(p): continue
        w = wave.open(p); x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
        S = len(expected_nuclei(sc["text"])); N = len(detect_nuclei(x, w.getframerate()))
        print(f"{sc['id']:11s} expected {S:4d}  detected {N:4d}  ratio {N / S:.2f}")
