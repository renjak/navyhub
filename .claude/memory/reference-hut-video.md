---
name: reference-hut-video
description: HUT ke-13 KRI Alamang-644 video — owner's upload + 10-paragraph script, Zephyr narration mixed under the original music, pipeline and TTS lessons
type: reference
---

22 Dec 2026: the owner uploaded `HUT_ALG.mp4` (82.012 s, 1280×720, rock music bed, crew chant at ~62–66 s, silent after 72 s) and a
10-paragraph Indonesian script ("Ini adalah VO dan videonya"). Delivered: video with narration (video stream copied, md5 identical,
−14 LUFS, TP −1.5) + a VO-only MP3 aligned to the video. Voice Zephyr (the owner's earlier choice), plain text per paragraph.
Scripts: `tools/hut-video/` (README = placement table + lessons; vo.py generates takes, build.py places/ducks/mixes). Media not in git.

- Original music kept and ducked with an explicit gain envelope; the crew chant (62–66 s) is left untouched (narration ends 61.85 s).
- Closing lines: shouted renditions ("!" → F0 ≈ 300 Hz) were judged shrill; used "Cepat, serang, berani." and a plain "Jalesveva Jayamahe!".
  Some motto takes end "…mahi" ([i]) — verify the last vowel with formants + several ASR passes.
- Review by an audio model: narration clear over the music, no artefacts, 8.5/10, tone "khidmat/terkontrol" (less energetic than the rock
  track). Offered: male voice / more energetic delivery (TTS quota ≈ 100 requests/day/model, ~90 used on 22 Dec).
- Owner feedback on this video: none yet (check the next message before redoing anything).
