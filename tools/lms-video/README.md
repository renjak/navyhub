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
6. **Adegan** — `scene/build-data.js SHOTS_DIR VO_DIR` menulis `scene/data.js` + `VO_DIR/plan.json`; `scene/scene.html`
   + `engine.js` + `timeline.js` menggambar bingkai pada waktu t (`window.__draw(ms)`), deterministik.
   `scene/review.js OUT` membuat satu cuplikan per keterangan untuk pemeriksaan.
7. **Audio** — `scene/export-tl.js VO_DIR/sfx.json` lalu `vo/mix.py VO_DIR sfx.json OUT`: narasi + musik sintetis
   (tanpa materi berhak cipta) + efek antarmuka + SRT; normalisasi akhir −16 LUFS dengan ffmpeg `loudnorm`.
8. **Render** — `scene/render-par.sh OUT 4` (empat proses, ±10 bingkai/detik), lalu mux dengan audio.

## Aturan pemilik
Bahasa Indonesia; persona Perwira; nama Komandan disamarkan; tidak ada bingkai statis; data navigasi dinyatakan dari
sensor kapal melalui NMEA (GPS, gyro, speed log, echo sounder), cuaca = analisis gabungan weather system kapal + BMKG,
jarak pandang menurut BMKG; PHST diunggah Perwira Jaga Darat yang bertugas sebelumnya; suara Zephyr yang bersemangat.
