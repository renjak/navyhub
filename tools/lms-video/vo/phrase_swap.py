#!/usr/bin/env python3
"""Swap ONE phrase of a finalized narration wav (48 kHz mono) for a phrase from another recording, keeping the total length.
Use it when a word must be said differently (e.g. an English web address in an Indonesian sentence: the TTS keeps reading
English words with an Indonesian accent, so the phrase is recorded in an English carrier sentence and cut out).
Usage: phrase_swap.py BASE.wav OUT.wav B0 B1 NEW.wav N0 N1 [GAIN_DB=0] [PITCH_ST=0] [MAXSTRETCH=1.10] [LEAD_SHARE=0.4]
  B0..B1 : stretch of BASE to replace; both ends inside the silent gaps next to the phrase (seconds)
  N0..N1 : the phrase in NEW with a little silence on both sides (seconds); NEW may have any sample rate
The phrase is slowed down (at most MAXSTRETCH) to fill the stretch; what is still missing becomes silence around it
(LEAD_SHARE before, the rest after). Joints are 8 ms cross-fades inside silence."""
import sys, os, wave, subprocess, tempfile
import numpy as np
base_p, out_p, b0, b1, new_p, n0, n1 = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), sys.argv[5], float(sys.argv[6]), float(sys.argv[7])
gain_db = float(sys.argv[8]) if len(sys.argv) > 8 else 0.0
pitch_st = float(sys.argv[9]) if len(sys.argv) > 9 else 0.0
max_stretch = float(sys.argv[10]) if len(sys.argv) > 10 else 1.10
lead_share = float(sys.argv[11]) if len(sys.argv) > 11 else 0.4
SR = 48000
def load(p):
    w = wave.open(p); assert w.getframerate() == SR and w.getnchannels() == 1, p
    return np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float64)
B = load(base_p)
span = b1 - b0; phrase_len = n1 - n0
stretch = float(np.clip((span - 0.14) / phrase_len, 1.0, max_stretch))        # at least 70 ms of silence on each side
tmp = tempfile.mkdtemp(); cutp = os.path.join(tmp, "cut.wav"); outp = os.path.join(tmp, "ph.wav")
rb = [f"tempo={1 / stretch:.5f}"] + ([f"pitch={2 ** (pitch_st / 12):.5f}"] if abs(pitch_st) > 1e-6 else [])
af = f"atrim=start={n0}:end={n1},asetpts=PTS-STARTPTS,highpass=f=70,aresample={SR}:resampler=soxr,rubberband=" + ":".join(rb) + ":formant=preserved:pitchq=quality"
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", new_p, "-af", af, "-ac", "1", "-c:a", "pcm_s16le", "-ar", str(SR), outp], check=True)
P = load(outp) * 10 ** (gain_db / 20)
i0, i1 = int(round(b0 * SR)), int(round(b1 * SR)); n = i1 - i0
fade = int(0.008 * SR); P = P.copy(); P[:fade] *= np.linspace(0, 1, fade); P[-fade:] *= np.linspace(1, 0, fade)
rest = n - len(P); assert rest >= 0, f"phrase {len(P) / SR:.3f} s does not fit {n / SR:.3f} s"
lead = int(round(rest * lead_share)); seg = np.concatenate([np.zeros(lead), P, np.zeros(rest - lead)])
out = B.copy(); out[i0:i1] = seg
xf = int(0.008 * SR); ramp = np.linspace(0, 1, xf)
out[i0:i0 + xf] = B[i0:i0 + xf] * (1 - ramp) + seg[:xf] * ramp
out[i1 - xf:i1] = seg[n - xf:] * (1 - ramp) + B[i1 - xf:i1] * ramp
assert len(out) == len(B)
with wave.open(out_p, "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(np.clip(out, -32768, 32767).astype(np.int16).tobytes())
print(f"replaced {b0:.3f}-{b1:.3f} s of {os.path.basename(base_p)}: phrase {phrase_len:.3f} s x{stretch:.3f} = {len(P) / SR:.3f} s, "
      f"silence {lead / SR:.3f} before / {(rest - lead) / SR:.3f} after, gain {gain_db:+.1f} dB, pitch {pitch_st:+.1f} st; length unchanged ({len(out) / SR:.3f} s)")
