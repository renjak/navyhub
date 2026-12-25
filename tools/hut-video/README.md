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

## Versi 4 dan 5 (23 Des 2026): urutan narasi menurut konsep pemilik
Koreksi pemilik atas v3: "narasi belum sesuai". Konsep yang berlaku: sejarah **singkat** → telah melaksanakan berbagai operasi dan latihan tempur → penangkapan kapal pelaku aktivitas ilegal → bakti sosial sesuai perintah pimpinan → di sela-sela operasi dan kegiatan, pembinaan personel. Nama operasi tidak disebut. Suara pria tegas berwibawa (Algieba).
- **v4**: blok gambar video kedua disusun ulang mengikuti konsep (`t1`–`t4` di `vo2.py`).
- **v5**: pemilik mengunggah potongan revisi terbaru (96,153 dtk, 50 fps, 4807 frame) yang urutannya sudah sesuai konsep, jadi gambar disalin apa adanya (md5 stream video sama dengan sumber) dan hanya narasi yang ditempatkan.

Penempatan v5 (detik mulai → adegan): `h2-2` 0,7 (kapal dari udara, selesai 9,5 sebelum dentuman senapan mesin di 10) · `t2-2` 13,1 ("penembakan meriam" jatuh di meriam 17,8–20,6; "latihan prajurit di geladak" di 20,6) · `t3-2` 22,3 (malam, kapal tangkapan 24,3, foto penangkapan 24,9–27,3) · `t4-1` 28,2 (lambung, perahu nelayan, penyerahan bantuan 31,6–35,6) · `q1-1` 41,2 (judul "ramadan mubarak", doa 44,5–48,6, makan bersama 48,6–54) · `c3-1` 77,9 (RIB + kartu "Terima kasih" 82,8–85,9; sorak kru 68–78 dibiarkan utuh) · `m8-1` 91,3 dan `n10-3` 93,55 (lambang berwarna, sesudah sting logo 86,7–91).

```
HUT_WORK=<kerja> HUT_SRC=<video> HUT_VIDEO=<video> HUT_DUR=96.153 HUT_DEESS="-4,4,8" \
HUT_PLAN='[["h2","takes2/h2-2.wav",0.7,0.0,null,0.25,0.0],["t2","takes2/t2-2.wav",13.1,0.0,null,0.35,0.0],["t3","takes2/t3-2.wav",22.3,0.0,null,0.35,0.0],["t4","takes2/t4-1.wav",28.2,0.0,null,0.35,0.0],["q1","takes2/q1-1.wav",41.2,0.0,null,0.35,0.0],["c3","takes2/c3-1.wav",77.9,0.0,null,0.30,0.0],["n9","takes2/m8-1.wav",91.3,0.5,null,0.30,0.0],["n10","takes2/n10-3.wav",93.55,1.0,null,0.45,0.0]]' \
python3 tools/hut-video/v2/build2.py HUT-KRI-Alamang-644-v5.mp4
```

Pelajaran v5:
- `HUT_DEESS="ambang_dB,rasio,maks_dB"` menyalakan peredam desis pita-terpisah (>5 kHz) pada bus narasi. Take pembuka `h2-2` punya puncak desis +7 dB di atas rata-rata ucapan (take lain +1…+3); dengan `-4,4,8` menjadi +0,6 dan take lain −1…−2. Default mati, sehingga v2–v4 tetap dapat direproduksi.
- Penilai audio tidak konsisten membedakan dua versi yang hanya berbeda di desis (alasan berbalik saat urutan ditukar); pakai ukuran pita tinggi per klip, bukan penilaian model.
- Baris sejarah harus pendek (≤ 9 dtk) agar selesai sebelum efek tembakan; ukur jeda antarfrasa tiap take supaya kata kunci jatuh pada adegannya.

## Versi 6 (23 Des 2026): pembuka memuat peresmian
Koreksi pemilik atas v5: "mana bagian awal yang diresmikan di mana, tanggal berapa, dll?" Kalimat peresmian dari naskah asli pemilik (Batam, 20 Desember 2013) hilang saat pembuka dipersingkat. Pembuka diganti `k1-2` (11 dtk, mulai 0,5): "Diresmikan di Batam pada dua puluh Desember dua ribu tiga belas, KRI Alamang 644 menyandang nama pedang pusaka Bugis Makassar, simbol kedaulatan dan kewibawaan." Sisa rencana sama dengan v5 (ganti entri pertama `HUT_PLAN` menjadi `["k1","takes2/k1-2.wav",0.5,0.0,null,0.25,0.0]`). Ekor kalimat menimpa ±1,5 dtk awal tembakan senapan mesin (10–12 dtk).
- TTS membaca "enam empat empat" sebagai "enam ratus empat puluh empat" pada 2 dari 3 take `k1`; selalu periksa kolom transkripsi dan tanya ulang penilai audio (kota, tanggal, nomor) sebelum dipakai.
- Jangan membuang fakta dari naskah pemilik saat mempersingkat: tempat dan tanggal peresmian wajib ada di pembuka.

## Versi 8 (23 Des 2026): potongan 77 dtk, narasi formal
Pemilik menyusun ulang narasi menjadi teks formal resmi (subjek "KRI Alamang-644" di awal, tanpa kata "Kapal ini", Satkat Koarmada I dan tugas pokok pemukul, peresmian, operasi dan latihan, hukum dan kedaulatan, bakti sosial dan bakti kesehatan, pembinaan personel, kalimat klimaks, tiga belas tahun, semboyan), lalu mengunggah potongan baru 77,229 dtk / 3861 frame: logo di awal (0–6,7), kartu "Terima kasih" di akhir (73–77, tanpa musik). Teks lengkap butuh ±105 dtk, jadi dipadatkan (`w1`–`w8`, `w3b` di `vo2.py`) dan take dipercepat 4 % dengan `tempo.py` (nada tetap) supaya tiap kalimat jatuh pada adegannya.

Penempatan (detik mulai → adegan): `w1-1` 2,4 (lambang berwarna, kapal dari udara) · `w2-2` 11,3 (komandan, isyarat bendera, haluan) · `w3b-1` 21,2 (meriam 21,2–24,4, latihan; "menegakkan hukum…" 27,8 di kapal tangkapan dan foto 27,9–31) · `w5-1` 32,85 ("bakti sosial dan bakti kesehatan" 36,5 tepat di spanduk 36,7–38,8) · `w6-1` 42,7 (Ramadan, foto bersama) · `w7-1` 56,2 (teropong, sekoci berbendera) · `w8-1` 63,3 (seluruh kru di geladak; "Dirgahayu" 69,9) · `m8-1` 73,0 dan `n10-3` 75,1 (kartu penutup).

```
python3 tools/hut-video/v2/tempo.py 1.04 takes2/w1-1.wav takes2/w2-2.wav takes2/w3b-1.wav takes2/w5-1.wav takes2/w6-1.wav takes2/w7-1.wav takes2/w8-1.wav takes2/m8-1.wav takes2/n10-3.wav
HUT_WORK=<kerja> HUT_SRC=<video> HUT_VIDEO=<video> HUT_DUR=77.229 HUT_DEESS="-4,4,8" \
HUT_PLAN='[["w1","takes2/T-w1-1.wav",2.4,0.0,0.30,0.30,0.0],["w2","takes2/T-w2-2.wav",11.3,0.0,null,0.30,0.0],["w3","takes2/T-w3b-1.wav",21.2,0.0,null,0.30,0.0],["w5","takes2/T-w5-1.wav",32.85,0.0,null,0.30,0.0],["w6","takes2/T-w6-1.wav",42.7,0.0,null,0.35,0.0],["w7","takes2/T-w7-1.wav",56.2,0.0,null,0.30,0.0],["w8","takes2/T-w8-1.wav",63.3,0.0,0.45,0.30,0.0],["n9","takes2/T-m8-1.wav",73.0,0.5,null,0.30,0.0],["n10","takes2/T-n10-3.wav",75.1,1.0,null,0.45,0.0]]' \
python3 tools/hut-video/v2/build2.py HUT-KRI-Alamang-644-v8.mp4
```

Pelajaran v8:
- Hitung dulu lama baca teks (±16 karakter terucap per detik untuk Algieba bertempo resmi) terhadap durasi video sebelum merekam; teks yang disetujui bisa jauh lebih panjang daripada potongan videonya.
- Id baris di `vo2.py` harus unik: `n1`/`n2` sudah dipakai naskah lama, sehingga perintah `gen n1 n2` merekam ulang teks lama dan membuang kuota. Pakai awalan baru per revisi.
- TTS sesekali mengganti nama kapal ("Elamang", "Alugoro"); kolom transkripsi wajib dibaca sebelum take dipakai.
- Baris "chant window 62-66 s" pada keluaran `build2.py` hanya berlaku untuk sumber pertama (82 dtk); abaikan untuk potongan lain.

## Versi 9 (23 Des 2026): kalimat tugas pokok utuh
Pemilik menanyakan mengapa kalimat pertama v8 berhenti di "kekuatan pemukul". Kalimat itu dikembalikan utuh (`y1`: "… kekuatan pemukul untuk melumpuhkan kapal permukaan lawan serta menjaga keamanan laut", 14,1 dtk setelah `tempo.py 1.04`). Tambahan ±5,6 dtk diserap oleh jeda musik 50–56 dtk milik v8, sehingga kalimat 2–5 bergeser 4 dtk lebih lambat; kalimat bakti sosial diganti `x5` (subjek di depan) supaya dimulai saat spanduk masih tampil. Paruh akhir (mulai 56,2 dtk) sama dengan v8.

Penempatan: `y1-2` 0,8 · `w2-2` 15,4 · `w3b-1` 25,45 · `x5-2` 37,2 · `w6-1` 46,5 · `w7-1` 56,2 · `w8-1` 63,3 · `m8-1` 73,0 · `n10-3` 75,1. Perintah build sama dengan v8 dengan rencana ini (jeda dalam `y1` dibatasi 0,30 dtk).

Pelajaran v9:
- Yang dipotong saat memadatkan harus kata-kata sambung, bukan isi kalimat yang diminta pemilik: "tugas pokok" tanpa uraiannya terasa terpotong.
- `vo2.py gen <id>` memakai ulang berkas take yang sudah ada; untuk take baru dari teks yang sama pakai id baru (`y1`), jangan `gen` ulang id lama.
- Pemeriksaan pilihan-paksa pada campuran dengan musik bisa keliru soal bunyi awal nama kapal; ulangi pada take mentah, dengan satu take yang sudah diketahui salah sebagai pembanding.

## Versi 10 (23 Des 2026): potongan 82,7 dtk, yel-yel kru kembali
Pemilik mengunggah potongan baru ("Pakai ini yang baru"): 82,685 dtk / 4134 frame. Dibanding potongan 77 dtk: bagian awal lebih panjang 5 dtk (logo 0–7,9; kapal dari udara 7,9–12,7; haluan 21,1–25,3; latihan 28,5–31,3), semua adegan sesudah 31,3 bergeser tepat +5,0 dtk, dan adegan seluruh kru di geladak (69,0–77,4) kini memuat yel-yel kru 69,75–74,5 lalu tepuk tangan sampai ±78,5; musik memudar 65–69,5; kartu penutup 79–82,7 tanpa suara.

Narasi = teks v9, ditata ulang: kalimat bakti sosial kembali ke `w5-1` (frasa "bakti sosial dan bakti kesehatan" jatuh 41,65–43,7, tepat di spanduk 41,7–43,8), dan take penutup `w8-1` dibelah pada jedanya supaya yel-yel tidak tertimpa: "Selama tiga belas tahun … menjaga samudra." sebelum yel-yel, "Dirgahayu, KRI Alamang 644." sesudahnya.

```
python3 tools/hut-video/v2/tempo.py 1.04 takes2/y1-2.wav            # take lain sudah ada sebagai T-*.wav
ffmpeg -i takes2/T-w8-1.wav -t 6.50 -af "afade=t=out:st=6.44:d=0.06" -c:a pcm_s16le takes2/T-w8a-1.wav
ffmpeg -ss 6.70 -i takes2/T-w8-1.wav -af "afade=t=in:st=0:d=0.05" -c:a pcm_s16le takes2/T-w8b-1.wav
HUT_WORK=<kerja> HUT_SRC=<video> HUT_VIDEO=<video> HUT_DUR=82.685 HUT_DEESS="-4,4,8" HUT_CHANT="69.6,74.6" \
HUT_PLAN='[["y1","takes2/T-y1-2.wav",1.2,0.0,0.30,0.30,0.0],["w2","takes2/T-w2-2.wav",15.85,0.0,null,0.30,0.0],["w3","takes2/T-w3b-1.wav",25.95,0.0,null,0.30,0.0],["w5","takes2/T-w5-1.wav",37.9,0.0,null,0.30,0.0],["w6","takes2/T-w6-1.wav",47.6,0.0,null,0.35,0.0],["w7","takes2/T-w7-1.wav",55.9,0.0,null,0.30,0.0],["w8a","takes2/T-w8a-1.wav",63.0,0.0,null,0.30,0.0],["w8b","takes2/T-w8b-1.wav",74.9,0.0,null,0.30,0.0],["n9","takes2/T-m8-1.wav",78.3,0.5,null,0.30,0.0],["n10","takes2/T-n10-3.wav",80.45,1.0,null,0.45,0.0]]' \
python3 tools/hut-video/v2/build2.py HUT-KRI-Alamang-644-v10.mp4
```

`HUT_CHANT="dari,sampai"` (baru) memeriksa bahwa musik asli tidak diturunkan pada jendela yel-yel dan memperingatkan bila ada klip narasi yang menimpanya. Hasil v10: gain jendela −1,6 dB, bus narasi senyap di 69,6–74,7.

Pelajaran v10:
- Setiap unggahan baru harus diperiksa ulang dari nol (durasi, potongan adegan, level per detik, dan ada-tidaknya suara orang di trek sumber): potongan ini tampak sama, tetapi yel-yel kru yang dulu dibuang muncul lagi.
- Kalimat klimaks ("Seluruh pelaksanaan tugas …") terpaksa jatuh di adegan mal/bioskop/tarik tambang (55,9–62,3) karena kalimat tiga belas tahun harus selesai sebelum yel-yel; ini sudah disampaikan kepada pemilik.

## Versi 11 (23 Des 2026): tanpa semboyan di akhir
Pemilik: "Hilangkan bagian 9 dan 10" (narasi "Cepat, Serang, Berani." dan "Jalesveva Jayamahe."). Rencana = v10 tanpa klip `n9` dan `n10`; narasi berakhir di "Dirgahayu, KRI Alamang 644." (74,9–77,4) dan kartu penutup 79–82,7 tanpa suara, seperti di sumbernya. Selebihnya sama dengan v10 (gambar disalin, −14 LUFS, jendela yel-yel −1,6 dB).

## Versi 12 (23 Des 2026): narasi mulai setelah logo selesai
Pemilik mengunggah berkas baru dan meminta "tunggu intro logo nya selesai baru mulai". Berkas itu ekspor ulang dari potongan v10/v11: suara identik (md5 PCM sama), potongan adegan sama, gambar hanya berbeda oleh enkode ulang (PSNR median 46,7 dB). Logo memudar 7,0–7,9 dtk, jadi narasi mulai 8,1 dtk.

Akibatnya waktu narasi sebelum yel-yel (69,75–74,5) tinggal 61 dtk, sedangkan kalimat 1–7 butuh ±64 dtk + jeda pada tempo 1,04 (perlu tempo ±1,10 agar muat: terlalu terburu-buru). Dua versi dikirim agar pemilik memilih:
- **v12a** (semua 8 kalimat): `y1` 8,1 · `w2` 22,6 · `w3b` 32,6 · `w5` 44,35 · `w6` 53,8 · `w7` 61,7 · `w8a` 68,5 (di atas yel-yel, yel-yel turun −12 dB) · `w8b` 75,4.
- **v12b** (yel-yel utuh, tanpa kalimat 6 `w7`): `y1` 8,1 · `w2` 22,65 · `w3b` 32,75 · `w5` 44,6 · `w6` 54,2 · `w8a` 62,7 · `w8b` 74,9.
Jalan ketiga yang disampaikan ke pemilik: menambah ±7 dtk gambar sebelum adegan yel-yel.

Perbaikan `build2.py` (ditemukan pada bangun pertama v12): `loudnorm` pada bus narasi berjalan dalam mode dinamis dan menaikkan gain perlahan sesudah senyap di awal, sehingga dengan narasi mulai 8 dtk kalimat pertama 8–10 dB lebih pelan (−28 dBFS, kalimat lain −17). Sekarang bus narasi dinormalkan tanpa senyap awalnya lalu disisipkan kembali (`LEAD`), dan skrip mencetak kerataan gain tahap kenyaringan akhir (min/median/maks per detik). Hasil v12: tiap kalimat −16,3…−17,3 dBFS, gain tahap akhir +0,2…+2,5 dB.

Pelajaran v12:
- Periksa level tiap klip pada `vo.wav` setiap bangun, bukan hanya transkripsi: transkripsi tetap benar walau satu kalimat 10 dB lebih pelan.
- Transkripsi otomatis menulis "sepuluh tahun" pada kedua versi; uji pilihan-paksa pada potongan itu (bus narasi dan campuran) memberi "tiga belas" 5/5.

## Versi 13 (23 Des 2026): video diperpanjang menjadi 90 detik
Koreksi teks pemilik: "Hilangkan kata pemukul" dan paragraf operasi/latihan baru (dua kalimat, 20 dtk; yang lama 11 dtk). Narasi itu tidak muat di 82,7 dtk; pemilik menjawab "Perpanjang 90 detik". Video diperpanjang di sini karena pemilik tidak mengirim potongan baru.

Bahan perpanjangan (`v2/match.py` membandingkan potongan terbaru dengan potongan 96 dtk pemilik yang lama dan mendaftar gambar yang hanya ada di potongan lama):
- `v2/extend_video.py` (resep per nomor frame, 50 fps): +103 frame tembakan meriam dan +113 frame transisi kilat + personel memberi isyarat dari lambung kapal, keduanya dari potongan 96 dtk di tempat pemilik dulu memasangnya; +12 dan +12 frame tahan dua foto diam; = +240 frame (4,800 dtk) sebelum yel-yel; +126 frame tahan kartu penutup yang diam. Hasil 4500 frame = 90,00 dtk. Gambar dienkode ulang sekali (x264 CRF 16, PSNR 45–57 dB terhadap berkas pemilik); sejak versi ini gambar bukan lagi salinan bit-per-bit.
- `v2/extend_audio.py`: musiknya tepat 150 bpm (birama 1,6000 dtk; korelasi gelombang memuncak di 4,8000 dtk), jadi tiga birama diulang pada 35,63 dtk dengan cross-fade 30 ms; ujung yang sudah senyap ditambah sampai 90,000 dtk. Suara dan gambar sesudah sambungan bergeser sama persis (4,800 dtk), jadi yel-yel tetap sinkron.
- `build2.py` dijalankan dengan `HUT_SRC=<ext90.wav>` (hanya suara), `HUT_VIDEO=<ext90-video.mp4>`, `HUT_DUR=90.0`, `HUT_CHANT="74.4,79.4"`.

Narasi (9 kalimat; kalimat "menegakkan hukum dan menjaga kedaulatan" tidak dimuat karena butuh ±100 dtk): `z1-3` ×1,08 (jeda dalam ≤0,28) 8,10 · `w2-2` ×1,04 20,09 · `z3-1` ×1,05 30,03 · `z4-3` ×1,02 38,49 · `w5-1` ×1,04 51,14 · `w6-1` ×1,08 60,52 · `w7-1` ×1,08 68,11 · yel-yel 74,55–79,30 · `w8a` 79,60 · `w8b` 86,40. Tempo per klip dipilih agar laju tiap kalimat 14,0–15,5 huruf/dtk (tidak melebihi laju tercepat versi 11).

Yang belum cocok: urutan gambar pemilik (latihan → operasi → baksos) berbeda dari urutan teks baru (operasi → latihan → baksos) dan blok baksos hanya 6 dtk, sehingga kalimat latihan tempur (0:38–0:51) jatuh di gambar baksos dan kalimat baksos (0:51–1:00) di gambar kapal/Ramadan.

Pelajaran v13:
- Pemeriksa audio (model) tidak bisa menilai sambungan musik: sambungan yang sengaja dibuat salah (4,6 dtk, tanpa cross-fade) juga dinilai "mulus". Pakai ukuran: posisi ketukan sebelum/sesudah sambungan (−6 ms di v13; kontrol salah −198 ms).
- Uji pilihan-paksa untuk nomor lambung condong ke jawaban pertama: take `z1-1`, yang transkripsi terbuka `vo2.py` tulis "enam ratus empat puluh empat", juga dijawab "enam empat empat" 5/5. Pegang transkripsi terbuka dan panjang frasa (0,71 dtk hanya muat "enam empat empat").
- Jangan pakai pola `cd X && ( … ) & ( … ) & wait`: subshell kedua berjalan di direktori semula.

## Versi 14 (23 Des 2026): potongan 85,5 detik buatan pemilik
Sesudah versi 13 pemilik mengunggah potongannya sendiri ("Gunakan video yang ini"): 85,541 dtk, 4276 frame. Sama dengan potongan 82,7 dtk sampai 31,3 dtk; sesudah itu adegan operasi dipanjangkan 2,84 dtk (laser malam 3,74 dtk, kapal malam 1,0, awak diamankan 1,0) dan seluruh suara sesudah ±5 dtk bergeser 2,84 dtk. Yel-yel 72,70–77,35; senyap mulai 82,70. Perpanjangan versi 13 (adegan sisipan, musik diulang) tidak dipakai.

Agar sembilan kalimat muat tanpa menimpa yel-yel:
- Sebelum yel-yel tersedia 64,3 dtk: tempo per klip `z1-3` ×1,10 · `w2-2` ×1,055 · `z3-1` ×1,065 · `z4-3` ×1,035 · `w5-1` ×1,055 · `w6-1` ×1,10 · `w7-1` ×1,10, jeda di dalam kalimat dibatasi 0,25 dtk (kolom ke-5 rencana), jeda antarkalimat ±0,38 dtk. Awal klip: 8,10 · 19,83 · 29,61 · 37,90 · 50,09 · 59,25 · 66,48.
- Sesudah yel-yel hanya 8,2 dtk, sedangkan dua kalimat penutup butuh 8,7 dtk bicara. Frame terakhir (kartu penutup yang diam) ditahan 1,5 dtk tanpa enkode ulang:
  `ffmpeg -i src.mp4 -an -c:v copy -bsf:v "setts=duration='if(eq(N,4275),1.5/TB,DURATION)'" hold.mp4`
  (md5 stream gambar tetap sama dengan berkas pemilik). `w8a` 77,55 · `w8b` 84,09; `HUT_DUR=87.0`, `HUT_CHANT="72.60,77.40"`.
- Diperiksa: konversi ke 50 fps tetap menghasilkan 4348 frame (86,96 dtk), dan Chromium memutar sampai 87,0 dtk dengan kartu penutup tampil di 86,5 dtk.

## Versi 15: potongan 86,28 detik (teks disetujui: "Setuju, rekam dan pasang di video")
Permintaan pemilik: "Buatkan teks nya dulu, di pas kan agar cukup narasi nya dan pas timing nya sesuai video ini".
Adegan: logo 0–7,9 · kapal/perwira jaga/Komandan/personel 7,9–19,2 · isyarat bendera + haluan 644 19,2–25,3 · meriam + senapan mesin 25,3–31,3 · operasi malam, penangkapan, kapal di antara perahu nelayan 31,3–40,5 · baksos 40,5–46,5 · transisi kapal 46,5–52,1 · Ramadan, foto, mal, bioskop, tarik tambang 52,1–65,3 · latihan menembak, teropong, RIB 65,6–73,2 · yel-yel 74,0–78,7 · hitam putih + kartu penutup 78,7–86,28.

| Mulai | Kalimat |
|---|---|
| 8,1 | KRI Alamang-644 merupakan kapal cepat rudal di bawah jajaran Satuan Kapal Cepat Koarmada I, dengan tugas pokok melumpuhkan kapal permukaan lawan serta menjaga keamanan laut. |
| 19,9 | KRI Alamang diresmikan di Batam pada tanggal 20 Desember 2013, dengan nama pedang pusaka Bugis-Makassar. |
| 27,5 | Latihan tempur yang bertingkat dan berkelanjutan senantiasa memelihara profesionalisme serta kesiapsiagaan prajurit. |
| 35,0 | KRI Alamang-644 telah melaksanakan berbagai operasi dalam rangka menjaga keamanan dan stabilitas wilayah perairan Indonesia. |
| 43,5 | Sesuai perintah pimpinan, KRI Alamang juga menyelenggarakan bakti sosial dan bakti kesehatan sebagai wujud kepedulian TNI Angkatan Laut terhadap masyarakat. |
| 53,2 | Di sela-sela operasi dan kegiatan tersebut, pembinaan personel tetap dilaksanakan untuk memperkokoh jiwa korsa prajurit. |
| 66,0 | Seluruh pelaksanaan tugas tersebut merupakan wujud pengabdian KRI Alamang kepada bangsa dan negara. |
| 78,8 | Selama tiga belas tahun, KRI Alamang setia menjaga samudra. |
| 83,2 | Dirgahayu, KRI Alamang-644. |

### Rekaman dan mix versi 15 (24 Des 2026)
Permintaan susulan: "Suara pria yang lebih tegas resmi formal" → suara **Iapetus** (bukan Algieba).
- Diuji: Algieba, Orus, Alnilam, Charon, Algenib, Fenrir, Rasalgethi, Sadaltager, Iapetus, Schedar, dengan dan tanpa arahan gaya; pemeriksa model menilai buta. Arahan gaya "upacara" paling tegas tetapi 26 dtk untuk kalimat 1 (slot 11 dtk), arahan "cepat" terdengar buruk, dan arahan kadang ikut terbaca atau merusak nama. Dipilih Iapetus tanpa arahan (tegas 8,3 vs 7,45 suara lama).
- Jebakan lafal Iapetus: "enam-empat-empat" bertanda hubung di kalimat 1 dibaca "enam ratus empat puluh empat" (tulis tanpa tanda hubung); "Selama tiga belas" sering terdengar "Selamat" (tulis "Selama, tiga belas", jeda dibatasi 0,12 dtk).
- Take: S1 `z9-1`, S2 `q2-1`, S3 `q3-2`, S4 `z3-2`, S5 `w5-2`, S6 `w6-3`, S7 `w7-2`, S8 `q12-3`, S9 `q9-1`; tempo ×1,04 (S1–S7), ×1,08 (S8–S9); jeda dalam kalimat maks 0,2 dtk.
- Awal klip: 8,10 · 19,72 · 27,85 · 34,90 · 42,85 · 53,00 · 66,00 · 78,45 · 82,82; `HUT_DUR=86.284`, `HUT_CHANT="74.0,78.4"`. Gambar disalin apa adanya (md5 sama); kata terakhir 0,36 dtk sebelum video habis.
- Transkripsi berkas panjang sempat menulis "berlanjut"; potongan terpisah (6× tanpa petunjuk) menulis "berkelanjutan".

## Versi 16: potongan 90,09 detik ("Buat lebih smooth lagi VO nya lebih bold", 24 Des 2026)
Teks 9 kalimat sama dengan versi 15.

**Berkas unggahan sudah berisi narasi versi 15** (diedit pemilik di atas hasil kiriman), jadi VO baru tidak boleh ditumpuk di atasnya.
Musik dibangun ulang dari potongan bersih 86,28 dtk (`src11.mp4`); gambar pemilik disalin apa adanya (md5 `720e12cb…`).
Peta musik (detik potongan baru → sumber): 0–7,7 berkas pemilik · 7,7–59,15 bersih t+0,396 · 59,15–65,65 bersih t+3,10 ·
65,65–68,0 bersih t+0,396 · 68,0–77,3 bersih t−4,404 (ulang tiga bar; pudar asli lagu mengantar ke yel-yel) · 77,3–akhir bersih t−3,86.
Yel-yel dinaikkan 6,4 dB seperti pada berkas pemilik; habis ±82,2 dtk. Di berkas pemilik 73,30–77,64 hening total (diisi musik).

**Suara:** **Algenib** (F0 ±135), dinilai buta lebih tebal daripada Iapetus (13 dari 15), halusnya setara (7:8). Diolah hanya EQ ringan;
pergeseran nada/penebalan bass dicoba dan dinilai kurang alami. Seluruh naskah direkam sekali napas (`v2/fulltake.py`), take 2 untuk
S1–S7, take 1 untuk S8–S9; tempo asli kecuali S9 ×1,025; tanpa pemotongan jeda.

**Mix (`v2/build2.py`):** awal klip 8,10 · 20,60 · 28,70 · 36,15 · 44,80 · 58,00 · 68,60 · 82,34 · 86,88;
`HUT_DUR=90.092 HUT_CHANT=77.9,82.2 HUT_NODUCK=77.6,82.22 HUT_PRE=0.30 HUT_ATTACK=0.12 HUT_BRIDGE=1.6 HUT_FADE=0.025 VO_LUFS=-16.5`
`HUT_DEESS=-4,4,8 HUT_BOOST_DB=3.3`, release 0,70 dtk,
`HUT_EQ=highpass=f=70,lowpass=f=15000,equalizer=f=130:t=q:w=0.9:g=1.5,equalizer=f=300:t=q:w=1:g=-1.2,equalizer=f=3000:t=q:w=1:g=1.6,acompressor=threshold=0.0501:ratio=3:attack=12:release=220:makeup=1`
Hasil: −11,7 LUFS (puncak −0,5 dBFS; berkas unggahan pemilik −9,3 LUFS dengan puncak +0,8). Kata terakhir ±0,27 dtk sebelum video habis.
Transkripsi berkas penuh: 9 kalimat, satu narator, tidak menimpa yel-yel; "Selama" kadang tertulis "Selamat" (potongan terpisah 6/6 "Selama").

## Versi 17: kalimat 4 dipendekkan, waktu mengikuti kegiatan (25 Des 2026)
Permintaan: "Bagian 0:36 hilangkan \"kri alamang-644 telah\"" lalu "Pas kan timing narasi dan kegiatannya".

Kalimat 4 menjadi: "Melaksanakan berbagai operasi dalam rangka menjaga keamanan dan stabilitas wilayah perairan Indonesia."
(rekaman baru `q13`, Algenib take 1; memotong take lama ditolak karena sisa "telah" sulit dibuang bersih). Kalimat lain, musik, mix
dan setelan sama dengan versi 16; hanya waktu mulai yang berubah: 8,10 · 20,40 · 28,45 · 35,75 · 42,20 · 61,80 · 70,30 · 82,34 · 86,88.

Peta kegiatan → kata (potongan 90,09 dtk): meriam/operasi malam 28,5–34,8 "latihan tempur…" · penangkapan/kapal nelayan 35,8–40,5
"melaksanakan berbagai operasi…" · bansos + periksa kesehatan 40,5–46,3 "sesuai perintah pimpinan…" · spanduk Bakti Sosial &
Kesehatan 46,3–48,4 "bakti sosial dan bakti kesehatan" · Ramadan/foto bersama 54,1–60,6 musik saja · push-up 64,5–66,6 "pembinaan
personel…" · tarik tambang 66,6–70,2 "memperkokoh jiwa korsa prajurit" · RIB berbendera 73,3–77,2 "…kepada bangsa dan negara".
Cara periksa: potong `vo.wav` per rentang adegan lalu transkripsikan.

## Versi 18: potongan 92,09 detik dari pemilik ("Sesuaikan ulang dengan video ini", 25 Des 2026)
Gambar `src13.mp4` (md5 `44aa5247…`) disalin apa adanya. Audionya musik pemilik tanpa narasi (dicek: transkripsi tidak menemukan
suara bicara; 12–62 dtk cocok dengan musik bersih). Karena itu musiknya dipakai langsung sebagai `HUT_SRC`.
Kalimat tetap sembilan dari versi 17 (Algenib); tempo ×1,04 untuk kalimat 8–9.

Waktu mulai: 8,10 · 20,40 · 28,45 · 35,75 · 42,20 · 62,50 · 70,50 · 84,40 · 88,85 (akhir 91,77).
Yel-yel 79,0–84,0 dtk tidak ditimpa narasi (`HUT_CHANT=79.0,84.2`). Peta adegan: spanduk Bakti Sosial & Kesehatan 42–44,
push-up 64,5–66,6, tarik tambang 66,6–70,2, perahu berbendera 73,3–77,2, barisan dengan kapal 79–85, kartu penutup 86–92.
Mix: −11,5 LUFS, puncak −0,9 dBFS. Transkripsi mix penuh: sembilan kalimat, tidak ada yang bertumpuk.
Catatan: pada gambar ini kalimat 4 jatuh di adegan penangkapan/kapal nelayan dan kalimat 5 di bakti sosial; antara 50 dan 62 dtk
hanya musik (Ramadan, foto bersama, pusat perbelanjaan, bioskop, menembak).
File: `HUT-KRI-Alamang-644-v18.mp4`, `HUT-KRI-Alamang-644-v18-VO-saja.mp3`.

## Versi 19: teks baru dari pemilik, dibaca utuh ("jangan ada yang di potong", 25 Des 2026)
Pemilik mengirim teks sendiri (sejarah → latihan → operasi → bakti sosial → pembinaan → penutup dengan semboyan) dan meminta VO
"dengan teks ini saja". Satu-satunya tambahan adalah bagian yang ia minta dijabarkan: "…yang merupakan senjata sakral para raja dan
bangsawan serta melambangkan kedaulatan, kemakmuran, dan kewibawaan." (ringkasan hasil pencarian: en.wikipedia.org/wiki/Alamang;
halamannya sendiri tidak bisa dibuka dari sesi ini).

- Sebelas kalimat: kunci `r1`–`r11` (`r4b`, `r5b`, `r6b`, `r8b` = koma sesudah nama, supaya "Alamang" tidak terbaca "Alaluang/Alamak").
  Suara Algenib, satu rekaman utuh per take (`fulltake.py`). Dipakai: r1-take1, r2-take1, r3-take3, r4b-take1, r5b-take2, r6b-take3,
  r7-take3, r8b-take4, r9-take1, r10-take1, r11-take3.
- `fulltake.py` sekarang memilih batas kalimat dari perkiraan panjang (jumlah vokal), bukan hanya jeda terpanjang.
- Teks ±83 dtk tidak muat di video 92,09 dtk di luar yel-yel. Gambar diperpanjang dengan menahan kartu penutup sampai 98,5 dtk
  (`tpad=stop_mode=clone:stop_duration=6.42`, CRF 17). Audio pemilik tidak diubah: musiknya selesai di detik 89, jadi dua kalimat
  terakhir tanpa musik. Tempo kalimat 1–8 ×1,03 (rubberband); versi VO saja memakai tempo asli (90,7 dtk).
- Waktu mulai (video): 8,10 · 19,87 · 24,70 · 35,71 · 48,90 · 56,88 · 66,44 · 72,70 · 84,40 · 92,41 · 95,66 (akhir 97,1).
  Yel-yel 79,0–84,2 tidak ditimpa; `release` kalimat 8 = 0,15 dtk agar awal yel-yel tidak teredam.
- Hasil: −11,5 LUFS, puncak −1,0 dBFS; transkripsi penuh memuat semua kata. File `HUT-KRI-Alamang-644-v19.mp4` dan `-v19-VO-saja.mp3`.
- Belum selaras gambar–kata: kalimat latihan jatuh di adegan bakti sosial (35,7–43,6) dan kalimat bakti sosial di adegan latihan
  (58,5–67,4). Saran ke pemilik: tukar dua potongan itu (disetujui → versi 20).

## Versi 20: potongan latihan dan bakti sosial ditukar (pemilik: "Ya", 25 Des 2026)
Urutan bingkai `src13.mp4` (50 fps): [0,1784) · latihan [2926,3370) · [2179,2926) · bakti sosial [1784,2179) · [3370,akhir], lalu
kartu penutup ditahan 6,42 dtk (CRF 17). Audio disalin dari versi 19 tanpa diubah (md5 aliran sama); VO saja tidak berubah.
Diperiksa per bingkai: semua bingkai sumber terpakai sekali. Potongan pemilik tidak mengikuti ketukan musik (5 dari 22), jadi
pergeseran 0,98 dtk di bagian tengah tidak merusak irama. Sisa yang belum selaras: kalimat operasi (48,9–56,7) jatuh di adegan
Ramadan, foto bersama, dan pusat perbelanjaan. File `HUT-KRI-Alamang-644-v20.mp4`.

