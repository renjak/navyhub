-- =====================================================================================
-- ALNAV DMS 2.1.8 — UBAH NAMA AKUN DAN PANGKAT UNTUK DATABASE DEMO (web demo KABUZEN)
-- Target: HANYA proyek Supabase demo "ALNAV DMS" (rjuldxmnfljslehxzsom). JANGAN di produksi.
-- Jalankan setelah schema.sql → functions.sql → seed.sql → archive.sql → v215.sql → v216.sql → v217.sql (urutan di
-- README.md). File ini hanya bergantung pada functions.sql + seed.sql (tabel profiles/audit_logs, helper demo, akun
-- KABUZEN), jadi menjalankan ulang v215.sql–v217.sql tidak mengharuskan file ini dijalankan lagi; bila functions.sql
-- dijalankan ulang, jalankan file ini lagi (functions.sql mencabut hak eksekusi semua fungsi public dari peran API lalu
-- hanya memberikan kembali fungsi miliknya). Dapat dijalankan ulang (idempoten): hanya create or replace function,
-- revoke/grant, uji mandiri di dalam subtransaksi yang selalu dibatalkan. Tidak ada perintah destruktif, tidak ada
-- data yang diubah.
--
-- Keputusan pemilik (30 Nov 2026, Versi 2.1.8): "Di web maupun di aplikasi, nama akun dan pangkat dapat di edit oleh
-- admin, kalau di web oleh user yang aktif pakai web nya". Di web demo pengguna aktif adalah KABUZEN (admin di data
-- demo), jadi RPC yang sama dengan produksi berlaku di sini; ubahannya data demo bersama (seperti ubahan demo lain;
-- public.demo_reset() mengembalikan nama/pangkat dari seed). Juga dari pemilik: hanya Admin yang pernah diminta lokasi
-- GPS — file ini tidak berhubungan dengan lokasi.
--
-- public.admin_update_account_identity(p_profile_id uuid, p_full_name text, p_rank_title text) returns void
--   Tanda tangan, urutan pemeriksaan, normalisasi, SQLSTATE dan pesan SAMA dengan migrasi produksi
--   supabase/migrations/20261130160000_v218_account_identity.sql:
--     42501 Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.   (pemanggil bukan Admin aktif dengan unit)
--     P0002 Akun tidak ditemukan di satuan ini.                            (akun tujuan tidak ada / unit lain / null)
--     22023 Nama akun wajib diisi (2–120 karakter).                        (setelah spasi dirapikan)
--     22023 Pangkat maksimal 60 karakter.                                  (setelah dirapikan; kosong → null)
--   Admin boleh mengubah akunnya SENDIRI dan akun mana pun di unitnya (aktif/nonaktif, peran apa pun). Hanya
--   full_name, rank_title dan updated_at yang berubah; satu baris audit_logs (action 'admin_update_account_identity',
--   table_name 'profiles', old_data/new_data {full_name, rank_title}).
--   Perbedaan demo (pola sama dengan admin_update_account di functions.sql): pelaku = private.demo_user_id()
--   (auth.uid() atau KABUZEN bila kosong, yaitu panggilan service_role dari proxy /api/demo); hak eksekusi HANYA
--   service_role (bukan anon/authenticated/PUBLIC). Proxy hanya meneruskan POST dengan tepat tiga argumen
--   (p_profile_id uuid|null, p_full_name teks|null, p_rank_title teks|null); mesin offline (?demo=local) meniru aturan
--   yang sama (src/app/demo/dataset.ts: DEMO_ACCOUNT_IDENTITY_*).
-- Pemeriksaan akhir (raise exception bila gagal): fungsi ada, SECURITY DEFINER, search_path kosong, hak eksekusi tepat,
-- dan uji mandiri (normalisasi, audit, galat 22023/P0002) di subtransaksi yang dibatalkan — tidak ada sisa data.
-- Rollback: drop function if exists public.admin_update_account_identity(uuid, text, text);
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
     or to_regprocedure('private.demo_unit_id()') is null
     or to_regprocedure('public.admin_update_account(uuid,text,text,boolean,text[],boolean)') is null
     or to_regclass('public.profiles') is null or to_regclass('public.audit_logs') is null then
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

-- =================================================================================== fungsi
/* Varian demo: aturan dan pesan sama dengan produksi; pelaku = private.demo_user_id() (KABUZEN bila auth.uid() kosong). */
create or replace function public.admin_update_account_identity(p_profile_id uuid, p_full_name text, p_rank_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles;
  target public.profiles;
  v_name text := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  v_rank text := nullif(btrim(regexp_replace(coalesce(p_rank_title, ''), '\s+', ' ', 'g')), '');
begin
  select * into actor from public.profiles where id = private.demo_user_id();
  if actor.id is null or not actor.is_active or actor.role::text <> 'admin' or actor.unit_id is null then
    raise exception 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.' using errcode = '42501';
  end if;
  select * into target from public.profiles where id = p_profile_id for update;
  if target.id is null or target.unit_id is distinct from actor.unit_id then
    raise exception 'Akun tidak ditemukan di satuan ini.' using errcode = 'P0002';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Nama akun wajib diisi (2–120 karakter).' using errcode = '22023';
  end if;
  if char_length(v_rank) > 60 then
    raise exception 'Pangkat maksimal 60 karakter.' using errcode = '22023';
  end if;

  update public.profiles set
    full_name = v_name,
    rank_title = v_rank,
    updated_at = now()
  where id = target.id;

  insert into public.audit_logs (unit_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (actor.unit_id, actor.id, 'admin_update_account_identity', 'profiles', target.id::text,
    jsonb_build_object('full_name', target.full_name, 'rank_title', target.rank_title),
    (select jsonb_build_object('full_name', p.full_name, 'rank_title', p.rank_title) from public.profiles p where p.id = target.id));
end;
$$;

comment on function public.admin_update_account_identity(uuid, text, text) is
  'DEMO ALNAV DMS 2.1.8: Admin aktif (di demo: KABUZEN) mengubah full_name dan rank_title akun di unitnya (termasuk '
  'akun sendiri). Spasi dirapikan, nama 2..120, pangkat <= 60 (kosong -> null), audit. Kolom hak akses tidak berubah. '
  'Sama dengan migrasi produksi 20261130160000_v218_account_identity.sql; pelaku = private.demo_user_id().';

revoke all on function public.admin_update_account_identity(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_update_account_identity(uuid, text, text) to service_role;

-- =================================================================================== pemeriksaan akhir
do $check$
declare
  v_bad text := '';
  v_fn constant regprocedure := to_regprocedure('public.admin_update_account_identity(uuid,text,text)');
begin
  if v_fn is null then
    raise exception 'Pemeriksaan v218.sql gagal: fungsi public.admin_update_account_identity(uuid,text,text) tidak ada.';
  end if;
  if not (select p.prosecdef and p.proconfig = array['search_path=""'] and p.prorettype = 'void'::regtype from pg_proc p where p.oid = v_fn) then
    v_bad := v_bad || ' fungsi harus SECURITY DEFINER, search_path kosong, returns void;';
  end if;
  if not has_function_privilege('service_role', v_fn, 'execute')
     or has_function_privilege('anon', v_fn, 'execute')
     or has_function_privilege('authenticated', v_fn, 'execute')
     or exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = v_fn and a.grantee = 0) then
    v_bad := v_bad || ' hak eksekusi harus hanya service_role;';
  end if;
  if not exists (select 1 from public.profiles where id = '6440d3a0-0000-4000-8000-0000000000a1'::uuid
                 and role::text = 'admin' and is_active and unit_id = '6440d3a0-0000-4000-8000-000000000644'::uuid) then
    v_bad := v_bad || ' akun KABUZEN harus admin aktif unit demo;';
  end if;
  if v_bad <> '' then
    raise exception 'Pemeriksaan v218.sql gagal:%', v_bad;
  end if;
end
$check$;

-- Uji mandiri (subtransaksi yang SELALU dibatalkan: tidak ada nama, pangkat atau baris audit yang tersisa).
-- Hanya spasi ASCII: spasi Unicode (mis. U+00A0) mengikuti locale database (produksi en_US.UTF-8: ikut dirapikan;
-- C.UTF-8: tidak), jadi tidak dipakai di uji mandiri.
do $selftest$
declare
  v_kab constant uuid := '6440d3a0-0000-4000-8000-0000000000a1';
  v_msg text := '';
  v_n bigint;
begin
  begin
    select count(*) into v_n from public.audit_logs where action = 'admin_update_account_identity';
    perform public.admin_update_account_identity(v_kab, E'  Uji \t  Nama\r\n Demo \n', E'  \t ');
    if not exists (select 1 from public.profiles where id = v_kab and full_name = 'Uji Nama Demo' and rank_title is null
                   and role::text = 'admin' and is_active) then
      v_msg := v_msg || ' normalisasi/kolom hak akses;';
    end if;
    if (select count(*) from public.audit_logs where action = 'admin_update_account_identity') <> v_n + 1
       or not exists (select 1 from public.audit_logs where action = 'admin_update_account_identity' and record_id = v_kab::text
                      and actor_id = v_kab and table_name = 'profiles' and new_data = jsonb_build_object('full_name', 'Uji Nama Demo', 'rank_title', null)) then
      v_msg := v_msg || ' audit;';
    end if;
    begin
      perform public.admin_update_account_identity(v_kab, ' A ', null);
      v_msg := v_msg || ' nama 1 karakter diterima;';
    exception when sqlstate '22023' then
      if sqlerrm <> 'Nama akun wajib diisi (2–120 karakter).' then v_msg := v_msg || ' pesan nama;'; end if;
    end;
    begin
      perform public.admin_update_account_identity(v_kab, 'Uji Nama', repeat('r', 61));
      v_msg := v_msg || ' pangkat 61 karakter diterima;';
    exception when sqlstate '22023' then
      if sqlerrm <> 'Pangkat maksimal 60 karakter.' then v_msg := v_msg || ' pesan pangkat;'; end if;
    end;
    begin
      perform public.admin_update_account_identity(gen_random_uuid(), 'Uji Nama', null);
      v_msg := v_msg || ' akun yang tidak ada diterima;';
    exception when sqlstate 'P0002' then
      if sqlerrm <> 'Akun tidak ditemukan di satuan ini.' then v_msg := v_msg || ' pesan akun;'; end if;
    end;
    raise exception using errcode = 'P0001', message = 'batalkan uji mandiri v218';
  exception when others then
    if sqlerrm <> 'batalkan uji mandiri v218' then
      v_msg := v_msg || format(' galat tak terduga %s: %s;', sqlstate, sqlerrm);
    end if;
  end;
  if v_msg <> '' then
    raise exception 'Uji mandiri v218.sql gagal:%', v_msg;
  end if;
  raise notice 'v218.sql: admin_update_account_identity terpasang; uji mandiri lulus (dibatalkan, tanpa sisa data).';
end
$selftest$;

notify pgrst, 'reload schema';

-- Pemeriksaan cepat (opsional):
--   select to_regprocedure('public.admin_update_account_identity(uuid,text,text)');           -- tidak null
--   select has_function_privilege('service_role', 'public.admin_update_account_identity(uuid,text,text)', 'execute');  -- true
--   select count(*) from public.audit_logs where action = 'admin_update_account_identity';     -- 0 sebelum ada pengunjung
