-- ALNAV DMS 2.1.9 — DATABASE DEMO SAJA (rjuldxmnfljslehxzsom). JANGAN dijalankan di produksi.
-- Pemilik (30 Nov 2026): "Pengisian air tawar (demo) / KABUZEN · 30 Nov, 08.00 WIB — jangan di beri tanda demo dan
-- jangan oleh kabuzen, ganti dengan kepala departemen mesin".
--   1. Tanda demo dihapus dari teks data contoh: "(demo)", "(fiktif)", baris "(Perintah Malam contoh — demo)",
--      nomor lot "DEMO-LOT-…" → "LOT-…", nomor referensi "DEMO/…" → "…", nomor dokumen ".../2026-DEMO" → ".../2026",
--      berkas PHST "PHST-DEMO.docx" → "PHST-HARIAN.docx". Berlaku untuk semua kolom teks/jsonb tabel public/private,
--      KECUALI riwayat audit (public.audit_logs — riwayat tidak pernah diubah), public.demo_meta, kode unit
--      (units.code, dipakai penjaga) dan storage_path/file_name (berkas PDF contoh tetap di tempatnya).
--   2. Fungsi pengisi (demo_seed_*, demo_ensure_*, demo_reset_*, dll.) yang masih memuat tanda yang sama ditulis ulang
--      dengan aturan yang sama, sehingga reset/pengisian harian berikutnya juga tanpa tanda demo.
--   3. Pengumuman contoh "Pengisian air tawar" (id …0018-…-000000000003) dibuat oleh Kepala Departemen Mesin
--      (Letda Laut (T) Rizky Hidayat, akun …a4), bukan KABUZEN — di baris yang ada dan di fungsi pengisinya.
-- Trigger tabel yang disentuh dimatikan sementara di blok yang sama (tidak ada audit/updated_at baru), lalu dinyalakan.
-- Diakhiri pemeriksaan: galat (seluruh berkas dibatalkan) bila masih ada tanda demo di luar pengecualian.
-- Sama dengan aturan berkas repo tools/demo-unmark/rules.py (src/app/demo/dataset.ts, seed.sql, v215–v217, archive.sql).
-- Dapat dijalankan ulang.

do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null
     or to_regprocedure('public.ingest_vessel_gps(text,jsonb)') is not null
     or to_regprocedure('public.admin_set_profile_role(uuid,text)') is not null then
    raise exception 'v219.sql: database ini tampak seperti PRODUKSI — dibatalkan.';
  end if;
  if not exists (select 1 from public.units where id = '6440d3a0-0000-4000-8000-000000000644')
     or exists (select 1 from public.units where id <> '6440d3a0-0000-4000-8000-000000000644') then
    raise exception 'v219.sql: unit demo tidak ditemukan atau ada unit lain — dibatalkan.';
  end if;
  if not exists (select 1 from public.profiles where id = '6440d3a0-0000-4000-8000-0000000000a4') then
    raise exception 'v219.sql: akun Kepala Departemen Mesin demo (…a4) tidak ditemukan — dibatalkan.';
  end if;
end
$guard$;

-- Aturan pembersihan (sama dengan tools/demo-unmark/rules.py). Berlaku untuk nilai data dan untuk sumber fungsi.
create or replace function private.demo_unmark(p text) returns text
language sql immutable set search_path = '' as $f$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    p,
    '\\n''\n\s*\|\| ''\(Perintah Malam contoh — demo\)''', '''', 'g'),   -- sumber fungsi: baris penutup Perintah Malam
    E'\\n\\(Perintah Malam contoh — demo\\)', '', 'g'),                  -- data: baris penutup Perintah Malam
    ' ?\((demo|DEMO)\)', '', 'g'),
    ' ?\(fiktif\)', '', 'g'),
    'DEMO-LOT-', 'LOT-', 'g'),
    '(^|["''])DEMO/', '\1', 'g'),
    'PHST-DEMO\.docx', 'PHST-HARIAN.docx', 'g'),
    '(/[0-9]{4})-DEMO\y', '\1', 'g')
$f$;
revoke all on function private.demo_unmark(text) from public, anon, authenticated;

-- Kolom yang dikecualikan.
create or replace function private.demo_unmark_skip(p_schema text, p_table text, p_col text) returns boolean
language sql immutable set search_path = '' as $f$
  select (p_schema = 'public' and p_table in ('audit_logs', 'demo_meta'))
      or (p_schema = 'public' and p_table = 'units' and p_col = 'code')
      or p_col in ('storage_path', 'file_name')
$f$;
revoke all on function private.demo_unmark_skip(text, text, text) from public, anon, authenticated;

-- 1. Baris data
do $rows$
declare
  t record;
  c record;
  v_sets text[];
  v_where text[];
  v_n bigint;
  v_total bigint := 0;
  v_pat constant text := '\((demo|DEMO|fiktif)\)|Perintah Malam contoh — demo|DEMO-LOT-|(^|["''])DEMO/|PHST-DEMO\.docx|/[0-9]{4}-DEMO';
begin
  for t in
    select distinct c2.table_schema, c2.table_name
    from information_schema.columns c2
    join information_schema.tables t2 on t2.table_schema = c2.table_schema and t2.table_name = c2.table_name and t2.table_type = 'BASE TABLE'
    where c2.table_schema in ('public', 'private') and c2.data_type in ('text', 'character varying', 'jsonb')
    order by 1, 2
  loop
    v_sets := '{}'; v_where := '{}';
    for c in
      select column_name, data_type from information_schema.columns
      where table_schema = t.table_schema and table_name = t.table_name and data_type in ('text', 'character varying', 'jsonb')
        and not private.demo_unmark_skip(t.table_schema, t.table_name, column_name)
      order by ordinal_position
    loop
      execute format('select count(*) from %I.%I where %I::text ~ %L', t.table_schema, t.table_name, c.column_name, v_pat) into v_n;
      if v_n > 0 then
        v_sets := v_sets || case when c.data_type = 'jsonb'
          then format('%1$I = case when %1$I::text ~ %2$L then private.demo_unmark(%1$I::text)::jsonb else %1$I end', c.column_name, v_pat)
          else format('%1$I = case when %1$I ~ %2$L then private.demo_unmark(%1$I) else %1$I end', c.column_name, v_pat) end;
        v_where := v_where || format('%I::text ~ %L', c.column_name, v_pat);
      end if;
    end loop;
    if array_length(v_sets, 1) > 0 then
      execute format('alter table %I.%I disable trigger user', t.table_schema, t.table_name);
      execute format('update %I.%I set %s where %s', t.table_schema, t.table_name, array_to_string(v_sets, ', '), array_to_string(v_where, ' or '));
      get diagnostics v_n = row_count;
      v_total := v_total + v_n;
      execute format('alter table %I.%I enable trigger user', t.table_schema, t.table_name);
      raise notice 'v219.sql: %.% — % baris dibersihkan', t.table_schema, t.table_name, v_n;
    end if;
  end loop;
  raise notice 'v219.sql: total % baris dibersihkan dari tanda demo.', v_total;
end
$rows$;

-- 3a. Pengumuman "Pengisian air tawar" → Kepala Departemen Mesin (baris yang ada)
do $notice$
declare v_n bigint;
begin
  if to_regclass('public.crew_notices') is null then return; end if;
  alter table public.crew_notices disable trigger user;
  update public.crew_notices
     set posted_by = '6440d3a0-0000-4000-8000-0000000000a4',
         posted_by_name = private.demo_v215_name('6440d3a0-0000-4000-8000-0000000000a4')
   where id = '6440d3a0-0018-4000-8000-000000000003' and posted_by is distinct from '6440d3a0-0000-4000-8000-0000000000a4';
  get diagnostics v_n = row_count;
  alter table public.crew_notices enable trigger user;
  raise notice 'v219.sql: pengumuman air tawar dipindah ke Kepala Departemen Mesin (% baris).', v_n;
end
$notice$;

-- 2 + 3b. Fungsi pengisi
do $fn$
declare
  f record;
  v_def text;
  v_new text;
  v_n int := 0;
begin
  for f in
    select p.oid, n.nspname, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prokind = 'f'
      and p.proname not in ('demo_unmark', 'demo_unmark_skip')
      and (p.prosrc ~ '\((demo|DEMO|fiktif)\)|Perintah Malam contoh — demo|DEMO-LOT-|''DEMO/|PHST-DEMO\.docx|/[0-9]{4}-DEMO'
           or p.prosrc like '%''08:00'', v_kab, ''biasa'', ''Pengisian air tawar%')
  loop
    v_def := pg_get_functiondef(f.oid);
    v_new := replace(private.demo_unmark(v_def),
      '''08:00'', v_kab, ''biasa'', ''Pengisian air tawar', '''08:00'', v_rizky, ''biasa'', ''Pengisian air tawar');
    if v_new <> v_def then
      execute v_new;
      v_n := v_n + 1;
      raise notice 'v219.sql: fungsi %.% ditulis ulang tanpa tanda demo', f.nspname, f.proname;
    end if;
  end loop;
  raise notice 'v219.sql: % fungsi ditulis ulang.', v_n;
end
$fn$;

-- Pemeriksaan akhir
do $check$
declare
  t record;
  v_n bigint;
  v_left text := '';
  v_pat constant text := '\((demo|DEMO|fiktif)\)|Perintah Malam contoh — demo|DEMO-LOT-|(^|["''])DEMO/|PHST-DEMO\.docx|/[0-9]{4}-DEMO';
begin
  for t in
    select c.table_schema, c.table_name, c.column_name
    from information_schema.columns c
    join information_schema.tables t2 on t2.table_schema = c.table_schema and t2.table_name = c.table_name and t2.table_type = 'BASE TABLE'
    where c.table_schema in ('public', 'private') and c.data_type in ('text', 'character varying', 'jsonb')
      and not private.demo_unmark_skip(c.table_schema, c.table_name, c.column_name)
  loop
    execute format('select count(*) from %I.%I where %I::text ~ %L', t.table_schema, t.table_name, t.column_name, v_pat) into v_n;
    if v_n > 0 then v_left := v_left || format(' %s.%s.%s=%s', t.table_schema, t.table_name, t.column_name, v_n); end if;
  end loop;
  select v_left || coalesce(string_agg(' fungsi ' || n.nspname || '.' || p.proname, ''), '') into v_left
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prokind = 'f' and p.proname not in ('demo_unmark', 'demo_unmark_skip')
    and p.prosrc ~ '\((demo|DEMO|fiktif)\)|''DEMO/|DEMO-LOT-|PHST-DEMO\.docx|/[0-9]{4}-DEMO';
  if v_left <> '' then raise exception 'v219.sql: masih ada tanda demo:%', v_left; end if;
  if to_regclass('public.crew_notices') is not null and exists (
       select 1 from public.crew_notices where id = '6440d3a0-0018-4000-8000-000000000003'
         and posted_by <> '6440d3a0-0000-4000-8000-0000000000a4') then
    raise exception 'v219.sql: pengumuman air tawar belum milik Kepala Departemen Mesin.';
  end if;
  raise notice 'v219.sql: selesai — tidak ada tanda demo tersisa (riwayat audit tidak diubah).';
end
$check$;
