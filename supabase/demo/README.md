# Database demo ALNAV DMS (web demo KABUZEN)

File di folder ini membangun database **demo** bersama untuk web demo (P12). Isinya fiktif; sejak Versi 2.1.9
(pemilik: "jangan diberi tanda demo") teks data contoh tidak lagi bertanda "(demo)" — penanda demo hanya spanduk
"DEMO" aplikasi. **Jangan pernah dijalankan di database produksi.**

| | Proyek Supabase |
|---|---|
| Demo (target folder ini) | `rjuldxmnfljslehxzsom` — "ALNAV DMS" |
| Produksi (DILARANG) | `unrczmuesfcelqeesrnp` |

Setiap file SQL diawali blok penjaga yang berhenti bila menemukan objek khas produksi
(`private.vessel_gps_ingest_config`, `public.ingest_vessel_gps`, `public.admin_set_profile_role`)
atau unit selain unit demo. Folder ini sengaja **tidak** berada di `supabase/migrations/`
(folder itu mencerminkan produksi).

## Isi folder

| File | Fungsi |
|---|---|
| `schema.sql` | Tipe, tabel, CHECK/UNIQUE, FK antartabel dan indeks yang sama dengan produksi; tabel P1 `phst_commander_reviews`; tabel penanda `demo_meta`; templat `private.demo_*`; RLS aktif di semua tabel tanpa policy; hak `anon`/`authenticated` dicabut. Dijalankan sekali pada proyek kosong. |
| `functions.sql` | Helper, trigger bisnis (saldo stok, sinkron kelas stok, identitas Perwira Jaga, persetujuan laporan jaga, audit), trigger P1 (Randu dan kunci ceklis), batas 5000 baris, RPC (`personnel_directory`, `admin_update_account`, `report_maintenance_fault`), fungsi demo (`demo_invite_user`, `demo_manage_user`, `demo_ensure_today`, `demo_reset`) dan hak eksekusi. Dapat dijalankan ulang (hanya `create or replace`). |
| `seed.sql` | **Dibuat otomatis** oleh `gen-seed.ts` dari `src/app/demo/dataset.ts`. Terdiri atas beberapa BAGIAN (masing-masing ≤ ~25 KB, diawali baris `-- >>> BAGIAN k/N`): bagian 1 mengisi templat; bagian 2…N−1 membuat `private.demo_seed_1()` … `demo_seed_<n>()` (INSERT berurutan sesuai foreign key); bagian terakhir membuat pembungkus `private.demo_seed()`, mengisi data hanya bila database masih kosong, dan terakhir menulis baris sentinel `demo_meta`. Jangan diedit manual. |
| `gen-seed.ts` | Generator seed (Node 22+). Memeriksa nama kolom terhadap `schema.sql`, id bagian 3D terhadap `src/app/vessel3d/data.ts`, dan konsistensi saldo stok sebelum menulis `seed.sql`. |
| `verify.sql` | Uji izin/tolak (semua di dalam `BEGIN … ROLLBACK`). |
| `archive.sql` | Pusat Arsip (versi 2.1.4): tabel `archive_documents` (kolom produksi + `is_seed`, `expires_at`; tanpa FK karena `demo_reset()` mengosongkan `units`/`profiles`), RLS aktif tanpa policy, hak hanya `service_role` (select/insert/delete), trigger (file harus ada di `storage.objects`, ukuran/MIME dari penyimpanan, KABUZEN, kedaluwarsa 24 jam, dokumen contoh tidak dapat dihapus, batas 300 baris pengunjung, audit), bucket privat `arsip-kapal` (4 MB, 7 jenis MIME), RPC `demo_archive_usage()`/`demo_archive_expired(p_limit)` dan 7 dokumen contoh (`static:/demo-docs/*.pdf`). Dijaga dan dapat dijalankan ulang. Bagian seed-nya dibuat oleh `gen-demo-docs.mjs`. |
| `komandan-lock.sql` | **DIGANTIKAN sejak Versi 2.1.6 — jangan dijalankan lagi.** Riwayat Versi 2.1.4: kunci data personel Komandan KRI (trigger `demo_lock_komandan_personnel`, BEFORE UPDATE OR DELETE per baris, hanya id `6440d3a0-0001-4000-8000-000000000001`, galat 42501 "Data Komandan (asli) dikunci di demo dan tidak dapat diubah."). Pemilik memutuskan (30 Nov 2026) baris Komandan tidak dikunci lagi; `v216.sql` menghapus trigger dan fungsinya. Bila file ini terlanjur dijalankan, jalankan `v216.sql` lagi. |
| `test-personnel.mjs` | Uji Node personel demo (`node --experimental-strip-types supabase/demo/test-personnel.mjs`), Versi 2.1.6: dataset (aturan kunci Komandan sudah tidak ada, Komandan tanpa NRP, NRP fiktif angka biasa, tabel 2.1.5 tanpa Rencana Bekal Ulang/Rakit Penolong, `PersonnelEditor.tsx` tanpa teks kunci), proxy dengan upstream tiruan (PATCH Komandan diteruskan seperti baris lain dengan semua kolom, `unit_id` dipaksa, PATCH tanpa id/DELETE personel tetap ditolak, tabel yang dihapus dijawab PGRST205 tanpa diteruskan) dan mesin offline (Komandan dapat diubah). |
| `v215.sql` | Versi 2.1.5 (bagian Rencana Bekal Ulang dan Rakit Penolong dihapus lagi oleh `v216.sql`): tabel `readiness_reports`, `night_orders`, `night_order_acks`, `crew_notices`, `resupply_plans`, `resupply_plan_items`, `liferafts`, `tide_entries` (kolom/CHECK/indeks unik sama dengan migrasi produksi `20261130120000`–`20261130120200`, plus `is_seed`; tanpa FK agar `demo_reset()` tetap jalan) dan `vessel_sensor_readings` (kosong, hanya baca). RLS aktif tanpa policy, hak hanya `service_role` sesuai alur. Trigger demo memakai nama fungsi, SQLSTATE dan pesan produksi dengan aktor KABUZEN (admin, boleh semua langkah), kunci setelah langkah akhir, "Tarik kembali" laporan/rencana yang diajukan ke draf selama belum Diketahui/Disetujui (isi tidak boleh berubah bersamaan), divisi tetap per departemen (OPS Senbah/Navkom, SIN MPK/MB, LOG Minlog, EKA tanpa divisi; CHECK `readiness_reports_division_check` + ejaan disamakan, sama dengan `src/app/orgDivisions.ts`), data contoh tidak dapat dihapus, batas 2000 baris per tabel, audit. RPC `demo_ensure_v215()` (service_role; konten fiktif "(demo)" bila belum ada, termasuk laporan divisi hari ini) dan `demo_reset_v215()` (hanya pemilik). Tidak ada fungsi ingest sensor. Tidak membuat ulang kunci Komandan; di akhir hanya memeriksa trigger `demo_lock_komandan_personnel` (WARNING bila belum ada — sejak 2.1.6 WARNING ini wajar dan boleh diabaikan). Dijaga dan dapat dijalankan ulang; **bila dijalankan ulang, jalankan `v216.sql` lalu `v217.sql` lagi sesudahnya** (v215.sql membuat ulang tabel dan fungsi yang dihapus 2.1.6 serta `demo_ensure_v215()`/`demo_reset_v215()` versi lama). |
| `v216.sql` | Versi 2.1.6 (keputusan pemilik 30 Nov 2026): (1) menghapus kunci Komandan (`drop trigger if exists demo_lock_komandan_personnel on public.personnel; drop function if exists private.demo_lock_komandan_personnel();`) sehingga baris Komandan dapat diubah seperti baris lain; (2) menulis ulang NRP fiktif `'DEMO-<angka>'` → `'<angka>'` di setiap kolom NRP yang ditemukan dari katalog (kolom teks bernama `*nrp*` di schema `public`/`private`, mis. `personnel.nrp`, `phst_daily_orders.duty_officer_nrp`, `daily_watch_assignments.old/new_watch_nrp`, `private.demo_duty_roster.duty_officer_nrp`, serta kunci `*nrp` di kolom jsonb seperti `daily_watch_reports.report_data`) — nomor lot `DEMO-LOT-…`, kode unit `DEMO-644` dan teks bebas tidak disentuh; trigger tabel yang terkena dimatikan sementara di dalam satu blok DO lalu dinyalakan kembali (tidak ada audit/`updated_at` baru); (3) menghapus tabel `resupply_plan_items`, `resupply_plans`, `liferafts` (tanpa CASCADE) beserta fungsi khususnya (`private.guard_resupply_plan()`, `guard_resupply_plan_item()`, `prepare_liferaft()`, `can_manage_resupply(text)`), setelah `public.demo_ensure_v215()`/`demo_reset_v215()` diganti versi tanpa tabel itu dan dipastikan tidak ada fungsi lain yang merujuknya. Tabel 2.1.5 lain dan semua helper bersama tetap; (4) dua ringkasan contoh Laporan Kesiapan yang menyebut "rencana bekal ulang" diganti teksnya di `demo_ensure_v215()` dan pada baris contoh `is_seed` yang sudah ada (trigger `readiness_reports` dimatikan sementara di blok yang sama; baris pengunjung tidak disentuh). Diakhiri pemeriksaan (galat bila masih ada kunci, NRP `DEMO-…`, tabel/fungsi yang dihapus, ringkasan contoh yang masih menyebut "rencana bekal ulang") dan WARNING bila seed lama (NRP `DEMO-…`) masih terpasang. Dijaga (menolak database yang tampak produksi atau tanpa `v215.sql`) dan dapat dijalankan ulang; **bila dijalankan ulang, jalankan `v217.sql` lagi sesudahnya** (v216.sql memasang `demo_ensure_v215()`/`demo_reset_v215()` versi 2.1.6). |
| `v217.sql` | Versi 2.1.7 (keputusan pemilik 30 Nov 2026): (1) **Papan Komando** — tabel `public.command_board` (satu baris per unit) dengan kolom, CHECK dan perilaku trigger yang sama dengan migrasi produksi `20261130150000_v217_command_board.sql`: `operation_mode` `'operasi'`/`'binpang'` (baris "OPERASI : <nama operasi>" atau "BINPANG" yang menyala; pengaturan manual Komandan/Admin, tidak diturunkan dari kondisi kapal), `operation_name` 1–120 (wajib bila OPERASI, dibiarkan saat BINPANG), `special_order` = Perintah Khusus Komandan (≤ 4000, kosong → null), `mode_updated_*`/`special_order_updated_*` diisi trigger `guard_command_board` dari akun penulis (nilai klien diabaikan) + audit `write_audit_log`. Beda demo: tanpa FK ke `units`/`profiles` (CHECK unit demo, agar `demo_reset()` tetap jalan), pelaku = `private.demo_user_id()` (KABUZEN, admin), RLS aktif tanpa policy, hak hanya `service_role` SELECT + UPDATE (tanpa INSERT/DELETE/TRUNCATE lewat API). Isi contoh: OPERASI "Laskar Sakti-26" (nama dari pemilik) + Perintah Khusus fiktif bertanda "(demo)", diatur akun Komandan demo kemarin 08.00/08.30 WIB. (2) **Status Kesiapan Kapal = SIAP**: `demo_ensure_v215()` diganti — laporan contoh hari ini yang diajukan/Diketahui Komandan semuanya `siap` (ringkasan + Catatan Komandan SIN baru), draf hari ini boleh `siap_terbatas`, tidak ada `tidak_siap`; juga membuat baris papan bila belum ada (ubahan pengunjung tidak ditimpa). Baris contoh hari ini yang masih berisi teks/tingkat lama ditulis ulang di satu blok DO (trigger `readiness_reports` dimatikan sementara; tanpa audit/`updated_at` baru; status, pelaku, waktu dan snapshot tetap; baris pengunjung dan hari sebelumnya tidak disentuh). `demo_reset_v215()` ikut mengosongkan dan mengisi ulang papan. (3) **Perintah Malam contoh selaras SIAP**: butir 3 lama "Mesin utama 2 dalam perbaikan …" diganti "Mesin utama dan generator siap; menghidupkan atau menguji mesin hanya dengan izin Kadep Mesin dan dilaporkan kepada Perwira Jaga." di `demo_ensure_v215()`, dan Perintah Malam contoh (`is_seed`) hari ini yang masih persis teks lama ditulis ulang di blok `$night$` (trigger `night_orders` dimatikan sementara; hanya `body`; status terbit, penerbit, waktu, `updated_at` dan tanda baca tetap; perintah pengunjung tidak disentuh). Diakhiri pemeriksaan (galat bila tabel/kolom/trigger/RLS/hak/baris papan/fungsi tidak sesuai) dan WARNING bila laporan Diketahui Komandan hari ini buatan/ubahan pengunjung masih ada yang tidak `siap`. Dijaga (menolak database yang tampak produksi, tanpa `v215.sql`/`v216.sql`, dengan unit lain atau tanpa KABUZEN) dan dapat dijalankan ulang. Isi identik dengan `buildDemoV215Dataset()`/`buildDemoV217Dataset()` di `src/app/demo/dataset.ts`. |
| `test-command-board.mjs` | Uji Node Versi 2.1.7 (`node --experimental-strip-types supabase/demo/test-command-board.mjs`): dataset ↔ `v217.sql` (laporan hari ini SIAP, teks identik, papan contoh, pesan trigger sama dengan migrasi produksi), proxy dengan upstream tiruan (`command_board` GET/HEAD/PATCH saja, unit dipaksa, kolom PATCH terbatas, POST/DELETE/upsert 405 tanpa diteruskan, galat trigger diteruskan, PGRST205 bila tabel belum ada) dan mesin offline (trigger `guard_command_board` tiruan). |
| `v218.sql` | Versi 2.1.8 (pemilik 30 Nov 2026: "Di web maupun di aplikasi, nama akun dan pangkat dapat di edit oleh admin, kalau di web oleh user yang aktif pakai web nya"): RPC `public.admin_update_account_identity(p_profile_id uuid, p_full_name text, p_rank_title text)` dengan tanda tangan, urutan pemeriksaan, normalisasi, SQLSTATE dan pesan yang sama dengan migrasi produksi `20261130160000_v218_account_identity.sql` (42501 bukan Admin aktif → P0002 akun di luar unit/tidak ada → 22023 nama 2–120 karakter setelah spasi dirapikan → 22023 pangkat ≤ 60, kosong → null). Hanya `full_name`, `rank_title`, `updated_at` yang berubah + satu baris `audit_logs` (`admin_update_account_identity`, old/new `{full_name, rank_title}`); Admin boleh mengubah akunnya sendiri dan akun mana pun di unitnya. Beda demo: pelaku = `private.demo_user_id()` (KABUZEN = pengguna web aktif, admin), hak eksekusi hanya `service_role`. Diakhiri pemeriksaan (fungsi, SECURITY DEFINER, `search_path` kosong, hak eksekusi, KABUZEN admin aktif) dan uji mandiri di subtransaksi yang selalu dibatalkan (tanpa sisa data). Hanya bergantung pada `functions.sql` + `seed.sql`; dijaga (menolak database yang tampak produksi, unit lain, tanpa KABUZEN) dan dapat dijalankan ulang; **bila `functions.sql` dijalankan ulang, jalankan file ini lagi** (functions.sql mencabut hak eksekusi fungsi public lain). |
| `v219.sql` | Versi 2.1.9 (pemilik 30 Nov 2026: "jangan di beri tanda demo dan jangan oleh kabuzen, ganti dengan kepala departemen mesin"): fungsi `private.demo_unmark(text)` (aturan sama dengan `tools/demo-unmark/rules.py`: hapus "(demo)"/"(fiktif)" dan baris "(Perintah Malam contoh — demo)", `DEMO-LOT-` → `LOT-`, referensi `DEMO/…` → `…`, nomor dokumen `…/2026-DEMO` → `…/2026`, `PHST-DEMO.docx` → `PHST-HARIAN.docx`) diterapkan ke semua kolom teks/jsonb `public`/`private` kecuali `audit_logs` (riwayat tidak diubah), `demo_meta`, `units.code` (penjaga) dan `storage_path`/`file_name` (PDF contoh tetap); trigger tabel dimatikan sementara per tabel. Fungsi pengisi (`demo_seed_*`, `demo_ensure_*`, …) ditulis ulang dengan aturan yang sama dari `pg_get_functiondef`. Pengumuman contoh "Pengisian air tawar" (…0018-…-03) dibuat oleh Kepala Departemen Mesin (akun …a4), di baris dan fungsi pengisinya. Diakhiri pemeriksaan (galat bila masih ada tanda). Dapat dijalankan ulang; **jalankan lagi setelah menjalankan ulang `seed.sql`/`v215.sql`–`v217.sql` versi lama**. Diterapkan 30 Nov 2026 sebagai `alnav_demo_v219_unmark` (versi 20261130180153). Isi PDF contoh Pusat Arsip masih bertanda "DOKUMEN DEMO — FIKTIF" dan nama berkasnya masih berakhiran `-demo.pdf`. |
| `v219b.sql` | Versi 2.1.9 (pemilik 30 Nov 2026: "pada Archive tambahkan satu contoh doc fiktif yang sifatnya rahasia"): dokumen contoh ke-8, fiktif, sifat **Rahasia** — "Nota Dinas: Rencana Latihan Pengamanan Pangkalan" (ND/R-007/XI/2026, Departemen Operasi, 24 Nov 2026), berkas statis `/demo-docs/nota-dinas-rencana-latihan-pengamanan-pangkalan.pdf` (dibuat `gen-demo-docs.mjs`; baris sama dengan blok ARSIP SEED di `archive.sql`/`dataset.ts`), serta `size_bytes` 7 dokumen contoh lama disamakan dengan PDF yang dibuat ulang (judul tanpa "(demo)"). Diterapkan 30 Nov 2026 sebagai `alnav_demo_v219b_arsip_rahasia`. Jalankan sesudah `v219.sql`; dapat dijalankan ulang. |
| `test-account-identity.mjs` | Uji Node Versi 2.1.8 (`node --experimental-strip-types supabase/demo/test-account-identity.mjs`): aturan bersama `DEMO_ACCOUNT_IDENTITY_*` (dataset.ts) ↔ `v218.sql` ↔ migrasi dan uji produksi (pesan identik, fungsi demo = fungsi produksi kecuali pelaku, hak eksekusi, normalisasi spasi seperti `\s` produksi, batas per karakter, bentuk argumen), proxy dengan upstream tiruan (hanya POST, tepat tiga argumen, bentuk salah 400 tanpa diteruskan, galat fungsi/PGRST202 diteruskan, lintas situs/mode baca saja 403) dan mesin offline (KABUZEN mengubah akun lain dan akunnya sendiri, kolom hak akses dan personel tidak tersentuh, jawaban bentuk argumen identik dengan proxy). |
| `gen-demo-docs.mjs` | Generator deterministik 7 PDF contoh fiktif di `src/public/demo-docs/` serta blok seed di `archive.sql` dan `src/app/demo/dataset.ts`. |
| `test-archive.mjs` | Uji Node arsip demo (`node --experimental-strip-types supabase/demo/test-archive.mjs`): aturan bersama, rantai proxy online, mesin offline. |

## Menerapkan ke proyek demo yang masih kosong

Urutan wajib: `schema.sql` → `functions.sql` → `seed.sql` → `archive.sql` (Pusat Arsip, versi 2.1.4) →
`v215.sql` (versi 2.1.5) → `v216.sql` (versi 2.1.6) → `v217.sql` (versi 2.1.7) → `v218.sql` (versi 2.1.8).
**`komandan-lock.sql` tidak dijalankan lagi** (digantikan `v216.sql`; bila terlanjur dijalankan, jalankan `v216.sql`
lalu `v217.sql` lagi).
Periksa sesudah `v216.sql`: `select tgname from pg_trigger where tgname = 'demo_lock_komandan_personnel';` (0 baris),
`select count(*) from public.personnel where nrp ~ '^DEMO-[0-9]+$';` (0) dan
`select to_regclass('public.resupply_plans'), to_regclass('public.resupply_plan_items'), to_regclass('public.liferafts');`
(semua null).

### Pembaruan database demo yang sudah berjalan ke Versi 2.1.8

1. Aplikasi 2.1.8 boleh aktif lebih dulu: selama fungsi belum ada, PostgREST demo menjawab PGRST202 dan dialog
   "Ubah nama & pangkat" menampilkan "Ubah nama dan pangkat belum aktif di database ini." (tidak pernah galat).
2. Terapkan `v218.sql` (satu migrasi, mis. `alnav_demo_v218`; `seed.sql` tidak berubah di 2.1.8). Keluaran yang
   diharapkan: NOTICE "v218.sql: admin_update_account_identity terpasang; uji mandiri lulus (dibatalkan, tanpa sisa
   data)."
3. Periksa: `select to_regprocedure('public.admin_update_account_identity(uuid,text,text)');` (tidak null) dan
   `select count(*) from public.audit_logs where action = 'admin_update_account_identity';` (0 sebelum ada pengunjung).

### Pembaruan database demo yang sudah berjalan ke Versi 2.1.7

1. Aplikasi 2.1.7 boleh aktif lebih dulu: selama `command_board` belum ada, proxy menjawab 404/PGRST205 dan Dasbor
   menampilkan "—" tanpa tombol "Ubah" (tidak pernah galat).
2. Terapkan `v217.sql` (satu migrasi, mis. `alnav_demo_v217`; `seed.sql` tidak berubah di 2.1.7). Keluaran yang
   diharapkan: NOTICE "Laporan contoh hari ini ditulis ulang menjadi SIAP: N baris." (atau "… sudah sesuai Versi 2.1.7"),
   NOTICE "Perintah Malam contoh hari ini ditulis ulang (butir 3 selaras SIAP): N baris." (atau "… sudah sesuai …")
   dan hasil `demo_ensure_v215()` dengan `"command_board_created": true` pada penerapan pertama. WARNING "Status
   Kesiapan Kapal demo hari ini belum SIAP …" berarti ada laporan final buatan/ubahan pengunjung yang tidak `siap`
   (tidak diubah); hari berikutnya contoh baru SIAP, atau pemilik menjalankan `select public.demo_reset_v215();`.
3. Periksa: `select operation_mode, operation_name, special_order_updated_at from public.command_board;` (1 baris:
   `operasi` / `Laskar Sakti-26`) dan `select department_code, division, status, personel_status, materiil_status,
   logistik_status from public.readiness_reports where report_date = (now() at time zone 'Asia/Jakarta')::date order by
   1, 2 nulls first;` (semua yang `diajukan`/`diketahui` bernilai `siap`).

### Pembaruan database demo yang sudah berjalan ke Versi 2.1.6

1. Terapkan `seed.sql` Versi 2.1.6 (per BAGIAN, sama seperti biasa; data yang ada tidak disentuh — hanya templat
   dan fungsi `private.demo_seed_*()` diganti sehingga `demo_reset()` memakai NRP tanpa "DEMO-").
2. Terapkan `v216.sql` (satu migrasi, mis. `alnav_demo_v216`). Tidak boleh ada galat; WARNING "Seed demo lama …"
   berarti langkah 1 belum dilakukan.
3. Periksa seperti di atas. Proxy/mesin offline Versi 2.1.6 sudah tidak memakai tabel yang dihapus, jadi urutan aman
   adalah: aplikasi 2.1.6 aktif (Preview/produksi demo) lalu `v216.sql`; aplikasi 2.1.5 yang masih membuka Rencana
   Bekal Ulang/Rakit Penolong akan mendapat "belum aktif" setelah tabelnya dihapus.
Periksa sesudahnya: `select category, title, size_bytes, is_seed from public.archive_documents;` (7 baris contoh)
dan `select public.demo_archive_usage();`. Sebelum `archive.sql` diterapkan, proxy menjawab "Bucket not found" /
PGRST205 dan tab Dokumen menampilkan "Arsip dokumen belum aktif di database ini."
Sesudah `v215.sql`: `select public.demo_ensure_v215();` (melaporkan jumlah baris contoh yang dibuat, atau nol bila sudah
ada) dan `select department_code, division, status from public.readiness_reports where report_date = (now() at time zone
'Asia/Jakarta')::date order by 1, 2 nulls first;` (4 tingkat departemen + 5 divisi: OPS Senbah/Navkom, SIN MPK/MB,
LOG Minlog). Sejak 2.1.6, WARNING "Kunci data Komandan belum terpasang" saat menerapkan `v215.sql` wajar (kunci
sengaja dihapus) dan boleh diabaikan.
Sebelum `v215.sql` diterapkan, tabel 2.1.5 dijawab 404/PGRST205 dan layar terkait menampilkan "… belum aktif di
database ini."; kartu sensor menampilkan "—".

- SQL editor Supabase (proyek **rjuldxmnfljslehxzsom**): tempel dan jalankan tiap file berurutan.
- atau Supabase MCP `apply_migration` dengan `project_id: "rjuldxmnfljslehxzsom"` (selalu tulis
  `project_id` secara eksplisit). Pesan konfirmasi untuk perintah destruktif bisa muncul karena
  isi fungsi `demo_reset`/`demo_manage_user`/`demo_seed` memuat `truncate`/`delete`; di tingkat atas
  file tidak ada perintah destruktif. Pemilik proyek harus menjawab pesan konfirmasi itu.
  `seed.sql` diterapkan per BAGIAN secara berurutan, satu migrasi per bagian (mis. `alnav_demo_seed_1`
  … `alnav_demo_seed_<N>`): teks satu bagian = dari baris `-- >>> BAGIAN k/N` sampai sebelum baris
  `-- >>> BAGIAN` berikutnya. Setiap bagian membawa blok penjaga sendiri; bagian terakhir berhenti
  bila ada `private.demo_seed_<n>()` yang belum dibuat. Data baru terisi pada bagian terakhir.
  `gen-seed.ts` mencetak md5 tiap bagian (tanpa baris kosong di akhir) untuk dibandingkan dengan
  `md5(statements[1])` di `supabase_migrations.schema_migrations`.
- atau `psql "<koneksi demo>" -v ON_ERROR_STOP=1 -f supabase/demo/<file>.sql`.

Baris sentinel `demo_meta` baru ditulis di akhir `seed.sql`, sehingga database yang belum selesai
diisi terbaca **offline** oleh proxy dan pengunjung otomatis memakai mesin cadangan di browser.
Tetap disarankan: isi `DEMO_SUPABASE_URL`/`DEMO_SUPABASE_SERVICE_ROLE_KEY` di Vercel **setelah**
ketiga file berhasil dan `verify.sql` lulus.

## Membuat ulang seed setelah mengubah dataset

```bash
node --experimental-strip-types supabase/demo/gen-seed.ts
```

Peringatan Node `MODULE_TYPELESS_PACKAGE_JSON` boleh diabaikan. Setelah itu jalankan `seed.sql`
baru (templat diperbarui, data lama tidak disentuh) lalu `select public.demo_reset();` bila data
ingin diganti dengan isi baru.

**Buat ulang `seed.sql` pada hari (WIB) yang sama dengan saat menerapkannya.** Tanggal ditulis
relatif (`private.demo_day(n)`), tetapi rotasi Perwira Jaga dan varian log harian dihitung dari
tanggal WIB saat generator dijalankan (aturan `(hari - 2000-01-01) % 3`, sama dengan
`demo_ensure_today()`), dan `roster_period` personel = tanggal 1 bulan berjalan. Seed dari hari lain
tetap valid, hanya urutan rotasinya tidak menyambung dengan yang dibuat `demo_ensure_today()`.

## Data Komandan

Sejak Versi 2.1.6 baris personel Komandan **tidak dikunci**: pengunjung demo dapat mengubahnya seperti baris personel
lain (UI, proxy, mesin offline dan database demo). Pangkat, nama dan jabatan asli Komandan tetap berasal dari
`src/app/demo/dataset.ts` (`KOMANDAN_NAME`, `KOMANDAN_RANK`; NRP kosong) dan dipulihkan oleh `select public.demo_reset();`.
Untuk mengganti data asli itu, ubah `dataset.ts`, buat ulang `seed.sql` dan terapkan.

## Reset data demo

Dari **SQL editor** proyek demo (sebagai pemilik `postgres`):

```sql
select public.demo_reset();
select public.demo_reset_v215();   -- bila v215.sql (+ v216.sql, v217.sql) sudah diterapkan (data versi 2.1.5–2.1.7)
```

`demo_reset()` tidak menyentuh tabel 2.1.5 maupun Papan Komando (`command_board`, tanpa FK sehingga TRUNCATE
`units`/`profiles` tetap jalan). Sejak `v217.sql`, `demo_reset_v215()` juga mengosongkan Papan Komando lalu
`demo_ensure_v215()` mengisinya kembali dengan contoh awal (OPERASI "Laskar Sakti-26" + Perintah Khusus contoh).

Mengosongkan semua tabel demo (TRUNCATE), mengisi ulang dari `private.demo_seed()` dengan
tanggal relatif terhadap hari ini (WIB), lalu memanggil `demo_ensure_today()`. Fungsi ini tidak
diberikan ke peran API mana pun (`anon`, `authenticated`, `service_role` ditolak), jadi tidak bisa
dipanggil lewat proxy dan tidak ada tombol reset publik.

## Harian: `demo_ensure_today()`

Dipanggil oleh proxy server (paling sering sekali per 10 menit per instance, sebelum permintaan ke
tabel `phst_*`). Idempoten dan aman dipanggil bersamaan (advisory lock). Bila belum ada:
order PHST hari ini (WIB) + 12 butir Bagian C (`pending`) + log A/B/C/D/F, papan Jaga Laut hari
ini, serah terima Perwira Jaga hari ini, dan laporan jaga kemarin berstatus `draft` (meniru job
produksi 08.00 WIB). Mengembalikan `{date, daily_order_id, created, report_created}`.

## Model akses

- RLS aktif di **semua** tabel `public` tanpa policy; `anon`/`authenticated` tidak punya hak tabel
  maupun eksekusi fungsi. Linter Supabase akan menampilkan INFO "RLS Enabled No Policy" untuk
  setiap tabel: itu disengaja.
- Hanya `service_role` (proxy `/api/demo/[...path]`, kunci di server) yang membaca/menulis:
  `SELECT, INSERT, UPDATE, DELETE` (tanpa `TRUNCATE`).
- Schema `private` tidak dapat dipakai peran API; fungsi `public` yang SECURITY DEFINER memakai
  `search_path = ''`.
- Tidak ada tabel `vessel_gps_positions`: posisi kapal demo tetap dari `/api/demo-position`
  (produksi, read-only) dan simulasi tidak pernah disimpan sebagai telemetri.

### Tabel (schema `public`)

`units`, `departments`, `profiles`, `personnel`, `inventory_items`, `stock_movements`,
`maintenance_assets`, `maintenance_records`, `phst_daily_orders`, `phst_checklist_items`,
`phst_commander_reviews`, `activity_logs`, `sea_watch_rotations`, `daily_watch_assignments`,
`daily_watch_reports`, `checklists`, `checklist_items`, `checklist_runs`, `checklist_responses`,
`phst_templates`, `phst_schedule_items`, `phst_execution_records`, `phst_verifications`,
`audit_logs`, `demo_meta`.

### RPC yang dapat dieksekusi `service_role`

| Fungsi | Tanda tangan | Hasil |
|---|---|---|
| `personnel_directory` | `()` | tabel seperti produksi (termasuk `has_nrp`) |
| `admin_update_account` | `(p_profile_id uuid, p_role text, p_department_code text, p_is_department_head boolean, p_stock_classes text[], p_is_active boolean)` | `void`; menolak KABUZEN dan akun `admin` |
| `report_maintenance_fault` | `(p_issue text, p_priority text = 'sedang', p_asset_id uuid = null, p_part_code text = null, p_part_name text = null, p_category text = null, p_location text = null, p_report_date date = null)` | `uuid` laporan baru |
| `demo_invite_user` | `(p jsonb)` | `{success, profile, message}` atau `{success:false, error}` (email tidak disimpan) |
| `demo_manage_user` | `(p_profile_id uuid, p_action text)` | `{success, result: deleted/disabled/restored, message?}` atau `{success:false, error}` |
| `demo_ensure_today` | `()` | `jsonb` |
| `admin_update_account_identity` | `(p_profile_id uuid, p_full_name text, p_rank_title text)` | `void`; Versi 2.1.8 (`v218.sql`), pelaku KABUZEN (admin), akun sendiri boleh; pesan sama dengan produksi |

## Perbedaan khusus demo dibanding produksi

- Tanpa FK ke `auth.users`; `profiles.id` default `gen_random_uuid()`.
- Helper `private.current_*` dan semua trigger memakai **KABUZEN** (`DEMO_USER_ID`, admin) dan
  `DEMO_UNIT_ID` bila `auth.uid()` kosong (panggilan `service_role`).
- Persetujuan laporan jaga (`approval_text = 'APPROVED'`): admin juga boleh (produksi: hanya
  commander), karena setiap pengunjung adalah KABUZEN yang boleh memakai tampilan Komandan.
  Pesan galat diterjemahkan ke Bahasa Indonesia.
- P1 `phst_commander_reviews` dan P11 `report_maintenance_fault` memakai nama trigger, kode galat dan
  pesan yang sama dengan migrasi produksi `20261129150000_phst_commander_reviews.sql` dan
  `20261129150100_report_maintenance_fault.sql`; bedanya hanya identitas: bila `auth.uid()` kosong,
  peninjau/pelapor = KABUZEN dan unit = `DEMO_UNIT_ID`. Tanpa policy RLS (akses hanya `service_role`).
- Batas 5000 baris per tabel yang dapat ditulis (galat `P0001` → HTTP 400 "Batas data demo tercapai …");
  `audit_logs` dipangkas otomatis ke 5000 baris terbaru.
- `demo_manage_user` tidak pernah menghapus permanen akun bawaan demo (id `6440d3a0-0000-4000-8000-…`);
  akun tersebut hanya dinonaktifkan dan bisa dipulihkan.

## Konstanta

```
DEMO_UNIT_ID = 6440d3a0-0000-4000-8000-000000000644
DEMO_USER_ID = 6440d3a0-0000-4000-8000-0000000000a1   (profil "KABUZEN", role admin)
```
