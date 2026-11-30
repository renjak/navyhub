BEGIN;
-- ALNAV DMS 2.1.4 - Personel editor: production RLS allow/deny tests for public.personnel.
-- No schema change is part of 2.1.4 for personnel; this script proves the EXISTING policies
--   personnel_read_unit / personnel_insert_manage / personnel_update_manage / personnel_delete_manage
-- give exactly what the editor needs: Admin and Komandan (private.is_unit_manager()) of the unit can
-- insert and update every editable column (full_name, rank_title, nrp, position, department_code,
-- roster_period, tmt_entry, tmt_last_promotion, birth_place, birth_date, education_general,
-- education_military, education_professional, remarks) of their own unit; officer, operator, viewer,
-- inactive accounts, accounts without a unit, managers of another unit and anon get 0 rows / 42501 for
-- select, insert, update and delete.
--
-- Accounts: the REAL admin, commander and officer profiles of the unit are looked up by role (ids only,
-- no names are read or printed). Roles that have no real profile (operator, viewer, inactive, no unit,
-- another unit) are FICTIONAL fixtures created inside this transaction (auth.users -> trigger
-- private.handle_new_user -> profiles), in a throwaway unit 'TEST-PERSONEL-B-ROLLBACK'.
-- Real personnel rows are only touched by "identity" updates (every editable column set to itself) to
-- prove the UPDATE policy on real data; values never change. All writes are rolled back.
-- Each case runs as role authenticated (JWT sub = profile id) or anon with request.jwt.claims, exactly
-- like PostgREST does, and the script returns ONE result row (counts + failures; no personal data).
-- EVERYTHING IS ROLLED BACK: the script starts with BEGIN and ends with ROLLBACK (never COMMIT).
-- Run as the project owner role (postgres), e.g. SQL editor or MCP execute_sql, as ONE batch.
-- Fixture ids use the prefix 7e572000-0000-4000-8000-. The only lasting side effect is sequence
-- advancement (none on personnel: uuid primary key).
-- Confirm afterwards (separate statement): personnel count + md5 fingerprint unchanged, no profile or
-- auth.users id like '7e572000-%'.
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- =====================================================================================
-- Test harness (temporary objects; everything below is rolled back)
-- =====================================================================================
create temp table t_results (
  case_no serial primary key,
  case_name text not null,
  expected text not null,
  outcome text not null,
  pass boolean not null,
  detail text
);
create temp table t_ids (k text primary key, id uuid);

-- Runs p_sql as p_role ('authenticated' with JWT sub = p_uid, 'anon', or 'owner' without JWT) and records
-- PASS/FAIL. p_expect: 'ok' | 'rows=N' | 'error' (+ optional message part and SQLSTATE).
create function pg_temp.t_run(p_case text, p_role text, p_uid uuid, p_sql text, p_expect text, p_msg text default null, p_code text default null)
returns void
language plpgsql
as $f$
declare
  v_ok boolean := true;
  v_err text;
  v_state text;
  v_rows bigint := 0;
  v_pass boolean;
begin
  if p_role = 'anon' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    perform set_config('role', 'anon', true);
  elsif p_role = 'authenticated' then
    if p_uid is null then raise exception 'test setup: % has no account id', p_case; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
  end if;
  begin
    execute p_sql;
    get diagnostics v_rows = row_count;
  exception when others then
    v_ok := false;
    v_err := sqlerrm;
    v_state := sqlstate;
  end;
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
  v_pass := case
    when p_expect = 'ok' then v_ok
    when p_expect like 'rows=%' then v_ok and v_rows = substr(p_expect, 6)::bigint
    when p_expect = 'error' then (not v_ok) and (p_msg is null or v_err ilike '%' || p_msg || '%') and (p_code is null or v_state = p_code)
    else false
  end;
  insert into pg_temp.t_results (case_name, expected, outcome, pass, detail)
  values (p_case,
          p_expect || coalesce(' ' || p_code, ''),
          case when v_ok then 'rows=' || v_rows else 'error ' || coalesce(v_state, '') end,
          v_pass,
          case when v_ok then null else left(v_err, 200) end);
end
$f$;

create function pg_temp.t_check(p_case text, p_ok boolean, p_detail text default null)
returns void
language sql
as $f$
  insert into pg_temp.t_results (case_name, expected, outcome, pass, detail)
  values (p_case, 'true', coalesce(p_ok::text, 'null'), coalesce(p_ok, false), p_detail);
$f$;

-- uid for a test account key
create function pg_temp.u(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.t_ids where k = p_k $f$;

-- =====================================================================================
-- Real accounts and unit (ids only; looked up by role; no names)
-- =====================================================================================
insert into t_ids (k, id)
select 'unit', p.unit_id from public.profiles p where p.role = 'admin' and p.is_active and p.unit_id is not null order by p.created_at limit 1;
insert into t_ids (k, id)
select 'admin', p.id from public.profiles p where p.role = 'admin' and p.is_active and p.unit_id = pg_temp.u('unit') order by p.created_at limit 1;
insert into t_ids (k, id)
select 'commander', p.id from public.profiles p where p.role = 'commander' and p.is_active and p.unit_id = pg_temp.u('unit') order by p.created_at limit 1;
insert into t_ids (k, id)
select 'officer', p.id from public.profiles p where p.role = 'officer' and p.is_active and p.unit_id = pg_temp.u('unit') order by p.created_at limit 1;
insert into t_ids (k, id)
select 'real_row', x.id from public.personnel x where x.unit_id = pg_temp.u('unit') order by x.sequence_no nulls last, x.id limit 1;
insert into t_ids (k, id) values
  ('unit_b',      '7e572000-0000-4000-8000-00000000bbbb'),
  ('operator',    '7e572000-0000-4000-8000-0000000a0004'),
  ('viewer',      '7e572000-0000-4000-8000-0000000a0005'),
  ('cmd_inactive','7e572000-0000-4000-8000-0000000a0006'),
  ('adm_inactive','7e572000-0000-4000-8000-0000000a0007'),
  ('adm_nounit',  '7e572000-0000-4000-8000-0000000a0008'),
  ('admin_b',     '7e572000-0000-4000-8000-0000000b0001'),
  ('commander_b', '7e572000-0000-4000-8000-0000000b0002'),
  ('d1',          '7e572000-0000-4000-8000-0000000d0001'),
  ('d2',          '7e572000-0000-4000-8000-0000000d0002'),
  ('d4',          '7e572000-0000-4000-8000-0000000d0004'),
  ('b1',          '7e572000-0000-4000-8000-0000000db001'),
  ('b2',          '7e572000-0000-4000-8000-0000000db002'),
  ('b3',          '7e572000-0000-4000-8000-0000000db003');

-- snapshot of the real unit's rows (to prove identity updates changed nothing and nothing was deleted)
create temp table t_before as
select count(*) as n,
       md5(string_agg(row(x.*)::text, '|' order by x.id)) as fp,
       array_agg(x.id order by x.id) as ids
from public.personnel x where x.unit_id = pg_temp.u('unit');

select pg_temp.t_check('S-00 real unit, admin, commander, officer and one real personnel row found',
  (select count(*) = 5 from t_ids where k in ('unit', 'admin', 'commander', 'officer', 'real_row') and id is not null));

-- =====================================================================================
-- Structure
-- =====================================================================================
select pg_temp.t_check('S-01 RLS enabled on public.personnel',
  (select c.relrowsecurity from pg_class c where c.oid = 'public.personnel'::regclass));
select pg_temp.t_check('S-02 exactly 4 personnel policies, all permissive, all only for role authenticated',
  (select count(*) = 4 and bool_and(pol.polpermissive) and bool_and(pol.polroles = array['authenticated'::regrole::oid])
     from pg_policy pol where pol.polrelid = 'public.personnel'::regclass));
select pg_temp.t_check('S-03 insert/update/delete policies require private.is_unit_manager() and the caller''s unit',
  (select count(*) = 3 from pg_policy pol where pol.polrelid = 'public.personnel'::regclass and pol.polcmd in ('a', 'w', 'd')
     and coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), pg_get_expr(pol.polqual, pol.polrelid)) like '%is_unit_manager()%'
     and coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), pg_get_expr(pol.polqual, pol.polrelid)) like '%auth.uid()%'));
select pg_temp.t_check('S-04 update policy checks both USING and WITH CHECK (a row cannot be moved to another unit)',
  (select pol.polqual is not null and pol.polwithcheck is not null from pg_policy pol
    where pol.polrelid = 'public.personnel'::regclass and pol.polcmd = 'w'));
select pg_temp.t_check('S-05 anon cannot execute public.personnel_directory(); authenticated can',
  not has_function_privilege('anon', 'public.personnel_directory()', 'execute')
  and has_function_privilege('authenticated', 'public.personnel_directory()', 'execute'));
select pg_temp.t_check('S-06 private.is_unit_manager() = active admin/commander only',
  (select pg_get_functiondef('private.is_unit_manager()'::regprocedure) like '%(''admin'',''commander'')%')
  and (select pg_get_functiondef('private.current_navyhub_role()'::regprocedure) like '%is_active = true%'));

-- =====================================================================================
-- Fixtures (fictional; one throwaway unit B; all rolled back)
-- =====================================================================================
insert into public.units (id, code, name) values
  (pg_temp.u('unit_b'), 'TEST-PERSONEL-B-ROLLBACK', 'Unit uji personel B (rollback)');
insert into public.departments (unit_id, code, name)
select pg_temp.u('unit_b'), d.code, d.code || ' uji (rollback)' from (values ('OPS'), ('SIN'), ('EKA'), ('LOG')) as d(code);

insert into auth.users (id, aud, role, email, raw_user_meta_data)
select t.id, 'authenticated', 'authenticated', f.email, jsonb_build_object('full_name', f.full_name)
from (values
  ('operator',     'personel-operator-a@test.invalid',      'Uji Operator A'),
  ('viewer',       'personel-viewer-a@test.invalid',        'Uji Viewer A'),
  ('cmd_inactive', 'personel-cmd-nonaktif-a@test.invalid',  'Uji Komandan Nonaktif A'),
  ('adm_inactive', 'personel-admin-nonaktif-a@test.invalid','Uji Admin Nonaktif A'),
  ('adm_nounit',   'personel-admin-tanpa-unit@test.invalid','Uji Admin Tanpa Unit'),
  ('admin_b',      'personel-admin-b@test.invalid',         'Uji Admin B'),
  ('commander_b',  'personel-commander-b@test.invalid',     'Uji Komandan B')
) as f(k, email, full_name)
join t_ids t on t.k = f.k;

update public.profiles p
   set unit_id = f.unit_id, role = f.role::public.navyhub_role, is_active = f.is_active, department_code = f.dept
from (values
  ('operator',     pg_temp.u('unit'),   'operator',  true,  'SIN'),
  ('viewer',       pg_temp.u('unit'),   'viewer',    true,  'LOG'),
  ('cmd_inactive', pg_temp.u('unit'),   'commander', false, 'OPS'),
  ('adm_inactive', pg_temp.u('unit'),   'admin',     false, null),
  ('adm_nounit',   null::uuid,          'admin',     true,  null),
  ('admin_b',      pg_temp.u('unit_b'), 'admin',     true,  null),
  ('commander_b',  pg_temp.u('unit_b'), 'commander', true,  'OPS')
) as f(k, unit_id, role, is_active, dept)
join t_ids t on t.k = f.k
where p.id = t.id;

-- two rows in unit B (owner insert) for cross-unit read/write tests
insert into public.personnel (id, unit_id, roster_period, sequence_no, full_name, rank_title, source_label) values
  (pg_temp.u('b1'), pg_temp.u('unit_b'), '2026-11-01', 1, 'Uji Personel B1', 'Serda', 'TEST-ROLLBACK'),
  (pg_temp.u('b2'), pg_temp.u('unit_b'), '2026-11-01', 2, 'Uji Personel B2', 'Kopda', 'TEST-ROLLBACK');

select pg_temp.t_check('F-01 fixtures: 7 fictional profiles with the intended role/active/unit; 2 unit-B rows',
  (select count(*) = 7 from public.profiles p join t_ids t on t.id = p.id
    where (t.k = 'operator' and p.role = 'operator' and p.is_active and p.unit_id = pg_temp.u('unit'))
       or (t.k = 'viewer' and p.role = 'viewer' and p.is_active and p.unit_id = pg_temp.u('unit'))
       or (t.k = 'cmd_inactive' and p.role = 'commander' and not p.is_active and p.unit_id = pg_temp.u('unit'))
       or (t.k = 'adm_inactive' and p.role = 'admin' and not p.is_active and p.unit_id = pg_temp.u('unit'))
       or (t.k = 'adm_nounit' and p.role = 'admin' and p.is_active and p.unit_id is null)
       or (t.k = 'admin_b' and p.role = 'admin' and p.is_active and p.unit_id = pg_temp.u('unit_b'))
       or (t.k = 'commander_b' and p.role = 'commander' and p.is_active and p.unit_id = pg_temp.u('unit_b')))
  and (select count(*) = 2 from public.personnel where unit_id = pg_temp.u('unit_b')));

-- =====================================================================================
-- A. Admin (real) - allowed in own unit
-- =====================================================================================
select pg_temp.t_run('A-01 admin reads every row of own unit', 'authenticated', pg_temp.u('admin'),
  format($q$select * from public.personnel where unit_id = %L$q$, pg_temp.u('unit')),
  'rows=' || (select n from t_before));
select pg_temp.t_run('A-02 admin inserts a row with all 14 editable columns + unit_id/source_label/sequence_no (RETURNING id)', 'authenticated', pg_temp.u('admin'),
  format($q$insert into public.personnel (id, unit_id, source_label, sequence_no, full_name, rank_title, nrp, position, department_code, roster_period,
            tmt_entry, tmt_last_promotion, birth_place, birth_date, education_general, education_military, education_professional, remarks)
          values (%L, %L, 'Input manual ALNAV DMS', 9001, 'Uji Admin Isi D1', 'Letda Laut (P)', '900001/P', 'Uji Jabatan', 'OPS', '2026-11-01',
            '010420', '010424', 'Uji Kota', '1999-01-02', 'Uji SMA', 'Uji AAL', 'Uji Kejuruan', 'Uji keterangan')
          returning id$q$, pg_temp.u('d1'), pg_temp.u('unit')),
  'rows=1');
select pg_temp.t_run('A-03 admin inserts like the editor (no id; returning minimal)', 'authenticated', pg_temp.u('admin'),
  format($q$insert into public.personnel (unit_id, source_label, sequence_no, full_name, rank_title, roster_period, remarks)
          values (%L, 'Input manual ALNAV DMS', 9003, 'Uji Admin Isi D3', 'Kld', '2026-10-01', 'UJI-ROLLBACK-D3')$q$, pg_temp.u('unit')),
  'rows=1');
select pg_temp.t_run('A-04 admin identity-updates all 14 editable columns of a REAL row (values unchanged)', 'authenticated', pg_temp.u('admin'),
  format($q$update public.personnel set full_name = full_name, rank_title = rank_title, nrp = nrp, position = position, department_code = department_code,
            roster_period = roster_period, tmt_entry = tmt_entry, tmt_last_promotion = tmt_last_promotion, birth_place = birth_place, birth_date = birth_date,
            education_general = education_general, education_military = education_military, education_professional = education_professional, remarks = remarks
          where id = %L and unit_id = %L returning id$q$, pg_temp.u('real_row'), pg_temp.u('unit')),
  'rows=1');
select pg_temp.t_run('A-05 admin cannot insert into another unit', 'authenticated', pg_temp.u('admin'),
  format($q$insert into public.personnel (unit_id, full_name) values (%L, 'Uji salah unit')$q$, pg_temp.u('unit_b')),
  'error', 'row-level security', '42501');
select pg_temp.t_run('A-06 admin cannot read another unit''s rows', 'authenticated', pg_temp.u('admin'),
  format($q$select * from public.personnel where unit_id = %L$q$, pg_temp.u('unit_b')), 'rows=0');
select pg_temp.t_run('A-07 admin cannot update another unit''s rows', 'authenticated', pg_temp.u('admin'),
  format($q$update public.personnel set remarks = 'x' where unit_id = %L$q$, pg_temp.u('unit_b')), 'rows=0');
select pg_temp.t_run('A-08 admin cannot delete another unit''s rows', 'authenticated', pg_temp.u('admin'),
  format($q$delete from public.personnel where unit_id = %L$q$, pg_temp.u('unit_b')), 'rows=0');

-- =====================================================================================
-- C. Commander (real) - allowed in own unit
-- =====================================================================================
select pg_temp.t_run('C-01 commander reads every row of own unit', 'authenticated', pg_temp.u('commander'),
  format($q$select * from public.personnel where unit_id = %L$q$, pg_temp.u('unit')),
  'rows=' || ((select n from t_before) + 2));
select pg_temp.t_run('C-02 commander inserts a row with all 14 editable columns (RETURNING id)', 'authenticated', pg_temp.u('commander'),
  format($q$insert into public.personnel (id, unit_id, source_label, sequence_no, full_name, rank_title, nrp, position, department_code, roster_period,
            tmt_entry, tmt_last_promotion, birth_place, birth_date, education_general, education_military, education_professional, remarks)
          values (%L, %L, 'Input manual ALNAV DMS', 9002, 'Uji Komandan Isi D2', 'Serda', '900002', 'Uji Jabatan 2', 'SIN', '2026-09-01',
            '020321', '020325', 'Uji Kota 2', '2000-03-04', 'Uji SMK', 'Uji Dikmata', 'Uji Dikspes', 'Uji keterangan 2')
          returning id$q$, pg_temp.u('d2'), pg_temp.u('unit')),
  'rows=1');
select pg_temp.t_run('C-03 commander updates ALL 14 editable columns of D1 (inserted by admin), editor shape: id+unit_id filter, RETURNING id', 'authenticated', pg_temp.u('commander'),
  format($q$update public.personnel set full_name = 'Uji Komandan Ubah D1', rank_title = 'Kapten Laut (T)', nrp = '911111/P', position = 'Uji Jabatan C',
            department_code = 'EKA', roster_period = '2026-12-01', tmt_entry = '111111', tmt_last_promotion = '121212', birth_place = 'Uji Kota C',
            birth_date = '1990-05-06', education_general = 'Uji S1', education_military = 'Uji Dikreg', education_professional = 'Uji Suspa',
            remarks = 'Uji keterangan C', updated_at = now()
          where id = %L and unit_id = %L returning id$q$, pg_temp.u('d1'), pg_temp.u('unit')),
  'rows=1');
select pg_temp.t_run('C-04 commander identity-updates all 14 editable columns of a REAL row (values unchanged)', 'authenticated', pg_temp.u('commander'),
  format($q$update public.personnel set full_name = full_name, rank_title = rank_title, nrp = nrp, position = position, department_code = department_code,
            roster_period = roster_period, tmt_entry = tmt_entry, tmt_last_promotion = tmt_last_promotion, birth_place = birth_place, birth_date = birth_date,
            education_general = education_general, education_military = education_military, education_professional = education_professional, remarks = remarks
          where id = %L and unit_id = %L returning id$q$, pg_temp.u('real_row'), pg_temp.u('unit')),
  'rows=1');
select pg_temp.t_run('C-05 commander cannot move a row to another unit (WITH CHECK)', 'authenticated', pg_temp.u('commander'),
  format($q$update public.personnel set unit_id = %L where id = %L$q$, pg_temp.u('unit_b'), pg_temp.u('d2')),
  'error', 'row-level security', '42501');
select pg_temp.t_run('C-06 commander cannot insert into another unit', 'authenticated', pg_temp.u('commander'),
  format($q$insert into public.personnel (unit_id, full_name) values (%L, 'Uji salah unit')$q$, pg_temp.u('unit_b')),
  'error', 'row-level security', '42501');
select pg_temp.t_run('C-07 commander cannot read another unit''s rows', 'authenticated', pg_temp.u('commander'),
  format($q$select * from public.personnel where unit_id = %L$q$, pg_temp.u('unit_b')), 'rows=0');
select pg_temp.t_run('C-08 admin updates ALL 14 editable columns of D2 (inserted by commander)', 'authenticated', pg_temp.u('admin'),
  format($q$update public.personnel set full_name = 'Uji Admin Ubah D2', rank_title = 'Pelda', nrp = '922222', position = 'Uji Jabatan A',
            department_code = 'LOG', roster_period = '2026-08-01', tmt_entry = '030303', tmt_last_promotion = '040404', birth_place = 'Uji Kota A',
            birth_date = '1988-07-08', education_general = 'Uji D3', education_military = 'Uji Secaba', education_professional = 'Uji Kursus',
            remarks = 'Uji keterangan A', updated_at = now()
          where id = %L and unit_id = %L returning id$q$, pg_temp.u('d2'), pg_temp.u('unit')),
  'rows=1');
select pg_temp.t_run('C-09 admin cannot move a row to another unit (WITH CHECK)', 'authenticated', pg_temp.u('admin'),
  format($q$update public.personnel set unit_id = %L where id = %L$q$, pg_temp.u('unit_b'), pg_temp.u('d1')),
  'error', 'row-level security', '42501');
select pg_temp.t_run('C-10 admin can clear optional columns (NULL) of D2', 'authenticated', pg_temp.u('admin'),
  format($q$update public.personnel set nrp = null, birth_date = null, remarks = null, department_code = null where id = %L returning id$q$, pg_temp.u('d2')),
  'rows=1');
-- INFO: the existing delete policy still lets managers delete (the 2.1.4 UI has no delete button).
insert into public.personnel (id, unit_id, full_name, source_label) values (pg_temp.u('d4'), pg_temp.u('unit'), 'Uji Hapus D4', 'TEST-ROLLBACK');
select pg_temp.t_run('C-11 INFO existing policy: admin can delete a row of own unit via the API (UI has no delete button)', 'authenticated', pg_temp.u('admin'),
  format($q$delete from public.personnel where id = %L$q$, pg_temp.u('d4')), 'rows=1');

-- =====================================================================================
-- D. Denied: officer (real), operator, viewer, inactive commander/admin, admin without unit, unit-B managers
-- =====================================================================================
do $d$
declare
  k text;
  lbl text;
  n int := 0;
begin
  foreach k in array array['officer', 'operator', 'viewer', 'cmd_inactive', 'adm_inactive', 'adm_nounit', 'admin_b', 'commander_b'] loop
    n := n + 1;
    lbl := 'D' || n || ' ' || k;
    perform pg_temp.t_run(lbl || ' select own-unit (real unit) rows -> 0', 'authenticated', pg_temp.u(k),
      format($q$select * from public.personnel where unit_id = %L$q$, pg_temp.u('unit')), 'rows=0');
    perform pg_temp.t_run(lbl || ' select the real row by id -> 0', 'authenticated', pg_temp.u(k),
      format($q$select * from public.personnel where id = %L$q$, pg_temp.u('real_row')), 'rows=0');
    perform pg_temp.t_run(lbl || ' insert into the real unit -> 42501', 'authenticated', pg_temp.u(k),
      format($q$insert into public.personnel (unit_id, full_name, nrp) values (%L, 'Uji ditolak', '999999')$q$, pg_temp.u('unit')),
      'error', 'row-level security', '42501');
    perform pg_temp.t_run(lbl || ' upsert onto the real row id (on conflict do update) -> 42501', 'authenticated', pg_temp.u(k),
      format($q$insert into public.personnel (id, unit_id, full_name) values (%L, %L, 'Uji timpa')
               on conflict (id) do update set full_name = excluded.full_name, nrp = '999999'$q$, pg_temp.u('real_row'), pg_temp.u('unit')),
      'error', null, '42501');
    perform pg_temp.t_run(lbl || ' update every real-unit row (nrp, roster_period) -> 0', 'authenticated', pg_temp.u(k),
      format($q$update public.personnel set nrp = '999999', roster_period = '2000-01-01' where unit_id = %L$q$, pg_temp.u('unit')), 'rows=0');
    perform pg_temp.t_run(lbl || ' update the real row by id -> 0', 'authenticated', pg_temp.u(k),
      format($q$update public.personnel set full_name = 'Uji timpa' where id = %L$q$, pg_temp.u('real_row')), 'rows=0');
    perform pg_temp.t_run(lbl || ' update fixture row D1 -> 0', 'authenticated', pg_temp.u(k),
      format($q$update public.personnel set remarks = 'x' where id = %L$q$, pg_temp.u('d1')), 'rows=0');
    perform pg_temp.t_run(lbl || ' delete every real-unit row -> 0', 'authenticated', pg_temp.u(k),
      format($q$delete from public.personnel where unit_id = %L$q$, pg_temp.u('unit')), 'rows=0');
    perform pg_temp.t_run(lbl || ' unfiltered update of the whole table touches no real-unit row', 'authenticated', pg_temp.u(k),
      $q$update public.personnel set remarks = remarks where unit_id is distinct from '7e572000-0000-4000-8000-00000000bbbb'$q$, 'rows=0');
  end loop;
end
$d$;

-- directory (read-only RPC): active non-managers of the unit read it; inactive/no unit/other unit see none of the real unit
select pg_temp.t_run('R-01 officer reads personnel_directory() of own unit', 'authenticated', pg_temp.u('officer'),
  'select * from public.personnel_directory()', 'rows=' || ((select n from t_before) + 3));
select pg_temp.t_run('R-02 operator reads personnel_directory() of own unit', 'authenticated', pg_temp.u('operator'),
  'select * from public.personnel_directory()', 'rows=' || ((select n from t_before) + 3));
select pg_temp.t_run('R-03 viewer reads personnel_directory() of own unit', 'authenticated', pg_temp.u('viewer'),
  'select * from public.personnel_directory()', 'rows=' || ((select n from t_before) + 3));
select pg_temp.t_run('R-04 inactive commander: personnel_directory() -> 0', 'authenticated', pg_temp.u('cmd_inactive'),
  'select * from public.personnel_directory()', 'rows=0');
select pg_temp.t_run('R-05 admin without unit: personnel_directory() -> 0', 'authenticated', pg_temp.u('adm_nounit'),
  'select * from public.personnel_directory()', 'rows=0');
select pg_temp.t_run('R-06 unit-B admin: personnel_directory() has no real-unit row', 'authenticated', pg_temp.u('admin_b'),
  format($q$select * from public.personnel_directory() where unit_id = %L$q$, pg_temp.u('unit')), 'rows=0');
select pg_temp.t_check('R-07 directory exposes no private column (no birth/TMT/education/remarks/source)',
  pg_get_function_result('public.personnel_directory()'::regprocedure) !~ '(birth|tmt|education|remarks|source_label)');

-- unit-B managers: they ARE managers (control) but only for unit B
select pg_temp.t_run('B-01 unit-B admin inserts into own unit B (control: manager rights work there)', 'authenticated', pg_temp.u('admin_b'),
  format($q$insert into public.personnel (id, unit_id, full_name) values (%L, %L, 'Uji Personel B3')$q$, pg_temp.u('b3'), pg_temp.u('unit_b')), 'rows=1');
select pg_temp.t_run('B-02 unit-B commander reads unit B rows only', 'authenticated', pg_temp.u('commander_b'),
  'select * from public.personnel', 'rows=3');
select pg_temp.t_run('B-03 unit-B admin cannot move its row into the real unit (WITH CHECK)', 'authenticated', pg_temp.u('admin_b'),
  format($q$update public.personnel set unit_id = %L where id = %L$q$, pg_temp.u('unit'), pg_temp.u('b1')),
  'error', 'row-level security', '42501');
select pg_temp.t_run('B-04 unit-B admin upsert with own unit_id onto the real row id -> refused (existing row not updatable)', 'authenticated', pg_temp.u('admin_b'),
  format($q$insert into public.personnel (id, unit_id, full_name) values (%L, %L, 'Uji timpa lintas unit')
           on conflict (id) do update set full_name = excluded.full_name$q$, pg_temp.u('real_row'), pg_temp.u('unit_b')),
  'error', null, '42501');

-- =====================================================================================
-- N. anon
-- =====================================================================================
select pg_temp.t_run('N-01 anon select -> 0', 'anon', null, 'select * from public.personnel', 'rows=0');
select pg_temp.t_run('N-02 anon insert into the real unit -> 42501', 'anon', null,
  format($q$insert into public.personnel (unit_id, full_name) values (%L, 'Uji anon')$q$, pg_temp.u('unit')), 'error', 'row-level security', '42501');
select pg_temp.t_run('N-03 anon update -> 0', 'anon', null, $q$update public.personnel set nrp = '999999'$q$, 'rows=0');
select pg_temp.t_run('N-04 anon delete -> 0', 'anon', null, 'delete from public.personnel', 'rows=0');
select pg_temp.t_run('N-05 anon personnel_directory() -> permission denied', 'anon', null, 'select * from public.personnel_directory()', 'error', null, '42501');

-- =====================================================================================
-- P. Post-conditions (owner)
-- =====================================================================================
select pg_temp.t_check('P-01 every real row still exists with identical values (identity updates changed nothing; nothing deleted)',
  (select md5(string_agg(row(x.*)::text, '|' order by x.id)) from public.personnel x where x.id = any ((select ids from t_before)::uuid[]))
    = (select fp from t_before)
  and (select count(*) from public.personnel x where x.id = any ((select ids from t_before)::uuid[])) = (select n from t_before));
select pg_temp.t_check('P-02 real unit = snapshot + D1, D2, D3 (D4 deleted by C-11; no denied insert landed)',
  (select count(*) from public.personnel where unit_id = pg_temp.u('unit')) = (select n from t_before) + 3
  and not exists (select 1 from public.personnel where full_name in ('Uji ditolak', 'Uji timpa', 'Uji salah unit', 'Uji anon', 'Uji timpa lintas unit')));
select pg_temp.t_check('P-03 D1 holds the commander''s values in all 14 columns',
  exists (select 1 from public.personnel where id = pg_temp.u('d1') and unit_id = pg_temp.u('unit')
    and full_name = 'Uji Komandan Ubah D1' and rank_title = 'Kapten Laut (T)' and nrp = '911111/P' and position = 'Uji Jabatan C'
    and department_code = 'EKA' and roster_period = '2026-12-01' and tmt_entry = '111111' and tmt_last_promotion = '121212'
    and birth_place = 'Uji Kota C' and birth_date = '1990-05-06' and education_general = 'Uji S1' and education_military = 'Uji Dikreg'
    and education_professional = 'Uji Suspa' and remarks = 'Uji keterangan C'));
select pg_temp.t_check('P-04 D2 holds the admin''s values (cleared columns NULL)',
  exists (select 1 from public.personnel where id = pg_temp.u('d2') and unit_id = pg_temp.u('unit')
    and full_name = 'Uji Admin Ubah D2' and rank_title = 'Pelda' and nrp is null and position = 'Uji Jabatan A'
    and department_code is null and roster_period = '2026-08-01' and tmt_entry = '030303' and tmt_last_promotion = '040404'
    and birth_place = 'Uji Kota A' and birth_date is null and education_general = 'Uji D3' and education_military = 'Uji Secaba'
    and education_professional = 'Uji Kursus' and remarks is null));
select pg_temp.t_check('P-05 unit B unchanged by the denied cross-unit writes (B1, B2 in unit B; B3 inserted by its own admin)',
  (select count(*) = 3 from public.personnel where unit_id = pg_temp.u('unit_b'))
  and (select count(*) = 2 from public.personnel where id in (pg_temp.u('b1'), pg_temp.u('b2')) and remarks is null));

-- =====================================================================================
-- Result: ONE row (last result set before ROLLBACK)
-- =====================================================================================
select count(*) as total_cases,
       count(*) filter (where pass) as passed,
       count(*) filter (where not pass) as failed,
       coalesce(string_agg(case_no || ' ' || case_name || ' | expected ' || expected || ' | got ' || outcome
                           || coalesce(' | ' || left(detail, 160), ''), E'\n' order by case_no) filter (where not pass), 'none') as failures
from pg_temp.t_results;

ROLLBACK;
