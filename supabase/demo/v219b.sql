-- ALNAV DMS 2.1.9 — DATABASE DEMO SAJA (rjuldxmnfljslehxzsom). JANGAN dijalankan di produksi.
-- Pemilik (30 Nov 2026): "pada Archive tambahkan satu contoh doc fiktif yang sifatnya rahasia".
--   1. Dokumen contoh ke-8 (fiktif, sifat RAHASIA): "Nota Dinas: Rencana Latihan Pengamanan Pangkalan"
--      (ND/R-007/XI/2026, Departemen Operasi), berkas statis /demo-docs/nota-dinas-rencana-latihan-pengamanan-pangkalan.pdf
--      (dibuat gen-demo-docs.mjs; baris sama persis dengan blok ARSIP SEED di archive.sql dan dataset.ts).
--   2. size_bytes 7 dokumen contoh lama disamakan dengan PDF yang dibuat ulang (judul tanpa "(demo)", Versi 2.1.9).
-- Trigger archive_documents dimatikan sementara hanya untuk pembaruan ukuran (baris contoh), lalu dinyalakan.
-- Dapat dijalankan ulang. Dijalankan SESUDAH v219.sql.

do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null
     or to_regprocedure('public.ingest_vessel_gps(text,jsonb)') is not null then
    raise exception 'v219b.sql: database ini tampak seperti PRODUKSI — dibatalkan.';
  end if;
  if to_regclass('public.archive_documents') is null
     or not exists (select 1 from public.units where id = '6440d3a0-0000-4000-8000-000000000644') then
    raise exception 'v219b.sql: archive.sql/unit demo belum ada — dibatalkan.';
  end if;
end
$guard$;

insert into public.archive_documents (id, unit_id, title, category, doc_number, doc_date, department_code, classification, description, storage_path, file_name, mime_type, size_bytes, uploaded_by, uploaded_by_name, created_at, is_seed, expires_at) values
  ('6440d3a0-0014-4000-8000-000000000008', '6440d3a0-0000-4000-8000-000000000644', 'Nota Dinas: Rencana Latihan Pengamanan Pangkalan', 'nota_dinas', 'ND/R-007/XI/2026', '2026-11-24', 'OPS', 'rahasia', 'Contoh nota dinas dengan sifat Rahasia.', 'static:/demo-docs/nota-dinas-rencana-latihan-pengamanan-pangkalan.pdf', 'nota-dinas-rencana-latihan-pengamanan-pangkalan.pdf', 'application/pdf', 3264, '6440d3a0-0000-4000-8000-0000000000a1', 'KABUZEN', '2026-11-24T03:20:00.000Z', true, null)
on conflict do nothing;

do $sizes$
declare v_n bigint;
begin
  alter table public.archive_documents disable trigger user;
  update public.archive_documents d set size_bytes = v.sz
  from (values
      ('6440d3a0-0014-4000-8000-000000000001'::uuid, 3379),
      ('6440d3a0-0014-4000-8000-000000000002'::uuid, 3217),
      ('6440d3a0-0014-4000-8000-000000000003'::uuid, 3300),
      ('6440d3a0-0014-4000-8000-000000000004'::uuid, 3350),
      ('6440d3a0-0014-4000-8000-000000000005'::uuid, 3228),
      ('6440d3a0-0014-4000-8000-000000000006'::uuid, 3053),
      ('6440d3a0-0014-4000-8000-000000000007'::uuid, 3287)
  ) as v(id, sz)
  where d.id = v.id and d.is_seed and d.size_bytes is distinct from v.sz;
  get diagnostics v_n = row_count;
  alter table public.archive_documents enable trigger user;
  raise notice 'v219b.sql: ukuran % dokumen contoh disamakan.', v_n;
end
$sizes$;

do $check$
begin
  if not exists (select 1 from public.archive_documents where id = '6440d3a0-0014-4000-8000-000000000008'
                   and classification = 'rahasia' and is_seed and expires_at is null) then
    raise exception 'v219b.sql: dokumen contoh Rahasia tidak terpasang.';
  end if;
  if (select count(*) from public.archive_documents where is_seed) <> 8 then
    raise exception 'v219b.sql: jumlah dokumen contoh bukan 8.';
  end if;
  raise notice 'v219b.sql: selesai — 8 dokumen contoh (1 Terbatas, 1 Rahasia).';
end
$check$;
