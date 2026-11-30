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

## 2026-11-30 — Versi 2.1.4 (branch `versi-2-1-4`): Personel — all fields editable, automatic rank order, Komandan locked in the web demo
Owner request after reviewing the 2.1.4 Preview (30 Nov 2026): "all the data in personel such as NRP and periode needs to be editable", then production. This release = Pusat Arsip (commit 91a3112, unchanged) + the personnel editor, ported from the unfinished `versi-2-1-5` branch (personnel parts only; Perintah Malam, Laporan Kesiapan, Rencana Bekal Ulang, Rakit Penolong, Pasang Surut, sensors and dashboard notices stay in 2.1.5).
- **List** (`src/app/PersonnelEditor.tsx` → `PersonnelPanel`, styles `src/app/styles/people.css`): always sorted automatically with the highest rank on top (`src/app/rankOrder.ts`: Laksamana, Laksdya, Laksda, Laksma, Kolonel, Letkol, Mayor, Kapten, Lettu, Letda, Peltu, Pelda, Serma, Serka, Sertu, Serda, Kopka, Koptu, Kopda, Klk, Kls, Kld; free text such as "KAPTEN LAUT(P)" or "SERDA NAV" is recognised), then oldest TMT pangkat, oldest TMT masuk, name; unknown or empty rank at the bottom in the original order. "No." = position in that order; the stored `sequence_no` is never renumbered. Search covers name, rank, NRP, position, department and period. Missing values show "—". Table switches to cards in containers narrower than 860 px.
- **Admin and Komandan** (production RLS `private.is_unit_manager()`; UI `canManage && !isViewer`): "+ Tambah personel" and "Ubah" on each row open one dialog with every data field — Nama lengkap (wajib), Pangkat (hint shows how it will be sorted), NRP (warns when the NRP already exists in the list), Jabatan, Departemen (OPS/SIN/EKA/LOG/none), Periode (month input stored as the first day of the month in `roster_period`, wajib), TMT pangkat and TMT masuk (stored text, DDMMYY hint with parsed date), and under "Data pribadi & pendidikan": tempat lahir, tanggal lahir, pendidikan umum, militer, kejuruan, keterangan. Edit writes only the changed columns plus `updated_at`, filtered by `id` and `unit_id`, and checks that a row came back; insert adds `unit_id`, `source_label = 'Input manual ALNAV DMS'` and `sequence_no = highest + 1`. Empty fields are stored as null. Validation messages are in Indonesian (name required, period month/year, allowed NRP characters, maximum lengths). No delete button (personnel history is preserved); `id`, `unit_id`, `source_label` and timestamps are not editable. Private columns are read only when the dialog opens; the managers' list query adds only `tmt_entry`, `tmt_last_promotion` (needed for ordering).
- **Other roles** (officer, operator, viewer): unchanged read-only `personnel_directory()` RPC, sorted by rank then name (the directory has no TMT columns).
- `src/app/page.tsx`: only the personnel parts were ported — `PersonnelPanel` mounted in the Personel module, managers' select with TMT, old inline crew editor removed (`saveCrew`, `crewDraft`, generic table helpers).
- Fix compared with 2.1.5: in the wide table layout the demo lock pill no longer breaks letter by letter in the narrow action column. It is two unbreakable parts ("Data asli ·" / "terkunci di demo") that wrap only between each other: two lines in tables narrower than 1000 px, one line from 1000 px, wraps in cards. The Periode cell wraps only at the space (`dg-ppl-period`, `overflow-wrap: normal`), so "November 2026" never breaks as "Novembe|r" just above the card breakpoint (review FUX-2; scanned 360–1920 px: no mid-word breaks with demo or realistic data, no overflow with maximum-length values). Carry this into 2.1.5 when merging.
- Review fix FUX-1 (`page.tsx`, `PersonnelPanel`): `page.tsx` keeps one shared `rows` list for every module, so after switching from Stock the old rows were briefly drawn as personnel (with active "Ubah", and "+ Tambah personel" computing `sequence_no` from them). `loadModule` now records which table the rows came from (`rowsTable`) and drops the result of an older request that finishes after a newer one (`loadSeq`); the panel receives rows only when they came from `personnel`, shows "Memuat data personel…" and "— personel" until then, and keeps "+ Tambah personel" disabled until the list is loaded and while it reloads (so `sequence_no = highest + 1` always uses the current list). Carry this into 2.1.5 when merging.
- **Open question for the owner (review SEC-1, not a regression):** the existing production policy `personnel_delete_manage` still lets active Admin/Komandan accounts delete personnel rows of their unit through the REST API, although the UI has no delete button (test case C-11 in `supabase/tests/20261130_personnel_edit_rls_tests.sql`). No change in 2.1.4 (no personnel schema change in this release). If managers should not keep API delete rights, a later reversible migration can drop or narrow that policy and add a denied-delete case to the test script.
- **Production database:** no schema change. Checked 30 Nov 2026 with read-only queries and one script inside a transaction that ended with an exception (nothing persisted): policies `personnel_read_unit` (managers), `personnel_insert_manage`, `personnel_update_manage`, `personnel_delete_manage` (managers; the UI offers no delete); no triggers on `personnel` (the UI sets `updated_at`); admin and commander updated all 14 editable columns on one row, admin insert succeeded, officer read 0 rows, updated 0 rows, insert refused with 42501, directory readable. The 39 existing rows all pass the dialog validation and all four departments exist (counts only, no personal data read out).
- **Production RLS test script** `supabase/tests/20261130_personnel_edit_rls_tests.sql` (one batch, BEGIN…ROLLBACK, run as owner; real admin/commander/officer looked up by role, other roles are fictional fixtures inside the transaction): 120/120 pass (review run, and again on 30 Nov 2026 after the review fixes). Before and after: personnel 39 rows with an unchanged md5 fingerprint, profiles 3, auth.users 3, units 1, departments 4, no fixture ids, no idle-in-transaction session.
- **Web demo — Komandan locked:** the real Komandan row (personnel id `6440d3a0-0001-4000-8000-000000000001`) cannot be changed by visitors. UI: "Data asli · terkunci di demo" instead of "Ubah". Proxy `/api/demo` and the offline engine use the shared rule `demoPersonnelFilterHitsKomandan` (`src/app/demo/dataset.ts`) and refuse PATCH/DELETE on `personnel` that targets or could match that row (its id, no id filter, several id filters, `in.()`, `neq`, `not.`, `or`/`and`, name filters) with 403/42501 "Data Komandan (asli) dikunci di demo dan tidak dapat diubah."; other rows stay editable with every column (`id` dropped, `unit_id` forced). Demo DB: `supabase/demo/komandan-lock.sql` (guarded, idempotent row trigger with the same message; owner bypass `set_config('alnav.demo_seed','on',true)` in the same transaction). **Not applied to the demo project yet** — apply it together with `archive.sql` when releasing 2.1.4.
- **Verification (local):** `npm run typecheck`; build with mock env; `node src/app/rankOrder.test.mjs` (7/7); `node --experimental-strip-types supabase/demo/test-personnel.mjs` (50/50); `supabase/demo/test-archive.mjs` regression (149/149); `komandan-lock.sql` on a throwaway PostgreSQL 16 cluster with schema + functions + seed, applied twice: Komandan update/delete/bulk update denied 42501, another row update (all columns)/delete/insert allowed, owner flag works only inside its transaction, `demo_reset()` and `demo_ensure_today()` still work and the lock stays active, guard refuses non-demo and production-like databases. Playwright smoke: `?demo=local` (rank order, add and edit with every field incl. NRP and Periode, values saved and reloaded, order updates, cleared field shows "—", Komandan locked, Pusat Arsip and the other modules open) and `?login=1` with mocked Supabase as admin/commander (edit, exact PATCH/POST payloads) and officer/viewer (read-only directory, sorted); no horizontal overflow at 390/820/1180/1440 on the list and the dialog; no console errors apart from `/api/demo-position` 503 (no server credentials locally). Not verified yet: Vercel Preview of this commit, real logins against production.
- `src/package.json` version stays 2.1.4.

### 2026-11-30 — Versi 2.1.4 released to production (owner: "It's good but all the data in personel such as NRP and periode needs to be editable, then deploy production")
- Release contents: Pusat Arsip (ship document archive, owner decisions: upload by every operational account, delete by
  DEPLOG only, classification Biasa/Terbatas/Rahasia) + personnel editor (Admin/Komandan add and edit every field incl.
  NRP and Periode; automatic rank order; no delete button) + demo Komandan lock.
- Production DB: migration `archive_documents` applied via MCP (identical to
  supabase/migrations/20261130090000_archive_documents.sql). Checked live: 3 table policies, 3 arsip-kapal storage
  policies, 3 triggers, RLS on, bucket arsip-kapal private 50 MB, 0 archive rows; personnel 39 rows unchanged.
  No personnel schema change (existing manager-only RLS; 120/120 rolled-back personnel RLS cases).
- Demo DB (rjuldxmnfljslehxzsom): `alnav_demo_komandan_lock` (supabase/demo/komandan-lock.sql) applied; verified as
  service_role: Komandan row update refused (42501), another row updatable. Refresh of the stored seed functions
  demo_seed_1..5 from seed.sql parts 2–6 (so demo_reset() keeps the real Komandan data): see the follow-up note below.
- Deploy: feat/navyhub-operational-modules fast-forwarded c19cf7b → e863de7; production deployment
  dpl_9R2BCKfhV7EKjJKPc4XgLD8Xow2v created from Preview dpl_9bV2gtJUzcqq5rwYdtsbXXBQapZs (target production).
- Open owner question (not changed): the existing policy personnel_delete_manage still lets Admin/Komandan delete
  personnel rows through the API although the UI has no delete button.

### 2026-11-30 — Versi 2.1.4 release follow-up (verification completed)
- Production archive RLS after the apply: `supabase/tests/20261130_archive_rls_tests_postapply.sql` (post-apply variant
  of the 209-case script: inline migration and before/after snapshot removed, S-05 checks the live navyhub-files bucket
  and its 4 policies, S-09 live function bodies = repo migration, S-10 migration recorded as version 20261130041138
  `archive_documents`) — **211/211 pass**, one BEGIN…ROLLBACK batch. Before/after: archive_documents 0/0, arsip-kapal
  objects 0/0, auth.users 3/3, profiles 3/3, audit_logs max(id) 606/606; 0 fixture rows left (only the audit_logs id
  sequence advanced, which ROLLBACK cannot undo).
- Demo DB: stored seed functions demo_seed_1..5 refreshed from seed.sql parts 2–6 (migrations
  alnav_demo_seed_refresh_part_2..6); md5(prosrc) of demo_seed_1..6 now equals the bodies in supabase/demo/seed.sql, so
  demo_reset() keeps the real Komandan data. No seed/reset was triggered; live demo rows unchanged.

## 2026-11-30 — Versi 2.1.5 (branch `versi-2-1-5`): Personel urut pangkat, rantai Laporan Kesiapan, Perintah Malam, Pengumuman, Rencana Bekal Ulang, sensor onboard, daftar referensi
Owner request (30 Nov 2026): NRP dan Periode personel dapat diubah/diinput, urut otomatis dari pangkat tertinggi; dari analisis tesis, terapkan yang berguna tanpa merusak aplikasi (hasil/klaim tesis dan desain PHP/LAN-nya tidak dipakai). Aturan: hanya penambahan; layar, tabel, policy dan bentuk API lama tidak diubah.
- **Personel:** daftar selalu urut pangkat (Laksamana → Kld), lalu TMT pangkat, TMT masuk, nama; "No." = posisi urutan (sequence_no tersimpan tidak diubah). Admin/Komandan: dialog "Tambah personel"/"Ubah" (Nama, Pangkat, NRP, Jabatan, Departemen, Periode bulan → `roster_period` tanggal 1, TMT, kolom pribadi opsional). Akun lain tetap membaca `personnel_directory` (tanpa akses baru; dalam satu pangkat diurut nama karena direktori tidak memuat TMT). Tanpa perubahan skema. `src/app/rankOrder.ts` + `rankOrder.test.mjs`.
- **Kondisi Teknis:** tab "Kerusakan & Aset" (lama, tidak diubah) · "Laporan Kesiapan" (Draf → Diajukan kepala departemen → Diketahui Komandan, lalu terkunci; selama belum Diketahui, Kepala Departemen/Admin dapat "Tarik kembali" ke draf; snapshot kerusakan terbuka dan stok di bawah minimum saat diajukan; divisi tetap per departemen, lihat keputusan pemilik di bawah) · "Rakit Penolong" (lokasi, kapasitas, jadwal servis, chip "Servis lewat"/"Servis ≤30 hari"). Dasbor: ubin "Kesiapan Kapal" (Komandan/Admin).
- **Logbook:** tab ke-4 "Perintah Malam" (Komandan/Admin menulis draf dan menerbitkan; setelah terbit tidak dapat diubah; awak menandai "Sudah dibaca"); tampilan Komandan menampilkan status Perintah Malam terakhir. Jaga Laut: bagian lipat "Pasang Surut & Arus" (input manual + tempel CSV dengan pratinjau; tanpa data bawaan).
- **Dasbor:** kartu "Pengumuman" (5 terbaru, Penting di atas; buat oleh Admin/Komandan/Perwira; hapus oleh pembuat atau Admin/Komandan).
- **Stok & Logistik:** tab "Rencana Bekal Ulang" (draf dari stok nyata: di bawah minimum → minimum − stok; tangki utama < 70% → kapasitas − stok; setiap baris dapat diubah; Ajukan → Disetujui Komandan → terkunci; selama belum disetujui, penyusun yang berhak mengajukan dapat "Tarik kembali" ke draf).
- **Sensor onboard:** `/api/gps` jalur perangkat keras (token) menerima `sensors` dan/atau `nmea` (HDT → haluan gyro; DPT/DBT → kedalaman; MDA/MWV → cuaca) lewat `public.ingest_vessel_sensor` (service_role saja). Respons GPS lama tidak berubah; kunci opsional baru `sensors`. Haluan tampil hanya dari gyro ≤ 120 detik ("Haluan · Gyro"), selain itu "—"; COG tidak pernah dipakai sebagai haluan; selama "Simulasi navigasi" berjalan, haluan/kedalaman/cuaca berasal dari kalimat NMEA simulasi berlabel "SIMULASI NMEA" yang tidak pernah disimpan (lihat keputusan pemilik di bawah). Kedalaman/cuaca ≤ 10 menit. Lihat `docs/ALNAV-DMS-SENSOR-INGEST.md`; uji `node src/app/nmea.test.mjs`, `node src/app/nmeaSim.test.mjs`.
- **Migrasi produksi (BELUM diterapkan, perlu persetujuan pemilik):** `20261130120000_v215_readiness_night_notices.sql`, `20261130120100_v215_resupply_reference.sql`, `20261130120200_v215_sensor_readings.sql` — hanya tabel/fungsi/policy baru, RLS untuk `authenticated`, audit trigger. Uji `supabase/tests/20261130_v215_rls_tests.sql` (487 kasus): sebelum keputusan pemilik 373 kasus lulus di produksi dalam `BEGIN … ROLLBACK` (3 bagian setara); setelahnya bagian yang berubah lulus di produksi (D1 laporan kesiapan + divisi 159/159, D2 rencana bekal ulang 131/131, S struktur/grant/hanya-penambahan ketiga migrasi 11/11) dan seluruh file 487/487 di PostgreSQL 16 lokal; tidak ada yang tersimpan. Kode aman dideploy sebelum atau sesudah migrasi: tanpa tabel, layar menampilkan "… belum aktif di database ini." dan sensor "—".
- **Demo:** `supabase/demo/v215.sql` (belum diterapkan ke `rjuldxmnfljslehxzsom`), proxy `/api/demo` dan mesin offline mendukung tabel baru; isi contoh fiktif bertanda "(demo)".
- **Verifikasi:** `npm run typecheck`, build dengan env tiruan, `node src/app/rankOrder.test.mjs`, `node src/app/nmea.test.mjs`, `node src/app/nmeaSim.test.mjs`, smoke Playwright di `?demo=local`. Belum: Preview Vercel, uji peran dengan login nyata, migrasi di DB mana pun.
- **Gabungan rilis produksi 2.1.4 ke `versi-2-1-5` (30 Nov 2026):** editor Personel memakai versi 2.1.4 yang sudah direview dan ada di produksi (`PersonnelEditor.tsx`, `rankOrder.ts`/`rankOrder.test.mjs`, `styles/people.css`: perbaikan FUX-1 `rowsTable`/`loadSeq` di `page.tsx` + prop `loaded` di `PersonnelPanel`, pil kunci dua bagian `dg-ppl-lock-part` dan `dg-ppl-period`); `PeopleDialog` dan CSS Perintah Malam/Pasang Surut tetap dipakai `NightOrders.tsx`/`TideTable.tsx`. Kunci Komandan demo hanya satu aturan, yaitu aturan 2.1.4: `demoPersonnelFilterHitsKomandan` di `src/app/demo/dataset.ts` (proxy + mesin offline) dan `supabase/demo/komandan-lock.sql` (database); salinan sementara 2.1.5 di `dataset.ts` dan `v215.sql` dihapus. Urutan SQL demo: schema → functions → seed → archive → komandan-lock → v215. Semua fitur 2.1.5 di `page.tsx`, proxy dan mesin offline tetap.
- **Keputusan pemilik (30 Nov 2026), diterapkan di 2.1.5:**
  - **Struktur organisasi:** tetap 4 departemen; divisi tetap `src/app/orgDivisions.ts`: OPS → Senbah, Navkom · SIN → MPK, MB · LOG → Minlog · EKA → belum ada divisi (laporan tingkat departemen saja). Hanya singkatan resmi; tidak ada kepanjangan yang dikarang. Bukan Divisi jaga A/B/C (tidak berubah). DB: `readiness_reports.division` tetap boleh null (= "Tingkat departemen"); CHECK `readiness_reports_division_check` hanya menerima pasangan di atas; trigger memangkas spasi, mengubah '' menjadi null dan menyamakan ejaan huruf (mis. 'navkom' → 'Navkom'); nilai lain → 23514 "Divisi tidak sesuai struktur organisasi departemen."; indeks unik (tanggal, departemen, divisi tanpa beda huruf) tetap. UI Laporan Kesiapan: pilihan "Tingkat departemen" + divisi departemen (DEPEKA: catatan "DEPEKA belum memiliki divisi; laporan tingkat departemen."); kartu departemen berisi satu baris per divisi + baris tingkat departemen dengan status laporan, atau "Belum melapor"/"—"; cek duplikat memakai ejaan baku. Ubin "Kesiapan Kapal" tetap hanya menghitung laporan diajukan/diketahui.
  - **Tarik kembali:** laporan kesiapan `update({status:'draft'}).eq('id').eq('unit_id').eq('status','diajukan').select('id')` oleh Admin atau Kepala Departemen laporan itu (akun aktif non-peninjau); rencana bekal ulang `update({status:'draf'})…eq('status','diajukan')` oleh akun yang berhak mengajukan rencana itu (Admin, akun DEPLOG, atau Kepala Departemen tersebut; non-peninjau). Trigger mengosongkan tanda pengajuan (dan snapshot laporan; dihitung ulang saat diajukan kembali), menolak perubahan isi dalam update yang sama (42501), dan mencatat baris audit. Tanpa hak → 0 baris (UI: "… tidak dapat ditarik kembali (sudah diproses atau Anda tidak berwenang)."); Komandan yang bukan Kepala Departemen/pengelola rencana → 42501 karena ia memang boleh memperbarui laporan/rencana yang diajukan (untuk Diketahui/Disetujui). "Diketahui"/"Disetujui" tetap final. Tombol "Tarik kembali" dengan dialog konfirmasi (Portal, focus trap, Escape, target 44 px) hanya untuk akun yang berhak.
  - **Simulasi NMEA:** `src/app/nmeaSim.ts` (murni, deterministik; uji `node src/app/nmeaSim.test.mjs`) membuat `$HEHDT`, `$SDDPT`, `$SDDBT`, `$WIMDA`, `$WIMWV` dengan checksum XOR dari keadaan simulasi; `NavRuntime.tsx` menguraikannya dengan parser yang sama dengan ingest (`parseNmeaSentence`) setiap tick dan menyediakan `simSensors`/`simNmea` (memori saja; `sensors` nyata terpisah dan tidak berubah). Label "Haluan · Gyro (SIMULASI NMEA)", chip "SIMULASI NMEA" dan daftar lipat "Kalimat NMEA (simulasi)". Tidak pernah dikirim ke `/api/gps` atau ditulis ke `vessel_sensor_readings` (produksi maupun demo). Kartu Telemetri dasbor dan model 3D mengikuti simulasi; kartu Jaga Laut hanya data nyata di produksi, nilai simulasi berlabel hanya di demo web. Di navyhub.app nilai simulasi muncul hanya selama "Simulasi navigasi" dijalankan.
  - **Kunci data Komandan di demo:** tetap aturan 2.1.4 (`komandan-lock.sql`, proxy, mesin offline, pil "Data asli · terkunci di demo" di `PersonnelEditor.tsx`); `supabase/demo/v215.sql` hanya memeriksa trigger kunci sudah terpasang (WARNING bila belum) dan tidak mengubah/menghapus personel.
- **Perbaikan review UX 2.1.5 (30 Nov 2026):**
  - **UX-1 fokus papan ketik:** `src/app/focusReturn.ts` (baru) dipakai `OpsDialog` (Readiness.tsx) dan `PeopleDialog` (PersonnelEditor.tsx): saat dialog ditutup fokus kembali ke tombol pembuka, atau ke `returnFocus()` bila tombol itu sudah hilang/nonaktif; setelah proses gagal (dialog tetap terbuka) fokus kembali ke tombol terakhir di dialog paling atas. Modul memanggil `useFocusAfterReload` saat aksi berhasil sehingga setelah daftar dimuat ulang fokus pindah ke kartu yang diperbarui (`data-focus-id`), kartu departemen, atau catatan status (Tarik kembali laporan/rencana, Ajukan, Diketahui Komandan, Terbitkan, Sudah dibaca, Simpan draf Perintah Malam, hapus). Tab berikutnya tidak lagi melompat ke menu samping.
  - **UX-2:** daftar Rencana Bekal Ulang menampilkan "0 baris" untuk rencana tanpa baris; "— baris" hanya bila jumlah baris gagal dimuat.
  - **UX-3 (demo web saja):** kueri tabel 2.1.5 menambah `is_seed` hanya bila `IS_WEB_DEMO`; baris contoh tidak menampilkan Hapus/Hapus draf dan diberi tanda "Contoh" (`.dg-seed-chip`, sama dengan Pusat Arsip). Kueri produksi tidak berubah. Tidak ada perubahan migrasi, uji RLS atau `supabase/demo/v215.sql`.
  - **Uji:** produksi `BEGIN … ROLLBACK` D1 159/159, D2 131/131, S 11/11 (lihat butir migrasi); demo DB lokal (PostgreSQL 16, urutan README) 203/203 + seed SQL = dataset 24/24; mesin offline/proxy/supabase-js 203/203; `test-personnel.mjs` 50/50, `test-archive.mjs` 149/149; smoke Playwright delta di `?demo=local` 88/88 (telemetri dasbor + model 3D + Jaga Laut dengan SIMULASI NMEA dan checksum kalimat, baris divisi dan pilihan divisi per departemen, cek duplikat, Tarik kembali + ajukan ulang laporan dan rencana, kunci baris Komandan, semua modul tanpa galat konsol, tanpa overflow horizontal di 390/820/1180/1440). Belum: migrasi di DB mana pun, `v215.sql` di demo `rjuldxmnfljslehxzsom`, Preview Vercel, uji peran dengan login nyata.
- **Demo DB (30 Nov 2026):** `supabase/demo/v215.sql` applied unchanged to rjuldxmnfljslehxzsom as `alnav_demo_v215`
  (version 20261130070013, stored md5 = repo file). `demo_ensure_v215()` seeded today's 4 department-level + 5 division
  readiness rows; all 9 tables RLS on, service_role only, vessel_sensor_readings empty; Komandan lock trigger unchanged.
  Preview READY: commit f7376f7, dpl_2LXBEHHJKhBEjCK9xM1oFxezsVrb. Production migrations still NOT applied.

### 2026-11-30 — Versi 2.1.5 released to production (owner: "Siap" → confirmed "Ya, rilis produksi")
- Owner decision at release: keep the existing personnel delete policy (personnel_delete_manage) unchanged.
- Production DB: three additive migrations applied in order via MCP, each stored text md5 = repo file:
  v215_readiness_night_notices (20261130070621), v215_resupply_reference (20261130070828),
  v215_sensor_readings (20261130070908). Post-check: 9 new tables with RLS on, no anon grants, all empty;
  public.ingest_vessel_sensor SECURITY DEFINER, EXECUTE for service_role only (same as ingest_vessel_gps). Existing
  row counts unchanged (personnel 39, profiles 3, inventory_items 17, maintenance_assets 1, vessel_gps_positions 1,
  archive_documents 0, audit_logs 352). No existing function was replaced.
- Deploy: feat/navyhub-operational-modules fast-forwarded e863de7 → 5ac43f8; production deployment
  dpl_7oe3bE8HxVuHF1NRMVi9ywkX1ZkY created from Preview dpl_GhakMNH5YJ5rix7xcXLGRmPfF4QG (target production).
- Note: the archive_documents migration recorded in production (20261130041138) was sent without the long header
  comments of the repo file (10,518 vs 19,227 bytes); the SQL statements are identical (post-apply S-09: function
  bodies = repo file).
- Follow-up (not done, optional): extend supabase/functions/admin-manage-user LINKS with the new actor columns. Not
  required for history safety: every new table writes audit_logs (actor_id is already in LINKS), and FKs to profiles
  make a hard delete fail safely instead of losing history.

## 2026-11-30 — Versi 2.1.6 (branch `versi-2-1-6`): pembersihan tampilan, Rencana Bekal Ulang & Rakit Penolong dihapus (termasuk tabelnya), Komandan demo tidak dikunci, NRP demo tanpa "DEMO"
Owner request (30 Nov 2026, "Kerjakan langsung"); pembaruan pemilik di hari yang sama: "Tabelnya di database tetap dihapus, tidak dipakai lagi, supaya tidak penuh." Hal lain dari 2.1.5 tidak berubah.
- **Teks simulasi (1–4):** catatan kecil simulasi tidak ditampilkan lagi — kedalaman "Simulasi NMEA $SDDPT/$SDDBT, di bawah transduser — bukan echo sounder kapal · waktu", cuaca "Simulasi NMEA $WIMDA — bukan stasiun cuaca kapal; …" (`SensorReadout.tsx`) dan catatan setara di panel Telemetri model 3D (`VesselModel3D.tsx`, hanya tampilan); catatan haluan simulasi "Simulasi NMEA $HEHDT — bukan data kapal." menjadi kosong di `haluanView` (`NavRuntime.tsx`) dan Telemetri dasbor, `SensorReadout`, Jaga Laut dan model 3D tidak merender catatan kosong. Paragraf di bawah kartu Telemetri dasbor ("Haluan, kedalaman dan cuaca dari kalimat NMEA simulasi …; N posisi tersimpan. …") dihapus di semua mode (`DashboardHome.tsx`; kueri hitungan `vessel_gps_positions` ikut dihapus); sumber posisi nyata kini di label Posisi dan catatan haluan data nyata ("Gyro kapal · waktu" / "Memerlukan gyro/AHRS; COG bukan haluan.") di kotak Haluan. Daftar lipat "Kalimat NMEA (simulasi)" dihapus (konteks `simNmea` dihapus); simulator `nmeaSim.ts` dan penguraian lewat `parseNmeaSentence` tetap, nilai tetap berasal dari kalimat NMEA simulasi. Catatan data nyata (echo sounder, "Belum ada data … ≤ 10 menit") tidak berubah. Penanda simulasi yang tetap: chip "SIMULASI NMEA", "Posisi simulasi (DEMO)", pil "Simulasi (DEMO)", chip "Simulasi berjalan (DEMO)". Lihat `docs/ALNAV-DMS-SENSOR-INGEST.md` § Simulasi NMEA.
- **Catatan kontrol (5):** "Keduanya tetap berjalan saat Anda pindah modul, sampai dihentikan. Di HP, mengunci layar atau menutup browser bisa menghentikan pengiriman GPS." dihapus dari `NavControls`.
- **Rencana Bekal Ulang (6):** dihapus dari aplikasi. Stok & Logistik kembali hanya `StockWorkspace` (tanpa bar tab); `Resupply.tsx` dihapus, `requestOpsTab` hanya untuk `NAVYMAINT`, gaya `.dg-ops-plan*`/`.dg-ops-line*`/`.dg-ops-qtybox`/`.dg-ops-seg`/`.dg-ops-pick`/`.dg-ops-addrow`/`.dg-ops-status`/`.dg-ops-dl` dihapus dari `styles/ops.css` (`.dg-ops-nbtn` tetap untuk Pengumuman).
- **Rakit Penolong (7):** dihapus dari aplikasi. Kondisi Teknis: tab "Kerusakan & Aset" | "Laporan Kesiapan"; `KondisiTeknisTabs` dipindah ke `src/app/KondisiTeknisTabs.tsx`, `Liferafts.tsx` dihapus, gaya `.dg-ops-raft*`/`.dg-ops-cond`/`.dg-ops-due`/`.dg-ops-bad`/`.dg-ops-warn` dan pilihan `is-ok`/`is-warn` dihapus. Tidak ada kode klien (di luar demo yang juga diperbarui) yang masih membaca `resupply_plans`, `resupply_plan_items` atau `liferafts`.
- **Komandan demo tidak dikunci (8):** pil "Data asli · terkunci di demo" (`PersonnelEditor.tsx`, gaya `.dg-ppl-lock*` di `styles/people.css` ikut dihapus), kunci proxy (`/api/demo`) dan kunci mesin offline (`src/app/demo/dataset.ts`, `data.ts`) dihapus; baris Komandan diubah seperti baris lain. `supabase/demo/v216.sql` (berpenjaga, idempoten) menghapus trigger `demo_lock_komandan_personnel` dan fungsi `private.demo_lock_komandan_personnel()`. `komandan-lock.sql` tetap di repo tetapi ditandai digantikan (README: jangan dijalankan). Nama/pangkat Komandan di dataset/seed tidak berubah; NRP Komandan tetap kosong.
- **NRP demo tanpa "DEMO" (9):** NRP fiktif menjadi angka biasa (`nrpOf` → mis. "10413") di mesin offline dan `supabase/demo/seed.sql`; `v216.sql` memperbarui baris demo DB yang memuat NRP fiktif yang sama (`personnel.nrp`, `phst_daily_orders.duty_officer_nrp`, `private.demo_duty_roster.duty_officer_nrp`, dan kolom lain yang ditemukan). Nomor lot "DEMO-LOT-…" bukan NRP dan tidak diubah.
- **Dasbor & menu samping (10–13):** "Lambung baja kekuatan tinggi · bangunan atas aluminium" tidak ditampilkan; kartu akun di menu samping tidak menampilkan baris peran untuk Admin ("Master GPS · full access"; label peran lain dan Administration tidak berubah); "Demo web · data fiktif" tidak ditampilkan (label kapal di menu samping kini "Satuan Kapal Cepat · Koarmada I" juga di demo; catatan sumber Personel di demo "Tersimpan bersama untuk semua pengunjung" / "Hanya tersimpan sementara di browser ini"; Lingkungan di dasbor "Demo"); chip kecil "DEMO" dan banner demo tetap. Judul dasbor hanya tanggal (awalan "Ringkasan KRI ALAMANG-644 · " dihapus).
- **Tabel dihapus (14, keputusan pemilik):** produksi — migrasi baru `supabase/migrations/20261130140000_v216_drop_resupply_liferafts.sql` (BELUM diterapkan; dipasang oleh sesi utama saat rilis SETELAH aplikasi 2.1.6 live, karena aplikasi 2.1.5 masih membaca tabel itu). Migrasi menolak berjalan (exception, tidak ada yang dihapus) bila salah satu dari tiga tabel berisi baris; menghapus tanpa CASCADE dengan urutan `resupply_plan_items`, `resupply_plans`, `liferafts`, lalu fungsi yang hanya dipakai tabel itu (asal: `20261130120100_v215_resupply_reference.sql`, diperiksa dengan pg_depend/prosrc); `tide_entries`, `readiness_reports`, `night_orders`, `night_order_acks`, `crew_notices`, `vessel_sensor_readings`, `ingest_vessel_sensor` dan semua helper bersama tetap. Rollback: jalankan ulang bagian rencana bekal ulang/rakit penolong dari `20261130120100`. Uji `supabase/tests/20261130_v216_drop_tests.sql` (BEGIN … ROLLBACK, termasuk penjaga baris dalam savepoint). Demo — `supabase/demo/v216.sql` juga menghapus tabel demo `resupply_plans`, `resupply_plan_items`, `liferafts` beserta trigger/fungsi khusus demo dan mengganti `public.demo_ensure_v215()` / `public.demo_reset_v215()` agar tidak lagi merujuknya; daftar izin proxy, mesin offline dan pembangun seed dataset tidak lagi memuat tabel ini. Dua ringkasan contoh Laporan Kesiapan demo yang menyebut "rencana bekal ulang" diganti ("Pengisian ulang HSD sedang dijadwalkan." / "… menunggu pengadaan.") di `dataset.ts` dan `demo_ensure_v215()`; `v216.sql` juga mengganti teks itu pada baris contoh yang sudah ada. `supabase/demo/README.md` dan `docs/ALNAV-DMS-WEB-DEMO.md` diperbarui.
- **Verifikasi bagian UI:** `npm run typecheck` bersih; `node src/app/nmea.test.mjs` dan `node src/app/nmeaSim.test.mjs` lulus. Hasil uji migrasi/demo, build, smoke Playwright (390/820/1180/1440, `?demo=local`, `?login=1`) dan Preview dicatat pada rilis. Belum: migrasi di DB mana pun, `v216.sql` di demo `rjuldxmnfljslehxzsom`, Preview Vercel, rilis produksi.
- **Verifikasi integrasi (lokal):** `npm run typecheck` bersih; rankOrder 7/7, nmea 17/17, nmeaSim 11/11, `supabase/demo/test-personnel.mjs` 52/0, `test-archive.mjs` 149/0; build dengan env tiruan sukses. Smoke Playwright 238/238 (`?demo=local` pada 390/820/1180/1440: tak satu pun teks yang dihapus ada di DOM, chip DEMO/"Simulasi berjalan (DEMO)"/"SIMULASI NMEA" tetap tampil, haluan/kedalaman/cuaca terisi selama simulasi, Stok hanya `StockWorkspace`, tab Kondisi Teknis tepat "Kerusakan & Aset" | "Laporan Kesiapan", baris Komandan punya Ubah dan tersimpan, NRP tanpa "DEMO", semua modul tanpa galat konsol dan tanpa luapan horizontal; `?login=1` Admin dengan Supabase tiruan: kartu akun tanpa baris peran, tanpa label "Demo web", tidak ada permintaan ke `resupply_plans`/`resupply_plan_items`/`liferafts`). Chunk klien `.next/static` dan bundel server bersih dari semua teks yang dihapus dan nama tabel yang dihapus (tersisa hanya `DEMO-644`/`DEMO-LOT-…`, bukan NRP). `v216.sql` (termasuk penggantian ringkasan contoh) diuji pada PostgreSQL 16 lokal sekali pakai lalu dihapus.
- **Demo DB (30 Nov 2026):** applied to rjuldxmnfljslehxzsom: `alnav_demo_seed_refresh_216` (seed.sql parts 2–7, seed
  function md5 = repo) and `alnav_demo_v216` (supabase/demo/v216.sql). Verified: Komandan lock trigger gone, 0 NRPs with
  "DEMO-" (38 plain), resupply_plans/resupply_plan_items/liferafts dropped, tide_entries/readiness_reports kept.
  Production: migration 20261130140000 NOT applied (release step after the 2.1.6 app is live).

### 2026-11-30 — Versi 2.1.6 released to production (owner: "Produksi")
- Deploy: feat/navyhub-operational-modules fast-forwarded 5ac43f8 → c3d9eee; production deployment
  dpl_3hwCvpVymqoYtawPn5TR1yH1uU8J created from Preview dpl_7zGU4GpGxJUkPizYDY3vpHgQvyCX (commit 2d3cf65; c3d9eee differs
  only in docs/memory).
- Production DB (after the app was live): pre-check resupply_plans/resupply_plan_items/liferafts = 0/0/0 rows; migration
  v216_drop_resupply_liferafts (repo 20261130140000) applied as version 20261130094344 after the owner's confirmation.
  Post-check: the 3 tables and 4 functions are gone; tide_entries + guard_tide_entry and every other 2.1.5 table kept;
  personnel 39, inventory_items 17, profiles 3 unchanged.
