-- =====================================================================================
-- ALNAV DMS — UJI DATABASE DEMO (semua uji di dalam BEGIN … ROLLBACK; tidak mengubah data)
-- Target: database demo yang sudah diisi schema.sql → functions.sql → seed.sql.
-- Jalankan dengan psql:  psql "<koneksi demo>" -X -q -f supabase/demo/verify.sql
-- Setiap baris "OK error [...]" = penolakan yang diharapkan; "FAIL" = ada yang salah.
-- Uji memakai "set local role service_role" (seperti proxy) dan anon/authenticated (harus ditolak).
-- =====================================================================================
\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned
create or replace function pg_temp.expect_error(p_sql text, p_label text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'FAIL (tidak ada error): ' || p_label;
exception when others then
  return 'OK error [' || sqlstate || '] ' || p_label || ': ' || sqlerrm;
end $$;

\echo '== T1 demo_ensure_today idempoten (hari ini sudah ada dari seed)'
begin; set local role service_role;
select public.demo_ensure_today()->>'created', public.demo_ensure_today()->>'created';
rollback;

\echo '== T1b demo_ensure_today membuat hari baru (hapus hari ini dalam transaksi, lalu panggil 2x)'
begin;
delete from public.activity_logs where activity_date = ((now() at time zone 'Asia/Jakarta')::date);
delete from public.sea_watch_rotations where duty_date = ((now() at time zone 'Asia/Jakarta')::date);
delete from public.daily_watch_reports where duty_date = ((now() at time zone 'Asia/Jakarta')::date) - 1;
delete from public.daily_watch_assignments where duty_date = ((now() at time zone 'Asia/Jakarta')::date);
delete from public.phst_daily_orders where activity_date = ((now() at time zone 'Asia/Jakarta')::date);
set local role service_role;
select 'call1', public.demo_ensure_today();
select 'call2', public.demo_ensure_today();
select 'orders today', count(*) from public.phst_daily_orders where activity_date = ((now() at time zone 'Asia/Jakarta')::date);
select 'items today (pending)', count(*), count(*) filter (where result='pending') from public.phst_checklist_items c join public.phst_daily_orders o on o.id=c.daily_order_id where o.activity_date = ((now() at time zone 'Asia/Jakarta')::date);
select 'logs today by category', string_agg(category||'='||n, ', ') from (select category, count(*) n from public.activity_logs where activity_date = ((now() at time zone 'Asia/Jakarta')::date) group by 1 order by 1) x;
select 'rotations today', string_agg(watch_code||':'||division, ', ' order by watch_code) from public.sea_watch_rotations where duty_date = ((now() at time zone 'Asia/Jakarta')::date);
select 'assignment today', new_watch_rank||' '||new_watch_name||' <- '||old_watch_name from public.daily_watch_assignments where duty_date = ((now() at time zone 'Asia/Jakarta')::date);
select 'report yesterday', status, report_data->'watch_assignment'->>'new_watch_name', jsonb_array_length(report_data->'activity_logs') from public.daily_watch_reports where duty_date = ((now() at time zone 'Asia/Jakarta')::date)-1;
rollback;

\echo '== T2 Randu kemarin (semua ditandai) berhasil, lalu ceklis terkunci & Randu final'
begin; set local role service_role;
insert into public.phst_commander_reviews (unit_id, daily_order_id, commander_note)
select unit_id, id, '  Catatan uji Komandan  ' from public.phst_daily_orders where activity_date = ((now() at time zone 'Asia/Jakarta')::date) - 1
returning duty_date = ((now() at time zone 'Asia/Jakarta')::date) - 1 as duty_date_ok, reviewed_by, reviewed_by_name, reviewed_at = now() as reviewed_now, commander_note;
select pg_temp.expect_error($q$update public.phst_checklist_items set execution_notes = 'ubah' where daily_order_id = (select id from public.phst_daily_orders where activity_date = ((now() at time zone 'Asia/Jakarta')::date) - 1) and sequence_no = 1$q$, 'ubah ceklis setelah Randu');
select pg_temp.expect_error($q$insert into public.phst_checklist_items (unit_id, daily_order_id, sequence_no, activity_text) select unit_id, id, 99, 'baru' from public.phst_daily_orders where activity_date = ((now() at time zone 'Asia/Jakarta')::date) - 1$q$, 'tambah ceklis setelah Randu');
select pg_temp.expect_error($q$insert into public.phst_commander_reviews (unit_id, daily_order_id) select unit_id, id from public.phst_daily_orders where activity_date = ((now() at time zone 'Asia/Jakarta')::date) - 1$q$, 'Randu kedua');
select pg_temp.expect_error($q$update public.phst_commander_reviews set commander_note = 'x'$q$, 'ubah Randu');
select pg_temp.expect_error($q$delete from public.phst_commander_reviews$q$, 'hapus Randu');
select pg_temp.expect_error($q$delete from public.phst_daily_orders where activity_date = ((now() at time zone 'Asia/Jakarta')::date) - 2$q$, 'hapus order yang sudah di-Randu');
rollback;

\echo '== T3 Randu hari ini (masih pending) ditolak; setelah semua ditandai berhasil'
begin; set local role service_role;
select pg_temp.expect_error($q$insert into public.phst_commander_reviews (unit_id, daily_order_id) select unit_id, id from public.phst_daily_orders where activity_date = ((now() at time zone 'Asia/Jakarta')::date)$q$, 'Randu hari ini pending');
update public.phst_checklist_items set result = 'completed', checked_by = '6440d3a0-0000-4000-8000-0000000000a1', checked_at = now()
 where daily_order_id = (select id from public.phst_daily_orders where activity_date = ((now() at time zone 'Asia/Jakarta')::date)) and result = 'pending';
insert into public.phst_commander_reviews (unit_id, daily_order_id) select unit_id, id from public.phst_daily_orders where activity_date = ((now() at time zone 'Asia/Jakarta')::date) returning 'Randu hari ini setelah lengkap', reviewed_by_name, commander_note is null;
select pg_temp.expect_error($q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) select unit_id, id, '6440d3a0-0000-4000-8000-0000000000a3' from public.phst_daily_orders where activity_date = ((now() at time zone 'Asia/Jakarta')::date) - 1$q$, 'Randu oleh officer');
select pg_temp.expect_error($q$insert into public.phst_commander_reviews (unit_id, daily_order_id, commander_note) select unit_id, id, repeat('x', 2001) from public.phst_daily_orders where activity_date = ((now() at time zone 'Asia/Jakarta')::date) - 1$q$, 'catatan > 2000');
rollback;

\echo '== T4 report_maintenance_fault'
begin; set local role service_role;
select 'before', string_agg(asset_code||'='||condition_label, ', ' order by asset_code) from public.maintenance_assets where asset_code in ('3D-M1','3D-M2','3D-GUN','GEN-1');
select 'rpc M1 sedang', public.report_maintenance_fault('[3D-M1] Mesin utama 1 (kiri) — Prioritas sedang: uji (demo)', 'sedang', null, '3D-M1') is not null;
select 'rpc M2 rendah', public.report_maintenance_fault('uji rendah', 'rendah', null, '3d-m2') is not null;
select 'rpc GUN tinggi', public.report_maintenance_fault('Meriam macet (uji)', 'tinggi', null, '3D-GUN') is not null;
select 'rpc aset baru', public.report_maintenance_fault('uji aset baru', 'rendah', null, '3D-NEWPART', 'Bagian baru', 'sewaco', 'Geladak') is not null;
select 'rpc via asset_id', public.report_maintenance_fault('uji via id', 'sedang', (select id from public.maintenance_assets where asset_code='GEN-1')) is not null;
select 'after (harap: M1=Rusak Ringan, M2=Rusak Berat, GUN=Rusak Berat, GEN-1=Rusak Ringan)', string_agg(asset_code||'='||condition_label, ', ' order by asset_code) from public.maintenance_assets where asset_code in ('3D-M1','3D-M2','3D-GUN','GEN-1');
select 'aset baru', asset_name||' / '||category||' / '||location_label||' / '||condition_label from public.maintenance_assets where asset_code='3D-NEWPART';
create temp table _r as select public.report_maintenance_fault('kerusakan umum tanpa aset') as id;
select 'tanpa aset', asset_id is null, status, reported_by, report_date = ((now() at time zone 'Asia/Jakarta')::date) from public.maintenance_records where id = (select id from _r);
select pg_temp.expect_error($q$select public.report_maintenance_fault('uji', 'tinggi', null, '3D-BARU2', 'X', 'ALL')$q$, 'kategori baru tidak valid');
select pg_temp.expect_error($q$select public.report_maintenance_fault('uji', 'darurat')$q$, 'prioritas tidak valid');
select pg_temp.expect_error($q$select public.report_maintenance_fault('  ')$q$, 'uraian kosong');
select pg_temp.expect_error($q$select public.report_maintenance_fault('uji', 'sedang', null, 'M1')$q$, 'kode bagian tanpa 3D-');
select pg_temp.expect_error($q$select public.report_maintenance_fault('uji', 'sedang', null, null, null, null, null, ((now() at time zone 'Asia/Jakarta')::date) + 1)$q$, 'tanggal masa depan');
select pg_temp.expect_error($q$select public.report_maintenance_fault('uji', 'sedang', gen_random_uuid())$q$, 'asset_id asing');
select 'records now', count(*) from public.maintenance_records;
rollback;

\echo '== T5 trigger saldo stok'
begin; set local role service_role;
insert into public.stock_movements (unit_id, item_id, movement_type, quantity, movement_date, condition_status, movement_purpose, notes, recorded_by)
select unit_id, id, 'outbound', 100, ((now() at time zone 'Asia/Jakarta')::date), 'not_applicable', 'OPS', 'uji', '6440d3a0-0000-4000-8000-0000000000a6' from public.inventory_items where item_code='BBM-01';
select 'HSD setelah keluar 100', stock_ready from public.inventory_items where item_code='BBM-01';
insert into public.stock_movements (unit_id, item_id, movement_type, quantity, condition_status, movement_purpose, recorded_by)
select unit_id, id, 'inbound', 50, 'ready', 'PENYESUAIAN', '6440d3a0-0000-4000-8000-0000000000a1' from public.inventory_items where item_code='BBM-SKOCI';
select 'Skoci setelah masuk 50 (ready)', stock_ready from public.inventory_items where item_code='BBM-SKOCI';
select pg_temp.expect_error($q$insert into public.stock_movements (unit_id, item_id, movement_type, quantity, condition_status, recorded_by) select unit_id, id, 'inbound', 5, 'not_applicable', '6440d3a0-0000-4000-8000-0000000000a1' from public.inventory_items where item_code='BBM-SKOCI'$q$, 'skoci not_applicable');
select pg_temp.expect_error($q$insert into public.stock_movements (unit_id, item_id, movement_type, quantity, condition_status, recorded_by) select unit_id, id, 'inbound', 99999, 'not_applicable', '6440d3a0-0000-4000-8000-0000000000a1' from public.inventory_items where item_code='AT-01'$q$, 'melebihi kapasitas');
select pg_temp.expect_error($q$insert into public.stock_movements (unit_id, item_id, movement_type, quantity, condition_status, movement_purpose, recorded_by) select unit_id, id, 'inbound', 1, 'ready', 'Pemakaian harian', '6440d3a0-0000-4000-8000-0000000000a1' from public.inventory_items where item_code='BK-01'$q$, 'purpose bebas');
select pg_temp.expect_error($q$insert into public.stock_movements (unit_id, item_id, movement_type, quantity, condition_status, recorded_by) select unit_id, id, 'outbound', 999, 'ready', '6440d3a0-0000-4000-8000-0000000000a1' from public.inventory_items where item_code='MED-01'$q$, 'stok siap kurang');
rollback;

\echo '== T6 admin_update_account / personnel_directory'
begin; set local role service_role;
select public.admin_update_account('6440d3a0-0000-4000-8000-0000000000a7', 'officer', 'eka', true, array['I','IX','V'], true);
select 'Fajar', role, department_code, is_department_head, stock_classes, can_access_class_v from public.profiles where id='6440d3a0-0000-4000-8000-0000000000a7';
select pg_temp.expect_error($q$select public.admin_update_account('6440d3a0-0000-4000-8000-0000000000a1', 'viewer', null, false, null, true)$q$, 'ubah KABUZEN');
select pg_temp.expect_error($q$select public.admin_update_account('6440d3a0-0000-4000-8000-0000000000a2', 'admin', null, false, null, true)$q$, 'jadikan admin');
select pg_temp.expect_error($q$select public.admin_update_account('6440d3a0-0000-4000-8000-0000000000a3', 'officer', 'XYZ', false, null, true)$q$, 'departemen asing');
select pg_temp.expect_error($q$select public.admin_update_account('6440d3a0-0000-4000-8000-0000000000a3', 'officer', null, true, null, true)$q$, 'kadep tanpa departemen');
select pg_temp.expect_error($q$select public.admin_update_account(gen_random_uuid(), 'officer', null, false, null, true)$q$, 'akun tidak ada');
select 'personnel_directory', count(*), count(*) filter (where has_nrp), min(sequence_no), max(sequence_no) from public.personnel_directory();
rollback;

\echo '== T7 demo_invite_user / demo_manage_user'
begin; set local role service_role;
select 'invite ok', r->>'success', r->'profile'->>'role', r->'profile'->>'stock_classes', r->'profile'->>'can_access_class_v', r->>'message' from (select public.demo_invite_user('{"email":"uji@contoh.id","full_name":"Uji Coba Demo","rank_title":"Serda","role":"operator","department_code":"log","is_department_head":false,"stock_classes":["I","VIII"],"can_access_class_v":false}'::jsonb) r) x;
select 'invite email salah', public.demo_invite_user('{"email":"bukan-email","full_name":"Uji Coba"}');
select 'invite commander', public.demo_invite_user('{"email":"a@b.id","full_name":"Uji Coba","role":"commander"}');
select 'invite kelas salah', public.demo_invite_user('{"email":"a@b.id","full_name":"Uji Coba","stock_classes":["X"]}');
select 'invite kadep tanpa dep', public.demo_invite_user('{"email":"a@b.id","full_name":"Uji Coba","is_department_head":true}');
select 'manage delete akun baru', public.demo_manage_user((select id from public.profiles where full_name='Uji Coba Demo'), 'delete');
select 'masih ada?', count(*) from public.profiles where full_name='Uji Coba Demo';
select 'manage delete Fajar (bawaan)', public.demo_manage_user('6440d3a0-0000-4000-8000-0000000000a7', 'delete');
select 'Fajar aktif?', is_active from public.profiles where id='6440d3a0-0000-4000-8000-0000000000a7';
select 'manage restore Fajar', public.demo_manage_user('6440d3a0-0000-4000-8000-0000000000a7', 'restore');
select 'Fajar aktif?', is_active from public.profiles where id='6440d3a0-0000-4000-8000-0000000000a7';
select 'manage admin lain', public.demo_manage_user((select id from public.profiles where role='admin' limit 1), 'delete');
select 'manage KABUZEN', public.demo_manage_user('6440d3a0-0000-4000-8000-0000000000a1', 'delete');
select 'manage aksi salah', public.demo_manage_user('6440d3a0-0000-4000-8000-0000000000a7', 'ban');
select 'audit rows', count(*) from public.audit_logs;
rollback;

\echo '== T8 persetujuan laporan jaga (guard demo)'
begin; set local role service_role;
update public.daily_watch_reports set approval_text = 'APPROVED' where duty_date = ((now() at time zone 'Asia/Jakarta')::date) - 1 returning 'disetujui', status, approved_by, approved_at = now();
select pg_temp.expect_error($q$update public.daily_watch_reports set additional_notes = 'x' where duty_date = ((now() at time zone 'Asia/Jakarta')::date) - 1$q$, 'ubah laporan disetujui');
select pg_temp.expect_error($q$update public.daily_watch_reports set approval_text = 'OK' where duty_date = ((now() at time zone 'Asia/Jakarta')::date) - 6$q$, 'approval_text bukan APPROVED');
rollback;

\echo '== T9 batas 5000 baris'
begin; set local role service_role;
select pg_temp.expect_error($q$insert into public.activity_logs (unit_id, title, created_by) select '6440d3a0-0000-4000-8000-000000000644', 'Uji batas ' || g, '6440d3a0-0000-4000-8000-0000000000a1' from generate_series(1, 4900) g$q$, 'melewati 5000');
insert into public.activity_logs (unit_id, title, created_by) select '6440d3a0-0000-4000-8000-000000000644', 'Uji batas ' || g, '6440d3a0-0000-4000-8000-0000000000a1' from generate_series(1, 5000 - 147) g;
select 'tepat 5000', count(*) from public.activity_logs;
select 'audit dipangkas <= 5000', count(*) <= 5000 from public.audit_logs;
rollback;

\echo '== T10 hak akses anon/authenticated/service_role'
select 'anon/auth table privs', count(*) from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated');
select 'anon/auth fn exec', string_agg(p.proname, ',') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'));
select 'service_role exec', string_agg(p.proname, ',' order by p.proname) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('service_role', p.oid, 'execute');
select 'rls off tables', count(*) from pg_tables where schemaname='public' and not rowsecurity;
select 'policies', count(*) from pg_policies where schemaname='public';
begin; set local role anon; select pg_temp.expect_error('select count(*) from public.profiles', 'anon baca profiles'); rollback;
begin; set local role authenticated; select pg_temp.expect_error('select count(*) from public.inventory_items', 'authenticated baca inventory'); rollback;
begin; set local role authenticated; select pg_temp.expect_error('select public.personnel_directory()', 'authenticated rpc'); rollback;
begin; set local role service_role; select pg_temp.expect_error('select public.demo_reset()', 'service_role demo_reset'); rollback;
begin; set local role service_role; select pg_temp.expect_error('truncate public.activity_logs', 'service_role truncate'); rollback;
begin; set local role service_role; select 'service_role baca demo_meta', is_demo from public.demo_meta; rollback;

\echo '== T11 demo_reset (pemilik)'
begin;
insert into public.activity_logs (unit_id, title, created_by) values ('6440d3a0-0000-4000-8000-000000000644', 'Sampah pengunjung', '6440d3a0-0000-4000-8000-0000000000a1');
select 'reset', public.demo_reset()->'counts';
select 'sampah hilang', count(*) = 0 from public.activity_logs where title = 'Sampah pengunjung';
select 'trigger aktif lagi', string_agg(tgname||'='||tgenabled::text, ',') from pg_trigger where tgname in ('guard_daily_watch_report_changes','prepare_phst_commander_review');
rollback;
