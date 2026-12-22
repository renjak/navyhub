---
name: reference-hut-video
description: HUT ke-13 KRI Alamang-644 video — owner's upload + script, v1 (Zephyr, per-paragraph narration) and v2 (re-edited picture, male voice Algieba, narration only at start and end), pipeline and TTS lessons
type: reference
---

22 Dec 2026: the owner uploaded `HUT_ALG.mp4` (82.012 s, 1280×720, rock music bed, crew chant at ~62–66 s, silent after 72 s) and a
10-paragraph Indonesian script ("Ini adalah VO dan videonya"). Scripts: `tools/hut-video/` (README = placement table, v2 pipeline, lessons;
`vo.py`/`build.py` = v1, `v2/` = v2). Media not in git.

**v1** (Zephyr, narration over every activity, video stream copied unchanged) — owner feedback: opening shakes, flow jumps, voice not
formal enough, activities should not be explained one by one, "narasi hanya di awal dan akhir saja", wants an elegant MALE voice.

**v2** (delivered same day, `HUT-KRI-Alamang-644-v2.mp4` + `-v2-VO-saja.mp3`): picture re-ordered by theme and stabilised (vidstab; opening
= steadiest ship shots), length kept 82.012 s/2460 frames, frames 1117+ copied from the source; narration = owner's paragraph 1 as opening
and paragraph 7 + "Dirgahayu" + "Cepat, serang, berani." + "Jalesveva Jayamahe." as closing; voice **Algieba** (best of 8 male voices; Charon
is the backup); middle = original music + crew chant only. Mix −14.0 LUFS, TP −1.5. Owner feedback on v2: none yet.

- Owner decisions: narration only at the beginning and end; formal/official tone; elegant male voice; no per-activity explanations.
- **TTS artefact:** every `gemini-3.8-flash-tts` take starts with a ~1 ms click and ends with 3960 samples (0.165 s) of full-scale noise
  after the speech. v1 contained these as short bursts at the end of each sentence (audio-model review did not notice). Removed in v2 by
  `say.clean_pcm()`; always measure RMS at clip ends instead of trusting an audio-model review.
- Plain text only per paragraph (style prefixes get read aloud); "!" makes a shrill register; keep "ka-er-i" for KRI; check final vowel/syllable
  of "Jalesveva Jayamahe" with a forced-choice audio-model question (4 passes); pick takes with low >5 kHz energy for sibilant words ("serang").
- TTS quota ≈100 requests/day/model (resets ≈08:00 UTC); 22 Dec used ≈90+ before v2 audition, so plan takes sparingly.
- The source video's own end card text ("TERIMA KASIH ATAS 13 TAHUN PENGABDIAN…") is clipped at the frame edges (baked in the source; not changed).
