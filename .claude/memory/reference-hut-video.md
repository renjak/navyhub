---
name: reference-hut-video
description: HUT ke-13 KRI Alamang-644 video — v1…v5 history, owner's narration concept (short history → operasi & latihan tempur → penangkapan → bakti sosial → pembinaan personel), firm male voice Algieba, pipeline and TTS lessons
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
is the backup); middle = original music + crew chant only. Mix −14.0 LUFS, TP −1.5.

**23 Dec 2026 — the owner changed direction (this supersedes "narration only at start and end"):**
- Uploaded a reference narration (mp3, "Sejarah Alamang": the Bugis-Makassar sword, symbol of kemakmuran/kedaulatan/kewibawaan) to base the
  opening on, and wanted the VO text for correction first. Its shipbuilder / "KCR keempat" claims were only heard by ASR and never confirmed
  by the owner → not used.
- **Narration concept (owner's words, authoritative):** history opening must NOT be long → "telah melaksanakan berbagai operasi dan
  latihan tempur" → "penangkapan kapal aktivitas ilegal" → "melaksanakan kegiatan bakti sosial sesuai perintah pimpinan" → "di sela-sela
  operasi dan kegiatan melaksanakan pembinaan personel". **Operation names must not be mentioned.** Voice: "tegas berwibawa pria"; make the
  VO directly, do not wait for text approval.
- v3 (second upload, 95.83 s; narration followed the video's own order) → owner: "Narasi nya masih belum sesuai". v4 = I re-ordered the
  picture to the concept. Then the owner uploaded their own newest re-cut (96.153 s, 50 fps, 4807 frames, already in concept order):
  **v5** = that picture untouched (video stream md5 identical) + narration h2-2 / t2-2 / t3-2 / t4-1 / q1-1 / c3-1 / m8-1 / n10-3; plan,
  onsets and build command are in `tools/hut-video/README.md` ("Versi 4 dan 5").
- **Owner feedback on v5: "Loh mana bagian awal yang di resmikan di mana tanggal brp dll?"** — the opening MUST state the inauguration
  place and date from the owner's original script (**diresmikan di Batam, 20 Desember 2013**); I had dropped it while shortening.
  **v6** = same as v5 but opening `k1-2`: "Diresmikan di Batam pada 20 Desember 2013, KRI Alamang 644 menyandang nama pedang pusaka
  Bugis Makassar, simbol kedaulatan dan kewibawaan." Not included (owner never confirmed / asked): "KCR keempat buatan PT Palindo
  Marine" (reference audio) and "lahir dari karya anak bangsa" (original script) — offered as optional additions. Feedback on v6: none yet.
- **Owner corrections after v6 (23 Dec, several messages):** opening must start with the subject "KRI Alamang-644" (not "Diresmikan …");
  the exercises get only a title (owner: "latihan profesi" or a good title; no "menembak", no "di geladak"); law enforcement: do not
  mention "penangkapan kapal" (already covered), add "jaga kedaulatan"; bakti sosial: there was also **bakti kesehatan**, add
  "sebagai wujud …"; pembinaan personel: do not list the activities, "jiwa korsa" is fine; add a **closing climax sentence** after the
  narration and before the "13 tahun" line; make everything flow; formal official language (see feedback-narration-formal.md);
  **text first, then record**. v7 (three lines re-recorded) was built but not sent because these corrections arrived mid-work.
- **Owner-approved full narration (text only, 23 Dec, built up over several messages):** P1 "KRI Alamang-644 merupakan kapal cepat rudal
  yang berada di bawah jajaran Satuan Kapal Cepat Koarmada I, dengan tugas pokok sebagai kekuatan pemukul …" (the owner supplied
  "di bawah jajaran Satkat Koarmada I … tugas pokok sebagai pemukul … kapal cepat rudal"; no official wording was found on the web, the
  "melumpuhkan kapal permukaan lawan / keamanan laut" tail was mine and is unverified) · P2 peresmian Batam 20 Des 2013 + nama pedang
  pusaka Bugis-Makassar · P3 "telah melaksanakan berbagai operasi … wilayah perairan Indonesia" + latihan tempur (owner's exact
  corrections: "senantiasa" → "telah melaksanakan"; add "Indonesia") · P4 hukum dan kedaulatan · P5 bakti sosial dan bakti kesehatan
  "sebagai wujud kepedulian TNI Angkatan Laut terhadap masyarakat" · P6 pembinaan personel, jiwa korsa · P7 klimaks "wujud pengabdian
  … kepada bangsa dan negara" · P8 "Selama tiga belas tahun … Dirgahayu" · semboyan. Never the words "Kapal ini".
- **v8 (delivered 23 Dec):** the owner then uploaded a NEW 77.229 s cut (logo at the start 0–6.7 s, "Terima kasih" card at the end
  73–77 s with no music) and said "Buatkan VO nya dan sesuaikan dengan videonya". The full text needs ~105 s, so I condensed it to seven
  lines (w1–w8, w3b; every topic kept, modifiers dropped, law and sovereignty merged into the operations sentence), sped the takes up
  4 % (`tools/hut-video/v2/tempo.py`) and placed each line on its scene; picture untouched. I told the owner what was shortened and
  that the complete text needs a ~110 s video. Feedback on v8: none yet.
- **v9 (delivered 23 Dec):** the owner asked of v8 "Kok cuman sampe pemukul?" — the first sentence had been cut at "kekuatan
  pemukul". Restored in full ("… untuk melumpuhkan kapal permukaan lawan serta menjaga keamanan laut", take y1-2); the extra ~5.6 s
  was absorbed by v8's music-only gap, lines 2–5 moved ~4 s later, baksos line re-recorded subject-first (x5-2). Lesson (mine): when
  condensing for time, trim connectives, never the substance of a sentence the owner asked for. Feedback on v9: none yet.
- **v10 (delivered 23 Dec):** the owner uploaded another cut ("Pakai ini yang baru"): 82.685 s, front 5 s longer, every scene after
  31.3 s shifted +5.0 s, and the crew chant is back (69.75–74.5 s, then applause; music fades 65–69.5; silent end card 79–82.7).
  Same text as v9; baksos line back to the approved order (w5-1, lands on the banner); the closing take is split so "Selama tiga
  belas tahun…" ends before the chant and "Dirgahayu…" follows it. Never narrate over the crew chant (`HUT_CHANT` check in build2).
  Known weak spot told to the owner: the climax sentence falls on the mall/cinema/tug-of-war shots. Feedback on v10: none yet.
- **After v10 (23 Dec):** the owner wrote "Tetap harus ada … di bawah jajaran Satuan Kapal Cepat Koarmada I". The phrase was in the
  v10 audio all along; my report table had shortened sentence 1 with "…", so it read as if the phrase had been dropped. The phrase is
  mandatory in every version.
- **v11 (delivered 23 Dec):** owner: "Hilangkan bagian 9 dan 10" → no narrated motto ("Cepat, Serang, Berani." / "Jalesveva
  Jayamahe.") at the end; narration ends on "Dirgahayu, KRI Alamang-644." (74.9–77.4 s), end card silent. Otherwise identical to v10.
- **v12a / v12b (delivered 23 Dec):** owner re-uploaded the same 82.7 s cut and said "tunggu intro logo nya selesai baru mulai" →
  narration may start only after the logo intro ends (logo gone at 7.9 s; VO from 8.1 s). That leaves too little time before the
  crew chant for all 8 sentences at a dignified pace, so two builds were sent for the owner to choose: v12a = all 8 sentences,
  sentence 7 spoken over the chant; v12b = chant clear, sentence 6 (climax) left out. Third way offered: add ~7 s of picture before
  the chant scene. Owner's choice: not yet known.
- **After v12 (23 Dec, late):** owner did not pick a/b; instead: "Hilangkan kata pemukul" and "gunakan ini" + the full operations /
  latihan paragraph verbatim ("KRI Alamang-644 telah melaksanakan berbagai operasi dalam rangka menjaga keamanan dan stabilitas wilayah
  perairan Indonesia. Kesiapan tersebut ditopang oleh latihan tempur … dalam menghadapi setiap penugasan."). Takes recorded (z1 = S1
  without "sebagai kekuatan pemukul", z3 + z4 = the two new sentences; z1-3, z3-1/z3-3, z4-1..3 are clean). The revised 9-sentence
  text (law-and-sovereignty kept as its own sentence, my default) was sent for confirmation. It needs a video of ~100 s (~92 s
  without the law sentence) when the VO starts after the logo and the chant stays clear; the cut is 82.7 s. Waiting for the owner.
- **v13 (delivered 23 Dec, late):** owner answered "Perpanjang 90 detik" → 90.00 s video built here from the 82.7 s cut: +4.8 s in the
  ops/training block (cannon-firing shot and "hailing" shot re-inserted from the owner's own earlier 96 s cut, two still photos held
  0.24 s longer), +2.5 s end-card hold, music lengthened by repeating three bars at 35.6 s. Narration = 9 sentences, VO from 8.1 s,
  chant (now 74.55–79.30 s) clear; my extra "menegakkan hukum dan menjaga kedaulatan" sentence left out (does not fit in 90 s).
  Told the owner that the "latihan tempur" sentence falls on baksos pictures and offered to lay the same VO on a 90 s cut of their own.
  Owner's verdict on v13: not yet known.
- **v14 (delivered 23 Dec, late):** after v13 the owner uploaded their own longer cut ("Gunakan video yang ini"): 85.54 s (not 90),
  ops scenes lengthened by 2.84 s, chant now 72.70–77.35 s. My v13 picture/music extension was not used. v14 = all 9 sentences on that
  cut with the picture stream untouched; slightly faster pace (in-sentence pauses capped at 0.25 s) and the static end card held 1.5 s
  (last-frame duration only, no re-encode) → 87.0 s, because the two closing lines do not fit in the 8.2 s after the chant.
  My reading (not stated by the owner): the owner cuts the picture themselves; when a narration does not fit, say how many seconds
  are missing and where, and do not re-edit their picture beyond a hold of the static end card. Owner's verdict on v14: not yet known.
- **v15 text stage (24 Dec):** owner uploaded an 86.28 s cut and asked "Buatkan teks nya dulu, di pas kan agar cukup narasi nya dan pas
  timing nya sesuai video ini". Sent a 9-sentence scene-aligned text (tools/hut-video/README.md "Versi 15"): latihan sentence moved
  before operations to match the cannon pictures; sentences 2, latihan and the closing condensed. Record only after approval.
- **v15 (delivered 24 Dec):** owner approved the text ("Setuju, rekam dan pasang di video"), then mid-work: "Suara pria yang lebih
  tegas resmi formal" → voice changed from Algieba to **Iapetus** (chosen by blind model review among voices that fit the timing).
  Built on the 86.28 s cut, picture untouched, chant clear. Owner's verdict: not yet known. Details: tools/hut-video/README.md.
- **v16 (delivered 24 Dec):** on a 90.09 s upload the owner asked "Buat lebih smooth lagi VO nya lebih bold". The upload already had
  the v15 narration baked in → rebuilt the music from the clean 86.28 s cut (picture untouched), filled 4.34 s of silence before the
  yel-yel, voice **Algenib** recorded as one continuous take (`tools/hut-video/v2/fulltake.py`), master −11.7 LUFS. Verdict: not yet known.
- **v17 (delivered 25 Dec):** owner: "Bagian 0:36 hilangkan \"kri alamang-644 telah\"" (sentence 4 now starts "Melaksanakan berbagai
  operasi …") then "Pas kan timing narasi dan kegiatannya" → key words placed on their scenes (table in tools/hut-video/README.md
  "Versi 17"); Ramadan/group photos 54–61 s left to music. Verdict: not yet known.
- How to apply "pas kan": find picture cuts, then check which words fall inside each activity's window, not just sentence starts.
- **v18 (delivered 25 Dec):** owner uploaded a 92.09 s cut "Sesuaikan ulang dengan video ini". Its audio is the owner's music with NO
  narration (checked by transcription and by matching against clean music), so the music was used as the bed directly. Same 9 sentences as
  v17, re-timed to the new cut (table in tools/hut-video/README.md "Versi 18"). Verdict: not yet known.
- Owner edits my delivered video and uploads it again with my narration still in it: check for existing speech first, keep the last
  clean-audio cut to rebuild from, and ask for an export without the old VO next time.
- Lesson: "short" means fewer words about the sword's history, not removing the owner's own facts; when shortening, keep every fact from
  the owner's script unless they ask to drop it.
- How to apply: when the owner sends a newer cut, keep their picture as-is (`-c:v copy`), re-time the same lines to its scenes, keep the
  crew chant/cheer and the logo sting unducked, and only say what is visible or what the owner stated.
- Still valid from v2: formal/official tone; no activity-by-activity commentary beyond the concept lines.
- **TTS artefact:** every `gemini-3.8-flash-tts` take starts with a ~1 ms click and ends with 3960 samples (0.165 s) of full-scale noise
  after the speech. v1 contained these as short bursts at the end of each sentence (audio-model review did not notice). Removed in v2 by
  `say.clean_pcm()`; always measure RMS at clip ends instead of trusting an audio-model review.
- Plain text only per paragraph (style prefixes get read aloud); "!" makes a shrill register; keep "ka-er-i" for KRI; check final vowel/syllable
  of "Jalesveva Jayamahe" with a forced-choice audio-model question (4 passes); pick takes with low >5 kHz energy for sibilant words ("serang").
- TTS quota ≈100 requests/day/model (resets ≈08:00 UTC); 22 Dec used ≈90+ before v2 audition, so plan takes sparingly.
- Sibilance: the opening take was ~5 dB hotter above 5 kHz than the rest → `HUT_DEESS="-4,4,8"` in `build2.py` (off by default). The audio-model
  reviewer cannot reliably A/B sibilance (reasons flip with order); use the per-clip HF measurement.
- The source video's own end card text ("TERIMA KASIH ATAS 13 TAHUN PENGABDIAN…") is clipped at the frame edges (baked in the source; not changed).
- **v19 (25 Dec 2026):** owner sent their own new full script and asked for VO "dengan teks ini saja… jangan ada yang di potong" (this replaces
  the v18 narration). It names the motto "Cepat, Serang, Berani", "Dirgahayu", "Jalesveva Jayamahe", and asked me to elaborate "alamang"
  briefly. Text is longer than the 92 s cut: video extended to 98.5 s by holding the end card; their audio untouched. They accepted my offer to swap the
  bakti sosial and latihan picture blocks so pictures match words → v20 (same audio as v19). Pipeline and take list: README "Versi 19".
  TTS lesson: a comma right after "Alamang" (before the verb) stops it being read as "Alaluang/Alamak".

