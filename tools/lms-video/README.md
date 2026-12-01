# Video LMS — "Modul Pelatihan Penggunaan ALNAV DMS" (bahasa Indonesia)

Video pelatihan ±5,5 menit (1920×1080, 60 fps): pembukaan → tujuan pembelajaran → 8 materi (Masuk, Dasbor, Logbook,
Kondisi Teknis, Stock, Personnel, Archive, Pengumuman) → rangkuman → penutup. Semua dibuat dari skrip di folder ini;
video, audio dan tangkapan layar tidak disimpan di git.

## Alur kerja
1. **Layar aplikasi** — `capture/shots.cjs` (Playwright) memotret demo lokal (`/?demo=local`, server `next start`) pada
   2× DPR dengan `capture/mask.cjs` (persona Perwira: tanpa menu Admin, nama Komandan disamarkan, tanpa tulisan DEMO).
   `BASE=http://127.0.0.1:3731 ONLY=L,K,S node capture/shots.cjs OUT_DIR` mengulang kelompok tertentu; `shots.json`
   memuat kotak (x, y, lebar, tinggi) tiap elemen yang disorot.
2. **Naskah** — `vo/script.json` (bahasa baku, gaya modul pelatihan; singkatan ditulis fonetik untuk TTS). Versi 3
   sudah dicocokkan dengan layar aplikasi 2.2.x.
3. **Narasi** — Gemini TTS, suara Zephyr. `vo/say.py`: arahan gaya HARUS berbentuk terstruktur
   (`# AUDIO PROFILE / ## DIRECTOR'S NOTES / ## TRANSCRIPT`); arahan bebas sering ikut dibacakan. Tiap rekaman diperiksa:
   tempo (karakter per detik bersuara; rekaman yang ikut membacakan arahan jatuh jauh di bawah batas) dan transkrip.
   `vo/narrate_best.py` merekam beberapa kali per potongan (≤ ±40 kata) dan memilih yang paling hidup (`vo/prosody.py`:
   median F0 dan rentang nada, acuan = contoh Zephyr "energik" pilihan pemilik: 219 Hz, 13,2 semiton, 15,6 kar/detik).
   Kuota: 100 permintaan TTS per hari per model (Tier 1) — hemat percobaan.
4. **Penyeragaman** — `vo/finalize.py SRC OUT`: potong jeda awal/akhir, samakan tempo (±6–8 %) dan register nada
   (geser ≤ ±1,4 semiton, forman dipertahankan), 48 kHz.
5. **Sinkronisasi** — `vo/align.py OUT`: mencocokkan jeda bicara dengan tanda baca naskah → peta karakter→waktu
   (`align.json`), dipakai `scene/timeline.js` (`at(adegan, "frasa")`) dan subtitle.
   **Kalibrasi (disarankan)** — `vo/calib.py anchors|scan|apply`: penyelaras jeda salah 1–2 detik di beberapa kalimat, jadi
   waktu mulai ±140 kata jangkar (awal kalimat, awal baris subtitle, frasa `at()` di timeline) diukur pada rekaman:
   potongan audio 1,6 detik yang mulai tiap 0,2 detik (lalu 0,05 detik) ditranskripsi model; awal potongan terbesar yang
   masih diawali kata itu = saat kata dimulai (dirapatkan ke awal ucapan setelah jeda bila ada). Selisih ≤ 0,1 detik tidak
   dipercaya (derau ukur); sisanya menggeser `align.json` secara monoton per adegan. `apply --holdout=0.25` menguji pada
   jangkar yang tidak dipakai. Hasil model disimpan di `asr-cache.jsonl`, jadi ulangan tidak memakai permintaan baru.
6. **Adegan** — `scene/build-data.js SHOTS_DIR VO_DIR` menulis `scene/data.js` + `VO_DIR/plan.json`; `scene/scene.html`
   + `engine.js` + `timeline.js` menggambar bingkai pada waktu t (`window.__draw(ms)`), deterministik.
   `scene/review.js OUT` membuat satu cuplikan per keterangan untuk pemeriksaan.
7. **Audio** — `scene/export-tl.js VO_DIR/sfx.json` lalu `vo/mix.py VO_DIR sfx.json OUT`: narasi + musik sintetis
   (tanpa materi berhak cipta) + efek antarmuka + SRT; normalisasi akhir −16 LUFS dengan ffmpeg `loudnorm`.
   `vo/loudnorm.sh DIR` menormalkan `mix-raw.wav` (dua lintasan, −16 LUFS, puncak −1,5 dB) menjadi `mix.wav` stereo.
8. **Render** — `scene/render-par.sh OUT 4` (empat proses, ±10 bingkai/detik), lalu `scene/encode.sh VIDEO MIX SRT OUT`
   (1080p dan 720p; jangan memakai `-shortest`: trek subtitle berakhir pada baris terakhir dan memotong ±4,5 detik ujung).
9. **Pemeriksaan** — `qa/vo_review.py` (tiap kalimat ditranskripsi dua model dan dicocokkan dengan naskah; singkatan harus persis:
   PHST ≠ PHSTD), `vo/splice.py` (mengganti satu kalimat dengan rekaman lain yang benar, panjang tetap), `vo/phrase_swap.py`
   (mengganti satu frasa, mis. alamat web berlafal Inggris yang direkam dalam kalimat pembawa berbahasa Inggris), `vo/rerecord.py`
   (beberapa take satu potongan: gerbang tempo, dua model transkripsi, `--need` untuk kata yang wajib terdengar, prosodi), `qa/motion.py` (tidak ada bingkai yang diam), `vo/syncqa3.py` (selisih bingkai-kata terukur),
   `scene/review.js` (cuplikan per keterangan), kontak sheet dari bingkai MP4 akhir, ffprobe (durasi 333 detik, 3 trek).

## Aturan pemilik
Bahasa Indonesia; persona Perwira; nama Komandan disamarkan; tidak ada bingkai statis; data navigasi dinyatakan dari
sensor kapal melalui NMEA (GPS, gyro, speed log, echo sounder), cuaca = analisis gabungan weather system kapal + BMKG,
jarak pandang menurut BMKG; PHST diunggah Perwira Jaga Darat yang bertugas sebelumnya; suara Zephyr yang bersemangat.
