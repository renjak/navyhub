-- >>> BAGIAN 1/8 — header, penjaga, templat demo_ensure_today() <<<
-- =====================================================================================
-- ALNAV DMS — SEED DATABASE DEMO (DIBUAT OTOMATIS — jangan diedit manual)
-- Sumber: src/app/demo/dataset.ts · generator: supabase/demo/gen-seed.ts
--   node --experimental-strip-types supabase/demo/gen-seed.ts
-- Target: HANYA proyek Supabase demo (rjuldxmnfljslehxzsom). Jalankan setelah schema.sql dan
-- functions.sql. Seluruh isi FIKTIF. Tanggal/waktu relatif terhadap hari ini (WIB) melalui
-- private.demo_day()/private.demo_ts(), sehingga public.demo_reset() selalu menghasilkan
-- data dengan hari ini sebagai hari terakhir. File ini tidak berisi perintah destruktif di
-- tingkat atas: mengisi hanya bila kosong; reset penuh lewat public.demo_reset().
-- Dibuat pada hari WIB 2026-11-30: rotasi Perwira Jaga/varian log mengikuti tanggal ini (aturan
-- yang sama dengan demo_ensure_today); buat ulang file ini pada hari penerapan.
-- File ini terdiri atas 8 BAGIAN, masing-masing diawali baris "-- >>> BAGIAN k/8".
-- Jalankan seluruh file sekaligus, ATAU terapkan setiap bagian sebagai migrasi terpisah secara
-- berurutan (mis. alnav_demo_seed_1 … alnav_demo_seed_8). Data baru terisi pada bagian terakhir.
-- Jumlah baris: units=1, departments=4, profiles=7, personnel=39, inventory_items=31, stock_movements=23, maintenance_assets=26, maintenance_records=7, phst_daily_orders=7, phst_checklist_items=84, phst_commander_reviews=5, activity_logs=147, sea_watch_rotations=6, daily_watch_assignments=7, daily_watch_reports=6, checklists=0, checklist_items=0, checklist_runs=0, checklist_responses=0, phst_templates=0, phst_schedule_items=0, phst_execution_records=0, phst_verifications=0, audit_logs=0
-- =====================================================================================

do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null or to_regproc('public.ingest_vessel_gps') is not null then
    raise exception 'STOP: database ini tampak seperti PRODUKSI ALNAV DMS.';
  end if;
  if to_regclass('public.demo_meta') is null or to_regproc('public.demo_reset') is null then
    raise exception 'STOP: jalankan schema.sql dan functions.sql demo lebih dulu (hanya di proyek demo).';
  end if;
end
$guard$;

-- ---------- templat untuk public.demo_ensure_today() ----------
insert into private.demo_duty_roster (idx, personnel_id, officer_profile_id, duty_officer, duty_officer_nrp, duty_division, duty_nco, duty_messenger, duty_attire, situation, readiness_level, main_task, source_file) values
  (0, '6440d3a0-0001-4000-8000-000000000003', '6440d3a0-0000-4000-8000-0000000000a3', 'Lettu Laut (P) Dimas Saputra', 'DEMO-10426', 'Divisi A', 'Serka Mes Lukman Nugraha', 'Kld Bah Ilham Maulana', 'PDH + Pet', 'Kapal sandar di dermaga pangkalan (demo)', 'Tingkat III (demo)', 'Binpang / Tapkonis (demo)', 'PHST-DEMO.docx'),
  (1, '6440d3a0-0001-4000-8000-000000000004', '6440d3a0-0000-4000-8000-0000000000a4', 'Letda Laut (T) Rizky Hidayat', 'DEMO-10439', 'Divisi B', 'Sertu Bah Nanda Setiawan', 'Kld Mes Krisna Nugraha', 'PDL + Baret', 'Kapal sandar di dermaga pangkalan (demo)', 'Tingkat III (demo)', 'Binpang / Tapkonis (demo)', 'PHST-DEMO.docx'),
  (2, '6440d3a0-0001-4000-8000-000000000005', '6440d3a0-0000-4000-8000-0000000000a5', 'Letda Laut (E) Yoga Prasetyo', 'DEMO-10452', 'Divisi C', 'Serda Mes Oki Susanto', 'Kld Bah Eko Purnomo', 'PDU + Pet', 'Kapal sandar di dermaga pangkalan (demo)', 'Tingkat III (demo)', 'Binpang / Tapkonis (demo)', 'PHST-DEMO.docx')
on conflict (idx) do update set personnel_id = excluded.personnel_id, officer_profile_id = excluded.officer_profile_id, duty_officer = excluded.duty_officer, duty_officer_nrp = excluded.duty_officer_nrp, duty_division = excluded.duty_division, duty_nco = excluded.duty_nco, duty_messenger = excluded.duty_messenger, duty_attire = excluded.duty_attire, situation = excluded.situation, readiness_level = excluded.readiness_level, main_task = excluded.main_task, source_file = excluded.source_file;

insert into private.demo_phst_template (seq, scheduled_time, activity_text) values
  (1, '05:30:00', 'Selesai waktu istirahat malam'),
  (2, '06:00:00', 'Olahraga pagi'),
  (3, '07:00:00', 'Apel pagi'),
  (4, '07:30:00', 'Pemeriksaan alat teknis dan senjata'),
  (5, '08:00:00', 'Upacara penaikan bendera'),
  (6, '10:00:00', 'Waktu istirahat minum'),
  (7, '12:00:00', 'Istirahat siang'),
  (8, '13:30:00', 'Apel siang'),
  (9, '16:00:00', 'Perawatan dan kebersihan kapal'),
  (10, '18:00:00', 'Upacara penurunan bendera'),
  (11, '19:00:00', 'Apel divisi jaga'),
  (12, '22:00:00', 'Pembatasan lampu penerangan')
on conflict (seq) do update set scheduled_time = excluded.scheduled_time, activity_text = excluded.activity_text;

insert into private.demo_day_logs (variant, sort, category, activity_time, title, description) values
  (0, 1, 'A. SITUASI', null, 'Posisi', 'Kapal sandar di dermaga pangkalan (demo)'),
  (0, 2, 'A. SITUASI', null, 'Tingkat kesiagaan', 'Tingkat III (demo)'),
  (0, 3, 'B. TUGAS POKOK', null, 'Tugas Pokok', 'Binpang / Tapkonis (demo)'),
  (0, 4, 'C. UMUM', '05:30:00', 'Selesai waktu istirahat malam', ''),
  (0, 5, 'C. UMUM', '06:00:00', 'Olahraga pagi', ''),
  (0, 6, 'C. UMUM', '07:00:00', 'Apel pagi', ''),
  (0, 7, 'C. UMUM', '07:30:00', 'Pemeriksaan alat teknis dan senjata', ''),
  (0, 8, 'C. UMUM', '08:00:00', 'Upacara penaikan bendera', ''),
  (0, 9, 'C. UMUM', '10:00:00', 'Waktu istirahat minum', ''),
  (0, 10, 'C. UMUM', '12:00:00', 'Istirahat siang', ''),
  (0, 11, 'C. UMUM', '13:30:00', 'Apel siang', ''),
  (0, 12, 'C. UMUM', '16:00:00', 'Perawatan dan kebersihan kapal', ''),
  (0, 13, 'C. UMUM', '18:00:00', 'Upacara penurunan bendera', ''),
  (0, 14, 'C. UMUM', '19:00:00', 'Apel divisi jaga', ''),
  (0, 15, 'C. UMUM', '22:00:00', 'Pembatasan lampu penerangan', ''),
  (0, 16, 'D. KHUSUS', null, 'OPS', 'Kegiatan:
• Olahraga pagi di geladak
• Latihan peran kebakaran'),
  (0, 17, 'D. KHUSUS', null, 'SIN', 'Kegiatan:
• Perawatan mesin bantu
• Pengecekan level oli mesin utama'),
  (0, 18, 'D. KHUSUS', null, 'EKA', 'Kegiatan:
• Uji fungsi radio VHF'),
  (0, 19, 'D. KHUSUS', null, 'LOG', 'Kegiatan:
• Penerimaan air tawar di dermaga'),
  (0, 20, 'F. LAIN-LAIN', null, 'Waspada terhadap tamu yang keluar masuk kapal', ''),
  (0, 21, 'F. LAIN-LAIN', null, 'Tingkatkan kewaspadaan bahaya kebakaran', ''),
  (1, 1, 'A. SITUASI', null, 'Posisi', 'Kapal sandar di dermaga pangkalan (demo)'),
  (1, 2, 'A. SITUASI', null, 'Tingkat kesiagaan', 'Tingkat III (demo)'),
  (1, 3, 'B. TUGAS POKOK', null, 'Tugas Pokok', 'Binpang / Tapkonis (demo)'),
  (1, 4, 'C. UMUM', '05:30:00', 'Selesai waktu istirahat malam', ''),
  (1, 5, 'C. UMUM', '06:00:00', 'Olahraga pagi', ''),
  (1, 6, 'C. UMUM', '07:00:00', 'Apel pagi', ''),
  (1, 7, 'C. UMUM', '07:30:00', 'Pemeriksaan alat teknis dan senjata', ''),
  (1, 8, 'C. UMUM', '08:00:00', 'Upacara penaikan bendera', ''),
  (1, 9, 'C. UMUM', '10:00:00', 'Waktu istirahat minum', ''),
  (1, 10, 'C. UMUM', '12:00:00', 'Istirahat siang', ''),
  (1, 11, 'C. UMUM', '13:30:00', 'Apel siang', ''),
  (1, 12, 'C. UMUM', '16:00:00', 'Perawatan dan kebersihan kapal', ''),
  (1, 13, 'C. UMUM', '18:00:00', 'Upacara penurunan bendera', ''),
  (1, 14, 'C. UMUM', '19:00:00', 'Apel divisi jaga', ''),
  (1, 15, 'C. UMUM', '22:00:00', 'Pembatasan lampu penerangan', ''),
  (1, 16, 'D. KHUSUS', null, 'OPS', 'Kegiatan:
• Latihan peran orang jatuh ke laut'),
  (1, 17, 'D. KHUSUS', null, 'SIN', 'Kegiatan:
• Pembersihan filter bahan bakar'),
  (1, 18, 'D. KHUSUS', null, 'EKA', 'Kegiatan:
• Pemeriksaan lampu navigasi'),
  (1, 19, 'D. KHUSUS', null, 'LOG', 'Kegiatan:
• Inventarisasi bahan kering'),
  (1, 20, 'F. LAIN-LAIN', null, 'Waspada terhadap tamu yang keluar masuk kapal', ''),
  (1, 21, 'F. LAIN-LAIN', null, 'Tingkatkan kewaspadaan bahaya kebakaran', ''),
  (2, 1, 'A. SITUASI', null, 'Posisi', 'Kapal sandar di dermaga pangkalan (demo)'),
  (2, 2, 'A. SITUASI', null, 'Tingkat kesiagaan', 'Tingkat III (demo)'),
  (2, 3, 'B. TUGAS POKOK', null, 'Tugas Pokok', 'Binpang / Tapkonis (demo)'),
  (2, 4, 'C. UMUM', '05:30:00', 'Selesai waktu istirahat malam', ''),
  (2, 5, 'C. UMUM', '06:00:00', 'Olahraga pagi', ''),
  (2, 6, 'C. UMUM', '07:00:00', 'Apel pagi', ''),
  (2, 7, 'C. UMUM', '07:30:00', 'Pemeriksaan alat teknis dan senjata', ''),
  (2, 8, 'C. UMUM', '08:00:00', 'Upacara penaikan bendera', ''),
  (2, 9, 'C. UMUM', '10:00:00', 'Waktu istirahat minum', ''),
  (2, 10, 'C. UMUM', '12:00:00', 'Istirahat siang', ''),
  (2, 11, 'C. UMUM', '13:30:00', 'Apel siang', ''),
  (2, 12, 'C. UMUM', '16:00:00', 'Perawatan dan kebersihan kapal', ''),
  (2, 13, 'C. UMUM', '18:00:00', 'Upacara penurunan bendera', ''),
  (2, 14, 'C. UMUM', '19:00:00', 'Apel divisi jaga', ''),
  (2, 15, 'C. UMUM', '22:00:00', 'Pembatasan lampu penerangan', ''),
  (2, 16, 'D. KHUSUS', null, 'OPS', 'Kegiatan:
• Pemeliharaan senjata ringan'),
  (2, 17, 'D. KHUSUS', null, 'SIN', 'Kegiatan:
• Uji jalan generator 2'),
  (2, 18, 'D. KHUSUS', null, 'EKA', 'Kegiatan:
• Kalibrasi tampilan radar navigasi'),
  (2, 19, 'D. KHUSUS', null, 'LOG', 'Kegiatan:
• Penerimaan bahan basah mingguan'),
  (2, 20, 'F. LAIN-LAIN', null, 'Waspada terhadap tamu yang keluar masuk kapal', ''),
  (2, 21, 'F. LAIN-LAIN', null, 'Tingkatkan kewaspadaan bahaya kebakaran', '')
on conflict (variant, sort) do update set category = excluded.category, activity_time = excluded.activity_time, title = excluded.title, description = excluded.description;

-- >>> BAGIAN 2/8 — private.demo_seed_1(): units, departments, profiles, personnel, inventory_items <<<
do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null or to_regproc('public.ingest_vessel_gps') is not null then
    raise exception 'STOP: database ini tampak seperti PRODUKSI ALNAV DMS.';
  end if;
  if to_regclass('public.demo_meta') is null or to_regproc('public.demo_reset') is null then
    raise exception 'STOP: jalankan schema.sql dan functions.sql demo lebih dulu (hanya di proyek demo).';
  end if;
end
$guard$;

-- ---------- isi data demo bagian 1/6 (dipanggil oleh private.demo_seed()) ----------
create or replace function private.demo_seed_1() returns void
language plpgsql set search_path = '' as $seed$
begin
  insert into public.units (id, code, name, unit_type, is_active, created_at) values
    ('6440d3a0-0000-4000-8000-000000000644', 'DEMO-644', 'KRI ALAMANG-644 (demo)', 'ship', true, private.demo_ts(-10339200000));

  insert into public.departments (unit_id, code, name, description, is_active, created_at) values
    ('6440d3a0-0000-4000-8000-000000000644', 'OPS', 'Operasi', 'Departemen Operasi (demo)', true, private.demo_ts(-10339200000)),
    ('6440d3a0-0000-4000-8000-000000000644', 'SIN', 'Mesin', 'Departemen Mesin (demo)', true, private.demo_ts(-10339200000)),
    ('6440d3a0-0000-4000-8000-000000000644', 'EKA', 'Elektronika', 'Departemen Elektronika (demo)', true, private.demo_ts(-10339200000)),
    ('6440d3a0-0000-4000-8000-000000000644', 'LOG', 'Logistik', 'Departemen Logistik (demo)', true, private.demo_ts(-10339200000));

  insert into public.profiles (id, full_name, rank_title, unit_id, role, is_active, created_at, updated_at, department_code, is_department_head, can_access_class_v, stock_classes) values
    ('6440d3a0-0000-4000-8000-0000000000a1', 'KABUZEN', '', '6440d3a0-0000-4000-8000-000000000644', 'admin', true, private.demo_ts(-7747200000), private.demo_ts(-2559600000), null, false, true, array['I', 'III', 'IV', 'V', 'VIII', 'IX']::text[]),
    ('6440d3a0-0000-4000-8000-0000000000a2', 'Rudi Sulistiyanto, S.T., M.M.D.S.', 'Letkol Laut (P)', '6440d3a0-0000-4000-8000-000000000644', 'commander', true, private.demo_ts(-5155140000), private.demo_ts(-2559540000), null, false, true, array['I', 'III', 'IV', 'V', 'VIII', 'IX']::text[]),
    ('6440d3a0-0000-4000-8000-0000000000a3', 'Dimas Saputra', 'Lettu Laut (P)', '6440d3a0-0000-4000-8000-000000000644', 'officer', true, private.demo_ts(-5155080000), private.demo_ts(-2559480000), 'OPS', true, true, array['I', 'III', 'IV', 'V']::text[]),
    ('6440d3a0-0000-4000-8000-0000000000a4', 'Rizky Hidayat', 'Letda Laut (T)', '6440d3a0-0000-4000-8000-000000000644', 'officer', true, private.demo_ts(-5155020000), private.demo_ts(-2559420000), 'SIN', true, false, array['I', 'III', 'IX']::text[]),
    ('6440d3a0-0000-4000-8000-0000000000a5', 'Yoga Prasetyo', 'Letda Laut (E)', '6440d3a0-0000-4000-8000-000000000644', 'officer', true, private.demo_ts(-5154960000), private.demo_ts(-2559360000), 'EKA', true, false, array['I', 'IV', 'IX']::text[]),
    ('6440d3a0-0000-4000-8000-0000000000a6', 'Bagus Santoso', 'Serka Ttu', '6440d3a0-0000-4000-8000-000000000644', 'operator', true, private.demo_ts(-5154900000), private.demo_ts(-2559300000), 'LOG', false, false, array['I', 'III', 'IV', 'VIII']::text[]),
    ('6440d3a0-0000-4000-8000-0000000000a7', 'Fajar Nugroho', 'Kopda Ekl', '6440d3a0-0000-4000-8000-000000000644', 'operator', true, private.demo_ts(-5154840000), private.demo_ts(-2559240000), 'EKA', false, false, array['I', 'IX']::text[]);

  insert into public.personnel (id, unit_id, roster_period, sequence_no, full_name, birth_place, birth_date, rank_title, nrp, tmt_entry, tmt_last_promotion, "position", education_general, education_military, education_professional, remarks, source_label, created_at, updated_at, department_code) values
    ('6440d3a0-0001-4000-8000-000000000001', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 1, 'Rudi Sulistiyanto, S.T., M.M.D.S.', null, null, 'Letkol Laut (P)', null, null, null, 'Komandan', null, null, null, null, 'Data Komandan (asli)', private.demo_ts(-10339200000), private.demo_ts(-223200000), 'OPS'),
    ('6440d3a0-0001-4000-8000-000000000002', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 2, 'Hendra Kurniawan', null, null, 'Kapten Laut (P)', 'DEMO-10413', '2008', '2022', 'Perwira Pelaksana', 'S1 (demo)', 'AAL / Sepa PK (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10339140000), private.demo_ts(-223140000), 'OPS'),
    ('6440d3a0-0001-4000-8000-000000000003', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 3, 'Dimas Saputra', null, null, 'Lettu Laut (P)', 'DEMO-10426', '2011', '2023', 'Kadep Operasi', 'S1 (demo)', 'AAL / Sepa PK (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10339080000), private.demo_ts(-223080000), 'OPS'),
    ('6440d3a0-0001-4000-8000-000000000004', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 4, 'Rizky Hidayat', null, null, 'Letda Laut (T)', 'DEMO-10439', '2014', '2024', 'Kadep Mesin', 'S1 (demo)', 'AAL / Sepa PK (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10339020000), private.demo_ts(-223020000), 'SIN'),
    ('6440d3a0-0001-4000-8000-000000000005', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 5, 'Yoga Prasetyo', null, null, 'Letda Laut (E)', 'DEMO-10452', '2017', '2025', 'Kadep Elektronika', 'S1 (demo)', 'AAL / Sepa PK (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338960000), private.demo_ts(-222960000), 'EKA'),
    ('6440d3a0-0001-4000-8000-000000000006', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 6, 'Taufik Ramadhan', null, null, 'Letda Laut (S)', 'DEMO-10465', '2020', '2021', 'Kadep Logistik', 'S1 (demo)', 'AAL / Sepa PK (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338900000), private.demo_ts(-222900000), 'LOG'),
    ('6440d3a0-0001-4000-8000-000000000007', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 7, 'Galih Firmansyah', null, null, 'Peltu Mes', 'DEMO-10478', '2006', '2022', 'Bintara Mesin', 'SMA/SMK (demo)', 'Dikmaba (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338840000), private.demo_ts(-222840000), 'SIN'),
    ('6440d3a0-0001-4000-8000-000000000008', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 8, 'Irfan Wibowo', null, null, 'Pelda Nav', 'DEMO-10491', '2009', '2023', 'Bintara Navigasi', 'SMA/SMK (demo)', 'Dikmaba (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338780000), private.demo_ts(-222780000), 'OPS'),
    ('6440d3a0-0001-4000-8000-000000000009', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 9, 'Joko Gunawan', null, null, 'Serma Ekl', 'DEMO-10504', '2012', '2024', 'Bintara Elektronika', 'SMA/SMK (demo)', 'Dikmaba (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338720000), private.demo_ts(-222720000), 'EKA'),
    ('6440d3a0-0001-4000-8000-00000000000a', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 10, 'Bagus Santoso', null, null, 'Serka Ttu', 'DEMO-10517', '2015', '2025', 'Bintara Logistik', 'SMA/SMK (demo)', 'Dikmaba (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338660000), private.demo_ts(-222660000), 'LOG'),
    ('6440d3a0-0001-4000-8000-00000000000b', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 11, 'Lukman Nugraha', null, null, 'Serka Mes', 'DEMO-10530', '2018', '2021', 'Juru Mesin', 'SMA/SMK (demo)', 'Dikmaba (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338600000), private.demo_ts(-222600000), 'SIN'),
    ('6440d3a0-0001-4000-8000-00000000000c', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 12, 'Made Simanjuntak', null, null, 'Sertu Ekl', 'DEMO-10543', '2021', '2022', 'Juru Radar', 'SMA/SMK (demo)', 'Dikmaba (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338540000), private.demo_ts(-222540000), 'EKA'),
    ('6440d3a0-0001-4000-8000-00000000000d', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 13, 'Nanda Setiawan', null, null, 'Sertu Bah', 'DEMO-10556', '2007', '2023', 'Juru Mudi', 'SMA/SMK (demo)', 'Dikmaba (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338480000), private.demo_ts(-222480000), 'OPS'),
    ('6440d3a0-0001-4000-8000-00000000000e', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 14, 'Oki Susanto', null, null, 'Serda Mes', 'DEMO-10569', '2010', '2024', 'Juru Mesin', 'SMA/SMK (demo)', 'Dikmaba (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338420000), private.demo_ts(-222420000), 'SIN'),
    ('6440d3a0-0001-4000-8000-00000000000f', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 15, 'Putu Sitompul', null, null, 'Serda Kom', 'DEMO-10582', '2013', '2025', 'Juru Komunikasi', 'SMA/SMK (demo)', 'Dikmaba (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338360000), private.demo_ts(-222360000), 'EKA'),
    ('6440d3a0-0001-4000-8000-000000000010', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 16, 'Rahmat Hakim', null, null, 'Serda Ang', 'DEMO-10595', '2016', '2021', 'Juru Tembak', 'SMA/SMK (demo)', 'Dikmaba (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338300000), private.demo_ts(-222300000), 'OPS'),
    ('6440d3a0-0001-4000-8000-000000000011', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 17, 'Sigit Tanjung', null, null, 'Kopka Mes', 'DEMO-10608', '2019', '2022', 'Juru Motor', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338240000), private.demo_ts(-222240000), 'SIN'),
    ('6440d3a0-0001-4000-8000-000000000012', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 18, 'Wahyu Siregar', null, null, 'Kopka Bah', 'DEMO-10621', '2005', '2023', 'Juru Bahari', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338180000), private.demo_ts(-222180000), 'OPS'),
    ('6440d3a0-0001-4000-8000-000000000013', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 19, 'Fajar Nugroho', null, null, 'Kopda Ekl', 'DEMO-10634', '2008', '2024', 'Juru Listrik', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338120000), private.demo_ts(-222120000), 'EKA'),
    ('6440d3a0-0001-4000-8000-000000000014', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 20, 'Zainal Pratama', null, null, 'Kopda Ttu', 'DEMO-10647', '2011', '2025', 'Juru Masak', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338060000), private.demo_ts(-222060000), 'LOG'),
    ('6440d3a0-0001-4000-8000-000000000015', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 21, 'Agus Permana', null, null, 'Koptu Bah', 'DEMO-10660', '2014', '2021', 'Juru Mudi', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10338000000), private.demo_ts(-222000000), 'OPS'),
    ('6440d3a0-0001-4000-8000-000000000016', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 22, 'Bayu Harahap', null, null, 'Koptu Mes', 'DEMO-10673', '2017', '2022', 'Juru Mesin', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337940000), private.demo_ts(-221940000), 'SIN'),
    ('6440d3a0-0001-4000-8000-000000000017', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 23, 'Dwi Lubis', null, null, 'Kopda Kes', 'DEMO-10686', '2020', '2023', 'Juru Kesehatan', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337880000), private.demo_ts(-221880000), 'LOG'),
    ('6440d3a0-0001-4000-8000-000000000018', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 24, 'Ferry Firmansyah', null, null, 'Klk Bah', 'DEMO-10699', '2006', '2024', 'Juru Bahari', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337820000), private.demo_ts(-221820000), 'OPS'),
    ('6440d3a0-0001-4000-8000-000000000019', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 25, 'Gilang Wibowo', null, null, 'Klk Mes', 'DEMO-10712', '2009', '2025', 'Juru Motor', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337760000), private.demo_ts(-221760000), 'SIN'),
    ('6440d3a0-0001-4000-8000-00000000001a', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 26, 'Hari Gunawan', null, null, 'Kls Ekl', 'DEMO-10725', '2012', '2021', 'Juru Listrik', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337700000), private.demo_ts(-221700000), 'EKA'),
    ('6440d3a0-0001-4000-8000-00000000001b', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 27, 'Ilham Maulana', null, null, 'Kld Bah', 'DEMO-10738', '2015', '2022', 'Juru Bahari', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337640000), private.demo_ts(-221640000), 'OPS'),
    ('6440d3a0-0001-4000-8000-00000000001c', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 28, 'Krisna Nugraha', null, null, 'Kld Mes', 'DEMO-10751', '2018', '2023', 'Juru Mesin', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337580000), private.demo_ts(-221580000), 'SIN'),
    ('6440d3a0-0001-4000-8000-00000000001d', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 29, 'Rizal Simanjuntak', null, null, 'Klk Ang', 'DEMO-10764', '2021', '2024', 'Juru Tembak', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337520000), private.demo_ts(-221520000), 'OPS'),
    ('6440d3a0-0001-4000-8000-00000000001e', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 30, 'Slamet Setiawan', null, null, 'Kls Kom', 'DEMO-10777', '2007', '2025', 'Juru Komunikasi', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337460000), private.demo_ts(-221460000), 'EKA'),
    ('6440d3a0-0001-4000-8000-00000000001f', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 31, 'Teguh Susanto', null, null, 'Kld Ttu', 'DEMO-10790', '2010', '2021', 'Juru Masak', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337400000), private.demo_ts(-221400000), 'LOG'),
    ('6440d3a0-0001-4000-8000-000000000020', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 32, 'Andi Sitompul', null, null, 'Kls Bah', 'DEMO-10803', '2013', '2022', 'Juru Mudi', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337340000), private.demo_ts(-221340000), 'OPS'),
    ('6440d3a0-0001-4000-8000-000000000021', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 33, 'Budi Hakim', null, null, 'Klk Mes', 'DEMO-10816', '2016', '2023', 'Juru Motor', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337280000), private.demo_ts(-221280000), 'SIN'),
    ('6440d3a0-0001-4000-8000-000000000022', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 34, 'Cahyo Tanjung', null, null, 'Kld Ekl', 'DEMO-10829', '2019', '2024', 'Juru Radar', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337220000), private.demo_ts(-221220000), 'EKA'),
    ('6440d3a0-0001-4000-8000-000000000023', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 35, 'Dedi Siregar', null, null, 'Kls Ttu', 'DEMO-10842', '2005', '2025', 'Juru Logistik', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337160000), private.demo_ts(-221160000), 'LOG'),
    ('6440d3a0-0001-4000-8000-000000000024', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 36, 'Eko Purnomo', null, null, 'Kld Bah', 'DEMO-10855', '2008', '2021', 'Juru Bahari', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337100000), private.demo_ts(-221100000), 'OPS'),
    ('6440d3a0-0001-4000-8000-000000000025', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 37, 'Fikri Pratama', null, null, 'Klk Ang', 'DEMO-10868', '2011', '2022', 'Juru Senjata', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10337040000), private.demo_ts(-221040000), 'OPS'),
    ('6440d3a0-0001-4000-8000-000000000026', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 38, 'Galih Permana', null, null, 'Kls Mes', 'DEMO-10881', '2014', '2023', 'Juru Mesin', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10336980000), private.demo_ts(-220980000), 'SIN'),
    ('6440d3a0-0001-4000-8000-000000000027', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-29), 39, 'Irfan Harahap', null, null, 'Kld Kom', 'DEMO-10894', '2017', '2024', 'Juru Komunikasi', 'SMA/SMK (demo)', 'Dikmata (demo)', null, null, 'Daftar Nominatif (demo)', private.demo_ts(-10336920000), private.demo_ts(-220920000), 'EKA');

  insert into public.inventory_items (id, unit_id, item_code, item_name, category, unit_of_measure, minimum_stock, is_active, created_at, updated_at, brand, caliber, caliber_unit, ammo_type, lot_no, manufacture_year, country_of_origin, unit_price, capacity_liters, initial_quantity, stock_ready, stock_unready, secondary_caliber, supply_class, department_code) values
    ('6440d3a0-0002-4000-8000-000000000001', '6440d3a0-0000-4000-8000-000000000644', 'BBM-01', 'HSD (solar) — tangki utama', 'BBM', 'Liter', 5000, true, private.demo_ts(-6883200000), private.demo_ts(-54000000), null, null, null, null, null, null, null, null, 20000, 9800, 9800, 0, null, 'III', 'LOG'),
    ('6440d3a0-0002-4000-8000-000000000002', '6440d3a0-0000-4000-8000-000000000644', 'BBM-SKOCI', 'Bahan Bakar Skoci', 'Bahan Bakar Skoci', 'Liter', 50, true, private.demo_ts(-6883140000), private.demo_ts(-122400000), null, null, null, null, null, null, null, null, null, 120, 120, 0, null, 'III', 'LOG'),
    ('6440d3a0-0002-4000-8000-000000000003', '6440d3a0-0000-4000-8000-000000000644', 'BBM-03', 'Oli mesin SAE 40', 'Bahan Bakar', 'Liter', 100, true, private.demo_ts(-6883080000), private.demo_ts(-558000000), null, null, null, null, null, null, null, null, null, 460, 460, 0, null, 'III', 'SIN'),
    ('6440d3a0-0002-4000-8000-000000000004', '6440d3a0-0000-4000-8000-000000000644', 'BBM-04', 'Oli hidrolik mesin kemudi', 'Bahan Bakar', 'Liter', 20, true, private.demo_ts(-6883020000), private.demo_ts(-1180620000), null, null, null, null, null, null, null, null, null, 60, 60, 0, null, 'III', 'SIN'),
    ('6440d3a0-0002-4000-8000-000000000005', '6440d3a0-0000-4000-8000-000000000644', 'AT-01', 'Air tawar — tangki utama', 'Air Tawar', 'Liter', 2000, true, private.demo_ts(-6882960000), private.demo_ts(26100000), null, null, null, null, null, null, null, null, 8000, 2220, 2220, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-000000000006', '6440d3a0-0000-4000-8000-000000000644', 'AT-02', 'Air minum galon cadangan', 'Air Tawar Cadangan', 'Galon', 10, true, private.demo_ts(-6882900000), private.demo_ts(-1180500000), null, null, null, null, null, null, null, null, null, 24, 24, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-000000000007', '6440d3a0-0000-4000-8000-000000000644', 'BB-01', 'Daging sapi beku', 'Bahan Basah', 'Kg', 20, true, private.demo_ts(-6882840000), private.demo_ts(27600000), null, null, null, null, null, null, null, null, null, 15, 15, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-000000000008', '6440d3a0-0000-4000-8000-000000000644', 'BB-02', 'Ayam potong beku', 'Bahan Basah', 'Kg', 15, true, private.demo_ts(-6882780000), private.demo_ts(-1180380000), null, null, null, null, null, null, null, null, null, 30, 30, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-000000000009', '6440d3a0-0000-4000-8000-000000000644', 'BB-03', 'Ikan segar', 'Bahan Basah', 'Kg', 10, true, private.demo_ts(-6882720000), private.demo_ts(-1180320000), null, null, null, null, null, null, null, null, null, 20, 20, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-00000000000a', '6440d3a0-0000-4000-8000-000000000644', 'BB-04', 'Sayur mayur', 'Bahan Basah', 'Kg', 15, true, private.demo_ts(-6882660000), private.demo_ts(-55800000), null, null, null, null, null, null, null, null, null, 12, 12, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-00000000000b', '6440d3a0-0000-4000-8000-000000000644', 'BB-05', 'Telur ayam', 'Bahan Basah', 'Butir', 120, true, private.demo_ts(-6882600000), private.demo_ts(-489000000), null, null, null, null, null, null, null, null, null, 90, 90, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-00000000000c', '6440d3a0-0000-4000-8000-000000000644', 'BB-06', 'Buah-buahan', 'Bahan Basah', 'Kg', 10, true, private.demo_ts(-6882540000), private.demo_ts(-1180140000), null, null, null, null, null, null, null, null, null, 18, 18, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-00000000000d', '6440d3a0-0000-4000-8000-000000000644', 'BK-01', 'Beras', 'Bahan Kering', 'Kg', 200, true, private.demo_ts(-6882480000), private.demo_ts(-131400000), null, null, null, null, null, null, null, null, null, 420, 420, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-00000000000e', '6440d3a0-0000-4000-8000-000000000644', 'BK-02', 'Gula pasir', 'Bahan Kering', 'Kg', 25, true, private.demo_ts(-6882420000), private.demo_ts(-1180020000), null, null, null, null, null, null, null, null, null, 80, 80, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-00000000000f', '6440d3a0-0000-4000-8000-000000000644', 'BK-03', 'Minyak goreng', 'Bahan Kering', 'Liter', 12, true, private.demo_ts(-6882360000), private.demo_ts(-1179960000), null, null, null, null, null, null, null, null, null, 36, 36, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-000000000010', '6440d3a0-0000-4000-8000-000000000644', 'BK-04', 'Mi instan', 'Bahan Kering', 'Dus', 10, true, private.demo_ts(-6882300000), private.demo_ts(-1179900000), null, null, null, null, null, null, null, null, null, 40, 40, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-000000000011', '6440d3a0-0000-4000-8000-000000000644', 'BK-05', 'Air mineral kemasan', 'Bahan Kering', 'Dus', 30, true, private.demo_ts(-6882240000), private.demo_ts(-1179840000), null, null, null, null, null, null, null, null, null, 96, 96, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-000000000012', '6440d3a0-0000-4000-8000-000000000644', 'BK-06', 'Lauk kaleng', 'Bahan Kering', 'Kaleng', 60, true, private.demo_ts(-6882180000), private.demo_ts(-1179780000), null, null, null, null, null, null, null, null, null, 210, 210, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-000000000013', '6440d3a0-0000-4000-8000-000000000644', 'BK-07', 'Kopi bubuk', 'Bahan Kering', 'Kg', 4, true, private.demo_ts(-6882120000), private.demo_ts(-1179720000), null, null, null, null, null, null, null, null, null, 12, 12, 0, null, 'I', 'LOG'),
    ('6440d3a0-0002-4000-8000-000000000014', '6440d3a0-0000-4000-8000-000000000644', 'AMU-01', 'Munisi 30 MM latihan (demo)', 'Amunisi', 'Butir', 200, true, private.demo_ts(-6882060000), private.demo_ts(-826200000), null, '30', 'mm', 'Latihan (demo)', 'DEMO-LOT-3001', 2022, null, null, null, 680, 660, 20, null, 'V', 'OPS'),
    ('6440d3a0-0002-4000-8000-000000000015', '6440d3a0-0000-4000-8000-000000000644', 'AMU-02', 'Munisi 12,7 mm latihan (demo)', 'Amunisi', 'Butir', 800, true, private.demo_ts(-6882000000), private.demo_ts(-223200000), null, '12,7', 'mm', 'Latihan (demo)', 'DEMO-LOT-1271', 2021, null, null, null, 2600, 2600, 0, null, 'V', 'OPS'),
    ('6440d3a0-0002-4000-8000-000000000016', '6440d3a0-0000-4000-8000-000000000644', 'AMU-03', 'Suar isyarat (demo)', 'Amunisi', 'Buah', 12, true, private.demo_ts(-6881940000), private.demo_ts(-1179540000), null, null, null, 'Isyarat (demo)', 'DEMO-LOT-SR01', 2023, null, null, null, 24, 24, 0, null, 'V', 'OPS'),
    ('6440d3a0-0002-4000-8000-000000000017', '6440d3a0-0000-4000-8000-000000000644', 'MED-01', 'Kotak P3K', 'Medis', 'Unit', 2, true, private.demo_ts(-6881880000), private.demo_ts(-1179480000), null, null, null, null, null, null, null, null, null, 4, 4, 0, null, 'VIII', 'LOG'),
    ('6440d3a0-0002-4000-8000-000000000018', '6440d3a0-0000-4000-8000-000000000644', 'MED-02', 'Obat luka & perban', 'Medis', 'Paket', 10, true, private.demo_ts(-6881820000), private.demo_ts(-478800000), null, null, null, null, null, null, null, null, null, 34, 34, 0, null, 'VIII', 'LOG'),
    ('6440d3a0-0002-4000-8000-000000000019', '6440d3a0-0000-4000-8000-000000000644', 'MED-03', 'Tandu lipat', 'Medis', 'Unit', 1, true, private.demo_ts(-6881760000), private.demo_ts(-1179360000), null, null, null, null, null, null, null, null, null, 2, 2, 0, null, 'VIII', 'LOG'),
    ('6440d3a0-0002-4000-8000-00000000001a', '6440d3a0-0000-4000-8000-000000000644', 'MED-04', 'Cairan infus', 'Medis', 'Botol', 6, true, private.demo_ts(-6881700000), private.demo_ts(-1179300000), null, null, null, null, null, null, null, null, null, 12, 12, 0, null, 'VIII', 'LOG');
end
$seed$;
revoke all on function private.demo_seed_1() from public, anon, authenticated, service_role;

-- >>> BAGIAN 3/8 — private.demo_seed_2(): inventory_items, stock_movements, maintenance_assets, maintenance_records, phst_daily_orders, phst_checklist_items <<<
do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null or to_regproc('public.ingest_vessel_gps') is not null then
    raise exception 'STOP: database ini tampak seperti PRODUKSI ALNAV DMS.';
  end if;
  if to_regclass('public.demo_meta') is null or to_regproc('public.demo_reset') is null then
    raise exception 'STOP: jalankan schema.sql dan functions.sql demo lebih dulu (hanya di proyek demo).';
  end if;
end
$guard$;

-- ---------- isi data demo bagian 2/6 (dipanggil oleh private.demo_seed()) ----------
create or replace function private.demo_seed_2() returns void
language plpgsql set search_path = '' as $seed$
begin
  insert into public.inventory_items (id, unit_id, item_code, item_name, category, unit_of_measure, minimum_stock, is_active, created_at, updated_at, brand, caliber, caliber_unit, ammo_type, lot_no, manufacture_year, country_of_origin, unit_price, capacity_liters, initial_quantity, stock_ready, stock_unready, secondary_caliber, supply_class, department_code) values
    ('6440d3a0-0002-4000-8000-00000000001b', '6440d3a0-0000-4000-8000-000000000644', 'SC-01', 'Filter oli mesin utama', 'Suku Cadang', 'Unit', 4, true, private.demo_ts(-6881640000), private.demo_ts(-744300000), null, null, null, null, null, null, null, null, null, 3, 2, 1, null, 'IX', 'SIN'),
    ('6440d3a0-0002-4000-8000-00000000001c', '6440d3a0-0000-4000-8000-000000000644', 'SC-02', 'Impeller pompa pendingin', 'Suku Cadang', 'Unit', 2, true, private.demo_ts(-6881580000), private.demo_ts(-1179180000), null, null, null, null, null, null, null, null, null, 3, 3, 0, null, 'IX', 'SIN'),
    ('6440d3a0-0002-4000-8000-00000000001d', '6440d3a0-0000-4000-8000-000000000644', 'SC-03', 'Lampu navigasi LED', 'Suku Cadang', 'Unit', 4, true, private.demo_ts(-6881520000), private.demo_ts(-639600000), null, null, null, null, null, null, null, null, null, 9, 8, 1, null, 'IX', 'EKA'),
    ('6440d3a0-0002-4000-8000-00000000001e', '6440d3a0-0000-4000-8000-000000000644', 'SC-04', 'Sekering (fuse) 10 A', 'Suku Cadang', 'Buah', 20, true, private.demo_ts(-6881460000), private.demo_ts(-291000000), null, null, null, null, null, null, null, null, null, 56, 56, 0, null, 'IX', 'EKA'),
    ('6440d3a0-0002-4000-8000-00000000001f', '6440d3a0-0000-4000-8000-000000000644', 'IV-01', 'APAR CO2 5 kg', 'Peralatan Pengendalian Kerusakan', 'Unit', 10, true, private.demo_ts(-6881400000), private.demo_ts(-1179000000), null, null, null, null, null, null, null, null, null, 14, 14, 0, null, 'IV', 'OPS');

  insert into public.stock_movements (id, unit_id, item_id, movement_type, quantity, movement_date, reference_no, notes, recorded_by, created_at, condition_status, movement_purpose, approved_by, approved_at) values
    ('6440d3a0-0003-4000-8000-000000000001', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000001', 'inbound', 6000, private.demo_day(-13), 'DEMO/BBM/001', 'Pengisian HSD dari mobil tangki di dermaga (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-1092600000), 'not_applicable', 'PENERIMAAN', null, null),
    ('6440d3a0-0003-4000-8000-000000000002', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000005', 'inbound', 3000, private.demo_day(-13), 'DEMO/AT/001', 'Pengisian air tawar dari darat (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-1087200000), 'not_applicable', 'PENERIMAAN', null, null),
    ('6440d3a0-0003-4000-8000-000000000003', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-00000000000d', 'inbound', 300, private.demo_day(-12), 'DEMO/LOG/014', 'Penerimaan beras dari gudang pangkalan (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-1004400000), 'ready', 'PENERIMAAN', null, null),
    ('6440d3a0-0003-4000-8000-000000000004', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000001', 'outbound', 1800, private.demo_day(-11), 'DEMO/BBM/002', 'Pemakaian mesin utama saat patroli (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-922500000), 'not_applicable', 'OPS', null, null),
    ('6440d3a0-0003-4000-8000-000000000005', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000014', 'outbound', 60, private.demo_day(-10), 'DEMO/AMU/007', 'Latihan penembakan Meriam 30 MM (demo)', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-826200000), 'ready', 'LAT', null, null),
    ('6440d3a0-0003-4000-8000-000000000006', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000005', 'outbound', 1200, private.demo_day(-10), 'DEMO/AT/002', 'Pemakaian harian kapal (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-799200000), 'not_applicable', null, null, null),
    ('6440d3a0-0003-4000-8000-000000000007', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-00000000001b', 'inbound', 6, private.demo_day(-9), 'DEMO/SC/003', 'Penerimaan filter oli dari gudang pangkalan (demo)', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-744300000), 'ready', 'PENERIMAAN', null, null),
    ('6440d3a0-0003-4000-8000-000000000008', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000007', 'inbound', 40, private.demo_day(-8), 'DEMO/LOG/015', 'Penerimaan bahan basah mingguan (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-662400000), 'ready', 'PENERIMAAN', null, null),
    ('6440d3a0-0003-4000-8000-000000000009', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-00000000001d', 'outbound', 2, private.demo_day(-8), 'DEMO/SC/004', 'Penggantian lampu navigasi di tiang utama (demo)', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-639600000), 'ready', null, null, null),
    ('6440d3a0-0003-4000-8000-00000000000a', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000003', 'outbound', 40, private.demo_day(-7), 'DEMO/BBM/003', 'Penggantian oli mesin utama 2 (demo)', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-558000000), 'ready', 'OPS', null, null),
    ('6440d3a0-0003-4000-8000-00000000000b', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-00000000000b', 'inbound', 300, private.demo_day(-6), 'DEMO/LOG/016', 'Penerimaan telur ayam (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-489000000), 'ready', 'PENERIMAAN', null, null),
    ('6440d3a0-0003-4000-8000-00000000000c', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000018', 'outbound', 4, private.demo_day(-6), 'DEMO/MED/002', 'Pemakaian di ruang kesehatan (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-478800000), 'ready', null, null, null),
    ('6440d3a0-0003-4000-8000-00000000000d', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000001', 'outbound', 2200, private.demo_day(-5), 'DEMO/BBM/004', 'Pemakaian mesin utama dan generator (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-405000000), 'not_applicable', 'OPS', null, null),
    ('6440d3a0-0003-4000-8000-00000000000e', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000002', 'inbound', 100, private.demo_day(-4), 'DEMO/BBM/005', 'Pengisian bahan bakar skoci (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-310800000), 'ready', 'PENERIMAAN', null, null),
    ('6440d3a0-0003-4000-8000-00000000000f', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-00000000001e', 'outbound', 6, private.demo_day(-4), 'DEMO/SC/005', 'Penggantian sekering panel listrik (demo)', '6440d3a0-0000-4000-8000-0000000000a7', private.demo_ts(-291000000), 'ready', null, null, null),
    ('6440d3a0-0003-4000-8000-000000000010', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000015', 'outbound', 200, private.demo_day(-3), 'DEMO/AMU/008', 'Latihan penembakan senapan mesin (demo)', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-223200000), 'ready', 'LAT', null, null),
    ('6440d3a0-0003-4000-8000-000000000011', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000005', 'inbound', 2500, private.demo_day(-3), 'DEMO/AT/003', 'Pengisian air tawar dari darat (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-201600000), 'not_applicable', 'PENERIMAAN', null, null),
    ('6440d3a0-0003-4000-8000-000000000012', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-00000000000d', 'outbound', 60, private.demo_day(-2), 'DEMO/LOG/017', 'Pemakaian dapur (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-131400000), 'ready', null, null, null),
    ('6440d3a0-0003-4000-8000-000000000013', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000002', 'outbound', 40, private.demo_day(-2), 'DEMO/BBM/006', 'Latihan peran sekoci (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-122400000), 'ready', 'LAT', null, null),
    ('6440d3a0-0003-4000-8000-000000000014', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-00000000000a', 'inbound', 40, private.demo_day(-1), 'DEMO/LOG/018', 'Penerimaan sayur mayur (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(-55800000), 'ready', 'PENERIMAAN', null, null),
    ('6440d3a0-0003-4000-8000-000000000015', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000001', 'inbound', 1050, private.demo_day(-1), 'DEMO/BBM/007', 'Penyesuaian saldo hasil sounding tangki (demo)', '6440d3a0-0000-4000-8000-0000000000a1', private.demo_ts(-54000000), 'not_applicable', 'PENYESUAIAN', null, null),
    ('6440d3a0-0003-4000-8000-000000000016', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000005', 'outbound', 900, private.demo_day(0), 'DEMO/AT/004', 'Pemakaian harian kapal (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(26100000), 'not_applicable', null, null, null),
    ('6440d3a0-0003-4000-8000-000000000017', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0002-4000-8000-000000000007', 'outbound', 8, private.demo_day(0), 'DEMO/LOG/019', 'Pemakaian dapur (demo)', '6440d3a0-0000-4000-8000-0000000000a6', private.demo_ts(27600000), 'ready', null, null, null);

  insert into public.maintenance_assets (id, unit_id, asset_code, asset_name, category, location_label, condition_label, is_active, created_at, updated_at, department_code) values
    ('6440d3a0-0004-4000-8000-000000000001', '6440d3a0-0000-4000-8000-000000000644', '3D-GPS', 'Antena GPS', 'SEWACO', 'Tiang utama', 'Baik', true, private.demo_ts(-17251200000), private.demo_ts(-835200000), 'EKA'),
    ('6440d3a0-0004-4000-8000-000000000002', '6440d3a0-0000-4000-8000-000000000644', '3D-RADAR', 'Radar navigasi', 'SEWACO', 'Atap anjungan', 'Rusak Ringan', true, private.demo_ts(-17251140000), private.demo_ts(24060000), 'EKA'),
    ('6440d3a0-0004-4000-8000-000000000003', '6440d3a0-0000-4000-8000-000000000644', '3D-RADAR2', 'Radar kedua', 'SEWACO', 'Atap anjungan', 'Baik', true, private.demo_ts(-17251080000), private.demo_ts(-835080000), 'EKA'),
    ('6440d3a0-0004-4000-8000-000000000004', '6440d3a0-0000-4000-8000-000000000644', '3D-EO', 'Sensor penjejak', 'SEWACO', 'Tiang utama, platform 1', 'Baik', true, private.demo_ts(-17251020000), private.demo_ts(-835020000), 'EKA'),
    ('6440d3a0-0004-4000-8000-000000000005', '6440d3a0-0000-4000-8000-000000000644', '3D-LAMP', 'Lampu sorot', 'SEWACO', 'Atap anjungan', 'Baik', true, private.demo_ts(-17250960000), private.demo_ts(-834960000), 'EKA'),
    ('6440d3a0-0004-4000-8000-000000000006', '6440d3a0-0000-4000-8000-000000000644', '3D-SATCOM', 'SATCOM', 'SEWACO', 'Geladak atas buritan', 'Perlu Perhatian', true, private.demo_ts(-17250900000), private.demo_ts(-382440000), 'EKA'),
    ('6440d3a0-0004-4000-8000-000000000007', '6440d3a0-0000-4000-8000-000000000644', '3D-RADIO', 'Peralatan radio', 'SEWACO', 'Ruang radio komunikasi', 'Baik', true, private.demo_ts(-17250840000), private.demo_ts(-834840000), 'EKA'),
    ('6440d3a0-0004-4000-8000-000000000008', '6440d3a0-0000-4000-8000-000000000644', '3D-M1', 'Mesin utama 1 (kiri)', 'PLATFORM', 'Ruang mesin', 'Baik', true, private.demo_ts(-17250780000), private.demo_ts(-834780000), 'SIN'),
    ('6440d3a0-0004-4000-8000-000000000009', '6440d3a0-0000-4000-8000-000000000644', '3D-M2', 'Mesin utama 2 (tengah)', 'PLATFORM', 'Ruang mesin', 'Rusak Berat', true, private.demo_ts(-17250720000), private.demo_ts(-31140000), 'SIN'),
    ('6440d3a0-0004-4000-8000-00000000000a', '6440d3a0-0000-4000-8000-000000000644', '3D-M3', 'Mesin utama 3 (kanan)', 'PLATFORM', 'Ruang mesin', 'Baik', true, private.demo_ts(-17250660000), private.demo_ts(-834660000), 'SIN'),
    ('6440d3a0-0004-4000-8000-00000000000b', '6440d3a0-0000-4000-8000-000000000644', '3D-P1', 'Baling-baling kiri', 'PLATFORM', 'Buritan, bawah air', 'Baik', true, private.demo_ts(-17250600000), private.demo_ts(-834600000), 'SIN'),
    ('6440d3a0-0004-4000-8000-00000000000c', '6440d3a0-0000-4000-8000-000000000644', '3D-P2', 'Baling-baling tengah', 'PLATFORM', 'Buritan, bawah air', 'Baik', true, private.demo_ts(-17250540000), private.demo_ts(-834540000), 'SIN'),
    ('6440d3a0-0004-4000-8000-00000000000d', '6440d3a0-0000-4000-8000-000000000644', '3D-P3', 'Baling-baling kanan', 'PLATFORM', 'Buritan, bawah air', 'Baik', true, private.demo_ts(-17250480000), private.demo_ts(-834480000), 'SIN'),
    ('6440d3a0-0004-4000-8000-00000000000e', '6440d3a0-0000-4000-8000-000000000644', '3D-KEMUDI', 'Mesin kemudi', 'PLATFORM', 'Ceruk buritan', 'Baik', true, private.demo_ts(-17250420000), private.demo_ts(-834420000), 'SIN'),
    ('6440d3a0-0004-4000-8000-00000000000f', '6440d3a0-0000-4000-8000-000000000644', '3D-GUN', 'Meriam 30 MM', 'SEWACO', 'Geladak haluan', 'Perlu Perhatian', true, private.demo_ts(-17250360000), private.demo_ts(-136440000), 'OPS'),
    ('6440d3a0-0004-4000-8000-000000000010', '6440d3a0-0000-4000-8000-000000000644', '3D-MGP', 'Senapan mesin kiri', 'SEWACO', 'Geladak atas buritan', 'Baik', true, private.demo_ts(-17250300000), private.demo_ts(-834300000), 'OPS'),
    ('6440d3a0-0004-4000-8000-000000000011', '6440d3a0-0000-4000-8000-000000000644', '3D-MGS', 'Senapan mesin kanan', 'SEWACO', 'Geladak atas buritan', 'Baik', true, private.demo_ts(-17250240000), private.demo_ts(-834240000), 'OPS'),
    ('6440d3a0-0004-4000-8000-000000000012', '6440d3a0-0000-4000-8000-000000000644', '3D-RL1', 'Peluncur roket 1', 'SEWACO', 'Geladak utama buritan', 'Baik', true, private.demo_ts(-17250180000), private.demo_ts(-834180000), 'OPS'),
    ('6440d3a0-0004-4000-8000-000000000013', '6440d3a0-0000-4000-8000-000000000644', '3D-RL2', 'Peluncur roket 2', 'SEWACO', 'Geladak utama buritan', 'Baik', true, private.demo_ts(-17250120000), private.demo_ts(-834120000), 'OPS'),
    ('6440d3a0-0004-4000-8000-000000000014', '6440d3a0-0000-4000-8000-000000000644', '3D-RHIB', 'Sekoci RHIB', 'PLATFORM', 'Geladak utama buritan', 'Baik', true, private.demo_ts(-17250060000), private.demo_ts(-834060000), 'OPS'),
    ('6440d3a0-0004-4000-8000-000000000015', '6440d3a0-0000-4000-8000-000000000644', '3D-CRANE', 'Derek sekoci', 'PLATFORM', 'Geladak utama buritan', 'Baik', true, private.demo_ts(-17250000000), private.demo_ts(-834000000), 'OPS'),
    ('6440d3a0-0004-4000-8000-000000000016', '6440d3a0-0000-4000-8000-000000000644', '3D-WINDLASS', 'Jangkar & mesin jangkar', 'PLATFORM', 'Geladak haluan', 'Baik', true, private.demo_ts(-17249940000), private.demo_ts(-833940000), 'OPS'),
    ('6440d3a0-0004-4000-8000-000000000017', '6440d3a0-0000-4000-8000-000000000644', 'GEN-1', 'Generator 1', 'PLATFORM', 'Ruang mesin', 'Baik', true, private.demo_ts(-17249880000), private.demo_ts(-833880000), 'SIN'),
    ('6440d3a0-0004-4000-8000-000000000018', '6440d3a0-0000-4000-8000-000000000644', 'GEN-2', 'Generator 2', 'PLATFORM', 'Ruang mesin', 'Baik', true, private.demo_ts(-17249820000), private.demo_ts(-833820000), 'SIN'),
    ('6440d3a0-0004-4000-8000-000000000019', '6440d3a0-0000-4000-8000-000000000644', 'PMP-PMK', 'Pompa pemadam kebakaran', 'PLATFORM', 'Ruang mesin', 'Baik', true, private.demo_ts(-17249760000), private.demo_ts(-833760000), 'SIN'),
    ('6440d3a0-0004-4000-8000-00000000001a', '6440d3a0-0000-4000-8000-000000000644', 'AC-ANJ', 'Pendingin ruangan anjungan', 'PLATFORM', 'Anjungan', 'Baik', true, private.demo_ts(-17249700000), private.demo_ts(-833700000), 'EKA');

  insert into public.maintenance_records (id, unit_id, asset_id, report_date, issue_description, action_taken, status, reported_by, assigned_to, completed_at, created_at, updated_at, department_code) values
    ('6440d3a0-0005-4000-8000-000000000001', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0004-4000-8000-000000000002', private.demo_day(0), '[3D-RADAR] Radar navigasi — Prioritas sedang: Tampilan berkedip pada skala 12 NM (demo)', null, 'reported', '6440d3a0-0000-4000-8000-0000000000a5', null, null, private.demo_ts(24000000), private.demo_ts(24000000), 'EKA'),
    ('6440d3a0-0005-4000-8000-000000000002', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0004-4000-8000-000000000009', private.demo_day(-1), '[3D-M2] Mesin utama 2 (tengah) — Prioritas tinggi: Getaran tidak normal pada putaran tinggi (demo)', 'Pemeriksaan dudukan mesin dan kopling (demo)', 'in_progress', '6440d3a0-0000-4000-8000-0000000000a4', '6440d3a0-0000-4000-8000-0000000000a4', null, private.demo_ts(-31200000), private.demo_ts(-31200000), 'SIN'),
    ('6440d3a0-0005-4000-8000-000000000003', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0004-4000-8000-00000000000f', private.demo_day(-2), '[3D-GUN] Meriam 30 MM — Prioritas rendah: Karat ringan pada dudukan meriam (demo)', null, 'reported', '6440d3a0-0000-4000-8000-0000000000a3', null, null, private.demo_ts(-136500000), private.demo_ts(-136500000), 'OPS'),
    ('6440d3a0-0005-4000-8000-000000000004', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0004-4000-8000-000000000006', private.demo_day(-5), '[3D-SATCOM] SATCOM — Prioritas rendah: Sinyal melemah saat cuaca buruk (demo)', 'Menunggu suku cadang dari pangkalan (demo)', 'deferred', '6440d3a0-0000-4000-8000-0000000000a5', null, null, private.demo_ts(-382500000), private.demo_ts(-382500000), 'EKA'),
    ('6440d3a0-0005-4000-8000-000000000005', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0004-4000-8000-000000000018', private.demo_day(-4), 'Generator 2 — Prioritas rendah: Kebocoran kecil pada sambungan pendingin (demo)', 'Klem selang pendingin diganti; kondisi dinyatakan Baik (demo)', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', null, private.demo_ts(-208800000), private.demo_ts(-311400000), private.demo_ts(-208800000), 'SIN'),
    ('6440d3a0-0005-4000-8000-000000000006', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0004-4000-8000-00000000001a', private.demo_day(-6), 'Pendingin ruangan anjungan — Prioritas rendah: Hembusan pendingin lemah (demo)', 'Filter dibersihkan (demo)', 'completed', '6440d3a0-0000-4000-8000-0000000000a7', null, private.demo_ts(-381600000), private.demo_ts(-478200000), private.demo_ts(-381600000), 'EKA'),
    ('6440d3a0-0005-4000-8000-000000000007', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0004-4000-8000-000000000005', private.demo_day(-9), '[3D-LAMP] Lampu sorot — Prioritas sedang: Lampu sorot tidak menyala (demo)', 'Bohlam diganti (demo)', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', null, private.demo_ts(-640800000), private.demo_ts(-704700000), private.demo_ts(-640800000), 'EKA');

  insert into public.phst_daily_orders (id, unit_id, activity_date, duty_officer, duty_officer_nrp, duty_division, duty_nco, duty_messenger, duty_attire, situation, readiness_level, main_task, source_file, source_verified, created_by, created_at, updated_at) values
    ('6440d3a0-0006-4000-8000-000000000001', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), 'Letda Laut (E) Yoga Prasetyo', 'DEMO-10452', 'Divisi C', 'Serda Mes Oki Susanto', 'Kld Bah Eko Purnomo', 'PDU + Pet', 'Kapal sandar di dermaga pangkalan (demo)', 'Tingkat III (demo)', 'Binpang / Tapkonis (demo)', 'PHST-DEMO.docx', true, '6440d3a0-0000-4000-8000-0000000000a1', private.demo_ts(-547200000), private.demo_ts(-547200000)),
    ('6440d3a0-0006-4000-8000-000000000002', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), 'Lettu Laut (P) Dimas Saputra', 'DEMO-10426', 'Divisi A', 'Serka Mes Lukman Nugraha', 'Kld Bah Ilham Maulana', 'PDH + Pet', 'Kapal sandar di dermaga pangkalan (demo)', 'Tingkat III (demo)', 'Binpang / Tapkonis (demo)', 'PHST-DEMO.docx', true, '6440d3a0-0000-4000-8000-0000000000a1', private.demo_ts(-460800000), private.demo_ts(-460800000)),
    ('6440d3a0-0006-4000-8000-000000000003', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), 'Letda Laut (T) Rizky Hidayat', 'DEMO-10439', 'Divisi B', 'Sertu Bah Nanda Setiawan', 'Kld Mes Krisna Nugraha', 'PDL + Baret', 'Kapal sandar di dermaga pangkalan (demo)', 'Tingkat III (demo)', 'Binpang / Tapkonis (demo)', 'PHST-DEMO.docx', true, '6440d3a0-0000-4000-8000-0000000000a1', private.demo_ts(-374400000), private.demo_ts(-374400000)),
    ('6440d3a0-0006-4000-8000-000000000004', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), 'Letda Laut (E) Yoga Prasetyo', 'DEMO-10452', 'Divisi C', 'Serda Mes Oki Susanto', 'Kld Bah Eko Purnomo', 'PDU + Pet', 'Kapal sandar di dermaga pangkalan (demo)', 'Tingkat III (demo)', 'Binpang / Tapkonis (demo)', 'PHST-DEMO.docx', true, '6440d3a0-0000-4000-8000-0000000000a1', private.demo_ts(-288000000), private.demo_ts(-288000000)),
    ('6440d3a0-0006-4000-8000-000000000005', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), 'Lettu Laut (P) Dimas Saputra', 'DEMO-10426', 'Divisi A', 'Serka Mes Lukman Nugraha', 'Kld Bah Ilham Maulana', 'PDH + Pet', 'Kapal sandar di dermaga pangkalan (demo)', 'Tingkat III (demo)', 'Binpang / Tapkonis (demo)', 'PHST-DEMO.docx', true, '6440d3a0-0000-4000-8000-0000000000a1', private.demo_ts(-201600000), private.demo_ts(-201600000)),
    ('6440d3a0-0006-4000-8000-000000000006', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), 'Letda Laut (T) Rizky Hidayat', 'DEMO-10439', 'Divisi B', 'Sertu Bah Nanda Setiawan', 'Kld Mes Krisna Nugraha', 'PDL + Baret', 'Kapal sandar di dermaga pangkalan (demo)', 'Tingkat III (demo)', 'Binpang / Tapkonis (demo)', 'PHST-DEMO.docx', true, '6440d3a0-0000-4000-8000-0000000000a1', private.demo_ts(-115200000), private.demo_ts(-115200000)),
    ('6440d3a0-0006-4000-8000-000000000007', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), 'Letda Laut (E) Yoga Prasetyo', 'DEMO-10452', 'Divisi C', 'Serda Mes Oki Susanto', 'Kld Bah Eko Purnomo', 'PDU + Pet', 'Kapal sandar di dermaga pangkalan (demo)', 'Tingkat III (demo)', 'Binpang / Tapkonis (demo)', 'PHST-DEMO.docx', true, '6440d3a0-0000-4000-8000-0000000000a1', private.demo_ts(-28800000), private.demo_ts(-28800000));

  insert into public.phst_checklist_items (id, unit_id, daily_order_id, sequence_no, scheduled_time, activity_text, result, checked_by, checked_at, execution_notes, created_at) values
    ('6440d3a0-0007-4000-8000-000000000065', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000001', 1, '05:30:00', 'Selesai waktu istirahat malam', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-498300000), '', private.demo_ts(-547200000)),
    ('6440d3a0-0007-4000-8000-000000000066', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000001', 2, '06:00:00', 'Olahraga pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-496260000), '', private.demo_ts(-547200000)),
    ('6440d3a0-0007-4000-8000-000000000067', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000001', 3, '07:00:00', 'Apel pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-492420000), '', private.demo_ts(-547200000)),
    ('6440d3a0-0007-4000-8000-000000000068', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000001', 4, '07:30:00', 'Pemeriksaan alat teknis dan senjata', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-490380000), '', private.demo_ts(-547200000)),
    ('6440d3a0-0007-4000-8000-000000000069', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000001', 5, '08:00:00', 'Upacara penaikan bendera', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-489300000), '', private.demo_ts(-547200000)),
    ('6440d3a0-0007-4000-8000-00000000006a', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000001', 6, '10:00:00', 'Waktu istirahat minum', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-481860000), '', private.demo_ts(-547200000)),
    ('6440d3a0-0007-4000-8000-00000000006b', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000001', 7, '12:00:00', 'Istirahat siang', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-474420000), '', private.demo_ts(-547200000));
end
$seed$;
revoke all on function private.demo_seed_2() from public, anon, authenticated, service_role;

-- >>> BAGIAN 4/8 — private.demo_seed_3(): phst_checklist_items, phst_commander_reviews, activity_logs <<<
do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null or to_regproc('public.ingest_vessel_gps') is not null then
    raise exception 'STOP: database ini tampak seperti PRODUKSI ALNAV DMS.';
  end if;
  if to_regclass('public.demo_meta') is null or to_regproc('public.demo_reset') is null then
    raise exception 'STOP: jalankan schema.sql dan functions.sql demo lebih dulu (hanya di proyek demo).';
  end if;
end
$guard$;

-- ---------- isi data demo bagian 3/6 (dipanggil oleh private.demo_seed()) ----------
create or replace function private.demo_seed_3() returns void
language plpgsql set search_path = '' as $seed$
begin
  insert into public.phst_checklist_items (id, unit_id, daily_order_id, sequence_no, scheduled_time, activity_text, result, checked_by, checked_at, execution_notes, created_at) values
    ('6440d3a0-0007-4000-8000-00000000006c', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000001', 8, '13:30:00', 'Apel siang', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-468780000), '', private.demo_ts(-547200000)),
    ('6440d3a0-0007-4000-8000-00000000006d', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000001', 9, '16:00:00', 'Perawatan dan kebersihan kapal', 'issue', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-460500000), 'Data lama (Temuan): tali tiang bendera aus, sudah diganti (demo)', private.demo_ts(-547200000)),
    ('6440d3a0-0007-4000-8000-00000000006e', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000001', 10, '18:00:00', 'Upacara penurunan bendera', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-453060000), '', private.demo_ts(-547200000)),
    ('6440d3a0-0007-4000-8000-00000000006f', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000001', 11, '19:00:00', 'Apel divisi jaga', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-449220000), '', private.demo_ts(-547200000)),
    ('6440d3a0-0007-4000-8000-000000000070', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000001', 12, '22:00:00', 'Pembatasan lampu penerangan', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-438180000), '', private.demo_ts(-547200000)),
    ('6440d3a0-0007-4000-8000-0000000000c9', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000002', 1, '05:30:00', 'Selesai waktu istirahat malam', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-411900000), '', private.demo_ts(-460800000)),
    ('6440d3a0-0007-4000-8000-0000000000ca', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000002', 2, '06:00:00', 'Olahraga pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-409860000), '', private.demo_ts(-460800000)),
    ('6440d3a0-0007-4000-8000-0000000000cb', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000002', 3, '07:00:00', 'Apel pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-406020000), '', private.demo_ts(-460800000)),
    ('6440d3a0-0007-4000-8000-0000000000cc', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000002', 4, '07:30:00', 'Pemeriksaan alat teknis dan senjata', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-403980000), '', private.demo_ts(-460800000)),
    ('6440d3a0-0007-4000-8000-0000000000cd', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000002', 5, '08:00:00', 'Upacara penaikan bendera', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-402900000), '', private.demo_ts(-460800000)),
    ('6440d3a0-0007-4000-8000-0000000000ce', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000002', 6, '10:00:00', 'Waktu istirahat minum', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-395460000), '', private.demo_ts(-460800000)),
    ('6440d3a0-0007-4000-8000-0000000000cf', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000002', 7, '12:00:00', 'Istirahat siang', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-388020000), '', private.demo_ts(-460800000)),
    ('6440d3a0-0007-4000-8000-0000000000d0', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000002', 8, '13:30:00', 'Apel siang', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-382380000), '', private.demo_ts(-460800000)),
    ('6440d3a0-0007-4000-8000-0000000000d1', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000002', 9, '16:00:00', 'Perawatan dan kebersihan kapal', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-374100000), '', private.demo_ts(-460800000)),
    ('6440d3a0-0007-4000-8000-0000000000d2', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000002', 10, '18:00:00', 'Upacara penurunan bendera', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-366660000), '', private.demo_ts(-460800000)),
    ('6440d3a0-0007-4000-8000-0000000000d3', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000002', 11, '19:00:00', 'Apel divisi jaga', 'not_done', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-362820000), 'Apel divisi jaga digabung dengan apel malam (demo)', private.demo_ts(-460800000)),
    ('6440d3a0-0007-4000-8000-0000000000d4', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000002', 12, '22:00:00', 'Pembatasan lampu penerangan', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-351780000), '', private.demo_ts(-460800000)),
    ('6440d3a0-0007-4000-8000-00000000012d', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000003', 1, '05:30:00', 'Selesai waktu istirahat malam', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-325500000), '', private.demo_ts(-374400000)),
    ('6440d3a0-0007-4000-8000-00000000012e', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000003', 2, '06:00:00', 'Olahraga pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-323460000), '', private.demo_ts(-374400000)),
    ('6440d3a0-0007-4000-8000-00000000012f', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000003', 3, '07:00:00', 'Apel pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-319620000), '', private.demo_ts(-374400000)),
    ('6440d3a0-0007-4000-8000-000000000130', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000003', 4, '07:30:00', 'Pemeriksaan alat teknis dan senjata', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-317580000), '', private.demo_ts(-374400000)),
    ('6440d3a0-0007-4000-8000-000000000131', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000003', 5, '08:00:00', 'Upacara penaikan bendera', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-316500000), '', private.demo_ts(-374400000)),
    ('6440d3a0-0007-4000-8000-000000000132', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000003', 6, '10:00:00', 'Waktu istirahat minum', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-309060000), '', private.demo_ts(-374400000)),
    ('6440d3a0-0007-4000-8000-000000000133', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000003', 7, '12:00:00', 'Istirahat siang', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-301620000), '', private.demo_ts(-374400000)),
    ('6440d3a0-0007-4000-8000-000000000134', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000003', 8, '13:30:00', 'Apel siang', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-295980000), '', private.demo_ts(-374400000)),
    ('6440d3a0-0007-4000-8000-000000000135', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000003', 9, '16:00:00', 'Perawatan dan kebersihan kapal', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-287700000), '', private.demo_ts(-374400000)),
    ('6440d3a0-0007-4000-8000-000000000136', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000003', 10, '18:00:00', 'Upacara penurunan bendera', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-280260000), '', private.demo_ts(-374400000)),
    ('6440d3a0-0007-4000-8000-000000000137', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000003', 11, '19:00:00', 'Apel divisi jaga', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-276420000), '', private.demo_ts(-374400000)),
    ('6440d3a0-0007-4000-8000-000000000138', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000003', 12, '22:00:00', 'Pembatasan lampu penerangan', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-265380000), '', private.demo_ts(-374400000)),
    ('6440d3a0-0007-4000-8000-000000000191', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000004', 1, '05:30:00', 'Selesai waktu istirahat malam', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-239100000), '', private.demo_ts(-288000000)),
    ('6440d3a0-0007-4000-8000-000000000192', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000004', 2, '06:00:00', 'Olahraga pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-237060000), '', private.demo_ts(-288000000)),
    ('6440d3a0-0007-4000-8000-000000000193', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000004', 3, '07:00:00', 'Apel pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-233220000), '', private.demo_ts(-288000000)),
    ('6440d3a0-0007-4000-8000-000000000194', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000004', 4, '07:30:00', 'Pemeriksaan alat teknis dan senjata', 'not_done', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-231180000), 'Ditunda karena hujan deras; dilaksanakan pukul 09.30 (demo)', private.demo_ts(-288000000)),
    ('6440d3a0-0007-4000-8000-000000000195', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000004', 5, '08:00:00', 'Upacara penaikan bendera', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-230100000), '', private.demo_ts(-288000000)),
    ('6440d3a0-0007-4000-8000-000000000196', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000004', 6, '10:00:00', 'Waktu istirahat minum', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-222660000), '', private.demo_ts(-288000000)),
    ('6440d3a0-0007-4000-8000-000000000197', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000004', 7, '12:00:00', 'Istirahat siang', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-215220000), '', private.demo_ts(-288000000)),
    ('6440d3a0-0007-4000-8000-000000000198', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000004', 8, '13:30:00', 'Apel siang', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-209580000), '', private.demo_ts(-288000000)),
    ('6440d3a0-0007-4000-8000-000000000199', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000004', 9, '16:00:00', 'Perawatan dan kebersihan kapal', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-201300000), '', private.demo_ts(-288000000)),
    ('6440d3a0-0007-4000-8000-00000000019a', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000004', 10, '18:00:00', 'Upacara penurunan bendera', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-193860000), '', private.demo_ts(-288000000)),
    ('6440d3a0-0007-4000-8000-00000000019b', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000004', 11, '19:00:00', 'Apel divisi jaga', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-190020000), '', private.demo_ts(-288000000)),
    ('6440d3a0-0007-4000-8000-00000000019c', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000004', 12, '22:00:00', 'Pembatasan lampu penerangan', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-178980000), '', private.demo_ts(-288000000)),
    ('6440d3a0-0007-4000-8000-0000000001f5', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000005', 1, '05:30:00', 'Selesai waktu istirahat malam', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-152700000), '', private.demo_ts(-201600000)),
    ('6440d3a0-0007-4000-8000-0000000001f6', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000005', 2, '06:00:00', 'Olahraga pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-150660000), '', private.demo_ts(-201600000)),
    ('6440d3a0-0007-4000-8000-0000000001f7', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000005', 3, '07:00:00', 'Apel pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-146820000), '', private.demo_ts(-201600000)),
    ('6440d3a0-0007-4000-8000-0000000001f8', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000005', 4, '07:30:00', 'Pemeriksaan alat teknis dan senjata', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-144780000), '', private.demo_ts(-201600000)),
    ('6440d3a0-0007-4000-8000-0000000001f9', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000005', 5, '08:00:00', 'Upacara penaikan bendera', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-143700000), '', private.demo_ts(-201600000)),
    ('6440d3a0-0007-4000-8000-0000000001fa', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000005', 6, '10:00:00', 'Waktu istirahat minum', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-136260000), '', private.demo_ts(-201600000)),
    ('6440d3a0-0007-4000-8000-0000000001fb', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000005', 7, '12:00:00', 'Istirahat siang', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-128820000), '', private.demo_ts(-201600000)),
    ('6440d3a0-0007-4000-8000-0000000001fc', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000005', 8, '13:30:00', 'Apel siang', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-123180000), '', private.demo_ts(-201600000)),
    ('6440d3a0-0007-4000-8000-0000000001fd', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000005', 9, '16:00:00', 'Perawatan dan kebersihan kapal', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-114900000), '', private.demo_ts(-201600000)),
    ('6440d3a0-0007-4000-8000-0000000001fe', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000005', 10, '18:00:00', 'Upacara penurunan bendera', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-107460000), '', private.demo_ts(-201600000)),
    ('6440d3a0-0007-4000-8000-0000000001ff', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000005', 11, '19:00:00', 'Apel divisi jaga', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-103620000), '', private.demo_ts(-201600000)),
    ('6440d3a0-0007-4000-8000-000000000200', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000005', 12, '22:00:00', 'Pembatasan lampu penerangan', 'completed', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-92580000), '', private.demo_ts(-201600000)),
    ('6440d3a0-0007-4000-8000-000000000259', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000006', 1, '05:30:00', 'Selesai waktu istirahat malam', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-66300000), '', private.demo_ts(-115200000)),
    ('6440d3a0-0007-4000-8000-00000000025a', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000006', 2, '06:00:00', 'Olahraga pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-64260000), '', private.demo_ts(-115200000)),
    ('6440d3a0-0007-4000-8000-00000000025b', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000006', 3, '07:00:00', 'Apel pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-60420000), '', private.demo_ts(-115200000)),
    ('6440d3a0-0007-4000-8000-00000000025c', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000006', 4, '07:30:00', 'Pemeriksaan alat teknis dan senjata', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-58380000), '', private.demo_ts(-115200000)),
    ('6440d3a0-0007-4000-8000-00000000025d', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000006', 5, '08:00:00', 'Upacara penaikan bendera', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-57300000), '', private.demo_ts(-115200000)),
    ('6440d3a0-0007-4000-8000-00000000025e', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000006', 6, '10:00:00', 'Waktu istirahat minum', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-49860000), '', private.demo_ts(-115200000)),
    ('6440d3a0-0007-4000-8000-00000000025f', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000006', 7, '12:00:00', 'Istirahat siang', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-42420000), '', private.demo_ts(-115200000)),
    ('6440d3a0-0007-4000-8000-000000000260', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000006', 8, '13:30:00', 'Apel siang', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-36780000), '', private.demo_ts(-115200000)),
    ('6440d3a0-0007-4000-8000-000000000261', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000006', 9, '16:00:00', 'Perawatan dan kebersihan kapal', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-28500000), '', private.demo_ts(-115200000)),
    ('6440d3a0-0007-4000-8000-000000000262', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000006', 10, '18:00:00', 'Upacara penurunan bendera', 'not_done', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-21060000), 'Hujan deras; diganti apel singkat di geladak (demo)', private.demo_ts(-115200000)),
    ('6440d3a0-0007-4000-8000-000000000263', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000006', 11, '19:00:00', 'Apel divisi jaga', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-17220000), '', private.demo_ts(-115200000)),
    ('6440d3a0-0007-4000-8000-000000000264', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000006', 12, '22:00:00', 'Pembatasan lampu penerangan', 'completed', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-6180000), '', private.demo_ts(-115200000)),
    ('6440d3a0-0007-4000-8000-0000000002bd', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000007', 1, '05:30:00', 'Selesai waktu istirahat malam', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(20100000), '', private.demo_ts(-28800000)),
    ('6440d3a0-0007-4000-8000-0000000002be', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000007', 2, '06:00:00', 'Olahraga pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(22140000), '', private.demo_ts(-28800000)),
    ('6440d3a0-0007-4000-8000-0000000002bf', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000007', 3, '07:00:00', 'Apel pagi', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(25980000), '', private.demo_ts(-28800000)),
    ('6440d3a0-0007-4000-8000-0000000002c0', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000007', 4, '07:30:00', 'Pemeriksaan alat teknis dan senjata', 'completed', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(28020000), '', private.demo_ts(-28800000)),
    ('6440d3a0-0007-4000-8000-0000000002c1', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000007', 5, '08:00:00', 'Upacara penaikan bendera', 'pending', null, null, '', private.demo_ts(-28800000)),
    ('6440d3a0-0007-4000-8000-0000000002c2', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000007', 6, '10:00:00', 'Waktu istirahat minum', 'pending', null, null, '', private.demo_ts(-28800000)),
    ('6440d3a0-0007-4000-8000-0000000002c3', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000007', 7, '12:00:00', 'Istirahat siang', 'pending', null, null, '', private.demo_ts(-28800000)),
    ('6440d3a0-0007-4000-8000-0000000002c4', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000007', 8, '13:30:00', 'Apel siang', 'pending', null, null, '', private.demo_ts(-28800000)),
    ('6440d3a0-0007-4000-8000-0000000002c5', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000007', 9, '16:00:00', 'Perawatan dan kebersihan kapal', 'pending', null, null, '', private.demo_ts(-28800000)),
    ('6440d3a0-0007-4000-8000-0000000002c6', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000007', 10, '18:00:00', 'Upacara penurunan bendera', 'pending', null, null, '', private.demo_ts(-28800000)),
    ('6440d3a0-0007-4000-8000-0000000002c7', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000007', 11, '19:00:00', 'Apel divisi jaga', 'pending', null, null, '', private.demo_ts(-28800000)),
    ('6440d3a0-0007-4000-8000-0000000002c8', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000007', 12, '22:00:00', 'Pembatasan lampu penerangan', 'pending', null, null, '', private.demo_ts(-28800000));

  insert into public.phst_commander_reviews (id, unit_id, daily_order_id, duty_date, reviewed_by, reviewed_by_name, reviewed_at, commander_note, created_at) values
    ('6440d3a0-000c-4000-8000-000000000001', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000001', private.demo_day(-6), '6440d3a0-0000-4000-8000-0000000000a2', 'Letkol Laut (P) Rudi Sulistiyanto, S.T., M.M.D.S.', private.demo_ts(-402240000), null, private.demo_ts(-402240000)),
    ('6440d3a0-000c-4000-8000-000000000002', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000002', private.demo_day(-5), '6440d3a0-0000-4000-8000-0000000000a2', 'Letkol Laut (P) Rudi Sulistiyanto, S.T., M.M.D.S.', private.demo_ts(-315780000), 'Apel divisi jaga tetap dilaksanakan terpisah dari apel malam. (demo)', private.demo_ts(-315780000)),
    ('6440d3a0-000c-4000-8000-000000000003', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000003', private.demo_day(-4), '6440d3a0-0000-4000-8000-0000000000a1', 'KABUZEN', private.demo_ts(-229320000), null, private.demo_ts(-229320000)),
    ('6440d3a0-000c-4000-8000-000000000004', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000004', private.demo_day(-3), '6440d3a0-0000-4000-8000-0000000000a2', 'Letkol Laut (P) Rudi Sulistiyanto, S.T., M.M.D.S.', private.demo_ts(-142860000), 'Pemeriksaan alat teknis wajib dijadwal ulang bila cuaca buruk, catat jam pelaksanaannya. (demo)', private.demo_ts(-142860000)),
    ('6440d3a0-000c-4000-8000-000000000005', '6440d3a0-0000-4000-8000-000000000644', '6440d3a0-0006-4000-8000-000000000005', private.demo_day(-2), '6440d3a0-0000-4000-8000-0000000000a2', 'Letkol Laut (P) Rudi Sulistiyanto, S.T., M.M.D.S.', private.demo_ts(-56400000), null, private.demo_ts(-56400000));

  insert into public.activity_logs (id, unit_id, activity_date, activity_time, title, description, category, status, created_by, verified_by, verified_at, created_at, updated_at, department_code) values
    ('6440d3a0-0008-4000-8000-000000000001', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), null, 'Posisi', 'Kapal sandar di dermaga pangkalan (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-547080000), private.demo_ts(-547080000), null),
    ('6440d3a0-0008-4000-8000-000000000002', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), null, 'Tingkat kesiagaan', 'Tingkat III (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-547020000), private.demo_ts(-547020000), null),
    ('6440d3a0-0008-4000-8000-000000000003', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), null, 'Tugas Pokok', 'Binpang / Tapkonis (demo)', 'B. TUGAS POKOK', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546960000), private.demo_ts(-546960000), null);
end
$seed$;
revoke all on function private.demo_seed_3() from public, anon, authenticated, service_role;

-- >>> BAGIAN 5/8 — private.demo_seed_4(): activity_logs <<<
do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null or to_regproc('public.ingest_vessel_gps') is not null then
    raise exception 'STOP: database ini tampak seperti PRODUKSI ALNAV DMS.';
  end if;
  if to_regclass('public.demo_meta') is null or to_regproc('public.demo_reset') is null then
    raise exception 'STOP: jalankan schema.sql dan functions.sql demo lebih dulu (hanya di proyek demo).';
  end if;
end
$guard$;

-- ---------- isi data demo bagian 4/6 (dipanggil oleh private.demo_seed()) ----------
create or replace function private.demo_seed_4() returns void
language plpgsql set search_path = '' as $seed$
begin
  insert into public.activity_logs (id, unit_id, activity_date, activity_time, title, description, category, status, created_by, verified_by, verified_at, created_at, updated_at, department_code) values
    ('6440d3a0-0008-4000-8000-000000000004', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), '05:30:00', 'Selesai waktu istirahat malam', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546900000), private.demo_ts(-546900000), null),
    ('6440d3a0-0008-4000-8000-000000000005', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), '06:00:00', 'Olahraga pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546840000), private.demo_ts(-546840000), null),
    ('6440d3a0-0008-4000-8000-000000000006', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), '07:00:00', 'Apel pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546780000), private.demo_ts(-546780000), null),
    ('6440d3a0-0008-4000-8000-000000000007', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), '07:30:00', 'Pemeriksaan alat teknis dan senjata', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546720000), private.demo_ts(-546720000), null),
    ('6440d3a0-0008-4000-8000-000000000008', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), '08:00:00', 'Upacara penaikan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546660000), private.demo_ts(-546660000), null),
    ('6440d3a0-0008-4000-8000-000000000009', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), '10:00:00', 'Waktu istirahat minum', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546600000), private.demo_ts(-546600000), null),
    ('6440d3a0-0008-4000-8000-00000000000a', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), '12:00:00', 'Istirahat siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546540000), private.demo_ts(-546540000), null),
    ('6440d3a0-0008-4000-8000-00000000000b', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), '13:30:00', 'Apel siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546480000), private.demo_ts(-546480000), null),
    ('6440d3a0-0008-4000-8000-00000000000c', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), '16:00:00', 'Perawatan dan kebersihan kapal', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546420000), private.demo_ts(-546420000), null),
    ('6440d3a0-0008-4000-8000-00000000000d', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), '18:00:00', 'Upacara penurunan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546360000), private.demo_ts(-546360000), null),
    ('6440d3a0-0008-4000-8000-00000000000e', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), '19:00:00', 'Apel divisi jaga', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546300000), private.demo_ts(-546300000), null),
    ('6440d3a0-0008-4000-8000-00000000000f', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), '22:00:00', 'Pembatasan lampu penerangan', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546240000), private.demo_ts(-546240000), null),
    ('6440d3a0-0008-4000-8000-000000000010', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), null, 'OPS', 'Kegiatan:
• Pemeliharaan senjata ringan', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546180000), private.demo_ts(-546180000), 'OPS'),
    ('6440d3a0-0008-4000-8000-000000000011', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), null, 'SIN', 'Kegiatan:
• Uji jalan generator 2', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546120000), private.demo_ts(-546120000), 'SIN'),
    ('6440d3a0-0008-4000-8000-000000000012', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), null, 'EKA', 'Kegiatan:
• Kalibrasi tampilan radar navigasi', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546060000), private.demo_ts(-546060000), 'EKA'),
    ('6440d3a0-0008-4000-8000-000000000013', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), null, 'LOG', 'Kegiatan:
• Penerimaan bahan basah mingguan', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-546000000), private.demo_ts(-546000000), 'LOG'),
    ('6440d3a0-0008-4000-8000-000000000014', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), null, 'Waspada terhadap tamu yang keluar masuk kapal', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-545940000), private.demo_ts(-545940000), null),
    ('6440d3a0-0008-4000-8000-000000000015', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), null, 'Tingkatkan kewaspadaan bahaya kebakaran', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-545880000), private.demo_ts(-545880000), null),
    ('6440d3a0-0008-4000-8000-000000000016', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), null, 'Posisi', 'Kapal sandar di dermaga pangkalan (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-459420000), private.demo_ts(-459420000), null),
    ('6440d3a0-0008-4000-8000-000000000017', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), null, 'Tingkat kesiagaan', 'Tingkat III (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-459360000), private.demo_ts(-459360000), null),
    ('6440d3a0-0008-4000-8000-000000000018', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), null, 'Tugas Pokok', 'Binpang / Tapkonis (demo)', 'B. TUGAS POKOK', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-459300000), private.demo_ts(-459300000), null),
    ('6440d3a0-0008-4000-8000-000000000019', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), '05:30:00', 'Selesai waktu istirahat malam', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-459240000), private.demo_ts(-459240000), null),
    ('6440d3a0-0008-4000-8000-00000000001a', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), '06:00:00', 'Olahraga pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-459180000), private.demo_ts(-459180000), null),
    ('6440d3a0-0008-4000-8000-00000000001b', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), '07:00:00', 'Apel pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-459120000), private.demo_ts(-459120000), null),
    ('6440d3a0-0008-4000-8000-00000000001c', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), '07:30:00', 'Pemeriksaan alat teknis dan senjata', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-459060000), private.demo_ts(-459060000), null),
    ('6440d3a0-0008-4000-8000-00000000001d', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), '08:00:00', 'Upacara penaikan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-459000000), private.demo_ts(-459000000), null),
    ('6440d3a0-0008-4000-8000-00000000001e', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), '10:00:00', 'Waktu istirahat minum', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-458940000), private.demo_ts(-458940000), null),
    ('6440d3a0-0008-4000-8000-00000000001f', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), '12:00:00', 'Istirahat siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-458880000), private.demo_ts(-458880000), null),
    ('6440d3a0-0008-4000-8000-000000000020', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), '13:30:00', 'Apel siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-458820000), private.demo_ts(-458820000), null),
    ('6440d3a0-0008-4000-8000-000000000021', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), '16:00:00', 'Perawatan dan kebersihan kapal', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-458760000), private.demo_ts(-458760000), null),
    ('6440d3a0-0008-4000-8000-000000000022', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), '18:00:00', 'Upacara penurunan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-458700000), private.demo_ts(-458700000), null),
    ('6440d3a0-0008-4000-8000-000000000023', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), '19:00:00', 'Apel divisi jaga', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-458640000), private.demo_ts(-458640000), null),
    ('6440d3a0-0008-4000-8000-000000000024', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), '22:00:00', 'Pembatasan lampu penerangan', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-458580000), private.demo_ts(-458580000), null),
    ('6440d3a0-0008-4000-8000-000000000025', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), null, 'OPS', 'Kegiatan:
• Olahraga pagi di geladak
• Latihan peran kebakaran', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-458520000), private.demo_ts(-458520000), 'OPS'),
    ('6440d3a0-0008-4000-8000-000000000026', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), null, 'SIN', 'Kegiatan:
• Perawatan mesin bantu
• Pengecekan level oli mesin utama', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-458460000), private.demo_ts(-458460000), 'SIN'),
    ('6440d3a0-0008-4000-8000-000000000027', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), null, 'EKA', 'Kegiatan:
• Uji fungsi radio VHF', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-458400000), private.demo_ts(-458400000), 'EKA'),
    ('6440d3a0-0008-4000-8000-000000000028', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), null, 'LOG', 'Kegiatan:
• Penerimaan air tawar di dermaga', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-458340000), private.demo_ts(-458340000), 'LOG'),
    ('6440d3a0-0008-4000-8000-000000000029', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), null, 'Waspada terhadap tamu yang keluar masuk kapal', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-458280000), private.demo_ts(-458280000), null),
    ('6440d3a0-0008-4000-8000-00000000002a', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), null, 'Tingkatkan kewaspadaan bahaya kebakaran', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-458220000), private.demo_ts(-458220000), null),
    ('6440d3a0-0008-4000-8000-00000000002b', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), null, 'Posisi', 'Kapal sandar di dermaga pangkalan (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-371760000), private.demo_ts(-371760000), null),
    ('6440d3a0-0008-4000-8000-00000000002c', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), null, 'Tingkat kesiagaan', 'Tingkat III (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-371700000), private.demo_ts(-371700000), null),
    ('6440d3a0-0008-4000-8000-00000000002d', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), null, 'Tugas Pokok', 'Binpang / Tapkonis (demo)', 'B. TUGAS POKOK', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-371640000), private.demo_ts(-371640000), null),
    ('6440d3a0-0008-4000-8000-00000000002e', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), '05:30:00', 'Selesai waktu istirahat malam', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-371580000), private.demo_ts(-371580000), null),
    ('6440d3a0-0008-4000-8000-00000000002f', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), '06:00:00', 'Olahraga pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-371520000), private.demo_ts(-371520000), null),
    ('6440d3a0-0008-4000-8000-000000000030', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), '07:00:00', 'Apel pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-371460000), private.demo_ts(-371460000), null),
    ('6440d3a0-0008-4000-8000-000000000031', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), '07:30:00', 'Pemeriksaan alat teknis dan senjata', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-371400000), private.demo_ts(-371400000), null),
    ('6440d3a0-0008-4000-8000-000000000032', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), '08:00:00', 'Upacara penaikan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-374340000), private.demo_ts(-374340000), null),
    ('6440d3a0-0008-4000-8000-000000000033', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), '10:00:00', 'Waktu istirahat minum', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-374280000), private.demo_ts(-374280000), null),
    ('6440d3a0-0008-4000-8000-000000000034', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), '12:00:00', 'Istirahat siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-374220000), private.demo_ts(-374220000), null),
    ('6440d3a0-0008-4000-8000-000000000035', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), '13:30:00', 'Apel siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-374160000), private.demo_ts(-374160000), null),
    ('6440d3a0-0008-4000-8000-000000000036', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), '16:00:00', 'Perawatan dan kebersihan kapal', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-374100000), private.demo_ts(-374100000), null),
    ('6440d3a0-0008-4000-8000-000000000037', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), '18:00:00', 'Upacara penurunan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-374040000), private.demo_ts(-374040000), null),
    ('6440d3a0-0008-4000-8000-000000000038', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), '19:00:00', 'Apel divisi jaga', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-373980000), private.demo_ts(-373980000), null),
    ('6440d3a0-0008-4000-8000-000000000039', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), '22:00:00', 'Pembatasan lampu penerangan', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-373920000), private.demo_ts(-373920000), null),
    ('6440d3a0-0008-4000-8000-00000000003a', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), null, 'OPS', 'Kegiatan:
• Latihan peran orang jatuh ke laut', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-373860000), private.demo_ts(-373860000), 'OPS'),
    ('6440d3a0-0008-4000-8000-00000000003b', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), null, 'SIN', 'Kegiatan:
• Pembersihan filter bahan bakar', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-373800000), private.demo_ts(-373800000), 'SIN'),
    ('6440d3a0-0008-4000-8000-00000000003c', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), null, 'EKA', 'Kegiatan:
• Pemeriksaan lampu navigasi', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-373740000), private.demo_ts(-373740000), 'EKA'),
    ('6440d3a0-0008-4000-8000-00000000003d', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), null, 'LOG', 'Kegiatan:
• Inventarisasi bahan kering', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-373680000), private.demo_ts(-373680000), 'LOG'),
    ('6440d3a0-0008-4000-8000-00000000003e', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), null, 'Waspada terhadap tamu yang keluar masuk kapal', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-373620000), private.demo_ts(-373620000), null),
    ('6440d3a0-0008-4000-8000-00000000003f', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), null, 'Tingkatkan kewaspadaan bahaya kebakaran', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-373560000), private.demo_ts(-373560000), null),
    ('6440d3a0-0008-4000-8000-000000000040', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), null, 'Posisi', 'Kapal sandar di dermaga pangkalan (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-287100000), private.demo_ts(-287100000), null),
    ('6440d3a0-0008-4000-8000-000000000041', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), null, 'Tingkat kesiagaan', 'Tingkat III (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-287040000), private.demo_ts(-287040000), null),
    ('6440d3a0-0008-4000-8000-000000000042', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), null, 'Tugas Pokok', 'Binpang / Tapkonis (demo)', 'B. TUGAS POKOK', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286980000), private.demo_ts(-286980000), null),
    ('6440d3a0-0008-4000-8000-000000000043', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), '05:30:00', 'Selesai waktu istirahat malam', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286920000), private.demo_ts(-286920000), null),
    ('6440d3a0-0008-4000-8000-000000000044', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), '06:00:00', 'Olahraga pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286860000), private.demo_ts(-286860000), null),
    ('6440d3a0-0008-4000-8000-000000000045', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), '07:00:00', 'Apel pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286800000), private.demo_ts(-286800000), null),
    ('6440d3a0-0008-4000-8000-000000000046', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), '07:30:00', 'Pemeriksaan alat teknis dan senjata', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286740000), private.demo_ts(-286740000), null),
    ('6440d3a0-0008-4000-8000-000000000047', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), '08:00:00', 'Upacara penaikan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286680000), private.demo_ts(-286680000), null),
    ('6440d3a0-0008-4000-8000-000000000048', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), '10:00:00', 'Waktu istirahat minum', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286620000), private.demo_ts(-286620000), null),
    ('6440d3a0-0008-4000-8000-000000000049', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), '12:00:00', 'Istirahat siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286560000), private.demo_ts(-286560000), null),
    ('6440d3a0-0008-4000-8000-00000000004a', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), '13:30:00', 'Apel siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286500000), private.demo_ts(-286500000), null),
    ('6440d3a0-0008-4000-8000-00000000004b', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), '16:00:00', 'Perawatan dan kebersihan kapal', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286440000), private.demo_ts(-286440000), null),
    ('6440d3a0-0008-4000-8000-00000000004c', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), '18:00:00', 'Upacara penurunan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286380000), private.demo_ts(-286380000), null),
    ('6440d3a0-0008-4000-8000-00000000004d', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), '19:00:00', 'Apel divisi jaga', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286320000), private.demo_ts(-286320000), null),
    ('6440d3a0-0008-4000-8000-00000000004e', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), '22:00:00', 'Pembatasan lampu penerangan', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286260000), private.demo_ts(-286260000), null),
    ('6440d3a0-0008-4000-8000-00000000004f', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), null, 'OPS', 'Kegiatan:
• Pemeliharaan senjata ringan', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286200000), private.demo_ts(-286200000), 'OPS'),
    ('6440d3a0-0008-4000-8000-000000000050', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), null, 'SIN', 'Kegiatan:
• Uji jalan generator 2', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286140000), private.demo_ts(-286140000), 'SIN'),
    ('6440d3a0-0008-4000-8000-000000000051', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), null, 'EKA', 'Kegiatan:
• Kalibrasi tampilan radar navigasi', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286080000), private.demo_ts(-286080000), 'EKA'),
    ('6440d3a0-0008-4000-8000-000000000052', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), null, 'LOG', 'Kegiatan:
• Penerimaan bahan basah mingguan', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-286020000), private.demo_ts(-286020000), 'LOG'),
    ('6440d3a0-0008-4000-8000-000000000053', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), null, 'Waspada terhadap tamu yang keluar masuk kapal', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-285960000), private.demo_ts(-285960000), null),
    ('6440d3a0-0008-4000-8000-000000000054', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), null, 'Tingkatkan kewaspadaan bahaya kebakaran', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-285900000), private.demo_ts(-285900000), null),
    ('6440d3a0-0008-4000-8000-000000000055', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), null, 'Posisi', 'Kapal sandar di dermaga pangkalan (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-199440000), private.demo_ts(-199440000), null);
end
$seed$;
revoke all on function private.demo_seed_4() from public, anon, authenticated, service_role;

-- >>> BAGIAN 6/8 — private.demo_seed_5(): activity_logs, sea_watch_rotations, daily_watch_assignments <<<
do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null or to_regproc('public.ingest_vessel_gps') is not null then
    raise exception 'STOP: database ini tampak seperti PRODUKSI ALNAV DMS.';
  end if;
  if to_regclass('public.demo_meta') is null or to_regproc('public.demo_reset') is null then
    raise exception 'STOP: jalankan schema.sql dan functions.sql demo lebih dulu (hanya di proyek demo).';
  end if;
end
$guard$;

-- ---------- isi data demo bagian 5/6 (dipanggil oleh private.demo_seed()) ----------
create or replace function private.demo_seed_5() returns void
language plpgsql set search_path = '' as $seed$
begin
  insert into public.activity_logs (id, unit_id, activity_date, activity_time, title, description, category, status, created_by, verified_by, verified_at, created_at, updated_at, department_code) values
    ('6440d3a0-0008-4000-8000-000000000056', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), null, 'Tingkat kesiagaan', 'Tingkat III (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-199380000), private.demo_ts(-199380000), null),
    ('6440d3a0-0008-4000-8000-000000000057', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), null, 'Tugas Pokok', 'Binpang / Tapkonis (demo)', 'B. TUGAS POKOK', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-199320000), private.demo_ts(-199320000), null),
    ('6440d3a0-0008-4000-8000-000000000058', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), '05:30:00', 'Selesai waktu istirahat malam', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-199260000), private.demo_ts(-199260000), null),
    ('6440d3a0-0008-4000-8000-000000000059', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), '06:00:00', 'Olahraga pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-199200000), private.demo_ts(-199200000), null),
    ('6440d3a0-0008-4000-8000-00000000005a', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), '07:00:00', 'Apel pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-199140000), private.demo_ts(-199140000), null),
    ('6440d3a0-0008-4000-8000-00000000005b', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), '07:30:00', 'Pemeriksaan alat teknis dan senjata', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-199080000), private.demo_ts(-199080000), null),
    ('6440d3a0-0008-4000-8000-00000000005c', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), '08:00:00', 'Upacara penaikan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-199020000), private.demo_ts(-199020000), null),
    ('6440d3a0-0008-4000-8000-00000000005d', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), '10:00:00', 'Waktu istirahat minum', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-198960000), private.demo_ts(-198960000), null),
    ('6440d3a0-0008-4000-8000-00000000005e', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), '12:00:00', 'Istirahat siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-198900000), private.demo_ts(-198900000), null),
    ('6440d3a0-0008-4000-8000-00000000005f', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), '13:30:00', 'Apel siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-198840000), private.demo_ts(-198840000), null),
    ('6440d3a0-0008-4000-8000-000000000060', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), '16:00:00', 'Perawatan dan kebersihan kapal', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-198780000), private.demo_ts(-198780000), null),
    ('6440d3a0-0008-4000-8000-000000000061', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), '18:00:00', 'Upacara penurunan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-198720000), private.demo_ts(-198720000), null),
    ('6440d3a0-0008-4000-8000-000000000062', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), '19:00:00', 'Apel divisi jaga', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-198660000), private.demo_ts(-198660000), null),
    ('6440d3a0-0008-4000-8000-000000000063', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), '22:00:00', 'Pembatasan lampu penerangan', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-198600000), private.demo_ts(-198600000), null),
    ('6440d3a0-0008-4000-8000-000000000064', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), null, 'OPS', 'Kegiatan:
• Olahraga pagi di geladak
• Latihan peran kebakaran', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-201540000), private.demo_ts(-201540000), 'OPS'),
    ('6440d3a0-0008-4000-8000-000000000065', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), null, 'SIN', 'Kegiatan:
• Perawatan mesin bantu
• Pengecekan level oli mesin utama', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-201480000), private.demo_ts(-201480000), 'SIN'),
    ('6440d3a0-0008-4000-8000-000000000066', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), null, 'EKA', 'Kegiatan:
• Uji fungsi radio VHF', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-201420000), private.demo_ts(-201420000), 'EKA'),
    ('6440d3a0-0008-4000-8000-000000000067', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), null, 'LOG', 'Kegiatan:
• Penerimaan air tawar di dermaga', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-201360000), private.demo_ts(-201360000), 'LOG'),
    ('6440d3a0-0008-4000-8000-000000000068', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), null, 'Waspada terhadap tamu yang keluar masuk kapal', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-201300000), private.demo_ts(-201300000), null),
    ('6440d3a0-0008-4000-8000-000000000069', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), null, 'Tingkatkan kewaspadaan bahaya kebakaran', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-201240000), private.demo_ts(-201240000), null),
    ('6440d3a0-0008-4000-8000-00000000006a', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), null, 'Posisi', 'Kapal sandar di dermaga pangkalan (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114780000), private.demo_ts(-114780000), null),
    ('6440d3a0-0008-4000-8000-00000000006b', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), null, 'Tingkat kesiagaan', 'Tingkat III (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114720000), private.demo_ts(-114720000), null),
    ('6440d3a0-0008-4000-8000-00000000006c', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), null, 'Tugas Pokok', 'Binpang / Tapkonis (demo)', 'B. TUGAS POKOK', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114660000), private.demo_ts(-114660000), null),
    ('6440d3a0-0008-4000-8000-00000000006d', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), '05:30:00', 'Selesai waktu istirahat malam', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114600000), private.demo_ts(-114600000), null),
    ('6440d3a0-0008-4000-8000-00000000006e', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), '06:00:00', 'Olahraga pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114540000), private.demo_ts(-114540000), null),
    ('6440d3a0-0008-4000-8000-00000000006f', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), '07:00:00', 'Apel pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114480000), private.demo_ts(-114480000), null),
    ('6440d3a0-0008-4000-8000-000000000070', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), '07:30:00', 'Pemeriksaan alat teknis dan senjata', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114420000), private.demo_ts(-114420000), null),
    ('6440d3a0-0008-4000-8000-000000000071', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), '08:00:00', 'Upacara penaikan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114360000), private.demo_ts(-114360000), null),
    ('6440d3a0-0008-4000-8000-000000000072', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), '10:00:00', 'Waktu istirahat minum', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114300000), private.demo_ts(-114300000), null),
    ('6440d3a0-0008-4000-8000-000000000073', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), '12:00:00', 'Istirahat siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114240000), private.demo_ts(-114240000), null),
    ('6440d3a0-0008-4000-8000-000000000074', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), '13:30:00', 'Apel siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114180000), private.demo_ts(-114180000), null),
    ('6440d3a0-0008-4000-8000-000000000075', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), '16:00:00', 'Perawatan dan kebersihan kapal', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114120000), private.demo_ts(-114120000), null),
    ('6440d3a0-0008-4000-8000-000000000076', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), '18:00:00', 'Upacara penurunan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114060000), private.demo_ts(-114060000), null),
    ('6440d3a0-0008-4000-8000-000000000077', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), '19:00:00', 'Apel divisi jaga', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-114000000), private.demo_ts(-114000000), null),
    ('6440d3a0-0008-4000-8000-000000000078', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), '22:00:00', 'Pembatasan lampu penerangan', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-113940000), private.demo_ts(-113940000), null),
    ('6440d3a0-0008-4000-8000-000000000079', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), null, 'OPS', 'Kegiatan:
• Latihan peran orang jatuh ke laut', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-113880000), private.demo_ts(-113880000), 'OPS'),
    ('6440d3a0-0008-4000-8000-00000000007a', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), null, 'SIN', 'Kegiatan:
• Pembersihan filter bahan bakar', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-113820000), private.demo_ts(-113820000), 'SIN'),
    ('6440d3a0-0008-4000-8000-00000000007b', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), null, 'EKA', 'Kegiatan:
• Pemeriksaan lampu navigasi', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-113760000), private.demo_ts(-113760000), 'EKA'),
    ('6440d3a0-0008-4000-8000-00000000007c', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), null, 'LOG', 'Kegiatan:
• Inventarisasi bahan kering', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-113700000), private.demo_ts(-113700000), 'LOG'),
    ('6440d3a0-0008-4000-8000-00000000007d', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), null, 'Waspada terhadap tamu yang keluar masuk kapal', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-113640000), private.demo_ts(-113640000), null),
    ('6440d3a0-0008-4000-8000-00000000007e', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), null, 'Tingkatkan kewaspadaan bahaya kebakaran', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-113580000), private.demo_ts(-113580000), null),
    ('6440d3a0-0008-4000-8000-00000000007f', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), null, 'Posisi', 'Kapal sandar di dermaga pangkalan (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-27120000), private.demo_ts(-27120000), null),
    ('6440d3a0-0008-4000-8000-000000000080', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), null, 'Tingkat kesiagaan', 'Tingkat III (demo)', 'A. SITUASI', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-27060000), private.demo_ts(-27060000), null),
    ('6440d3a0-0008-4000-8000-000000000081', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), null, 'Tugas Pokok', 'Binpang / Tapkonis (demo)', 'B. TUGAS POKOK', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-27000000), private.demo_ts(-27000000), null),
    ('6440d3a0-0008-4000-8000-000000000082', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), '05:30:00', 'Selesai waktu istirahat malam', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26940000), private.demo_ts(-26940000), null),
    ('6440d3a0-0008-4000-8000-000000000083', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), '06:00:00', 'Olahraga pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26880000), private.demo_ts(-26880000), null),
    ('6440d3a0-0008-4000-8000-000000000084', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), '07:00:00', 'Apel pagi', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26820000), private.demo_ts(-26820000), null),
    ('6440d3a0-0008-4000-8000-000000000085', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), '07:30:00', 'Pemeriksaan alat teknis dan senjata', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26760000), private.demo_ts(-26760000), null),
    ('6440d3a0-0008-4000-8000-000000000086', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), '08:00:00', 'Upacara penaikan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26700000), private.demo_ts(-26700000), null),
    ('6440d3a0-0008-4000-8000-000000000087', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), '10:00:00', 'Waktu istirahat minum', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26640000), private.demo_ts(-26640000), null),
    ('6440d3a0-0008-4000-8000-000000000088', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), '12:00:00', 'Istirahat siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26580000), private.demo_ts(-26580000), null),
    ('6440d3a0-0008-4000-8000-000000000089', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), '13:30:00', 'Apel siang', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26520000), private.demo_ts(-26520000), null),
    ('6440d3a0-0008-4000-8000-00000000008a', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), '16:00:00', 'Perawatan dan kebersihan kapal', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26460000), private.demo_ts(-26460000), null),
    ('6440d3a0-0008-4000-8000-00000000008b', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), '18:00:00', 'Upacara penurunan bendera', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26400000), private.demo_ts(-26400000), null),
    ('6440d3a0-0008-4000-8000-00000000008c', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), '19:00:00', 'Apel divisi jaga', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26340000), private.demo_ts(-26340000), null),
    ('6440d3a0-0008-4000-8000-00000000008d', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), '22:00:00', 'Pembatasan lampu penerangan', '', 'C. UMUM', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26280000), private.demo_ts(-26280000), null),
    ('6440d3a0-0008-4000-8000-00000000008e', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), null, 'OPS', 'Kegiatan:
• Pemeliharaan senjata ringan', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26220000), private.demo_ts(-26220000), 'OPS'),
    ('6440d3a0-0008-4000-8000-00000000008f', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), null, 'SIN', 'Kegiatan:
• Uji jalan generator 2', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26160000), private.demo_ts(-26160000), 'SIN'),
    ('6440d3a0-0008-4000-8000-000000000090', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), null, 'EKA', 'Kegiatan:
• Kalibrasi tampilan radar navigasi', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26100000), private.demo_ts(-26100000), 'EKA'),
    ('6440d3a0-0008-4000-8000-000000000091', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), null, 'LOG', 'Kegiatan:
• Penerimaan bahan basah mingguan', 'D. KHUSUS', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-26040000), private.demo_ts(-26040000), 'LOG'),
    ('6440d3a0-0008-4000-8000-000000000092', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), null, 'Waspada terhadap tamu yang keluar masuk kapal', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-25980000), private.demo_ts(-25980000), null),
    ('6440d3a0-0008-4000-8000-000000000093', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), null, 'Tingkatkan kewaspadaan bahaya kebakaran', '', 'F. LAIN-LAIN', 'draft', '6440d3a0-0000-4000-8000-0000000000a1', null, null, private.demo_ts(-25920000), private.demo_ts(-25920000), null);

  insert into public.sea_watch_rotations (id, unit_id, duty_date, watch_code, division, set_by, created_at, updated_at) values
    ('6440d3a0-0009-4000-8000-000000000001', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), 'PH-MH', 'B', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-63000000), private.demo_ts(-63000000)),
    ('6440d3a0-0009-4000-8000-000000000002', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), 'PT-DH', 'C', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-63000000), private.demo_ts(-63000000)),
    ('6440d3a0-0009-4000-8000-000000000003', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), 'SH-LM', 'A', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-63000000), private.demo_ts(-63000000)),
    ('6440d3a0-0009-4000-8000-000000000004', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), 'PH-MH', 'C', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(23400000), private.demo_ts(23400000)),
    ('6440d3a0-0009-4000-8000-000000000005', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), 'PT-DH', 'A', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(23400000), private.demo_ts(23400000)),
    ('6440d3a0-0009-4000-8000-000000000006', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), 'SH-LM', 'B', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(23400000), private.demo_ts(23400000));

  insert into public.daily_watch_assignments (id, unit_id, duty_date, duty_role, selected_by, created_at, watch_type, old_watch_personnel_id, new_watch_personnel_id, old_watch_name, old_watch_rank, old_watch_nrp, new_watch_name, new_watch_rank, new_watch_nrp, handover_notes) values
    ('6440d3a0-000b-4000-8000-000000000001', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), 'Perwira Jaga', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-492900000), 'Jaga Darat', '6440d3a0-0001-4000-8000-000000000004', '6440d3a0-0001-4000-8000-000000000005', 'Rizky Hidayat', 'Letda Laut (T)', 'DEMO-10439', 'Yoga Prasetyo', 'Letda Laut (E)', 'DEMO-10452', 'Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)'),
    ('6440d3a0-000b-4000-8000-000000000002', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), 'Perwira Jaga', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-406500000), 'Jaga Darat', '6440d3a0-0001-4000-8000-000000000005', '6440d3a0-0001-4000-8000-000000000003', 'Yoga Prasetyo', 'Letda Laut (E)', 'DEMO-10452', 'Dimas Saputra', 'Lettu Laut (P)', 'DEMO-10426', 'Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)'),
    ('6440d3a0-000b-4000-8000-000000000003', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), 'Perwira Jaga', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-320100000), 'Jaga Darat', '6440d3a0-0001-4000-8000-000000000003', '6440d3a0-0001-4000-8000-000000000004', 'Dimas Saputra', 'Lettu Laut (P)', 'DEMO-10426', 'Rizky Hidayat', 'Letda Laut (T)', 'DEMO-10439', 'Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)'),
    ('6440d3a0-000b-4000-8000-000000000004', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), 'Perwira Jaga', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(-233700000), 'Jaga Darat', '6440d3a0-0001-4000-8000-000000000004', '6440d3a0-0001-4000-8000-000000000005', 'Rizky Hidayat', 'Letda Laut (T)', 'DEMO-10439', 'Yoga Prasetyo', 'Letda Laut (E)', 'DEMO-10452', 'Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)'),
    ('6440d3a0-000b-4000-8000-000000000005', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), 'Perwira Jaga', '6440d3a0-0000-4000-8000-0000000000a3', private.demo_ts(-147300000), 'Jaga Darat', '6440d3a0-0001-4000-8000-000000000005', '6440d3a0-0001-4000-8000-000000000003', 'Yoga Prasetyo', 'Letda Laut (E)', 'DEMO-10452', 'Dimas Saputra', 'Lettu Laut (P)', 'DEMO-10426', 'Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)'),
    ('6440d3a0-000b-4000-8000-000000000006', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), 'Perwira Jaga', '6440d3a0-0000-4000-8000-0000000000a4', private.demo_ts(-60900000), 'Jaga Darat', '6440d3a0-0001-4000-8000-000000000003', '6440d3a0-0001-4000-8000-000000000004', 'Dimas Saputra', 'Lettu Laut (P)', 'DEMO-10426', 'Rizky Hidayat', 'Letda Laut (T)', 'DEMO-10439', 'Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)'),
    ('6440d3a0-000b-4000-8000-000000000007', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(0), 'Perwira Jaga', '6440d3a0-0000-4000-8000-0000000000a5', private.demo_ts(25500000), 'Jaga Darat', '6440d3a0-0001-4000-8000-000000000004', '6440d3a0-0001-4000-8000-000000000005', 'Rizky Hidayat', 'Letda Laut (T)', 'DEMO-10439', 'Yoga Prasetyo', 'Letda Laut (E)', 'DEMO-10452', 'Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)');
end
$seed$;
revoke all on function private.demo_seed_5() from public, anon, authenticated, service_role;

-- >>> BAGIAN 7/8 — private.demo_seed_6(): daily_watch_reports <<<
do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null or to_regproc('public.ingest_vessel_gps') is not null then
    raise exception 'STOP: database ini tampak seperti PRODUKSI ALNAV DMS.';
  end if;
  if to_regclass('public.demo_meta') is null or to_regproc('public.demo_reset') is null then
    raise exception 'STOP: jalankan schema.sql dan functions.sql demo lebih dulu (hanya di proyek demo).';
  end if;
end
$guard$;

-- ---------- isi data demo bagian 6/6 (dipanggil oleh private.demo_seed()) ----------
create or replace function private.demo_seed_6() returns void
language plpgsql set search_path = '' as $seed$
begin
  insert into public.daily_watch_reports (id, unit_id, duty_date, assignment_id, report_data, additional_notes, created_by, status, approval_text, approved_by, approved_at, created_at, updated_at, department_code) values
    ('6440d3a0-000a-4000-8000-000000000001', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-6), '6440d3a0-000b-4000-8000-000000000001', '{"watch_assignment":{"duty_role":"Perwira Jaga","watch_type":"Jaga Darat","old_watch_name":"Rizky Hidayat","old_watch_rank":"Letda Laut (T)","old_watch_nrp":"DEMO-10439","new_watch_name":"Yoga Prasetyo","new_watch_rank":"Letda Laut (E)","new_watch_nrp":"DEMO-10452","handover_notes":"Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)"},"activity_logs":[{"activity_time":null,"title":"Posisi","description":"Kapal sandar di dermaga pangkalan (demo)","category":"A. SITUASI"},{"activity_time":null,"title":"Tingkat kesiagaan","description":"Tingkat III (demo)","category":"A. SITUASI"},{"activity_time":null,"title":"Tugas Pokok","description":"Binpang / Tapkonis (demo)","category":"B. TUGAS POKOK"},{"activity_time":null,"title":"OPS","description":"Kegiatan:\n• Pemeliharaan senjata ringan","category":"D. KHUSUS"},{"activity_time":null,"title":"SIN","description":"Kegiatan:\n• Uji jalan generator 2","category":"D. KHUSUS"},{"activity_time":null,"title":"EKA","description":"Kegiatan:\n• Kalibrasi tampilan radar navigasi","category":"D. KHUSUS"},{"activity_time":null,"title":"LOG","description":"Kegiatan:\n• Penerimaan bahan basah mingguan","category":"D. KHUSUS"},{"activity_time":null,"title":"Waspada terhadap tamu yang keluar masuk kapal","description":"","category":"F. LAIN-LAIN"},{"activity_time":null,"title":"Tingkatkan kewaspadaan bahaya kebakaran","description":"","category":"F. LAIN-LAIN"}],"checklists":[]}'::jsonb, '', '6440d3a0-0000-4000-8000-0000000000a5', 'approved', 'APPROVED', '6440d3a0-0000-4000-8000-0000000000a2', private.demo_ts(-399600000), private.demo_ts(-403200000), private.demo_ts(-399600000), null),
    ('6440d3a0-000a-4000-8000-000000000002', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-5), '6440d3a0-000b-4000-8000-000000000002', '{"watch_assignment":{"duty_role":"Perwira Jaga","watch_type":"Jaga Darat","old_watch_name":"Yoga Prasetyo","old_watch_rank":"Letda Laut (E)","old_watch_nrp":"DEMO-10452","new_watch_name":"Dimas Saputra","new_watch_rank":"Lettu Laut (P)","new_watch_nrp":"DEMO-10426","handover_notes":"Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)"},"activity_logs":[{"activity_time":null,"title":"Posisi","description":"Kapal sandar di dermaga pangkalan (demo)","category":"A. SITUASI"},{"activity_time":null,"title":"Tingkat kesiagaan","description":"Tingkat III (demo)","category":"A. SITUASI"},{"activity_time":null,"title":"Tugas Pokok","description":"Binpang / Tapkonis (demo)","category":"B. TUGAS POKOK"},{"activity_time":null,"title":"OPS","description":"Kegiatan:\n• Olahraga pagi di geladak\n• Latihan peran kebakaran","category":"D. KHUSUS"},{"activity_time":null,"title":"SIN","description":"Kegiatan:\n• Perawatan mesin bantu\n• Pengecekan level oli mesin utama","category":"D. KHUSUS"},{"activity_time":null,"title":"EKA","description":"Kegiatan:\n• Uji fungsi radio VHF","category":"D. KHUSUS"},{"activity_time":null,"title":"LOG","description":"Kegiatan:\n• Penerimaan air tawar di dermaga","category":"D. KHUSUS"},{"activity_time":null,"title":"Waspada terhadap tamu yang keluar masuk kapal","description":"","category":"F. LAIN-LAIN"},{"activity_time":null,"title":"Tingkatkan kewaspadaan bahaya kebakaran","description":"","category":"F. LAIN-LAIN"}],"checklists":[]}'::jsonb, '', '6440d3a0-0000-4000-8000-0000000000a3', 'approved', 'APPROVED', '6440d3a0-0000-4000-8000-0000000000a2', private.demo_ts(-313200000), private.demo_ts(-316800000), private.demo_ts(-313200000), null),
    ('6440d3a0-000a-4000-8000-000000000003', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-4), '6440d3a0-000b-4000-8000-000000000003', '{"watch_assignment":{"duty_role":"Perwira Jaga","watch_type":"Jaga Darat","old_watch_name":"Dimas Saputra","old_watch_rank":"Lettu Laut (P)","old_watch_nrp":"DEMO-10426","new_watch_name":"Rizky Hidayat","new_watch_rank":"Letda Laut (T)","new_watch_nrp":"DEMO-10439","handover_notes":"Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)"},"activity_logs":[{"activity_time":null,"title":"Posisi","description":"Kapal sandar di dermaga pangkalan (demo)","category":"A. SITUASI"},{"activity_time":null,"title":"Tingkat kesiagaan","description":"Tingkat III (demo)","category":"A. SITUASI"},{"activity_time":null,"title":"Tugas Pokok","description":"Binpang / Tapkonis (demo)","category":"B. TUGAS POKOK"},{"activity_time":null,"title":"OPS","description":"Kegiatan:\n• Latihan peran orang jatuh ke laut","category":"D. KHUSUS"},{"activity_time":null,"title":"SIN","description":"Kegiatan:\n• Pembersihan filter bahan bakar","category":"D. KHUSUS"},{"activity_time":null,"title":"EKA","description":"Kegiatan:\n• Pemeriksaan lampu navigasi","category":"D. KHUSUS"},{"activity_time":null,"title":"LOG","description":"Kegiatan:\n• Inventarisasi bahan kering","category":"D. KHUSUS"},{"activity_time":null,"title":"Waspada terhadap tamu yang keluar masuk kapal","description":"","category":"F. LAIN-LAIN"},{"activity_time":null,"title":"Tingkatkan kewaspadaan bahaya kebakaran","description":"","category":"F. LAIN-LAIN"}],"checklists":[]}'::jsonb, '', '6440d3a0-0000-4000-8000-0000000000a4', 'approved', 'APPROVED', '6440d3a0-0000-4000-8000-0000000000a2', private.demo_ts(-226800000), private.demo_ts(-230400000), private.demo_ts(-226800000), null),
    ('6440d3a0-000a-4000-8000-000000000004', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-3), '6440d3a0-000b-4000-8000-000000000004', '{"watch_assignment":{"duty_role":"Perwira Jaga","watch_type":"Jaga Darat","old_watch_name":"Rizky Hidayat","old_watch_rank":"Letda Laut (T)","old_watch_nrp":"DEMO-10439","new_watch_name":"Yoga Prasetyo","new_watch_rank":"Letda Laut (E)","new_watch_nrp":"DEMO-10452","handover_notes":"Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)"},"activity_logs":[{"activity_time":null,"title":"Posisi","description":"Kapal sandar di dermaga pangkalan (demo)","category":"A. SITUASI"},{"activity_time":null,"title":"Tingkat kesiagaan","description":"Tingkat III (demo)","category":"A. SITUASI"},{"activity_time":null,"title":"Tugas Pokok","description":"Binpang / Tapkonis (demo)","category":"B. TUGAS POKOK"},{"activity_time":null,"title":"OPS","description":"Kegiatan:\n• Pemeliharaan senjata ringan","category":"D. KHUSUS"},{"activity_time":null,"title":"SIN","description":"Kegiatan:\n• Uji jalan generator 2","category":"D. KHUSUS"},{"activity_time":null,"title":"EKA","description":"Kegiatan:\n• Kalibrasi tampilan radar navigasi","category":"D. KHUSUS"},{"activity_time":null,"title":"LOG","description":"Kegiatan:\n• Penerimaan bahan basah mingguan","category":"D. KHUSUS"},{"activity_time":null,"title":"Waspada terhadap tamu yang keluar masuk kapal","description":"","category":"F. LAIN-LAIN"},{"activity_time":null,"title":"Tingkatkan kewaspadaan bahaya kebakaran","description":"","category":"F. LAIN-LAIN"}],"checklists":[]}'::jsonb, '', '6440d3a0-0000-4000-8000-0000000000a5', 'approved', 'APPROVED', '6440d3a0-0000-4000-8000-0000000000a2', private.demo_ts(-140400000), private.demo_ts(-144000000), private.demo_ts(-140400000), null),
    ('6440d3a0-000a-4000-8000-000000000005', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-2), '6440d3a0-000b-4000-8000-000000000005', '{"watch_assignment":{"duty_role":"Perwira Jaga","watch_type":"Jaga Darat","old_watch_name":"Yoga Prasetyo","old_watch_rank":"Letda Laut (E)","old_watch_nrp":"DEMO-10452","new_watch_name":"Dimas Saputra","new_watch_rank":"Lettu Laut (P)","new_watch_nrp":"DEMO-10426","handover_notes":"Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)"},"activity_logs":[{"activity_time":null,"title":"Posisi","description":"Kapal sandar di dermaga pangkalan (demo)","category":"A. SITUASI"},{"activity_time":null,"title":"Tingkat kesiagaan","description":"Tingkat III (demo)","category":"A. SITUASI"},{"activity_time":null,"title":"Tugas Pokok","description":"Binpang / Tapkonis (demo)","category":"B. TUGAS POKOK"},{"activity_time":null,"title":"OPS","description":"Kegiatan:\n• Olahraga pagi di geladak\n• Latihan peran kebakaran","category":"D. KHUSUS"},{"activity_time":null,"title":"SIN","description":"Kegiatan:\n• Perawatan mesin bantu\n• Pengecekan level oli mesin utama","category":"D. KHUSUS"},{"activity_time":null,"title":"EKA","description":"Kegiatan:\n• Uji fungsi radio VHF","category":"D. KHUSUS"},{"activity_time":null,"title":"LOG","description":"Kegiatan:\n• Penerimaan air tawar di dermaga","category":"D. KHUSUS"},{"activity_time":null,"title":"Waspada terhadap tamu yang keluar masuk kapal","description":"","category":"F. LAIN-LAIN"},{"activity_time":null,"title":"Tingkatkan kewaspadaan bahaya kebakaran","description":"","category":"F. LAIN-LAIN"}],"checklists":[]}'::jsonb, '', '6440d3a0-0000-4000-8000-0000000000a3', 'approved', 'APPROVED', '6440d3a0-0000-4000-8000-0000000000a2', private.demo_ts(-54000000), private.demo_ts(-57600000), private.demo_ts(-54000000), null),
    ('6440d3a0-000a-4000-8000-000000000006', '6440d3a0-0000-4000-8000-000000000644', private.demo_day(-1), '6440d3a0-000b-4000-8000-000000000006', '{"watch_assignment":{"duty_role":"Perwira Jaga","watch_type":"Jaga Darat","old_watch_name":"Dimas Saputra","old_watch_rank":"Lettu Laut (P)","old_watch_nrp":"DEMO-10426","new_watch_name":"Rizky Hidayat","new_watch_rank":"Letda Laut (T)","new_watch_nrp":"DEMO-10439","handover_notes":"Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)"},"activity_logs":[{"activity_time":null,"title":"Posisi","description":"Kapal sandar di dermaga pangkalan (demo)","category":"A. SITUASI"},{"activity_time":null,"title":"Tingkat kesiagaan","description":"Tingkat III (demo)","category":"A. SITUASI"},{"activity_time":null,"title":"Tugas Pokok","description":"Binpang / Tapkonis (demo)","category":"B. TUGAS POKOK"},{"activity_time":null,"title":"OPS","description":"Kegiatan:\n• Latihan peran orang jatuh ke laut","category":"D. KHUSUS"},{"activity_time":null,"title":"SIN","description":"Kegiatan:\n• Pembersihan filter bahan bakar","category":"D. KHUSUS"},{"activity_time":null,"title":"EKA","description":"Kegiatan:\n• Pemeriksaan lampu navigasi","category":"D. KHUSUS"},{"activity_time":null,"title":"LOG","description":"Kegiatan:\n• Inventarisasi bahan kering","category":"D. KHUSUS"},{"activity_time":null,"title":"Waspada terhadap tamu yang keluar masuk kapal","description":"","category":"F. LAIN-LAIN"},{"activity_time":null,"title":"Tingkatkan kewaspadaan bahaya kebakaran","description":"","category":"F. LAIN-LAIN"}],"checklists":[]}'::jsonb, 'Mohon pemeriksaan Komandan (demo)', '6440d3a0-0000-4000-8000-0000000000a4', 'submitted', null, null, null, private.demo_ts(28800000), private.demo_ts(28800000), null);
end
$seed$;
revoke all on function private.demo_seed_6() from public, anon, authenticated, service_role;

-- >>> BAGIAN 8/8 — pembungkus private.demo_seed() + pengisian pertama <<<
do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null or to_regproc('public.ingest_vessel_gps') is not null then
    raise exception 'STOP: database ini tampak seperti PRODUKSI ALNAV DMS.';
  end if;
  if to_regclass('public.demo_meta') is null or to_regproc('public.demo_reset') is null then
    raise exception 'STOP: jalankan schema.sql dan functions.sql demo lebih dulu (hanya di proyek demo).';
  end if;
  if to_regprocedure('private.demo_seed_1()') is null
     or to_regprocedure('private.demo_seed_2()') is null
     or to_regprocedure('private.demo_seed_3()') is null
     or to_regprocedure('private.demo_seed_4()') is null
     or to_regprocedure('private.demo_seed_5()') is null
     or to_regprocedure('private.demo_seed_6()') is null then
    raise exception 'STOP: terapkan dulu BAGIAN 1-7 seed.sql (fungsi private.demo_seed_<n>() belum lengkap).';
  end if;
end
$guard$;

-- ---------- isi data demo (dipanggil oleh public.demo_reset()) ----------
create or replace function private.demo_seed() returns void
language plpgsql set search_path = '' as $seed$
begin
  -- Riwayat yang sudah disetujui/di-Randu memakai waktu lampau; trigger penjaga yang mengisi now()
  -- dimatikan hanya selama seed (DDL transaksional: bila gagal, trigger tetap aktif).
  alter table public.daily_watch_reports disable trigger guard_daily_watch_report_changes;
  alter table public.phst_commander_reviews disable trigger prepare_phst_commander_review;
  -- inventory_items memakai saldo AWAL; trigger apply_stock_movement_balance menerapkan mutasi.
  perform private.demo_seed_1();
  perform private.demo_seed_2();
  perform private.demo_seed_3();
  perform private.demo_seed_4();
  perform private.demo_seed_5();
  perform private.demo_seed_6();
  alter table public.daily_watch_reports enable trigger guard_daily_watch_report_changes;
  alter table public.phst_commander_reviews enable trigger prepare_phst_commander_review;
  truncate table public.audit_logs restart identity;
end
$seed$;
revoke all on function private.demo_seed() from public, anon, authenticated, service_role;

-- ---------- pengisian pertama (non-destruktif) ----------
-- Hanya mengisi bila database demo masih kosong. Untuk mengosongkan lalu mengisi ulang data demo
-- (misalnya setelah dipakai pengunjung), jalankan dari SQL editor:  select public.demo_reset();
do $fill$
begin
  if exists (select 1 from public.units) then
    raise notice 'Data demo sudah ada; tidak diisi ulang. Untuk reset penuh jalankan: select public.demo_reset();';
  else
    perform private.demo_seed();
    perform public.demo_ensure_today();
    raise notice 'Data demo terisi.';
  end if;
  -- sentinel untuk proxy: ditulis setelah data ada
  insert into public.demo_meta (id, is_demo) values (1, true) on conflict (id) do nothing;
end
$fill$;
