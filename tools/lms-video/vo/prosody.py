#!/usr/bin/env python3
"""Objective liveliness check of a narration clip (the agent cannot listen): pitch statistics with Praat.
Usage: prosody.py file.wav [...]   prints median F0 (Hz), pitch spread in semitones (std and 5-95 % range), share of
voiced time, intensity spread (dB). A lively, engaged delivery has a clearly wider pitch range than a flat one."""
import sys, numpy as np, parselmouth
def stats(path):
    snd = parselmouth.Sound(path)
    pitch = snd.to_pitch(time_step=0.01, pitch_floor=110, pitch_ceiling=520)
    f0 = pitch.selected_array["frequency"]; f = f0[f0 > 0]
    if len(f) < 20: return None
    st = 12 * np.log2(f / np.median(f))
    inten = snd.to_intensity(time_step=0.01).values[0]; iv = inten[inten > np.percentile(inten, 30)]
    return dict(dur=snd.duration, f0=float(np.median(f)), st_std=float(st.std()), st_range=float(np.percentile(st, 95) - np.percentile(st, 5)),
                voiced=len(f) / len(f0), int_sd=float(iv.std()))
if __name__ == "__main__":
    for p in sys.argv[1:]:
        s = stats(p)
        print(f"{p.split('/')[-1]:28s} " + ("too short" if not s else f"dur={s['dur']:5.1f}s  F0={s['f0']:5.0f} Hz  pitch sd={s['st_std']:.2f} st  range5-95={s['st_range']:.1f} st  voiced={s['voiced']:.2f}  intensity sd={s['int_sd']:.1f} dB"))
