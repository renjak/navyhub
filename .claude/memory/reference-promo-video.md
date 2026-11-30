---
name: reference-promo-video
description: How the 60 s ALNAV DMS promo video (final v4) was made — concept, owner directions, pipeline, where the scripts live
type: reference
---

Full record + all source scripts: `tools/promo-video/README.md` (folders promo/, promo2/, vo/). Videos/PNGs not in git.

- Final = **v4** (27 Nov 2026): 60 s, 1920×1080, 30 fps, English VO (Gemini TTS voice **Algenib**, owner's pick of
  Charon/Orus/Algenib), English on-screen text + SRT, locally generated ambient pad/whooshes (no music track yet), −14 LUFS.
- Concept (after owner rejected v1 flat screen recordings as "jelek"): SaaS-explainer motion design — grainy gradient
  navy → red → light → red, big centred kinetic headlines, real app cards (DEMO data, "Simulated data" label) floating
  in 3D, every transition overlapped with blur (no hard cuts). One deterministic HTML scene (`window.__draw(ms)`)
  rendered frame by frame with Playwright + ffmpeg.
- Story: sailors still record by hand, separate displays per equipment on the bridge, nothing monitored in one place →
  ALNAV DMS, one app. End card: 3D mark on red + typed "ALNAV DMS" + "The whole ship, on one screen."
- Owner rules for the promo: 60 s; no AI ship footage (MAGI-2 test added a flag); English VO/text; "real time" claims
  allowed in the promo only; nothing about Admin; logo/name at the end but never a raw white box; smooth intro and
  transitions; moving 3D ship with DEMO-gyro heading (never from COG); full uncropped phone screen.
- Gemini key only as environment network secret (generativelanguage.googleapis.com, header x-goog-api-key);
  free tier ~3 req/min, no Lyria music. Kie.ai credits ran out (Suno/ElevenLabs not used).
- Open: full music track; 9:16 version of the final concept. UI changed since (Indonesian, 2.1.x) → update selectors.

**How to apply:** for any new/updated promo video, start from tools/promo-video and these owner directions.
