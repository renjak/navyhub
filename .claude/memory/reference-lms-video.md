---
name: reference-lms-video
description: LMS tutorial video "Modul Pelatihan Penggunaan ALNAV DMS" — owner rules, voice, pipeline, Gemini quota limits
type: reference
---

Source: `tools/lms-video/` (capture/ Playwright shots of the local demo, vo/ script + TTS with QA, scene/ deterministic
HTML scene rendered at 60 fps + ffmpeg, vo/mix.py synthesized music/SFX + SRT). Videos/WAVs/PNGs not in git.

- Owner rules (30 Nov–1 Dec 2026): Indonesian narration and on-screen text; persona Perwira (no Admin menu, no "Admin"
  role chip); Komandan's name blurred; no static frames, every beat animated and anchored to the narration;
  language = formal, educational "modul pelatihan" register (tujuan pembelajaran → Materi pertama…terakhir with steps
  and "catatan penting" → rangkuman → "Demikian modul pelatihan ini"); length > 2 min, longer is fine (script ≈ 4.5 min).
  Owner approved the formal script on 1 Dec 2026 ("Sudah sesuai").
- Voice: Gemini TTS **Zephyr**, style "trainer" in vo/say.py (professional, lively e-learning narrator); calm styles
  were rejected as "kurang semangat".
- Data-source wording chosen by the owner: see project-owner-decisions.md (NMEA sensors, speed log, weather system + BMKG).
- Owner (1 Dec 2026): "Kerjakan Pembuatan Video LMS Lengkap" (go-ahead given; before that he wanted to be asked first).
- TTS lessons (1 Dec 2026): the key is PAID Tier 1 = **100 TTS requests per day per model** (resets ~08:00 UTC); no
  system instruction for TTS models; a free-text style prefix is often READ ALOUD (looks like a half-speed take) —
  use the structured form `# AUDIO PROFILE / ## DIRECTOR'S NOTES / ## TRANSCRIPT` (vo/say.py) plus the pace gate.
  Long passages come out lower/flatter: record chunks of ≤ ~40 words, several takes, pick by prosody (vo/prosody.py;
  owner's reference sample: Zephyr "energik", median F0 219 Hz, range 13.2 st, 15.6 chars per voiced second).
  The transcription model can silently skip extra English speech — never rely on the transcript alone.
- Script v3 was corrected against the real screens (the owner approved the formal v2 wording; v3 only fixes facts):
  Dasbor order (3D model + status on top, Informasi Umum with Perintah Khusus at the bottom), Logbook has FOUR tabs
  (Jaga Darat, Jaga Laut, Perintah Malam, Arsip Logbook), Kondisi Teknis form order (bagian kapal → uraian →
  prioritas → Laporkan), Stock "per kelompok" (7), Pengumuman is created from the Dasbor (Informasi Umum).
- Pipeline details and commands: tools/lms-video/README.md. Render: ~10 frames/s with 4 processes after removing blur
  filters/backdrop-filter/3000px shadows; no `will-change` on zoomed layers (keeps text sharp).

**How to apply:** continue from tools/lms-video; keep the owner's rules above; budget TTS requests per day.
