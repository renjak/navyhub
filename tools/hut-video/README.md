# HUT ke-13 KRI Alamang-644 — narasi (VO) di atas video pemilik

Dibuat 22 Des 2026. Video sumber (`HUT_ALG.mp4`, 1280×720, 82,012 dtk, musik rock; yel-yel kru ±62–66 dtk; senyap setelah 72 dtk)
dan naskah 10 paragraf berasal dari pemilik; keduanya tidak disimpan di git. Hasil: video dengan narasi (aliran gambar disalin
tanpa diubah, md5 identik) dan trek narasi saja yang sejajar dengan video.

## Pakai
```
cp HUT_ALG.mp4 tools/hut-video/work/src.mp4        # atau HUT_WORK=/folder/lain
python3 vo.py gen            # beberapa take per paragraf (Zephyr, teks polos) + ASR + F0, hasil di work/takes/*.json
python3 build.py             # PLAN (take + detik mulai) di dalam build.py -> work/HUT-KRI-Alamang-644-dengan-VO.mp4, work/vo.wav
```
Take TTS tidak deterministik: setelah `gen` ulang, pilih take lagi (durasi, `ok`, rentang F0) lalu perbarui PLAN.

## Penempatan (detik mulai bicara → adegan)
s1 0,8 kapal di laut · s2 17,0 perwira → mal/bioskop (19,7) · s3 24,6 RHIB, hatch, kapal dengan meriam (31,6) · s4 40,5 spanduk Ramadan →
geladak senja (42,5) → makan bersama (46,1–49,2) · s5 49,7 canda/tawa kru · s6 55,6 drone nelayan → bagi paket (60,4); selesai 61,85 agar
yel-yel asli kru (62–66) tidak tertimpa · s7 66,3 tiang/teropong · s8 70,75 foto bersama · s9 76,8 · s10 79,0 kartu penutup.
Musik asli diturunkan dengan kurva gain eksplisit (−10,5 dB di bawah suara, dasar −1,5 dB, antisipasi 60 ms, lepas 0,3 dtk, celah < 0,6 dtk
dijembatani, lepas 0,05 dtk sebelum yel-yel), bukan sidechain otomatis, agar yel-yel tetap utuh.

## Pelajaran (TTS Gemini, 22 Des 2026)
- Hanya **teks polos** per paragraf. Templat terstruktur sekarang membuat model menambah ucapan sendiri (klip 30–43 dtk untuk satu kalimat),
  dan **setiap** awalan gaya (Indonesia maupun Inggris) dibacakan (12/12 take). `systemInstruction` tidak didukung.
- Transkripsi (`gemini-3.5-flash`) bisa menyembunyikan instruksi yang ikut dibacakan: cek **durasi/tempo** (take polos 12–17 huruf/detik)
  dan struktur frasa, jangan hanya kecocokan kata.
- Seruan "!" memicu register berteriak (F0 ≈ 300–390 Hz) yang dinilai melengking; "Cepat, serang, berani." (koma) keluar di F0 ≈ 200 Hz.
- "Jalesveva Jayamahe": beberapa take berakhir "…mahi" (vokal akhir [i]). Periksa vokal akhir dengan formant (parselmouth: F1 ≈ 450–650 & F2 < 2850
  = [e]; F1 < 400 & F2 > 3000 = [i]) dan 3× transkripsi; pilih take yang lolos keduanya. "ka-er-i" untuk KRI.
- Kuota TTS 100 permintaan/hari/model (pulih ≈ 08.00 UTC); percobaan 22 Des memakai ±90.
- Muat ulang: `loudnorm` dua langkah (VO −16 LUFS, campuran −14 LUFS, TP −1,5), AAC 256k, `-c:v copy`, `-t 82.012` (jangan `-shortest`).

---

# Versi 2 (umpan balik pemilik, 22 Des 2026) — folder `v2/`

Umpan balik atas versi 1: pembuka goyang, alur lompat-lompat, suara kurang resmi, kegiatan tidak perlu dijelaskan satu per satu —
"narasi hanya di awal dan akhir saja" — dan minta suara **pria yang elegan**. Hasil v2: gambar disusun ulang per tema dan distabilkan;
narasi pria (Algieba) hanya di pembuka (paragraf 1 naskah pemilik) dan penutup (paragraf 7, "Dirgahayu", semboyan, "Jalesveva Jayamahe");
tengah video = musik asli + yel-yel kru (62–66 dtk, tidak disentuh). Gambar sesudah detik 37,5 (frame 1117+) disalin dari sumber.

## Pakai (semua skrip membaca `HUT_WORK`, default `tools/hut-video/work`; sumber di `work/src.mp4`)
```
python3 v2/prep2.py                         # potong klip, vidstab, retime tepat n frame -> work/edit/clips/*.mkv
python3 v2/compose2.py                      # EDL + dissolve -> work/edit/video-v2.mp4 (hanya gambar, 2460 frame)
python3 v2/vo2.py gen p1 c3 m8 n10          # take Algieba (teks polos) + ASR + F0 -> work/takes2/
python3 v2/pick.py rev "<teks>" a.wav,b.wav "<catatan>"   # banding take oleh model audio (2 putaran acak)
python3 v2/build2.py HUT-KRI-Alamang-644-v2.mp4           # PLAN (take, detik), ducking, mix, mux -c:v copy; VO_LUFS (default -17.5)
python3 v2/asr_mix.py work/HUT-KRI-Alamang-644-v2.mp4     # transkripsi 3 jendela: buka / tengah (tanpa narator) / tutup
```
`build2.py` dengan take yang sama menghasilkan berkas identik bit-per-bit (md5 audio dan video diperiksa).

## Narasi v2
Buka (0,95–17,0 dtk): "Diresmikan pada dua puluh Desember dua ribu tiga belas di Batam, ka-er-i Alamang enam empat empat lahir dari karya anak bangsa.
Mengambil nama pedang pusaka Sulawesi Selatan, simbol kedaulatan dan kewibawaan, kapal cepat rudal ini tangguh menjaga samudra."
Tutup (67,9–81,0 dtk): "Tiga belas tahun membelah ombak, selalu siaga di garis depan. Dirgahayu, ka-er-i Alamang enam empat empat." · "Cepat, serang, berani." ·
"Jalesveva Jayamahe." Take terpilih: p1-6, c3-1, m8-1, n10-3 (takes tidak ikut git).

## Pelajaran v2 (22 Des 2026)
- **Artefak TTS `gemini-3.8-flash-tts`:** setiap take diawali klik ±1 ms dan diakhiri **3960 sampel (0,165 dtk) derau skala penuh** setelah ucapan.
  Di v1 ini ikut tercampur sebagai letupan singkat di ujung tiap kalimat (terukur di trek VO-saja v1: RMS ujung ≈ tingkat ucapan) dan juga
  mengacaukan normalisasi level. `say.clean_pcm()` (dipakai `vo.py`, `v2/vo2.py`, `lms-video/vo/say.py`) membuangnya, dijaga tanda tangan; `build2.py`
  memotongnya lagi untuk take lama. Penilai model audio **tidak** mendeteksinya — ukur sendiri: RMS per 20 ms di ujung klip dan lompatan sampel terbesar.
- Suara: audisi 8 suara pria dengan penilai model audio (resmi/elegan/berwibawa/alami/tempo/lafal), Algieba 9,47 rata-rata; Charon cadangan.
  Desis "serang" tajam pada beberapa take (energi >5 kHz 41%); take m8-1 (7%) dipilih. Cek vokal akhir/suku kedua "Jalesveva Jayamahe": pilihan-paksa 4 putaran.
- Stabilisasi: vidstab smoothing 30 (pembuka) / 15 / 10; ukuran goyang = RMS translasi kumulatif ber-high-pass (px @1280×720) — tidak andal di rentang dengan banyak potongan keras.
  Retime `minterpolate` bisa kehilangan 2–4 frame: minta n+pad lalu potong tepat n. Potongan di sumber tidak jatuh pada ketukan (17% dalam ±45 ms, acak 20%), jadi susunan baru tidak diselaraskan ke ketukan.
- Ducking musik −10,5 dB di bawah suara (antisipasi 60 ms, tahan sampai ±0,4 dtk setelah klip); suara −17,5 LUFS di bus sehingga campuran −14,0 LUFS, TP −1,5.

## Versi 3 (23 Des 2026): video baru `HUT_ALG.mp4` 95,8 dtk, 50 fps
Pemilik mengunggah potongan baru dan meminta narasi sesuai kegiatan (urutan: sejarah singkat, bakti sosial, operasi/latihan tempur, pembinaan personel), suara pria tegas berwibawa.
Gambar dipakai apa adanya (`-c:v copy`); `build2.py` dengan `HUT_SRC`, `HUT_VIDEO`, `HUT_DUR=95.828`, `HUT_PLAN` (take + detik mulai). Sorak "Number one!" ±69–74 dtk dan hening digital 78–85 dtk dihormati.
Narasi: s1 0,8 · s2 14,7 (bakti sosial) · s3 28,5 (tempur) · s4 43,3 (Ramadan/kebersamaan) · penutup 75,0 / 83,0 / 85,3. Suara Algieba (paling mirip narator referensi menurut penilai audio).
