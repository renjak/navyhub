-- =====================================================================================
-- ALNAV DMS 2.1.5 — LAPORAN KESIAPAN, PERINTAH MALAM, PENGUMUMAN, RENCANA BEKAL ULANG, RAKIT PENOLONG,
-- PASANG SURUT & ARUS (+ tabel sensor onboard yang selalu kosong) UNTUK DATABASE DEMO (web demo KABUZEN)
-- Target: HANYA proyek Supabase demo "ALNAV DMS" (rjuldxmnfljslehxzsom). JANGAN di produksi.
-- Jalankan setelah schema.sql, functions.sql dan seed.sql (archive.sql tidak diperlukan). Dapat dijalankan
-- ulang (idempoten): create table/index if not exists, create or replace function/trigger, isi contoh hanya
-- bila belum ada. Tidak ada perintah destruktif di tingkat atas (public.demo_reset_v215() hanya dari SQL editor).
--
-- Isi:
--   * Tabel dengan kolom, CHECK dan indeks unik yang sama dengan migrasi produksi
--     20261130120000_v215_readiness_night_notices.sql, 20261130120100_v215_resupply_reference.sql dan
--     20261130120200_v215_sensor_readings.sql, ditambah kolom khusus demo is_seed (baris contoh).
--     Sengaja TANPA foreign key ke units/profiles/inventory_items: public.demo_reset() men-TRUNCATE tabel itu
--     tanpa CASCADE, dan foreign key dari tabel ini akan menggagalkan reset. Gantinya: CHECK unit demo dan
--     trigger yang mengisi pelaku = KABUZEN. Foreign key antar-tabel baru tetap ada
--     (night_order_acks → night_orders ON DELETE RESTRICT, resupply_plan_items → resupply_plans ON DELETE CASCADE).
--   * RLS aktif tanpa policy; hak hanya service_role (proxy /api/demo), sesuai alur:
--       readiness_reports, night_orders, resupply_plans, resupply_plan_items, liferafts: select/insert/update/delete
--       night_order_acks: select/insert;  crew_notices, tide_entries: select/insert/delete
--       vessel_sensor_readings: select saja (tidak ada data sensor demo; fungsi ingest TIDAK dibuat di demo).
--   * Trigger alur dengan nama, kode galat dan pesan yang sama dengan produksi. Perbedaan demo: dengan service_role
--     (auth.uid() kosong) pelaku = private.demo_user_id() = KABUZEN (admin), sehingga KABUZEN dapat mencoba setiap
--     langkah: susun draf → ajukan → Diketahui/Disetujui Komandan (lalu terkunci), "Tarik kembali" laporan/rencana
--     yang diajukan ke draf selama belum Diketahui/Disetujui (keputusan pemilik 30 Nov 2026; isi tidak boleh berubah
--     bersamaan, snapshot dihitung ulang saat diajukan lagi), tulis → terbitkan Perintah Malam (lalu terkunci) →
--     tandai dibaca, buat/hapus pengumuman, kelola rakit dan pasang surut.
--   * Struktur organisasi (keputusan pemilik 30 Nov 2026, sama dengan src/app/orgDivisions.ts dan produksi): tetap 4
--     departemen; divisi OPS → Senbah, Navkom · SIN → MPK, MB · LOG → Minlog · EKA → tanpa divisi. readiness_reports.division
--     null = tingkat departemen, selain itu harus pasangan yang sah (CHECK readiness_reports_division_check); trigger
--     menyamakan huruf lebih dulu ('navkom' → 'Navkom'), nilai lain → 23514 'Divisi tidak sesuai struktur organisasi
--     departemen.' (Tidak terkait divisi jaga A/B/C.)
--   * Data personel Komandan KRI (data asli, id 6440d3a0-0001-4000-8000-000000000001) dikunci: trigger
--     demo_lock_komandan_personnel menolak UPDATE/DELETE (42501 'Data Komandan (asli) dikunci di demo dan tidak dapat
--     diubah.') kecuali set_config('alnav.demo_seed', 'on', true) di transaksi pemilik. demo_reset() tetap jalan.
--     Baris contoh (is_seed) tidak dapat dihapus lewat API ("Data contoh tidak dapat dihapus di demo.").
--     Baris dari API selalu is_seed = false. Batas 2000 baris per tabel (private.demo_row_cap dari functions.sql).
--     Jejak audit: private.write_audit_log (functions.sql) pada semua tabel kecuali sensor.
--   * public.demo_ensure_v215() (service_role; dipanggil proxy paling sering sekali per 10 menit per instance dan di
--     akhir file ini): isi contoh FIKTIF bertanda "(demo)" bila belum ada — laporan kesiapan tingkat departemen
--     OPS/SIN/EKA/LOG kemarin dan hari ini (draf/diajukan/diketahui) ditambah laporan divisi hari ini (OPS Senbah +
--     Navkom, SIN MPK + MB, LOG Minlog; draf/diajukan), satu Perintah Malam terbit hari ini + tanda baca tiga awak, tiga
--     pengumuman, satu draf Rencana Bekal Ulang DEPLOG (baris DIHITUNG dari stok/tangki demo saat itu), empat rakit,
--     pasang surut & arus hari ini dan besok (source_ref "Tabel contoh (demo) …"); tidak ada data sensor.
--     Baris contoh harian yang lebih tua dari 30 hari dipangkas. Isi sama dengan buildDemoV215Dataset()
--     (src/app/demo/dataset.ts) yang dipakai mesin offline browser.
--   * public.demo_reset_v215() — HANYA dari SQL editor (pemilik): kosongkan tabel 2.1.5 lalu isi ulang contoh.
--     Jalankan setelah public.demo_reset() bila ingin data 2.1.5 ikut kembali ke awal.
--   Komandan pada data contoh = akun Komandan demo (data asli dari pemilik, tidak diubah di sini).
-- =====================================================================================

do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null or to_regproc('public.ingest_vessel_gps') is not null
     or to_regproc('public.ingest_vessel_sensor') is not null or to_regproc('public.admin_set_profile_role') is not null then
    raise exception 'STOP: database ini tampak seperti PRODUKSI ALNAV DMS.';
  end if;
  if to_regclass('public.demo_meta') is null then
    raise exception 'STOP: public.demo_meta tidak ada. Jalankan schema.sql demo lebih dulu (dan hanya di proyek demo).';
  end if;
  if to_regprocedure('private.write_audit_log()') is null or to_regprocedure('private.demo_user_id()') is null
     or to_regprocedure('private.demo_row_cap()') is null or to_regprocedure('private.demo_today()') is null then
    raise exception 'STOP: jalankan functions.sql demo lebih dulu.';
  end if;
  if exists (select 1 from public.units where id <> '6440d3a0-0000-4000-8000-000000000644'::uuid) then
    raise exception 'STOP: tabel public.units berisi unit selain unit demo. Hentikan.';
  end if;
  if not exists (select 1 from public.profiles where id = '6440d3a0-0000-4000-8000-0000000000a1'::uuid) then
    raise exception 'STOP: akun demo KABUZEN belum ada. Jalankan seed.sql demo lebih dulu.';
  end if;
end
$guard$;

-- =================================================================================== tabel
create table if not exists public.readiness_reports (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null check (unit_id = '6440d3a0-0000-4000-8000-000000000644'::uuid),
  report_date date not null default ((now() at time zone 'Asia/Jakarta')::date),
  department_code text not null check (department_code in ('OPS', 'SIN', 'EKA', 'LOG')),
  division text,
  personel_status text not null check (personel_status in ('siap', 'siap_terbatas', 'tidak_siap')),
  materiil_status text not null check (materiil_status in ('siap', 'siap_terbatas', 'tidak_siap')),
  logistik_status text not null check (logistik_status in ('siap', 'siap_terbatas', 'tidak_siap')),
  summary text check (summary is null or char_length(summary) <= 4000),
  snapshot jsonb,
  status text not null default 'draft' check (status in ('draft', 'diajukan', 'diketahui')),
  created_by uuid not null,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_by uuid,
  submitted_by_name text,
  submitted_at timestamptz,
  acknowledged_by uuid,
  acknowledged_by_name text,
  acknowledged_at timestamptz,
  commander_note text check (commander_note is null or char_length(commander_note) <= 2000),
  is_seed boolean not null default false,
  -- divisi tetap per departemen (sama dengan src/app/orgDivisions.ts dan migrasi produksi); null = tingkat departemen
  constraint readiness_reports_division_check check (
    division is null
    or (department_code = 'OPS' and division in ('Senbah', 'Navkom'))
    or (department_code = 'SIN' and division in ('MPK', 'MB'))
    or (department_code = 'LOG' and division = 'Minlog')
  ),
  constraint readiness_reports_chain_check check (
    (status = 'draft' and submitted_at is null and acknowledged_at is null and commander_note is null)
    or (status = 'diajukan' and submitted_by is not null and submitted_at is not null and acknowledged_at is null
        and commander_note is null)
    or (status = 'diketahui' and submitted_by is not null and submitted_at is not null
        and acknowledged_by is not null and acknowledged_at is not null)
  )
);
comment on table public.readiness_reports is
  'DEMO Laporan Kesiapan (data fiktif). Kolom sama dengan produksi + is_seed (baris contoh).';
/* Pemasangan lama (sebelum keputusan pemilik 30 Nov 2026) memakai CHECK kolom "divisi teks bebas <= 60" dengan nama
   bawaan yang sama (readiness_reports_division_check). Ganti dengan CHECK struktur organisasi; baris lama yang
   tidak sesuai tidak diubah/dihapus (constraint NOT VALID, divalidasi bila semua baris sudah sesuai). */
do $division$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.readiness_reports'::regclass and conname = 'readiness_reports_division_check'
      and pg_get_constraintdef(oid) like '%Senbah%'
  ) then
    alter table public.readiness_reports drop constraint if exists readiness_reports_division_check;
    alter table public.readiness_reports add constraint readiness_reports_division_check check (
      division is null
      or (department_code = 'OPS' and division in ('Senbah', 'Navkom'))
      or (department_code = 'SIN' and division in ('MPK', 'MB'))
      or (department_code = 'LOG' and division = 'Minlog')
    ) not valid;
    begin
      alter table public.readiness_reports validate constraint readiness_reports_division_check;
    exception when check_violation then
      raise notice 'readiness_reports: ada laporan lama dengan divisi di luar struktur organisasi; constraint tetap NOT VALID.';
    end;
  end if;
end
$division$;
create unique index if not exists readiness_reports_unit_day_dept_division_key
  on public.readiness_reports (unit_id, report_date, department_code, coalesce(lower(division), ''));
create index if not exists readiness_reports_unit_status_idx on public.readiness_reports (unit_id, status, report_date desc);

create table if not exists public.night_orders (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null check (unit_id = '6440d3a0-0000-4000-8000-000000000644'::uuid),
  order_date date not null default ((now() at time zone 'Asia/Jakarta')::date),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  status text not null default 'draf' check (status in ('draf', 'terbit')),
  created_by uuid not null,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  issued_at timestamptz,
  issued_by uuid,
  issued_by_name text,
  is_seed boolean not null default false,
  constraint night_orders_issue_check check (
    (status = 'draf' and issued_at is null and issued_by is null)
    or (status = 'terbit' and issued_at is not null and issued_by is not null)
  )
);
comment on table public.night_orders is 'DEMO Perintah Malam (data fiktif). Kolom sama dengan produksi + is_seed.';
create index if not exists night_orders_unit_date_idx on public.night_orders (unit_id, order_date desc, created_at desc);

create table if not exists public.night_order_acks (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.night_orders(id) on delete restrict,
  unit_id uuid not null check (unit_id = '6440d3a0-0000-4000-8000-000000000644'::uuid),
  user_id uuid not null,
  user_name text,
  acknowledged_at timestamptz not null default now(),
  is_seed boolean not null default false,
  constraint night_order_acks_order_user_key unique (order_id, user_id)
);
comment on table public.night_order_acks is 'DEMO tanda baca Perintah Malam (data fiktif). Kolom sama dengan produksi + is_seed.';

create table if not exists public.crew_notices (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null check (unit_id = '6440d3a0-0000-4000-8000-000000000644'::uuid),
  title text not null check (char_length(btrim(title)) between 1 and 150),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  priority text not null default 'biasa' check (priority in ('biasa', 'penting')),
  posted_by uuid not null,
  posted_by_name text,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  is_seed boolean not null default false,
  constraint crew_notices_expiry_check check (expires_at is null or expires_at > created_at)
);
comment on table public.crew_notices is 'DEMO Pengumuman (data fiktif). Kolom sama dengan produksi + is_seed.';
create index if not exists crew_notices_unit_created_idx on public.crew_notices (unit_id, created_at desc);

create table if not exists public.resupply_plans (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null check (unit_id = '6440d3a0-0000-4000-8000-000000000644'::uuid),
  department_code text not null check (department_code in ('OPS', 'SIN', 'EKA', 'LOG')),
  plan_date date not null default ((now() at time zone 'Asia/Jakarta')::date),
  title text check (title is null or char_length(title) between 1 and 150),
  notes text check (notes is null or char_length(notes) <= 2000),
  status text not null default 'draf' check (status in ('draf', 'diajukan', 'disetujui')),
  created_by uuid not null,
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_by uuid,
  submitted_by_name text,
  submitted_at timestamptz,
  approved_by uuid,
  approved_by_name text,
  approved_at timestamptz,
  commander_note text check (commander_note is null or char_length(commander_note) <= 2000),
  is_seed boolean not null default false,
  constraint resupply_plans_chain_check check (
    (status = 'draf' and submitted_at is null and approved_at is null and commander_note is null)
    or (status = 'diajukan' and submitted_by is not null and submitted_at is not null and approved_at is null
        and commander_note is null)
    or (status = 'disetujui' and submitted_by is not null and submitted_at is not null
        and approved_by is not null and approved_at is not null)
  )
);
comment on table public.resupply_plans is 'DEMO Rencana Bekal Ulang (data fiktif). Kolom sama dengan produksi + is_seed.';
create index if not exists resupply_plans_unit_status_idx on public.resupply_plans (unit_id, status, plan_date desc);

create table if not exists public.resupply_plan_items (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.resupply_plans(id) on delete cascade,
  unit_id uuid not null check (unit_id = '6440d3a0-0000-4000-8000-000000000644'::uuid),
  item_id uuid,
  item_name text not null check (char_length(btrim(item_name)) between 1 and 200),
  unit_of_measure text check (unit_of_measure is null or char_length(unit_of_measure) <= 50),
  supply_class text check (supply_class is null or supply_class in ('I', 'III', 'IV', 'V', 'VIII', 'IX')),
  current_qty numeric check (current_qty is null or current_qty >= 0),
  minimum_qty numeric check (minimum_qty is null or minimum_qty >= 0),
  capacity_qty numeric check (capacity_qty is null or capacity_qty >= 0),
  requested_qty numeric not null check (requested_qty > 0),
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  is_seed boolean not null default false
);
comment on table public.resupply_plan_items is 'DEMO baris Rencana Bekal Ulang (data fiktif). Kolom sama dengan produksi + is_seed.';
create index if not exists resupply_plan_items_plan_idx on public.resupply_plan_items (plan_id, created_at);

create table if not exists public.liferafts (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null check (unit_id = '6440d3a0-0000-4000-8000-000000000644'::uuid),
  code text not null check (char_length(btrim(code)) between 1 and 30),
  location text not null check (char_length(btrim(location)) between 1 and 120),
  capacity_persons integer check (capacity_persons is null or capacity_persons between 1 and 200),
  raft_type text check (raft_type is null or char_length(raft_type) <= 60),
  last_service_date date,
  next_service_date date,
  condition text not null default 'Baik'
    check (condition in ('Baik', 'Perlu Perhatian', 'Rusak Ringan', 'Rusak Berat')),
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_by uuid,
  updated_by_name text,
  updated_at timestamptz not null default now(),
  is_seed boolean not null default false
);
comment on table public.liferafts is 'DEMO Rakit Penolong (data fiktif). Kolom sama dengan produksi + is_seed.';
create unique index if not exists liferafts_unit_code_key on public.liferafts (unit_id, upper(code));

create table if not exists public.tide_entries (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null check (unit_id = '6440d3a0-0000-4000-8000-000000000644'::uuid),
  station text not null check (char_length(btrim(station)) between 1 and 120),
  entry_date date not null,
  entry_time time,
  kind text not null check (kind in ('pasang', 'surut', 'arus')),
  height_m numeric check (height_m is null or height_m between -30 and 30),
  current_speed_kn numeric check (current_speed_kn is null or current_speed_kn between 0 and 30),
  current_dir_deg numeric check (current_dir_deg is null or current_dir_deg between 0 and 360),
  source_ref text not null check (char_length(btrim(source_ref)) between 1 and 200),
  notes text check (notes is null or char_length(notes) <= 300),
  created_by uuid not null,
  created_by_name text,
  created_at timestamptz not null default now(),
  is_seed boolean not null default false
);
comment on table public.tide_entries is 'DEMO Pasang Surut & Arus (data contoh fiktif, bukan data resmi). Kolom sama dengan produksi + is_seed.';
create index if not exists tide_entries_unit_date_idx on public.tide_entries (unit_id, entry_date, entry_time);

-- Sensor onboard: kolom sama dengan produksi. Di demo SELALU kosong (tidak ada gyro/echo sounder/stasiun cuaca;
-- simulasi tidak pernah disimpan sebagai telemetri) dan tidak ada fungsi ingest. Hanya select untuk proxy.
create table if not exists public.vessel_sensor_readings (
  id bigint generated always as identity primary key,
  unit_id uuid not null check (unit_id = '6440d3a0-0000-4000-8000-000000000644'::uuid),
  reading_at timestamptz not null,
  received_at timestamptz not null default now(),
  source text not null check (source in ('gyro', 'echo_sounder', 'weather_station', 'onboard_sensor')),
  heading_true_deg numeric check (heading_true_deg is null or (heading_true_deg >= 0 and heading_true_deg < 360)),
  depth_m numeric check (depth_m is null or depth_m between 0 and 12000),
  air_temp_c numeric check (air_temp_c is null or air_temp_c between -50 and 70),
  humidity_pct numeric check (humidity_pct is null or humidity_pct between 0 and 100),
  pressure_hpa numeric check (pressure_hpa is null or pressure_hpa between 800 and 1100),
  wind_speed_kn numeric check (wind_speed_kn is null or wind_speed_kn between 0 and 200),
  wind_dir_deg numeric check (wind_dir_deg is null or wind_dir_deg between 0 and 360),
  raw_sentence text check (raw_sentence is null or char_length(raw_sentence) <= 200),
  constraint vessel_sensor_readings_has_measurement check (
    heading_true_deg is not null or depth_m is not null or air_temp_c is not null or humidity_pct is not null
    or pressure_hpa is not null or wind_speed_kn is not null or wind_dir_deg is not null)
);
comment on table public.vessel_sensor_readings is
  'DEMO: selalu kosong (tidak ada data sensor demo). Produksi: hanya lewat public.ingest_vessel_sensor (token perangkat keras).';
create index if not exists vessel_sensor_readings_unit_reading_idx on public.vessel_sensor_readings (unit_id, reading_at desc);

-- =================================================================================== helper demo
/* Isi contoh sedang berjalan (hanya di dalam public.demo_ensure_v215 / demo_reset_v215, lokal transaksi).
   Pengunjung tidak dapat mengatur GUC ini: proxy hanya meneruskan REST ke tabel/RPC dalam daftar izin. */
create or replace function private.demo_v215_seeding() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(current_setting('alnav.demo_v215_seed', true), '') = 'on'
$$;

/* Permintaan dari API (PostgREST mengisi request.jwt.claims); kosong = SQL editor pemilik. */
create or replace function private.demo_v215_api() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> ''
$$;

/* Waktu WIB pada tanggal p_day jam p_hhmm, tidak pernah melewati now(). */
create or replace function private.demo_v215_at(p_day date, p_hhmm text) returns timestamptz
language sql stable set search_path = '' as $$
  select least((p_day + p_hhmm::time) at time zone 'Asia/Jakarta', now())
$$;

/* "Pangkat Nama" akun (sama dengan nama yang diisi trigger produksi). */
create or replace function private.demo_v215_name(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select nullif(btrim(concat_ws(' ', nullif(btrim(p.rank_title), ''), nullif(btrim(p.full_name), ''))), '')
  from public.profiles p where p.id = p_id
$$;

/* Snapshot Laporan Kesiapan — aturan sama dengan private.snapshot_readiness_report produksi (kerusakan terbuka
   menurut departemen aset/laporan; stok di bawah minimum, kelas V tidak pernah disalin, maks. 20). Tambahan demo:
   hanya kerusakan yang sudah dibuat pada p_taken_at (untuk contoh dengan waktu lampau; saat diajukan p_taken_at = now()). */
create or replace function private.demo_readiness_snapshot(p_unit uuid, p_dept text, p_taken_at timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'taken_at', p_taken_at,
    'open_faults', (
      select count(*)
      from public.maintenance_records r
      left join public.maintenance_assets a on a.id = r.asset_id
      where r.unit_id = p_unit
        and r.status::text in ('reported', 'in_progress')
        and r.created_at <= p_taken_at
        and coalesce(a.department_code, r.department_code) = p_dept
    ),
    'low_stock_total', (
      select count(*)
      from public.inventory_items i
      where i.unit_id = p_unit and i.department_code = p_dept and i.is_active
        and i.minimum_stock > 0 and i.stock_ready < i.minimum_stock
        and coalesce(i.supply_class, '') <> 'V'
    ),
    'low_stock', coalesce((
      select jsonb_agg(jsonb_build_object(
               'item_code', s.item_code, 'item_name', s.item_name, 'stock', s.stock_ready,
               'min', s.minimum_stock, 'uom', s.unit_of_measure)
             order by s.ratio, s.item_code)
      from (
        select i.item_code, i.item_name, i.stock_ready, i.minimum_stock, i.unit_of_measure,
               i.stock_ready / i.minimum_stock as ratio
        from public.inventory_items i
        where i.unit_id = p_unit and i.department_code = p_dept and i.is_active
          and i.minimum_stock > 0 and i.stock_ready < i.minimum_stock
          and coalesce(i.supply_class, '') <> 'V'
        order by ratio, i.item_code
        limit 20
      ) s
    ), '[]'::jsonb)
  )
$$;

/* BEFORE DELETE (semua tabel 2.1.5 kecuali baris rencana dan tanda baca): baris contoh tidak dapat dihapus lewat API.
   Nama trigger diawali "demo_" sehingga berjalan sebelum trigger guard_* (urutan alfabet). */
create or replace function private.demo_guard_v215_seed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.is_seed and not private.demo_v215_seeding() and private.demo_v215_api() then
    raise exception 'Data contoh tidak dapat dihapus di demo.' using errcode = '42501';
  end if;
  return old;
end;
$$;

-- =================================================================================== hak alur (versi demo)
-- Sama dengan produksi, tetapi pelaku = private.demo_user_id() (auth.uid() atau KABUZEN bila kosong).
create or replace function private.readiness_can_draft(p_dept text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.unit_id is not null and (
      p.role::text = 'admin'
      or (p.department_code = p_dept
          and (p.role::text in ('officer', 'operator')
               or (p.is_department_head and p.role::text in ('commander', 'officer', 'operator'))))
    )
    from public.profiles p
    where p.id = private.demo_user_id() and p.is_active = true
  ), false)
$$;

create or replace function private.readiness_can_submit(p_dept text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.unit_id is not null and (
      p.role::text = 'admin'
      or (p.department_code = p_dept and p.is_department_head
          and p.role::text in ('commander', 'officer', 'operator'))
    )
    from public.profiles p
    where p.id = private.demo_user_id() and p.is_active = true
  ), false)
$$;

create or replace function private.can_manage_resupply(p_dept text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select p.unit_id is not null and (
      p.role::text = 'admin'
      or (p.role::text in ('commander', 'officer', 'operator')
          and (p.department_code = 'LOG' or (p.is_department_head and p.department_code = p_dept)))
    )
    from public.profiles p
    where p.id = private.demo_user_id() and p.is_active = true
  ), false)
$$;

-- =================================================================================== readiness_reports
create or replace function private.guard_readiness_report() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.demo_user_id();
  v_actor public.profiles;
  v_name text;
begin
  if private.demo_v215_seeding() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status = 'diketahui' then
      raise exception 'Laporan kesiapan yang sudah diketahui Komandan bersifat final dan tidak dapat diubah atau dihapus.'
        using errcode = '42501';
    elsif old.status is distinct from 'draft' then
      raise exception 'Laporan kesiapan yang sudah diajukan tidak dapat dihapus.' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and old.status = 'diketahui' then
    raise exception 'Laporan kesiapan yang sudah diketahui Komandan bersifat final dan tidak dapat diubah atau dihapus.'
      using errcode = '42501';
  end if;

  if v_uid is null then
    raise exception 'Laporan kesiapan memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null then
    raise exception 'Akun Anda tidak aktif atau belum terhubung ke unit.' using errcode = '42501';
  end if;
  v_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');

  -- Divisi: dipangkas lalu ejaan huruf disamakan dengan daftar tetap (src/app/orgDivisions.ts), mis. 'navkom' -> 'Navkom'.
  -- Kecocokan dengan departemen laporan diperiksa di bawah (dan oleh CHECK readiness_reports_division_check).
  new.division := nullif(btrim(new.division), '');
  new.division := case lower(new.division)
    when 'senbah' then 'Senbah'
    when 'navkom' then 'Navkom'
    when 'mpk' then 'MPK'
    when 'mb' then 'MB'
    when 'minlog' then 'Minlog'
    else new.division
  end;
  new.summary := nullif(btrim(new.summary), '');
  if char_length(new.summary) > 4000 then
    raise exception 'Ringkasan laporan maksimal 4000 karakter.' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    new.is_seed := false;
    new.created_by := coalesce(new.created_by, v_uid);
    if new.created_by is distinct from v_uid then
      raise exception 'Laporan kesiapan hanya dapat dibuat atas nama akun sendiri.' using errcode = '42501';
    end if;
    new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
    if new.unit_id is distinct from v_actor.unit_id then
      raise exception 'Laporan kesiapan hanya dapat dibuat untuk unit Anda sendiri.' using errcode = '42501';
    end if;
    new.department_code := upper(btrim(new.department_code));
    if coalesce(new.status, 'draft') <> 'draft' then
      raise exception 'Laporan kesiapan baru harus disimpan sebagai draf.' using errcode = '23514';
    end if;
    new.status := 'draft';
    if not private.readiness_can_draft(new.department_code) then
      raise exception 'Akun Anda tidak berwenang menyusun laporan kesiapan departemen ini.' using errcode = '42501';
    end if;
    if new.division is not null and not (
         (new.department_code = 'OPS' and new.division in ('Senbah', 'Navkom'))
         or (new.department_code = 'SIN' and new.division in ('MPK', 'MB'))
         or (new.department_code = 'LOG' and new.division = 'Minlog')
       ) then
      raise exception 'Divisi tidak sesuai struktur organisasi departemen.' using errcode = '23514';
    end if;
    new.report_date := coalesce(new.report_date, (now() at time zone 'Asia/Jakarta')::date);
    if exists (
      select 1 from public.readiness_reports r
      where r.unit_id = new.unit_id and r.report_date = new.report_date
        and r.department_code = new.department_code
        and coalesce(lower(r.division), '') = coalesce(lower(new.division), '')
    ) then
      raise exception 'Laporan kesiapan departemen ini untuk tanggal dan divisi tersebut sudah ada.' using errcode = '23505';
    end if;
    new.snapshot := null;
    new.submitted_by := null; new.submitted_by_name := null; new.submitted_at := null;
    new.acknowledged_by := null; new.acknowledged_by_name := null; new.acknowledged_at := null;
    new.commander_note := null;
    new.created_by_name := v_name;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE: kolom identitas tidak pernah berubah.
  new.id := old.id;
  new.unit_id := old.unit_id;
  new.department_code := old.department_code;
  new.created_by := old.created_by;
  new.created_by_name := old.created_by_name;
  new.created_at := old.created_at;
  new.is_seed := old.is_seed;
  if v_actor.unit_id is distinct from old.unit_id then
    raise exception 'Laporan kesiapan ini bukan milik unit Anda.' using errcode = '42501';
  end if;

  if old.status = 'draft' and new.status in ('draft', 'diajukan') then
    if new.status = 'draft' and not private.readiness_can_draft(old.department_code) then
      raise exception 'Akun Anda tidak berwenang mengubah laporan kesiapan departemen ini.' using errcode = '42501';
    end if;
    if new.status = 'diajukan' and not private.readiness_can_submit(old.department_code) then
      raise exception 'Hanya Kepala Departemen atau Admin yang dapat mengajukan laporan kesiapan ke Komandan.'
        using errcode = '42501';
    end if;
    if new.division is not null and not (
         (new.department_code = 'OPS' and new.division in ('Senbah', 'Navkom'))
         or (new.department_code = 'SIN' and new.division in ('MPK', 'MB'))
         or (new.department_code = 'LOG' and new.division = 'Minlog')
       ) then
      raise exception 'Divisi tidak sesuai struktur organisasi departemen.' using errcode = '23514';
    end if;
    new.report_date := coalesce(new.report_date, old.report_date);
    if (new.report_date, coalesce(lower(new.division), '')) is distinct from (old.report_date, coalesce(lower(old.division), ''))
       and exists (
         select 1 from public.readiness_reports r
         where r.unit_id = new.unit_id and r.report_date = new.report_date
           and r.department_code = new.department_code
           and coalesce(lower(r.division), '') = coalesce(lower(new.division), '')
           and r.id <> old.id
       ) then
      raise exception 'Laporan kesiapan departemen ini untuk tanggal dan divisi tersebut sudah ada.' using errcode = '23505';
    end if;
    new.snapshot := null;
    new.acknowledged_by := null; new.acknowledged_by_name := null; new.acknowledged_at := null;
    new.commander_note := null;
    if new.status = 'diajukan' then
      new.submitted_by := v_uid;
      new.submitted_by_name := v_name;
      new.submitted_at := now();
    else
      new.submitted_by := null; new.submitted_by_name := null; new.submitted_at := null;
    end if;
  elsif old.status = 'diajukan' and new.status = 'diketahui' then
    if v_actor.role::text not in ('admin', 'commander') then
      raise exception 'Hanya Komandan atau Admin yang dapat menandai laporan Diketahui Komandan.' using errcode = '42501';
    end if;
    if (new.report_date, new.division, new.personel_status, new.materiil_status, new.logistik_status, new.summary,
        new.snapshot, new.submitted_by, new.submitted_by_name, new.submitted_at)
       is distinct from
       (old.report_date, old.division, old.personel_status, old.materiil_status, old.logistik_status, old.summary,
        old.snapshot, old.submitted_by, old.submitted_by_name, old.submitted_at) then
      raise exception 'Laporan yang sudah diajukan tidak dapat diubah; Komandan hanya dapat menambahkan Catatan Komandan.'
        using errcode = '42501';
    end if;
    new.commander_note := nullif(btrim(new.commander_note), '');
    if char_length(new.commander_note) > 2000 then
      raise exception 'Catatan Komandan maksimal 2000 karakter.' using errcode = '23514';
    end if;
    new.acknowledged_by := v_uid;
    new.acknowledged_by_name := v_name;
    new.acknowledged_at := now();
  elsif old.status = 'draft' and new.status = 'diketahui' then
    raise exception 'Laporan kesiapan harus diajukan Kepala Departemen sebelum diketahui Komandan.' using errcode = '23514';
  elsif old.status = 'diajukan' and new.status = 'diajukan' then
    raise exception 'Laporan kesiapan yang sudah diajukan tidak dapat diubah.' using errcode = '42501';
  elsif old.status = 'diajukan' and new.status = 'draft' then
    -- Tarik kembali (keputusan pemilik 30 Nov 2026): Admin atau Kepala Departemen laporan itu (akun yang boleh
    -- mengajukan), selama belum Diketahui Komandan (laporan 'diketahui' sudah ditolak di atas). Di demo pelaku
    -- lewat API = KABUZEN (admin), jadi pengunjung dapat mencobanya.
    if not private.readiness_can_submit(old.department_code) then
      raise exception 'Laporan kesiapan yang sudah diajukan tidak dapat dikembalikan ke draf.' using errcode = '42501';
    end if;
    if (new.report_date, new.division, new.personel_status, new.materiil_status, new.logistik_status, new.summary,
        nullif(btrim(new.commander_note), ''))
       is distinct from
       (old.report_date, old.division, old.personel_status, old.materiil_status, old.logistik_status, old.summary,
        old.commander_note) then
      raise exception 'Saat menarik kembali laporan, isi laporan tidak dapat diubah sekaligus.' using errcode = '42501';
    end if;
    -- kembali menjadi draf biasa; snapshot dihitung ulang saat diajukan lagi
    new.snapshot := null;
    new.submitted_by := null; new.submitted_by_name := null; new.submitted_at := null;
    new.acknowledged_by := null; new.acknowledged_by_name := null; new.acknowledged_at := null;
    new.commander_note := null;
  else
    raise exception 'Status laporan kesiapan tidak valid.' using errcode = '23514';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

/* BEFORE UPDATE (setelah guard_readiness_report, urutan alfabet): snapshot saat draf → diajukan. */
create or replace function private.snapshot_readiness_report() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.demo_v215_seeding() then
    return new;
  end if;
  if old.status = 'draft' and new.status = 'diajukan' then
    new.snapshot := private.demo_readiness_snapshot(new.unit_id, new.department_code, now());
  end if;
  return new;
end;
$$;

create or replace trigger demo_guard_v215_seed before delete on public.readiness_reports
  for each row execute function private.demo_guard_v215_seed();
create or replace trigger guard_readiness_report before insert or update or delete on public.readiness_reports
  for each row execute function private.guard_readiness_report();
create or replace trigger snapshot_readiness_report before update on public.readiness_reports
  for each row execute function private.snapshot_readiness_report();
create or replace trigger audit_readiness_reports after insert or update or delete on public.readiness_reports
  for each row execute function private.write_audit_log();

-- =================================================================================== night_orders + acks
create or replace function private.guard_night_order() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.demo_user_id();
  v_actor public.profiles;
  v_name text;
begin
  if private.demo_v215_seeding() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status = 'terbit' then
      raise exception 'Perintah Malam yang sudah terbit tidak dapat diubah atau dihapus.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status = 'terbit' then
    raise exception 'Perintah Malam yang sudah terbit tidak dapat diubah atau dihapus.' using errcode = '42501';
  end if;

  if v_uid is null then
    raise exception 'Perintah Malam memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander') then
    raise exception 'Hanya Komandan atau Admin yang dapat menulis atau menerbitkan Perintah Malam.' using errcode = '42501';
  end if;
  v_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');

  new.body := btrim(coalesce(new.body, ''));
  if char_length(new.body) not between 1 and 4000 then
    raise exception 'Isi Perintah Malam wajib diisi (maks. 4000 karakter).' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    new.is_seed := false;
    new.created_by := coalesce(new.created_by, v_uid);
    if new.created_by is distinct from v_uid then
      raise exception 'Perintah Malam hanya dapat dibuat atas nama akun sendiri.' using errcode = '42501';
    end if;
    new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
    if new.unit_id is distinct from v_actor.unit_id then
      raise exception 'Perintah Malam hanya dapat dibuat untuk unit Anda sendiri.' using errcode = '42501';
    end if;
    new.order_date := coalesce(new.order_date, (now() at time zone 'Asia/Jakarta')::date);
    new.status := coalesce(nullif(btrim(new.status), ''), 'draf');
    new.created_by_name := v_name;
    new.created_at := now();
  else
    new.id := old.id;
    new.unit_id := old.unit_id;
    new.created_by := old.created_by;
    new.created_by_name := old.created_by_name;
    new.created_at := old.created_at;
    new.is_seed := old.is_seed;
    if v_actor.unit_id is distinct from old.unit_id then
      raise exception 'Perintah Malam ini bukan milik unit Anda.' using errcode = '42501';
    end if;
    new.order_date := coalesce(new.order_date, old.order_date);
  end if;

  if new.status = 'terbit' then
    new.issued_by := v_uid;
    new.issued_by_name := v_name;
    new.issued_at := now();
  elsif new.status = 'draf' then
    new.issued_by := null;
    new.issued_by_name := null;
    new.issued_at := null;
  else
    raise exception 'Status Perintah Malam tidak valid.' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.guard_night_order_ack() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.demo_user_id();
  v_actor public.profiles;
  v_order public.night_orders;
begin
  if private.demo_v215_seeding() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op <> 'INSERT' then
    raise exception 'Tanda baca Perintah Malam bersifat final dan tidak dapat diubah atau dihapus.' using errcode = '42501';
  end if;
  if v_uid is null then
    raise exception 'Tanda baca Perintah Malam memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  new.is_seed := false;
  new.user_id := coalesce(new.user_id, v_uid);
  if new.user_id is distinct from v_uid then
    raise exception 'Tanda baca hanya dapat dicatat atas nama akun sendiri.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander', 'officer', 'operator') then
    raise exception 'Akun Anda tidak berwenang menandai Perintah Malam.' using errcode = '42501';
  end if;
  select * into v_order
  from public.night_orders o
  where o.id = new.order_id and o.unit_id = v_actor.unit_id and o.status = 'terbit';
  if v_order.id is null or v_order.unit_id is distinct from coalesce(new.unit_id, v_order.unit_id) then
    raise exception 'Perintah Malam tidak ditemukan pada unit ini atau belum terbit.' using errcode = '22023';
  end if;
  if exists (select 1 from public.night_order_acks a where a.order_id = v_order.id and a.user_id = v_uid) then
    raise exception 'Anda sudah menandai Perintah Malam ini sebagai dibaca.' using errcode = '23505';
  end if;
  new.unit_id := v_order.unit_id;
  new.user_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');
  new.acknowledged_at := now();
  return new;
end;
$$;

create or replace trigger demo_guard_v215_seed before delete on public.night_orders
  for each row execute function private.demo_guard_v215_seed();
create or replace trigger guard_night_order before insert or update or delete on public.night_orders
  for each row execute function private.guard_night_order();
create or replace trigger audit_night_orders after insert or update or delete on public.night_orders
  for each row execute function private.write_audit_log();
create or replace trigger guard_night_order_ack before insert or update or delete on public.night_order_acks
  for each row execute function private.guard_night_order_ack();
create or replace trigger audit_night_order_acks after insert or update or delete on public.night_order_acks
  for each row execute function private.write_audit_log();

-- =================================================================================== crew_notices
create or replace function private.guard_crew_notice() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.demo_user_id();
  v_actor public.profiles;
begin
  if private.demo_v215_seeding() then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    raise exception 'Pengumuman tidak dapat diubah; hapus lalu buat pengumuman baru.' using errcode = '42501';
  end if;
  if v_uid is null then
    raise exception 'Pengumuman memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  new.is_seed := false;
  new.posted_by := coalesce(new.posted_by, v_uid);
  if new.posted_by is distinct from v_uid then
    raise exception 'Pengumuman hanya dapat dibuat atas nama akun sendiri.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander', 'officer') then
    raise exception 'Hanya Admin, Komandan atau Perwira yang dapat membuat pengumuman.' using errcode = '42501';
  end if;
  new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
  if new.unit_id is distinct from v_actor.unit_id then
    raise exception 'Pengumuman hanya dapat dibuat untuk unit Anda sendiri.' using errcode = '42501';
  end if;
  new.title := btrim(coalesce(new.title, ''));
  if char_length(new.title) not between 1 and 150 then
    raise exception 'Judul pengumuman wajib diisi (maks. 150 karakter).' using errcode = '23514';
  end if;
  new.body := btrim(coalesce(new.body, ''));
  if char_length(new.body) not between 1 and 2000 then
    raise exception 'Isi pengumuman wajib diisi (maks. 2000 karakter).' using errcode = '23514';
  end if;
  new.priority := coalesce(nullif(lower(btrim(new.priority)), ''), 'biasa');
  if new.expires_at is not null and new.expires_at <= now() then
    raise exception 'Batas tayang pengumuman harus setelah waktu sekarang.' using errcode = '23514';
  end if;
  new.posted_by_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');
  new.created_at := now();
  return new;
end;
$$;

create or replace trigger demo_guard_v215_seed before delete on public.crew_notices
  for each row execute function private.demo_guard_v215_seed();
create or replace trigger guard_crew_notice before insert or update on public.crew_notices
  for each row execute function private.guard_crew_notice();
create or replace trigger audit_crew_notices after insert or update or delete on public.crew_notices
  for each row execute function private.write_audit_log();

-- =================================================================================== resupply_plans + items
create or replace function private.guard_resupply_plan() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.demo_user_id();
  v_actor public.profiles;
  v_name text;
begin
  if private.demo_v215_seeding() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status = 'disetujui' then
      raise exception 'Rencana bekal ulang yang sudah disetujui Komandan bersifat final dan tidak dapat diubah atau dihapus.'
        using errcode = '42501';
    elsif old.status is distinct from 'draf' then
      raise exception 'Rencana bekal ulang yang sudah diajukan tidak dapat dihapus.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status = 'disetujui' then
    raise exception 'Rencana bekal ulang yang sudah disetujui Komandan bersifat final dan tidak dapat diubah atau dihapus.'
      using errcode = '42501';
  end if;

  if v_uid is null then
    raise exception 'Rencana bekal ulang memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null then
    raise exception 'Akun Anda tidak aktif atau belum terhubung ke unit.' using errcode = '42501';
  end if;
  v_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');

  new.title := nullif(btrim(new.title), '');
  new.notes := nullif(btrim(new.notes), '');
  if char_length(new.title) > 150 then
    raise exception 'Judul rencana maksimal 150 karakter.' using errcode = '23514';
  end if;
  if char_length(new.notes) > 2000 then
    raise exception 'Catatan rencana maksimal 2000 karakter.' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    new.is_seed := false;
    new.created_by := coalesce(new.created_by, v_uid);
    if new.created_by is distinct from v_uid then
      raise exception 'Rencana bekal ulang hanya dapat dibuat atas nama akun sendiri.' using errcode = '42501';
    end if;
    new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
    if new.unit_id is distinct from v_actor.unit_id then
      raise exception 'Rencana bekal ulang hanya dapat dibuat untuk unit Anda sendiri.' using errcode = '42501';
    end if;
    new.department_code := upper(btrim(new.department_code));
    if coalesce(new.status, 'draf') <> 'draf' then
      raise exception 'Rencana bekal ulang baru harus disimpan sebagai draf.' using errcode = '23514';
    end if;
    new.status := 'draf';
    if not private.can_manage_resupply(new.department_code) then
      raise exception 'Akun Anda tidak berwenang menyusun rencana bekal ulang departemen ini.' using errcode = '42501';
    end if;
    new.plan_date := coalesce(new.plan_date, (now() at time zone 'Asia/Jakarta')::date);
    new.submitted_by := null; new.submitted_by_name := null; new.submitted_at := null;
    new.approved_by := null; new.approved_by_name := null; new.approved_at := null;
    new.commander_note := null;
    new.created_by_name := v_name;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  new.id := old.id;
  new.unit_id := old.unit_id;
  new.department_code := old.department_code;
  new.created_by := old.created_by;
  new.created_by_name := old.created_by_name;
  new.created_at := old.created_at;
  new.is_seed := old.is_seed;
  if v_actor.unit_id is distinct from old.unit_id then
    raise exception 'Rencana bekal ulang ini bukan milik unit Anda.' using errcode = '42501';
  end if;

  if old.status = 'draf' and new.status in ('draf', 'diajukan') then
    if not private.can_manage_resupply(old.department_code) then
      raise exception 'Akun Anda tidak berwenang mengubah rencana bekal ulang departemen ini.' using errcode = '42501';
    end if;
    new.plan_date := coalesce(new.plan_date, old.plan_date);
    new.approved_by := null; new.approved_by_name := null; new.approved_at := null;
    new.commander_note := null;
    if new.status = 'diajukan' then
      if not exists (select 1 from public.resupply_plan_items i where i.plan_id = old.id) then
        raise exception 'Rencana bekal ulang belum memiliki item.' using errcode = '23514';
      end if;
      new.submitted_by := v_uid;
      new.submitted_by_name := v_name;
      new.submitted_at := now();
    else
      new.submitted_by := null; new.submitted_by_name := null; new.submitted_at := null;
    end if;
  elsif old.status = 'diajukan' and new.status = 'disetujui' then
    if v_actor.role::text not in ('admin', 'commander') then
      raise exception 'Hanya Komandan atau Admin yang dapat menyetujui rencana bekal ulang.' using errcode = '42501';
    end if;
    if (new.plan_date, new.title, new.notes, new.submitted_by, new.submitted_by_name, new.submitted_at)
       is distinct from
       (old.plan_date, old.title, old.notes, old.submitted_by, old.submitted_by_name, old.submitted_at) then
      raise exception 'Rencana yang sudah diajukan tidak dapat diubah; Komandan hanya dapat menambahkan catatan.'
        using errcode = '42501';
    end if;
    new.commander_note := nullif(btrim(new.commander_note), '');
    if char_length(new.commander_note) > 2000 then
      raise exception 'Catatan Komandan maksimal 2000 karakter.' using errcode = '23514';
    end if;
    new.approved_by := v_uid;
    new.approved_by_name := v_name;
    new.approved_at := now();
  elsif old.status = 'draf' and new.status = 'disetujui' then
    raise exception 'Rencana bekal ulang harus diajukan sebelum disetujui Komandan.' using errcode = '23514';
  elsif old.status = 'diajukan' and new.status = 'diajukan' then
    raise exception 'Rencana bekal ulang yang sudah diajukan tidak dapat diubah.' using errcode = '42501';
  elsif old.status = 'diajukan' and new.status = 'draf' then
    -- Tarik kembali: pengelola rencana departemen itu (akun yang boleh mengajukannya), selama belum disetujui
    -- (rencana 'disetujui' sudah ditolak di atas). Baris rencana dapat diubah lagi karena rencana kembali draf.
    if not private.can_manage_resupply(old.department_code) then
      raise exception 'Rencana bekal ulang yang sudah diajukan tidak dapat dikembalikan ke draf.' using errcode = '42501';
    end if;
    if (new.plan_date, new.title, new.notes, nullif(btrim(new.commander_note), ''))
       is distinct from
       (old.plan_date, old.title, old.notes, old.commander_note) then
      raise exception 'Saat menarik kembali rencana, isi rencana tidak dapat diubah sekaligus.' using errcode = '42501';
    end if;
    new.submitted_by := null; new.submitted_by_name := null; new.submitted_at := null;
    new.approved_by := null; new.approved_by_name := null; new.approved_at := null;
    new.commander_note := null;
  else
    raise exception 'Status rencana bekal ulang tidak valid.' using errcode = '23514';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.guard_resupply_plan_item() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_plan public.resupply_plans;
  v_item public.inventory_items;
begin
  if private.demo_v215_seeding() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  select * into v_plan
  from public.resupply_plans p
  where p.id = case when tg_op = 'INSERT' then new.plan_id else old.plan_id end
  for share;

  if tg_op = 'DELETE' then
    if v_plan.id is null then
      return old;  -- rencana sedang dihapus (cascade; hanya draf yang dapat dihapus)
    end if;
    if v_plan.status <> 'draf' then
      raise exception 'Item rencana bekal ulang hanya dapat diubah selama rencana masih draf.' using errcode = '42501';
    end if;
    return old;
  end if;

  if v_plan.id is null then
    raise exception 'Rencana bekal ulang tidak ditemukan.' using errcode = '22023';
  end if;
  if v_plan.status <> 'draf' then
    raise exception 'Item rencana bekal ulang hanya dapat diubah selama rencana masih draf.' using errcode = '42501';
  end if;
  if private.demo_user_id() is null then
    raise exception 'Rencana bekal ulang memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  if private.current_unit_id() is distinct from v_plan.unit_id
     or not private.can_manage_resupply(v_plan.department_code) then
    raise exception 'Akun Anda tidak berwenang mengubah rencana bekal ulang departemen ini.' using errcode = '42501';
  end if;

  new.plan_id := v_plan.id;
  new.unit_id := v_plan.unit_id;
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.created_at := old.created_at;
    new.is_seed := old.is_seed;
  else
    new.created_at := now();
    new.is_seed := false;
  end if;
  new.item_name := btrim(coalesce(new.item_name, ''));
  if char_length(new.item_name) not between 1 and 200 then
    raise exception 'Nama barang wajib diisi (maks. 200 karakter).' using errcode = '23514';
  end if;
  new.unit_of_measure := nullif(btrim(new.unit_of_measure), '');
  if char_length(new.unit_of_measure) > 50 then
    raise exception 'Satuan maksimal 50 karakter.' using errcode = '23514';
  end if;
  new.notes := nullif(btrim(new.notes), '');
  if char_length(new.notes) > 500 then
    raise exception 'Keterangan item maksimal 500 karakter.' using errcode = '23514';
  end if;
  if new.requested_qty is null or not (new.requested_qty > 0) then
    raise exception 'Jumlah yang diminta harus lebih dari 0.' using errcode = '23514';
  end if;

  new.supply_class := nullif(upper(btrim(new.supply_class)), '');
  if new.item_id is not null then
    select * into v_item
    from public.inventory_items i
    where i.id = new.item_id and i.unit_id = v_plan.unit_id
      and private.can_access_stock_class(i.supply_class);
    if v_item.id is null then
      raise exception 'Barang persediaan tidak ditemukan pada unit ini.' using errcode = '22023';
    end if;
    new.supply_class := v_item.supply_class;
  end if;
  if not private.can_access_stock_class(new.supply_class) then
    raise exception 'Akun Anda tidak berwenang atas kelas bekal ini.' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace trigger demo_guard_v215_seed before delete on public.resupply_plans
  for each row execute function private.demo_guard_v215_seed();
create or replace trigger guard_resupply_plan before insert or update or delete on public.resupply_plans
  for each row execute function private.guard_resupply_plan();
create or replace trigger audit_resupply_plans after insert or update or delete on public.resupply_plans
  for each row execute function private.write_audit_log();
create or replace trigger guard_resupply_plan_item before insert or update or delete on public.resupply_plan_items
  for each row execute function private.guard_resupply_plan_item();
create or replace trigger audit_resupply_plan_items after insert or update or delete on public.resupply_plan_items
  for each row execute function private.write_audit_log();

-- =================================================================================== liferafts
create or replace function private.prepare_liferaft() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.demo_user_id();
  v_actor public.profiles;
begin
  if private.demo_v215_seeding() then
    return new;
  end if;
  if v_uid is null then
    raise exception 'Data rakit penolong memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander', 'officer') then
    raise exception 'Hanya Admin, Komandan atau Perwira yang dapat mengubah data rakit penolong.' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
    new.created_at := now();
    new.is_seed := false;
  else
    new.id := old.id;
    new.unit_id := old.unit_id;
    new.created_at := old.created_at;
    new.is_seed := old.is_seed;
  end if;
  if new.unit_id is distinct from v_actor.unit_id then
    raise exception 'Data rakit penolong hanya dapat disimpan untuk unit Anda sendiri.' using errcode = '42501';
  end if;
  new.code := btrim(coalesce(new.code, ''));
  if char_length(new.code) not between 1 and 30 then
    raise exception 'Kode rakit wajib diisi (maks. 30 karakter).' using errcode = '23514';
  end if;
  new.location := btrim(coalesce(new.location, ''));
  if char_length(new.location) not between 1 and 120 then
    raise exception 'Lokasi rakit wajib diisi (maks. 120 karakter).' using errcode = '23514';
  end if;
  new.raft_type := nullif(btrim(new.raft_type), '');
  if char_length(new.raft_type) > 60 then
    raise exception 'Jenis rakit maksimal 60 karakter.' using errcode = '23514';
  end if;
  new.notes := nullif(btrim(new.notes), '');
  if char_length(new.notes) > 500 then
    raise exception 'Keterangan rakit maksimal 500 karakter.' using errcode = '23514';
  end if;
  new.condition := coalesce(nullif(btrim(new.condition), ''), 'Baik');
  if exists (
    select 1 from public.liferafts l
    where l.unit_id = new.unit_id and upper(l.code) = upper(new.code) and l.id <> new.id
  ) then
    raise exception 'Kode rakit sudah dipakai.' using errcode = '23505';
  end if;
  new.updated_by := v_uid;
  new.updated_by_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');
  new.updated_at := now();
  return new;
end;
$$;

create or replace trigger demo_guard_v215_seed before delete on public.liferafts
  for each row execute function private.demo_guard_v215_seed();
create or replace trigger prepare_liferaft before insert or update on public.liferafts
  for each row execute function private.prepare_liferaft();
create or replace trigger audit_liferafts after insert or update or delete on public.liferafts
  for each row execute function private.write_audit_log();

-- =================================================================================== tide_entries
create or replace function private.guard_tide_entry() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.demo_user_id();
  v_actor public.profiles;
begin
  if private.demo_v215_seeding() then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    raise exception 'Data pasang surut tidak dapat diubah; hapus lalu masukkan ulang.' using errcode = '42501';
  end if;
  if v_uid is null then
    raise exception 'Data pasang surut memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  new.is_seed := false;
  new.created_by := coalesce(new.created_by, v_uid);
  if new.created_by is distinct from v_uid then
    raise exception 'Data pasang surut hanya dapat dicatat atas nama akun sendiri.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander', 'officer') then
    raise exception 'Hanya Admin, Komandan atau Perwira yang dapat menambah data pasang surut.' using errcode = '42501';
  end if;
  new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
  if new.unit_id is distinct from v_actor.unit_id then
    raise exception 'Data pasang surut hanya dapat disimpan untuk unit Anda sendiri.' using errcode = '42501';
  end if;
  new.station := btrim(coalesce(new.station, ''));
  if char_length(new.station) not between 1 and 120 then
    raise exception 'Nama stasiun wajib diisi (maks. 120 karakter).' using errcode = '23514';
  end if;
  new.source_ref := btrim(coalesce(new.source_ref, ''));
  if char_length(new.source_ref) not between 1 and 200 then
    raise exception 'Sumber data wajib diisi (maks. 200 karakter).' using errcode = '23514';
  end if;
  new.notes := nullif(btrim(new.notes), '');
  if char_length(new.notes) > 300 then
    raise exception 'Keterangan maksimal 300 karakter.' using errcode = '23514';
  end if;
  new.kind := lower(btrim(new.kind));
  new.created_by_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');
  new.created_at := now();
  return new;
end;
$$;

create or replace trigger demo_guard_v215_seed before delete on public.tide_entries
  for each row execute function private.demo_guard_v215_seed();
create or replace trigger guard_tide_entry before insert or update on public.tide_entries
  for each row execute function private.guard_tide_entry();
create or replace trigger audit_tide_entries after insert or update or delete on public.tide_entries
  for each row execute function private.write_audit_log();

-- =================================================================================== kunci data Komandan (khusus demo)
/* Data personel Komandan KRI di demo adalah data ASLI dari pemilik (id 6440d3a0-0001-4000-8000-000000000001, sama dengan
   KOMANDAN_NAME/KOMANDAN_RANK di src/app/demo/dataset.ts). Pengunjung demo bersama tidak boleh mengubah atau menghapusnya:
   BEFORE UPDATE OR DELETE menolak dengan 42501, kecuali pengisian/perbaikan oleh pemilik yang menyalakan
   set_config('alnav.demo_seed', 'on', true) di transaksinya. Proxy dan mesin offline menolak lebih dulu dengan pesan yang
   sama. public.demo_reset() tetap jalan: TRUNCATE tidak memicu trigger baris, dan private.demo_seed*() / demo_ensure_today()
   / demo_ensure_v215() hanya menyisipkan (tidak mengubah/menghapus) baris personel, jadi tidak perlu menyalakan flag. */
create or replace function private.demo_lock_komandan_personnel() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('alnav.demo_seed', true), '') = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  raise exception 'Data Komandan (asli) dikunci di demo dan tidak dapat diubah.' using errcode = '42501';
end;
$$;
create or replace trigger demo_lock_komandan_personnel before update or delete on public.personnel
  for each row when (old.id = '6440d3a0-0001-4000-8000-000000000001'::uuid)
  execute function private.demo_lock_komandan_personnel();

-- =================================================================================== batas baris (khusus demo)
do $caps$
declare t text;
begin
  foreach t in array array['readiness_reports','night_orders','night_order_acks','crew_notices','resupply_plans',
                           'resupply_plan_items','liferafts','tide_entries'] loop
    execute format('create or replace trigger demo_row_cap after insert on public.%I for each statement execute function private.demo_row_cap(%L)', t, '2000');
  end loop;
end
$caps$;

-- =================================================================================== RLS dan hak
alter table public.readiness_reports enable row level security;
alter table public.night_orders enable row level security;
alter table public.night_order_acks enable row level security;
alter table public.crew_notices enable row level security;
alter table public.resupply_plans enable row level security;
alter table public.resupply_plan_items enable row level security;
alter table public.liferafts enable row level security;
alter table public.tide_entries enable row level security;
alter table public.vessel_sensor_readings enable row level security;

revoke all on table public.readiness_reports, public.night_orders, public.night_order_acks, public.crew_notices,
  public.resupply_plans, public.resupply_plan_items, public.liferafts, public.tide_entries, public.vessel_sensor_readings
  from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.readiness_reports, public.night_orders, public.resupply_plans,
  public.resupply_plan_items, public.liferafts to service_role;
grant select, insert on table public.night_order_acks to service_role;
grant select, insert, delete on table public.crew_notices, public.tide_entries to service_role;
grant select on table public.vessel_sensor_readings to service_role;
do $seq$
declare v_seq text := pg_get_serial_sequence('public.vessel_sensor_readings', 'id');
begin
  if v_seq is not null then
    execute format('revoke all on sequence %s from public, anon, authenticated, service_role', v_seq);
  end if;
end
$seq$;

-- =================================================================================== isi contoh harian
/* Isi contoh FIKTIF bila belum ada (idempoten, aman dipanggil berulang/bersamaan). Isi sama dengan
   buildDemoV215Dataset() di src/app/demo/dataset.ts (mesin offline). Akun pelaku: akun demo dari seed.sql. */
create or replace function public.demo_ensure_v215() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_unit uuid := private.demo_unit_id();
  v_today date := private.demo_today();
  v_kab uuid := '6440d3a0-0000-4000-8000-0000000000a1';
  v_kmd uuid := '6440d3a0-0000-4000-8000-0000000000a2';
  v_dimas uuid := '6440d3a0-0000-4000-8000-0000000000a3';
  v_rizky uuid := '6440d3a0-0000-4000-8000-0000000000a4';
  v_bagus uuid := '6440d3a0-0000-4000-8000-0000000000a6';
  v_plan uuid := '6440d3a0-0019-4000-8000-000000000001';
  v_station text := 'Dermaga contoh (demo)';
  v_source text := 'Tabel contoh (demo) — bukan data pasang surut resmi';
  r record;
  v_day date;
  v_order uuid;
  v_created timestamptz;
  v_sub timestamptz;
  v_ack timestamptz;
  v_shift integer;
  v_ready integer := 0;
  v_orders integer := 0;
  v_tides integer := 0;
  v_static integer := 0;
  v_pruned integer := 0;
  v_n integer;
begin
  perform pg_advisory_xact_lock(6440215);
  if not exists (select 1 from public.profiles where id = v_kab) or not exists (select 1 from public.units where id = v_unit) then
    raise exception 'Seed demo belum diisi; jalankan supabase/demo/seed.sql.';
  end if;
  perform set_config('alnav.demo_v215_seed', 'on', true);

  -- 1. Laporan Kesiapan kemarin dan hari ini: tingkat departemen (division null) OPS/SIN/EKA/LOG, ditambah laporan divisi
  --    hari ini (OPS Senbah + Navkom, SIN MPK + MB, LOG Minlog; draf/diajukan) agar rantai divisi → departemen → Komandan
  --    terlihat. Setiap baris hanya dibuat bila (tanggal, departemen, divisi) itu belum punya laporan.
  for r in
    select * from (values
      (-1, 'OPS', 'diketahui', 'siap', 'siap', 'siap', '6440d3a0-0000-4000-8000-0000000000a3'::uuid, '07:05',
       '6440d3a0-0000-4000-8000-0000000000a3'::uuid, '07:20', '6440d3a0-0000-4000-8000-0000000000a2'::uuid, '08:10', null::text,
       'Personel lengkap. Senjata dan sekoci siap; karat ringan pada dudukan Meriam 30 MM dijadwalkan perawatan. (demo)'),
      (-1, 'SIN', 'diketahui', 'siap', 'siap', 'siap', '6440d3a0-0000-4000-8000-0000000000a4'::uuid, '07:10',
       '6440d3a0-0000-4000-8000-0000000000a4'::uuid, '07:25', '6440d3a0-0000-4000-8000-0000000000a2'::uuid, '08:12',
       'Lanjutkan perawatan berkala generator sesuai jadwal. (demo)',
       'Mesin utama 1–3 dan generator siap. Kebocoran kecil Generator 2 sudah diperbaiki. (demo)'),
      (-1, 'EKA', 'diketahui', 'siap', 'siap', 'siap', '6440d3a0-0000-4000-8000-0000000000a7'::uuid, '07:00',
       '6440d3a0-0000-4000-8000-0000000000a5'::uuid, '07:30', '6440d3a0-0000-4000-8000-0000000000a2'::uuid, '08:14', null,
       'Peralatan navigasi dan komunikasi siap. SATCOM melemah saat cuaca buruk (ditunda, menunggu suku cadang). (demo)'),
      (-1, 'LOG', 'diajukan', 'siap_terbatas', 'siap', 'siap_terbatas', '6440d3a0-0000-4000-8000-0000000000a6'::uuid, '07:15',
       '6440d3a0-0000-4000-8000-0000000000a1'::uuid, '09:05', null::uuid, null, null,
       'Dua awak logistik sedang cuti. Tangki HSD perlu diisi ulang; bahan makanan cukup. (demo)'),
      (0, 'OPS', 'diajukan', 'siap', 'siap_terbatas', 'siap', '6440d3a0-0000-4000-8000-0000000000a3'::uuid, '07:05',
       '6440d3a0-0000-4000-8000-0000000000a3'::uuid, '07:20', null::uuid, null, null,
       'Personel lengkap. Meriam 30 MM menunggu perawatan dudukan; senapan mesin dan peluncur roket siap. (demo)'),
      (0, 'SIN', 'diketahui', 'siap', 'tidak_siap', 'siap', '6440d3a0-0000-4000-8000-0000000000a4'::uuid, '07:10',
       '6440d3a0-0000-4000-8000-0000000000a4'::uuid, '07:25', '6440d3a0-0000-4000-8000-0000000000a2'::uuid, '08:15',
       'Mesin utama 2 jangan dihidupkan sebelum dinyatakan aman oleh Kadep Mesin. (demo)',
       'Mesin utama 2 belum dapat dioperasikan (perbaikan dudukan dan kopling). Kapal hanya berlayar dengan dua mesin. (demo)'),
      (0, 'EKA', 'draft', 'siap', 'siap_terbatas', 'siap', '6440d3a0-0000-4000-8000-0000000000a7'::uuid, '07:00',
       null::uuid, null, null::uuid, null, null,
       'Radar navigasi berkedip pada skala 12 NM; radar kedua siap. (demo)'),
      (0, 'LOG', 'draft', 'siap_terbatas', 'siap', 'siap_terbatas', '6440d3a0-0000-4000-8000-0000000000a6'::uuid, '07:15',
       null::uuid, null, null::uuid, null, null,
       'Dua awak logistik sedang cuti. Rencana bekal ulang HSD sedang disusun. (demo)'),
      (0, 'OPS|Senbah', 'diajukan', 'siap', 'siap_terbatas', 'siap', '6440d3a0-0000-4000-8000-0000000000a3'::uuid, '06:40',
       '6440d3a0-0000-4000-8000-0000000000a3'::uuid, '06:55', null::uuid, null, null,
       'Laporan Divisi Senbah: personel lengkap; satu peralatan divisi menunggu perawatan berkala. (demo)'),
      (0, 'OPS|Navkom', 'draft', 'siap', 'siap', 'siap', '6440d3a0-0000-4000-8000-0000000000a3'::uuid, '06:45',
       null::uuid, null, null::uuid, null, null,
       'Laporan Divisi Navkom: personel dan peralatan divisi siap. (demo)'),
      (0, 'SIN|MPK', 'diajukan', 'siap', 'siap_terbatas', 'siap', '6440d3a0-0000-4000-8000-0000000000a4'::uuid, '06:50',
       '6440d3a0-0000-4000-8000-0000000000a4'::uuid, '07:00', null::uuid, null, null,
       'Laporan Divisi MPK: satu peralatan divisi dalam perbaikan; peralatan cadangan siap dipakai. (demo)'),
      (0, 'SIN|MB', 'draft', 'siap_terbatas', 'siap', 'siap', '6440d3a0-0000-4000-8000-0000000000a4'::uuid, '06:55',
       null::uuid, null, null::uuid, null, null,
       'Laporan Divisi MB: satu awak divisi sedang cuti; tugas jaga ditutup awak lain. (demo)'),
      (0, 'LOG|Minlog', 'diajukan', 'siap', 'siap', 'siap_terbatas', '6440d3a0-0000-4000-8000-0000000000a6'::uuid, '07:00',
       '6440d3a0-0000-4000-8000-0000000000a1'::uuid, '07:30', null::uuid, null, null,
       'Laporan Divisi Minlog: bahan makanan cukup; beberapa barang menunggu rencana bekal ulang. (demo)')
    ) as d0(off, slot, status, p, m, l, by_id, t, sub_id, sub_t, ack_id, ack_t, note, summary)
    cross join lateral (select split_part(d0.slot, '|', 1) as dept, nullif(split_part(d0.slot, '|', 2), '') as division) s0
  loop
    v_day := v_today + r.off;
    continue when exists (
      select 1 from public.readiness_reports x
      where x.unit_id = v_unit and x.report_date = v_day and x.department_code = r.dept
        and coalesce(lower(x.division), '') = coalesce(lower(r.division), ''));
    continue when not exists (select 1 from public.profiles where id = r.by_id)
      or (r.sub_id is not null and not exists (select 1 from public.profiles where id = r.sub_id))
      or (r.ack_id is not null and not exists (select 1 from public.profiles where id = r.ack_id));
    v_created := private.demo_v215_at(v_day, r.t);
    v_sub := case when r.status <> 'draft' then private.demo_v215_at(v_day, r.sub_t) end;
    v_ack := case when r.status = 'diketahui' then private.demo_v215_at(v_day, r.ack_t) end;
    insert into public.readiness_reports (unit_id, report_date, department_code, division, personel_status, materiil_status,
      logistik_status, summary, snapshot, status, created_by, created_by_name, created_at, updated_at, submitted_by,
      submitted_by_name, submitted_at, acknowledged_by, acknowledged_by_name, acknowledged_at, commander_note, is_seed)
    values (v_unit, v_day, r.dept, r.division, r.p, r.m, r.l, r.summary,
      case when v_sub is not null then private.demo_readiness_snapshot(v_unit, r.dept, v_sub) end,
      r.status, r.by_id, private.demo_v215_name(r.by_id), v_created, coalesce(v_ack, v_sub, v_created),
      case when v_sub is not null then r.sub_id end, case when v_sub is not null then private.demo_v215_name(r.sub_id) end, v_sub,
      case when v_ack is not null then r.ack_id end, case when v_ack is not null then private.demo_v215_name(r.ack_id) end, v_ack,
      case when v_ack is not null then r.note end, true)
    on conflict do nothing;
    get diagnostics v_n = row_count;
    v_ready := v_ready + v_n;
  end loop;

  -- 2. Perintah Malam hari ini (terbit) + tanda baca tiga awak, bila belum ada perintah untuk hari ini
  if not exists (select 1 from public.night_orders o where o.unit_id = v_unit and o.order_date = v_today)
     and exists (select 1 from public.profiles where id = v_kmd) then
    insert into public.night_orders (unit_id, order_date, body, status, created_by, created_by_name, created_at, updated_at,
      issued_at, issued_by, issued_by_name, is_seed)
    values (v_unit, v_today,
      E'1. Kapal sandar di dermaga; tali tambat dan ganjal diperiksa setiap 2 jam oleh Bintara Jaga.\n'
      || E'2. Perwira Jaga memantau cuaca; bila angin di atas 20 knot, tambah tali tambat dan laporkan kepada Komandan.\n'
      || E'3. Mesin utama 2 dalam perbaikan dan tidak dihidupkan tanpa izin Kadep Mesin.\n'
      || E'4. Bangunkan Komandan bila ada tamu dinas, perintah baru dari pangkalan, atau keadaan darurat.\n'
      || '(Perintah Malam contoh — demo)',
      'terbit', v_kmd, private.demo_v215_name(v_kmd), private.demo_v215_at(v_today, '17:40'), private.demo_v215_at(v_today, '18:00'),
      private.demo_v215_at(v_today, '18:00'), v_kmd, private.demo_v215_name(v_kmd), true)
    returning id into v_order;
    insert into public.night_order_acks (order_id, unit_id, user_id, user_name, acknowledged_at, is_seed)
    select v_order, v_unit, a.uid, private.demo_v215_name(a.uid), private.demo_v215_at(v_today, a.t), true
    from (values (v_dimas, '18:20'), (v_rizky, '18:35'), (v_bagus, '19:05')) as a(uid, t)
    where exists (select 1 from public.profiles p where p.id = a.uid)
    on conflict do nothing;
    v_orders := 1;
  end if;

  -- 3. Pasang surut & arus contoh hari ini dan besok (waktu bergeser 50 menit per hari, siklus 15 hari)
  foreach v_day in array array[v_today, v_today + 1] loop
    continue when exists (select 1 from public.tide_entries t where t.unit_id = v_unit and t.entry_date = v_day and t.is_seed);
    v_shift := (((v_day - date '2000-01-01') % 15) + 15) % 15 * 50;
    insert into public.tide_entries (unit_id, station, entry_date, entry_time, kind, height_m, current_speed_kn, current_dir_deg,
      source_ref, notes, created_by, created_by_name, created_at, is_seed)
    select v_unit, v_station, v_day, b.t::time + make_interval(mins => v_shift), b.kind, b.h, b.spd, b.dir,
           v_source, null, v_dimas, private.demo_v215_name(v_dimas), private.demo_v215_at(v_today - 1, '15:00'), true
    from (values ('03:10', 'pasang', 1.6, null::numeric, null::numeric), ('09:25', 'surut', 0.4, null, null),
                 ('12:00', 'arus', null, 1.2, 45), ('15:40', 'pasang', 1.5, null, null), ('21:55', 'surut', 0.5, null, null))
         as b(t, kind, h, spd, dir)
    where exists (select 1 from public.profiles p where p.id = v_dimas);
    get diagnostics v_n = row_count;
    v_tides := v_tides + v_n;
  end loop;

  -- 4. Pengumuman (tetap; id tetap)
  insert into public.crew_notices (id, unit_id, title, body, priority, posted_by, posted_by_name, created_at, expires_at, is_seed)
  select n.id, v_unit, n.title, n.body, n.priority, n.by_id, private.demo_v215_name(n.by_id), private.demo_v215_at(v_today + n.off, n.t), null, true
  from (values
    ('6440d3a0-0018-4000-8000-000000000001'::uuid, -1, '16:00', v_kmd, 'penting', 'Latihan peran kebakaran (demo)',
     'Latihan peran kebakaran dilaksanakan pukul 09.00 WIB di geladak utama. Seluruh awak hadir sesuai kartu peran masing-masing. (demo)'),
    ('6440d3a0-0018-4000-8000-000000000002'::uuid, -2, '10:30', v_rizky, 'biasa', 'Pemeriksaan kesehatan berkala (demo)',
     'Pemeriksaan kesehatan berkala di ruang kesehatan pukul 10.00–12.00 WIB, bergiliran per departemen. (demo)'),
    ('6440d3a0-0018-4000-8000-000000000003'::uuid, 0, '08:00', v_kab, 'biasa', 'Pengisian air tawar (demo)',
     'Pengisian air tawar dari darat direncanakan sore ini. Bintara Jaga menyiapkan selang dan mencatat angka sounding sebelum dan sesudah pengisian. (demo)')
  ) as n(id, off, t, by_id, priority, title, body)
  where exists (select 1 from public.profiles p where p.id = n.by_id)
  on conflict (id) do nothing;
  get diagnostics v_n = row_count;
  v_static := v_static + v_n;

  -- 5. Rakit penolong (tetap; dilewati bila kodenya sudah dipakai)
  insert into public.liferafts (id, unit_id, code, location, capacity_persons, raft_type, last_service_date, next_service_date,
    condition, notes, created_at, updated_by, updated_by_name, updated_at, is_seed)
  select f.id, v_unit, f.code, f.location, f.cap, f.raft_type, v_today + f.last_off, v_today + f.next_off, f.condition, f.notes,
         private.demo_v215_at(v_today - 60, '09:00') + make_interval(mins => f.n), v_dimas, private.demo_v215_name(v_dimas),
         private.demo_v215_at(v_today - 7, '10:00') + make_interval(mins => f.n), true
  from (values
    (1, '6440d3a0-001b-4000-8000-000000000001'::uuid, 'RK-01', 'Geladak atas, lambung kiri depan (demo)', 25, 'Rakit kembung 25 orang (demo)', -200, 165, 'Baik', null::text),
    (2, '6440d3a0-001b-4000-8000-000000000002'::uuid, 'RK-02', 'Geladak atas, lambung kanan depan (demo)', 25, 'Rakit kembung 25 orang (demo)', -340, 25, 'Baik', null),
    (3, '6440d3a0-001b-4000-8000-000000000003'::uuid, 'RK-03', 'Geladak utama, lambung kiri buritan (demo)', 20, 'Rakit kembung 20 orang (demo)', -380, -15, 'Perlu Perhatian',
     'Jadwal servis tahunan terlewat; sudah diajukan ke fasilitas servis. (demo)'),
    (4, '6440d3a0-001b-4000-8000-000000000004'::uuid, 'RK-04', 'Geladak utama, lambung kanan buritan (demo)', 20, 'Rakit kembung 20 orang (demo)', -90, 275, 'Baik', null)
  ) as f(n, id, code, location, cap, raft_type, last_off, next_off, condition, notes)
  where not exists (select 1 from public.liferafts l where l.id = f.id or (l.unit_id = v_unit and upper(l.code) = upper(f.code)))
    and exists (select 1 from public.profiles p where p.id = v_dimas);
  get diagnostics v_n = row_count;
  v_static := v_static + v_n;

  -- 6. Draf Rencana Bekal Ulang DEPLOG (sekali; baris DIHITUNG dari stok/tangki demo saat ini, sama dengan UI)
  if not exists (select 1 from public.resupply_plans where id = v_plan) and exists (select 1 from public.profiles where id = v_bagus) then
    insert into public.resupply_plans (id, unit_id, department_code, plan_date, title, notes, status, created_by, created_by_name,
      created_at, updated_at, is_seed)
    values (v_plan, v_unit, 'LOG', v_today, 'Rencana bekal ulang Departemen Logistik (demo)',
      'Draf contoh: baris dihitung otomatis dari stok dan tangki saat draf dibuat. (demo)', 'draf', v_bagus,
      private.demo_v215_name(v_bagus), private.demo_v215_at(v_today, '08:30'), private.demo_v215_at(v_today, '08:30'), true);
    insert into public.resupply_plan_items (plan_id, unit_id, item_id, item_name, unit_of_measure, supply_class, current_qty,
      minimum_qty, capacity_qty, requested_qty, notes, created_at, updated_at, is_seed)
    select v_plan, v_unit, s.id, s.item_name, s.uom, s.supply_class, s.stock_ready, s.min_qty, s.cap_qty, round(s.requested, 2), null,
           private.demo_v215_at(v_today, '08:30'), private.demo_v215_at(v_today, '08:30'), true
    from (
      select i.id, coalesce(nullif(btrim(i.item_name), ''), i.item_code, '—') as item_name, nullif(btrim(i.unit_of_measure), '') as uom,
             i.supply_class, i.stock_ready,
             case when i.minimum_stock > 0 then i.minimum_stock end as min_qty,
             case when t.tank then i.capacity_liters end as cap_qty,
             case when t.tank and i.stock_ready / nullif(i.capacity_liters, 0) < 0.7 then i.capacity_liters - i.stock_ready
                  when i.minimum_stock > 0 and i.stock_ready < i.minimum_stock then i.minimum_stock - i.stock_ready end as requested
      from public.inventory_items i
      cross join lateral (select i.category in ('BBM', 'Air Tawar') and coalesce(i.capacity_liters, 0) > 0 as tank) t
      where i.unit_id = v_unit and i.is_active and upper(coalesce(i.department_code, '')) = 'LOG' and i.stock_ready >= 0
    ) s
    where s.requested is not null and round(s.requested, 2) > 0;
    v_static := v_static + 1;
  end if;

  -- 7. Pangkas baris contoh harian yang lebih tua dari 30 hari (tanda baca perintah itu ikut, karena ON DELETE RESTRICT)
  delete from public.night_order_acks a
  using public.night_orders o
  where a.order_id = o.id and o.is_seed and o.order_date < v_today - 30;
  delete from public.night_orders o where o.is_seed and o.order_date < v_today - 30
    and not exists (select 1 from public.night_order_acks a where a.order_id = o.id);
  get diagnostics v_n = row_count;
  v_pruned := v_pruned + v_n;
  delete from public.readiness_reports x where x.is_seed and x.report_date < v_today - 30;
  get diagnostics v_n = row_count;
  v_pruned := v_pruned + v_n;
  delete from public.tide_entries t where t.is_seed and t.entry_date < v_today - 30;
  get diagnostics v_n = row_count;
  v_pruned := v_pruned + v_n;

  perform set_config('alnav.demo_v215_seed', 'off', true);
  return jsonb_build_object('date', v_today, 'readiness_created', v_ready, 'night_order_created', v_orders > 0,
    'tide_created', v_tides, 'static_created', v_static, 'pruned', v_pruned);
end;
$$;

/* Reset data 2.1.5: kosongkan tabel 2.1.5 lalu isi ulang contoh. HANYA dari SQL editor (pemilik);
   tidak diberikan ke peran API mana pun. Jalankan setelah public.demo_reset() bila perlu. */
create or replace function public.demo_reset_v215() returns jsonb
language plpgsql set search_path = '' as $$
begin
  if to_regclass('public.demo_meta') is null or to_regclass('private.vessel_gps_ingest_config') is not null
     or to_regproc('public.ingest_vessel_sensor') is not null then
    raise exception 'STOP: demo_reset_v215 hanya untuk database demo (tabel demo_meta tidak ada atau ada objek produksi).';
  end if;
  if exists (select 1 from public.units where id <> private.demo_unit_id()) then
    raise exception 'STOP: ada unit selain unit demo; reset dibatalkan.';
  end if;
  truncate table public.night_order_acks, public.night_orders, public.readiness_reports, public.crew_notices,
    public.resupply_plan_items, public.resupply_plans, public.liferafts, public.tide_entries, public.vessel_sensor_readings
    restart identity;
  return public.demo_ensure_v215();
end;
$$;

-- =================================================================================== hak eksekusi
revoke all on function private.demo_v215_seeding() from public, anon, authenticated, service_role;
revoke all on function private.demo_v215_api() from public, anon, authenticated, service_role;
revoke all on function private.demo_v215_at(date, text) from public, anon, authenticated, service_role;
revoke all on function private.demo_v215_name(uuid) from public, anon, authenticated, service_role;
revoke all on function private.demo_readiness_snapshot(uuid, text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.demo_guard_v215_seed() from public, anon, authenticated, service_role;
revoke all on function private.readiness_can_draft(text) from public, anon, authenticated, service_role;
revoke all on function private.readiness_can_submit(text) from public, anon, authenticated, service_role;
revoke all on function private.can_manage_resupply(text) from public, anon, authenticated, service_role;
revoke all on function private.guard_readiness_report() from public, anon, authenticated, service_role;
revoke all on function private.snapshot_readiness_report() from public, anon, authenticated, service_role;
revoke all on function private.guard_night_order() from public, anon, authenticated, service_role;
revoke all on function private.guard_night_order_ack() from public, anon, authenticated, service_role;
revoke all on function private.guard_crew_notice() from public, anon, authenticated, service_role;
revoke all on function private.guard_resupply_plan() from public, anon, authenticated, service_role;
revoke all on function private.guard_resupply_plan_item() from public, anon, authenticated, service_role;
revoke all on function private.prepare_liferaft() from public, anon, authenticated, service_role;
revoke all on function private.guard_tide_entry() from public, anon, authenticated, service_role;
revoke all on function private.demo_lock_komandan_personnel() from public, anon, authenticated, service_role;
revoke all on function public.demo_ensure_v215() from public, anon, authenticated;
revoke all on function public.demo_reset_v215() from public, anon, authenticated, service_role;
grant execute on function public.demo_ensure_v215() to service_role;

-- =================================================================================== isi contoh awal
select public.demo_ensure_v215();

notify pgrst, 'reload schema';

-- Pemeriksaan cepat (opsional):
--   select report_date, department_code, status, snapshot->>'open_faults' as kerusakan from public.readiness_reports order by 1, 2;
--   select order_date, status, issued_by_name, (select count(*) from public.night_order_acks a where a.order_id = o.id) as dibaca
--     from public.night_orders o order by order_date desc;
--   select title, priority from public.crew_notices order by created_at desc;
--   select p.title, i.item_name, i.requested_qty from public.resupply_plans p join public.resupply_plan_items i on i.plan_id = p.id;
--   select code, next_service_date, condition from public.liferafts order by code;
--   select entry_date, entry_time, kind, height_m, current_speed_kn from public.tide_entries order by 1, 2;
--   select count(*) from public.vessel_sensor_readings;   -- selalu 0 di demo
