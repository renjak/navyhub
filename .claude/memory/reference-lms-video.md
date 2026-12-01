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
- Owner (1 Dec 2026): Google AI Studio is now PAID (re-check the quota before assuming limits) and wants to be asked
  before any video work (narration/render) starts.
- Earlier that day the Gemini key (network secret) was on the FREE tier: gemini-3.8-flash-tts allows only 10 generate requests per day per
  model (resets ~08:00 UTC); batchGenerateContent → FAILED_PRECONDITION. Group scenes into few TTS requests and run QA
  transcription on other models (gemini-2.5-flash, gemini-3.5-flash, flash-lite) to save TTS quota.

**How to apply:** continue from tools/lms-video; keep the owner's rules above; budget TTS requests per day.
