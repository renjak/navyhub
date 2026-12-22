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
- TTS lessons update (22 Dec 2026): gemini-3.8-flash-tts no longer obeys the structured template (it ad-libs, 30–43 s for one
  sentence) and reads ANY style prefix aloud (Indonesian or English, 12/12). vo/say.py now sends plain text by default
  (`VO_TEMPLATE=1` = old template). Style comes only from the voice and punctuation ("!" → shouted, shrill register).
  The transcript check can hide a read-aloud instruction: the duration/pace gate is the real guard. See reference-hut-video.md.
- Script v3 was corrected against the real screens (the owner approved the formal v2 wording; v3 only fixes facts):
  Dasbor order (3D model + status on top, Informasi Umum with Perintah Khusus at the bottom), Logbook has FOUR tabs
  (Jaga Darat, Jaga Laut, Perintah Malam, Arsip Logbook), Kondisi Teknis form order (bagian kapal → uraian →
  prioritas → Laporkan), Stock "per kelompok" (7), Pengumuman is created from the Dasbor (Informasi Umum).
- Pipeline details and commands: tools/lms-video/README.md. Render: ~10 frames/s with 4 processes after removing blur
  filters/backdrop-filter/3000px shadows; no `will-change` on zoomed layers (keeps text sharp).

- Sync + encode lessons (1 Dec 2026): (1) `encode.sh -shortest` cut 4.5 s off the end because the soft SRT track ends at the
  last cue — never use `-shortest`, cap with `-t <video duration>`; check ffprobe = 333 s after every encode. (2) The pause
  alignment (align.py) was best of three but 19 of 136 measured anchors were off by > 0.5 s (10 by > 1 s). Fixed by
  `vo/calib.py`: cut 1.6 s windows from the narration every 0.1 s, ask a transcription model for the first word, keep the
  pass interval [L, R]; use a pause onset when the word follows punctuation, else keep the base time if it lies inside
  the interval, else move it to the nearest edge; warp align.json monotonically (offsets < 0.1 s ignored). Use
  `gemini-3.5-flash` (~8 req/s): `gemini-3.5-transcribe` returns 429 at ~1 req/s and the old retry-then-fallback loop
  wasted ~20 s per request. A model still recognises a word whose first 0.1–0.5 s are cut (long words most), so the right
  edge alone over-estimates the start by up to 0.5 s. (3) Title card (≈6 s) and end card (≈8 s) were frozen — sonar
  rings + slow push-in added; `qa/motion.py` (changed-pixel fraction over 1 s ≥ 0.4 %) finds stills.
- Voice error found by the owner (1 Dec 2026): dasbor take 4 said "PHSTD" (extra "dé" after pé-ha-es-té before a comma). The take QA missed it because say.norm
  accepts a 4-letter prefix and the pace/transcript gate is loose. Fixed by replacing that ONE sentence with take 2's (same length, 48 kHz
  cross-fade inside pauses: vo/splice.py), video untouched. `qa/vo_review.py` now checks every sentence with two models and abbreviations
  strictly (it flags PHSTD on the old audio). Still open: "Archive" is said "arsip" in rangkuman (only one take exists; re-record after quota).
- Owner (1 Dec 2026): "navyhub.app" must be read with ENGLISH pronunciation ("Navy Hub dot app"). Gemini TTS reads English words inside an Indonesian
  sentence with an Indonesian accent ("ne-vi") whatever the director's notes say (tried: note, language line, spelling `néi-vi hab dot ep`). What works:
  record the phrase in an ENGLISH carrier sentence (`VO_LANG="English. ..."`, "Open the address Navy Hub dot app in a browser..."), cut it out and
  swap it in with vo/phrase_swap.py (slowed 10 %, silence around it, same total length); script text is now "Navy Hub dot app" (BACK maps it to navyhub.app
  in subtitles). The alignment of the scene was remapped (char shift -1) and re-measured. TTS 429 = per-minute limit when 3 runs are parallel.
- TTS quota on 1 Dec 2026 was exhausted until ~08:00 UTC (15:00 WIB): re-recording voice is impossible before then.

**How to apply:** continue from tools/lms-video; keep the owner's rules above; budget TTS requests per day.
