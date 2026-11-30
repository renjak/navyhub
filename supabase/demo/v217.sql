-- =====================================================================================
-- ALNAV DMS 2.1.7 — PAPAN KOMANDO (OPERASI/BINPANG + PERINTAH KHUSUS) DAN STATUS KESIAPAN "SIAP" UNTUK DATABASE DEMO
-- (web demo KABUZEN)
-- Target: HANYA proyek Supabase demo "ALNAV DMS" (rjuldxmnfljslehxzsom). JANGAN di produksi.
-- Jalankan setelah schema.sql → functions.sql → seed.sql → archive.sql → v215.sql → v216.sql (urutan di README.md).
-- Bila v215.sql atau v216.sql dijalankan ulang kapan pun, jalankan file ini lagi sesudahnya (keduanya membuat ulang
-- public.demo_ensure_v215()/demo_reset_v215() versi lama). Dapat dijalankan ulang (idempoten): create table if not
-- exists, create or replace function/trigger, isi contoh hanya bila belum ada, penulisan ulang laporan contoh hanya
-- mengenai baris yang masih berisi teks/tingkat lama. Tidak ada perintah destruktif di tingkat atas.
--
-- Keputusan pemilik (30 Nov 2026, Versi 2.1.7; pemilik menyetujui seluruh koreksi):
--   1. Papan Komando — tabel public.command_board (satu baris per unit), kolom, CHECK dan perilaku trigger sama dengan
--      migrasi produksi supabase/migrations/20261130150000_v217_command_board.sql:
--        * operation_mode 'operasi' | 'binpang' (NOT NULL) → di bawah "Status Kesiapan Kapal" dua baris tetap
--          "OPERASI : <nama operasi>" dan "BINPANG", tepat satu yang menyala. Pengaturan komando manual oleh
--          Komandan/Admin, TIDAK diturunkan dari kondisi kapal. Nama operasi saat ini dari pemilik: "Laskar Sakti-26".
--        * operation_name 1..120 (spasi beruntun dirapikan; wajib bila 'operasi'; dibiarkan saat 'binpang').
--        * special_order = "Perintah Khusus": perintah tambahan Komandan (bukan per departemen), berlaku terus sampai
--          diubah; <= 4000, dipangkas, kosong → null. Isi contoh FIKTIF bertanda "(demo)".
--        * mode_updated_* dan special_order_updated_* diisi trigger dari akun yang menulis (nilai klien diabaikan),
--          masing-masing hanya bila bagiannya berubah; id, unit_id, created_at tidak berubah.
--      Perbedaan demo (pola sama dengan v215.sql): TANPA foreign key ke units/profiles (public.demo_reset() men-TRUNCATE
--      tabel itu tanpa CASCADE) — gantinya CHECK unit demo; pelaku = private.demo_user_id() (auth.uid() atau KABUZEN,
--      admin) sehingga pengunjung dapat mencoba tombol "Ubah"; RLS aktif tanpa policy; hak hanya service_role
--      SELECT + UPDATE (proxy /api/demo: GET/HEAD/PATCH saja, PATCH hanya operation_mode/operation_name/special_order;
--      tidak ada INSERT/DELETE lewat API). Audit: private.write_audit_log. Nama trigger, SQLSTATE dan pesan sama dengan
--      produksi. Baris contoh dibuat oleh public.demo_ensure_v215() bila belum ada (ubahan pengunjung tidak ditimpa);
--      public.demo_reset_v215() (hanya pemilik) ikut mengembalikan papan ke contoh awal.
--   2. "Status Kesiapan Kapal" demo = SIAP ("simulasikan bahwa status kapal adalah SIAP"): laporan contoh HARI INI yang
--      diajukan atau Diketahui Komandan semuanya 'siap' pada ketiga aspek; draf hari ini boleh 'siap_terbatas', tidak
--      ada 'tidak_siap'. public.demo_ensure_v215() diganti (isi lain sama persis dengan versi v216.sql), dan baris
--      contoh (is_seed) HARI INI yang sudah ada dengan teks/tingkat lama ditulis ulang di satu blok DO (trigger pengguna
--      readiness_reports dimatikan SEMENTARA lalu dinyalakan kembali dengan nama yang sama — tanpa audit/updated_at
--      baru; status, pelaku, waktu dan snapshot tetap). Ringkasan + Catatan Komandan SIN hari ini diganti karena teks
--      lama menyatakan Mesin utama 2 tidak dapat dioperasikan. Baris pengunjung dan laporan hari-hari sebelumnya tidak
--      disentuh. Teks identik dengan src/app/demo/dataset.ts (READINESS_DEFS, DEMO_READINESS_SIN_*).
--   3. Perintah Malam contoh selaras dengan SIAP: butir 3 lama "Mesin utama 2 dalam perbaikan dan tidak dihidupkan tanpa
--      izin Kadep Mesin." diganti "Mesin utama dan generator siap; menghidupkan atau menguji mesin hanya dengan izin Kadep
--      Mesin dan dilaporkan kepada Perwira Jaga." di demo_ensure_v215(), dan Perintah Malam contoh (is_seed) HARI INI yang
--      isinya masih persis teks lama ditulis ulang di blok $night$ (trigger pengguna night_orders dimatikan SEMENTARA lalu
--      dinyalakan kembali — tanpa audit/updated_at baru; status terbit, penerbit, waktu dan tanda baca tetap). Perintah
--      buatan pengunjung dan hari-hari sebelumnya tidak disentuh. Teks identik dengan DEMO_NIGHT_ORDER_BODY (dataset.ts).
--   Pemeriksaan akhir (raise exception bila gagal): tabel/kolom, trigger, RLS, hak tabel dan fungsi, baris papan unit
--   demo, demo_ensure_v215() tanpa 'tidak_siap' dan dengan papan, trigger readiness_reports aktif kembali; WARNING bila
--   laporan Diketahui Komandan hari ini (buatan/ubahan pengunjung) masih ada yang tidak 'siap'.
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
  if to_regprocedure('public.demo_reset()') is null or to_regprocedure('private.demo_user_id()') is null
     or to_regprocedure('private.demo_unit_id()') is null or to_regprocedure('private.demo_today()') is null
     or to_regprocedure('private.write_audit_log()') is null then
    raise exception 'STOP: jalankan functions.sql demo lebih dulu.';
  end if;
  if to_regprocedure('public.demo_ensure_v215()') is null or to_regprocedure('public.demo_reset_v215()') is null
     or to_regclass('public.readiness_reports') is null or to_regclass('public.night_orders') is null
     or to_regclass('public.night_order_acks') is null or to_regclass('public.crew_notices') is null
     or to_regclass('public.tide_entries') is null or to_regclass('public.vessel_sensor_readings') is null
     or to_regprocedure('private.demo_v215_name(uuid)') is null or to_regprocedure('private.demo_v215_at(date,text)') is null
     or to_regprocedure('private.demo_v215_seeding()') is null
     or to_regprocedure('private.demo_readiness_snapshot(uuid,text,timestamp with time zone)') is null then
    raise exception 'STOP: v215.sql demo belum diterapkan. Jalankan v215.sql lalu v216.sql lebih dulu (dan hanya di proyek demo).';
  end if;
  if to_regclass('public.resupply_plans') is not null or to_regclass('public.resupply_plan_items') is not null
     or to_regclass('public.liferafts') is not null
     or exists (select 1 from pg_trigger where tgname = 'demo_lock_komandan_personnel' and not tgisinternal) then
    raise exception 'STOP: v216.sql demo belum diterapkan (atau v215.sql/komandan-lock.sql dijalankan ulang sesudahnya). Jalankan v216.sql lebih dulu.';
  end if;
  if exists (select 1 from public.units where id <> '6440d3a0-0000-4000-8000-000000000644'::uuid) then
    raise exception 'STOP: tabel public.units berisi unit selain unit demo. Hentikan.';
  end if;
  if not exists (select 1 from public.profiles where id = '6440d3a0-0000-4000-8000-0000000000a1'::uuid) then
    raise exception 'STOP: akun demo KABUZEN belum ada. Jalankan seed.sql demo lebih dulu.';
  end if;
end
$guard$;

-- =================================================================================== 1. Papan Komando: tabel
create table if not exists public.command_board (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null check (unit_id = '6440d3a0-0000-4000-8000-000000000644'::uuid),
  operation_mode text not null check (operation_mode in ('operasi', 'binpang')),
  operation_name text check (operation_name is null or char_length(operation_name) between 1 and 120),
  special_order text check (special_order is null or char_length(special_order) between 1 and 4000),
  mode_updated_by uuid,
  mode_updated_by_name text,
  mode_updated_at timestamptz not null default now(),
  special_order_updated_by uuid,
  special_order_updated_by_name text,
  special_order_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint command_board_unit_key unique (unit_id),
  constraint command_board_operation_name_required check (operation_mode <> 'operasi' or operation_name is not null)
);
comment on table public.command_board is
  'DEMO Papan Komando (satu baris per unit): status OPERASI/BINPANG + nama operasi, dan Perintah Khusus Komandan. '
  'Kolom dan CHECK sama dengan produksi (20261130150000_v217_command_board.sql), tanpa FK ke units/profiles.';
comment on column public.command_board.operation_mode is
  'operasi = baris "OPERASI : <operation_name>" menyala; binpang = baris "BINPANG" menyala. Pengaturan manual Komandan/Admin.';
comment on column public.command_board.operation_name is
  'Nama operasi saat ini/terakhir (1..120). Wajib bila operasi; dibiarkan saat binpang.';
comment on column public.command_board.special_order is
  'Perintah Khusus: perintah tambahan Komandan (bukan per departemen), berlaku sampai diubah.';

-- =================================================================================== 2. Papan Komando: trigger
/* BEFORE INSERT/UPDATE — aturan, urutan, SQLSTATE dan pesan sama dengan private.guard_command_board() produksi.
   Perbedaan demo: pelaku = private.demo_user_id() (auth.uid() atau KABUZEN bila kosong, yaitu panggilan service_role
   dari proxy), jadi tidak ada jalur "server tanpa orang"; isi contoh (alnav.demo_v215_seed = on, hanya di dalam
   public.demo_ensure_v215()) memakai nilai dari fungsi itu apa adanya (pelaku contoh = akun Komandan demo). */
create or replace function private.guard_command_board() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.demo_user_id();
  v_actor public.profiles;
  v_name text;
  v_mode_changed boolean;
  v_order_changed boolean;
begin
  if private.demo_v215_seeding() then
    return new;
  end if;
  if v_uid is null then
    raise exception 'Papan Komando memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander') then
    raise exception 'Status operasi dan Perintah Khusus hanya dapat diubah oleh Komandan atau Admin.'
      using errcode = '42501';
  end if;
  v_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');

  new.operation_mode := lower(btrim(new.operation_mode));
  if new.operation_mode is null or new.operation_mode not in ('operasi', 'binpang') then
    raise exception 'Pilih status OPERASI atau BINPANG.' using errcode = '23514';
  end if;
  new.operation_name := nullif(btrim(regexp_replace(coalesce(new.operation_name, ''), '\s+', ' ', 'g')), '');
  if char_length(new.operation_name) > 120 then
    raise exception 'Nama operasi maksimal 120 karakter.' using errcode = '23514';
  end if;
  if new.operation_mode = 'operasi' and new.operation_name is null then
    raise exception 'Nama operasi wajib diisi bila status OPERASI.' using errcode = '23514';
  end if;
  new.special_order := nullif(regexp_replace(coalesce(new.special_order, ''), '^\s+|\s+$', '', 'g'), '');
  if char_length(new.special_order) > 4000 then
    raise exception 'Perintah Khusus maksimal 4000 karakter.' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
    new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
    if new.unit_id is distinct from v_actor.unit_id then
      raise exception 'Papan Komando hanya dapat diisi untuk unit Anda sendiri.' using errcode = '42501';
    end if;
    new.mode_updated_by := v_uid;
    new.mode_updated_by_name := v_name;
    new.mode_updated_at := now();
    if new.special_order is null then
      new.special_order_updated_by := null;
      new.special_order_updated_by_name := null;
      new.special_order_updated_at := null;
    else
      new.special_order_updated_by := v_uid;
      new.special_order_updated_by_name := v_name;
      new.special_order_updated_at := now();
    end if;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE: kolom identitas tidak pernah berubah.
  new.id := old.id;
  new.unit_id := old.unit_id;
  new.created_at := old.created_at;
  if v_actor.unit_id is distinct from old.unit_id then
    raise exception 'Papan Komando ini bukan milik unit Anda.' using errcode = '42501';
  end if;

  v_mode_changed := (new.operation_mode, new.operation_name) is distinct from (old.operation_mode, old.operation_name);
  v_order_changed := new.special_order is distinct from old.special_order;
  if v_mode_changed then
    new.mode_updated_by := v_uid;
    new.mode_updated_by_name := v_name;
    new.mode_updated_at := now();
  else
    new.mode_updated_by := old.mode_updated_by;
    new.mode_updated_by_name := old.mode_updated_by_name;
    new.mode_updated_at := old.mode_updated_at;
  end if;
  if v_order_changed then
    new.special_order_updated_by := v_uid;
    new.special_order_updated_by_name := v_name;
    new.special_order_updated_at := now();
  else
    new.special_order_updated_by := old.special_order_updated_by;
    new.special_order_updated_by_name := old.special_order_updated_by_name;
    new.special_order_updated_at := old.special_order_updated_at;
  end if;
  new.updated_at := case when v_mode_changed or v_order_changed then now() else old.updated_at end;
  return new;
end;
$$;

create or replace trigger guard_command_board before insert or update on public.command_board
  for each row execute function private.guard_command_board();
create or replace trigger audit_command_board after insert or update or delete on public.command_board
  for each row execute function private.write_audit_log();

-- =================================================================================== 3. Papan Komando: RLS dan hak
-- RLS aktif tanpa policy (sama dengan tabel demo lain). Hanya service_role (proxy): baca + ubah. Tidak ada INSERT
-- (baris dibuat demo_ensure_v215, SECURITY DEFINER), DELETE maupun TRUNCATE lewat API.
alter table public.command_board enable row level security;
revoke all on table public.command_board from public, anon, authenticated, service_role;
grant select, update on table public.command_board to service_role;
revoke all on function private.guard_command_board() from public, anon, authenticated, service_role;

-- =================================================================================== 4. isi contoh harian (2.1.7)
/* Isi contoh FIKTIF bila belum ada (idempoten, aman dipanggil berulang/bersamaan). Sama dengan versi v216.sql kecuali:
   laporan hari ini yang diajukan/Diketahui Komandan semuanya 'siap' (ringkasan + Catatan Komandan SIN baru) dan baris
   Papan Komando unit demo (langkah 5). Isi sama dengan buildDemoV215Dataset()/buildDemoV217Dataset() di
   src/app/demo/dataset.ts (mesin offline). */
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
  v_board boolean := false;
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
  --    Versi 2.1.7: laporan hari ini yang diajukan/Diketahui Komandan semuanya 'siap' (Status Kesiapan Kapal = SIAP);
  --    draf hari ini boleh 'siap_terbatas'; tidak ada laporan hari ini yang tidak siap. Sama dengan READINESS_DEFS (dataset.ts).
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
      (0, 'OPS', 'diajukan', 'siap', 'siap', 'siap', '6440d3a0-0000-4000-8000-0000000000a3'::uuid, '07:05',
       '6440d3a0-0000-4000-8000-0000000000a3'::uuid, '07:20', null::uuid, null, null,
       'Personel lengkap. Meriam 30 MM menunggu perawatan dudukan; senapan mesin dan peluncur roket siap. (demo)'),
      (0, 'SIN', 'diketahui', 'siap', 'siap', 'siap', '6440d3a0-0000-4000-8000-0000000000a4'::uuid, '07:10',
       '6440d3a0-0000-4000-8000-0000000000a4'::uuid, '07:25', '6440d3a0-0000-4000-8000-0000000000a2'::uuid, '08:15',
       'Laporkan hasil pemeriksaan dudukan dan kopling Mesin utama 2 kepada Komandan. (demo)',
       'Mesin utama 1–3 dan generator siap dioperasikan. Pemeriksaan dudukan dan kopling Mesin utama 2 berlanjut sesuai jadwal perawatan. (demo)'),
      (0, 'EKA', 'draft', 'siap', 'siap_terbatas', 'siap', '6440d3a0-0000-4000-8000-0000000000a7'::uuid, '07:00',
       null::uuid, null, null::uuid, null, null,
       'Radar navigasi berkedip pada skala 12 NM; radar kedua siap. (demo)'),
      (0, 'LOG', 'draft', 'siap_terbatas', 'siap', 'siap_terbatas', '6440d3a0-0000-4000-8000-0000000000a6'::uuid, '07:15',
       null::uuid, null, null::uuid, null, null,
       'Dua awak logistik sedang cuti. Pengisian ulang HSD sedang dijadwalkan. (demo)'),
      (0, 'OPS|Senbah', 'diajukan', 'siap', 'siap', 'siap', '6440d3a0-0000-4000-8000-0000000000a3'::uuid, '06:40',
       '6440d3a0-0000-4000-8000-0000000000a3'::uuid, '06:55', null::uuid, null, null,
       'Laporan Divisi Senbah: personel lengkap; satu peralatan divisi menunggu perawatan berkala. (demo)'),
      (0, 'OPS|Navkom', 'draft', 'siap', 'siap', 'siap', '6440d3a0-0000-4000-8000-0000000000a3'::uuid, '06:45',
       null::uuid, null, null::uuid, null, null,
       'Laporan Divisi Navkom: personel dan peralatan divisi siap. (demo)'),
      (0, 'SIN|MPK', 'diajukan', 'siap', 'siap', 'siap', '6440d3a0-0000-4000-8000-0000000000a4'::uuid, '06:50',
       '6440d3a0-0000-4000-8000-0000000000a4'::uuid, '07:00', null::uuid, null, null,
       'Laporan Divisi MPK: satu peralatan divisi dalam perbaikan; peralatan cadangan siap dipakai. (demo)'),
      (0, 'SIN|MB', 'draft', 'siap_terbatas', 'siap', 'siap', '6440d3a0-0000-4000-8000-0000000000a4'::uuid, '06:55',
       null::uuid, null, null::uuid, null, null,
       'Laporan Divisi MB: satu awak divisi sedang cuti; tugas jaga ditutup awak lain. (demo)'),
      (0, 'LOG|Minlog', 'diajukan', 'siap', 'siap', 'siap', '6440d3a0-0000-4000-8000-0000000000a6'::uuid, '07:00',
       '6440d3a0-0000-4000-8000-0000000000a1'::uuid, '07:30', null::uuid, null, null,
       'Laporan Divisi Minlog: bahan makanan cukup; beberapa barang menunggu pengadaan. (demo)')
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
      || E'3. Mesin utama dan generator siap; menghidupkan atau menguji mesin hanya dengan izin Kadep Mesin dan dilaporkan kepada Perwira Jaga.\n'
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

  -- 5. Papan Komando (Versi 2.1.7): baris unit demo bila belum ada — status OPERASI dengan nama operasi dari pemilik
  --    ("Laskar Sakti-26") dan Perintah Khusus contoh FIKTIF "(demo)", diatur akun Komandan demo kemarin 08.00/08.30 WIB
  --    (sama dengan buildDemoV217Dataset di dataset.ts). Baris yang sudah ada (termasuk ubahan pengunjung) tidak ditimpa.
  --    Dilewati bila tabelnya belum ada (v217.sql belum diterapkan).
  if to_regclass('public.command_board') is not null
     and not exists (select 1 from public.command_board b where b.unit_id = v_unit) then
    insert into public.command_board (id, unit_id, operation_mode, operation_name, special_order, mode_updated_by,
      mode_updated_by_name, mode_updated_at, special_order_updated_by, special_order_updated_by_name, special_order_updated_at,
      created_at, updated_at)
    select '6440d3a0-001d-4000-8000-000000000001'::uuid, v_unit, 'operasi', 'Laskar Sakti-26',
      'Tingkatkan pengamatan di alur pelayaran dan laporkan setiap kontak kapal yang tidak dikenal kepada Perwira Jaga dan Komandan. '
      || 'Disiplin komunikasi radio tetap berlaku sampai perintah ini diubah. (demo)',
      k.id, k.nm, private.demo_v215_at(v_today - 1, '08:00'), k.id, k.nm, private.demo_v215_at(v_today - 1, '08:30'),
      private.demo_v215_at(v_today - 1, '08:00'), private.demo_v215_at(v_today - 1, '08:30')
    from (select case when n.nm is not null then v_kmd end as id, n.nm from (select private.demo_v215_name(v_kmd) as nm) n) k
    on conflict (unit_id) do nothing;
    get diagnostics v_n = row_count;
    v_board := v_n > 0;
  end if;

  -- 6. Pangkas baris contoh harian yang lebih tua dari 30 hari (tanda baca perintah itu ikut, karena ON DELETE RESTRICT)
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
    'tide_created', v_tides, 'static_created', v_static, 'command_board_created', v_board, 'pruned', v_pruned);
end;
$$;

/* Reset data 2.1.5–2.1.7: kosongkan tabel 2.1.5 dan Papan Komando lalu isi ulang contoh. HANYA dari SQL editor
   (pemilik); tidak diberikan ke peran API mana pun. Jalankan setelah public.demo_reset() bila perlu. */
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
    public.tide_entries, public.vessel_sensor_readings
    restart identity;
  if to_regclass('public.command_board') is not null then
    truncate table public.command_board;
  end if;
  return public.demo_ensure_v215();
end;
$$;

revoke all on function public.demo_ensure_v215() from public, anon, authenticated;
revoke all on function public.demo_reset_v215() from public, anon, authenticated, service_role;
grant execute on function public.demo_ensure_v215() to service_role;

-- =================================================================================== 5. laporan contoh hari ini → SIAP
/* Baris contoh (is_seed) HARI INI yang masih persis seperti contoh lama (departemen, divisi, ringkasan dan ketiga tingkat
   lama) → ketiga aspek 'siap'; SIN juga ringkasan baru, dan Catatan Komandan baru bila masih catatan contoh lama. Sama
   dengan demo_ensure_v215() di atas. Status, pelaku, waktu, snapshot dan updated_at tidak berubah. Trigger pengguna
   readiness_reports dimatikan SEMENTARA di blok yang sama (satu transaksi; tanpa audit), lalu dinyalakan kembali dengan
   nama yang sama. Idempoten: tidak melakukan apa pun bila tidak ada baris lama yang cocok. */
do $ready$
declare
  v_today constant date := private.demo_today();
  v_trg text[];
  t text;
  v_n bigint;
begin
  create temporary table demo_v217_ready_map (
    dept text not null, division text, p text not null, m text not null, l text not null, old_summary text not null,
    new_summary text, old_note text, new_note text
  ) on commit drop;
  insert into demo_v217_ready_map values
    ('OPS', null, 'siap', 'siap_terbatas', 'siap',
     'Personel lengkap. Meriam 30 MM menunggu perawatan dudukan; senapan mesin dan peluncur roket siap. (demo)', null, null, null),
    ('SIN', null, 'siap', 'tidak_siap', 'siap',
     'Mesin utama 2 belum dapat dioperasikan (perbaikan dudukan dan kopling). Kapal hanya berlayar dengan dua mesin. (demo)',
     'Mesin utama 1–3 dan generator siap dioperasikan. Pemeriksaan dudukan dan kopling Mesin utama 2 berlanjut sesuai jadwal perawatan. (demo)',
     'Mesin utama 2 jangan dihidupkan sebelum dinyatakan aman oleh Kadep Mesin. (demo)',
     'Laporkan hasil pemeriksaan dudukan dan kopling Mesin utama 2 kepada Komandan. (demo)'),
    ('OPS', 'Senbah', 'siap', 'siap_terbatas', 'siap',
     'Laporan Divisi Senbah: personel lengkap; satu peralatan divisi menunggu perawatan berkala. (demo)', null, null, null),
    ('SIN', 'MPK', 'siap', 'siap_terbatas', 'siap',
     'Laporan Divisi MPK: satu peralatan divisi dalam perbaikan; peralatan cadangan siap dipakai. (demo)', null, null, null),
    ('LOG', 'Minlog', 'siap', 'siap', 'siap_terbatas',
     'Laporan Divisi Minlog: bahan makanan cukup; beberapa barang menunggu pengadaan. (demo)', null, null, null);

  if not exists (
    select 1 from public.readiness_reports x join demo_v217_ready_map c
      on x.department_code = c.dept and x.division is not distinct from c.division and x.summary = c.old_summary
     and (x.personel_status, x.materiil_status, x.logistik_status) = (c.p, c.m, c.l)
    where x.is_seed and x.report_date = v_today
  ) then
    drop table demo_v217_ready_map;
    raise notice 'Laporan contoh hari ini sudah sesuai Versi 2.1.7 (tidak ada yang diubah).';
    return;
  end if;

  select coalesce(array_agg(tg.tgname::text order by tg.tgname), '{}') into v_trg
  from pg_trigger tg where tg.tgrelid = 'public.readiness_reports'::regclass and not tg.tgisinternal and tg.tgenabled <> 'D';
  foreach t in array v_trg loop
    execute format('alter table public.readiness_reports disable trigger %I', t);
  end loop;

  update public.readiness_reports x
  set personel_status = 'siap', materiil_status = 'siap', logistik_status = 'siap',
      summary = coalesce(c.new_summary, x.summary),
      commander_note = case when c.old_note is not null and x.commander_note = c.old_note then c.new_note else x.commander_note end
  from demo_v217_ready_map c
  where x.is_seed and x.report_date = v_today
    and x.department_code = c.dept and x.division is not distinct from c.division and x.summary = c.old_summary
    and (x.personel_status, x.materiil_status, x.logistik_status) = (c.p, c.m, c.l);
  get diagnostics v_n = row_count;

  foreach t in array v_trg loop
    execute format('alter table public.readiness_reports enable trigger %I', t);
  end loop;
  drop table demo_v217_ready_map;
  raise notice 'Laporan contoh hari ini ditulis ulang menjadi SIAP: % baris.', v_n;
end
$ready$;

-- =================================================================================== 6. Perintah Malam contoh hari ini → selaras SIAP
/* Perintah Malam contoh (is_seed) HARI INI yang isinya masih persis teks contoh lama → butir 3 baru (sama dengan
   demo_ensure_v215() di atas dan DEMO_NIGHT_ORDER_BODY di dataset.ts). Hanya kolom body; status terbit, penerbit, waktu,
   updated_at dan tanda baca tetap. Trigger pengguna night_orders (guard terbit = final, audit) dimatikan SEMENTARA di blok
   yang sama (satu transaksi; tanpa audit), lalu dinyalakan kembali dengan nama yang sama. Idempoten: tidak melakukan apa
   pun bila tidak ada baris lama yang cocok. */
do $night$
declare
  v_today constant date := private.demo_today();
  v_old constant text := E'1. Kapal sandar di dermaga; tali tambat dan ganjal diperiksa setiap 2 jam oleh Bintara Jaga.\n'
      || E'2. Perwira Jaga memantau cuaca; bila angin di atas 20 knot, tambah tali tambat dan laporkan kepada Komandan.\n'
      || E'3. Mesin utama 2 dalam perbaikan dan tidak dihidupkan tanpa izin Kadep Mesin.\n'
      || E'4. Bangunkan Komandan bila ada tamu dinas, perintah baru dari pangkalan, atau keadaan darurat.\n'
      || '(Perintah Malam contoh — demo)';
  v_new constant text := E'1. Kapal sandar di dermaga; tali tambat dan ganjal diperiksa setiap 2 jam oleh Bintara Jaga.\n'
      || E'2. Perwira Jaga memantau cuaca; bila angin di atas 20 knot, tambah tali tambat dan laporkan kepada Komandan.\n'
      || E'3. Mesin utama dan generator siap; menghidupkan atau menguji mesin hanya dengan izin Kadep Mesin dan dilaporkan kepada Perwira Jaga.\n'
      || E'4. Bangunkan Komandan bila ada tamu dinas, perintah baru dari pangkalan, atau keadaan darurat.\n'
      || '(Perintah Malam contoh — demo)';
  v_trg text[];
  t text;
  v_n bigint;
begin
  if not exists (select 1 from public.night_orders o where o.is_seed and o.order_date = v_today and o.body = v_old) then
    raise notice 'Perintah Malam contoh hari ini sudah sesuai Versi 2.1.7 (tidak ada yang diubah).';
    return;
  end if;

  select coalesce(array_agg(tg.tgname::text order by tg.tgname), '{}') into v_trg
  from pg_trigger tg where tg.tgrelid = 'public.night_orders'::regclass and not tg.tgisinternal and tg.tgenabled <> 'D';
  foreach t in array v_trg loop
    execute format('alter table public.night_orders disable trigger %I', t);
  end loop;

  update public.night_orders o set body = v_new
  where o.is_seed and o.order_date = v_today and o.body = v_old;
  get diagnostics v_n = row_count;

  foreach t in array v_trg loop
    execute format('alter table public.night_orders enable trigger %I', t);
  end loop;
  raise notice 'Perintah Malam contoh hari ini ditulis ulang (butir 3 selaras SIAP): % baris.', v_n;
end
$night$;

-- =================================================================================== isi contoh (idempoten)
select public.demo_ensure_v215();

-- =================================================================================== pemeriksaan akhir
do $check$
declare
  v_bad text := '';
  v_cols text;
  v_today constant date := private.demo_today();
begin
  if to_regclass('public.command_board') is null then
    raise exception 'Pemeriksaan v217.sql gagal: tabel public.command_board tidak ada.';
  end if;
  select string_agg(a.attname, ',' order by a.attname) into v_cols
  from pg_attribute a where a.attrelid = 'public.command_board'::regclass and a.attnum > 0 and not a.attisdropped;
  if v_cols is distinct from 'created_at,id,mode_updated_at,mode_updated_by,mode_updated_by_name,operation_mode,operation_name,'
       || 'special_order,special_order_updated_at,special_order_updated_by,special_order_updated_by_name,unit_id,updated_at' then
    v_bad := v_bad || format(' kolom command_board tidak sesuai (%s);', v_cols);
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.command_board'::regclass and tgname = 'guard_command_board'
                 and not tgisinternal and tgenabled = 'O')
     or not exists (select 1 from pg_trigger where tgrelid = 'public.command_board'::regclass and tgname = 'audit_command_board'
                    and not tgisinternal and tgenabled = 'O') then
    v_bad := v_bad || ' trigger guard_command_board/audit_command_board tidak aktif;';
  end if;
  if not (select c.relrowsecurity from pg_class c where c.oid = 'public.command_board'::regclass) then
    v_bad := v_bad || ' RLS command_board tidak aktif;';
  end if;
  if exists (select 1 from pg_policy where polrelid = 'public.command_board'::regclass) then
    v_bad := v_bad || ' command_board punya policy (demo: tanpa policy);';
  end if;
  if has_table_privilege('anon', 'public.command_board', 'select,insert,update,delete,truncate')
     or has_table_privilege('authenticated', 'public.command_board', 'select,insert,update,delete,truncate') then
    v_bad := v_bad || ' anon/authenticated masih punya hak pada command_board;';
  end if;
  if not has_table_privilege('service_role', 'public.command_board', 'select')
     or not has_table_privilege('service_role', 'public.command_board', 'update')
     or has_table_privilege('service_role', 'public.command_board', 'insert,delete,truncate') then
    v_bad := v_bad || ' hak service_role pada command_board harus tepat SELECT + UPDATE;';
  end if;
  if has_function_privilege('service_role', 'private.guard_command_board()', 'execute')
     or has_function_privilege('anon', 'public.demo_ensure_v215()', 'execute')
     or has_function_privilege('authenticated', 'public.demo_ensure_v215()', 'execute')
     or has_function_privilege('service_role', 'public.demo_reset_v215()', 'execute')
     or not has_function_privilege('service_role', 'public.demo_ensure_v215()', 'execute') then
    v_bad := v_bad || ' hak eksekusi fungsi tidak sesuai;';
  end if;
  if not exists (select 1 from public.command_board where unit_id = private.demo_unit_id()) then
    v_bad := v_bad || ' baris Papan Komando unit demo tidak ada;';
  end if;
  if exists (select 1 from pg_proc where oid = 'public.demo_ensure_v215()'::regprocedure and prosrc ~ 'tidak_siap')
     or not exists (select 1 from pg_proc where oid = 'public.demo_ensure_v215()'::regprocedure and prosrc ~ 'command_board') then
    v_bad := v_bad || ' public.demo_ensure_v215() bukan versi 2.1.7;';
  end if;
  if not exists (select 1 from pg_proc where oid = 'public.demo_reset_v215()'::regprocedure and prosrc ~ 'command_board') then
    v_bad := v_bad || ' public.demo_reset_v215() bukan versi 2.1.7;';
  end if;
  if exists (select 1 from pg_trigger where tgrelid = 'public.readiness_reports'::regclass and not tgisinternal and tgenabled = 'D') then
    v_bad := v_bad || ' ada trigger readiness_reports yang masih mati;';
  end if;
  if exists (select 1 from pg_trigger where tgrelid = 'public.night_orders'::regclass and not tgisinternal and tgenabled = 'D') then
    v_bad := v_bad || ' ada trigger night_orders yang masih mati;';
  end if;
  if exists (select 1 from pg_proc where oid = 'public.demo_ensure_v215()'::regprocedure and prosrc ~ 'Mesin utama 2 dalam perbaikan') then
    v_bad := v_bad || ' demo_ensure_v215() masih memuat butir 3 Perintah Malam lama;';
  end if;
  if exists (select 1 from public.night_orders where is_seed and order_date = v_today and body ~ 'Mesin utama 2 dalam perbaikan') then
    v_bad := v_bad || ' Perintah Malam contoh hari ini masih memuat butir 3 lama;';
  end if;
  if exists (select 1 from public.readiness_reports where is_seed and report_date = v_today
             and summary in ('Mesin utama 2 belum dapat dioperasikan (perbaikan dudukan dan kopling). Kapal hanya berlayar dengan dua mesin. (demo)')
             and status = 'diketahui' and materiil_status = 'tidak_siap') then
    v_bad := v_bad || ' laporan contoh SIN hari ini masih tidak_siap;';
  end if;
  if v_bad <> '' then
    raise exception 'Pemeriksaan v217.sql gagal:%', v_bad;
  end if;
  -- Laporan final (Diketahui Komandan) buatan/ubahan pengunjung tidak diubah oleh file ini.
  if exists (select 1 from public.readiness_reports where report_date = v_today and status = 'diketahui'
             and 'siap' <> any (array[personel_status, materiil_status, logistik_status])) then
    raise warning 'Status Kesiapan Kapal demo hari ini belum SIAP: ada laporan Diketahui Komandan hari ini yang tidak "siap" (dibuat/diubah pengunjung; laporan final tidak diubah). Hari berikutnya contoh baru SIAP; atau jalankan select public.demo_reset_v215(); dari SQL editor.';
  end if;
end
$check$;

notify pgrst, 'reload schema';

-- Pemeriksaan cepat (opsional):
--   select operation_mode, operation_name, left(special_order, 60), mode_updated_by_name, special_order_updated_at
--     from public.command_board;                                                    -- 1 baris: operasi / Laskar Sakti-26
--   select department_code, division, status, personel_status, materiil_status, logistik_status
--     from public.readiness_reports where report_date = (now() at time zone 'Asia/Jakarta')::date
--     order by 1, 2 nulls first;                                                    -- diajukan/diketahui: semuanya siap
--   select public.demo_ensure_v215();
