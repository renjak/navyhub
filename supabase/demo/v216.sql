-- =====================================================================================
-- ALNAV DMS 2.1.6 — PEMBERSIHAN DATABASE DEMO (web demo KABUZEN)
-- Target: HANYA proyek Supabase demo "ALNAV DMS" (rjuldxmnfljslehxzsom). JANGAN di produksi.
-- Jalankan setelah schema.sql → functions.sql → seed.sql → archive.sql → (komandan-lock.sql) → v215.sql; urutan di
-- README.md. Bila v215.sql dijalankan ulang kapan pun, jalankan file ini lagi sesudahnya (v215.sql membuat ulang tabel
-- dan fungsi yang dihapus di sini). Dapat dijalankan ulang (idempoten): drop ... if exists, create or replace function,
-- penulisan ulang NRP hanya mengenai nilai yang masih berawalan "DEMO-".
--
-- Keputusan pemilik (30 Nov 2026, Versi 2.1.6):
--   1. Baris personel Komandan KRI di demo TIDAK dikunci lagi (dapat diubah seperti baris lain): trigger
--      demo_lock_komandan_personnel dan fungsi private.demo_lock_komandan_personnel() (komandan-lock.sql, Versi 2.1.4)
--      dihapus. komandan-lock.sql tetap di repo tetapi sudah digantikan file ini dan tidak boleh dijalankan lagi.
--      Pangkat/nama/jabatan Komandan tidak diubah di sini (public.demo_reset() memulihkannya dari seed.sql).
--   2. Kata "DEMO" dihapus dari NRP: NRP fiktif 'DEMO-<angka>' → '<angka>' (mis. 'DEMO-10413' → '10413') di SETIAP
--      kolom yang menyimpan NRP, ditemukan otomatis dari katalog (skema public dan private):
--        * kolom teks yang namanya memuat "nrp" (personnel.nrp, phst_daily_orders.duty_officer_nrp,
--          daily_watch_assignments.old_watch_nrp/new_watch_nrp, private.demo_duty_roster.duty_officer_nrp, …),
--          hanya nilai yang persis '^DEMO-[0-9]+$';
--        * kolom jsonb (mis. daily_watch_reports.report_data → watch_assignment.old_watch_nrp/new_watch_nrp, audit_logs),
--          hanya nilai string pada kunci yang namanya berakhiran "nrp".
--      Nilai lain tidak disentuh: nomor lot 'DEMO-LOT-…', kode unit 'DEMO-644', nomor dokumen, teks bebas. NRP Komandan
--      tetap kosong. Selama penulisan ulang, trigger pengguna pada tabel yang terkena dimatikan SEMENTARA di dalam satu
--      blok DO (satu transaksi) lalu dinyalakan kembali dengan nama yang sama, supaya trigger identitas Perwira Jaga /
--      kunci laporan jaga yang sudah disetujui tidak menolak atau membatalkan perubahan, dan tidak ada baris audit atau
--      updated_at baru. Seed (private.demo_seed_*()) dan templat ikut bersih dengan menerapkan seed.sql Versi 2.1.6
--      (dibuat ulang oleh gen-seed.ts); file ini memberi WARNING bila seed lama masih terpasang.
--   3. Rencana Bekal Ulang dan Rakit Penolong dihapus dari aplikasi; tabelnya juga dihapus ("tidak dipakai lagi, supaya
--      tidak penuh"): public.resupply_plan_items, public.resupply_plans, public.liferafts (urutan dependensi, TANPA
--      CASCADE; trigger, indeks, constraint, hak dan trigger batas baris ikut hilang bersama tabelnya), lalu fungsi yang
--      HANYA dipakai tabel itu: private.guard_resupply_plan(), private.guard_resupply_plan_item(),
--      private.prepare_liferaft(), private.can_manage_resupply(text). Sebelum menghapus, public.demo_ensure_v215() dan
--      public.demo_reset_v215() diganti dengan versi tanpa tabel itu, dan seluruh fungsi lain diperiksa (prosrc) agar
--      tidak ada yang masih merujuk tabel/fungsi tersebut; bila ada, blok berhenti tanpa menghapus apa pun.
--      Tetap ada: readiness_reports, night_orders, night_order_acks, crew_notices, tide_entries, vessel_sensor_readings
--      dan semua helper bersama (demo_guard_v215_seed, demo_v215_*, readiness_can_*, write_audit_log, demo_row_cap, …).
--      Baris audit lama milik tabel yang dihapus dibiarkan (dipangkas otomatis oleh private.demo_prune_audit).
--      Dua ringkasan contoh Laporan Kesiapan yang menyebut "rencana bekal ulang" diganti teksnya (di demo_ensure_v215()
--      dan pada baris contoh is_seed yang sudah ada; trigger pengguna readiness_reports dimatikan sementara di blok yang
--      sama seperti penulisan ulang NRP). Baris buatan pengunjung tidak disentuh.
--   Pemeriksaan akhir (raise exception bila gagal): kunci Komandan hilang, tidak ada NRP 'DEMO-<angka>', ketiga tabel
--   dan keempat fungsi hilang, demo_ensure_v215()/demo_reset_v215() tidak merujuknya, tidak ada ringkasan contoh
--   Laporan Kesiapan yang masih menyebut "rencana bekal ulang".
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
     or to_regprocedure('private.demo_unit_id()') is null or to_regprocedure('private.demo_today()') is null then
    raise exception 'STOP: jalankan functions.sql demo lebih dulu.';
  end if;
  if to_regprocedure('public.demo_ensure_v215()') is null or to_regclass('public.readiness_reports') is null
     or to_regclass('public.night_orders') is null or to_regclass('public.night_order_acks') is null
     or to_regclass('public.crew_notices') is null or to_regclass('public.tide_entries') is null
     or to_regclass('public.vessel_sensor_readings') is null or to_regprocedure('private.demo_v215_name(uuid)') is null
     or to_regprocedure('private.demo_readiness_snapshot(uuid,text,timestamp with time zone)') is null then
    raise exception 'STOP: v215.sql demo belum diterapkan. Jalankan v215.sql lebih dulu (dan hanya di proyek demo).';
  end if;
  if to_regclass('public.personnel') is null then
    raise exception 'STOP: tabel public.personnel tidak ada. Jalankan schema.sql demo lebih dulu.';
  end if;
  if exists (select 1 from public.units where id <> '6440d3a0-0000-4000-8000-000000000644'::uuid) then
    raise exception 'STOP: tabel public.units berisi unit selain unit demo. Hentikan.';
  end if;
  if not exists (select 1 from public.profiles where id = '6440d3a0-0000-4000-8000-0000000000a1'::uuid) then
    raise exception 'STOP: akun demo KABUZEN belum ada. Jalankan seed.sql demo lebih dulu.';
  end if;
end
$guard$;

-- =================================================================================== 1. kunci Komandan dihapus
drop trigger if exists demo_lock_komandan_personnel on public.personnel;
drop function if exists private.demo_lock_komandan_personnel();

-- =================================================================================== 2. NRP tanpa "DEMO-"
do $nrp$
declare
  c record;
  v_tbl regclass;
  v_hit boolean;
  v_n bigint;
  v_total bigint := 0;
  v_trg text[];
  t text;
  v_json_re constant text := '"[A-Za-z0-9_]*nrp": "DEMO-[0-9]+"';
begin
  for c in
    select n.nspname as sch, cl.relname as tbl, a.attname as col,
           case when a.atttypid = 'jsonb'::regtype then 'json' else 'text' end as kind
    from pg_attribute a
    join pg_class cl on cl.oid = a.attrelid
    join pg_namespace n on n.oid = cl.relnamespace
    where n.nspname in ('public', 'private') and cl.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
      and ((a.atttypid in ('text'::regtype, 'character varying'::regtype, 'bpchar'::regtype) and a.attname ilike '%nrp%')
           or a.atttypid = 'jsonb'::regtype)
    order by 1, 2, 3
  loop
    v_tbl := format('%I.%I', c.sch, c.tbl)::regclass;
    if c.kind = 'text' then
      execute format('select exists (select 1 from %s where %I ~ %L)', v_tbl, c.col, '^DEMO-[0-9]+$') into v_hit;
    else
      execute format('select exists (select 1 from %s where %I::text ~ %L)', v_tbl, c.col, v_json_re) into v_hit;
    end if;
    continue when not v_hit;

    -- trigger pengguna yang aktif pada tabel ini: matikan sementara, nyalakan kembali dengan nama yang sama
    select coalesce(array_agg(tg.tgname::text order by tg.tgname), '{}') into v_trg
    from pg_trigger tg where tg.tgrelid = v_tbl and not tg.tgisinternal and tg.tgenabled <> 'D';
    foreach t in array v_trg loop
      execute format('alter table %s disable trigger %I', v_tbl, t);
    end loop;

    if c.kind = 'text' then
      execute format('update %s set %I = substr(%I, 6) where %I ~ %L', v_tbl, c.col, c.col, c.col, '^DEMO-[0-9]+$');
    else
      execute format('update %s set %I = regexp_replace(%I::text, %L, %L, %L)::jsonb where %I::text ~ %L',
        v_tbl, c.col, c.col, '("[A-Za-z0-9_]*nrp": ")DEMO-([0-9]+")', '\1\2', 'g', c.col, v_json_re);
    end if;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;

    foreach t in array v_trg loop
      execute format('alter table %s enable trigger %I', v_tbl, t);
    end loop;
    raise notice 'NRP tanpa "DEMO-": %.% (%) → % baris', c.sch, c.tbl, c.col, v_n;
  end loop;
  raise notice 'NRP tanpa "DEMO-": total % baris diperbarui.', v_total;
end
$nrp$;

-- =================================================================================== 3. Rencana Bekal Ulang & Rakit Penolong
/* Isi contoh harian tanpa Rencana Bekal Ulang dan Rakit Penolong (bagian lain sama persis dengan v215.sql). */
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
       'Dua awak logistik sedang cuti. Pengisian ulang HSD sedang dijadwalkan. (demo)'),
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

  -- 5. Pangkas baris contoh harian yang lebih tua dari 30 hari (tanda baca perintah itu ikut, karena ON DELETE RESTRICT)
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

/* Reset data 2.1.5 (tanpa tabel yang dihapus di 2.1.6): kosongkan tabel 2.1.5 lalu isi ulang contoh. HANYA dari SQL
   editor (pemilik); tidak diberikan ke peran API mana pun. Jalankan setelah public.demo_reset() bila perlu. */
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
  return public.demo_ensure_v215();
end;
$$;

revoke all on function public.demo_ensure_v215() from public, anon, authenticated;
revoke all on function public.demo_reset_v215() from public, anon, authenticated, service_role;
grant execute on function public.demo_ensure_v215() to service_role;

/* Hapus tabel dan fungsi khususnya dalam SATU blok (atomik): periksa dulu tidak ada fungsi lain yang merujuknya. */
do $drop$
declare
  v_refs text;
begin
  select string_agg(format('%I.%I', n.nspname, p.proname), ', ' order by n.nspname, p.proname) into v_refs
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private')
    and p.proname not in ('guard_resupply_plan', 'guard_resupply_plan_item', 'prepare_liferaft', 'can_manage_resupply')
    and p.prosrc ~ '\m(resupply_plans|resupply_plan_items|liferafts|can_manage_resupply|guard_resupply_plan|guard_resupply_plan_item|prepare_liferaft)\M';
  if v_refs is not null then
    raise exception 'STOP: fungsi berikut masih merujuk tabel/fungsi Rencana Bekal Ulang/Rakit Penolong: %. Tidak ada yang dihapus.', v_refs;
  end if;
  drop table if exists public.resupply_plan_items;
  drop table if exists public.resupply_plans;
  drop table if exists public.liferafts;
  drop function if exists private.guard_resupply_plan();
  drop function if exists private.guard_resupply_plan_item();
  drop function if exists private.prepare_liferaft();
  drop function if exists private.can_manage_resupply(text);
end
$drop$;

-- =================================================================================== 4. teks contoh Laporan Kesiapan
/* Baris contoh (is_seed) yang sudah ada dengan dua ringkasan lama → teks baru (sama dengan demo_ensure_v215() di atas).
   Trigger pengguna readiness_reports dimatikan SEMENTARA di blok yang sama (tanpa audit/updated_at baru), lalu dinyalakan
   kembali dengan nama yang sama. Idempoten: tidak melakukan apa pun bila teks lama sudah tidak ada. */
do $ready$
declare
  v_old1 constant text := 'Dua awak logistik sedang cuti. Rencana bekal ulang HSD sedang disusun. (demo)';
  v_new1 constant text := 'Dua awak logistik sedang cuti. Pengisian ulang HSD sedang dijadwalkan. (demo)';
  v_old2 constant text := 'Laporan Divisi Minlog: bahan makanan cukup; beberapa barang menunggu rencana bekal ulang. (demo)';
  v_new2 constant text := 'Laporan Divisi Minlog: bahan makanan cukup; beberapa barang menunggu pengadaan. (demo)';
  v_trg text[];
  t text;
  v_n bigint;
begin
  if not exists (select 1 from public.readiness_reports where is_seed and summary in (v_old1, v_old2)) then
    return;
  end if;
  select coalesce(array_agg(tg.tgname::text order by tg.tgname), '{}') into v_trg
  from pg_trigger tg where tg.tgrelid = 'public.readiness_reports'::regclass and not tg.tgisinternal and tg.tgenabled <> 'D';
  foreach t in array v_trg loop
    execute format('alter table public.readiness_reports disable trigger %I', t);
  end loop;
  update public.readiness_reports set summary = case when summary = v_old1 then v_new1 else v_new2 end
  where is_seed and summary in (v_old1, v_old2);
  get diagnostics v_n = row_count;
  foreach t in array v_trg loop
    execute format('alter table public.readiness_reports enable trigger %I', t);
  end loop;
  raise notice 'Ringkasan contoh Laporan Kesiapan diperbarui: % baris.', v_n;
end
$ready$;

-- =================================================================================== isi contoh (idempoten)
select public.demo_ensure_v215();

-- =================================================================================== pemeriksaan akhir
do $check$
declare
  c record;
  v_hit boolean;
  v_bad text := '';
begin
  if exists (select 1 from pg_trigger where tgname = 'demo_lock_komandan_personnel' and not tgisinternal)
     or to_regprocedure('private.demo_lock_komandan_personnel()') is not null then
    v_bad := v_bad || ' kunci Komandan masih ada;';
  end if;
  if to_regclass('public.resupply_plans') is not null or to_regclass('public.resupply_plan_items') is not null
     or to_regclass('public.liferafts') is not null then
    v_bad := v_bad || ' tabel Rencana Bekal Ulang/Rakit Penolong masih ada;';
  end if;
  if to_regprocedure('private.guard_resupply_plan()') is not null or to_regprocedure('private.guard_resupply_plan_item()') is not null
     or to_regprocedure('private.prepare_liferaft()') is not null or to_regprocedure('private.can_manage_resupply(text)') is not null then
    v_bad := v_bad || ' fungsi Rencana Bekal Ulang/Rakit Penolong masih ada;';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('public', 'private') and p.prosrc ~ '\m(resupply_plans|resupply_plan_items|liferafts)\M') then
    v_bad := v_bad || ' ada fungsi yang masih merujuk tabel yang dihapus;';
  end if;
  for c in
    select n.nspname as sch, cl.relname as tbl, a.attname as col, a.atttypid = 'jsonb'::regtype as is_json
    from pg_attribute a
    join pg_class cl on cl.oid = a.attrelid
    join pg_namespace n on n.oid = cl.relnamespace
    where n.nspname in ('public', 'private') and cl.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
      and ((a.atttypid in ('text'::regtype, 'character varying'::regtype, 'bpchar'::regtype) and a.attname ilike '%nrp%')
           or a.atttypid = 'jsonb'::regtype)
  loop
    if c.is_json then
      execute format('select exists (select 1 from %I.%I where %I::text ~ %L)', c.sch, c.tbl, c.col, '"[A-Za-z0-9_]*nrp": "DEMO-[0-9]+"') into v_hit;
    else
      execute format('select exists (select 1 from %I.%I where %I ~ %L)', c.sch, c.tbl, c.col, '^DEMO-[0-9]+$') into v_hit;
    end if;
    if v_hit then
      v_bad := v_bad || format(' NRP "DEMO-" masih ada di %s.%s.%s;', c.sch, c.tbl, c.col);
    end if;
  end loop;
  if exists (select 1 from public.readiness_reports where is_seed and summary ~* 'rencana bekal ulang') then
    v_bad := v_bad || ' ringkasan contoh Laporan Kesiapan masih menyebut rencana bekal ulang;';
  end if;
  if v_bad <> '' then
    raise exception 'Pemeriksaan v216.sql gagal:%', v_bad;
  end if;
  -- Seed lama (sebelum 2.1.6) masih berisi NRP "DEMO-…": demo_reset() akan memulihkannya. Terapkan seed.sql 2.1.6.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'private' and p.proname ~ '^demo_seed' and p.prosrc ~ 'DEMO-[0-9]{5}') then
    raise warning 'Seed demo lama masih berisi NRP "DEMO-…": terapkan supabase/demo/seed.sql Versi 2.1.6 (per BAGIAN) agar public.demo_reset() memakai NRP tanpa "DEMO-".';
  end if;
end
$check$;

notify pgrst, 'reload schema';

-- Pemeriksaan cepat (opsional):
--   select tgname from pg_trigger where tgname = 'demo_lock_komandan_personnel';                -- 0 baris
--   select to_regclass('public.resupply_plans'), to_regclass('public.resupply_plan_items'), to_regclass('public.liferafts');  -- null
--   select count(*) from public.personnel where nrp ~ '^DEMO-[0-9]+$';                            -- 0
--   select full_name, rank_title, nrp from public.personnel where id = '6440d3a0-0001-4000-8000-000000000001';
--   select public.demo_ensure_v215();
