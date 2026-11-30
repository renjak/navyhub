# ALNAV DMS — Implementation Log
## 25 November 2026

### Audit
- Confirmed active repository, production baseline branch and Vercel project.
- Inspected Supabase schema, 20 migrations, public RLS status, row counts, profile roles, stock categories, triggers, functions and private Storage bucket.
- Inspected PHST ALAMANG 2025 copy.docx and confirmed A/B/C/D/F structure with OPS/SIN/EKA/LOG table.

### Code changes in current implementation branch
- Changed visible application wordmark metadata/PWA labels and user-facing module labels to ALNAV DMS, DASHBOARD, LOGBOOK, STOCK, PERSONEL, MAINTENANCE and ARCHIVE.
- Kept internal module IDs and database table names unchanged for compatibility.
- Corrected PHST parsing to recognize F. Lain-lain and normalize old E category for compatibility.
- Changed PHST importer to append unseen records only, preserve all historical rows, and skip exact duplicates.
- Removed automatically generated blank department task entries.
- Restricted the general PERSONEL list to an explicit allow-list and changed its ordinary editor so it does not overwrite private fields.
- Updated audit and implementation documentation.

### Not complete
- Official ALNAV DMS logo asset has not been identified.
- Database-level personnel column privacy is still pending; UI allow-list is not complete server-side security.
- Full stock classes, PHST completion/verification lifecycle, preventive maintenance, general Archive and admin continuous GPS mode remain.
- GSAP/ScrollTrigger/Lenis not integrated.
- TypeScript/build and functional/security tests for this code slice are not yet confirmed.

### Release safety
- All changes are on an isolated preview branch.
- No production deployment, production data mutation or Supabase schema migration occurred.

### 25 November 2026 — STOCK and access-control direction
- Implemented a six-card expandable STOCK interface: Class I, III, IV, V, VIII, IX. Cards show only inventory items already present in Supabase; empty classes are explicitly empty, not seeded with mock data.
- Mapped existing Air Tawar to Class I, BBM to Class III, and Amunisi to Class V without changing database rows or categories.
- Existing non-manager STOCK query excludes the legacy Amunisi category as an interim UI/API query minimization. Direct RLS protection for Class V still must be implemented and tested before production readiness.
- Confirmed current role enum is admin/commander/officer/operator/viewer and profiles has no department field. Recorded the OPS/SIN/EKA/LOG department RBAC model, data ownership requirements, and RLS test plan in docs/ALNAV-DMS-DEPARTMENTAL-RBAC.md.
- Updated DigitalLogbook, Archive, PWA manifest and offline message to ALNAV DMS / current display labels.
- Stock class preview build passed Next.js compilation, lint/type validity and static page generation (Vercel preview READY for commit a1f3f97). Later branding string changes triggered another preview build; verify its newest result separately.
- No Supabase schema migration, live data writes, production merge or production deployment in this slice.


### 25 November 2026 — Administration workspace and preview validation
- Added an Admin-only ADMINISTRATION navigation item and actual profile directory read from Supabase. Current account names, ranks, roles and active state are displayed; department assignment is explicitly marked pending because the profile schema has no department_code/head designation yet.
- Added department access overview for OPS/SIN/EKA/LOG without granting any unverified access.
- Stabilized role-aware navigation filtering with useMemo.
- Latest Vercel Preview deployment: READY, commit `265599cbfdd1d19d2d3257298165419869978243`, branch `alnav-dms/phase-1-gps-safety`.
- Build evidence: Next.js compile succeeded; type validity passed; static pages generated; deployment completed; npm audit reported zero vulnerabilities. This confirms build health only, not E2E behavior, logged-in role checks, direct database RLS tests or mobile QA.


### 25 November 2026 — Department schema, Class V RLS and Admin account provisioning
- Applied additive Supabase migration `departmental_identity_and_supply_classification` to the active project after a transaction-wrapped syntax test. Existing records were preserved.
- Seeded OPS/SIN/EKA/LOG departments for the active unit and added department ownership columns to core operational tables.
- Added profile entitlements `department_code`, `is_department_head`, `can_access_class_v` and supply class classification on inventory items.
- Verified inventory classification: 1 Class I/LOG, 1 Class III/LOG, 15 Class V/SIN.
- Added restrictive RLS for Class V inventory and linked stock-movement reads. Admin and Commander have command-level visibility; other users require explicit profile entitlement.
- Deployed JWT-protected Supabase Edge Function `admin-invite-user`; server verifies active Admin profile, sends invite email, assigns profile scope, and writes audit log.
- Added Admin UI to assign department/head/Class V entitlement and invite new personnel by email.
- Security advisor still flags leaked-password protection disabled; enable in Supabase Auth security settings.
- Department write-side RLS matrix remains outstanding; do not merge to production until the module-specific policies and cross-department deny tests pass.


## Supplemental implementation checkpoint — 25 November 2026
### Verified
- Preview commit `c4751bd8c4bcb33a5801344fa7d13ce0310ba405` is Vercel `READY` (preview only): https://navyhub-kj5lwhs5j-644warship-2118.vercel.app
- The latest dashboard telemetry panel separates COG from ship heading. The GPS schema has no heading field; no heading value is fabricated.
- PHST source was reopened and inspected from the uploaded 10-page `PHST ALAMANG 2025 copy.docx`. The source is dated and includes A/B/C/D/F sections; page-separated, undated content is not auto-assigned to a day.
- Supabase currently has 20 migrations; 16 public tables have RLS enabled.

### Security blockers — not auto-remediated
- Supabase advisor flags `private.vessel_gps_ingest_config` with RLS disabled. A safe server-only policy/grant design must be reviewed before changing it.
- Supabase Auth leaked-password protection is disabled.
- Personnel sensitive columns remain present in the same table; frontend allow-list is not column-level enforcement.
- Department-specific write-side RLS matrix is incomplete.

### Next actions
1. Review schema exposure/grants and implement tested personnel column privacy.
2. Design safe access for the private GPS ingest configuration and admin-controlled source registry.
3. Link dated PHST schedule instances to execution responses and approval records.
4. Expand stock attributes and transaction types using additive/reversible migrations.
5. Add preventive maintenance/work orders and a private document archive lifecycle.
6. Add the GSAP/ScrollTrigger/Lenis foundation with reduced-motion handling.
7. Execute TypeScript/build, role-based RLS, authenticated E2E and tablet/mobile regression checks.

Production remains unchanged. A preview marked READY is not a production release.


### Additional source reconciliation
- Read the current 10 active checklist templates and all 32 checklist items directly from Supabase.
- The current templates contain DIKO/scenario-based machinery, radar, bilge, logistics and watch tasks. They are not a faithful date-by-date transcription of the uploaded PHST document. Do not relabel them as PHST or automatically mark them as PHST activities.
- The source PHST has dated daily events and variable D. KHUSUS department activities; some page-separated entries lack a repeated date. A proper PHST schedule/execution data model is required before linking these records.
- Added GSAP 3.13.x and Lenis 1.1.x dependencies, a root MotionProvider with ScrollTrigger synchronization, word-by-word heading reveal for marked headings, cleanup and reduced-motion opt-out.
- Vercel preview for commit `902e2330c5316dc69c892d055f85285c20bed4f1` reached READY. Build logs show successful compilation, type checking, static page generation and optimized build. This does not replace interactive/RLS/E2E QA.

## 2026-11-26 — Department correction and Class V ownership (owner-approved)
- Owner confirmed SIN = Mesin (engineering). UI shows department codes as DEPOPS/DEPSIN/DEPEKA/DEPLOG; stored codes unchanged.
- Owner decided OPS (DEPOPS) holds Class V. With explicit owner approval ("terapkan migrasi dan deploy fungsi"):
  - Applied migration 20261126061018_rename_sin_department_to_mesin: departments SIN name Senjata → Mesin.
  - Applied migration 20261126061025_class_v_owned_by_ops: 15 Class V inventory rows department SIN → OPS (stock total 9,030 unchanged; 2 stock movements unchanged; RLS unchanged).
  - Deployed admin-invite-user v2 (verify_jwt true): Class V access may only be granted to OPS accounts. Only that line changed versus v1.
- Verified by read-only queries after apply. No profiles had a department or Class V access at the time, so no account was affected.

- 2026-11-26: `admin-invite-user` v3 deployed (no-department invites allowed; AAL2 required for Admins with verified MFA). Migrations applied: protect_personnel_pii_and_class_v_movements, personnel_directory_include_nrp, require_mfa_when_enrolled.

## 2026-11-26 — Logbook: Jaga Darat / Jaga Laut (owner direction)
- Logbook opens on **Jaga Darat** (default) with a three-way switch: Jaga Darat · Jaga Laut · Arsip. The previous five tabs (summary, Jaga, PHST, Agenda, Jejak) are no longer shown.
- **Jaga Darat** flow: Komandan/Admin upload the PHST (PDF/Word) → reviewed preview (date, Perwira/Bintara Jaga, Caraka, posisi sandar, number of Section C items) → "Simpan PHST" (non-destructive, duplicate-aware, as before). View: crew + A (posisi kapal, kesiagaan), B (tugas pokok) and D (khusus, collapsible) summarised at the top; Section C as the Perwira Jaga daily checklist (items already due but unchecked are marked); F (Lain-lain) at the bottom. Viewer: read-only.
- Import now also stores A·Posisi → `phst_daily_orders.situation`, A·Tingkat kesiagaan → `readiness_level`, B → `main_task` (only when present in the document). Parser fix: the signature block ("a.n. Komandan … Palaksa") no longer becomes a Section F item. Verified against `PHST_ALAMANG_2025.docx` (13 Section C items, 4 F items).
- **Jaga Laut**: current watch from WIB clock — watches PH-MH (08–12, 20–24), PT-DH (12–16, 00–04), SH-LM (16–20, 04–08); divisions A/B/C rotate (owner), so no division is shown until a rotation source exists; 24-hour board; ship position/SOG/COG with source label, heading "—" (no gyro). Voyage replay & drill (3D) moved here as a collapsible section.
- 3D loading mark stays at least 1.5 s on the INITIALIZING screen.
- Jaga Laut division rotation (owner: filled daily by the Perwira Jaga): new table `sea_watch_rotations` (migration `20261126133106_sea_watch_rotations`, applied; additive). One division per watch and one watch per division per WIB date (deferred unique, so divisions can be swapped in one save). RLS: unit members read; admin/commander/officer insert/update with `set_by = auth.uid()`; viewer/operator/anon denied; audited via `private.write_audit_log`. Verified with rolled-back role tests. Without an entry the division shows "—".

## 2026-11-26 — Administration redesign and per-account stock class access (owner direction)
- Administration is now a card per account (name, rank, role, department, Head, stock classes, status) with large controls (≥ 44 px). "Manage access" opens one editor: role (Viewer/Operator/Officer/Commander, via `admin_set_profile_role`), department, Head of Department, stock classes I/III/IV/V/VIII/IX, account active. "New account" asks only name, email, rank, role, department and stock classes.
- Database (migration `20261126133830_stock_class_access`, applied): `profiles.stock_classes text[]` (default I, III, IV, VIII, IX; V only if already authorised) kept in sync with `can_access_class_v` by trigger; `private.can_access_stock_class()` (Admin/Commander: all; items without class: all). Restrictive policies on `inventory_items` reads, `stock_movements` reads and inserts now use the per-class rule (replacing the Class V-only policies). Verified with rolled-back role tests.
- Class V is no longer limited to DEPOPS accounts; the Admin decides per account (owner instruction). `admin-invite-user` v5 accepts `stock_classes` (older clients still work).
- Stock module shows only the classes allowed for the account.

- 2026-11-26 correction: the 16–20 / 04–08 watch is **SH-LM** (not SH-DH); constraint updated by migration `20261126134336_sea_watch_code_sh_lm` (table was empty).

## 2026-11-26 — Admin full account control, simulation banner, Admin-device GPS
- Bug: saving department/Head/stock classes/active failed with "permission denied for table profiles" (authenticated only has UPDATE(role, updated_at)). Fix: `public.admin_update_account(...)` SECURITY DEFINER (migration `20261126140222_admin_update_account`, applied) — caller must be the active Admin of the same unit; cannot change own/another Admin account or create a second Admin; validates role/department/Head; writes `audit_logs`. Column grants unchanged. Verified with rolled-back tests (admin allowed; self, make-admin, head-without-dept, bad dept, commander, anon denied).
- Delete account: new edge function `admin-manage-user` (v1 deployed). `delete`: accounts with no linked records are deleted permanently; accounts that appear in operational records are not hard-deleted (history kept) — sign-in is blocked (ban) and the profile is deactivated. `restore`: lifts the block and reactivates. Audited. Re-activating an account in the editor also restores sign-in.
- Removed the purple "DEMO · simulated telemetry, not saved" banner over the 3D ship during simulation (owner request); simulation stays labelled DEMO in the header chip and telemetry card.
- Master GPS error "Invalid GPS ingest credential": Admin-device fixes no longer use the onboard hardware token; `/api/gps` writes them with the Admin's own session (RLS: active Admin of the unit, reporter = caller). The hardware path still needs `VESSEL_GPS_INGEST_TOKEN` on Vercel to match `private.vessel_gps_ingest_config` (owner action).

## 2026-11-29/30 — Versi 2.1.3: Komandan Randu, UI Bahasa Indonesia, kelompok stok, Kondisi Teknis, demo bersama
Owner direction (master prompt, P1–P12) and owner check of the Preview ("Sudah saya cek OK hasilnya … lalu produksi").
- **Komandan Randu (P1):** Logbook has two views, Paga (Perwira Jaga) and Komandan. When every Section C item of a day is marked (Terlaksana / Tidak Terlaksana), Commander/Admin accounts see a notification (chip, sidebar badge, dashboard tile) and confirm with the button "Komandan Randu", optional "Catatan Komandan" (max 2000). Final: no undo/edit; the day's Section C checklist is locked.
  - Production migration `phst_commander_reviews` (applied 29 Nov 2026, remote version 20261129225845; repo file 20261129150000): new table + RLS (read same unit; insert Commander/Admin, own name, own unit), triggers (validation, immutability, audit, checklist lock). Additive only.
- **Checklist (P10):** two buttons only, "Terlaksana" and "Tidak Terlaksana" (legacy "issue" shown as Tidak Terlaksana).
- **Language (P2):** all content in Bahasa Indonesia except the side menu and the user greeting.
- **Stock (P3/P4):** groups Bahan Bakar, Air Tawar, Bahan Basah, Bahan Kering, Amunisi (separate), Medis, Suku Cadang — no class shown. Simple "Tambah barang" and "Catat masuk/keluar" with quantity + unit; saved immediately; each movement shows "Dicatat oleh".
- **Kondisi Teknis (P6/P11):** menu renamed from Maintenance. A new fault report raises the SEWACO/PLATFORM asset condition (never lowers it): production migration `report_maintenance_fault` (applied 29 Nov 2026, remote version 20261129225916; repo file 20261129150100), SECURITY DEFINER, authenticated only.
- **Small items:** "+ Log entry" removed (P5); "bow gun" → "Meriam 30 MM" (P7); Today/7/30 days tabs removed (P8); PHST tab "Arsip Logbook" (P9).
- **Web demo (P12):** browser tabs (no login) use a separate Supabase project `rjuldxmnfljslehxzsom` through the same-origin proxy `/api/demo/*` (service key only on the server, Vercel env `DEMO_SUPABASE_URL` / `DEMO_SUPABASE_SERVICE_ROLE_KEY`). Visitors' inputs are saved and visible to other visitors. Production DB is never used by the demo.
  - Demo DB: schema, functions and seed (8 parts) applied 29–30 Nov 2026; 12 rolled-back checks passed (Randu allow/deny, checklist lock, fault report raise/never-lower, stock not negative, demo_reset not callable by service_role, anon/authenticated denied).
  - 2.1.3: the demo dashboard opens directly on Telemetri; the "Welcome KABUZEN" card is no longer shown (owner, 30 Nov 2026).
- **Verification:** 85/85 rolled-back RLS/trigger/RPC tests on production after applying the migrations (allow and deny paths per role, cross-unit, anon); no test rows left. Typecheck passed; Vercel Preview build READY.
- **Release naming (owner, 30 Nov 2026):** each update is developed on a branch named after its version, e.g. `versi-2-1-3` (dots are dropped by Vercel, so use dashes) → Preview link `navyhub-git-versi-2-1-3-644warship-2118.vercel.app`. Do not use feature descriptions in branch names. `src/package.json` version matches (2.1.3).

## 2026-11-30 — Versi 2.1.5 (branch `versi-2-1-5`): Personel urut pangkat, rantai Laporan Kesiapan, Perintah Malam, Pengumuman, Rencana Bekal Ulang, sensor onboard, daftar referensi
Owner request (30 Nov 2026): NRP dan Periode personel dapat diubah/diinput, urut otomatis dari pangkat tertinggi; dari analisis tesis, terapkan yang berguna tanpa merusak aplikasi (hasil/klaim tesis dan desain PHP/LAN-nya tidak dipakai). Aturan: hanya penambahan; layar, tabel, policy dan bentuk API lama tidak diubah.
- **Personel:** daftar selalu urut pangkat (Laksamana → Kld), lalu TMT pangkat, TMT masuk, nama; "No." = posisi urutan (sequence_no tersimpan tidak diubah). Admin/Komandan: dialog "Tambah personel"/"Ubah" (Nama, Pangkat, NRP, Jabatan, Departemen, Periode bulan → `roster_period` tanggal 1, TMT, kolom pribadi opsional). Akun lain tetap membaca `personnel_directory` (tanpa akses baru; dalam satu pangkat diurut nama karena direktori tidak memuat TMT). Tanpa perubahan skema. `src/app/rankOrder.ts` + `rankOrder.test.mjs`.
- **Kondisi Teknis:** tab "Kerusakan & Aset" (lama, tidak diubah) · "Laporan Kesiapan" (Draf → Diajukan kepala departemen → Diketahui Komandan, lalu terkunci; snapshot kerusakan terbuka dan stok di bawah minimum saat diajukan; divisi teks bebas, tanpa tabel divisi) · "Rakit Penolong" (lokasi, kapasitas, jadwal servis, chip "Servis lewat"/"Servis ≤30 hari"). Dasbor: ubin "Kesiapan Kapal" (Komandan/Admin).
- **Logbook:** tab ke-4 "Perintah Malam" (Komandan/Admin menulis draf dan menerbitkan; setelah terbit tidak dapat diubah; awak menandai "Sudah dibaca"); tampilan Komandan menampilkan status Perintah Malam terakhir. Jaga Laut: bagian lipat "Pasang Surut & Arus" (input manual + tempel CSV dengan pratinjau; tanpa data bawaan).
- **Dasbor:** kartu "Pengumuman" (5 terbaru, Penting di atas; buat oleh Admin/Komandan/Perwira; hapus oleh pembuat atau Admin/Komandan).
- **Stok & Logistik:** tab "Rencana Bekal Ulang" (draf dari stok nyata: di bawah minimum → minimum − stok; tangki utama < 70% → kapasitas − stok; setiap baris dapat diubah; Ajukan → Disetujui Komandan → terkunci).
- **Sensor onboard:** `/api/gps` jalur perangkat keras (token) menerima `sensors` dan/atau `nmea` (HDT → haluan gyro; DPT/DBT → kedalaman; MDA/MWV → cuaca) lewat `public.ingest_vessel_sensor` (service_role saja). Respons GPS lama tidak berubah; kunci opsional baru `sensors`. Haluan tampil hanya dari gyro ≤ 120 detik ("Haluan · Gyro"), selain itu "—"; COG tidak pernah dipakai sebagai haluan; simulasi tetap berlabel DEMO dan tidak disimpan. Kedalaman/cuaca ≤ 10 menit. Lihat `docs/ALNAV-DMS-SENSOR-INGEST.md`; uji `node src/app/nmea.test.mjs`.
- **Migrasi produksi (BELUM diterapkan, perlu persetujuan pemilik):** `20261130120000_v215_readiness_night_notices.sql`, `20261130120100_v215_resupply_reference.sql`, `20261130120200_v215_sensor_readings.sql` — hanya tabel/fungsi/policy baru, RLS untuk `authenticated`, audit trigger. Uji `supabase/tests/20261130_v215_rls_tests.sql`: 373 kasus izin/tolak lulus di produksi dalam `BEGIN … ROLLBACK` (dijalankan dalam 3 bagian setara), tidak ada yang tersimpan. Kode aman dideploy sebelum atau sesudah migrasi: tanpa tabel, layar menampilkan "… belum aktif di database ini." dan sensor "—".
- **Demo:** `supabase/demo/v215.sql` (belum diterapkan ke `rjuldxmnfljslehxzsom`), proxy `/api/demo` dan mesin offline mendukung tabel baru; isi contoh fiktif bertanda "(demo)".
- **Verifikasi:** `npm run typecheck`, build dengan env tiruan, `node src/app/rankOrder.test.mjs`, `node src/app/nmea.test.mjs`, smoke Playwright di `?demo=local`. Belum: Preview Vercel, uji peran dengan login nyata, migrasi di DB mana pun.
