#!/usr/bin/env python3
# Place VO sentences on the v3 timeline + soft ambient pad + transition whooshes -> mix.wav, and write subtitles.
import numpy as np, wave
SR = 48000; DUR = 60.0
def load(p):
    w = wave.open(p); sr = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768; return x, sr
vo, vsr = load('full-Algenib.wav')
def seg(a, b):  # source seconds -> resampled to SR, short fades
    s = vo[int(a * vsr):int(b * vsr)]; t = np.linspace(0, len(s) - 1, int(len(s) * SR / vsr)); s = np.interp(t, np.arange(len(s)), s)
    f = int(.015 * SR); s[:f] *= np.linspace(0, 1, f); s[-f:] *= np.linspace(1, 0, f); return s
# (source start, source end, place at, subtitle)
SEG = [(0.00, 5.56, 0.20, "On board, every watch, every check, every record is still written by hand."),
       (5.90, 10.71, 5.95, "Each system has its own display, its own panel, its own place on the bridge."),
       (11.11, 14.50, 10.85, "And none of it can be checked from one place, at any time."),
       (15.18, 15.82, 14.40, "Until now."),
       (16.23, 19.92, 15.35, "Meet ALNAV DMS."),
       (20.34, 25.59, 19.15, "One app for the whole ship: logbook, maintenance, logistics, crew and documents, monitored in real time."),
       (26.09, 31.10, 24.55, "See the status of every system, in real time, on a digital 3D model of the ship."),
       (31.37, 35.86, 30.25, "Track position, speed and course over ground, live from GPS."),
       (36.35, 40.83, 35.30, "Report a fault right where it happens, and the whole chain of command sees it instantly."),
       (41.13, 44.23, 40.35, "Fuel and fresh water levels, always up to date."),
       (44.65, 48.63, 45.05, "Daily orders and watch checklists, signed off digitally, even from a phone."),
       (49.15, 54.79, 49.75, "Monitor your ship anytime, anywhere, and everyone sees only what their role allows."),
       (55.24, 59.05, 55.75, "ALNAV DMS. The whole ship, on one screen.")]
N = int(DUR * SR); V = np.zeros(N, np.float32); subs = []
for a, b, at, txt in SEG:
    s = seg(a, b); i = int(at * SR); V[i:i + len(s)] += s[:N - i]; subs.append((at, at + len(s) / SR, txt))
V *= 0.9 / max(1e-6, np.abs(V).max())
t = np.arange(N) / SR; rng = np.random.default_rng(7)
def env(a, b, fi, fo): return np.clip((t - a) / fi, 0, 1) * np.clip((b - t) / fo, 0, 1)
def tone(f, amp): return amp * (np.sin(2 * np.pi * f * t) + .35 * np.sin(2 * np.pi * 2 * f * t + 1) + .15 * np.sin(2 * np.pi * 3 * f * t + 2))
# ambient pad: dark minor drone (problem) -> brighter major voicing after the reveal -> resolve at the end
lfo = 1 + .15 * np.sin(2 * np.pi * .11 * t)
dark = (tone(55, .5) + tone(110, .3) + tone(130.81, .18) + tone(164.81, .14)) * env(0, 15.5, 2.5, 1.8)
bright = (tone(73.42, .45) + tone(146.83, .28) + tone(185.0, .16) + tone(220.0, .16) + tone(277.18, .08)) * env(16.5, 60, 1.6, 2.2)
pad = (dark + bright) * lfo
k = np.ones(int(.004 * SR)) / int(.004 * SR); pad = np.convolve(pad, k, 'same')       # soften harmonics
pad *= .06 / max(1e-6, np.abs(pad).max()) * 1.0
# whoosh: filtered noise swell centred on each transition
def whoosh(c, d=.9, g=.10):
    n = rng.standard_normal(N).astype(np.float32); w = np.exp(-((t - c) / (d / 2.5)) ** 2)
    sm = np.convolve(n, np.ones(40) / 40, 'same'); return g * sm * w
W = sum(whoosh(c) for c in [4.1, 9.3, 17.4, 23.9, 29.9, 34.9, 39.9, 44.7, 49.9, 55.1])
W += whoosh(13.3, 1.6, .16)                                      # panels pulled into the mark
# soft low impact when the mark lands / the end card resolves
def hit(c, g): e = np.clip(t - c, 0, None); return g * np.sin(2 * np.pi * 48 * e) * np.exp(-e * 3.2) * (t >= c)
H = hit(14.55, .35) + hit(55.6, .3)
# duck everything under the voice
vlev = np.convolve(np.abs(V), np.ones(int(.25 * SR)) / int(.25 * SR), 'same'); duck = 1 - .55 * np.clip(vlev / .08, 0, 1)
bed = (pad + W + H) * duck
M = V + bed; M *= np.clip((DUR - t) / .8, 0, 1); M = np.tanh(M * 1.05) * .95
out = (np.clip(M, -1, 1) * 32767).astype(np.int16)
with wave.open('mix.wav', 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(out.tobytes())
def ts(x): h = int(x // 3600); m = int(x % 3600 // 60); s = x % 60; return f"{h:02d}:{m:02d}:{int(s):02d},{int(round((s - int(s)) * 1000)) % 1000:03d}"
with open('ALNAV-DMS-promo.srt', 'w') as f:
    for i, (a, b, txt) in enumerate(subs, 1): f.write(f"{i}\n{ts(a)} --> {ts(b)}\n{txt}\n\n")
for a, b, txt in subs: print(f"{a:6.2f}-{b:6.2f} {txt[:50]}")
