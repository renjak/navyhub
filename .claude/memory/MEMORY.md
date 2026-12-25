# Project Memory — ALNAV DMS (KRI ALAMANG-644)

Structured memory index (kept in the repo so it survives fresh cloud containers). One line per memory file.
Keep under 200 lines. Update project-current-state.md after every production release.

## User
- [user-owner.md](user-owner.md) — Owner = the Admin (not the Komandan); writes Indonesian, reviews Previews, says "produksi"

## Feedback
- [feedback-release-naming.md](feedback-release-naming.md) — Branch/Preview per version `versi-X-Y-Z`, no feature names
- [feedback-language-ui.md](feedback-language-ui.md) — Bahasa Indonesia UI except side menu + greeting; demo opens on Telemetri
- [feedback-secrets.md](feedback-secrets.md) — Never use keys pasted in chat; env vars / credential form only
- [feedback-narration-formal.md](feedback-narration-formal.md) — Any narration: formal official Indonesian, flowing, subject-first; full text to owner before recording

## Project
- [project-current-state.md](project-current-state.md) — Production = 2.2.1 (8f6c482); release history, applied migrations, open items
- [project-owner-decisions.md](project-owner-decisions.md) — Komandan Randu, checklist, stock groups, Kondisi Teknis, demo, GPS, divisions, NMEA sim

## Reference
- [reference-infra.md](reference-infra.md) — Vercel/Supabase IDs, exact release procedure, container network quirks
- [reference-figma.md](reference-figma.md) — Owner's Figma file (UI 2.1.7 import), tools/figma-capture, Starter MCP limit
- [reference-promo-video.md](reference-promo-video.md) — 60 s promo video v4: concept, owner rules, pipeline (tools/promo-video)
- [reference-lms-video.md](reference-lms-video.md) — LMS training video: owner rules, voice Zephyr, pipeline, Gemini free-tier TTS limit
- [reference-hut-video.md](reference-hut-video.md) — HUT ke-13 KRI Alamang-644 video: v14 on the owner's own 85.5 s cut (they cut the picture themselves; my 90 s extension v13 was replaced), 9 sentences, VO only after the logo intro at 8.1 s, chant 72.70–77.35 s clear, end card held to 87.0 s, no narrated motto, no "pemukul"; 24 Dec: 86.28 s cut → v15 (Iapetus); then 90.09 s upload with v15 VO baked in, "lebih smooth, lebih bold" → v16 (Algenib, one continuous take, −11.7 LUFS) → v17 (sentence 4 without "KRI Alamang-644 telah", timing matched to each activity) → v18 (92.09 s cut, music-only audio used as bed), verdict pending; approved formal narration (Satkat Koarmada I, peresmian Batam 20 Des 2013, …), condensed to fit; voice Algenib since v16 (Iapetus v15, Algieba before)
