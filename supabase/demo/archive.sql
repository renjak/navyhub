-- =====================================================================================
-- ALNAV DMS 2.1.4 — PUSAT ARSIP (dokumen kapal) UNTUK DATABASE DEMO (web demo KABUZEN)
-- Target: HANYA proyek Supabase demo "ALNAV DMS" (rjuldxmnfljslehxzsom). JANGAN di produksi.
-- Jalankan setelah schema.sql, functions.sql dan seed.sql. Dapat dijalankan ulang (idempoten):
-- create table/index if not exists, create or replace function/trigger, insert ... on conflict.
-- Tidak ada perintah destruktif di tingkat atas.
--
-- Isi:
--   * public.archive_documents: kolom sama dengan produksi (20261130090000_archive_documents.sql)
--     + is_seed (dokumen contoh, tidak dapat dihapus) + expires_at (unggahan pengunjung, 24 jam).
--     Sengaja TANPA foreign key ke units/profiles: public.demo_reset() men-TRUNCATE units dan profiles
--     tanpa CASCADE, dan foreign key dari tabel ini akan menggagalkan reset. Gantinya: CHECK unit demo
--     dan trigger yang mengisi uploaded_by = KABUZEN.
--   * RLS aktif tanpa policy; hak hanya service_role (select, insert, delete; tanpa update), seperti
--     tabel demo lain. Semua akses lewat proxy server /api/demo.
--   * Trigger: siapkan baris (unit demo, KABUZEN, path, file harus sudah ada di Storage, ukuran dan
--     MIME diambil dari Storage, kedaluwarsa 24 jam), tolak hapus dokumen contoh lewat API, batas
--     300 baris pengunjung, jejak audit (private.write_audit_log dari functions.sql).
--   * Bucket privat 'arsip-kapal' (4 MB, hanya PDF/Word/Excel/JPG/PNG). Tanpa policy storage.objects
--     untuk anon/authenticated: hanya service_role (proxy) yang dapat mengakses.
--   * public.demo_archive_usage()            → {files, bytes} isi bucket (batas global proxy).
--   * public.demo_archive_expired(p_limit)   → path unggahan kedaluwarsa + objek yatim > 24 jam
--                                              (pembersihan oportunistik oleh proxy).
--   * Seed 7 dokumen contoh fiktif (file statis src/public/demo-docs/*.pdf).
-- =====================================================================================

do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null or to_regproc('public.ingest_vessel_gps') is not null
     or to_regproc('public.admin_set_profile_role') is not null then
    raise exception 'STOP: database ini tampak seperti PRODUKSI ALNAV DMS.';
  end if;
  if to_regclass('public.demo_meta') is null then
    raise exception 'STOP: public.demo_meta tidak ada. Jalankan schema.sql demo lebih dulu (dan hanya di proyek demo).';
  end if;
  if to_regprocedure('private.write_audit_log()') is null or to_regprocedure('private.demo_user_id()') is null then
    raise exception 'STOP: jalankan functions.sql demo lebih dulu.';
  end if;
  if exists (select 1 from public.units where id <> '6440d3a0-0000-4000-8000-000000000644'::uuid) then
    raise exception 'STOP: tabel public.units berisi unit selain unit demo. Hentikan.';
  end if;
end
$guard$;

-- ===================== tabel =====================
create table if not exists public.archive_documents (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null check (unit_id = '6440d3a0-0000-4000-8000-000000000644'::uuid),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  category text not null check (category in ('surat_masuk', 'surat_keluar', 'nota_dinas', 'surat_perintah',
    'telegram', 'laporan_kerusakan', 'surat_pengajuan', 'laporan', 'phst_logbook', 'lain_lain')),
  doc_number text check (char_length(doc_number) <= 100),
  doc_date date,
  department_code text check (department_code in ('OPS', 'SIN', 'EKA', 'LOG')),
  classification text not null default 'biasa' check (classification in ('biasa', 'terbatas', 'rahasia')),
  description text check (char_length(description) <= 2000),
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 255),
  mime_type text check (char_length(mime_type) <= 255),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 52428800),
  uploaded_by uuid not null,
  uploaded_by_name text,
  created_at timestamptz not null default now(),
  -- khusus demo
  is_seed boolean not null default false,
  expires_at timestamptz,
  constraint archive_documents_demo_path check (
    storage_path ~ '^static:/demo-docs/[a-z0-9][a-z0-9-]{0,80}\.pdf$'
    or storage_path ~* '^6440d3a0-0000-4000-8000-000000000644/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z0-9][a-z0-9._-]{0,119}$'),
  constraint archive_documents_demo_seed_static check (is_seed = starts_with(storage_path, 'static:')),
  constraint archive_documents_demo_visitor_expiry check (is_seed or expires_at is not null),
  constraint archive_documents_demo_visitor_size check (is_seed or size_bytes <= 4194304),
  constraint archive_documents_demo_visitor_mime check (is_seed or mime_type in ('application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'image/jpeg', 'image/png'))
);

comment on table public.archive_documents is
  'DEMO Pusat Arsip: dokumen contoh (is_seed, file statis /demo-docs) dan unggahan pengunjung (bucket arsip-kapal, kedaluwarsa 24 jam). Data fiktif.';

create index if not exists archive_documents_unit_created_idx on public.archive_documents (unit_id, created_at desc);
create index if not exists archive_documents_unit_category_idx on public.archive_documents (unit_id, category);
create index if not exists archive_documents_uploaded_by_idx on public.archive_documents (uploaded_by);
create index if not exists archive_documents_demo_expiry_idx on public.archive_documents (expires_at) where not is_seed;

alter table public.archive_documents enable row level security;
revoke all on table public.archive_documents from public, anon, authenticated, service_role;
grant select, insert, delete on table public.archive_documents to service_role;

-- ===================== trigger =====================
/* BEFORE INSERT. Dari API (service_role lewat proxy; request.jwt.claims terisi) baris selalu unggahan
   pengunjung: is_seed = false, unit demo, uploaded_by = KABUZEN, path '<unit>/<uuid>/<nama>', objek
   harus sudah ada di bucket arsip-kapal (ukuran dan MIME diambil dari Storage), kedaluwarsa 24 jam.
   Dari SQL editor (pemilik) baris contoh boleh is_seed = true (file statis, tanpa kedaluwarsa). */
create or replace function private.demo_prepare_archive_document() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_api boolean := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '';
  v_obj record;
  v_actor public.profiles;
begin
  if v_api then new.is_seed := false; end if;
  new.unit_id := coalesce(new.unit_id, private.demo_unit_id());
  if new.unit_id is distinct from private.demo_unit_id() then
    raise exception 'Dokumen arsip hanya dapat disimpan pada unit demo.' using errcode = '42501';
  end if;
  new.title := btrim(coalesce(new.title, ''));
  if char_length(new.title) not between 1 and 200 then
    raise exception 'Judul dokumen wajib diisi (maks. 200 karakter).' using errcode = '23514';
  end if;
  new.doc_number := nullif(btrim(new.doc_number), '');
  new.description := nullif(btrim(new.description), '');
  new.department_code := nullif(upper(btrim(new.department_code)), '');
  new.classification := coalesce(nullif(btrim(new.classification), ''), 'biasa');
  new.file_name := btrim(new.file_name);
  new.created_at := case when new.is_seed then coalesce(new.created_at, now()) else now() end;

  if new.is_seed then
    new.expires_at := null;
    new.uploaded_by := coalesce(new.uploaded_by, private.demo_user_id());
    return new;
  end if;

  new.uploaded_by := private.demo_user_id();
  if new.storage_path is null or not (new.storage_path ~* ('^' || private.demo_unit_id()::text
       || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[a-z0-9][a-z0-9._-]{0,119}$'))
     or new.storage_path like '%..%' then
    raise exception 'Lokasi file arsip tidak valid.' using errcode = '22023';
  end if;
  select o.metadata into v_obj from storage.objects o where o.bucket_id = 'arsip-kapal' and o.name = new.storage_path;
  if not found then
    raise exception 'File belum terunggah; unggah file sebelum menyimpan dokumen.' using errcode = '23503';
  end if;
  new.size_bytes := coalesce(nullif(v_obj.metadata->>'size', '')::bigint, new.size_bytes);
  new.mime_type := coalesce(nullif(lower(split_part(v_obj.metadata->>'mimetype', ';', 1)), ''), new.mime_type);
  select * into v_actor from public.profiles p where p.id = new.uploaded_by;
  new.uploaded_by_name := coalesce(nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), ''), 'KABUZEN');
  new.expires_at := now() + interval '24 hours';
  return new;
end;
$$;

/* BEFORE DELETE: dokumen contoh tidak dapat dihapus lewat API (pemilik di SQL editor tetap bisa). */
create or replace function private.demo_guard_archive_seed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.is_seed and coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '' then
    raise exception 'Dokumen contoh tidak dapat dihapus di demo.' using errcode = '42501';
  end if;
  return old;
end;
$$;

/* AFTER INSERT (per pernyataan): paling banyak 300 dokumen unggahan pengunjung. */
create or replace function private.demo_archive_cap() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_count bigint;
begin
  select count(*) into v_count from public.archive_documents where not is_seed;
  if v_count > 300 then
    raise exception 'Kapasitas arsip demo sedang penuh. Coba lagi setelah unggahan lama terhapus otomatis (24 jam).' using errcode = 'P0001';
  end if;
  return null;
end;
$$;

create or replace trigger demo_prepare_archive_document before insert on public.archive_documents
  for each row execute function private.demo_prepare_archive_document();
create or replace trigger demo_guard_archive_seed before delete on public.archive_documents
  for each row execute function private.demo_guard_archive_seed();
create or replace trigger demo_archive_cap after insert on public.archive_documents
  for each statement execute function private.demo_archive_cap();
create or replace trigger audit_archive_documents after insert or delete on public.archive_documents
  for each row execute function private.write_audit_log();

-- ===================== bucket privat arsip-kapal =====================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('arsip-kapal', 'arsip-kapal', false, 4194304, array[
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ===================== RPC untuk proxy (service_role) =====================
create or replace function public.demo_archive_usage() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'files', count(*),
    'bytes', coalesce(sum(nullif(o.metadata->>'size', '')::bigint), 0))
  from storage.objects o
  where o.bucket_id = 'arsip-kapal'
$$;

/* Unggahan pengunjung yang sudah kedaluwarsa (has_row = true) dan objek bucket tanpa baris arsip yang
   lebih tua dari 24 jam (has_row = false; mis. unggahan yang barisnya gagal disimpan atau file yang
   gagal dihapus setelah barisnya dihapus). Proxy menghapus objek Storage lebih dulu, lalu barisnya. */
create or replace function public.demo_archive_expired(p_limit integer default 50)
returns table (storage_path text, has_row boolean)
language sql stable security definer set search_path = '' as $$
  (select d.storage_path, true
     from public.archive_documents d
    where not d.is_seed and d.expires_at <= now()
    order by d.expires_at
    limit least(greatest(coalesce(p_limit, 50), 1), 200))
  union all
  (select o.name, false
     from storage.objects o
    where o.bucket_id = 'arsip-kapal'
      and o.created_at <= now() - interval '24 hours'
      and not exists (select 1 from public.archive_documents d where d.storage_path = o.name)
    order by o.created_at
    limit least(greatest(coalesce(p_limit, 50), 1), 200))
$$;

revoke all on function private.demo_prepare_archive_document() from public, anon, authenticated, service_role;
revoke all on function private.demo_guard_archive_seed() from public, anon, authenticated, service_role;
revoke all on function private.demo_archive_cap() from public, anon, authenticated, service_role;
revoke all on function public.demo_archive_usage() from public, anon, authenticated;
revoke all on function public.demo_archive_expired(integer) from public, anon, authenticated;
grant execute on function public.demo_archive_usage() to service_role;
grant execute on function public.demo_archive_expired(integer) to service_role;

-- ===================== seed dokumen contoh (fiktif) =====================
-- >>> ARSIP SEED (dibuat otomatis oleh supabase/demo/gen-demo-docs.mjs; jangan diedit manual)
insert into public.archive_documents (id, unit_id, title, category, doc_number, doc_date, department_code, classification, description, storage_path, file_name, mime_type, size_bytes, uploaded_by, uploaded_by_name, created_at, is_seed, expires_at) values
  ('6440d3a0-0014-4000-8000-000000000001', '6440d3a0-0000-4000-8000-000000000644', 'Surat Masuk: Pemberitahuan Jadwal Docking Tahunan', 'surat_masuk', 'SM/031/XI/2026', '2026-11-03', null, 'biasa', 'Contoh surat masuk dari fasilitas pemeliharaan.', 'static:/demo-docs/surat-masuk-jadwal-docking-demo.pdf', 'surat-masuk-jadwal-docking-demo.pdf', 'application/pdf', 3379, '6440d3a0-0000-4000-8000-0000000000a1', 'KABUZEN', '2026-11-03T02:12:00.000Z', true, null),
  ('6440d3a0-0014-4000-8000-000000000002', '6440d3a0-0000-4000-8000-000000000644', 'Surat Keluar: Permintaan Dukungan Air Tawar', 'surat_keluar', 'SK/112/XI/2026', '2026-11-07', 'LOG', 'biasa', 'Contoh surat keluar Departemen Logistik.', 'static:/demo-docs/surat-keluar-dukungan-air-tawar-demo.pdf', 'surat-keluar-dukungan-air-tawar-demo.pdf', 'application/pdf', 3217, '6440d3a0-0000-4000-8000-0000000000a1', 'KABUZEN', '2026-11-07T03:05:00.000Z', true, null),
  ('6440d3a0-0014-4000-8000-000000000003', '6440d3a0-0000-4000-8000-000000000644', 'Nota Dinas: Pelaksanaan Latihan Peran Kebakaran', 'nota_dinas', 'ND/045/XI/2026', '2026-11-10', 'OPS', 'biasa', 'Contoh nota dinas Departemen Operasi.', 'static:/demo-docs/nota-dinas-latihan-peran-kebakaran-demo.pdf', 'nota-dinas-latihan-peran-kebakaran-demo.pdf', 'application/pdf', 3300, '6440d3a0-0000-4000-8000-0000000000a1', 'KABUZEN', '2026-11-10T01:40:00.000Z', true, null),
  ('6440d3a0-0014-4000-8000-000000000004', '6440d3a0-0000-4000-8000-000000000644', 'Laporan Kerusakan: Pompa Pendingin Mesin Induk Kanan', 'laporan_kerusakan', 'LK/019/XI/2026', '2026-11-14', 'SIN', 'biasa', 'Contoh laporan kerusakan Departemen Mesin.', 'static:/demo-docs/laporan-kerusakan-pompa-pendingin-demo.pdf', 'laporan-kerusakan-pompa-pendingin-demo.pdf', 'application/pdf', 3350, '6440d3a0-0000-4000-8000-0000000000a1', 'KABUZEN', '2026-11-14T07:25:00.000Z', true, null),
  ('6440d3a0-0014-4000-8000-000000000005', '6440d3a0-0000-4000-8000-000000000644', 'Surat Pengajuan: Suku Cadang Radio VHF', 'surat_pengajuan', 'SP/027/XI/2026', '2026-11-18', 'EKA', 'biasa', 'Contoh surat pengajuan Departemen Elektronika.', 'static:/demo-docs/surat-pengajuan-suku-cadang-radio-demo.pdf', 'surat-pengajuan-suku-cadang-radio-demo.pdf', 'application/pdf', 3228, '6440d3a0-0000-4000-8000-0000000000a1', 'KABUZEN', '2026-11-18T04:10:00.000Z', true, null),
  ('6440d3a0-0014-4000-8000-000000000006', '6440d3a0-0000-4000-8000-000000000644', 'Telegram: Perubahan Jadwal Patroli', 'telegram', 'TG/0088/XI/2026', '2026-11-21', 'OPS', 'terbatas', 'Contoh telegram dengan sifat Terbatas.', 'static:/demo-docs/telegram-perubahan-jadwal-patroli-demo.pdf', 'telegram-perubahan-jadwal-patroli-demo.pdf', 'application/pdf', 3053, '6440d3a0-0000-4000-8000-0000000000a1', 'KABUZEN', '2026-11-21T09:45:00.000Z', true, null),
  ('6440d3a0-0014-4000-8000-000000000007', '6440d3a0-0000-4000-8000-000000000644', 'Laporan Bulanan Logistik Oktober 2026', 'laporan', 'LAP/010/XI/2026', '2026-11-02', 'LOG', 'biasa', 'Contoh laporan bulanan Departemen Logistik.', 'static:/demo-docs/laporan-bulanan-logistik-demo.pdf', 'laporan-bulanan-logistik-demo.pdf', 'application/pdf', 3287, '6440d3a0-0000-4000-8000-0000000000a1', 'KABUZEN', '2026-11-02T06:30:00.000Z', true, null),
  ('6440d3a0-0014-4000-8000-000000000008', '6440d3a0-0000-4000-8000-000000000644', 'Nota Dinas: Rencana Latihan Pengamanan Pangkalan', 'nota_dinas', 'ND/R-007/XI/2026', '2026-11-24', 'OPS', 'rahasia', 'Contoh nota dinas dengan sifat Rahasia.', 'static:/demo-docs/nota-dinas-rencana-latihan-pengamanan-pangkalan.pdf', 'nota-dinas-rencana-latihan-pengamanan-pangkalan.pdf', 'application/pdf', 3264, '6440d3a0-0000-4000-8000-0000000000a1', 'KABUZEN', '2026-11-24T03:20:00.000Z', true, null)
on conflict do nothing;
-- <<< ARSIP SEED

-- Pemeriksaan cepat (opsional):
--   select category, title, size_bytes, is_seed from public.archive_documents order by doc_date desc;
--   select public.demo_archive_usage();
--   select * from public.demo_archive_expired(10);
