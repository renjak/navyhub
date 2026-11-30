BEGIN;
-- ALNAV DMS 2.1.8 - allow/deny, validation, audit, grant and rollback tests for
--   supabase/migrations/20261130160000_v218_account_identity.sql  (public.admin_update_account_identity)
-- Runs the migration inline (verbatim, between the markers below), then simulates each account with role
-- authenticated/anon/service_role + request.jwt.claims (what PostgREST does) and returns ONE result row with the
-- counts and failures (no names, no personal data).
-- Accounts: the REAL admin, commander and officer profiles of unit 'KRI-ALAMANG-644' are looked up by role (ids only,
-- nothing printed) and are used ONLY as callers: no real profile is ever a target of a successful change (P-01 proves
-- that every real profile row ends byte-identical). Targets and the other roles (second active admin, operator,
-- viewer, inactive admin, admin without unit, accounts of another unit) are FICTIONAL fixtures created inside this
-- transaction (auth.users -> private.handle_new_user -> profiles); the other unit is 'TEST-IDENTITAS-B-ROLLBACK'.
-- EVERYTHING IS ROLLED BACK: the script starts with BEGIN and ends with ROLLBACK (never COMMIT).
-- Run as the project owner role (postgres), e.g. SQL editor or MCP execute_sql, as ONE batch.
-- Fixture ids use the prefix 7e572000-0000-4000-8000-0000000d. The only lasting side effect is sequence advancement
-- (audit_logs.id), which ROLLBACK cannot undo.
-- Confirm afterwards (separate statement): to_regprocedure('public.admin_update_account_identity(uuid,text,text)') is
-- null (before the migration is applied), no auth.users/profiles id like '7e572000-0000-4000-8000-0000000d%', no unit
-- code 'TEST-IDENTITAS-B-ROLLBACK', no audit_logs row with action 'admin_update_account_identity', audit_logs and
-- profiles counts unchanged.
-- Cases: S structure/grants/additive-only fingerprints/no data change, F fixtures, A allowed (Admin edits another
-- account, another Admin, an inactive account, its OWN account; whitespace normalisation incl. Unicode spaces; empty
-- rank -> null; boundaries 2/120/60 counted in characters), U audit rows, V validation, D denied (commander, officer,
-- operator, viewer, inactive Admin, Admin without unit, Admin of another unit, cross-unit target, missing/null target,
-- anon, no JWT subject, service_role without a person; check order; direct UPDATE still refused), P privilege columns
-- and real profiles untouched, Z documented rollback statement (inside a subtransaction) restores every fingerprint.
-- 73 cases. Verification:
--   30 Nov 2026, production project unrczmuesfcelqeesrnp (BEFORE the migration is applied), as ONE execute_sql batch
--     of this file without whole-line comments: 73/73 passed, everything rolled back. Follow-up query: function absent,
--     no fixture auth.users/profiles/units, no audit_logs row with action 'admin_update_account_identity', audit_logs
--     (353), profiles (3) and units (1) counts unchanged.
-- After the migration has been applied the S-00 precondition (function absent) and the inline migration no longer fit;
-- re-run only the F/A/U/V/D/P cases against the applied function (wrap in BEGIN ... ROLLBACK the same way).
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
create temp table t_fp (tag text not null, k text not null, v text, primary key (tag, k));
create temp table t_snap (tag text not null, k text not null, v jsonb, primary key (tag, k));
create temp table t_audit (tag text primary key, n bigint not null);

-- Runs p_sql as p_role and records PASS/FAIL.
--   p_role: 'authenticated' (JWT sub = p_uid), 'nosub' (authenticated without a JWT subject), 'anon',
--           'service' (service_role without subject), 'owner' (no role switch, no JWT).
--   p_expect: 'ok' | 'error' (+ message: exact, or a part when p_partial, and SQLSTATE).
create function pg_temp.t_run(p_case text, p_role text, p_uid uuid, p_sql text, p_expect text, p_msg text default null,
                              p_code text default null, p_partial boolean default false)
returns void
language plpgsql
as $f$
declare
  v_ok boolean := true;
  v_err text;
  v_state text;
  v_pass boolean;
begin
  begin
    if p_role = 'anon' then
      perform set_config('request.jwt.claims', '{"role":"anon"}', true);
      perform set_config('role', 'anon', true);
    elsif p_role = 'authenticated' then
      if p_uid is null then raise exception 'test setup: % has no account id', p_case; end if;
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
    elsif p_role = 'nosub' then
      perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
      perform set_config('role', 'authenticated', true);
    elsif p_role = 'service' then
      perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
      perform set_config('role', 'service_role', true);
    elsif p_role <> 'owner' then
      raise exception 'test setup: unknown role %', p_role;
    end if;
    execute p_sql;
  exception when others then
    v_ok := false;
    v_err := sqlerrm;
    v_state := sqlstate;
  end;
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
  v_pass := case
    when p_expect = 'ok' then v_ok
    when p_expect = 'error' then (not v_ok)
      and (p_msg is null or (case when p_partial then v_err ilike '%' || p_msg || '%' else v_err = p_msg end))
      and (p_code is null or v_state = p_code)
    else false
  end;
  insert into pg_temp.t_results (case_name, expected, outcome, pass, detail)
  values (p_case,
          p_expect || coalesce(' ' || p_code, '') || coalesce(' [' || p_msg || ']', ''),
          case when v_ok then 'ok' else 'error ' || coalesce(v_state, '') end,
          v_pass,
          case when v_ok then null else left(v_err, 200) end);
end
$f$;

-- One call of the function under test as p_role / p_uid (arguments quoted with %L; null stays NULL).
create function pg_temp.t_call(p_case text, p_role text, p_uid uuid, p_target uuid, p_name text, p_rank text,
                               p_expect text, p_msg text default null, p_code text default null, p_partial boolean default false)
returns void
language plpgsql
as $f$
begin
  perform pg_temp.t_run(p_case, p_role, p_uid,
    format('select public.admin_update_account_identity(%L::uuid, %L::text, %L::text)', p_target, p_name, p_rank),
    p_expect, p_msg, p_code, p_partial);
end
$f$;

create function pg_temp.t_check(p_case text, p_ok boolean, p_detail text default null)
returns void
language sql
as $f$
  insert into pg_temp.t_results (case_name, expected, outcome, pass, detail)
  values (p_case, 'true', coalesce(p_ok::text, 'null'), coalesce(p_ok, false), p_detail);
$f$;

create function pg_temp.u(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.t_ids where k = p_k $f$;

-- current profile row as jsonb
create function pg_temp.pr(p_id uuid) returns jsonb language sql stable as $f$
  select to_jsonb(p) from public.profiles p where p.id = p_id
$f$;

-- profile row without the three columns the function may change
create function pg_temp.priv(p_id uuid) returns jsonb language sql stable as $f$
  select to_jsonb(p) - 'full_name' - 'rank_title' - 'updated_at' from public.profiles p where p.id = p_id
$f$;

create function pg_temp.snap(p_tag text, p_k text) returns void language sql as $f$
  insert into pg_temp.t_snap (tag, k, v) values (p_tag, p_k, pg_temp.pr(pg_temp.u(p_k)))
  on conflict (tag, k) do update set v = excluded.v
$f$;
create function pg_temp.snapv(p_tag text, p_k text) returns jsonb language sql stable as $f$
  select v from pg_temp.t_snap where tag = p_tag and k = p_k
$f$;

create function pg_temp.audit_n() returns bigint language sql stable as $f$
  select count(*) from public.audit_logs where action = 'admin_update_account_identity'
$f$;

-- latest audit row of this function as jsonb (without id/created_at)
create function pg_temp.last_audit() returns jsonb language sql stable as $f$
  select to_jsonb(a) - 'id' - 'created_at' from public.audit_logs a
  where a.action = 'admin_update_account_identity' order by a.id desc limit 1
$f$;

-- Fingerprints of every policy, function (public/private), table ACL/RLS flag, column ACL, trigger, column, index and
-- constraint, EXCLUDING the object of this migration (public.admin_update_account_identity).
-- Equal before/after = additive only; equal before/after the rollback statement = fully reversible.
create function pg_temp.t_take(p_tag text) returns void language plpgsql as $f$
begin
  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'policies', md5(coalesce(string_agg(c.oid::regclass::text || ':' || pol.polname || ':' || pol.polcmd::text || ':'
           || pol.polpermissive::text || ':' || pol.polroles::text || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '')
           || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '|'
           order by c.oid::regclass::text collate "C", pol.polname collate "C"), ''))
  from pg_policy pol join pg_class c on c.oid = pol.polrelid;

  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'functions', md5(string_agg(n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):'
           || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '') || ':' || p.prosecdef::text || ':' || coalesce(p.proconfig::text, ''), '|'
           order by n.nspname collate "C", p.proname collate "C", pg_get_function_identity_arguments(p.oid) collate "C"))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and not (n.nspname = 'public' and p.proname = 'admin_update_account_identity');

  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'tables', md5(string_agg(c.relnamespace::regnamespace::text || '.' || c.relname || ':' || coalesce(c.relacl::text, '') || ':'
           || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '|'
           order by c.relnamespace::regnamespace::text collate "C", c.relname collate "C"))
  from pg_class c
  where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind in ('r', 'v', 'm', 'p');

  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'column_acl', md5(coalesce(string_agg(c.oid::regclass::text || '.' || a.attname || ':' || a.attacl::text, '|'
           order by c.oid::regclass::text collate "C", a.attnum), ''))
  from pg_attribute a join pg_class c on c.oid = a.attrelid
  where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and a.attnum > 0 and not a.attisdropped and a.attacl is not null;

  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'triggers', md5(coalesce(string_agg(c.oid::regclass::text || ':' || t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, '|'
           order by c.oid::regclass::text collate "C", t.tgname collate "C"), ''))
  from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where not t.tgisinternal;

  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'columns', md5(string_agg(table_schema || '.' || table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':'
           || coalesce(column_default, ''), '|' order by table_schema collate "C", table_name collate "C", ordinal_position))
  from information_schema.columns
  where table_schema in ('public', 'private');

  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'indexes', md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || pg_get_indexdef(i.indexrelid), '|'
           order by n.nspname collate "C", c.relname collate "C"), ''))
  from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private');

  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'constraints', md5(coalesce(string_agg(con.conrelid::regclass::text || ':' || con.conname || ':' || pg_get_constraintdef(con.oid), '|'
           order by con.conrelid::regclass::text collate "C", con.conname collate "C"), ''))
  from pg_constraint con join pg_class c on c.oid = con.conrelid
  where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace);
end
$f$;

create function pg_temp.fp_diff(p_a text, p_b text) returns text language sql stable as $f$
  select coalesce(string_agg(a.k, ',' order by a.k), '')
  from pg_temp.t_fp a full join pg_temp.t_fp b on b.k = a.k and b.tag = p_b
  where a.tag = p_a and (b.v is null or a.v is distinct from b.v)
$f$;

-- md5 of every profiles row (data fingerprint; nothing printed)
create function pg_temp.profiles_md5() returns text language sql stable as $f$
  select md5(coalesce(string_agg(to_jsonb(p)::text, '|' order by p.id), '')) from public.profiles p
$f$;

-- =====================================================================================
-- Real unit and accounts (ids only; looked up by role; no names). Used only as callers.
-- =====================================================================================
insert into t_ids (k, id) select 'unit', u.id from public.units u where u.code = 'KRI-ALAMANG-644';
insert into t_ids (k, id)
select 'admin', p.id from public.profiles p where p.role = 'admin' and p.is_active and p.unit_id = pg_temp.u('unit') order by p.created_at limit 1;
insert into t_ids (k, id)
select 'commander', p.id from public.profiles p where p.role = 'commander' and p.is_active and p.unit_id = pg_temp.u('unit') order by p.created_at limit 1;
insert into t_ids (k, id)
select 'officer', p.id from public.profiles p where p.role = 'officer' and p.is_active and p.unit_id = pg_temp.u('unit') order by p.created_at limit 1;
insert into t_ids (k, id) values
  ('unit_b',       '7e572000-0000-4000-8000-0000000db170'),
  ('admin2',       '7e572000-0000-4000-8000-0000000d0001'),
  ('operator',     '7e572000-0000-4000-8000-0000000d0004'),
  ('viewer',       '7e572000-0000-4000-8000-0000000d0005'),
  ('adm_inactive', '7e572000-0000-4000-8000-0000000d0007'),
  ('adm_nounit',   '7e572000-0000-4000-8000-0000000d0008'),
  ('admin_b',      '7e572000-0000-4000-8000-0000000db001'),
  ('viewer_b',     '7e572000-0000-4000-8000-0000000db003'),
  ('missing',      '7e572000-0000-4000-8000-0000000d0fff');

select pg_temp.t_check('S-00 real unit KRI-ALAMANG-644 and its active admin, commander and officer found; function absent before the migration',
  (select count(*) = 4 from t_ids where k in ('unit', 'admin', 'commander', 'officer') and id is not null)
  and to_regprocedure('public.admin_update_account_identity(uuid,text,text)') is null);

select pg_temp.t_take('before');
insert into t_fp (tag, k, v) values ('data_before', 'profiles', pg_temp.profiles_md5());
insert into t_audit (tag, n) values ('all_before', (select count(*) from public.audit_logs));
select pg_temp.snap('real', 'admin');
select pg_temp.snap('real', 'commander');
select pg_temp.snap('real', 'officer');

-- ===================================================================================== migration (verbatim)
-- ----------------------------------------------------------------------------------- 20261130160000_v218_account_identity.sql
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
  select * into actor from public.profiles where id = (select auth.uid());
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
  'ALNAV DMS 2.1.8: the active Admin changes full_name and rank_title of an account of the same unit (own account '
  'included). Normalises whitespace, validates (name 2..120, rank <= 60, empty rank -> null), audits. No privilege '
  'column is changed.';

revoke all on function public.admin_update_account_identity(uuid, text, text) from public, anon;
grant execute on function public.admin_update_account_identity(uuid, text, text) to authenticated;
-- ===================================================================================== end of migration

select pg_temp.t_take('after');
insert into t_fp (tag, k, v) values ('data_after', 'profiles', pg_temp.profiles_md5());

-- =====================================================================================
-- S. Structure, grants, additive only, no data change
-- =====================================================================================
select pg_temp.t_check('S-01 function exists: plpgsql, SECURITY DEFINER, search_path empty, volatile, returns void, args (uuid, text, text)',
  (select p.prosecdef and p.proconfig = array['search_path=""'] and p.prorettype = 'void'::regtype and p.provolatile = 'v'
          and l.lanname = 'plpgsql'
          and pg_get_function_identity_arguments(p.oid) = 'p_profile_id uuid, p_full_name text, p_rank_title text'
     from pg_proc p join pg_language l on l.oid = p.prolang
    where p.oid = 'public.admin_update_account_identity(uuid,text,text)'::regprocedure));
select pg_temp.t_check('S-02 EXECUTE: authenticated yes; anon no; no PUBLIC grant',
  has_function_privilege('authenticated', 'public.admin_update_account_identity(uuid,text,text)', 'execute')
  and not has_function_privilege('anon', 'public.admin_update_account_identity(uuid,text,text)', 'execute')
  and not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   where p.oid = 'public.admin_update_account_identity(uuid,text,text)'::regprocedure and a.grantee = 0));
select pg_temp.t_check('S-03 additive only: every pre-existing policy, function, table ACL/RLS flag, column ACL, trigger, column, index and constraint is unchanged',
  pg_temp.fp_diff('before', 'after') = '' and (select count(*) = 8 from t_fp where tag = 'after'),
  nullif(pg_temp.fp_diff('before', 'after'), ''));
select pg_temp.t_check('S-04 the migration changes no data: every profiles row identical, no audit row written',
  (select v from t_fp where tag = 'data_before' and k = 'profiles') = (select v from t_fp where tag = 'data_after' and k = 'profiles')
  and (select count(*) from public.audit_logs) = (select n from t_audit where tag = 'all_before'));
select pg_temp.t_check('S-05 profiles stays narrow: authenticated may still UPDATE only role and updated_at (not full_name/rank_title); RLS on',
  has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE')
  and has_column_privilege('authenticated', 'public.profiles', 'updated_at', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.profiles', 'full_name', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.profiles', 'rank_title', 'UPDATE')
  and not has_column_privilege('authenticated', 'public.profiles', 'is_active', 'UPDATE')
  and not has_column_privilege('anon', 'public.profiles', 'full_name', 'UPDATE')
  and (select c.relrowsecurity from pg_class c where c.oid = 'public.profiles'::regclass));

-- =====================================================================================
-- Fixtures (fictional; one throwaway unit B; all rolled back)
-- =====================================================================================
insert into public.units (id, code, name) values (pg_temp.u('unit_b'), 'TEST-IDENTITAS-B-ROLLBACK', 'Unit uji identitas akun B (rollback)');

insert into auth.users (id, aud, role, email, raw_user_meta_data)
select t.id, 'authenticated', 'authenticated', f.email, jsonb_build_object('full_name', f.full_name)
from (values
  ('admin2',       'identitas-admin2-a@test.invalid',          'Uji Admin Kedua A'),
  ('operator',     'identitas-operator-a@test.invalid',        'Uji Operator A'),
  ('viewer',       'identitas-viewer-a@test.invalid',          'Uji Viewer A'),
  ('adm_inactive', 'identitas-admin-nonaktif-a@test.invalid',  'Uji Admin Nonaktif A'),
  ('adm_nounit',   'identitas-admin-tanpa-unit@test.invalid',  'Uji Admin Tanpa Unit'),
  ('admin_b',      'identitas-admin-b@test.invalid',           'Uji Admin B'),
  ('viewer_b',     'identitas-viewer-b@test.invalid',          'Uji Viewer B')
) as f(k, email, full_name)
join t_ids t on t.k = f.k;

update public.profiles p
   set unit_id = f.unit_id, role = f.role::public.navyhub_role, is_active = f.is_active, rank_title = f.rank_title,
       department_code = f.dept, is_department_head = f.head, stock_classes = f.classes,
       created_at = '2026-01-01T00:00:00Z', updated_at = '2026-01-01T00:00:00Z'
from (values
  ('admin2',       pg_temp.u('unit'),   'admin',    true,  'Mayor Laut (P)', null::text, false, array['I','III','IV','V','VIII','IX']),
  ('operator',     pg_temp.u('unit'),   'operator', true,  'Kopda',          'OPS',      true,  array['I','V']),
  ('viewer',       pg_temp.u('unit'),   'viewer',   true,  'Pratu',          'LOG',      false, array['I','IX']),
  ('adm_inactive', pg_temp.u('unit'),   'admin',    false, null,             null,       false, array['I']),
  ('adm_nounit',   null::uuid,          'admin',    true,  null,             null,       false, array['I']),
  ('admin_b',      pg_temp.u('unit_b'), 'admin',    true,  null,             null,       false, array['I']),
  ('viewer_b',     pg_temp.u('unit_b'), 'viewer',   true,  'Serda',          null,       false, array['I'])
) as f(k, unit_id, role, is_active, rank_title, dept, head, classes)
join t_ids t on t.k = f.k
where p.id = t.id;

select pg_temp.snap('fixture', k) from t_ids where k in ('admin2', 'operator', 'viewer', 'adm_inactive', 'adm_nounit', 'admin_b', 'viewer_b');

select pg_temp.t_check('F-01 fixtures: 7 fictional profiles with the intended role/active/unit/department/stock classes; missing id absent',
  (select count(*) = 7 from public.profiles p join t_ids t on t.id = p.id
    where (t.k = 'admin2' and p.role = 'admin' and p.is_active and p.unit_id = pg_temp.u('unit'))
       or (t.k = 'operator' and p.role = 'operator' and p.is_active and p.unit_id = pg_temp.u('unit') and p.department_code = 'OPS'
           and p.is_department_head and p.stock_classes = array['I','V'] and p.can_access_class_v and p.rank_title = 'Kopda')
       or (t.k = 'viewer' and p.role = 'viewer' and p.is_active and p.unit_id = pg_temp.u('unit') and p.department_code = 'LOG' and p.rank_title = 'Pratu')
       or (t.k = 'adm_inactive' and p.role = 'admin' and not p.is_active and p.unit_id = pg_temp.u('unit'))
       or (t.k = 'adm_nounit' and p.role = 'admin' and p.is_active and p.unit_id is null)
       or (t.k = 'admin_b' and p.role = 'admin' and p.is_active and p.unit_id = pg_temp.u('unit_b'))
       or (t.k = 'viewer_b' and p.role = 'viewer' and p.is_active and p.unit_id = pg_temp.u('unit_b')))
  and not exists (select 1 from public.profiles where id = pg_temp.u('missing'))
  and pg_temp.audit_n() = 0);

-- =====================================================================================
-- A. Allowed (+ U audit rows)
-- =====================================================================================
insert into t_audit (tag, n) values ('a_start', pg_temp.audit_n());
select pg_temp.t_call('A-01 real Admin renames another account of the unit (operator), with messy whitespace', 'authenticated', pg_temp.u('admin'),
  pg_temp.u('operator'), E'  Budi \t  Santoso\n ', E' Serma  Laut\t(E) ', 'ok');
select pg_temp.t_check('A-02 operator: full_name "Budi Santoso", rank_title "Serma Laut (E)" (runs collapsed, trimmed), updated_at = now()',
  (select p.full_name = 'Budi Santoso' and p.rank_title = 'Serma Laut (E)' and p.updated_at = now()
     from public.profiles p where p.id = pg_temp.u('operator')));
select pg_temp.t_check('A-03 operator: role, is_active, unit_id, department_code, is_department_head, stock_classes, can_access_class_v, created_at unchanged',
  pg_temp.priv(pg_temp.u('operator')) = pg_temp.snapv('fixture', 'operator') - 'full_name' - 'rank_title' - 'updated_at');
select pg_temp.t_check('U-01 exactly one audit row: action, table, record = target, actor = real Admin, unit A, old/new full_name + rank_title only',
  pg_temp.audit_n() = (select n from t_audit where tag = 'a_start') + 1
  and pg_temp.last_audit() = jsonb_build_object(
        'unit_id', pg_temp.u('unit'), 'actor_id', pg_temp.u('admin'), 'action', 'admin_update_account_identity',
        'table_name', 'profiles', 'record_id', pg_temp.u('operator')::text,
        'old_data', jsonb_build_object('full_name', 'Uji Operator A', 'rank_title', 'Kopda'),
        'new_data', jsonb_build_object('full_name', 'Budi Santoso', 'rank_title', 'Serma Laut (E)')),
  left(pg_temp.last_audit()::text, 200));

select pg_temp.t_call('A-04 real Admin: rank of only spaces/tabs becomes null', 'authenticated', pg_temp.u('admin'),
  pg_temp.u('viewer'), 'Uji Viewer Baru', E'  \t  ', 'ok');
select pg_temp.t_check('A-05 viewer: full_name "Uji Viewer Baru", rank_title NULL; audit old rank "Pratu" -> new null',
  (select p.full_name = 'Uji Viewer Baru' and p.rank_title is null from public.profiles p where p.id = pg_temp.u('viewer'))
  and pg_temp.last_audit()->'old_data' = jsonb_build_object('full_name', 'Uji Viewer A', 'rank_title', 'Pratu')
  and pg_temp.last_audit()->'new_data' = jsonb_build_object('full_name', 'Uji Viewer Baru', 'rank_title', null));
select pg_temp.t_call('A-06 real Admin: rank NULL stays null; Unicode spaces (U+00A0, U+3000) in the name collapse to one space', 'authenticated', pg_temp.u('admin'),
  pg_temp.u('viewer'), 'Ani' || chr(160) || chr(12288) || ' Lestari' || chr(160), null, 'ok');
select pg_temp.t_check('A-07 viewer: full_name "Ani Lestari", rank_title NULL',
  (select p.full_name = 'Ani Lestari' and p.rank_title is null from public.profiles p where p.id = pg_temp.u('viewer')));
select pg_temp.t_call('A-08 an Admin edits its OWN account (second active Admin of the unit, fictional)', 'authenticated', pg_temp.u('admin2'),
  pg_temp.u('admin2'), ' Admin   Kedua ', 'Letkol Laut (P)', 'ok');
select pg_temp.t_check('A-09 own account changed (identity only; still active admin of unit A); audit actor = record = self',
  (select p.full_name = 'Admin Kedua' and p.rank_title = 'Letkol Laut (P)' and p.role = 'admin' and p.is_active and p.unit_id = pg_temp.u('unit')
     from public.profiles p where p.id = pg_temp.u('admin2'))
  and pg_temp.priv(pg_temp.u('admin2')) = pg_temp.snapv('fixture', 'admin2') - 'full_name' - 'rank_title' - 'updated_at'
  and (pg_temp.last_audit()->>'actor_id')::uuid = pg_temp.u('admin2') and pg_temp.last_audit()->>'record_id' = pg_temp.u('admin2')::text);
select pg_temp.t_call('A-10 real Admin edits another Admin account of the unit (identity only)', 'authenticated', pg_temp.u('admin'),
  pg_temp.u('admin2'), 'Admin Kedua Diubah', 'Kolonel Laut (P)', 'ok');
select pg_temp.t_call('A-11 real Admin edits an INACTIVE account of the unit (it stays inactive)', 'authenticated', pg_temp.u('admin'),
  pg_temp.u('adm_inactive'), 'Admin Nonaktif Diubah', 'Kapten Laut (E)', 'ok');
select pg_temp.t_check('A-12 second Admin and inactive Admin: new identity; role/is_active/unit/department/stock classes unchanged',
  (select p.full_name = 'Admin Kedua Diubah' and p.rank_title = 'Kolonel Laut (P)' from public.profiles p where p.id = pg_temp.u('admin2'))
  and (select p.full_name = 'Admin Nonaktif Diubah' and p.rank_title = 'Kapten Laut (E)' and not p.is_active
         from public.profiles p where p.id = pg_temp.u('adm_inactive'))
  and pg_temp.priv(pg_temp.u('admin2')) = pg_temp.snapv('fixture', 'admin2') - 'full_name' - 'rank_title' - 'updated_at'
  and pg_temp.priv(pg_temp.u('adm_inactive')) = pg_temp.snapv('fixture', 'adm_inactive') - 'full_name' - 'rank_title' - 'updated_at');
select pg_temp.t_call('A-13 boundary: name of exactly 2 characters accepted', 'authenticated', pg_temp.u('admin'),
  pg_temp.u('operator'), 'Ab', 'Kopda', 'ok');
select pg_temp.t_call('A-14 boundary: name of exactly 120 characters and rank of exactly 60 accepted', 'authenticated', pg_temp.u('admin'),
  pg_temp.u('operator'), repeat('n', 120), repeat('r', 60), 'ok');
select pg_temp.t_check('A-15 120/60 stored as given',
  (select char_length(p.full_name) = 120 and char_length(p.rank_title) = 60 from public.profiles p where p.id = pg_temp.u('operator')));
select pg_temp.t_call('A-16 boundary counted in characters, not bytes: 120 x "É" accepted', 'authenticated', pg_temp.u('admin'),
  pg_temp.u('operator'), repeat('É', 120), null, 'ok');
select pg_temp.t_call('A-17 rank 29 + many spaces + 30 characters normalises to exactly 60 -> accepted', 'authenticated', pg_temp.u('admin'),
  pg_temp.u('operator'), 'Budi Santoso', repeat('a', 29) || E' \t\n  ' || repeat('b', 30), 'ok');
select pg_temp.t_call('A-18 name "A" + 200 spaces + "B" normalises to "A B" (3 characters) -> accepted', 'authenticated', pg_temp.u('admin'),
  pg_temp.u('viewer'), 'A' || repeat(' ', 200) || 'B', 'Pratu', 'ok');
select pg_temp.t_check('A-19 results of A-16..A-18 stored normalised',
  (select p.full_name = 'Budi Santoso' and p.rank_title = repeat('a', 29) || ' ' || repeat('b', 30) from public.profiles p where p.id = pg_temp.u('operator'))
  and (select p.full_name = 'A B' and p.rank_title = 'Pratu' from public.profiles p where p.id = pg_temp.u('viewer')));
select pg_temp.t_call('A-20 the same values again are accepted (no error)', 'authenticated', pg_temp.u('admin'),
  pg_temp.u('viewer'), 'A B', 'Pratu', 'ok');
select pg_temp.t_check('U-02 one audit row per successful call (12 so far: A-01, A-04, A-06, A-08, A-10, A-11, A-13, A-14, A-16, A-17, A-18, A-20); all for unit A',
  pg_temp.audit_n() = (select n from t_audit where tag = 'a_start') + 12
  and (select bool_and(a.unit_id = pg_temp.u('unit') and a.table_name = 'profiles'
                       and (select array_agg(k order by k) from jsonb_object_keys(a.old_data) k) = array['full_name', 'rank_title']
                       and (select array_agg(k order by k) from jsonb_object_keys(a.new_data) k) = array['full_name', 'rank_title'])
         from public.audit_logs a where a.action = 'admin_update_account_identity'));

-- =====================================================================================
-- V. Validation (real Admin -> operator; nothing may change)
-- =====================================================================================
select pg_temp.snap('v_start', 'operator');
insert into t_audit (tag, n) values ('v_start', pg_temp.audit_n());
select pg_temp.t_call('V-01 empty name -> 22023', 'authenticated', pg_temp.u('admin'), pg_temp.u('operator'), '', 'Kopda',
  'error', 'Nama akun wajib diisi (2–120 karakter).', '22023');
select pg_temp.t_call('V-02 name of only whitespace -> 22023', 'authenticated', pg_temp.u('admin'), pg_temp.u('operator'), E' \t\n ' || chr(160), 'Kopda',
  'error', 'Nama akun wajib diisi (2–120 karakter).', '22023');
select pg_temp.t_call('V-03 name NULL -> 22023', 'authenticated', pg_temp.u('admin'), pg_temp.u('operator'), null, 'Kopda',
  'error', 'Nama akun wajib diisi (2–120 karakter).', '22023');
select pg_temp.t_call('V-04 name of 1 character (after trimming " A ") -> 22023', 'authenticated', pg_temp.u('admin'), pg_temp.u('operator'), ' A ', 'Kopda',
  'error', 'Nama akun wajib diisi (2–120 karakter).', '22023');
select pg_temp.t_call('V-05 name of 121 characters -> 22023', 'authenticated', pg_temp.u('admin'), pg_temp.u('operator'), repeat('n', 121), 'Kopda',
  'error', 'Nama akun wajib diisi (2–120 karakter).', '22023');
select pg_temp.t_call('V-06 name of 121 x "É" -> 22023', 'authenticated', pg_temp.u('admin'), pg_temp.u('operator'), repeat('É', 121), 'Kopda',
  'error', 'Nama akun wajib diisi (2–120 karakter).', '22023');
select pg_temp.t_call('V-07 rank of 61 characters -> 22023', 'authenticated', pg_temp.u('admin'), pg_temp.u('operator'), 'Budi Santoso', repeat('r', 61),
  'error', 'Pangkat maksimal 60 karakter.', '22023');
select pg_temp.t_call('V-08 rank 30 + spaces + 30 normalises to 61 -> 22023', 'authenticated', pg_temp.u('admin'), pg_temp.u('operator'), 'Budi Santoso',
  repeat('a', 30) || '    ' || repeat('b', 30), 'error', 'Pangkat maksimal 60 karakter.', '22023');
select pg_temp.t_call('V-09 both invalid -> the name error comes first', 'authenticated', pg_temp.u('admin'), pg_temp.u('operator'), '', repeat('r', 61),
  'error', 'Nama akun wajib diisi (2–120 karakter).', '22023');
select pg_temp.t_check('V-10 refused input changed nothing (operator row identical, no audit row)',
  pg_temp.pr(pg_temp.u('operator')) = pg_temp.snapv('v_start', 'operator')
  and pg_temp.audit_n() = (select n from t_audit where tag = 'v_start'));

-- =====================================================================================
-- D. Denied callers and targets (nothing may change)
-- =====================================================================================
select pg_temp.snap('d_start', k) from t_ids where k in ('admin2', 'operator', 'viewer', 'adm_inactive', 'adm_nounit', 'admin_b', 'viewer_b');
insert into t_audit (tag, n) values ('d_start', pg_temp.audit_n());
select pg_temp.t_call('D-01 Komandan edits another account -> 42501', 'authenticated', pg_temp.u('commander'), pg_temp.u('operator'), 'Nama Baru', 'Serka',
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-02 Komandan edits own account -> 42501', 'authenticated', pg_temp.u('commander'), pg_temp.u('commander'), 'Nama Baru', 'Kolonel',
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-03 Komandan edits the Admin -> 42501', 'authenticated', pg_temp.u('commander'), pg_temp.u('admin'), 'Nama Baru', null,
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-04 officer edits another account -> 42501', 'authenticated', pg_temp.u('officer'), pg_temp.u('operator'), 'Nama Baru', null,
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-05 officer edits own account -> 42501', 'authenticated', pg_temp.u('officer'), pg_temp.u('officer'), 'Nama Baru', null,
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-06 operator edits own account -> 42501', 'authenticated', pg_temp.u('operator'), pg_temp.u('operator'), 'Nama Baru', null,
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-07 viewer edits own account -> 42501', 'authenticated', pg_temp.u('viewer'), pg_temp.u('viewer'), 'Nama Baru', null,
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-08 viewer edits the Admin -> 42501', 'authenticated', pg_temp.u('viewer'), pg_temp.u('admin'), 'Nama Baru', null,
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-09 inactive Admin edits another account -> 42501', 'authenticated', pg_temp.u('adm_inactive'), pg_temp.u('operator'), 'Nama Baru', null,
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-10 inactive Admin edits own account -> 42501', 'authenticated', pg_temp.u('adm_inactive'), pg_temp.u('adm_inactive'), 'Nama Baru', null,
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-11 Admin without unit -> 42501', 'authenticated', pg_temp.u('adm_nounit'), pg_temp.u('operator'), 'Nama Baru', null,
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-12 Admin without unit edits own account -> 42501', 'authenticated', pg_temp.u('adm_nounit'), pg_temp.u('adm_nounit'), 'Nama Baru', null,
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-13 Admin of another unit edits a unit A account -> P0002', 'authenticated', pg_temp.u('admin_b'), pg_temp.u('operator'), 'Nama Baru', null,
  'error', 'Akun tidak ditemukan di satuan ini.', 'P0002');
select pg_temp.t_call('D-14 Admin of another unit edits the real Admin -> P0002', 'authenticated', pg_temp.u('admin_b'), pg_temp.u('admin'), 'Nama Baru', null,
  'error', 'Akun tidak ditemukan di satuan ini.', 'P0002');
select pg_temp.t_call('D-15 real Admin edits an account of another unit -> P0002', 'authenticated', pg_temp.u('admin'), pg_temp.u('viewer_b'), 'Nama Baru', null,
  'error', 'Akun tidak ditemukan di satuan ini.', 'P0002');
select pg_temp.t_call('D-16 real Admin edits an Admin without unit -> P0002', 'authenticated', pg_temp.u('admin'), pg_temp.u('adm_nounit'), 'Nama Baru', null,
  'error', 'Akun tidak ditemukan di satuan ini.', 'P0002');
select pg_temp.t_call('D-17 unknown account id -> P0002', 'authenticated', pg_temp.u('admin'), pg_temp.u('missing'), 'Nama Baru', null,
  'error', 'Akun tidak ditemukan di satuan ini.', 'P0002');
select pg_temp.t_call('D-18 account id NULL -> P0002', 'authenticated', pg_temp.u('admin'), null, 'Nama Baru', null,
  'error', 'Akun tidak ditemukan di satuan ini.', 'P0002');
select pg_temp.t_call('D-19 anon -> permission denied for the function (42501)', 'anon', null, pg_temp.u('operator'), 'Nama Baru', null,
  'error', 'permission denied for function admin_update_account_identity', '42501', true);
select pg_temp.t_call('D-20 authenticated without JWT subject -> 42501', 'nosub', null, pg_temp.u('operator'), 'Nama Baru', null,
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-21 service_role without a person -> 42501 (no server bypass of the Admin check)', 'service', null, pg_temp.u('operator'), 'Nama Baru', null,
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-22 order: a non-Admin with an invalid name gets 42501 (caller checked first)', 'authenticated', pg_temp.u('viewer'), pg_temp.u('viewer'), '', null,
  'error', 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.', '42501');
select pg_temp.t_call('D-23 order: Admin of another unit with an invalid name gets P0002 (target checked before input)', 'authenticated', pg_temp.u('admin_b'),
  pg_temp.u('operator'), '', repeat('r', 61), 'error', 'Akun tidak ditemukan di satuan ini.', 'P0002');
select pg_temp.t_run('D-24 direct UPDATE of full_name by the real Admin is still refused (column grants not widened)', 'authenticated', pg_temp.u('admin'),
  format('update public.profiles set full_name = %L where id = %L', 'Langsung', pg_temp.u('operator')), 'error', 'permission denied', '42501', true);
select pg_temp.t_run('D-25 direct UPDATE of rank_title by the Komandan is still refused', 'authenticated', pg_temp.u('commander'),
  format('update public.profiles set rank_title = %L where id = %L', 'Langsung', pg_temp.u('commander')), 'error', 'permission denied', '42501', true);
select pg_temp.t_check('D-26 denied calls changed nothing: every fixture row identical, no audit row',
  (select bool_and(pg_temp.pr(t.id) = pg_temp.snapv('d_start', t.k)) from t_ids t
    where t.k in ('admin2', 'operator', 'viewer', 'adm_inactive', 'adm_nounit', 'admin_b', 'viewer_b'))
  and pg_temp.audit_n() = (select n from t_audit where tag = 'd_start'));

-- =====================================================================================
-- P. Privilege columns of every fixture and every real profile
-- =====================================================================================
select pg_temp.t_check('P-01 real admin, commander and officer profile rows are byte-identical to the start (never a target)',
  pg_temp.pr(pg_temp.u('admin')) = pg_temp.snapv('real', 'admin')
  and pg_temp.pr(pg_temp.u('commander')) = pg_temp.snapv('real', 'commander')
  and pg_temp.pr(pg_temp.u('officer')) = pg_temp.snapv('real', 'officer'));
select pg_temp.t_check('P-02 every fixture: role, is_active, unit_id, department_code, is_department_head, stock_classes, can_access_class_v, created_at unchanged',
  (select bool_and(pg_temp.priv(t.id) = pg_temp.snapv('fixture', t.k) - 'full_name' - 'rank_title' - 'updated_at') from t_ids t
    where t.k in ('admin2', 'operator', 'viewer', 'adm_inactive', 'adm_nounit', 'admin_b', 'viewer_b')));
select pg_temp.t_check('P-03 accounts never targeted successfully keep their whole row (adm_nounit, admin_b, viewer_b)',
  (select bool_and(pg_temp.pr(t.id) = pg_temp.snapv('fixture', t.k)) from t_ids t where t.k in ('adm_nounit', 'admin_b', 'viewer_b')));
select pg_temp.t_check('P-04 audit rows of this function exist only for unit A fixture targets (never a real profile, never unit B)',
  not exists (select 1 from public.audit_logs a where a.action = 'admin_update_account_identity'
               and (a.record_id not in (select t.id::text from t_ids t where t.k in ('admin2', 'operator', 'viewer', 'adm_inactive'))
                    or a.unit_id is distinct from pg_temp.u('unit'))));

-- =====================================================================================
-- Z. The documented rollback statement (run in a subtransaction that is undone afterwards)
-- =====================================================================================
do $z$
declare
  v_audit_before bigint := pg_temp.audit_n();
  v_gone boolean;
  v_diff text;
  v_audit_after bigint;
  v_fps int;
begin
  begin
    drop function if exists public.admin_update_account_identity(uuid, text, text);
    perform pg_temp.t_take('rolled_back');
    v_gone := to_regprocedure('public.admin_update_account_identity(uuid,text,text)') is null
              and not exists (select 1 from pg_proc where proname = 'admin_update_account_identity');
    v_diff := pg_temp.fp_diff('before', 'rolled_back');
    v_fps := (select count(*) from pg_temp.t_fp where tag = 'rolled_back');
    v_audit_after := pg_temp.audit_n();
    raise exception using errcode = 'P0001', message = 'undo rollback test';
  exception
    when sqlstate 'P0001' then
      null;
    when others then
      v_gone := false;
      v_diff := 'error ' || sqlstate || ': ' || left(sqlerrm, 120);
  end;
  perform pg_temp.t_check('Z-01 rollback statement removes the function', v_gone);
  perform pg_temp.t_check('Z-02 after the rollback statement every fingerprint equals the state before the migration',
    v_diff = '' and v_fps = 8, nullif(v_diff, ''));
  perform pg_temp.t_check('Z-03 audit_logs history of the function is kept by the rollback (no audit row deleted)',
    v_audit_after = v_audit_before and v_audit_before > 0);
  perform pg_temp.t_check('Z-04 the rollback test itself was undone (function exists again)',
    to_regprocedure('public.admin_update_account_identity(uuid,text,text)') is not null);
end
$z$;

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
