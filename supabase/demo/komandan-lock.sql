-- =====================================================================================
-- !!! DIGANTIKAN (SUPERSEDED) SEJAK VERSI 2.1.6 — JANGAN DIJALANKAN LAGI !!!
-- Keputusan pemilik (30 Nov 2026): baris personel Komandan di demo TIDAK dikunci lagi dan dapat diubah seperti baris
-- lain. supabase/demo/v216.sql menghapus trigger demo_lock_komandan_personnel dan fungsi
-- private.demo_lock_komandan_personnel(); UI (PersonnelEditor.tsx), proxy (/api/demo) dan mesin offline (demo/data.ts)
-- juga tidak lagi menguncinya. File ini disimpan hanya sebagai riwayat Versi 2.1.4. Bila terlanjur dijalankan,
-- jalankan supabase/demo/v216.sql lagi (idempoten) untuk melepas kunci.
-- =====================================================================================
-- ALNAV DMS 2.1.4 — KUNCI DATA KOMANDAN (data asli) DI DATABASE DEMO (web demo KABUZEN)
-- Target: HANYA proyek Supabase demo "ALNAV DMS" (rjuldxmnfljslehxzsom). JANGAN di produksi
-- (produksi tidak memerlukan kunci ini; di produksi Admin/Komandan tetap dapat mengubah semua personel).
-- Jalankan setelah schema.sql, functions.sql dan seed.sql (urutan di README.md). Dapat dijalankan ulang
-- (idempoten): create or replace function, create or replace trigger, revoke. Tidak ada perintah destruktif.
--
-- Isi:
--   * private.demo_lock_komandan_personnel() + trigger demo_lock_komandan_personnel
--     BEFORE UPDATE OR DELETE ON public.personnel FOR EACH ROW, hanya untuk baris Komandan
--     (id 6440d3a0-0001-4000-8000-000000000001 = uid(T.personnel, 1) di src/app/demo/dataset.ts).
--     Menolak dengan SQLSTATE 42501 'Data Komandan (asli) dikunci di demo dan tidak dapat diubah.'
--     — pesan yang sama dengan proxy /api/demo (route.ts) dan mesin offline (demo/data.ts), yang menolak lebih dulu.
--   * Pengecualian pemilik: perbaikan data Komandan dari SQL editor dilakukan dalam SATU transaksi yang lebih dulu
--     menjalankan  select set_config('alnav.demo_seed', 'on', true);  (berlaku sampai akhir transaksi itu saja).
--     Peran API tidak dapat menyalakan pengaturan ini (tidak ada RPC yang memanggil set_config).
--   * public.demo_reset() tetap berjalan: TRUNCATE tidak memicu trigger baris, dan private.demo_seed*(),
--     public.demo_ensure_today(), demo_invite_user/demo_manage_user hanya menyisipkan personel atau tidak menyentuh
--     tabel personel sama sekali (diperiksa terhadap functions.sql dan seed.sql 2.1.4), jadi tidak ada fungsi demo
--     yang perlu menyalakan flag. Bila kelak ada fungsi demo yang meng-UPDATE/DELETE personel (termasuk lewat
--     FK ON UPDATE/ON DELETE CASCADE dari departments/units), fungsi itu harus menyalakan flag di awal.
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
  if to_regprocedure('public.demo_reset()') is null or to_regprocedure('private.demo_user_id()') is null then
    raise exception 'STOP: public.demo_reset() tidak ada. Jalankan functions.sql demo lebih dulu (dan hanya di proyek demo).';
  end if;
  if to_regclass('public.personnel') is null then
    raise exception 'STOP: tabel public.personnel tidak ada. Jalankan schema.sql demo lebih dulu.';
  end if;
  if exists (select 1 from public.units where id <> '6440d3a0-0000-4000-8000-000000000644'::uuid) then
    raise exception 'STOP: tabel public.units berisi unit selain unit demo. Hentikan.';
  end if;
end
$guard$;

create or replace function private.demo_lock_komandan_personnel() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('alnav.demo_seed', true), '') = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  raise exception 'Data Komandan (asli) dikunci di demo dan tidak dapat diubah.' using errcode = '42501';
end;
$$;

create or replace trigger demo_lock_komandan_personnel
  before update or delete on public.personnel
  for each row when (old.id = '6440d3a0-0001-4000-8000-000000000001'::uuid)
  execute function private.demo_lock_komandan_personnel();

comment on function private.demo_lock_komandan_personnel() is
  'ALNAV DMS demo 2.1.4: tolak UPDATE/DELETE baris personel Komandan (data asli) kecuali alnav.demo_seed = on di transaksi pemilik.';

revoke all on function private.demo_lock_komandan_personnel() from public;
do $revoke$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on function private.demo_lock_komandan_personnel() from %I', r);
    end if;
  end loop;
end
$revoke$;
