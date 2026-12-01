#!/usr/bin/env python3
"""Replace one stretch of a narration wav by the same sentence from another take, keeping the length exactly.
Usage: splice.py BASE.wav OUT.wav BASE_FROM BASE_TO ALT.wav ALT_FROM [GAIN_DB=0] [XFADE_MS=20]
  BASE_FROM..BASE_TO : stretch of BASE to replace (both ends inside pauses)
  ALT_FROM           : where the replacement starts in ALT (inside a pause); it is BASE_TO-BASE_FROM long
Both wavs must be 48 kHz mono (output of finalize.py). The joints are short cross-fades inside pauses."""
import sys, wave
import numpy as np
base_p, out_p, f0, f1, alt_p, a0 = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), sys.argv[5], float(sys.argv[6])
gain = 10 ** (float(sys.argv[7]) / 20) if len(sys.argv) > 7 else 1.0
xf_ms = float(sys.argv[8]) if len(sys.argv) > 8 else 20.0
def load(p):
    w = wave.open(p); assert w.getnchannels() == 1 and w.getframerate() == 48000, p
    return np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float64)
B, A = load(base_p), load(alt_p); sr = 48000
i0, i1 = int(round(f0 * sr)), int(round(f1 * sr)); n = i1 - i0; j0 = int(round(a0 * sr))
seg = A[j0:j0 + n] * gain
assert len(seg) == n, "replacement runs past the end of ALT"
out = B.copy(); out[i0:i1] = seg
xf = int(xf_ms / 1000 * sr); ramp = np.linspace(0, 1, xf)
# joints: blend BASE -> ALT over [i0, i0+xf) and ALT -> BASE over [i1-xf, i1)
out[i0:i0 + xf] = B[i0:i0 + xf] * (1 - ramp) + seg[:xf] * ramp
out[i1 - xf:i1] = seg[n - xf:] * (1 - ramp) + B[i1 - xf:i1] * ramp
assert len(out) == len(B)
with wave.open(out_p, "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(np.clip(out, -32768, 32767).astype(np.int16).tobytes())
print(f"replaced {f0:.3f}-{f1:.3f} s ({n / sr:.3f} s) of {base_p.split('/')[-1]} with {alt_p.split('/')[-2]}:{a0:.3f}-{a0 + n / sr:.3f} s, gain {20 * np.log10(gain):+.2f} dB; length unchanged ({len(out) / sr:.3f} s)")
