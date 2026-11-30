# ALNAV DMS — Demo web KABUZEN (demo bersama tanpa login)

Keputusan pemilik: tautan web membuka demo tanpa login; aplikasi yang diunduh tetap memakai akun.
Mulai putaran upgrade November 2026 (P12) demo **bersama**: semua pengunjung memakai database
DEMO yang sama, sehingga perubahan satu pengunjung terlihat oleh pengunjung lain. Seluruh data
demo fiktif. Database produksi tidak pernah disentuh oleh demo.

## Versi mana melakukan apa
| Tempat aplikasi berjalan | Mode |
|---|---|
| Tab browser (tautan navyhub.app) | **Demo web** — langsung ke Dasbor tanpa login (tanpa kartu sambutan); sejak 2.1.7 model 3D di Dasbor tampil murni, tanpa panel Telemetri |
| Aplikasi Android / iOS (Capacitor) | Aplikasi asli — wajib login |
| PWA terpasang di layar utama (display-mode standalone) | Aplikasi asli — wajib login |
| Tab browser dengan `?login=1` | Sign-in aplikasi asli di perangkat itu (diingat); `?demo=1` kembali ke demo |
| Tab browser dengan `?demo=local` | Demo dengan mesin lokal dipaksa (untuk pengujian mode offline) |

Deteksi: `src/app/demo/mode.ts` (`IS_WEB_DEMO`). Setiap pengunjung adalah akun demo **KABUZEN**
(role admin; dapat memakai tampilan Paga dan Komandan).

## Arsitektur
```
Browser (IS_WEB_DEMO)                    Vercel (server Next.js)                 Supabase DEMO "ALNAV DMS"
supabase-js → demoFetch (demo/data.ts)                                           (rjuldxmnfljslehxzsom, bukan produksi)
  /auth/v1/*        → sesi KABUZEN lokal (tidak pernah diteruskan)
  /storage/v1/*     → 400 "Dokumen tidak tersedia di demo."
  vessel_gps_positions → lokal ← GET /api/demo-position (posisi nyata terakhir, hanya-baca, dari produksi)
  /rest/v1/*, /functions/v1/* → fetch same-origin /api/demo/<path sama>
                                  → route.ts: daftar izin + pengaman
                                  → DEMO_SUPABASE_URL/rest/v1/… dengan kunci service demo (hanya di server)
                                  functions/v1/admin-* → diemulasikan lewat RPC demo_invite_user / demo_manage_user
  proxy menjawab "x-alnav-demo: offline" atau jaringan gagal
    → tab beralih ke mesin lokal di memori sampai dimuat ulang
```
- `src/app/demo/data.ts`: `demoFetch` (router), `demoAuthStorage` (sesi KABUZEN), status
  `getDemoStatus()` / `subscribeDemoStatus()` (`"online"` | `"offline"`), teks spanduk
  `DEMO_BANNER_TEXT`, dan mesin lokal cadangan.
- `src/app/api/demo/[...path]/route.ts`: proxy server.
- `src/app/demo/dataset.ts`: satu sumber dataset fiktif (dipakai seed database demo dan mesin lokal).
- `supabase/demo/`: skema, fungsi, seed dan uji database demo (lihat `supabase/demo/README.md`).
  Folder ini **tidak boleh** dijalankan di produksi.

## Variabel lingkungan (Vercel, hanya server — jangan pernah `NEXT_PUBLIC_`)
| Variabel | Fungsi |
|---|---|
| `DEMO_SUPABASE_URL` | URL proyek Supabase demo (`https://rjuldxmnfljslehxzsom.supabase.co`). Tidak ada cadangan ke URL produksi. Kosong → demo offline. |
| `DEMO_SUPABASE_SERVICE_ROLE_KEY` | Kunci service proyek demo (tandai *Sensitive*). Kunci baru `sb_secret_…` dikirim di header `apikey`; kunci JWT lama (`eyJ…`) juga dikirim sebagai `Authorization: Bearer`. |
| `DEMO_WRITES_ENABLED` (opsional) | `false` → semua penyimpanan ditolak 403 "Demo sedang dalam mode baca saja." (saklar darurat). |
| `DEMO_WRITE_LIMIT` (opsional) | Batas penyimpanan per IP per 5 menit (bawaan 120). |
| `DEMO_RATE_SALT` (opsional) | Garam hash IP untuk pembatas laju (IP mentah tidak disimpan). |
| `DEMO_POSITION_UNIT_ID` (sudah ada) | Filter unit untuk `/api/demo-position` (tidak berubah). |

Isi variabel demo **setelah** `schema.sql` → `functions.sql` → `seed.sql` berhasil di proyek demo
dan `verify.sql` lulus. Tambahan (semuanya idempoten), dijalankan berurutan sesudahnya: `archive.sql` (Pusat Arsip,
2.1.4) → `v215.sql` (fitur Versi 2.1.5) → `v216.sql` (Versi 2.1.6: kunci Komandan dilepas, NRP tanpa "DEMO-", tabel
Rencana Bekal Ulang/Rakit Penolong dihapus) → `v217.sql` (Versi 2.1.7: Papan Komando OPERASI/BINPANG + Perintah Khusus,
Status Kesiapan Kapal contoh = SIAP). `komandan-lock.sql` (2.1.4) sudah digantikan dan **tidak dijalankan lagi**.
Preview tanpa variabel ini otomatis berjalan dengan mesin lokal (offline).

## Pengaman proxy `/api/demo/[...path]`
- **Bukan produksi:** menolak berjalan (503 offline + log server) bila host `DEMO_SUPABASE_URL`
  memuat `unrczmuesfcelqeesrnp` atau sama dengan host `NEXT_PUBLIC_SUPABASE_URL`/`SUPABASE_URL`.
  Wajib `https` (http hanya untuk `127.0.0.1`/`localhost` saat bukan produksi). Sebelum meneruskan,
  proxy membaca tabel penanda `demo_meta` (`[{"is_demo":true}]`, cache 10 menit; gagal → offline).
- **Identitas klien diabaikan:** header `apikey`, `Authorization`, `x-client-info` dari browser
  dibuang. `unit_id` dipaksa ke unit demo (filter baca/ubah dan baris baru). Kolom pelaku
  (`recorded_by`, `reported_by`, `created_by`, `set_by`, `checked_by`, `reviewed_by`) dipaksa ke
  KABUZEN. Kolom yang diisi trigger dibuang (`approved_by/approved_at`, `verified_by/verified_at`;
  saldo `stock_ready/stock_unready/initial_quantity` tidak bisa di-PATCH — saldo hanya berubah lewat mutasi).
- **Daftar izin tabel:** baca saja — `profiles`, `daily_watch_assignments`, `checklist_runs`,
  `checklist_responses`, `checklist_items`, `checklists`; baca + simpan — `personnel`,
  `inventory_items`, `stock_movements` (tanpa PATCH), `maintenance_assets`, `maintenance_records`,
  `activity_logs`, `phst_daily_orders`, `phst_checklist_items`, `sea_watch_rotations` (tanpa PATCH),
  `daily_watch_reports`; `phst_commander_reviews` hanya GET/HEAD/POST (Randu final);
  `archive_documents` GET/HEAD/POST + DELETE satu `id` (lihat "Pusat Arsip" di bawah).
  Versi 2.1.5 (lihat bagian "Versi 2.1.5" di bawah): `readiness_reports`, `night_orders` GET/HEAD/POST/PATCH/DELETE;
  `crew_notices`, `tide_entries` GET/HEAD/POST/DELETE; `night_order_acks` GET/HEAD/POST; `vessel_sensor_readings` hanya
  GET/HEAD (selalu kosong). Versi 2.1.7: `command_board` (Papan Komando) hanya GET/HEAD/PATCH — tanpa POST/DELETE
  (lihat "Versi 2.1.7" di bawah).
  Ditolak (404): `vessel_gps_positions`, `audit_logs`, `units`, `departments`, `demo_meta`, `resupply_plans`,
  `resupply_plan_items`, `liferafts` (dihapus di Versi 2.1.6) dan tabel lain.
- **RPC:** `personnel_directory` (baca), `admin_update_account`, `report_maintenance_fault`
  (argumen harus sesuai tanda tangan). `demo_reset`, `demo_ensure_today`, `demo_ensure_v215`,
  `demo_reset_v215`, `ingest_vessel_gps`/`ingest_vessel_sensor` dan RPC lain tidak bisa dipanggil dari browser.
- **Edge function diemulasikan:** `admin-invite-user` → RPC `demo_invite_user` (tanpa email
  undangan; email tidak disimpan), `admin-manage-user` → RPC `demo_manage_user`. Selalu HTTP 200
  dengan `{success, result?, error?, message?}` agar pesan galat tampil di Administrasi
  (fungsi asli menjawab 4xx).
- **Aturan query:** hanya filter `eq neq gt gte lt lte is in like` (dengan `not.`), `select` tanpa
  embed/alias/cast, `order`, `limit` 1–2000, `on_conflict` hanya kunci upsert tabel
  (`unit_id,activity_date`, `daily_order_id,sequence_no`, `unit_id,duty_date,watch_code`).
  `or`, `and`, `offset` ditolak. **PATCH wajib `id=eq.<uuid>`** (400), kecuali `command_board` (satu baris per unit;
  boleh hanya filter unit, yang selalu dipaksa ke unit demo). **DELETE wajib tepat satu
  `id=eq.<uuid>`** dan hanya untuk `archive_documents` (filter lain 400) serta tabel 2.1.5 yang mengizinkan hapus;
  tabel 2.1.5 hanya boleh menambah filter `eq` yang dikirim UI (`status=eq.<kode>` pada laporan kesiapan dan
  Perintah Malam). Tabel lain 405.
- **Body ≤ 64 KB** (413), setiap string ≤ 10.000 karakter, jumlah baris per simpan dibatasi per
  tabel (mis. `activity_logs` 1000). Klien memecah insert massal (impor PHST) menjadi beberapa
  POST ≤ 56 KB secara otomatis.
- **Penyimpanan hanya dari halaman yang sama** (`Sec-Fetch-Site: same-origin` atau `Origin` = host),
  selain itu 403. **Batas laju per IP** (best effort per instance): baca 600/menit, simpan 120/5 menit
  → 429 "Terlalu banyak permintaan…". Disarankan juga aturan rate-limit **Vercel WAF** untuk
  `/api/demo/` (tindakan pemilik).
- **Hari ini selalu ada:** sebelum permintaan ke tabel `phst_*`, proxy memanggil
  `demo_ensure_today()` paling sering sekali per 10 menit per instance (logbook PHST hari ini WIB +
  12 butir Bagian C + log A/B/C/D/F bila belum ada). Sebelum **baca** tabel 2.1.5 (kecuali sensor) dan `command_board`,
  proxy memanggil `demo_ensure_v215()` dengan batas yang sama (404 = `v215.sql` belum dipasang, tidak diulang lebih
  sering dari 10 menit).
- Jawaban: status, body, `content-type`, `content-range` (hitungan HEAD) dan `preference-applied`
  diteruskan; selalu `cache-control: no-store`. Upstream tidak merespons: baca → 503 offline (klien
  beralih ke lokal); simpan → 504 "Server demo tidak merespons. Periksa kembali apakah data tersimpan…"
  (tidak diulang lokal karena mungkin sudah tersimpan).
- `GET /api/demo/health` → `{ok:true, writes}` atau 503 offline (untuk pemeriksaan operasional).

## Pusat Arsip (dokumen kapal) di demo
Versi 2.1.4. Pengunjung dapat mengunggah, membuka, mengunduh dan menghapus dokumen di Pusat Arsip
(tab "Dokumen"). Semua data dan file demo bersifat fiktif dan terbuka untuk semua pengunjung.

- **Batas unggahan pengunjung:** maks. **4 MB** per file (batas body Vercel 4,5 MB); hanya **PDF,
  Word (doc/docx), Excel (xls/xlsx), JPG, PNG**. Server memeriksa MIME **dan** ekstensi **dan** magic
  bytes (`%PDF-`, `\x89PNG`, `FFD8FF`, ZIP `PK\x03\x04` untuk docx/xlsx, OLE2 `D0CF11E0` untuk
  doc/xls). Path wajib `<unit demo>/<uuid>/<nama aman>`; `x-upsert: true` (timpa) ditolak.
  **20 unggahan per IP per jam**; **maks. 300 file pengunjung** dan total 750 MB di bucket demo.
- **Terhapus otomatis setelah 24 jam:** baris pengunjung selalu `is_seed = false` dan
  `expires_at = sekarang + 24 jam` (dipaksa proxy **dan** trigger database). Baris kedaluwarsa tidak
  tampil; proxy membersihkan file kedaluwarsa dan file yatim > 24 jam paling sering sekali per 10 menit
  per instance (file Storage dulu, lalu barisnya) lewat `demo_archive_expired()`.
- **Dokumen contoh (7, fiktif):** `src/public/demo-docs/*.pdf` (PDF 1.4 kecil, teks saja, bertanda
  "DOKUMEN DEMO — FIKTIF"), dibuat oleh `node supabase/demo/gen-demo-docs.mjs` (deterministik; juga
  menulis blok seed di `supabase/demo/archive.sql` dan `DEMO_ARCHIVE_SEED` di `src/app/demo/dataset.ts`).
  `storage_path = 'static:/demo-docs/<nama>.pdf'`, `is_seed = true`, tidak kedaluwarsa, **tidak dapat
  dihapus** ("Dokumen contoh tidak dapat dihapus di demo."; proxy, mesin offline dan trigger database).
- **Hapus:** di demo akun KABUZEN dianggap DEPLOG hanya untuk unggahan pengunjung (departemen tersimpan
  tidak diubah). Proxy menolak dokumen contoh, meneruskan `DELETE archive_documents?id=eq.<uuid>`, lalu
  ikut menghapus filenya (upaya terbaik; `remove()` klien sesudahnya tetap sukses). `remove()` langsung
  hanya berlaku untuk file yang **tidak** lagi terdaftar di arsip (mis. file yatim setelah simpan baris gagal).
- **Storage yang diemulasikan (hanya bucket `arsip-kapal`; bucket lain → "Dokumen tidak tersedia di demo."):**
  `POST /storage/v1/object/arsip-kapal/<path>` → `{Key, Id}`; `DELETE /storage/v1/object/arsip-kapal`
  `{prefixes}` → daftar objek terhapus; `POST /storage/v1/object/sign/arsip-kapal/<path>` →
  `{signedURL: "/api/demo/file/<token>?v=1"}` (hanya untuk file yang terdaftar dan belum kedaluwarsa).
  Unggah/hapus/tanda tangan hanya dari halaman yang sama dan ikut mode baca-saja.
- **Tautan file:** token HMAC-SHA256 (kunci turunan dari kunci service demo; tidak pernah dikirim ke
  browser) berisi path + kedaluwarsa **60 detik**. `GET /api/demo/file/<token>` mengalirkan file dari
  bucket demo dengan `Content-Type` dari daftar izin (bukan dari Storage), `X-Content-Type-Options: nosniff`,
  `Content-Security-Policy: sandbox; default-src 'none'`, `Cache-Control: private, no-store`,
  `Content-Disposition` inline hanya untuk PDF/JPG/PNG (Word/Excel dan `?download=` → attachment, nama
  file RFC 5987, ekstensi selalu sesuai isi). Token diubah → 403; kedaluwarsa → 410.
- **Klien:** storage-js menyusun `signedUrl` dari URL Supabase palsu klien demo
  (`https://demo.supabase.co/storage/v1` + `signedURL`). UI demo memanggil
  `resolveDemoFileUrl(signedUrl)` (`src/app/demo/data.ts`) yang memetakannya ke `/api/demo/file/…` di
  origin aplikasi (offline: object URL Blob; dokumen contoh: `/demo-docs/<nama>.pdf`).
- **Database demo:** `supabase/demo/archive.sql` (dijalankan setelah `schema.sql`, `functions.sql`,
  `seed.sql`; idempoten, dengan blok penjaga produksi): tabel `archive_documents` (kolom produksi +
  `is_seed`, `expires_at`; tanpa foreign key agar `demo_reset()` tetap jalan), RLS aktif tanpa policy,
  hak hanya `service_role` (select/insert/delete), trigger siapkan baris (file harus sudah ada di Storage;
  ukuran dan MIME diambil dari Storage), tolak hapus contoh lewat API, batas 300 baris pengunjung, audit;
  bucket privat `arsip-kapal` (4 MB, 7 MIME); RPC `demo_archive_usage()` dan `demo_archive_expired(p_limit)`
  khusus `service_role`. `demo_reset()` tidak menyentuh tabel arsip.
- **Offline:** mesin lokal menyimpan file sebagai Blob di memori tab (batas dan pesan sama, 24 jam,
  dokumen contoh dari `DEMO_ARCHIVE_SEED`); hilang saat halaman dimuat ulang.

## Personel (Versi 2.1.4) dan data Komandan (Versi 2.1.6: tidak dikunci)
- **Personel di demo:** KABUZEN (admin) dapat menambah personel dan mengubah semua kolom data (Nama, Pangkat, NRP,
  Jabatan, Departemen, Periode, TMT pangkat, TMT masuk, tempat/tanggal lahir, pendidikan umum/militer/kejuruan,
  keterangan). Proxy dan mesin offline meneruskan semua kolom itu; `id` selalu dibuang, `unit_id` dipaksa unit demo
  (POST) atau dibuang (PATCH). PATCH wajib `id=eq.<uuid>`. Personel tidak dapat dihapus (proxy: `personnel` hanya
  GHPU → DELETE 405; mesin offline sama). Daftar selalu urut pangkat tertinggi di atas (`src/app/rankOrder.ts`).
- **Baris Komandan KRI (pangkat, nama dan jabatan asli dari pemilik; NRP kosong) TIDAK dikunci lagi** sejak Versi
  2.1.6 (keputusan pemilik 30 Nov 2026): baris itu memakai tombol Ubah seperti baris lain dan dapat diubah di UI
  (`PersonnelEditor.tsx`), proxy (`route.ts`), mesin offline (`demo/data.ts`) dan database demo. Aturan bersama
  `demoPersonnelFilterHitsKomandan`/`DEMO_KOMANDAN_LOCK_MSG` dan pil "Data asli · terkunci di demo" dihapus;
  `supabase/demo/v216.sql` menghapus trigger `demo_lock_komandan_personnel` dan fungsinya (`komandan-lock.sql`, Versi
  2.1.4, tetap di repo sebagai riwayat dan tidak dijalankan lagi). `select public.demo_reset();` memulihkan data asli
  Komandan dari `src/app/demo/dataset.ts` (`KOMANDAN_NAME`, `KOMANDAN_RANK`).
- **NRP fiktif tanpa "DEMO-" (Versi 2.1.6):** NRP awak fiktif berupa angka biasa (`nrpOf` di `dataset.ts`, mis. indeks 1
  → `10413`) di mesin offline, `seed.sql` (dibuat ulang oleh `gen-seed.ts`) dan baris database demo yang sudah ada
  (`v216.sql` menulis ulang `'DEMO-<angka>'` → `'<angka>'` di setiap kolom NRP: `personnel.nrp`,
  `phst_daily_orders.duty_officer_nrp`, `daily_watch_assignments.old_watch_nrp/new_watch_nrp`,
  `private.demo_duty_roster.duty_officer_nrp` dan kunci `*nrp` di `daily_watch_reports.report_data`). Nomor lot
  `DEMO-LOT-…`, kode unit `DEMO-644` dan nomor dokumen contoh tidak berubah.
- **Uji:** `node --experimental-strip-types supabase/demo/test-personnel.mjs` (dataset, proxy dengan upstream tiruan,
  mesin offline; tanpa jaringan luar).

## Versi 2.1.5 di demo: Laporan Kesiapan, Perintah Malam, Pengumuman, Pasang Surut & Arus
Semua alur baru dapat dicoba oleh KABUZEN (admin) di demo, langkah demi langkah, termasuk langkah yang di produksi
milik Kepala Departemen atau Komandan. Seluruh isi contoh **fiktif** dan bertanda "(demo)"; akun pelaku contoh adalah
akun demo yang sudah ada (Komandan = data asli dari pemilik, tidak diubah).
**Versi 2.1.6:** Rencana Bekal Ulang dan Rakit Penolong dihapus dari aplikasi (keputusan pemilik: tidak dipakai lagi);
tabelnya (`resupply_plans`, `resupply_plan_items`, `liferafts`) dihapus juga dari database demo oleh `v216.sql`, dan
tidak lagi ada di daftar izin proxy, mesin offline maupun isi contoh.

- **Aturan bersama:** `DEMO_V215_SPECS` di `src/app/demo/dataset.ts` dipakai proxy dan mesin offline (metode per
  tabel, kolom pelaku yang dipaksa KABUZEN, kolom yang diisi trigger dan dibuang dari body, filter tambahan DELETE,
  batas baris per simpan: pasang surut maks. 200, lainnya 1).
  - Dipaksa KABUZEN: `created_by` (laporan, Perintah Malam, pasang surut), `user_id` (tanda baca),
    `posted_by` (pengumuman), `issued_by` bila dikirim.
  - Dibuang: nama pelaku (`*_name`), `created_at`/`updated_at`, `snapshot`, `submitted_*`, `acknowledged_*`,
    `issued_at`, `user_name`, `acknowledged_at`, `is_seed`. `unit_id` selalu unit demo.
- **Alur (trigger database demo = mesin offline; kode galat dan pesan sama dengan migrasi produksi):**
  - Laporan Kesiapan: draf → "Ajukan ke Komandan" (snapshot kerusakan terbuka + stok di bawah minimum, kelas V
    tidak disalin) → "Diketahui Komandan" (+ catatan) → final. Laporan baru wajib draf; satu laporan per tanggal,
    departemen dan divisi (tanpa beda huruf). Laporan yang diajukan tidak dapat diubah atau dihapus, tetapi dapat
    **"Tarik kembali"** ke draf selama belum Diketahui Komandan (keputusan pemilik 30 Nov 2026): PATCH
    `{status:'draft'}` dengan `id`, `unit_id` dan `status=eq.diajukan`; submitted_* dan snapshot dikosongkan (snapshot
    dihitung ulang saat diajukan lagi); isi laporan tidak boleh berubah dalam PATCH yang sama (42501 "Saat menarik
    kembali laporan, isi laporan tidak dapat diubah sekaligus."); setelah Diketahui tetap final (filter status → 0 baris).
    Di produksi hanya Admin atau Kepala Departemen laporan itu; di demo pelaku lewat API selalu KABUZEN (admin), jadi
    pengunjung dapat mencobanya, termasuk pada laporan contoh. Aturan peran yang sama ada di trigger demo dan mesin
    offline (diuji dengan peran tiruan, lihat Pemeriksaan).
  - **Struktur organisasi (keputusan pemilik 30 Nov 2026, `src/app/orgDivisions.ts`):** tetap 4 departemen; divisi
    OPS → Senbah, Navkom · SIN → MPK, MB · LOG → Minlog · EKA → tanpa divisi (hanya tingkat departemen). `division`
    null = tingkat departemen; selain itu harus pasangan yang sah (CHECK `readiness_reports_division_check` di
    `v215.sql`, sama dengan migrasi produksi). Ejaan huruf disamakan dulu (`'navkom'` → `Navkom`); nilai lain ditolak
    23514 "Divisi tidak sesuai struktur organisasi departemen." (trigger demo = mesin offline). Hanya singkatan resmi,
    tanpa kepanjangan karangan. Tidak terkait divisi jaga A/B/C.
  - Perintah Malam: draf → terbit (final); draf dapat dihapus; "Sudah dibaca" sekali per akun, hanya untuk yang terbit.
  - Pengumuman: buat (batas tayang harus di masa depan) dan hapus; tidak ada ubah.
  - Pasang Surut & Arus: tambah/hapus, tidak ada ubah.
  - **Data contoh tidak dapat dihapus** ("Data contoh tidak dapat dihapus di demo.") untuk laporan, Perintah Malam,
    pengumuman dan pasang surut; tetapi alurnya tetap bisa dicoba (mis. menandai laporan contoh Diketahui Komandan).
- **Isi contoh (`public.demo_ensure_v215()` = `buildDemoV215Dataset()` offline, teks identik):** laporan kesiapan
  tingkat departemen OPS/SIN/EKA/LOG kemarin dan hari ini (campuran draf, diajukan, diketahui), ditambah laporan
  divisi FIKTIF hari ini agar rantai divisi → departemen → Komandan terlihat: OPS Senbah (diajukan) + Navkom (draf),
  SIN MPK (diajukan) + MB (draf), LOG Minlog (diajukan), masing-masing bertanda "(demo)" — 5 laporan menunggu
  Komandan, sehingga tombol "Tarik kembali" langsung terlihat; satu Perintah Malam terbit hari ini +
  tanda baca 3 awak, 3 pengumuman (1 penting), pasang surut & arus hari ini dan besok (5 baris per
  hari, `source_ref` "Tabel contoh (demo) — bukan data pasang surut resmi"). Versi 2.1.6: tanpa draf Rencana Bekal
  Ulang dan tanpa rakit contoh (`demo_ensure_v215()` dan `demo_reset_v215()` diganti oleh `v216.sql`). Laporan,
  Perintah Malam dan pasang surut dibuat ulang tiap hari bila belum ada; baris contoh harian > 30 hari dipangkas.
- **Sensor onboard:** `vessel_sensor_readings` ada di database demo tetapi **selalu kosong** dan hanya bisa dibaca;
  fungsi ingest tidak dibuat di demo dan proxy menolak POST/PATCH/DELETE (405). Haluan gyro, Kedalaman dan Cuaca di
  demo berasal dari **simulasi kalimat NMEA di memori** (`src/app/nmeaSim.ts`, `$HEHDT`/`$SDDPT`/`$SDDBT`/`$WIMDA`/
  `$WIMWV`, diurai oleh parser ingest yang sama), berlabel "SIMULASI NMEA", berjalan karena simulasi navigasi demo
  otomatis aktif, dan **tidak pernah disimpan** (tidak ke `/api/gps`, tidak ke tabel sensor demo maupun produksi).
  Lihat `docs/ALNAV-DMS-SENSOR-INGEST.md`. Bila `v215.sql` belum dipasang, tabel sensor tidak ada (404); data sensor
  nyata tetap "—".
- **Database demo:** `supabase/demo/v215.sql` (setelah `schema.sql`, `functions.sql`, `seed.sql`; idempoten, dengan
  blok penjaga produksi; menolak berjalan bila ada `ingest_vessel_gps`/`ingest_vessel_sensor`/`vessel_gps_ingest_config`).
  Tabel dengan kolom/CHECK/indeks unik produksi + `is_seed`, **tanpa foreign key ke units/profiles/inventory_items**
  (agar `demo_reset()` tetap jalan), RLS aktif tanpa policy, hak hanya `service_role` sesuai alur (sensor: select
  saja), trigger alur + audit (`write_audit_log`), batas 2000 baris per tabel. `demo_ensure_v215()` hanya untuk
  `service_role`; `demo_reset_v215()` hanya dari SQL editor. Wajib diikuti `v216.sql` (juga setiap kali `v215.sql`
  dijalankan ulang), yang menghapus tabel Rencana Bekal Ulang/Rakit Penolong beserta fungsi khususnya.
- **Offline:** mesin lokal mendukung semua tabel di atas (filter, urutan, HEAD count, trigger alur termasuk divisi dan
  "Tarik kembali", perlindungan data contoh); perubahan hilang saat halaman dimuat ulang.
- **Kunci Komandan:** `v215.sql` tidak membuat kunci dan hanya memeriksanya di akhir; sejak 2.1.6 kunci sengaja dihapus
  (`v216.sql`), jadi WARNING "Kunci data Komandan belum terpasang …" saat `v215.sql` dijalankan ulang wajar dan boleh
  diabaikan (lalu jalankan `v216.sql` lagi).

## Versi 2.1.6 di demo (keputusan pemilik 30 Nov 2026)
- **Kunci Komandan dilepas:** lihat "Personel" di atas (UI, proxy, mesin offline, database demo).
- **NRP tanpa "DEMO-":** lihat "Personel" di atas.
- **Rencana Bekal Ulang dan Rakit Penolong dihapus** dari aplikasi, proxy (daftar izin `DEMO_V215_SPECS`), mesin offline
  dan isi contoh; tabel demo `resupply_plan_items`, `resupply_plans`, `liferafts` dihapus (tanpa CASCADE, setelah
  memastikan tidak ada fungsi lain yang merujuknya) beserta fungsi khususnya `private.guard_resupply_plan()`,
  `guard_resupply_plan_item()`, `prepare_liferaft()`, `can_manage_resupply(text)`. Tabel 2.1.5 lain dan helper bersama
  tetap. Permintaan ke tabel yang dihapus dijawab 404/PGRST205 tanpa diteruskan.
- **Contoh Laporan Kesiapan tanpa "rencana bekal ulang":** dua ringkasan contoh diganti (dataset offline dan
  `demo_ensure_v215()` di `v216.sql`): DEPLOG hari ini "Dua awak logistik sedang cuti. Pengisian ulang HSD sedang
  dijadwalkan. (demo)" dan Divisi Minlog "… beberapa barang menunggu pengadaan. (demo)". `v216.sql` juga mengganti teks
  itu pada baris contoh (`is_seed`) yang sudah ada (trigger `readiness_reports` dimatikan sementara di blok yang sama,
  tanpa audit/`updated_at` baru); baris pengunjung tidak disentuh.
- **Database demo:** `supabase/demo/v216.sql` (dijaga: menolak database yang tampak produksi, tanpa `demo_meta`, tanpa
  `v215.sql`, atau dengan unit selain unit demo; idempoten). Urutan pembaruan database demo yang sudah berjalan:
  `seed.sql` 2.1.6 (per BAGIAN; hanya templat dan `private.demo_seed_*()` yang diganti) → `v216.sql`, sebaiknya setelah
  aplikasi 2.1.6 aktif. Lihat `supabase/demo/README.md`.

## Versi 2.1.7 di demo (keputusan pemilik 30 Nov 2026)
- **Status Kesiapan Kapal = SIAP** ("simulasikan bahwa status kapal adalah SIAP"): kartu Dasbor menampilkan tingkat
  terburuk laporan kesiapan hari ini yang sudah Diketahui Komandan (logika tidak berubah). Isi contoh diubah sehingga
  laporan contoh hari ini yang **diajukan atau Diketahui Komandan semuanya `siap`** pada ketiga aspek (kartu SIAP dan ubin
  "Kesiapan Kapal · Hari ini: Siap" sejalan); draf hari ini boleh `siap_terbatas` (rantai divisi → departemen → Komandan
  tetap terlihat: 4 diajukan hari ini + 1 kemarin menunggu Komandan), tidak ada `tidak_siap`. Ringkasan dan Catatan
  Komandan SIN hari ini diganti (teks lama menyatakan Mesin utama 2 tidak dapat dioperasikan). Teks identik di
  `READINESS_DEFS` (`dataset.ts`, mesin offline) dan `demo_ensure_v215()` (`v217.sql`). `v217.sql` juga menulis ulang baris
  contoh hari ini yang masih berisi teks/tingkat lama (tanpa audit/`updated_at` baru); laporan final buatan/ubahan
  pengunjung tidak diubah (WARNING saat penerapan bila masih ada yang tidak `siap`). Laporan hari sebelumnya tetap.
- **Papan Komando** (`command_board`, satu baris per unit; migrasi produksi `20261130150000_v217_command_board.sql`, demo
  `supabase/demo/v217.sql`): baris "OPERASI : <nama operasi>" / "BINPANG" (tepat satu menyala; pengaturan manual
  Komandan/Admin, tidak diturunkan dari kondisi kapal) dan **Perintah Khusus** (perintah tambahan Komandan, bukan per
  departemen, berlaku sampai diubah). Isi contoh: OPERASI **"Laskar Sakti-26"** (nama dari pemilik) dan Perintah Khusus
  fiktif bertanda "(demo)", diatur akun Komandan demo kemarin 08.00/08.30 WIB.
  - Proxy dan mesin offline (aturan bersama `DEMO_V217_SPECS`): **GET/HEAD dan PATCH saja**; POST, upsert dan DELETE
    405 tanpa diteruskan. Body PATCH hanya `operation_mode`, `operation_name`, `special_order`; `id`, `unit_id` dan kolom
    yang diisi trigger (`mode_updated_*`, `special_order_updated_*`, `created_at`, `updated_at`) dibuang; kolom lain 400
    `Kolom "<nama>" tidak dapat diubah di demo.` Unit selalu unit demo; PATCH boleh dengan `id=eq.<uuid>` atau hanya unit.
  - Trigger `guard_command_board` (database demo = mesin offline = produksi; SQLSTATE dan pesan sama): pelaku KABUZEN
    (admin) sehingga pengunjung dapat mencoba "Ubah"; status `operasi`/`binpang` (huruf disamakan; lainnya 23514 "Pilih
    status OPERASI atau BINPANG."); nama operasi dirapikan, 1–120, wajib bila OPERASI (23514 "Nama operasi wajib diisi
    bila status OPERASI."), dibiarkan saat BINPANG agar baris OPERASI yang redup tetap menyebut operasi terakhir;
    Perintah Khusus dipangkas, kosong → null ("Belum ada perintah khusus."), maks. 4000; `*_by/_name/_at` hanya berganti
    bila bagiannya berubah.
  - Database demo: tanpa FK ke `units`/`profiles` (CHECK unit demo), RLS aktif tanpa policy, hak hanya `service_role`
    SELECT + UPDATE, audit `write_audit_log`. `demo_ensure_v215()` membuat baris papan bila belum ada (ubahan pengunjung
    tidak ditimpa); `demo_reset_v215()` (hanya SQL editor) mengembalikannya ke contoh awal; `demo_reset()` tidak
    menyentuhnya.
  - Sebelum `v217.sql` diterapkan: proxy menjawab 404/PGRST205 dan Dasbor menampilkan "—" tanpa tombol "Ubah".
- **Cuaca** di Dasbor berasal dari BMKG lewat `/api/weather` (bukan proxy demo; lihat `docs/ALNAV-DMS-WEATHER.md`).

## Mode offline (mesin lokal)
- Pemicu: jawaban proxy dengan header `x-alnav-demo: offline` (server tidak meneruskan, jadi aman
  dijawab lokal — baca maupun simpan) atau kegagalan jaringan pada baca. Keputusan diambil di
  `demoFetch` sebelum postgrest-js sempat mencoba ulang 503 (tanpa jeda ±7 detik).
- Tab tetap offline sampai halaman dimuat ulang. Mesin lokal dibangun dari
  `buildDemoDataset(Date.now())` (id sama dengan seed database demo) dan meniru PostgREST serta
  trigger/RPC database demo: saldo stok (BBM/Air Tawar wajib `not_applicable` + kapasitas, lainnya
  `ready`/`unready`), CHECK keperluan mutasi, Komandan Randu (hanya hari yang lengkap, final) dan
  kunci ceklis setelah Randu, `report_maintenance_fault` (menyimpan laporan + menaikkan kondisi aset,
  tidak pernah menurunkan), persetujuan laporan jaga, `admin_update_account`, `personnel_directory`,
  emulasi undang/hapus/pulihkan akun, dan alur Versi 2.1.5 (lihat di atas). Perubahan hanya ada di tab itu dan
  hilang saat dimuat ulang.
- Spanduk (dirender `page.tsx` sesuai `getDemoStatus()`):
  - online: "Data demo — jangan masukkan data asli."
  - offline: "Demo offline — perubahan hanya tersimpan sementara di browser ini."

## Posisi kapal
Satu-satunya nilai nyata: `GET /api/demo-position` (produksi, hanya-baca, posisi terakhir saja:
waktu, lintang/bujur, SOG, COG, sumber, akurasi). `vessel_gps_positions` selalu dijawab lokal di
browser, tidak pernah lewat proxy dan tidak ada di database demo; simulasi navigasi (berlabel DEMO)
tidak pernah disimpan sebagai telemetri. Tanpa posisi nyata, demo memakai posisi cadangan bersumber
`demo_fallback`. Posisi diambil paling sering sekali per ~55 detik (poll Telemetri 60 detik selalu
mendapat data baru); pembacaan yang datang bersamaan (intro, hitungan Dashboard, Telemetri, 3D) menunggu
permintaan yang sama (batas waktu 4 detik), sehingga layar pertama langsung memakai posisi nyata bila ada.

## Reset data demo
Tidak ada tombol reset publik. Pemilik menjalankan `select public.demo_reset();` dari SQL editor
proyek demo (fungsi ini ditolak untuk peran API, termasuk proxy). Lihat `supabase/demo/README.md`.
`demo_reset()` tidak menyentuh tabel 2.1.5 maupun Papan Komando; untuk mengembalikannya ke contoh awal jalankan juga
`select public.demo_reset_v215();` (juga hanya dari SQL editor; sejak `v217.sql` termasuk Papan Komando).

## Dinonaktifkan di demo
Master GPS "Aktifkan" (tanpa sesi asli), auto-logout idle, bucket Storage selain `arsip-kapal`
(dokumen Pusat Arsip tersedia dengan batas di atas). Tombol keluar menjadi
"masuk ke aplikasi asli".

## Batasan yang diketahui
- Pembatas laju dalam memori per instance Vercel (best effort); gunakan aturan WAF untuk batas global.
- Insert massal yang dipecah klien tidak atomik antar-potongan; bila potongan berikutnya gagal,
  potongan sebelumnya tetap tersimpan (galat ditampilkan, tidak diulang lokal).
- Data bersama dapat diubah pengunjung lain; batas 5000 baris per tabel di database demo (2000 untuk tabel 2.1.5);
  reset hanya oleh pemilik.
- 2.1.5: langkah pada data contoh (Diketahui Komandan, terbitkan, Tarik kembali) berlaku untuk semua
  pengunjung (data bersama); laporan kesiapan dan Perintah Malam contoh baru muncul lagi keesokan harinya.
- 2.1.6: data personel Komandan dapat diubah pengunjung mana pun (data bersama) sampai pemilik menjalankan
  `select public.demo_reset();`.
- 2.1.7: Papan Komando (status OPERASI/BINPANG, nama operasi, Perintah Khusus) dapat diubah pengunjung mana pun (data
  bersama) dan tetap begitu sampai pemilik menjalankan `select public.demo_reset_v215();`. Status Kesiapan Kapal hari ini
  bisa menjadi bukan SIAP bila pengunjung menandai laporan yang tidak `siap` sebagai Diketahui Komandan (data bersama);
  contoh hari berikutnya kembali SIAP.
- Emulasi edge function menjawab 200 + `success:false` untuk galat validasi (fungsi asli: 4xx).
- Arsip: batas 20 unggahan/jam per IP dan pembersihan 10 menit berlaku per instance (best effort);
  batas 300 file dicek sebelum unggah (balapan dapat sedikit melampauinya; trigger database tetap
  membatasi 300 baris). Header file tambahan dari `next.config.ts` (`source: "/:path*"`) berlaku lebih dulu:
  Next.js tidak menimpa header yang sudah ada, jadi `Content-Security-Policy` sandbox dari route hanya
  berlaku bila `next.config.ts` menambahkan aturan khusus `/api/demo/file/:path*` (lihat catatan rilis).

## Pemeriksaan
- Proxy: uji izin/tolak dengan upstream tiruan (GET/HEAD/POST/PATCH diteruskan dengan kunci service
  dan tanpa header auth klien; tabel/RPC di luar daftar 404 — termasuk nama bawaan objek JavaScript
  seperti `__proto__`, `constructor`, `toString` (galat tak terduga → 500 JSON singkat tanpa stack
  trace); PATCH tanpa `id=eq` 400; DELETE 405;
  body > 64 KB 413; laju 429; env kosong / host produksi / tanpa `demo_meta` → 503 offline;
  `DEMO_WRITES_ENABLED=false` → 403; `content-range` diteruskan).
- Klien: semua bentuk panggilan supabase-js aplikasi lolos validasi proxy; mode offline diuji lewat
  `?demo=local`.
- Personel (2.1.6): `node --experimental-strip-types supabase/demo/test-personnel.mjs` (52 uji: aturan kunci sudah
  tidak ada di dataset; Komandan tanpa NRP dan NRP fiktif lain angka biasa di seluruh dataset; PATCH Komandan
  diteruskan proxy dengan semua kolom dan tersimpan di mesin offline; PATCH tanpa id dan DELETE personel tetap
  ditolak; tabel Rencana Bekal Ulang/Rakit Penolong dijawab PGRST205 di proxy dan mesin offline;
  `PersonnelEditor.tsx` tanpa teks kunci).
- `v216.sql` (2.1.6) diuji pada PostgreSQL 16 lokal sekali pakai dengan tiruan skema Supabase: (a) jalur pembaruan
  nyata — `schema` → `functions` → `seed.sql` 2.1.5 (NRP `DEMO-…`) → `archive` → `komandan-lock` → `v215` + data
  pengunjung tiruan → `v216.sql`: 69 nilai NRP ditulis ulang (personel 39, order PHST 7, serah terima jaga 7 + 7,
  laporan jaga 6 termasuk 5 yang sudah disetujui, templat jadwal 3), `DEMO-UJI-1`/`12345`/`DEMO-LOT-…`/`DEMO-644`
  tidak berubah, isi semua tabel lain identik (md5 sebelum/sesudah, termasuk `updated_at`), katalog hanya berkurang
  objek yang dihapus (trigger lain tetap aktif, hak tetap), WARNING seed lama muncul; lalu `seed.sql` 2.1.6 +
  `v216.sql` kedua kali tanpa WARNING, `demo_reset()`/`demo_reset_v215()`/`demo_ensure_today()`/`demo_ensure_v215()`
  jalan tanpa NRP `DEMO-…`; (b) instalasi baru dengan `seed.sql` 2.1.6, `v216.sql` dua kali; (c) penjaga: database
  tampak produksi, unit lain, tanpa `v215.sql` ditolak; fungsi lain yang masih merujuk `liferafts` → tidak ada yang
  dihapus. Komandan dapat diubah (UPDATE berhasil) setelah `v216.sql`; pemangkasan contoh > 30 hari tetap jalan.
  Integrasi (2.1.6, PostgreSQL 16 lokal sekali pakai, sudah dihapus): `schema` → `functions` → `seed.sql` 2.1.5 →
  `archive` → `komandan-lock` → `v215` → `v216.sql`: 2 ringkasan contoh Laporan Kesiapan diganti (id, `updated_at` dan
  `snapshot` tetap; 11 baris lain identik md5; trigger `readiness_reports` tetap aktif), jalan kedua tanpa perubahan;
  `seed.sql` 2.1.6 + `v216.sql` + `demo_reset()` + `demo_reset_v215()` → 13 laporan contoh, 0 menyebut
  "rencana bekal ulang", 0 NRP `DEMO-…`.
- Versi 2.1.7: `node --experimental-strip-types supabase/demo/test-command-board.mjs` (89 uji: laporan hari ini SIAP dan
  teks/tingkat identik dengan `v217.sql`, papan contoh, pesan trigger sama dengan migrasi produksi, daftar izin proxy
  dengan upstream tiruan — unit dipaksa, kolom PATCH terbatas, POST/DELETE/upsert 405 tanpa diteruskan, galat trigger dan
  PGRST205 diteruskan — dan mesin offline dengan trigger tiruan). `v217.sql` diuji pada PostgreSQL 16 lokal sekali pakai
  (tiruan peran Supabase; sudah dihapus): `schema` → `functions` → `seed` → `archive` → `v215` → `v216` → `v217.sql` dua
  kali (juga mode satu transaksi seperti `apply_migration`): jalan pertama menulis ulang 5 laporan contoh hari ini
  (ringkasan/catatan SIN, tingkat; id, status, pelaku, waktu, snapshot dan `updated_at` tetap), menambah 1 baris papan +
  1 baris audit, semua tabel lain identik (md5); jalan kedua tanpa perubahan apa pun. Isi SQL = `buildDemoV215Dataset()`/
  `buildDemoV217Dataset()` (224 perbandingan). 47/47 uji izin/tolak `command_board` (service_role baca/ubah; anon dan
  authenticated tanpa hak; INSERT/DELETE/TRUNCATE lewat API ditolak; trigger: Perwira, operator, akun tak dikenal dan admin
  nonaktif 42501, Komandan boleh; validasi 23514 dan batas tepat 120/4000; nilai palsu `*_by/_name/_at`, id, unit_id,
  created_at diabaikan; jalur INSERT trigger, 23505 baris kedua; audit; `demo_ensure_v215()` tidak menimpa ubahan).
  `demo_reset()` (papan tidak tersentuh), `demo_reset_v215()` (13 laporan contoh + papan contoh kembali),
  `demo_ensure_v215()`/`demo_ensure_today()` tetap jalan. Skenario pengunjung: laporan contoh yang ditandai Diketahui oleh
  pengunjung tetap ditulis ulang menjadi `siap` (catatan pengunjung tetap), laporan final ubahan pengunjung tidak diubah
  dan WARNING muncul. Penjaga: database tampak produksi, unit lain, tanpa KABUZEN, tanpa `demo_meta`, tanpa `v215.sql`, dan
  `v215.sql` dijalankan ulang tanpa `v216.sql` → ditolak; urutan `v215` → `v216` → `v217` ulang berhasil (papan tetap).
- Riwayat 2.1.4: `komandan-lock.sql` diuji pada PostgreSQL 16 lokal
  (schema + functions + seed, diterapkan dua kali): ubah/hapus Komandan ditolak 42501 (juga UPDATE massal tanpa
  filter), baris lain dapat diubah semua kolom dan dihapus di tingkat database, insert boleh, flag pemilik hanya
  berlaku di transaksinya, `demo_reset()` dan `demo_ensure_today()` tetap jalan dan kunci tetap aktif sesudahnya;
  penjaga menolak database tanpa `demo_meta` dan database yang tampak seperti produksi.
- Pusat Arsip: `node --experimental-strip-types supabase/demo/test-archive.mjs` (aturan bersama,
  rantai supabase-js → `demoFetch` → proxy → Supabase tiruan lokal, dan mesin offline; tanpa jaringan
  luar). `archive.sql` diuji dua kali pada Postgres 16 lokal dengan tiruan skema Supabase (idempoten,
  trigger, hak, batas 300, `demo_archive_expired`).
- Riwayat 2.1.5 (sebelum Rencana Bekal Ulang/Rakit Penolong dihapus): `v215.sql` diuji pada Postgres 16 lokal sekali
  pakai (urutan README saat itu: `schema.sql` + `functions.sql` +
  `seed.sql` + `archive.sql` + `komandan-lock.sql` + `v215.sql`, kunci dan `v215.sql` diterapkan dua kali) dengan tiruan
  peran Supabase: 203/203 uji izin/tolak sebagai `service_role` + `request.jwt.claims`, `anon`, `authenticated` — alur,
  kunci final, data contoh, hak tabel/fungsi; divisi (pasangan sah, ejaan disamakan, pasangan departemen salah, EKA
  dengan divisi, teks bebas, CHECK tetap berlaku walau trigger dilewati); "Tarik kembali" laporan dan rencana per peran
  (`sub` tiruan: Kadep departemen itu/Admin/Komandan-yang-juga-Kadep/akun DEPLOG untuk rencana diizinkan; Komandan,
  operator bukan Kadep, Kadep lain, viewer, nonaktif, unit lain ditolak; ubah isi bersamaan ditolak; setelah
  Diketahui/Disetujui final; diajukan lagi menghitung ulang snapshot; jejak audit); kunci Komandan (API ditolak, baris
  lain boleh, flag pemilik hanya di transaksinya); `demo_ensure_v215()` idempoten; `demo_reset()` tetap jalan dengan
  kunci aktif dan data Komandan asli; `demo_reset_v215()` (13 laporan contoh, 5 menunggu Komandan). Isi contoh SQL
  dibandingkan dengan `buildDemoV215Dataset()` (teks, divisi, status, pelaku, jam, snapshot, rakit, pasang surut,
  pengumuman, Perintah Malam, baris rencana): identik. Uji lokal mesin offline + proxy + rantai supabase-js (203 uji:
  bentuk panggilan UI termasuk tarik kembali, aturan peran offline dengan peran tiruan, divisi, kunci Komandan,
  pemaksaan kolom, filter DELETE, metode, ensure, penolakan database diteruskan apa adanya) tanpa jaringan luar.
- Setelah database demo terisi dan variabel Vercel dipasang: centang ceklis lalu buka di browser lain
  (tersimpan bersama), Randu hari yang lengkap, laporkan kerusakan (kondisi aset naik), catat mutasi
  (saldo berubah), undang/hapus/pulihkan akun, impor PHST.

## Tidak berubah
RLS, skema dan edge function produksi serta alur login aplikasi asli tidak berubah oleh demo.
