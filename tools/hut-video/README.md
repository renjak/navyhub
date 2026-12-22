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
