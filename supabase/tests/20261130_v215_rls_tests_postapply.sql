BEGIN;
-- ALNAV DMS 2.1.5 - POST-APPLY variant of supabase/tests/20261130_v215_rls_tests.sql.
-- Verifies the LIVE objects of the three 2.1.5 migrations on a project where they are ALREADY applied:
--   v215_readiness_night_notices = supabase/migrations/20261130120000_v215_readiness_night_notices.sql
--                                  (readiness_reports, night_orders, night_order_acks, crew_notices)
--   v215_resupply_reference      = supabase/migrations/20261130120100_v215_resupply_reference.sql
--                                  (resupply_plans, resupply_plan_items, liferafts, tide_entries)
--   v215_sensor_readings         = supabase/migrations/20261130120200_v215_sensor_readings.sql
--                                  (vessel_sensor_readings, ingest_vessel_sensor)
-- The pre-apply script runs the three migrations inline, which fails once the objects exist. Differences:
--   * the inline "migrations (verbatim)" section and the pre-migration fingerprint snapshot are removed;
--   * S-07 (additive only) cannot compare with a pre-migration snapshot any more; it asserts the live state:
--     the objects that are not part of 2.1.5 have exactly the counts measured on production right before
--     the apply (public/private relations 127, public/private functions 28, policies 85, triggers 30), and
--     ingest_vessel_gps is still executable by postgres and service_role only;
--   * S-10 / S-11 added: the 14 live function bodies are byte-identical to the repo migration files (md5 of
--     pg_proc.prosrc), and the three migrations are recorded in supabase_migrations.schema_migrations under
--     their names, with the md5 of the recorded statements equal to the md5 of the repo files;
--   * S-01..S-06, S-08, S-09 already assert the live catalog (nine tables with RLS, grants, policy and
--     trigger sets, function settings and ACLs, readiness unique index and division CHECK): unchanged;
--   * every behavioural allow/deny case is unchanged: R readiness (incl. divisions R-V* and withdraw
--     R-W*), N/NA night orders + acknowledgements, C crew notices, P/PI resupply (incl. withdraw P-W*),
--     L liferafts, T tide entries, V sensor ingest (right/wrong/absent token, out-of-range values, no client
--     writes), X cross-unit/anon/viewer/inactive, INFO fingerprints;
--   * the result row adds script_md5 (md5 of the submitted batch up to the final ROLLBACK statement).
-- Real data does not affect the results: the simulated accounts belong to the two fictional units and only
-- see those, and every owner-side check is filtered on fixture ids/units.
-- Creates throwaway FICTIONAL fixtures (two units, fourteen accounts in auth.users/profiles, inventory
-- items, maintenance assets/records, a test hardware token for the fictional unit A only), simulates each
-- account with role authenticated/anon/service_role + request.jwt.claims (what PostgREST does), and returns
-- ONE result row with the counts and failures.
-- EVERYTHING IS ROLLED BACK: the script starts with BEGIN and ends with ROLLBACK (never COMMIT).
-- Run as the project owner role (postgres), e.g. SQL editor or MCP execute_sql.
-- R-V18..R-V21 and the expired crew-notice fixture disable a guard trigger inside this transaction only
-- (ALTER TABLE ... DISABLE TRIGGER, undone by the ROLLBACK). On the live tables this holds a SHARE ROW
-- EXCLUSIVE lock on readiness_reports / crew_notices until the ROLLBACK: reads continue, writes wait.
-- Fixture ids use the prefix 7e572000-0000-4000-8000-; no real data is read, changed or printed. The sensor
-- token cases use only the fixture token created for the fictional unit (its sha256 stored like production);
-- no real ingest token is read, used or printed.
-- The only lasting side effect is sequence advancement (audit_logs.id, vessel_gps_positions.id and, now that
-- the table is live, the vessel_sensor_readings id sequence), which ROLLBACK cannot undo.
-- Token shorthand in the test SQL (expanded by pg_temp.q before running): {A}/{B} = unit ids,
-- {a01}..{a12}/{b01}/{b02} = account ids, {x:NNNN} = fixture row ids.
-- 489 cases: the 487 of the pre-apply script (S-07 adapted to the live state) plus S-10 and S-11.
-- Production verification (project unrczmuesfcelqeesrnp, 30 Nov 2026, right after the apply of migrations
-- 20261130070621 / 20261130070828 / 20261130070908; everything rolled back): the statements of this file without
-- whole-line comments, in three self-contained BEGIN..ROLLBACK parts (one MCP call cannot carry the whole
-- script); each part = harness + fixtures + its sections + the result row:
--   A = R + N + XA: 218/218;  B = S (incl. S-07, S-10, S-11) + C + XB + INFO: 49/49;  C = P + L + T + V + XC: 224/224;
--   489/489 distinct cases (F-01 runs in every part), 0 failures. The script_md5 of each part equalled the md5 of
--   the part text (A 76d491bb70e878ff301f29d3ee641c85, B d2fe27cf2dd983a348ecf872560ccddd,
--   C e210a9108a9117f3cfbeb833064dc2b3), so exactly these statements ran.
--   INFO-01 0f2b8e906683616f78d5e44bab999b08, INFO-02 b295afe8e341054115dbd2f8366a2d1c (also the value of the
--   pre-apply production run), INFO-A cab99732c672938f6de137105fdc4b8d, INFO-C 447fff5d840b8891324871d5a2c10fe5:
--   identical to the same parts run on a local PostgreSQL 16 mock with the three repo migrations applied verbatim.
--   Row counts before and after were identical: the nine 2.1.5 tables stayed empty; personnel, profiles,
--   auth.users, inventory_items, audit_logs (count and max id), vessel_gps_positions, units, departments,
--   maintenance tables and the ingest config were unchanged; 0 fixture rows anywhere; guard triggers enabled.
--   Local mock, whole file as one script: 488/489, the only failure S-07, which fails there by design (the mock
--   has different pre-existing object counts from production).
set local lock_timeout = '5s';
set local statement_timeout = '180s';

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

-- Token expansion: {A} {B} units, {a01}..{a12} {b01} {b02} accounts, {x:NNNN} fixture rows.
create function pg_temp.q(p text)
returns text
language sql
immutable
as $f$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(p,
    '\{A\}', '7e572000-0000-4000-8000-00000000aaaa', 'g'),
    '\{B\}', '7e572000-0000-4000-8000-00000000bbbb', 'g'),
    '\{([ab])([0-9]{2})\}', '7e572000-0000-4000-8000-0000000\100\2', 'g'),
    '\{x:([0-9a-f]{4})\}', '7e572000-0000-4000-8000-0000e000\1', 'g')
$f$;

-- Runs p_sql as p_who ('a01'.. = authenticated with that JWT sub, 'anon', 'service' = service_role,
-- 'owner' = migration role without JWT) and records PASS/FAIL.
-- p_expect: 'ok' | 'rows=N' | 'val=TEXT' (single value) | 'error' (+ optional message part and SQLSTATE).
create function pg_temp.t_run(p_case text, p_who text, p_sql text, p_expect text, p_msg text default null, p_code text default null)
returns void
language plpgsql
as $f$
declare
  v_sql text := pg_temp.q(p_sql);
  v_ok boolean := true;
  v_err text;
  v_state text;
  v_rows bigint := 0;
  v_val text;
  v_pass boolean;
begin
  if p_who = 'anon' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    perform set_config('role', 'anon', true);
  elsif p_who = 'service' then
    perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
    perform set_config('role', 'service_role', true);
  elsif p_who <> 'owner' then
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.q('{' || p_who || '}'), 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
  end if;
  begin
    if p_expect like 'val=%' then
      execute v_sql into v_val;
    else
      execute v_sql;
      get diagnostics v_rows = row_count;
    end if;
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
    when p_expect like 'val=%' then v_ok and v_val is not distinct from substr(p_expect, 5)
    when p_expect = 'error' then (not v_ok) and (p_msg is null or v_err ilike '%' || p_msg || '%') and (p_code is null or v_state = p_code)
    else false
  end;
  insert into pg_temp.t_results (case_name, expected, outcome, pass, detail)
  values (p_case, p_expect || coalesce(' ' || p_code, '') || coalesce(' [' || p_msg || ']', ''),
          case when not v_ok then 'error ' || v_state
               when p_expect like 'val=%' then 'ok val=' || coalesce(v_val, '<null>')
               else 'ok rows=' || v_rows end,
          v_pass, v_err);
end;
$f$;

create function pg_temp.t_check(p_case text, p_pass boolean, p_detail text default null)
returns void
language sql
as $f$
  insert into pg_temp.t_results (case_name, expected, outcome, pass, detail)
  values (p_case, 'true', coalesce(p_pass::text, 'null'), coalesce(p_pass, false), p_detail);
$f$;

-- Withdraw ("Tarik kembali") exactly as the client sends it (DELTA D2), plus optional extra assignments
-- (p_extra, e.g. ', summary = ''x''') for the "content change in the same update" refusals.
create function pg_temp.rw(p_id text, p_extra text default '')
returns text
language sql
as $f$
  select format('update public.readiness_reports set status = ''draft''%s where id = %L and unit_id = ''{A}'' and status = ''diajukan'' returning id',
                p_extra, p_id);
$f$;
create function pg_temp.pw(p_id text, p_extra text default '')
returns text
language sql
as $f$
  select format('update public.resupply_plans set status = ''draf''%s where id = %L and unit_id = ''{A}'' and status = ''diajukan'' returning id',
                p_extra, p_id);
$f$;

-- Readiness report insert as the client sends it.
create function pg_temp.rr(p_id text, p_dept text, p_creator text, p_date text default '2026-11-30',
                           p_division text default null, p_unit text default '{A}', p_status text default null)
returns text
language sql
as $f$
  select format('insert into public.readiness_reports (id, unit_id, report_date, department_code, division, personel_status, materiil_status, logistik_status, summary, created_by%s) '
                || 'values (%L, %L, %L, %L, %L, %L, %L, %L, %L, %L%s) returning id',
                case when p_status is null then '' else ', status' end,
                p_id, p_unit, p_date, p_dept, p_division, 'siap', 'siap_terbatas', 'siap', 'Laporan uji (rollback)', p_creator,
                case when p_status is null then '' else format(', %L', p_status) end);
$f$;

-- =====================================================================================
-- S. Structure (as owner, on the live objects; post-apply)
-- =====================================================================================
create temp table t_new(relname text primary key);
insert into t_new values ('readiness_reports'), ('night_orders'), ('night_order_acks'), ('crew_notices'), ('resupply_plans'),
  ('resupply_plan_items'), ('liferafts'), ('tide_entries'), ('vessel_sensor_readings');
create temp table t_newfn(sig text primary key);
insert into t_newfn values ('private.readiness_can_draft(text)'), ('private.readiness_can_submit(text)'), ('private.guard_readiness_report()'),
  ('private.snapshot_readiness_report()'), ('private.guard_night_order()'), ('private.guard_night_order_ack()'), ('private.guard_crew_notice()'),
  ('private.can_manage_resupply(text)'), ('private.guard_resupply_plan()'), ('private.guard_resupply_plan_item()'), ('private.prepare_liferaft()'),
  ('private.guard_tide_entry()'), ('private.block_vessel_sensor_reading_update()'),
  ('public.ingest_vessel_sensor(text,timestamp with time zone,text,numeric,numeric,numeric,numeric,numeric,numeric,numeric,text)');

select pg_temp.t_check('S-01 nine new tables exist with RLS enabled (not forced)',
  (select count(*) = 9 and bool_and(c.relrowsecurity) from pg_class c join t_new n on n.relname = c.relname where c.relnamespace = 'public'::regnamespace));

select pg_temp.t_check('S-02 table privileges for authenticated exactly as designed; anon has none; nobody but owner/service_role gets TRUNCATE/REFERENCES/TRIGGER',
  (select bool_and(
     has_table_privilege('authenticated', 'public.' || t.relname, 'SELECT')
     and has_table_privilege('authenticated', 'public.' || t.relname, 'INSERT') = (t.relname <> 'vessel_sensor_readings')
     and has_table_privilege('authenticated', 'public.' || t.relname, 'UPDATE') = (t.relname in ('readiness_reports', 'night_orders', 'resupply_plans', 'resupply_plan_items', 'liferafts'))
     and has_table_privilege('authenticated', 'public.' || t.relname, 'DELETE') = (t.relname not in ('night_order_acks', 'vessel_sensor_readings'))
     and not has_table_privilege('authenticated', 'public.' || t.relname, 'TRUNCATE')
     and not has_table_privilege('authenticated', 'public.' || t.relname, 'REFERENCES')
     and not has_table_privilege('authenticated', 'public.' || t.relname, 'TRIGGER')
     and not has_table_privilege('anon', 'public.' || t.relname, 'SELECT')
     and not has_table_privilege('anon', 'public.' || t.relname, 'INSERT')
     and not has_table_privilege('anon', 'public.' || t.relname, 'UPDATE')
     and not has_table_privilege('anon', 'public.' || t.relname, 'DELETE'))
   from t_new t));

select pg_temp.t_check('S-03 policies: all for role authenticated only; per table select/insert/update/delete counts as designed',
  (select bool_and(pol.polroles = array['authenticated'::regrole]::oid[]) from pg_policy pol join pg_class c on c.oid = pol.polrelid join t_new n on n.relname = c.relname)
  and (select string_agg(x, ',' order by x) from (
        select c.relname || ':' || string_agg(pol.polcmd::text, '' order by pol.polcmd::text) as x
        from pg_policy pol join pg_class c on c.oid = pol.polrelid join t_new n on n.relname = c.relname group by c.relname) s)
      = 'crew_notices:adr,liferafts:adrw,night_order_acks:ar,night_orders:adrw,readiness_reports:adrw,resupply_plan_items:adrw,resupply_plans:adrw,tide_entries:adr,vessel_sensor_readings:r'
  and not exists (select 1 from pg_policy pol join pg_class c on c.oid = pol.polrelid join t_new n on n.relname = c.relname where pol.polcmd = '*' or not pol.polpermissive),
  (select string_agg(x, ',' order by x) from (
        select c.relname || ':' || string_agg(pol.polcmd::text, '' order by pol.polcmd::text) as x
        from pg_policy pol join pg_class c on c.oid = pol.polrelid join t_new n on n.relname = c.relname group by c.relname) s));

select pg_temp.t_check('S-04 new functions: search_path empty; definer except the snapshot/immutability triggers; no PUBLIC/anon execute; trigger functions not executable by authenticated',
  (select count(*) = 14 from pg_proc p join t_newfn f on p.oid = f.sig::regprocedure)
  and (select bool_and(p.proconfig = array['search_path=""']::text[]) from pg_proc p join t_newfn f on p.oid = f.sig::regprocedure)
  and (select bool_and(p.prosecdef = (f.sig not in ('private.snapshot_readiness_report()', 'private.block_vessel_sensor_reading_update()')))
         from pg_proc p join t_newfn f on p.oid = f.sig::regprocedure)
  and not exists (select 1 from pg_proc p join t_newfn f on p.oid = f.sig::regprocedure, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                   where x.grantee = 0 or x.grantee = 'anon'::regrole)
  and (select bool_and(not has_function_privilege('authenticated', p.oid, 'EXECUTE'))
         from pg_proc p join t_newfn f on p.oid = f.sig::regprocedure where p.prorettype = 'trigger'::regtype)
  and has_function_privilege('authenticated', 'private.readiness_can_draft(text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'private.readiness_can_submit(text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'private.can_manage_resupply(text)', 'EXECUTE'));

select pg_temp.t_check('S-05 ingest_vessel_sensor: SECURITY DEFINER, executable by exactly the roles ingest_vessel_gps is executable by (service_role), not anon/authenticated',
  (select p.prosecdef from pg_proc p where p.oid = 'public.ingest_vessel_sensor(text,timestamptz,text,numeric,numeric,numeric,numeric,numeric,numeric,numeric,text)'::regprocedure)
  and has_function_privilege('service_role', 'public.ingest_vessel_sensor(text,timestamptz,text,numeric,numeric,numeric,numeric,numeric,numeric,numeric,text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.ingest_vessel_sensor(text,timestamptz,text,numeric,numeric,numeric,numeric,numeric,numeric,numeric,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.ingest_vessel_sensor(text,timestamptz,text,numeric,numeric,numeric,numeric,numeric,numeric,numeric,text)', 'EXECUTE')
  and (select array_agg(distinct x.grantee::regrole::text order by x.grantee::regrole::text) from pg_proc p, aclexplode(p.proacl) x
        where p.oid = 'public.ingest_vessel_sensor(text,timestamptz,text,numeric,numeric,numeric,numeric,numeric,numeric,numeric,text)'::regprocedure and x.privilege_type = 'EXECUTE')
    = (select array_agg(distinct x.grantee::regrole::text order by x.grantee::regrole::text) from pg_proc p, aclexplode(p.proacl) x
        where p.oid = 'public.ingest_vessel_gps(text,double precision,double precision,double precision,double precision,integer,text,timestamptz,text)'::regprocedure and x.privilege_type = 'EXECUTE'));

select pg_temp.t_check('S-06 triggers on the new tables (guard/prepare BEFORE, audit AFTER, snapshot BEFORE UPDATE after the guard)',
  (select string_agg(c.relname || '.' || t.tgname, ',' order by c.relname, t.tgname) from pg_trigger t join pg_class c on c.oid = t.tgrelid join t_new n on n.relname = c.relname where not t.tgisinternal)
  = 'crew_notices.audit_crew_notices,crew_notices.guard_crew_notice,liferafts.audit_liferafts,liferafts.prepare_liferaft,night_order_acks.audit_night_order_acks,night_order_acks.guard_night_order_ack,night_orders.audit_night_orders,night_orders.guard_night_order,readiness_reports.audit_readiness_reports,readiness_reports.guard_readiness_report,readiness_reports.snapshot_readiness_report,resupply_plan_items.audit_resupply_plan_items,resupply_plan_items.guard_resupply_plan_item,resupply_plans.audit_resupply_plans,resupply_plans.guard_resupply_plan,tide_entries.audit_tide_entries,tide_entries.guard_tide_entry,vessel_sensor_readings.block_vessel_sensor_reading_update'
  and 'guard_readiness_report' < 'snapshot_readiness_report');

-- Post-apply: no pre-migration snapshot can be taken any more, so S-07 asserts the live state
-- instead. The objects that are NOT part of 2.1.5 must have exactly the counts measured on production right
-- before the apply (public/private relations 127, public/private functions 28, policies 85, non-internal
-- triggers 30). Excluded as 2.1.5 objects: the nine tables with their indexes and owned sequences, the 14
-- new functions, and the policies/triggers on the nine tables. ingest_vessel_gps must still be executable by
-- postgres and service_role only. The detail column carries the actual values.
create temp table t_pre as
select
  (select count(*) from pg_class c
    where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
      and c.oid not in (select n.oid from pg_class n join t_new t on t.relname = n.relname where n.relnamespace = 'public'::regnamespace)
      and c.oid not in (select i.indexrelid from pg_index i join pg_class n on n.oid = i.indrelid join t_new t on t.relname = n.relname
                         where n.relnamespace = 'public'::regnamespace)
      and c.oid not in (select d.objid from pg_depend d join pg_class n on n.oid = d.refobjid join t_new t on t.relname = n.relname
                         where n.relnamespace = 'public'::regnamespace and d.classid = 'pg_class'::regclass
                           and d.refclassid = 'pg_class'::regclass and d.deptype in ('a', 'i'))) as rels,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.oid not in (select sig::regprocedure from t_newfn)) as funcs,
  (select count(*) from pg_policy pol join pg_class c on c.oid = pol.polrelid
    where not (c.relnamespace = 'public'::regnamespace and c.relname in (select relname from t_new))) as policies,
  (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid
    where not t.tgisinternal and not (c.relnamespace = 'public'::regnamespace and c.relname in (select relname from t_new))) as triggers,
  (select coalesce(p.proacl::text, '') from pg_proc p
    where p.oid = 'public.ingest_vessel_gps(text, double precision, double precision, double precision, double precision, integer, text, timestamptz, text)'::regprocedure) as gps_acl;

select pg_temp.t_check('S-07 pre-existing objects untouched (post-apply live state): non-2.1.5 relations 127, functions 28, policies 85, triggers 30; ingest_vessel_gps EXECUTE = postgres + service_role only',
  (select rels = 127 and funcs = 28 and policies = 85 and triggers = 30 from t_pre)
  and (select array_agg(x.grantee::regrole::text order by x.grantee::regrole::text collate "C") from pg_proc p, aclexplode(p.proacl) x
        where p.oid = 'public.ingest_vessel_gps(text, double precision, double precision, double precision, double precision, integer, text, timestamptz, text)'::regprocedure
          and x.privilege_type = 'EXECUTE') = array['postgres', 'service_role'],
  (select format('relations %s, functions %s, policies %s, triggers %s, ingest_vessel_gps acl %s', rels, funcs, policies, triggers, gps_acl) from t_pre));

select pg_temp.t_check('S-08 readiness unique index on (unit, date, department, lower(division) or empty)',
  exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'readiness_reports_unit_day_dept_division_key'
          and indexdef like 'CREATE UNIQUE INDEX%(unit_id, report_date, department_code, COALESCE(lower(division)%'));

select pg_temp.t_check('S-09 readiness division CHECK: null or the fixed pairs OPS Senbah/Navkom, SIN MPK/MB, LOG Minlog (same list as src/app/orgDivisions.ts)',
  (select pg_get_constraintdef(con.oid) like '%division IS NULL%'
          and pg_get_constraintdef(con.oid) like '%''OPS''%' and pg_get_constraintdef(con.oid) like '%''Senbah''%' and pg_get_constraintdef(con.oid) like '%''Navkom''%'
          and pg_get_constraintdef(con.oid) like '%''SIN''%' and pg_get_constraintdef(con.oid) like '%''MPK''%' and pg_get_constraintdef(con.oid) like '%''MB''%'
          and pg_get_constraintdef(con.oid) like '%''LOG''%' and pg_get_constraintdef(con.oid) like '%''Minlog''%'
          and pg_get_constraintdef(con.oid) not like '%''EKA''%'
     from pg_constraint con where con.conrelid = 'public.readiness_reports'::regclass and con.conname = 'readiness_reports_division_check' and con.contype = 'c'),
  (select pg_get_constraintdef(con.oid) from pg_constraint con where con.conrelid = 'public.readiness_reports'::regclass and con.conname = 'readiness_reports_division_check'));

-- Post-apply additions.
-- md5 of each function body exactly as written between the $$ delimiters in the three repo migration files
-- (computed from the repo files; any edit to a live function body makes S-10 fail).
select pg_temp.t_check('S-10 the 14 live function bodies are byte-identical to the repo migration files (md5 of prosrc)',
  (select count(*) = 14
          and bool_and(md5(p.prosrc) = case p.proname
                when 'readiness_can_draft'                then '478838a738f82997396cc3c26d11ebc1'
                when 'readiness_can_submit'               then 'b1f7da5cc08f6ba82cf506c23c051d4b'
                when 'guard_readiness_report'             then '31ba48b17e3dc850beb66e56e37c150c'
                when 'snapshot_readiness_report'          then '8680c42e928a9b0d36d3eba48145d0d6'
                when 'guard_night_order'                  then 'ce4b3dc9a8b60fae7954720434aaf2e0'
                when 'guard_night_order_ack'              then '675ab0b5cf007db306b468f82b0335c2'
                when 'guard_crew_notice'                  then '2a51e37fb36c28f49eb72fc5c7711940'
                when 'can_manage_resupply'                then '704f9fd566c91c6cf4ea2a2f1b4b63c2'
                when 'guard_resupply_plan'                then '23cfaf05bd13998a276374c1b9b7fd50'
                when 'guard_resupply_plan_item'           then '2b35f0b8040e11156241b6da4cc9db9b'
                when 'prepare_liferaft'                   then 'b85d6d1805dcc0d0adca299c886d31dd'
                when 'guard_tide_entry'                   then '071f4aa438820e0307ec2179a9794081'
                when 'block_vessel_sensor_reading_update' then '66f87f7d9fa19adc1a4cf9d9eb9dfc47'
                when 'ingest_vessel_sensor'               then '2ae52fdaa659bf555f54c61bcc860bc1'
                else '' end)
     from pg_proc p join t_newfn f on p.oid = f.sig::regprocedure),
  (select string_agg(p.proname || '=' || left(md5(p.prosrc), 8), ' ' order by p.proname collate "C")
     from pg_proc p join t_newfn f on p.oid = f.sig::regprocedure));

-- md5 of the recorded statements = md5 of the repo file (supabase/migrations/20261130120000_..., 20261130120100_...,
-- 20261130120200_...): the live migrations are exactly the repo files.
select pg_temp.t_check('S-11 the three migrations are recorded in supabase_migrations.schema_migrations with the repo file contents',
  (select count(*) = 3
          and bool_and(md5(array_to_string(m.statements, '')) = case m.name
                when 'v215_readiness_night_notices' then '982971a38a2e0be4988dcbe8050d8c16'
                when 'v215_resupply_reference'      then '620e678062fd0424d4aa3a73797c27dd'
                when 'v215_sensor_readings'         then '47039c20ac4b33a2c313b678bf6dc648'
                else '' end)
          and string_agg(m.version || ':' || m.name, ',' order by m.version)
              = '20261130070621:v215_readiness_night_notices,20261130070828:v215_resupply_reference,20261130070908:v215_sensor_readings'
     from supabase_migrations.schema_migrations m where m.name like 'v215%'),
  (select string_agg(m.version || ':' || m.name || ':' || left(md5(array_to_string(m.statements, '')), 8), ',' order by m.version)
     from supabase_migrations.schema_migrations m where m.name like 'v215%'));

-- =====================================================================================
-- Fixtures (fictional; two throwaway units; all rolled back)
-- =====================================================================================
insert into public.units (id, code, name) values
  ('7e572000-0000-4000-8000-00000000aaaa', 'TEST-V215-A-ROLLBACK', 'Unit uji 2.1.5 A (rollback)'),
  ('7e572000-0000-4000-8000-00000000bbbb', 'TEST-V215-B-ROLLBACK', 'Unit uji 2.1.5 B (rollback)');

insert into public.departments (unit_id, code, name)
select u.id, d.code, d.code || ' uji (rollback)'
from (values ('7e572000-0000-4000-8000-00000000aaaa'::uuid), ('7e572000-0000-4000-8000-00000000bbbb'::uuid)) as u(id)
cross join (values ('OPS'), ('SIN'), ('EKA'), ('LOG')) as d(code);

insert into auth.users (id, aud, role, email, raw_user_meta_data)
select pg_temp.q(f.id)::uuid, 'authenticated', 'authenticated', f.email, jsonb_build_object('full_name', f.full_name)
from (values
  ('{a01}', 'v215-admin-ops-a@test.invalid',        'Uji Admin A'),
  ('{a02}', 'v215-commander-ops-a@test.invalid',    'Uji Komandan A'),
  ('{a03}', 'v215-head-ops-a@test.invalid',         'Uji Kadepops A'),
  ('{a04}', 'v215-operator-ops-a@test.invalid',     'Uji Operator Ops A'),
  ('{a05}', 'v215-officer-sin-a@test.invalid',      'Uji Perwira Sin A'),
  ('{a06}', 'v215-head-sin-a@test.invalid',         'Uji Kadepsin A'),
  ('{a07}', 'v215-viewer-ops-a@test.invalid',       'Uji Viewer A'),
  ('{a08}', 'v215-inactive-head-ops-a@test.invalid','Uji Nonaktif A'),
  ('{a09}', 'v215-operator-log-a@test.invalid',     'Uji Operator Log A'),
  ('{a10}', 'v215-viewer-log-a@test.invalid',       'Uji Viewer Log A'),
  ('{a11}', 'v215-viewer-head-ops-a@test.invalid',  'Uji Viewer Kepala A'),
  ('{a12}', 'v215-officer-eka-a@test.invalid',      'Uji Perwira Eka A'),
  ('{b01}', 'v215-admin-log-b@test.invalid',        'Uji Admin B'),
  ('{b02}', 'v215-head-ops-b@test.invalid',         'Uji Kadepops B')
) as f(id, email, full_name);

update public.profiles p
   set unit_id = pg_temp.q(f.unit)::uuid, role = f.role::public.navyhub_role, rank_title = f.rank_title,
       is_active = f.is_active, department_code = f.dept, is_department_head = f.head
from (values
  ('{a01}', '{A}', 'admin',     'Kolonel', true,  'OPS', false),
  ('{a02}', '{A}', 'commander', 'Letkol',  true,  'OPS', false),
  ('{a03}', '{A}', 'officer',   'Mayor',   true,  'OPS', true),
  ('{a04}', '{A}', 'operator',  'Serma',   true,  'OPS', false),
  ('{a05}', '{A}', 'officer',   'Lettu',   true,  'SIN', false),
  ('{a06}', '{A}', 'officer',   'Kapten',  true,  'SIN', true),
  ('{a07}', '{A}', 'viewer',    'Kopda',   true,  'OPS', false),
  ('{a08}', '{A}', 'officer',   'Kapten',  false, 'OPS', true),
  ('{a09}', '{A}', 'operator',  'Serka',   true,  'LOG', false),
  ('{a10}', '{A}', 'viewer',    'Klk',     true,  'LOG', false),
  ('{a11}', '{A}', 'viewer',    'Peltu',   true,  'OPS', true),
  ('{a12}', '{A}', 'officer',   'Letda',   true,  'EKA', false),
  ('{b01}', '{B}', 'admin',     'Kolonel', true,  'LOG', false),
  ('{b02}', '{B}', 'officer',   'Mayor',   true,  'OPS', true)
) as f(id, unit, role, rank_title, is_active, dept, head)
where p.id = pg_temp.q(f.id)::uuid;

-- Kadepops A cannot read Class IX (and, like every non-manager without entitlement, not Class V).
update public.profiles set stock_classes = array['I', 'III', 'IV', 'VIII'] where id = pg_temp.q('{a03}')::uuid;

select pg_temp.t_check('F-01 fixtures: 14 fictional profiles with unit, role and department',
  (select count(*) = 14 from public.profiles p where p.id::text like '7e572000-0000-4000-8000-%' and p.unit_id is not null and p.department_code is not null));

insert into public.inventory_items (id, unit_id, item_code, item_name, category, unit_of_measure, minimum_stock, stock_ready, supply_class, department_code, is_active)
select pg_temp.q(v.id)::uuid, pg_temp.q(v.unit)::uuid, v.code, v.name, 'Logistik', v.uom, v.mn, v.st, v.cls, v.dept, v.active
from (values
  ('{x:0901}', '{A}', 'UJI-OPS-01', 'Tali tambat uji',    'gulung', 10::numeric, 2::numeric,  'I',  'OPS', true),
  ('{x:0902}', '{A}', 'UJI-OPS-02', 'Suku cadang IX uji', 'buah',   4,           3,           'IX', 'OPS', true),
  ('{x:0903}', '{A}', 'UJI-OPS-03', 'Munisi uji',         'butir',  100,         10,          'V',  'OPS', true),
  ('{x:0904}', '{A}', 'UJI-OPS-04', 'Cat uji',            'kaleng', 5,           5,           'III','OPS', true),
  ('{x:0905}', '{A}', 'UJI-OPS-05', 'Tanpa minimum uji',  'buah',   0,           0,           'I',  'OPS', true),
  ('{x:0906}', '{A}', 'UJI-OPS-06', 'Nonaktif uji',       'buah',   10,          1,           'I',  'OPS', false),
  ('{x:0907}', '{A}', 'UJI-SIN-01', 'Oli mesin uji',      'liter',  1000,        100,         'III','SIN', true),
  ('{x:0908}', '{A}', 'UJI-OPS-07', 'Tanpa kelas uji',    'buah',   8,           6,           null, 'OPS', true),
  ('{x:0909}', '{A}', 'UJI-OPS-08', 'Dapat dihapus uji',  'buah',   0,           0,           'I',  'OPS', true),
  ('{x:0910}', '{B}', 'UJI-B-01',   'Barang unit B uji',  'buah',   10,          1,           'I',  'OPS', true)
) as v(id, unit, code, name, uom, mn, st, cls, dept, active);

insert into public.maintenance_assets (id, unit_id, asset_code, asset_name, category, department_code)
select pg_temp.q(v.id)::uuid, pg_temp.q(v.unit)::uuid, v.code, v.name, 'PLATFORM', v.dept
from (values
  ('{x:0921}', '{A}', 'UJI-AST-OPS', 'Aset OPS uji', 'OPS'),
  ('{x:0922}', '{A}', 'UJI-AST-SIN', 'Aset SIN uji', 'SIN'),
  ('{x:0923}', '{A}', 'UJI-AST-NODEPT', 'Aset tanpa departemen uji', null),
  ('{x:0924}', '{B}', 'UJI-AST-B', 'Aset unit B uji', 'OPS')
) as v(id, unit, code, name, dept);

insert into public.maintenance_records (id, unit_id, asset_id, issue_description, status, reported_by, department_code)
select pg_temp.q(v.id)::uuid, pg_temp.q(v.unit)::uuid, pg_temp.q(v.asset)::uuid, 'Kerusakan uji (rollback)', v.st::public.maintenance_status,
       pg_temp.q(v.rep)::uuid, v.dept
from (values
  ('{x:0931}', '{A}', '{x:0921}', 'reported',    '{a01}', null),
  ('{x:0932}', '{A}', '{x:0921}', 'in_progress', '{a01}', 'OPS'),
  ('{x:0933}', '{A}', '{x:0921}', 'completed',   '{a01}', 'OPS'),
  ('{x:0934}', '{A}', '{x:0921}', 'deferred',    '{a01}', 'OPS'),
  ('{x:0935}', '{A}', null,       'reported',    '{a01}', 'OPS'),
  ('{x:0936}', '{A}', '{x:0922}', 'reported',    '{a01}', 'SIN'),
  ('{x:0937}', '{A}', '{x:0923}', 'in_progress', '{a01}', 'OPS'),
  ('{x:0938}', '{A}', '{x:0921}', 'reported',    '{a01}', 'SIN'),
  ('{x:0939}', '{B}', '{x:0924}', 'reported',    '{b01}', 'OPS')
) as v(id, unit, asset, st, rep, dept);

-- Hardware token for the fictional unit A only (hash stored, like production).
insert into private.vessel_gps_ingest_config (unit_id, ingest_token_hash)
values ('7e572000-0000-4000-8000-00000000aaaa', encode(extensions.digest('uji-token-sensor-7e572000-rollback', 'sha256'), 'hex'));

-- =====================================================================================
-- R. readiness_reports
-- =====================================================================================
select pg_temp.t_run('R-A01 operator OPS creates OPS draft R1 (forged names/snapshot/submit/ack/note ignored)', 'a04',
  $q$insert into public.readiness_reports (id, unit_id, report_date, department_code, personel_status, materiil_status, logistik_status, summary, created_by,
       created_by_name, snapshot, submitted_by, submitted_by_name, submitted_at, acknowledged_by, commander_note, created_at)
     values ('{x:0101}', '{A}', '2026-11-30', ' ops ', 'siap', 'siap_terbatas', 'tidak_siap', '  Ringkasan uji (rollback)  ', '{a04}',
       'Nama palsu', '{"open_faults": 0}', '{a03}', 'Palsu', '2000-01-01', '{a02}', 'Catatan palsu', '2000-01-01') returning id$q$, 'rows=1');
select pg_temp.t_check('R-C01 R1 stored as draft: created_by_name from profile, dept upper-cased, summary trimmed, snapshot/submit/ack/note cleared, created_at = now()',
  (select r.status = 'draft' and r.created_by_name = 'Serma Uji Operator Ops A' and r.department_code = 'OPS' and r.summary = 'Ringkasan uji (rollback)'
          and r.snapshot is null and r.submitted_by is null and r.submitted_by_name is null and r.submitted_at is null
          and r.acknowledged_by is null and r.commander_note is null and r.created_at = now()
     from public.readiness_reports r where r.id = pg_temp.q('{x:0101}')::uuid));
select pg_temp.t_run('R-A02 officer SIN creates SIN draft R2', 'a05', pg_temp.rr('{x:0102}', 'SIN', '{a05}'), 'rows=1');
select pg_temp.t_run('R-A03 admin creates OPS draft R3 with division " Navkom "', 'a01', pg_temp.rr('{x:0103}', 'OPS', '{a01}', '2026-11-30', ' Navkom '), 'rows=1');
select pg_temp.t_check('R-C02 division trimmed', (select division = 'Navkom' from public.readiness_reports where id = pg_temp.q('{x:0103}')::uuid));
select pg_temp.t_run('R-A04 operator LOG creates LOG draft R4', 'a09', pg_temp.rr('{x:0104}', 'LOG', '{a09}'), 'rows=1');
select pg_temp.t_run('R-A05 officer EKA creates EKA draft R5', 'a12', pg_temp.rr('{x:0105}', 'EKA', '{a12}'), 'rows=1');
select pg_temp.t_run('R-A06 operator OPS creates OPS draft R6 for 29 Nov', 'a04', pg_temp.rr('{x:0106}', 'OPS', '{a04}', '2026-11-29'), 'rows=1');
select pg_temp.t_run('R-A07 department head OPS creates OPS draft R7 (division Senbah)', 'a03', pg_temp.rr('{x:0107}', 'OPS', '{a03}', '2026-11-30', 'Senbah'), 'rows=1');
select pg_temp.t_run('R-A08 unit B department head creates a unit B OPS draft', 'b02', pg_temp.rr('{x:0109}', 'OPS', '{b02}', '2026-11-30', null, '{B}'), 'rows=1');
select pg_temp.t_run('R-A09 report_date omitted -> default today WIB (operator LOG, division " minlog ")', 'a09',
  $q$insert into public.readiness_reports (id, department_code, division, personel_status, materiil_status, logistik_status, created_by)
     values ('{x:0108}', 'LOG', ' minlog ', 'siap', 'siap', 'siap', '{a09}') returning id$q$, 'rows=1');
select pg_temp.t_check('R-C03 default report_date = today in Asia/Jakarta, unit filled from profile, division stored as Minlog',
  (select report_date = (now() at time zone 'Asia/Jakarta')::date and unit_id = pg_temp.q('{A}')::uuid and division = 'Minlog'
     from public.readiness_reports where id = pg_temp.q('{x:0108}')::uuid));

select pg_temp.t_run('R-D01 operator OPS cannot create a SIN report', 'a04', pg_temp.rr('{x:01d1}', 'SIN', '{a04}', '2026-11-28'), 'error', 'tidak berwenang menyusun', '42501');
select pg_temp.t_run('R-D02 viewer OPS cannot create', 'a07', pg_temp.rr('{x:01d2}', 'OPS', '{a07}', '2026-11-28'), 'error', 'tidak berwenang menyusun', '42501');
select pg_temp.t_run('R-D03 viewer flagged as department head cannot create', 'a11', pg_temp.rr('{x:01d3}', 'OPS', '{a11}', '2026-11-28'), 'error', 'tidak berwenang menyusun', '42501');
select pg_temp.t_run('R-D04 inactive department head cannot create', 'a08', pg_temp.rr('{x:01d4}', 'OPS', '{a08}', '2026-11-28'), 'error', 'tidak aktif', '42501');
select pg_temp.t_run('R-D05 commander (not department head) cannot create a department draft', 'a02', pg_temp.rr('{x:01d5}', 'OPS', '{a02}', '2026-11-28'), 'error', 'tidak berwenang menyusun', '42501');
select pg_temp.t_run('R-D06 insert as diajukan refused (no status skipping)', 'a03', pg_temp.rr('{x:01d6}', 'OPS', '{a03}', '2026-11-28', null, '{A}', 'diajukan'), 'error', 'harus disimpan sebagai draf', '23514');
select pg_temp.t_run('R-D07 insert as diketahui refused', 'a01', pg_temp.rr('{x:01d7}', 'OPS', '{a01}', '2026-11-28', null, '{A}', 'diketahui'), 'error', 'harus disimpan sebagai draf', '23514');
select pg_temp.t_run('R-D08 created_by of another account refused', 'a04', pg_temp.rr('{x:01d8}', 'OPS', '{a03}', '2026-11-28'), 'error', 'atas nama akun sendiri', '42501');
select pg_temp.t_run('R-D09 unit A operator cannot create for unit B', 'a04', pg_temp.rr('{x:01d9}', 'OPS', '{a04}', '2026-11-28', null, '{B}'), 'error', 'unit Anda sendiri', '42501');
select pg_temp.t_run('R-D10 unit B head cannot create for unit A', 'b02', pg_temp.rr('{x:01da}', 'OPS', '{b02}', '2026-11-28', null, '{A}'), 'error', 'unit Anda sendiri', '42501');
select pg_temp.t_run('R-D11 duplicate department/date (no division) refused', 'a03', pg_temp.rr('{x:01db}', 'OPS', '{a03}'), 'error', 'sudah ada', '23505');
select pg_temp.t_run('R-D12 duplicate division is case-insensitive (NAVKOM vs Navkom)', 'a01', pg_temp.rr('{x:01dc}', 'OPS', '{a01}', '2026-11-30', 'NAVKOM'), 'error', 'sudah ada', '23505');
select pg_temp.t_run('R-D13 invalid aspect value refused', 'a04',
  $q$insert into public.readiness_reports (id, unit_id, report_date, department_code, personel_status, materiil_status, logistik_status, created_by)
     values ('{x:01dd}', '{A}', '2026-11-27', 'OPS', 'baik', 'siap', 'siap', '{a04}')$q$, 'error', 'personel_status', '23514');
select pg_temp.t_run('R-D14 missing aspect (null) refused - no fabricated default', 'a04',
  $q$insert into public.readiness_reports (id, unit_id, report_date, department_code, personel_status, logistik_status, created_by)
     values ('{x:01de}', '{A}', '2026-11-27', 'OPS', 'siap', 'siap', '{a04}')$q$, 'error', 'materiil_status', '23502');
select pg_temp.t_run('R-D15 summary over 4000 characters refused', 'a04',
  format($q$insert into public.readiness_reports (id, unit_id, report_date, department_code, personel_status, materiil_status, logistik_status, summary, created_by)
     values ('{x:01df}', '{A}', '2026-11-27', 'OPS', 'siap', 'siap', 'siap', %L, '{a04}')$q$, repeat('s', 4001)), 'error', 'Ringkasan laporan maksimal 4000', '23514');
select pg_temp.t_run('R-D16 division of 61 characters (not a division of the department) refused', 'a04', pg_temp.rr('{x:01e0}', 'OPS', '{a04}', '2026-11-27', repeat('d', 61)), 'error', 'Divisi tidak sesuai struktur organisasi departemen.', '23514');
select pg_temp.t_run('R-D17 unknown department code refused (admin)', 'a01', pg_temp.rr('{x:01e1}', 'XYZ', '{a01}', '2026-11-27'), 'error', 'department_code', '23514');
select pg_temp.t_run('R-D18 anon cannot insert', 'anon', pg_temp.rr('{x:01e2}', 'OPS', '{a04}', '2026-11-27'), 'error', 'permission denied', '42501');

-- edit drafts
select pg_temp.t_run('R-E01 operator OPS edits own draft R1 (forged snapshot/submit ignored)', 'a04',
  $q$update public.readiness_reports set summary = 'Ringkasan diperbarui (rollback)', materiil_status = 'siap', snapshot = '{"x":1}', submitted_by = '{a03}', submitted_at = now() where id = '{x:0101}'$q$, 'rows=1');
select pg_temp.t_check('R-C04 R1 edit stored, snapshot/submitted still empty, status draft',
  (select summary = 'Ringkasan diperbarui (rollback)' and materiil_status = 'siap' and snapshot is null and submitted_by is null and submitted_at is null and status = 'draft'
     from public.readiness_reports where id = pg_temp.q('{x:0101}')::uuid));
select pg_temp.t_run('R-E02 department/unit/created_by cannot be moved (kept as they are)', 'a04',
  $q$update public.readiness_reports set department_code = 'SIN', unit_id = '{B}', created_by = '{a05}', created_by_name = 'Palsu' where id = '{x:0101}'$q$, 'rows=1');
select pg_temp.t_check('R-C05 R1 still OPS / unit A / created by operator OPS',
  (select department_code = 'OPS' and unit_id = pg_temp.q('{A}')::uuid and created_by = pg_temp.q('{a04}')::uuid and created_by_name = 'Serma Uji Operator Ops A'
     from public.readiness_reports where id = pg_temp.q('{x:0101}')::uuid));
select pg_temp.t_run('R-E03 officer SIN cannot edit an OPS draft', 'a05', $q$update public.readiness_reports set summary = 'x' where id = '{x:0101}'$q$, 'rows=0');
select pg_temp.t_run('R-E04 commander cannot edit a department draft', 'a02', $q$update public.readiness_reports set summary = 'x' where id = '{x:0101}'$q$, 'rows=0');
select pg_temp.t_run('R-E05 viewer cannot edit', 'a07', $q$update public.readiness_reports set summary = 'x' where id = '{x:0101}'$q$, 'rows=0');
select pg_temp.t_run('R-E06 inactive head cannot edit', 'a08', $q$update public.readiness_reports set summary = 'x' where id = '{x:0101}'$q$, 'rows=0');
select pg_temp.t_run('R-E07 unit B admin cannot edit a unit A draft', 'b01', $q$update public.readiness_reports set summary = 'x' where id = '{x:0101}'$q$, 'rows=0');
select pg_temp.t_run('R-E08 department head OPS edits R1', 'a03', $q$update public.readiness_reports set logistik_status = 'siap_terbatas' where id = '{x:0101}'$q$, 'rows=1');
select pg_temp.t_run('R-E09 moving a draft onto an existing date/division refused', 'a03', $q$update public.readiness_reports set division = 'navkom' where id = '{x:0107}'$q$, 'error', 'sudah ada', '23505');
select pg_temp.t_run('R-E10 invalid status value refused', 'a03', $q$update public.readiness_reports set status = 'selesai' where id = '{x:0101}'$q$, 'error', 'Status laporan kesiapan tidak valid', '23514');

-- submit
select pg_temp.t_run('R-S01 operator OPS cannot submit (Ajukan) R1', 'a04', $q$update public.readiness_reports set status = 'diajukan' where id = '{x:0101}'$q$, 'error', 'Hanya Kepala Departemen atau Admin', '42501');
select pg_temp.t_run('R-S02 SIN department head cannot submit an OPS report', 'a06', $q$update public.readiness_reports set status = 'diajukan' where id = '{x:0101}'$q$, 'rows=0');
select pg_temp.t_run('R-S03 commander cannot submit a department draft', 'a02', $q$update public.readiness_reports set status = 'diajukan' where id = '{x:0101}'$q$, 'rows=0');
select pg_temp.t_run('R-S04 admin cannot skip draft -> diketahui', 'a01', $q$update public.readiness_reports set status = 'diketahui' where id = '{x:0103}'$q$, 'error', 'harus diajukan Kepala Departemen', '23514');
select pg_temp.t_run('R-S05 department head OPS submits R1 (forged snapshot replaced by the computed one)', 'a03',
  $q$update public.readiness_reports set status = 'diajukan', snapshot = '{"open_faults": 99}', submitted_by = '{a01}' where id = '{x:0101}'$q$, 'rows=1');
select pg_temp.t_check('R-C06 R1 submitted: submitted_by/name/at set by trigger',
  (select status = 'diajukan' and submitted_by = pg_temp.q('{a03}')::uuid and submitted_by_name = 'Mayor Uji Kadepops A' and submitted_at = now()
          and acknowledged_by is null
     from public.readiness_reports where id = pg_temp.q('{x:0101}')::uuid));
select pg_temp.t_check('R-C07 R1 snapshot (what the OPS head can read): 5 open OPS faults; low stock = UJI-OPS-01, UJI-OPS-07 (Class IX hidden by RLS, Class V never)',
  (select (snapshot->>'open_faults')::int = 5 and (snapshot->>'low_stock_total')::int = 2 and jsonb_array_length(snapshot->'low_stock') = 2
          and snapshot->'low_stock'->0->>'item_code' = 'UJI-OPS-01' and snapshot->'low_stock'->1->>'item_code' = 'UJI-OPS-07'
          and (snapshot->'low_stock'->0->>'stock')::numeric = 2 and (snapshot->'low_stock'->0->>'min')::numeric = 10
          and snapshot->'low_stock'->0->>'uom' = 'gulung' and snapshot->'low_stock'->0->>'item_name' = 'Tali tambat uji'
          and (select array_agg(k order by k) from jsonb_object_keys(snapshot->'low_stock'->0) k) = array['item_code', 'item_name', 'min', 'stock', 'uom']
          and snapshot::text not like '%UJI-OPS-03%' and snapshot::text not like '%UJI-OPS-02%' and snapshot::text not like '%UJI-B-01%'
          and (snapshot->>'taken_at') is not null
     from public.readiness_reports where id = pg_temp.q('{x:0101}')::uuid),
  (select snapshot::text from public.readiness_reports where id = pg_temp.q('{x:0101}')::uuid));
select pg_temp.t_run('R-S06 admin submits R3 (OPS/Navkom)', 'a01', $q$update public.readiness_reports set status = 'diajukan' where id = '{x:0103}'$q$, 'rows=1');
select pg_temp.t_check('R-C08 R3 snapshot (admin reads every class): UJI-OPS-01, UJI-OPS-02, UJI-OPS-07; Class V still excluded',
  (select (snapshot->>'open_faults')::int = 5 and (snapshot->>'low_stock_total')::int = 3
          and (select array_agg(e->>'item_code' order by ord) from jsonb_array_elements(snapshot->'low_stock') with ordinality as t(e, ord)) = array['UJI-OPS-01', 'UJI-OPS-02', 'UJI-OPS-07']
          and snapshot::text not like '%UJI-OPS-03%'
     from public.readiness_reports where id = pg_temp.q('{x:0103}')::uuid),
  (select snapshot::text from public.readiness_reports where id = pg_temp.q('{x:0103}')::uuid));
select pg_temp.t_run('R-S07 SIN department head submits R2', 'a06', $q$update public.readiness_reports set status = 'diajukan', summary = 'Diajukan Kadepsin (rollback)' where id = '{x:0102}'$q$, 'rows=1');
select pg_temp.t_check('R-C09 R2 snapshot: 1 open SIN fault, low stock UJI-SIN-01 only; content change in the submit kept',
  (select (snapshot->>'open_faults')::int = 1 and (snapshot->>'low_stock_total')::int = 1 and snapshot->'low_stock'->0->>'item_code' = 'UJI-SIN-01'
          and summary = 'Diajukan Kadepsin (rollback)' and submitted_by = pg_temp.q('{a06}')::uuid
     from public.readiness_reports where id = pg_temp.q('{x:0102}')::uuid));
select pg_temp.t_run('R-S08 department head cannot edit after submit (sees the row for withdraw; trigger refuses the edit)', 'a03', $q$update public.readiness_reports set summary = 'x' where id = '{x:0101}'$q$, 'error', 'Laporan kesiapan yang sudah diajukan tidak dapat diubah.', '42501');
select pg_temp.t_run('R-S09 commander cannot change content while acknowledging', 'a02', $q$update public.readiness_reports set status = 'diketahui', summary = 'Diubah komandan' where id = '{x:0101}'$q$, 'error', 'hanya dapat menambahkan Catatan Komandan', '42501');
select pg_temp.t_run('R-S10 commander cannot change an aspect while acknowledging', 'a02', $q$update public.readiness_reports set status = 'diketahui', personel_status = 'tidak_siap' where id = '{x:0101}'$q$, 'error', 'hanya dapat menambahkan Catatan Komandan', '42501');
select pg_temp.t_run('R-S11 commander cannot send a submitted report back to draft', 'a02', $q$update public.readiness_reports set status = 'draft' where id = '{x:0101}'$q$, 'error', 'dikembalikan ke draf', '42501');
select pg_temp.t_run('R-S12 commander cannot edit a submitted report without acknowledging', 'a02', $q$update public.readiness_reports set commander_note = 'x' where id = '{x:0101}'$q$, 'error', 'sudah diajukan tidak dapat diubah', '42501');
select pg_temp.t_run('R-S13 department head cannot delete a submitted report', 'a03', $q$delete from public.readiness_reports where id = '{x:0101}'$q$, 'rows=0');
select pg_temp.t_run('R-S14 owner session cannot delete a submitted report (trigger)', 'owner', $q$delete from public.readiness_reports where id = '{x:0101}'$q$, 'error', 'sudah diajukan tidak dapat dihapus', '42501');

-- acknowledge
select pg_temp.t_run('R-K01 operator cannot acknowledge', 'a04', $q$update public.readiness_reports set status = 'diketahui' where id = '{x:0101}'$q$, 'rows=0');
select pg_temp.t_run('R-K02 department head cannot acknowledge (sees the row for withdraw; trigger refuses)', 'a03', $q$update public.readiness_reports set status = 'diketahui' where id = '{x:0101}'$q$, 'error', 'Hanya Komandan atau Admin yang dapat menandai', '42501');
select pg_temp.t_run('R-K03 unit B admin cannot acknowledge a unit A report', 'b01', $q$update public.readiness_reports set status = 'diketahui' where id = '{x:0101}'$q$, 'rows=0');
select pg_temp.t_run('R-K04 Catatan Komandan over 2000 characters refused', 'a02',
  format($q$update public.readiness_reports set status = 'diketahui', commander_note = %L where id = '{x:0101}'$q$, repeat('n', 2001)), 'error', 'Catatan Komandan maksimal 2000', '23514');
select pg_temp.t_run('R-K05 commander acknowledges R1 with a note (forged acknowledged_by ignored)', 'a02',
  $q$update public.readiness_reports set status = 'diketahui', commander_note = '  Lanjutkan perbaikan (rollback).  ', acknowledged_by = '{a01}', acknowledged_at = '2000-01-01' where id = '{x:0101}' returning id$q$, 'rows=1');
select pg_temp.t_check('R-C10 R1 acknowledged by the commander: names/time by trigger, note trimmed',
  (select status = 'diketahui' and acknowledged_by = pg_temp.q('{a02}')::uuid and acknowledged_by_name = 'Letkol Uji Komandan A' and acknowledged_at = now()
          and commander_note = 'Lanjutkan perbaikan (rollback).' and submitted_by = pg_temp.q('{a03}')::uuid
     from public.readiness_reports where id = pg_temp.q('{x:0101}')::uuid));
select pg_temp.t_run('R-K06 admin acknowledges R2 without a note', 'a01', $q$update public.readiness_reports set status = 'diketahui' where id = '{x:0102}'$q$, 'rows=1');

-- lock
select pg_temp.t_run('R-L01 commander cannot change an acknowledged report', 'a02', $q$update public.readiness_reports set commander_note = 'x' where id = '{x:0101}'$q$, 'rows=0');
select pg_temp.t_run('R-L02 admin cannot change an acknowledged report', 'a01', $q$update public.readiness_reports set summary = 'x' where id = '{x:0101}'$q$, 'rows=0');
select pg_temp.t_run('R-L03 admin cannot delete an acknowledged report', 'a01', $q$delete from public.readiness_reports where id = '{x:0101}'$q$, 'rows=0');
select pg_temp.t_run('R-L04 owner session cannot update an acknowledged report (trigger)', 'owner', $q$update public.readiness_reports set summary = 'x' where id = '{x:0101}'$q$, 'error', 'bersifat final', '42501');
select pg_temp.t_run('R-L05 owner session cannot delete an acknowledged report (trigger)', 'owner', $q$delete from public.readiness_reports where id = '{x:0101}'$q$, 'error', 'bersifat final', '42501');
select pg_temp.t_run('R-L06 service_role cannot update an acknowledged report (trigger)', 'service', $q$update public.readiness_reports set status = 'draft' where id = '{x:0101}'$q$, 'error', 'bersifat final', '42501');
select pg_temp.t_check('R-C11 R1 unchanged after the refused changes',
  (select status = 'diketahui' and summary = 'Ringkasan diperbarui (rollback)' and commander_note = 'Lanjutkan perbaikan (rollback).'
     from public.readiness_reports where id = pg_temp.q('{x:0101}')::uuid));

-- delete drafts
select pg_temp.t_run('R-X01 officer SIN cannot delete a LOG draft', 'a05', $q$delete from public.readiness_reports where id = '{x:0104}'$q$, 'rows=0');
select pg_temp.t_run('R-X02 OPS head cannot delete a LOG draft', 'a03', $q$delete from public.readiness_reports where id = '{x:0104}'$q$, 'rows=0');
select pg_temp.t_run('R-X03 creator (operator LOG) deletes own draft R4', 'a09', $q$delete from public.readiness_reports where id = '{x:0104}'$q$, 'rows=1');
select pg_temp.t_run('R-X04 admin deletes EKA draft R5 of another account', 'a01', $q$delete from public.readiness_reports where id = '{x:0105}'$q$, 'rows=1');
select pg_temp.t_run('R-X05 viewer cannot delete a draft', 'a07', $q$delete from public.readiness_reports where id = '{x:0106}'$q$, 'rows=0');
select pg_temp.t_run('R-X06 another operator of the department (not creator, not head) cannot delete', 'a09', $q$delete from public.readiness_reports where id = '{x:0106}'$q$, 'rows=0');
select pg_temp.t_run('R-X07 OPS head deletes OPS draft R6 created by the operator', 'a03', $q$delete from public.readiness_reports where id = '{x:0106}'$q$, 'rows=1');

-- read
select pg_temp.t_run('R-R01 viewer reads every unit A report (drafts included)', 'a07', $q$select count(*)::text from public.readiness_reports$q$, 'val=5');
select pg_temp.t_run('R-R02 operator LOG reads every unit A report', 'a09', $q$select count(*)::text from public.readiness_reports$q$, 'val=5');
select pg_temp.t_run('R-R03 unit B admin reads only unit B', 'b01', $q$select count(*)::text from public.readiness_reports where unit_id = '{A}'$q$, 'val=0');
select pg_temp.t_run('R-R04 inactive account reads nothing', 'a08', $q$select count(*)::text from public.readiness_reports$q$, 'val=0');
select pg_temp.t_run('R-R05 anon cannot read', 'anon', $q$select 1 from public.readiness_reports$q$, 'error', 'permission denied', '42501');
select pg_temp.t_check('R-C12 audit trail: insert/update/delete of readiness reports recorded with the acting account',
  (select count(*) filter (where action = 'UPDATE' and actor_id = pg_temp.q('{a03}')::uuid and record_id = pg_temp.q('{x:0101}')) >= 1
      and count(*) filter (where action = 'UPDATE' and actor_id = pg_temp.q('{a02}')::uuid and record_id = pg_temp.q('{x:0101}')) = 1
      and count(*) filter (where action = 'DELETE' and actor_id = pg_temp.q('{a09}')::uuid and record_id = pg_temp.q('{x:0104}')) = 1
      and count(*) filter (where action = 'INSERT' and actor_id = pg_temp.q('{a04}')::uuid and record_id = pg_temp.q('{x:0101}')) = 1
     from public.audit_logs where table_name = 'readiness_reports' and unit_id = pg_temp.q('{A}')::uuid));

-- division: fixed organisation list (DELTA D1). OPS Senbah/Navkom, SIN MPK/MB, LOG Minlog, EKA none.
select pg_temp.t_run('R-V01 valid pair: operator OPS creates OPS/Senbah (24 Nov)', 'a04', pg_temp.rr('{x:0161}', 'OPS', '{a04}', '2026-11-24', 'Senbah'), 'rows=1');
select pg_temp.t_run('R-V02 case folded: officer SIN creates SIN " mpk " (24 Nov)', 'a05', pg_temp.rr('{x:0162}', 'SIN', '{a05}', '2026-11-24', ' mpk '), 'rows=1');
select pg_temp.t_run('R-V03 case folded: officer SIN creates SIN "mb" (24 Nov)', 'a05', pg_temp.rr('{x:0163}', 'SIN', '{a05}', '2026-11-24', 'mb'), 'rows=1');
select pg_temp.t_run('R-V04 case folded: operator LOG creates LOG "MINLOG" (24 Nov)', 'a09', pg_temp.rr('{x:0164}', 'LOG', '{a09}', '2026-11-24', 'MINLOG'), 'rows=1');
select pg_temp.t_run('R-V05 case folded: admin creates OPS "NavKom" (24 Nov)', 'a01', pg_temp.rr('{x:0165}', 'OPS', '{a01}', '2026-11-24', 'NavKom'), 'rows=1');
select pg_temp.t_run('R-V06 EKA department level (no division) accepted (24 Nov)', 'a12', pg_temp.rr('{x:0166}', 'EKA', '{a12}', '2026-11-24'), 'rows=1');
select pg_temp.t_check('R-C13 divisions stored in canonical spelling; EKA row is department level',
  (select string_agg(department_code || '/' || coalesce(division, '-'), ',' order by id) = 'OPS/Senbah,SIN/MPK,SIN/MB,LOG/Minlog,OPS/Navkom,EKA/-'
     from public.readiness_reports where id in (pg_temp.q('{x:0161}')::uuid, pg_temp.q('{x:0162}')::uuid, pg_temp.q('{x:0163}')::uuid,
                                                pg_temp.q('{x:0164}')::uuid, pg_temp.q('{x:0165}')::uuid, pg_temp.q('{x:0166}')::uuid)),
  (select string_agg(department_code || '/' || coalesce(division, '-'), ',' order by id) from public.readiness_reports
    where id in (pg_temp.q('{x:0161}')::uuid, pg_temp.q('{x:0162}')::uuid, pg_temp.q('{x:0163}')::uuid, pg_temp.q('{x:0164}')::uuid,
                 pg_temp.q('{x:0165}')::uuid, pg_temp.q('{x:0166}')::uuid)));
select pg_temp.t_run('R-V07 duplicate after case folding refused (OPS "senbah", 24 Nov)', 'a03', pg_temp.rr('{x:0167}', 'OPS', '{a03}', '2026-11-24', 'senbah'), 'error', 'sudah ada', '23505');
select pg_temp.t_run('R-V08 wrong department pair refused (OPS + MPK)', 'a04', pg_temp.rr('{x:0168}', 'OPS', '{a04}', '2026-11-23', 'MPK'), 'error', 'Divisi tidak sesuai struktur organisasi departemen.', '23514');
select pg_temp.t_run('R-V09 wrong department pair refused (SIN + navkom)', 'a06', pg_temp.rr('{x:0169}', 'SIN', '{a06}', '2026-11-23', 'navkom'), 'error', 'Divisi tidak sesuai struktur organisasi departemen.', '23514');
select pg_temp.t_run('R-V10 wrong department pair refused (LOG + Senbah)', 'a09', pg_temp.rr('{x:016a}', 'LOG', '{a09}', '2026-11-23', 'Senbah'), 'error', 'Divisi tidak sesuai struktur organisasi departemen.', '23514');
select pg_temp.t_run('R-V11 EKA with a division refused (EKA + Minlog)', 'a12', pg_temp.rr('{x:016b}', 'EKA', '{a12}', '2026-11-23', 'Minlog'), 'error', 'Divisi tidak sesuai struktur organisasi departemen.', '23514');
select pg_temp.t_run('R-V12 EKA with a free-text division refused', 'a12', pg_temp.rr('{x:016c}', 'EKA', '{a12}', '2026-11-23', 'Mesin'), 'error', 'Divisi tidak sesuai struktur organisasi departemen.', '23514');
select pg_temp.t_run('R-V13 free-text division refused (OPS "Divisi Bebas")', 'a04', pg_temp.rr('{x:016d}', 'OPS', '{a04}', '2026-11-23', 'Divisi Bebas'), 'error', 'Divisi tidak sesuai struktur organisasi departemen.', '23514');
select pg_temp.t_run('R-V14 two names in one field refused (OPS "Senbah Navkom")', 'a01', pg_temp.rr('{x:016e}', 'OPS', '{a01}', '2026-11-23', 'Senbah Navkom'), 'error', 'Divisi tidak sesuai struktur organisasi departemen.', '23514');
select pg_temp.t_run('R-V15 editing a draft to another department''s division refused (OPS draft -> MB)', 'a04', $q$update public.readiness_reports set division = 'MB' where id = '{x:0161}'$q$, 'error', 'Divisi tidak sesuai struktur organisasi departemen.', '23514');
select pg_temp.t_run('R-V16 editing a draft to " navkom " on 23 Nov (case folded on update)', 'a04', $q$update public.readiness_reports set division = ' navkom ', report_date = '2026-11-23' where id = '{x:0161}' returning id$q$, 'rows=1');
select pg_temp.t_check('R-C14 edited draft stored as OPS/Navkom on 23 Nov',
  (select division = 'Navkom' and report_date = '2026-11-23' from public.readiness_reports where id = pg_temp.q('{x:0161}')::uuid));
select pg_temp.t_run('R-V17 editing a draft back to department level (division null) accepted', 'a04', $q$update public.readiness_reports set division = '' where id = '{x:0161}' returning id$q$, 'rows=1');
select pg_temp.t_check('R-C15 empty division stored as null (department level)',
  (select division is null from public.readiness_reports where id = pg_temp.q('{x:0161}')::uuid));
-- the CHECK constraint on its own (guard trigger disabled inside this rolled-back transaction only)
alter table public.readiness_reports disable trigger guard_readiness_report;
select pg_temp.t_run('R-V18 CHECK alone refuses SIN + Navkom', 'owner',
  $q$insert into public.readiness_reports (unit_id, report_date, department_code, division, personel_status, materiil_status, logistik_status, created_by)
     values ('{A}', '2026-11-22', 'SIN', 'Navkom', 'siap', 'siap', 'siap', '{a05}')$q$, 'error', 'readiness_reports_division_check', '23514');
select pg_temp.t_run('R-V19 CHECK alone refuses EKA + MB', 'owner',
  $q$insert into public.readiness_reports (unit_id, report_date, department_code, division, personel_status, materiil_status, logistik_status, created_by)
     values ('{A}', '2026-11-22', 'EKA', 'MB', 'siap', 'siap', 'siap', '{a12}')$q$, 'error', 'readiness_reports_division_check', '23514');
select pg_temp.t_run('R-V20 CHECK alone refuses a non-canonical spelling (OPS + navkom)', 'owner',
  $q$insert into public.readiness_reports (unit_id, report_date, department_code, division, personel_status, materiil_status, logistik_status, created_by)
     values ('{A}', '2026-11-22', 'OPS', 'navkom', 'siap', 'siap', 'siap', '{a04}')$q$, 'error', 'readiness_reports_division_check', '23514');
select pg_temp.t_run('R-V21 CHECK alone refuses free text (LOG + Gudang)', 'owner',
  $q$insert into public.readiness_reports (unit_id, report_date, department_code, division, personel_status, materiil_status, logistik_status, created_by)
     values ('{A}', '2026-11-22', 'LOG', 'Gudang', 'siap', 'siap', 'siap', '{a09}')$q$, 'error', 'readiness_reports_division_check', '23514');
alter table public.readiness_reports enable trigger guard_readiness_report;
select pg_temp.t_check('R-C16 guard trigger enabled again',
  (select tgenabled = 'O' from pg_trigger where tgrelid = 'public.readiness_reports'::regclass and tgname = 'guard_readiness_report'));

-- withdraw "Tarik kembali" (DELTA D2): diajukan -> draft by admin or the head of the report's department
select pg_temp.t_run('R-W00 setup: operator OPS creates W1 (OPS, 25 Nov)', 'a04', pg_temp.rr('{x:0151}', 'OPS', '{a04}', '2026-11-25'), 'rows=1');
select pg_temp.t_run('R-W01 setup: OPS head submits W1', 'a03', $q$update public.readiness_reports set status = 'diajukan' where id = '{x:0151}' returning id$q$, 'rows=1');
select pg_temp.t_check('R-C17 W1 submitted by the OPS head with a snapshot (5 open OPS faults, 2 low stock)',
  (select status = 'diajukan' and submitted_by = pg_temp.q('{a03}')::uuid and submitted_at = now()
          and (snapshot->>'open_faults')::int = 5 and (snapshot->>'low_stock_total')::int = 2
     from public.readiness_reports where id = pg_temp.q('{x:0151}')::uuid));
select pg_temp.t_run('R-W02 commander (not head of OPS, not admin) cannot withdraw: sees the row to acknowledge, trigger refuses', 'a02', pg_temp.rw('{x:0151}'), 'error', 'Laporan kesiapan yang sudah diajukan tidak dapat dikembalikan ke draf.', '42501');
select pg_temp.t_run('R-W03 operator OPS (creator, not head) cannot withdraw', 'a04', pg_temp.rw('{x:0151}'), 'rows=0');
select pg_temp.t_run('R-W04 officer SIN cannot withdraw an OPS report', 'a05', pg_temp.rw('{x:0151}'), 'rows=0');
select pg_temp.t_run('R-W05 SIN department head cannot withdraw an OPS report', 'a06', pg_temp.rw('{x:0151}'), 'rows=0');
select pg_temp.t_run('R-W06 viewer OPS cannot withdraw', 'a07', pg_temp.rw('{x:0151}'), 'rows=0');
select pg_temp.t_run('R-W07 viewer flagged as OPS department head cannot withdraw', 'a11', pg_temp.rw('{x:0151}'), 'rows=0');
select pg_temp.t_run('R-W08 inactive OPS department head cannot withdraw', 'a08', pg_temp.rw('{x:0151}'), 'rows=0');
select pg_temp.t_run('R-W09 operator LOG cannot withdraw an OPS report', 'a09', pg_temp.rw('{x:0151}'), 'rows=0');
select pg_temp.t_run('R-W10 unit B admin cannot withdraw a unit A report', 'b01', pg_temp.rw('{x:0151}'), 'rows=0');
select pg_temp.t_run('R-W11 unit B OPS department head cannot withdraw a unit A OPS report', 'b02', pg_temp.rw('{x:0151}'), 'rows=0');
select pg_temp.t_run('R-W12 anon cannot withdraw', 'anon', pg_temp.rw('{x:0151}'), 'error', 'permission denied', '42501');
select pg_temp.t_run('R-W13 head: withdraw + summary change in the same update refused', 'a03', pg_temp.rw('{x:0151}', ', summary = ''Diubah saat ditarik'''), 'error', 'Saat menarik kembali laporan, isi laporan tidak dapat diubah sekaligus.', '42501');
select pg_temp.t_run('R-W14 head: withdraw + aspect change refused', 'a03', pg_temp.rw('{x:0151}', ', personel_status = ''tidak_siap'''), 'error', 'Saat menarik kembali laporan, isi laporan tidak dapat diubah sekaligus.', '42501');
select pg_temp.t_run('R-W15 head: withdraw + division change refused', 'a03', pg_temp.rw('{x:0151}', ', division = ''Navkom'''), 'error', 'Saat menarik kembali laporan, isi laporan tidak dapat diubah sekaligus.', '42501');
select pg_temp.t_run('R-W16 head: withdraw + report_date change refused', 'a03', pg_temp.rw('{x:0151}', ', report_date = ''2026-11-26'''), 'error', 'Saat menarik kembali laporan, isi laporan tidak dapat diubah sekaligus.', '42501');
select pg_temp.t_run('R-W17 admin: withdraw + Catatan Komandan refused', 'a01', pg_temp.rw('{x:0151}', ', commander_note = ''Catatan'''), 'error', 'Saat menarik kembali laporan, isi laporan tidak dapat diubah sekaligus.', '42501');
select pg_temp.t_check('R-C18 W1 unchanged after the refused withdraws (still diajukan, submitted by the head, snapshot kept)',
  (select status = 'diajukan' and submitted_by = pg_temp.q('{a03}')::uuid and submitted_by_name = 'Mayor Uji Kadepops A' and snapshot is not null
          and summary = 'Laporan uji (rollback)' and personel_status = 'siap' and division is null and report_date = '2026-11-25'
     from public.readiness_reports where id = pg_temp.q('{x:0151}')::uuid));
select pg_temp.t_run('R-W18 OPS department head withdraws W1 (client call returns the row)', 'a03', pg_temp.rw('{x:0151}'), 'rows=1');
select pg_temp.t_check('R-C19 W1 back to draft: submitted_by/name/at and snapshot cleared, content and creator kept',
  (select status = 'draft' and submitted_by is null and submitted_by_name is null and submitted_at is null and snapshot is null
          and acknowledged_by is null and acknowledged_at is null and commander_note is null
          and summary = 'Laporan uji (rollback)' and personel_status = 'siap' and materiil_status = 'siap_terbatas' and logistik_status = 'siap'
          and division is null and report_date = '2026-11-25' and created_by = pg_temp.q('{a04}')::uuid and updated_at = now()
     from public.readiness_reports where id = pg_temp.q('{x:0151}')::uuid));
select pg_temp.t_check('R-C20 audit trail: the withdraw is one UPDATE row by the head with status draft and empty submit/snapshot',
  (select count(*) = 1 from public.audit_logs
    where table_name = 'readiness_reports' and record_id = pg_temp.q('{x:0151}') and action = 'UPDATE' and actor_id = pg_temp.q('{a03}')::uuid
      and new_data->>'status' = 'draft' and new_data->'snapshot' = 'null'::jsonb and new_data->'submitted_by' = 'null'::jsonb
      and unit_id = pg_temp.q('{A}')::uuid));
select pg_temp.t_run('R-W19 withdrawing a draft again affects 0 rows', 'a03', pg_temp.rw('{x:0151}'), 'rows=0');
select pg_temp.t_run('R-W20 creator edits the withdrawn draft again', 'a04', $q$update public.readiness_reports set summary = 'Diperbaiki setelah ditarik (rollback)' where id = '{x:0151}' returning id$q$, 'rows=1');
-- one more open OPS fault (fixture), so the next submit must produce a different snapshot
insert into public.maintenance_records (id, unit_id, asset_id, issue_description, status, reported_by, department_code)
values (pg_temp.q('{x:0951}')::uuid, pg_temp.q('{A}')::uuid, pg_temp.q('{x:0921}')::uuid,
        'Kerusakan uji setelah ditarik (rollback)', 'reported', pg_temp.q('{a01}')::uuid, 'OPS');
select pg_temp.t_run('R-W21 OPS head submits W1 again', 'a03', $q$update public.readiness_reports set status = 'diajukan' where id = '{x:0151}' returning id$q$, 'rows=1');
select pg_temp.t_check('R-C21 resubmit after withdraw recomputes the snapshot (now 6 open OPS faults) and the submit stamp',
  (select status = 'diajukan' and (snapshot->>'open_faults')::int = 6 and (snapshot->>'low_stock_total')::int = 2
          and submitted_by = pg_temp.q('{a03}')::uuid and submitted_at = now() and summary = 'Diperbaiki setelah ditarik (rollback)'
     from public.readiness_reports where id = pg_temp.q('{x:0151}')::uuid),
  (select snapshot::text from public.readiness_reports where id = pg_temp.q('{x:0151}')::uuid));
select pg_temp.t_run('R-W22 admin withdraws W1 submitted by the head (forged system columns ignored)', 'a01',
  pg_temp.rw('{x:0151}', ', snapshot = ''{"open_faults": 0}'', submitted_by = ''{a01}'', submitted_at = now(), acknowledged_by = ''{a02}'', created_by = ''{a01}'''), 'rows=1');
select pg_temp.t_check('R-C22 admin withdraw: draft, submit/ack/snapshot empty, creator kept',
  (select status = 'draft' and submitted_by is null and submitted_at is null and snapshot is null and acknowledged_by is null
          and created_by = pg_temp.q('{a04}')::uuid
     from public.readiness_reports where id = pg_temp.q('{x:0151}')::uuid));
select pg_temp.t_run('R-W23 setup: OPS head submits W1 again', 'a03', $q$update public.readiness_reports set status = 'diajukan' where id = '{x:0151}' returning id$q$, 'rows=1');
update public.profiles set is_department_head = true where id = pg_temp.q('{a02}')::uuid;
select pg_temp.t_run('R-W24 commander who is also the OPS department head may withdraw', 'a02', pg_temp.rw('{x:0151}'), 'rows=1');
update public.profiles set is_department_head = false where id = pg_temp.q('{a02}')::uuid;
select pg_temp.t_check('R-C23 commander profile reset (not department head)',
  (select not is_department_head and role::text = 'commander' from public.profiles where id = pg_temp.q('{a02}')::uuid));
select pg_temp.t_run('R-W25 setup: OPS head submits W1 again', 'a03', $q$update public.readiness_reports set status = 'diajukan' where id = '{x:0151}' returning id$q$, 'rows=1');
select pg_temp.t_run('R-W26 setup: commander acknowledges W1', 'a02', $q$update public.readiness_reports set status = 'diketahui' where id = '{x:0151}' returning id$q$, 'rows=1');
select pg_temp.t_run('R-W27 head cannot withdraw after Diketahui Komandan', 'a03', pg_temp.rw('{x:0151}'), 'rows=0');
select pg_temp.t_run('R-W28 admin cannot withdraw after Diketahui Komandan', 'a01', pg_temp.rw('{x:0151}'), 'rows=0');
select pg_temp.t_run('R-W29 commander cannot withdraw after Diketahui Komandan', 'a02', pg_temp.rw('{x:0151}'), 'rows=0');
select pg_temp.t_run('R-W30 owner session cannot return an acknowledged report to draft (trigger, existing message)', 'owner', $q$update public.readiness_reports set status = 'draft' where id = '{x:0151}'$q$, 'error', 'bersifat final', '42501');
select pg_temp.t_check('R-C24 W1 final: diketahui, acknowledged by the commander, snapshot kept',
  (select status = 'diketahui' and acknowledged_by = pg_temp.q('{a02}')::uuid and snapshot is not null and submitted_by = pg_temp.q('{a03}')::uuid
     from public.readiness_reports where id = pg_temp.q('{x:0151}')::uuid));
select pg_temp.t_check('R-C25 audit trail: draft UPDATE rows of W1 = three withdraws (head, admin, commander-as-head) + the creator''s edit',
  (select string_agg(p.role::text, ',' order by p.role::text) = 'admin,commander,officer,operator'
     from public.audit_logs l join public.profiles p on p.id = l.actor_id
    where l.table_name = 'readiness_reports' and l.record_id = pg_temp.q('{x:0151}') and l.action = 'UPDATE' and l.new_data->>'status' = 'draft'));
-- another department: SIN head withdraws a SIN division report
select pg_temp.t_run('R-W31 setup: SIN head submits SIN/MPK draft (24 Nov)', 'a06', $q$update public.readiness_reports set status = 'diajukan' where id = '{x:0162}' returning id$q$, 'rows=1');
select pg_temp.t_run('R-W32 OPS head cannot withdraw the SIN report', 'a03', pg_temp.rw('{x:0162}'), 'rows=0');
select pg_temp.t_run('R-W33 SIN head withdraws the SIN/MPK report', 'a06', pg_temp.rw('{x:0162}'), 'rows=1');
select pg_temp.t_check('R-C26 SIN/MPK report back to draft with division kept',
  (select status = 'draft' and division = 'MPK' and submitted_by is null and snapshot is null from public.readiness_reports where id = pg_temp.q('{x:0162}')::uuid));

-- =====================================================================================
-- N. night_orders + night_order_acks
-- =====================================================================================
select pg_temp.t_run('N-A01 commander writes draft N1 (forged issued/created names ignored)', 'a02',
  $q$insert into public.night_orders (id, unit_id, order_date, body, created_by, created_by_name, issued_by, issued_at)
     values ('{x:0201}', '{A}', '2026-11-30', '  Jaga ketat di anjungan (rollback).  ', '{a02}', 'Palsu', '{a01}', now()) returning id$q$, 'rows=1');
select pg_temp.t_check('N-C01 N1 draft: body trimmed, created_by_name from profile, issued_* empty',
  (select status = 'draf' and body = 'Jaga ketat di anjungan (rollback).' and created_by_name = 'Letkol Uji Komandan A' and issued_by is null and issued_at is null and issued_by_name is null
     from public.night_orders where id = pg_temp.q('{x:0201}')::uuid));
select pg_temp.t_run('N-A02 admin writes draft N2', 'a01',
  $q$insert into public.night_orders (id, unit_id, order_date, body, created_by) values ('{x:0202}', '{A}', '2026-11-30', 'Draf admin (rollback)', '{a01}')$q$, 'rows=1');
select pg_temp.t_run('N-A03 admin issues N3 directly (status terbit on insert)', 'a01',
  $q$insert into public.night_orders (id, unit_id, order_date, body, status, created_by) values ('{x:0203}', '{A}', '2026-11-30', 'Tambahan: periksa lampu navigasi (rollback).', 'terbit', '{a01}') returning id$q$, 'rows=1');
select pg_temp.t_check('N-C02 N3 issued: issued_by/name/at set by trigger',
  (select status = 'terbit' and issued_by = pg_temp.q('{a01}')::uuid and issued_by_name = 'Kolonel Uji Admin A' and issued_at = now()
     from public.night_orders where id = pg_temp.q('{x:0203}')::uuid));
select pg_temp.t_run('N-A04 commander writes draft N4 (to be deleted by admin)', 'a02',
  $q$insert into public.night_orders (id, unit_id, body, created_by) values ('{x:0204}', '{A}', 'Draf komandan 2 (rollback)', '{a02}')$q$, 'rows=1');
select pg_temp.t_check('N-C03 order_date default today WIB',
  (select order_date = (now() at time zone 'Asia/Jakarta')::date from public.night_orders where id = pg_temp.q('{x:0204}')::uuid));
select pg_temp.t_run('N-A05 commander writes draft N5 (stays draft)', 'a02',
  $q$insert into public.night_orders (id, unit_id, order_date, body, created_by) values ('{x:0205}', '{A}', '2026-12-01', 'Draf besok (rollback)', '{a02}')$q$, 'rows=1');

select pg_temp.t_run('N-D01 officer (department head) cannot write night orders', 'a03',
  $q$insert into public.night_orders (unit_id, body, created_by) values ('{A}', 'x', '{a03}')$q$, 'error', 'Hanya Komandan atau Admin', '42501');
select pg_temp.t_run('N-D02 operator cannot write', 'a04', $q$insert into public.night_orders (unit_id, body, created_by) values ('{A}', 'x', '{a04}')$q$, 'error', 'Hanya Komandan atau Admin', '42501');
select pg_temp.t_run('N-D03 viewer cannot write', 'a07', $q$insert into public.night_orders (unit_id, body, created_by) values ('{A}', 'x', '{a07}')$q$, 'error', 'Hanya Komandan atau Admin', '42501');
select pg_temp.t_run('N-D04 inactive account cannot write', 'a08', $q$insert into public.night_orders (unit_id, body, created_by) values ('{A}', 'x', '{a08}')$q$, 'error', 'Hanya Komandan atau Admin', '42501');
select pg_temp.t_run('N-D05 commander cannot write on behalf of the admin', 'a02', $q$insert into public.night_orders (unit_id, body, created_by) values ('{A}', 'x', '{a01}')$q$, 'error', 'atas nama akun sendiri', '42501');
select pg_temp.t_run('N-D06 commander unit A cannot write for unit B', 'a02', $q$insert into public.night_orders (unit_id, body, created_by) values ('{B}', 'x', '{a02}')$q$, 'error', 'unit Anda sendiri', '42501');
select pg_temp.t_run('N-D07 unit B admin cannot write for unit A', 'b01', $q$insert into public.night_orders (unit_id, body, created_by) values ('{A}', 'x', '{b01}')$q$, 'error', 'unit Anda sendiri', '42501');
select pg_temp.t_run('N-D08 blank body refused', 'a02', $q$insert into public.night_orders (unit_id, body, created_by) values ('{A}', '   ', '{a02}')$q$, 'error', 'wajib diisi', '23514');
select pg_temp.t_run('N-D09 body over 4000 characters refused', 'a02',
  format($q$insert into public.night_orders (unit_id, body, created_by) values ('{A}', %L, '{a02}')$q$, repeat('b', 4001)), 'error', 'wajib diisi', '23514');
select pg_temp.t_run('N-D10 unknown status refused', 'a02', $q$insert into public.night_orders (unit_id, body, status, created_by) values ('{A}', 'x', 'arsip', '{a02}')$q$, 'error', 'Status Perintah Malam tidak valid', '23514');
select pg_temp.t_run('N-D11 anon cannot write', 'anon', $q$insert into public.night_orders (unit_id, body, created_by) values ('{A}', 'x', '{a02}')$q$, 'error', 'permission denied', '42501');

select pg_temp.t_run('N-R01 operator does not see drafts', 'a04', $q$select 1 from public.night_orders where id in ('{x:0201}', '{x:0202}', '{x:0204}', '{x:0205}')$q$, 'rows=0');
select pg_temp.t_run('N-R02 operator sees the issued order', 'a04', $q$select 1 from public.night_orders where id = '{x:0203}'$q$, 'rows=1');
select pg_temp.t_run('N-R03 viewer sees the issued order only', 'a07', $q$select count(*)::text from public.night_orders$q$, 'val=1');
select pg_temp.t_run('N-R04 commander sees every order incl. the admin draft', 'a02', $q$select count(*)::text from public.night_orders$q$, 'val=5');
select pg_temp.t_run('N-R05 unit B admin sees no unit A order', 'b01', $q$select count(*)::text from public.night_orders where unit_id = '{A}'$q$, 'val=0');
select pg_temp.t_run('N-R06 anon cannot read', 'anon', $q$select 1 from public.night_orders$q$, 'error', 'permission denied', '42501');

select pg_temp.t_run('N-E01 admin edits the commander''s draft N1', 'a01', $q$update public.night_orders set body = 'Jaga ketat di anjungan; laporkan kontak radar (rollback).' where id = '{x:0201}'$q$, 'rows=1');
select pg_temp.t_run('N-E02 officer cannot edit a draft', 'a03', $q$update public.night_orders set body = 'x' where id = '{x:0201}'$q$, 'rows=0');
select pg_temp.t_run('N-E03 commander issues N1 (forged created_by ignored)', 'a02', $q$update public.night_orders set status = 'terbit', created_by = '{a01}' where id = '{x:0201}' returning id$q$, 'rows=1');
select pg_temp.t_check('N-C04 N1 issued by the commander, creator unchanged, admin edit kept',
  (select status = 'terbit' and issued_by = pg_temp.q('{a02}')::uuid and issued_by_name = 'Letkol Uji Komandan A' and issued_at = now()
          and created_by = pg_temp.q('{a02}')::uuid and body like '%kontak radar%'
     from public.night_orders where id = pg_temp.q('{x:0201}')::uuid));
select pg_temp.t_run('N-E04 commander cannot edit an issued order', 'a02', $q$update public.night_orders set body = 'x' where id = '{x:0201}'$q$, 'rows=0');
select pg_temp.t_run('N-E05 owner session cannot edit an issued order (trigger)', 'owner', $q$update public.night_orders set body = 'x' where id = '{x:0201}'$q$, 'error', 'sudah terbit tidak dapat diubah', '42501');
select pg_temp.t_run('N-E06 owner session cannot delete an issued order (trigger)', 'owner', $q$delete from public.night_orders where id = '{x:0203}'$q$, 'error', 'sudah terbit tidak dapat diubah', '42501');
select pg_temp.t_run('N-E07 admin cannot delete an issued order', 'a01', $q$delete from public.night_orders where id = '{x:0203}'$q$, 'rows=0');
select pg_temp.t_run('N-X01 commander cannot delete the admin''s draft', 'a02', $q$delete from public.night_orders where id = '{x:0202}'$q$, 'rows=0');
select pg_temp.t_run('N-X02 officer cannot delete a draft', 'a03', $q$delete from public.night_orders where id = '{x:0204}'$q$, 'rows=0');
select pg_temp.t_run('N-X03 admin deletes the commander''s draft N4', 'a01', $q$delete from public.night_orders where id = '{x:0204}'$q$, 'rows=1');
select pg_temp.t_run('N-X04 admin deletes own draft N2', 'a01', $q$delete from public.night_orders where id = '{x:0202}'$q$, 'rows=1');

-- acknowledgements
select pg_temp.t_run('NA-A01 operator acknowledges N1 ("Sudah dibaca"; forged name/time ignored)', 'a04',
  $q$insert into public.night_order_acks (id, order_id, user_id, user_name, acknowledged_at) values ('{x:0211}', '{x:0201}', '{a04}', 'Palsu', '2000-01-01') returning id$q$, 'rows=1');
select pg_temp.t_check('NA-C01 ack: unit filled from the order, user_name from profile, acknowledged_at = now()',
  (select unit_id = pg_temp.q('{A}')::uuid and user_name = 'Serma Uji Operator Ops A' and acknowledged_at = now()
     from public.night_order_acks where id = pg_temp.q('{x:0211}')::uuid));
select pg_temp.t_run('NA-A02 officer acknowledges N1', 'a03', $q$insert into public.night_order_acks (order_id, user_id) values ('{x:0201}', '{a03}')$q$, 'rows=1');
select pg_temp.t_run('NA-A03 commander acknowledges N3', 'a02', $q$insert into public.night_order_acks (order_id, user_id) values ('{x:0203}', '{a02}')$q$, 'rows=1');
select pg_temp.t_run('NA-A04 user_id omitted -> own account', 'a09', $q$insert into public.night_order_acks (order_id) values ('{x:0203}') returning id$q$, 'rows=1');
select pg_temp.t_run('NA-D01 second acknowledgement of the same order refused', 'a04', $q$insert into public.night_order_acks (order_id, user_id) values ('{x:0201}', '{a04}')$q$, 'error', 'sudah menandai', '23505');
select pg_temp.t_run('NA-D02 viewer cannot acknowledge', 'a07', $q$insert into public.night_order_acks (order_id, user_id) values ('{x:0201}', '{a07}')$q$, 'error', 'tidak berwenang menandai', '42501');
select pg_temp.t_run('NA-D03 inactive account cannot acknowledge', 'a08', $q$insert into public.night_order_acks (order_id, user_id) values ('{x:0201}', '{a08}')$q$, 'error', 'tidak berwenang menandai', '42501');
select pg_temp.t_run('NA-D04 a draft order cannot be acknowledged', 'a02', $q$insert into public.night_order_acks (order_id, user_id) values ('{x:0205}', '{a02}')$q$, 'error', 'belum terbit', '22023');
select pg_temp.t_run('NA-D05 acknowledgement on behalf of another account refused', 'a04', $q$insert into public.night_order_acks (order_id, user_id) values ('{x:0203}', '{a05}')$q$, 'error', 'atas nama akun sendiri', '42501');
select pg_temp.t_run('NA-D06 unit B account cannot acknowledge a unit A order', 'b01', $q$insert into public.night_order_acks (order_id, user_id) values ('{x:0201}', '{b01}')$q$, 'error', 'belum terbit', '22023');
select pg_temp.t_run('NA-D07 forged unit_id refused', 'a05', $q$insert into public.night_order_acks (order_id, user_id, unit_id) values ('{x:0201}', '{a05}', '{B}')$q$, 'error', 'belum terbit', '22023');
select pg_temp.t_run('NA-D08 acknowledgements cannot be updated (no privilege)', 'a04', $q$update public.night_order_acks set user_name = 'x' where id = '{x:0211}'$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('NA-D09 acknowledgements cannot be deleted (no privilege)', 'a04', $q$delete from public.night_order_acks where id = '{x:0211}'$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('NA-D10 owner session cannot update an acknowledgement (trigger)', 'owner', $q$update public.night_order_acks set user_name = 'x' where id = '{x:0211}'$q$, 'error', 'bersifat final', '42501');
select pg_temp.t_run('NA-D11 owner session cannot delete an acknowledgement (trigger)', 'owner', $q$delete from public.night_order_acks where id = '{x:0211}'$q$, 'error', 'bersifat final', '42501');
select pg_temp.t_run('NA-D12 anon cannot acknowledge', 'anon', $q$insert into public.night_order_acks (order_id, user_id) values ('{x:0201}', '{a04}')$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('NA-R01 viewer reads every acknowledgement of the unit', 'a07', $q$select count(*)::text from public.night_order_acks$q$, 'val=4');
select pg_temp.t_run('NA-R02 unit B admin reads none of unit A', 'b01', $q$select count(*)::text from public.night_order_acks$q$, 'val=0');
select pg_temp.t_run('NA-R03 anon cannot read acknowledgements', 'anon', $q$select 1 from public.night_order_acks$q$, 'error', 'permission denied', '42501');

-- =====================================================================================
-- C. crew_notices
-- =====================================================================================
select pg_temp.t_run('C-A01 officer posts C1 (priority normalised; forged name/created_at ignored)', 'a03',
  $q$insert into public.crew_notices (id, unit_id, title, body, priority, posted_by, posted_by_name, created_at)
     values ('{x:0301}', '{A}', '  Latihan peran kebakaran  ', 'Pukul 09.00 di geladak utama (rollback).', ' PENTING ', '{a03}', 'Palsu', '2000-01-01') returning id$q$, 'rows=1');
select pg_temp.t_check('C-C01 C1 stored: title trimmed, priority penting, posted_by_name from profile, created_at = now()',
  (select title = 'Latihan peran kebakaran' and priority = 'penting' and posted_by_name = 'Mayor Uji Kadepops A' and created_at = now() and expires_at is null
     from public.crew_notices where id = pg_temp.q('{x:0301}')::uuid));
select pg_temp.t_run('C-A02 commander posts C2', 'a02', $q$insert into public.crew_notices (id, unit_id, title, body, posted_by) values ('{x:0302}', '{A}', 'Info umum', 'Isi info (rollback).', '{a02}')$q$, 'rows=1');
select pg_temp.t_run('C-A03 admin posts C3 expiring tomorrow', 'a01',
  $q$insert into public.crew_notices (id, unit_id, title, body, posted_by, expires_at) values ('{x:0303}', '{A}', 'Sementara', 'Berlaku sampai besok (rollback).', '{a01}', now() + interval '1 day')$q$, 'rows=1');
select pg_temp.t_check('C-C02 priority defaults to biasa', (select priority = 'biasa' from public.crew_notices where id = pg_temp.q('{x:0302}')::uuid));
-- expired notice fixture (direct insert as owner with the guard trigger disabled; rolled back)
alter table public.crew_notices disable trigger guard_crew_notice;
insert into public.crew_notices (id, unit_id, title, body, priority, posted_by, posted_by_name, created_at, expires_at)
values (pg_temp.q('{x:0304}')::uuid, pg_temp.q('{A}')::uuid, 'Kedaluwarsa', 'Sudah lewat (rollback).', 'biasa', pg_temp.q('{a03}')::uuid, 'Mayor Uji Kadepops A',
        now() - interval '2 days', now() - interval '1 hour');
alter table public.crew_notices enable trigger guard_crew_notice;

select pg_temp.t_run('C-D01 operator cannot post', 'a04', $q$insert into public.crew_notices (unit_id, title, body, posted_by) values ('{A}', 't', 'b', '{a04}')$q$, 'error', 'Hanya Admin, Komandan atau Perwira', '42501');
select pg_temp.t_run('C-D02 viewer cannot post', 'a07', $q$insert into public.crew_notices (unit_id, title, body, posted_by) values ('{A}', 't', 'b', '{a07}')$q$, 'error', 'Hanya Admin, Komandan atau Perwira', '42501');
select pg_temp.t_run('C-D03 inactive officer cannot post', 'a08', $q$insert into public.crew_notices (unit_id, title, body, posted_by) values ('{A}', 't', 'b', '{a08}')$q$, 'error', 'Hanya Admin, Komandan atau Perwira', '42501');
select pg_temp.t_run('C-D04 posting on behalf of another account refused', 'a03', $q$insert into public.crew_notices (unit_id, title, body, posted_by) values ('{A}', 't', 'b', '{a02}')$q$, 'error', 'atas nama akun sendiri', '42501');
select pg_temp.t_run('C-D05 posting for unit B refused', 'a03', $q$insert into public.crew_notices (unit_id, title, body, posted_by) values ('{B}', 't', 'b', '{a03}')$q$, 'error', 'unit Anda sendiri', '42501');
select pg_temp.t_run('C-D06 blank title refused', 'a03', $q$insert into public.crew_notices (unit_id, title, body, posted_by) values ('{A}', '  ', 'b', '{a03}')$q$, 'error', 'Judul pengumuman wajib diisi', '23514');
select pg_temp.t_run('C-D07 title over 150 characters refused', 'a03', format($q$insert into public.crew_notices (unit_id, title, body, posted_by) values ('{A}', %L, 'b', '{a03}')$q$, repeat('t', 151)), 'error', 'Judul pengumuman wajib diisi', '23514');
select pg_temp.t_run('C-D08 blank body refused', 'a03', $q$insert into public.crew_notices (unit_id, title, body, posted_by) values ('{A}', 't', '', '{a03}')$q$, 'error', 'Isi pengumuman wajib diisi', '23514');
select pg_temp.t_run('C-D09 body over 2000 characters refused', 'a03', format($q$insert into public.crew_notices (unit_id, title, body, posted_by) values ('{A}', 't', %L, '{a03}')$q$, repeat('b', 2001)), 'error', 'Isi pengumuman wajib diisi', '23514');
select pg_temp.t_run('C-D10 unknown priority refused', 'a03', $q$insert into public.crew_notices (unit_id, title, body, priority, posted_by) values ('{A}', 't', 'b', 'darurat', '{a03}')$q$, 'error', 'priority', '23514');
select pg_temp.t_run('C-D11 expiry in the past refused', 'a03', $q$insert into public.crew_notices (unit_id, title, body, posted_by, expires_at) values ('{A}', 't', 'b', '{a03}', now() - interval '1 minute')$q$, 'error', 'Batas tayang', '23514');
select pg_temp.t_run('C-D12 anon cannot post', 'anon', $q$insert into public.crew_notices (unit_id, title, body, posted_by) values ('{A}', 't', 'b', '{a03}')$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('C-U01 poster cannot edit (no UPDATE privilege)', 'a03', $q$update public.crew_notices set title = 'x' where id = '{x:0301}'$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('C-U02 owner session cannot edit (trigger)', 'owner', $q$update public.crew_notices set title = 'x' where id = '{x:0301}'$q$, 'error', 'tidak dapat diubah', '42501');
select pg_temp.t_run('C-R01 operator sees the 3 active notices, not the expired one', 'a04', $q$select count(*)::text from public.crew_notices$q$, 'val=3');
select pg_temp.t_run('C-R02 viewer sees the 3 active notices', 'a07', $q$select count(*)::text from public.crew_notices$q$, 'val=3');
select pg_temp.t_run('C-R03 officer (poster of the expired one) sees 3 (expired hidden for non-managers)', 'a03', $q$select count(*)::text from public.crew_notices$q$, 'val=3');
select pg_temp.t_run('C-R04 commander sees all 4 incl. expired', 'a02', $q$select count(*)::text from public.crew_notices$q$, 'val=4');
select pg_temp.t_run('C-R05 admin sees all 4', 'a01', $q$select count(*)::text from public.crew_notices$q$, 'val=4');
select pg_temp.t_run('C-R06 unit B admin sees none of unit A', 'b01', $q$select count(*)::text from public.crew_notices$q$, 'val=0');
select pg_temp.t_run('C-R07 inactive account sees nothing', 'a08', $q$select count(*)::text from public.crew_notices$q$, 'val=0');
select pg_temp.t_run('C-R08 anon cannot read', 'anon', $q$select 1 from public.crew_notices$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('C-X01 operator cannot delete', 'a04', $q$delete from public.crew_notices where id = '{x:0301}'$q$, 'rows=0');
select pg_temp.t_run('C-X02 another officer (not poster) cannot delete', 'a05', $q$delete from public.crew_notices where id = '{x:0301}'$q$, 'rows=0');
select pg_temp.t_run('C-X03 unit B admin cannot delete', 'b01', $q$delete from public.crew_notices where id = '{x:0302}'$q$, 'rows=0');
select pg_temp.t_run('C-X04 poster deletes own C1', 'a03', $q$delete from public.crew_notices where id = '{x:0301}'$q$, 'rows=1');
select pg_temp.t_run('C-X05 commander deletes the admin''s C3', 'a02', $q$delete from public.crew_notices where id = '{x:0303}'$q$, 'rows=1');
select pg_temp.t_run('C-X06 admin deletes the expired notice', 'a01', $q$delete from public.crew_notices where id = '{x:0304}'$q$, 'rows=1');

-- =====================================================================================
-- P. resupply_plans + resupply_plan_items
-- =====================================================================================
select pg_temp.t_run('P-A01 OPS head creates OPS draft P1 (title trimmed; forged submit/approve/note ignored)', 'a03',
  $q$insert into public.resupply_plans (id, unit_id, department_code, plan_date, title, notes, created_by, submitted_by, submitted_at, approved_by, commander_note, created_by_name)
     values ('{x:0401}', '{A}', 'OPS', '2026-11-30', '  Rencana bekal ulang DEPOPS (rollback)  ', 'Catatan', '{a03}', '{a01}', now(), '{a02}', 'Palsu', 'Palsu') returning id$q$, 'rows=1');
select pg_temp.t_check('P-C01 P1 draft: title trimmed, names from profile, submit/approve empty',
  (select status = 'draf' and title = 'Rencana bekal ulang DEPOPS (rollback)' and created_by_name = 'Mayor Uji Kadepops A' and submitted_by is null and submitted_at is null
          and approved_by is null and commander_note is null
     from public.resupply_plans where id = pg_temp.q('{x:0401}')::uuid));
select pg_temp.t_run('P-A02 LOG operator creates a SIN plan P2 (LOG manages every department)', 'a09',
  $q$insert into public.resupply_plans (id, unit_id, department_code, created_by) values ('{x:0402}', '{A}', 'SIN', '{a09}') returning id$q$, 'rows=1');
select pg_temp.t_check('P-C02 plan_date default today WIB, title may be empty',
  (select plan_date = (now() at time zone 'Asia/Jakarta')::date and title is null from public.resupply_plans where id = pg_temp.q('{x:0402}')::uuid));
select pg_temp.t_run('P-A03 admin creates an EKA plan P3', 'a01', $q$insert into public.resupply_plans (id, unit_id, department_code, title, created_by) values ('{x:0403}', '{A}', 'EKA', 'Rencana EKA', '{a01}')$q$, 'rows=1');
select pg_temp.t_run('P-A04 OPS head creates OPS draft P4 (to be deleted with its lines)', 'a03', $q$insert into public.resupply_plans (id, unit_id, department_code, created_by) values ('{x:0404}', '{A}', 'OPS', '{a03}')$q$, 'rows=1');
select pg_temp.t_run('P-A05 LOG operator creates a LOG plan P5', 'a09', $q$insert into public.resupply_plans (id, unit_id, department_code, created_by) values ('{x:0405}', '{A}', 'LOG', '{a09}')$q$, 'rows=1');
select pg_temp.t_run('P-D01 OPS head cannot create a SIN plan', 'a03', $q$insert into public.resupply_plans (unit_id, department_code, created_by) values ('{A}', 'SIN', '{a03}')$q$, 'error', 'tidak berwenang menyusun', '42501');
select pg_temp.t_run('P-D02 OPS operator (not head, not LOG) cannot create', 'a04', $q$insert into public.resupply_plans (unit_id, department_code, created_by) values ('{A}', 'OPS', '{a04}')$q$, 'error', 'tidak berwenang menyusun', '42501');
select pg_temp.t_run('P-D03 LOG viewer cannot create', 'a10', $q$insert into public.resupply_plans (unit_id, department_code, created_by) values ('{A}', 'LOG', '{a10}')$q$, 'error', 'tidak berwenang menyusun', '42501');
select pg_temp.t_run('P-D04 viewer flagged as department head cannot create', 'a11', $q$insert into public.resupply_plans (unit_id, department_code, created_by) values ('{A}', 'OPS', '{a11}')$q$, 'error', 'tidak berwenang menyusun', '42501');
select pg_temp.t_run('P-D05 commander (not head, not LOG) cannot create', 'a02', $q$insert into public.resupply_plans (unit_id, department_code, created_by) values ('{A}', 'OPS', '{a02}')$q$, 'error', 'tidak berwenang menyusun', '42501');
select pg_temp.t_run('P-D06 inactive head cannot create', 'a08', $q$insert into public.resupply_plans (unit_id, department_code, created_by) values ('{A}', 'OPS', '{a08}')$q$, 'error', 'tidak aktif', '42501');
select pg_temp.t_run('P-D07 insert as diajukan refused', 'a03', $q$insert into public.resupply_plans (unit_id, department_code, status, created_by) values ('{A}', 'OPS', 'diajukan', '{a03}')$q$, 'error', 'harus disimpan sebagai draf', '23514');
select pg_temp.t_run('P-D08 created_by of another account refused', 'a03', $q$insert into public.resupply_plans (unit_id, department_code, created_by) values ('{A}', 'OPS', '{a01}')$q$, 'error', 'atas nama akun sendiri', '42501');
select pg_temp.t_run('P-D09 unit B plan from unit A refused', 'a03', $q$insert into public.resupply_plans (unit_id, department_code, created_by) values ('{B}', 'OPS', '{a03}')$q$, 'error', 'unit Anda sendiri', '42501');
select pg_temp.t_run('P-D10 unit B head cannot create for unit A', 'b02', $q$insert into public.resupply_plans (unit_id, department_code, created_by) values ('{A}', 'OPS', '{b02}')$q$, 'error', 'unit Anda sendiri', '42501');
select pg_temp.t_run('P-D11 title over 150 characters refused', 'a03', format($q$insert into public.resupply_plans (unit_id, department_code, title, created_by) values ('{A}', 'OPS', %L, '{a03}')$q$, repeat('t', 151)), 'error', 'Judul rencana maksimal 150', '23514');
select pg_temp.t_run('P-D12 anon cannot create', 'anon', $q$insert into public.resupply_plans (unit_id, department_code, created_by) values ('{A}', 'OPS', '{a03}')$q$, 'error', 'permission denied', '42501');

-- lines
select pg_temp.t_run('PI-A01 OPS head adds line L1 linked to UJI-OPS-01 (forged class/unit replaced from inventory/plan)', 'a03',
  $q$insert into public.resupply_plan_items (id, plan_id, unit_id, item_id, item_name, unit_of_measure, supply_class, current_qty, minimum_qty, requested_qty)
     values ('{x:0411}', '{x:0401}', '{B}', '{x:0901}', ' Tali tambat uji ', 'gulung', 'IX', 2, 10, 8) returning id$q$, 'rows=1');
select pg_temp.t_check('PI-C01 L1: unit from the plan, supply_class I from the inventory item, name trimmed',
  (select unit_id = pg_temp.q('{A}')::uuid and supply_class = 'I' and item_name = 'Tali tambat uji' and requested_qty = 8 and created_at = now()
     from public.resupply_plan_items where id = pg_temp.q('{x:0411}')::uuid));
select pg_temp.t_run('PI-A02 OPS head adds a manual line L2 (no inventory item)', 'a03',
  $q$insert into public.resupply_plan_items (id, plan_id, item_name, unit_of_measure, requested_qty, notes) values ('{x:0412}', '{x:0401}', 'Sarung tangan kerja', 'pasang', 2, 'Manual')$q$, 'rows=1');
select pg_temp.t_run('PI-A03 OPS head adds L3 linked to UJI-OPS-08 (inventory item that will be deleted later)', 'a03',
  $q$insert into public.resupply_plan_items (id, plan_id, item_id, item_name, requested_qty) values ('{x:0413}', '{x:0401}', '{x:0909}', 'Dapat dihapus uji', 5)$q$, 'rows=1');
select pg_temp.t_run('PI-A04 admin adds a Class V line to EKA plan P3', 'a01',
  $q$insert into public.resupply_plan_items (id, plan_id, item_id, item_name, current_qty, minimum_qty, requested_qty) values ('{x:0414}', '{x:0403}', '{x:0903}', 'Munisi uji', 10, 100, 90)$q$, 'rows=1');
select pg_temp.t_run('PI-A05 LOG operator adds a line to SIN plan P2', 'a09',
  $q$insert into public.resupply_plan_items (id, plan_id, item_id, item_name, unit_of_measure, current_qty, minimum_qty, requested_qty) values ('{x:0415}', '{x:0402}', '{x:0907}', 'Oli mesin uji', 'liter', 100, 1000, 900)$q$, 'rows=1');
select pg_temp.t_run('PI-A06 OPS head adds a line to P4', 'a03', $q$insert into public.resupply_plan_items (id, plan_id, item_name, requested_qty) values ('{x:0416}', '{x:0404}', 'Baris P4', 1)$q$, 'rows=1');
select pg_temp.t_run('PI-D01 requested quantity 0 refused', 'a03', $q$insert into public.resupply_plan_items (plan_id, item_name, requested_qty) values ('{x:0401}', 'x', 0)$q$, 'error', 'harus lebih dari 0', '23514');
select pg_temp.t_run('PI-D02 negative requested quantity refused', 'a03', $q$insert into public.resupply_plan_items (plan_id, item_name, requested_qty) values ('{x:0401}', 'x', -1)$q$, 'error', 'harus lebih dari 0', '23514');
select pg_temp.t_run('PI-D03 inventory item of unit B refused', 'a03', $q$insert into public.resupply_plan_items (plan_id, item_id, item_name, requested_qty) values ('{x:0401}', '{x:0910}', 'x', 1)$q$, 'error', 'tidak ditemukan pada unit ini', '22023');
select pg_temp.t_run('PI-D04 Class V inventory item the head cannot read refused', 'a03', $q$insert into public.resupply_plan_items (plan_id, item_id, item_name, requested_qty) values ('{x:0401}', '{x:0903}', 'x', 1)$q$, 'error', 'tidak ditemukan pada unit ini', '22023');
select pg_temp.t_run('PI-D05 manual Class V line by an account without Class V refused', 'a03', $q$insert into public.resupply_plan_items (plan_id, item_name, supply_class, requested_qty) values ('{x:0401}', 'x', 'V', 1)$q$, 'error', 'kelas bekal', '42501');
select pg_temp.t_run('PI-D06 OPS operator cannot add lines', 'a04', $q$insert into public.resupply_plan_items (plan_id, item_name, requested_qty) values ('{x:0401}', 'x', 1)$q$, 'error', 'tidak berwenang mengubah rencana', '42501');
select pg_temp.t_run('PI-D07 SIN head cannot add lines to an OPS plan', 'a06', $q$insert into public.resupply_plan_items (plan_id, item_name, requested_qty) values ('{x:0401}', 'x', 1)$q$, 'error', 'tidak berwenang mengubah rencana', '42501');
select pg_temp.t_run('PI-D08 unit B admin cannot add lines to a unit A plan', 'b01', $q$insert into public.resupply_plan_items (plan_id, item_name, requested_qty) values ('{x:0401}', 'x', 1)$q$, 'error', 'tidak berwenang mengubah rencana', '42501');
select pg_temp.t_run('PI-D09 blank item name refused', 'a03', $q$insert into public.resupply_plan_items (plan_id, item_name, requested_qty) values ('{x:0401}', '  ', 1)$q$, 'error', 'Nama barang wajib diisi', '23514');
select pg_temp.t_run('PI-D10 negative current quantity refused', 'a03', $q$insert into public.resupply_plan_items (plan_id, item_name, current_qty, requested_qty) values ('{x:0401}', 'x', -1, 1)$q$, 'error', 'current_qty', '23514');
select pg_temp.t_run('PI-D11 unknown supply class refused (admin)', 'a01', $q$insert into public.resupply_plan_items (plan_id, item_name, supply_class, requested_qty) values ('{x:0403}', 'x', 'II', 1)$q$, 'error', 'supply_class', '23514');
select pg_temp.t_run('PI-D12 line for a plan that does not exist refused', 'a03', $q$insert into public.resupply_plan_items (plan_id, item_name, requested_qty) values ('{x:04ff}', 'x', 1)$q$, 'error', 'tidak ditemukan', '22023');
select pg_temp.t_run('PI-D13 anon cannot add lines', 'anon', $q$insert into public.resupply_plan_items (plan_id, item_name, requested_qty) values ('{x:0401}', 'x', 1)$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('PI-R01 OPS head cannot read the Class V line', 'a03', $q$select 1 from public.resupply_plan_items where id = '{x:0414}'$q$, 'rows=0');
select pg_temp.t_run('PI-R02 LOG operator (no Class V) cannot read the Class V line', 'a09', $q$select 1 from public.resupply_plan_items where id = '{x:0414}'$q$, 'rows=0');
select pg_temp.t_run('PI-R03 viewer cannot read the Class V line', 'a07', $q$select 1 from public.resupply_plan_items where id = '{x:0414}'$q$, 'rows=0');
select pg_temp.t_run('PI-R04 commander reads the Class V line', 'a02', $q$select 1 from public.resupply_plan_items where id = '{x:0414}'$q$, 'rows=1');
select pg_temp.t_run('PI-R05 viewer reads the other 5 lines', 'a07', $q$select count(*)::text from public.resupply_plan_items$q$, 'val=5');
select pg_temp.t_run('PI-R06 unit B admin reads no unit A line', 'b01', $q$select count(*)::text from public.resupply_plan_items$q$, 'val=0');
select pg_temp.t_run('PI-R07 anon cannot read lines', 'anon', $q$select 1 from public.resupply_plan_items$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('PI-E01 OPS head edits L2 (forged plan move ignored)', 'a03', $q$update public.resupply_plan_items set requested_qty = 3, plan_id = '{x:0405}' where id = '{x:0412}'$q$, 'rows=1');
select pg_temp.t_check('PI-C02 L2 still on P1 with the new quantity', (select plan_id = pg_temp.q('{x:0401}')::uuid and requested_qty = 3 from public.resupply_plan_items where id = pg_temp.q('{x:0412}')::uuid));
select pg_temp.t_run('PI-E02 LOG operator edits a line of the OPS plan', 'a09', $q$update public.resupply_plan_items set notes = 'Dicek DEPLOG' where id = '{x:0412}'$q$, 'rows=1');
select pg_temp.t_run('PI-E03 OPS operator cannot edit lines', 'a04', $q$update public.resupply_plan_items set requested_qty = 9 where id = '{x:0412}'$q$, 'rows=0');
select pg_temp.t_run('PI-E04 LOG operator cannot edit the Class V line (cannot read it)', 'a09', $q$update public.resupply_plan_items set requested_qty = 1 where id = '{x:0414}'$q$, 'rows=0');
select pg_temp.t_run('PI-E05 OPS head cannot delete a line of the SIN plan', 'a03', $q$delete from public.resupply_plan_items where id = '{x:0415}'$q$, 'rows=0');

-- submit / approve
select pg_temp.t_run('P-S01 submitting a plan without lines refused', 'a09', $q$update public.resupply_plans set status = 'diajukan' where id = '{x:0405}'$q$, 'error', 'belum memiliki item', '23514');
select pg_temp.t_run('P-S02 OPS operator cannot submit', 'a04', $q$update public.resupply_plans set status = 'diajukan' where id = '{x:0401}'$q$, 'rows=0');
select pg_temp.t_run('P-S03 commander cannot submit a department plan', 'a02', $q$update public.resupply_plans set status = 'diajukan' where id = '{x:0401}'$q$, 'rows=0');
select pg_temp.t_run('P-S04 OPS head edits P1 notes', 'a03', $q$update public.resupply_plans set notes = 'Untuk patroli berikut (rollback).' where id = '{x:0401}'$q$, 'rows=1');
select pg_temp.t_run('P-S05 OPS head submits P1', 'a03', $q$update public.resupply_plans set status = 'diajukan' where id = '{x:0401}' returning id$q$, 'rows=1');
select pg_temp.t_check('P-C03 P1 submitted by the head (names/time by trigger)',
  (select status = 'diajukan' and submitted_by = pg_temp.q('{a03}')::uuid and submitted_by_name = 'Mayor Uji Kadepops A' and submitted_at = now()
     from public.resupply_plans where id = pg_temp.q('{x:0401}')::uuid));
select pg_temp.t_run('P-S06 lines cannot be added after submit', 'a03', $q$insert into public.resupply_plan_items (plan_id, item_name, requested_qty) values ('{x:0401}', 'Terlambat', 1)$q$, 'error', 'selama rencana masih draf', '42501');
select pg_temp.t_run('P-S07 lines cannot be edited after submit', 'a03', $q$update public.resupply_plan_items set requested_qty = 99 where id = '{x:0411}'$q$, 'rows=0');
select pg_temp.t_run('P-S08 owner session cannot edit a line after submit (trigger)', 'owner', $q$update public.resupply_plan_items set requested_qty = 99 where id = '{x:0411}'$q$, 'error', 'selama rencana masih draf', '42501');
select pg_temp.t_run('P-S09 head cannot edit the plan after submit (sees the row for withdraw; trigger refuses the edit)', 'a03', $q$update public.resupply_plans set title = 'x' where id = '{x:0401}'$q$, 'error', 'Rencana bekal ulang yang sudah diajukan tidak dapat diubah.', '42501');
select pg_temp.t_run('P-S10 head cannot delete the plan after submit', 'a03', $q$delete from public.resupply_plans where id = '{x:0401}'$q$, 'rows=0');
select pg_temp.t_run('P-S11 owner session cannot delete a submitted plan (trigger)', 'owner', $q$delete from public.resupply_plans where id = '{x:0401}'$q$, 'error', 'sudah diajukan tidak dapat dihapus', '42501');
select pg_temp.t_run('P-S12 admin cannot approve a draft directly', 'a01', $q$update public.resupply_plans set status = 'disetujui' where id = '{x:0403}'$q$, 'error', 'harus diajukan sebelum disetujui', '23514');
select pg_temp.t_run('P-S13 head cannot approve (sees the row for withdraw; trigger refuses)', 'a03', $q$update public.resupply_plans set status = 'disetujui' where id = '{x:0401}'$q$, 'error', 'Hanya Komandan atau Admin yang dapat menyetujui', '42501');
select pg_temp.t_run('P-S14 commander cannot change content while approving', 'a02', $q$update public.resupply_plans set status = 'disetujui', title = 'Diubah' where id = '{x:0401}'$q$, 'error', 'hanya dapat menambahkan catatan', '42501');
select pg_temp.t_run('P-S15 commander cannot send the plan back to draft', 'a02', $q$update public.resupply_plans set status = 'draf' where id = '{x:0401}'$q$, 'error', 'dikembalikan ke draf', '42501');
select pg_temp.t_run('P-S16 commander note over 2000 characters refused', 'a02',
  format($q$update public.resupply_plans set status = 'disetujui', commander_note = %L where id = '{x:0401}'$q$, repeat('n', 2001)), 'error', 'Catatan Komandan maksimal 2000', '23514');
select pg_temp.t_run('P-S17 commander approves P1 ("Disetujui Komandan")', 'a02', $q$update public.resupply_plans set status = 'disetujui', commander_note = ' Disetujui, laksanakan. ' where id = '{x:0401}' returning id$q$, 'rows=1');
select pg_temp.t_check('P-C04 P1 approved: approved_by/name/at by trigger, note trimmed',
  (select status = 'disetujui' and approved_by = pg_temp.q('{a02}')::uuid and approved_by_name = 'Letkol Uji Komandan A' and approved_at = now()
          and commander_note = 'Disetujui, laksanakan.'
     from public.resupply_plans where id = pg_temp.q('{x:0401}')::uuid));
select pg_temp.t_run('P-L01 commander cannot change an approved plan', 'a02', $q$update public.resupply_plans set commander_note = 'x' where id = '{x:0401}'$q$, 'rows=0');
select pg_temp.t_run('P-L02 owner session cannot change an approved plan (trigger)', 'owner', $q$update public.resupply_plans set title = 'x' where id = '{x:0401}'$q$, 'error', 'bersifat final', '42501');
select pg_temp.t_run('P-L03 owner session cannot delete an approved plan (trigger)', 'owner', $q$delete from public.resupply_plans where id = '{x:0401}'$q$, 'error', 'bersifat final', '42501');
select pg_temp.t_run('P-L04 owner session cannot delete a line of an approved plan (trigger)', 'owner', $q$delete from public.resupply_plan_items where id = '{x:0412}'$q$, 'error', 'selama rencana masih draf', '42501');
select pg_temp.t_run('P-L05 existing behaviour kept: commander deletes inventory item UJI-OPS-08 referenced by an approved plan line', 'a02',
  $q$delete from public.inventory_items where id = '{x:0909}'$q$, 'rows=1');
select pg_temp.t_check('P-C05 the approved line keeps its copied name and quantity; only the link is cleared',
  (select item_id is null and item_name = 'Dapat dihapus uji' and requested_qty = 5 and supply_class = 'I'
     from public.resupply_plan_items where id = pg_temp.q('{x:0413}')::uuid));

-- delete drafts
select pg_temp.t_run('P-X01 OPS operator cannot delete a draft plan', 'a04', $q$delete from public.resupply_plans where id = '{x:0404}'$q$, 'rows=0');
select pg_temp.t_run('P-X02 OPS head deletes draft P4; its lines go with it', 'a03', $q$delete from public.resupply_plans where id = '{x:0404}'$q$, 'rows=1');
select pg_temp.t_check('P-C06 lines of P4 deleted by cascade', not exists (select 1 from public.resupply_plan_items where id = pg_temp.q('{x:0416}')::uuid));
select pg_temp.t_run('P-X03 LOG operator submits SIN plan P2', 'a09', $q$update public.resupply_plans set status = 'diajukan' where id = '{x:0402}'$q$, 'rows=1');
select pg_temp.t_run('P-X04 creator cannot delete the submitted P2', 'a09', $q$delete from public.resupply_plans where id = '{x:0402}'$q$, 'rows=0');
select pg_temp.t_run('P-X05 LOG operator deletes own LOG draft P5', 'a09', $q$delete from public.resupply_plans where id = '{x:0405}'$q$, 'rows=1');
select pg_temp.t_run('P-R01 viewer reads every unit A plan', 'a07', $q$select count(*)::text from public.resupply_plans$q$, 'val=3');
select pg_temp.t_run('P-R02 unit B admin reads none', 'b01', $q$select count(*)::text from public.resupply_plans$q$, 'val=0');
select pg_temp.t_run('P-R03 anon cannot read plans', 'anon', $q$select 1 from public.resupply_plans$q$, 'error', 'permission denied', '42501');

-- withdraw "Tarik kembali" (DELTA D2): diajukan -> draf by exactly the plan managers of the department
select pg_temp.t_run('P-W00 setup: OPS head creates OPS plan PW1 (25 Nov)', 'a03',
  $q$insert into public.resupply_plans (id, unit_id, department_code, plan_date, title, notes, created_by) values ('{x:0451}', '{A}', 'OPS', '2026-11-25', 'Rencana tarik kembali (rollback)', 'Catatan awal', '{a03}') returning id$q$, 'rows=1');
select pg_temp.t_run('P-W01 setup: OPS head adds line PL1 to PW1', 'a03',
  $q$insert into public.resupply_plan_items (id, plan_id, item_id, item_name, unit_of_measure, current_qty, minimum_qty, requested_qty) values ('{x:0461}', '{x:0451}', '{x:0901}', 'Tali tambat uji', 'gulung', 2, 10, 8) returning id$q$, 'rows=1');
select pg_temp.t_run('P-W02 setup: OPS head submits PW1', 'a03', $q$update public.resupply_plans set status = 'diajukan' where id = '{x:0451}' returning id$q$, 'rows=1');
select pg_temp.t_run('P-W03 commander (not head of OPS, not LOG, not admin) cannot withdraw: sees the row to approve, trigger refuses', 'a02', pg_temp.pw('{x:0451}'), 'error', 'Rencana bekal ulang yang sudah diajukan tidak dapat dikembalikan ke draf.', '42501');
select pg_temp.t_run('P-W04 OPS operator (not head, not LOG) cannot withdraw', 'a04', pg_temp.pw('{x:0451}'), 'rows=0');
select pg_temp.t_run('P-W05 officer SIN cannot withdraw an OPS plan', 'a05', pg_temp.pw('{x:0451}'), 'rows=0');
select pg_temp.t_run('P-W06 SIN department head cannot withdraw an OPS plan', 'a06', pg_temp.pw('{x:0451}'), 'rows=0');
select pg_temp.t_run('P-W07 viewer OPS cannot withdraw', 'a07', pg_temp.pw('{x:0451}'), 'rows=0');
select pg_temp.t_run('P-W08 LOG viewer cannot withdraw', 'a10', pg_temp.pw('{x:0451}'), 'rows=0');
select pg_temp.t_run('P-W09 viewer flagged as OPS department head cannot withdraw', 'a11', pg_temp.pw('{x:0451}'), 'rows=0');
select pg_temp.t_run('P-W10 inactive OPS department head cannot withdraw', 'a08', pg_temp.pw('{x:0451}'), 'rows=0');
select pg_temp.t_run('P-W11 unit B admin cannot withdraw a unit A plan', 'b01', pg_temp.pw('{x:0451}'), 'rows=0');
select pg_temp.t_run('P-W12 unit B OPS department head cannot withdraw a unit A plan', 'b02', pg_temp.pw('{x:0451}'), 'rows=0');
select pg_temp.t_run('P-W13 anon cannot withdraw', 'anon', pg_temp.pw('{x:0451}'), 'error', 'permission denied', '42501');
select pg_temp.t_run('P-W14 head: withdraw + title change in the same update refused', 'a03', pg_temp.pw('{x:0451}', ', title = ''Diubah saat ditarik'''), 'error', 'Saat menarik kembali rencana, isi rencana tidak dapat diubah sekaligus.', '42501');
select pg_temp.t_run('P-W15 head: withdraw + notes change refused', 'a03', pg_temp.pw('{x:0451}', ', notes = ''Catatan baru'''), 'error', 'Saat menarik kembali rencana, isi rencana tidak dapat diubah sekaligus.', '42501');
select pg_temp.t_run('P-W16 LOG operator: withdraw + plan_date change refused', 'a09', pg_temp.pw('{x:0451}', ', plan_date = ''2026-11-26'''), 'error', 'Saat menarik kembali rencana, isi rencana tidak dapat diubah sekaligus.', '42501');
select pg_temp.t_run('P-W17 admin: withdraw + commander note refused', 'a01', pg_temp.pw('{x:0451}', ', commander_note = ''Catatan'''), 'error', 'Saat menarik kembali rencana, isi rencana tidak dapat diubah sekaligus.', '42501');
select pg_temp.t_run('P-W18 lines stay locked while the plan is diajukan', 'a03', $q$insert into public.resupply_plan_items (plan_id, item_name, requested_qty) values ('{x:0451}', 'Terlambat', 1)$q$, 'error', 'selama rencana masih draf', '42501');
select pg_temp.t_check('P-C07 PW1 unchanged after the refused withdraws',
  (select status = 'diajukan' and submitted_by = pg_temp.q('{a03}')::uuid and title = 'Rencana tarik kembali (rollback)' and notes = 'Catatan awal'
          and plan_date = '2026-11-25' and commander_note is null
     from public.resupply_plans where id = pg_temp.q('{x:0451}')::uuid));
select pg_temp.t_run('P-W19 OPS department head withdraws PW1 (client call returns the row)', 'a03', pg_temp.pw('{x:0451}'), 'rows=1');
select pg_temp.t_check('P-C08 PW1 back to draf: submitted_by/name/at cleared, content and creator kept',
  (select status = 'draf' and submitted_by is null and submitted_by_name is null and submitted_at is null and approved_by is null and approved_at is null
          and commander_note is null and title = 'Rencana tarik kembali (rollback)' and notes = 'Catatan awal' and plan_date = '2026-11-25'
          and created_by = pg_temp.q('{a03}')::uuid and updated_at = now()
     from public.resupply_plans where id = pg_temp.q('{x:0451}')::uuid));
select pg_temp.t_check('P-C09 audit trail: the withdraw is one UPDATE row by the head with status draf and empty submit',
  (select count(*) = 1 from public.audit_logs
    where table_name = 'resupply_plans' and record_id = pg_temp.q('{x:0451}') and action = 'UPDATE' and actor_id = pg_temp.q('{a03}')::uuid
      and new_data->>'status' = 'draf' and new_data->'submitted_by' = 'null'::jsonb and unit_id = pg_temp.q('{A}')::uuid));
select pg_temp.t_run('P-W20 withdrawing a draf again affects 0 rows', 'a03', pg_temp.pw('{x:0451}'), 'rows=0');
select pg_temp.t_run('P-W21 lines editable again after withdraw: head adds PL2', 'a03', $q$insert into public.resupply_plan_items (id, plan_id, item_name, requested_qty) values ('{x:0462}', '{x:0451}', 'Baris tambahan setelah ditarik', 2) returning id$q$, 'rows=1');
select pg_temp.t_run('P-W22 lines editable again after withdraw: head edits PL1', 'a03', $q$update public.resupply_plan_items set requested_qty = 9 where id = '{x:0461}' returning id$q$, 'rows=1');
select pg_temp.t_run('P-W23 plan content editable again after withdraw: head edits notes', 'a03', $q$update public.resupply_plans set notes = 'Diperbaiki setelah ditarik (rollback)' where id = '{x:0451}' returning id$q$, 'rows=1');
select pg_temp.t_run('P-W24 head submits PW1 again', 'a03', $q$update public.resupply_plans set status = 'diajukan' where id = '{x:0451}' returning id$q$, 'rows=1');
select pg_temp.t_run('P-W25 LOG operator withdraws the OPS plan (LOG manages every department)', 'a09', pg_temp.pw('{x:0451}'), 'rows=1');
select pg_temp.t_run('P-W26 LOG operator submits PW1 again', 'a09', $q$update public.resupply_plans set status = 'diajukan' where id = '{x:0451}' returning id$q$, 'rows=1');
select pg_temp.t_check('P-C10 resubmit stamps the new submitter',
  (select status = 'diajukan' and submitted_by = pg_temp.q('{a09}')::uuid and submitted_by_name = 'Serka Uji Operator Log A' and submitted_at = now()
     from public.resupply_plans where id = pg_temp.q('{x:0451}')::uuid));
select pg_temp.t_run('P-W27 admin withdraws PW1 (forged system columns ignored)', 'a01',
  pg_temp.pw('{x:0451}', ', submitted_by = ''{a01}'', submitted_at = now(), approved_by = ''{a02}'', created_by = ''{a01}'''), 'rows=1');
select pg_temp.t_check('P-C11 admin withdraw: draf, submit/approve empty, creator kept',
  (select status = 'draf' and submitted_by is null and submitted_at is null and approved_by is null and created_by = pg_temp.q('{a03}')::uuid
     from public.resupply_plans where id = pg_temp.q('{x:0451}')::uuid));
select pg_temp.t_run('P-W28 setup: head submits PW1 again', 'a03', $q$update public.resupply_plans set status = 'diajukan' where id = '{x:0451}' returning id$q$, 'rows=1');
update public.profiles set is_department_head = true where id = pg_temp.q('{a02}')::uuid;
select pg_temp.t_run('P-W29 commander who is also the OPS department head (plan manager) may withdraw', 'a02', pg_temp.pw('{x:0451}'), 'rows=1');
update public.profiles set is_department_head = false where id = pg_temp.q('{a02}')::uuid;
select pg_temp.t_check('P-C12 commander profile reset (not department head)',
  (select not is_department_head and role::text = 'commander' from public.profiles where id = pg_temp.q('{a02}')::uuid));
select pg_temp.t_run('P-W30 setup: head submits PW1 again', 'a03', $q$update public.resupply_plans set status = 'diajukan' where id = '{x:0451}' returning id$q$, 'rows=1');
select pg_temp.t_run('P-W31 setup: commander approves PW1', 'a02', $q$update public.resupply_plans set status = 'disetujui' where id = '{x:0451}' returning id$q$, 'rows=1');
select pg_temp.t_run('P-W32 head cannot withdraw after Disetujui Komandan', 'a03', pg_temp.pw('{x:0451}'), 'rows=0');
select pg_temp.t_run('P-W33 LOG operator cannot withdraw after Disetujui Komandan', 'a09', pg_temp.pw('{x:0451}'), 'rows=0');
select pg_temp.t_run('P-W34 admin cannot withdraw after Disetujui Komandan', 'a01', pg_temp.pw('{x:0451}'), 'rows=0');
select pg_temp.t_run('P-W35 owner session cannot return an approved plan to draf (trigger, existing message)', 'owner', $q$update public.resupply_plans set status = 'draf' where id = '{x:0451}'$q$, 'error', 'bersifat final', '42501');
select pg_temp.t_run('P-W36 lines locked again after approval', 'a03', $q$insert into public.resupply_plan_items (plan_id, item_name, requested_qty) values ('{x:0451}', 'Terlambat', 1)$q$, 'error', 'selama rencana masih draf', '42501');
select pg_temp.t_check('P-C13 PW1 final with both lines; draf UPDATE audit rows = withdraws by head, LOG operator, admin, commander-as-head + the head''s line-period notes edit',
  (select status = 'disetujui' and approved_by = pg_temp.q('{a02}')::uuid and notes = 'Diperbaiki setelah ditarik (rollback)'
     from public.resupply_plans where id = pg_temp.q('{x:0451}')::uuid)
  and (select count(*) = 2 from public.resupply_plan_items where plan_id = pg_temp.q('{x:0451}')::uuid)
  and (select string_agg(p.role::text, ',' order by p.role::text, l.id) = 'admin,commander,officer,officer,operator'
         from public.audit_logs l join public.profiles p on p.id = l.actor_id
        where l.table_name = 'resupply_plans' and l.record_id = pg_temp.q('{x:0451}') and l.action = 'UPDATE' and l.new_data->>'status' = 'draf'),
  (select string_agg(p.role::text, ',' order by p.role::text, l.id) from public.audit_logs l join public.profiles p on p.id = l.actor_id
    where l.table_name = 'resupply_plans' and l.record_id = pg_temp.q('{x:0451}') and l.action = 'UPDATE' and l.new_data->>'status' = 'draf'));

-- =====================================================================================
-- L. liferafts
-- =====================================================================================
select pg_temp.t_run('L-A01 officer adds LR-01 (code trimmed, default condition Baik, forged updated_by ignored)', 'a03',
  $q$insert into public.liferafts (id, unit_id, code, location, capacity_persons, raft_type, next_service_date, updated_by, updated_by_name)
     values ('{x:0501}', '{A}', ' LR-01 ', 'Geladak kapal kanan', 25, 'Rakit kembung', '2026-12-15', '{a01}', 'Palsu') returning id$q$, 'rows=1');
select pg_temp.t_check('L-C01 LR-01 stored with updated_by = officer and default condition',
  (select code = 'LR-01' and condition = 'Baik' and updated_by = pg_temp.q('{a03}')::uuid and updated_by_name = 'Mayor Uji Kadepops A' and updated_at = now()
     from public.liferafts where id = pg_temp.q('{x:0501}')::uuid));
select pg_temp.t_run('L-A02 commander adds LR-02', 'a02', $q$insert into public.liferafts (id, unit_id, code, location, condition) values ('{x:0502}', '{A}', 'LR-02', 'Geladak kapal kiri', 'Perlu Perhatian')$q$, 'rows=1');
select pg_temp.t_run('L-A03 unit B may use the same code LR-01', 'b02', $q$insert into public.liferafts (unit_id, code, location) values ('{B}', 'LR-01', 'Unit B')$q$, 'rows=1');
select pg_temp.t_run('L-D01 operator cannot add', 'a04', $q$insert into public.liferafts (unit_id, code, location) values ('{A}', 'LR-09', 'x')$q$, 'error', 'Hanya Admin, Komandan atau Perwira', '42501');
select pg_temp.t_run('L-D02 viewer cannot add', 'a07', $q$insert into public.liferafts (unit_id, code, location) values ('{A}', 'LR-09', 'x')$q$, 'error', 'Hanya Admin, Komandan atau Perwira', '42501');
select pg_temp.t_run('L-D03 inactive officer cannot add', 'a08', $q$insert into public.liferafts (unit_id, code, location) values ('{A}', 'LR-09', 'x')$q$, 'error', 'Hanya Admin, Komandan atau Perwira', '42501');
select pg_temp.t_run('L-D04 duplicate code (case-insensitive) refused', 'a05', $q$insert into public.liferafts (unit_id, code, location) values ('{A}', 'lr-01', 'x')$q$, 'error', 'sudah dipakai', '23505');
select pg_temp.t_run('L-D05 unknown condition refused', 'a03', $q$insert into public.liferafts (unit_id, code, location, condition) values ('{A}', 'LR-09', 'x', 'Hilang')$q$, 'error', 'condition', '23514');
select pg_temp.t_run('L-D06 capacity 0 refused', 'a03', $q$insert into public.liferafts (unit_id, code, location, capacity_persons) values ('{A}', 'LR-09', 'x', 0)$q$, 'error', 'capacity_persons', '23514');
select pg_temp.t_run('L-D07 capacity 201 refused', 'a03', $q$insert into public.liferafts (unit_id, code, location, capacity_persons) values ('{A}', 'LR-09', 'x', 201)$q$, 'error', 'capacity_persons', '23514');
select pg_temp.t_run('L-D08 code over 30 characters refused', 'a03', format($q$insert into public.liferafts (unit_id, code, location) values ('{A}', %L, 'x')$q$, repeat('k', 31)), 'error', 'Kode rakit wajib diisi', '23514');
select pg_temp.t_run('L-D09 blank location refused', 'a03', $q$insert into public.liferafts (unit_id, code, location) values ('{A}', 'LR-09', ' ')$q$, 'error', 'Lokasi rakit wajib diisi', '23514');
select pg_temp.t_run('L-D10 unit A officer cannot add for unit B', 'a03', $q$insert into public.liferafts (unit_id, code, location) values ('{B}', 'LR-09', 'x')$q$, 'error', 'unit Anda sendiri', '42501');
select pg_temp.t_run('L-D11 anon cannot add', 'anon', $q$insert into public.liferafts (unit_id, code, location) values ('{A}', 'LR-09', 'x')$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('L-E01 another officer updates LR-01 (updated_by follows; unit move ignored)', 'a05', $q$update public.liferafts set location = 'Geladak kapal kanan belakang', unit_id = '{B}' where id = '{x:0501}'$q$, 'rows=1');
select pg_temp.t_check('L-C02 LR-01 updated by the SIN officer, still unit A',
  (select updated_by = pg_temp.q('{a05}')::uuid and updated_by_name = 'Lettu Uji Perwira Sin A' and unit_id = pg_temp.q('{A}')::uuid and location = 'Geladak kapal kanan belakang'
     from public.liferafts where id = pg_temp.q('{x:0501}')::uuid));
select pg_temp.t_run('L-E02 renaming LR-02 to an existing code refused', 'a05', $q$update public.liferafts set code = 'LR-01' where id = '{x:0502}'$q$, 'error', 'sudah dipakai', '23505');
select pg_temp.t_run('L-E03 operator cannot update', 'a04', $q$update public.liferafts set location = 'x' where id = '{x:0501}'$q$, 'rows=0');
select pg_temp.t_run('L-E04 unit B admin cannot update a unit A liferaft', 'b01', $q$update public.liferafts set location = 'x' where id = '{x:0501}'$q$, 'rows=0');
select pg_temp.t_run('L-R01 viewer reads the 2 unit A liferafts', 'a07', $q$select count(*)::text from public.liferafts$q$, 'val=2');
select pg_temp.t_run('L-R02 anon cannot read', 'anon', $q$select 1 from public.liferafts$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('L-X01 officer cannot delete', 'a03', $q$delete from public.liferafts where id = '{x:0501}'$q$, 'rows=0');
select pg_temp.t_run('L-X02 unit B admin cannot delete', 'b01', $q$delete from public.liferafts where id = '{x:0501}'$q$, 'rows=0');
select pg_temp.t_run('L-X03 commander deletes LR-01', 'a02', $q$delete from public.liferafts where id = '{x:0501}'$q$, 'rows=1');
select pg_temp.t_run('L-X04 admin deletes LR-02', 'a01', $q$delete from public.liferafts where id = '{x:0502}'$q$, 'rows=1');

-- =====================================================================================
-- T. tide_entries
-- =====================================================================================
select pg_temp.t_run('T-A01 officer adds a pasang entry (kind normalised; forged name ignored)', 'a03',
  $q$insert into public.tide_entries (id, unit_id, station, entry_date, entry_time, kind, height_m, source_ref, created_by, created_by_name)
     values ('{x:0601}', '{A}', ' Stasiun uji ', '2026-11-30', '06:12', ' Pasang ', 1.8, 'Daftar pasang surut uji (rollback)', '{a03}', 'Palsu') returning id$q$, 'rows=1');
select pg_temp.t_check('T-C01 entry stored: kind pasang, station trimmed, created_by_name from profile',
  (select kind = 'pasang' and station = 'Stasiun uji' and created_by_name = 'Mayor Uji Kadepops A' and created_at = now() and height_m = 1.8
     from public.tide_entries where id = pg_temp.q('{x:0601}')::uuid));
select pg_temp.t_run('T-A02 SIN officer pastes 3 CSV rows in one insert', 'a05',
  $q$insert into public.tide_entries (id, unit_id, station, entry_date, entry_time, kind, height_m, current_speed_kn, current_dir_deg, source_ref, created_by) values
     ('{x:0602}', '{A}', 'Stasiun uji', '2026-11-30', '12:30', 'surut', 0.4, null, null, 'Tabel uji (rollback)', '{a05}'),
     ('{x:0603}', '{A}', 'Stasiun uji', '2026-11-30', '18:40', 'pasang', 1.6, null, null, 'Tabel uji (rollback)', '{a05}'),
     ('{x:0604}', '{A}', 'Stasiun uji', '2026-11-30', null, 'arus', null, 1.2, 270, 'Tabel uji (rollback)', '{a05}')$q$, 'rows=3');
select pg_temp.t_run('T-A03 commander adds an arus entry', 'a02',
  $q$insert into public.tide_entries (id, unit_id, station, entry_date, kind, current_speed_kn, current_dir_deg, source_ref, created_by) values ('{x:0605}', '{A}', 'Selat uji', '2026-11-30', 'arus', 2.5, 90, 'Tabel arus uji (rollback)', '{a02}')$q$, 'rows=1');
select pg_temp.t_run('T-D01 operator cannot add', 'a04', $q$insert into public.tide_entries (unit_id, station, entry_date, kind, source_ref, created_by) values ('{A}', 's', '2026-11-30', 'pasang', 'r', '{a04}')$q$, 'error', 'Hanya Admin, Komandan atau Perwira', '42501');
select pg_temp.t_run('T-D02 viewer cannot add', 'a07', $q$insert into public.tide_entries (unit_id, station, entry_date, kind, source_ref, created_by) values ('{A}', 's', '2026-11-30', 'pasang', 'r', '{a07}')$q$, 'error', 'Hanya Admin, Komandan atau Perwira', '42501');
select pg_temp.t_run('T-D03 inactive officer cannot add', 'a08', $q$insert into public.tide_entries (unit_id, station, entry_date, kind, source_ref, created_by) values ('{A}', 's', '2026-11-30', 'pasang', 'r', '{a08}')$q$, 'error', 'Hanya Admin, Komandan atau Perwira', '42501');
select pg_temp.t_run('T-D04 unknown kind refused', 'a03', $q$insert into public.tide_entries (unit_id, station, entry_date, kind, source_ref, created_by) values ('{A}', 's', '2026-11-30', 'banjir', 'r', '{a03}')$q$, 'error', 'kind', '23514');
select pg_temp.t_run('T-D05 current direction 361 refused', 'a03', $q$insert into public.tide_entries (unit_id, station, entry_date, kind, current_dir_deg, source_ref, created_by) values ('{A}', 's', '2026-11-30', 'arus', 361, 'r', '{a03}')$q$, 'error', 'current_dir_deg', '23514');
select pg_temp.t_run('T-D06 height 31 m refused', 'a03', $q$insert into public.tide_entries (unit_id, station, entry_date, kind, height_m, source_ref, created_by) values ('{A}', 's', '2026-11-30', 'pasang', 31, 'r', '{a03}')$q$, 'error', 'height_m', '23514');
select pg_temp.t_run('T-D07 negative current speed refused', 'a03', $q$insert into public.tide_entries (unit_id, station, entry_date, kind, current_speed_kn, source_ref, created_by) values ('{A}', 's', '2026-11-30', 'arus', -1, 'r', '{a03}')$q$, 'error', 'current_speed_kn', '23514');
select pg_temp.t_run('T-D08 missing source reference refused (no unsourced data)', 'a03', $q$insert into public.tide_entries (unit_id, station, entry_date, kind, source_ref, created_by) values ('{A}', 's', '2026-11-30', 'pasang', '  ', '{a03}')$q$, 'error', 'Sumber data wajib diisi', '23514');
select pg_temp.t_run('T-D09 blank station refused', 'a03', $q$insert into public.tide_entries (unit_id, station, entry_date, kind, source_ref, created_by) values ('{A}', '', '2026-11-30', 'pasang', 'r', '{a03}')$q$, 'error', 'Nama stasiun wajib diisi', '23514');
select pg_temp.t_run('T-D10 on behalf of another account refused', 'a03', $q$insert into public.tide_entries (unit_id, station, entry_date, kind, source_ref, created_by) values ('{A}', 's', '2026-11-30', 'pasang', 'r', '{a02}')$q$, 'error', 'atas nama akun sendiri', '42501');
select pg_temp.t_run('T-D11 for unit B refused', 'a03', $q$insert into public.tide_entries (unit_id, station, entry_date, kind, source_ref, created_by) values ('{B}', 's', '2026-11-30', 'pasang', 'r', '{a03}')$q$, 'error', 'unit Anda sendiri', '42501');
select pg_temp.t_run('T-D12 anon cannot add', 'anon', $q$insert into public.tide_entries (unit_id, station, entry_date, kind, source_ref, created_by) values ('{A}', 's', '2026-11-30', 'pasang', 'r', '{a03}')$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('T-U01 creator cannot edit (no UPDATE privilege)', 'a03', $q$update public.tide_entries set height_m = 2 where id = '{x:0601}'$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('T-U02 owner session cannot edit (trigger)', 'owner', $q$update public.tide_entries set height_m = 2 where id = '{x:0601}'$q$, 'error', 'tidak dapat diubah', '42501');
select pg_temp.t_run('T-R01 viewer reads the 5 unit A entries', 'a07', $q$select count(*)::text from public.tide_entries$q$, 'val=5');
select pg_temp.t_run('T-R02 unit B admin reads none', 'b01', $q$select count(*)::text from public.tide_entries$q$, 'val=0');
select pg_temp.t_run('T-R03 anon cannot read', 'anon', $q$select 1 from public.tide_entries$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('T-X01 another officer cannot delete someone else''s entry', 'a05', $q$delete from public.tide_entries where id = '{x:0601}'$q$, 'rows=0');
select pg_temp.t_run('T-X02 operator cannot delete', 'a04', $q$delete from public.tide_entries where id = '{x:0602}'$q$, 'rows=0');
select pg_temp.t_run('T-X03 unit B admin cannot delete', 'b01', $q$delete from public.tide_entries where id = '{x:0602}'$q$, 'rows=0');
select pg_temp.t_run('T-X04 creator deletes own entry', 'a03', $q$delete from public.tide_entries where id = '{x:0601}'$q$, 'rows=1');
select pg_temp.t_run('T-X05 commander deletes the officer''s entry', 'a02', $q$delete from public.tide_entries where id = '{x:0602}'$q$, 'rows=1');

-- =====================================================================================
-- V. vessel_sensor_readings + ingest_vessel_sensor
-- =====================================================================================
select pg_temp.t_run('V-S01 service_role ingests a gyro heading (HDT) with the hardware token', 'service',
  $q$select (public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now() - interval '30 seconds', 'gyro', 123.4, null, null, null, null, null, null, '$HEHDT,123.4,T*2A'))->>'ok'$q$, 'val=true');
select pg_temp.t_run('V-S02 echo sounder depth (source case-insensitive)', 'service',
  $q$select (public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now() - interval '20 seconds', ' ECHO_SOUNDER ', null, 45.2, null, null, null, null, null, null))->>'source'$q$, 'val=echo_sounder');
select pg_temp.t_run('V-S03 weather station: temperature, humidity, pressure, wind', 'service',
  $q$select (public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now() - interval '10 seconds', 'weather_station', null, null, 28.5, 81, 1009.6, 12.3, 135, '$WIMDA,...'))->>'unit_id'$q$, 'val=7e572000-0000-4000-8000-00000000aaaa');
select pg_temp.t_run('V-S04 no source -> onboard_sensor; no time -> now()', 'service',
  $q$select (public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', null, null, null, 12, null, null, null, null, null, null))->>'source'$q$, 'val=onboard_sensor');
select pg_temp.t_run('V-S05 raw sentence cut to 200 characters', 'service',
  format($q$select (public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'gyro', 0, null, null, null, null, null, null, %L))->>'ok'$q$, repeat('r', 300)), 'val=true');
select pg_temp.t_check('V-C01 stored rows: gyro heading 123.4 with raw HDT; depth row; weather row; reading_at now() for the null time; raw cut to 200',
  (select count(*) = 5 from public.vessel_sensor_readings where unit_id = pg_temp.q('{A}')::uuid)
  and exists (select 1 from public.vessel_sensor_readings where unit_id = pg_temp.q('{A}')::uuid and source = 'gyro' and heading_true_deg = 123.4 and raw_sentence = '$HEHDT,123.4,T*2A' and depth_m is null)
  and exists (select 1 from public.vessel_sensor_readings where unit_id = pg_temp.q('{A}')::uuid and source = 'echo_sounder' and depth_m = 45.2 and heading_true_deg is null)
  and exists (select 1 from public.vessel_sensor_readings where unit_id = pg_temp.q('{A}')::uuid and source = 'weather_station' and air_temp_c = 28.5 and humidity_pct = 81
                and pressure_hpa = 1009.6 and wind_speed_kn = 12.3 and wind_dir_deg = 135)
  and exists (select 1 from public.vessel_sensor_readings where unit_id = pg_temp.q('{A}')::uuid and source = 'onboard_sensor' and reading_at = now() and received_at = now())
  and exists (select 1 from public.vessel_sensor_readings where unit_id = pg_temp.q('{A}')::uuid and char_length(raw_sentence) = 200 and heading_true_deg = 0));
select pg_temp.t_run('V-S06 the same hardware token is accepted by the unchanged ingest_vessel_gps', 'service',
  $q$select (public.ingest_vessel_gps('uji-token-sensor-7e572000-rollback', -6.1, 106.8, 10, 45, 9, 'gps', now(), 'onboard_gps'))->>'ok'$q$, 'val=true');
select pg_temp.t_run('V-D01 wrong token refused', 'service', $q$select public.ingest_vessel_sensor('token-salah', now(), 'gyro', 10, null, null, null, null, null, null, null)$q$, 'error', 'Invalid sensor ingest credential', '42501');
select pg_temp.t_run('V-D02 null token refused', 'service', $q$select public.ingest_vessel_sensor(null, now(), 'gyro', 10, null, null, null, null, null, null, null)$q$, 'error', 'Invalid sensor ingest credential', '42501');
select pg_temp.t_run('V-D03 empty token refused', 'service', $q$select public.ingest_vessel_sensor('', now(), 'gyro', 10, null, null, null, null, null, null, null)$q$, 'error', 'Invalid sensor ingest credential', '42501');
select pg_temp.t_run('V-D04 heading 360 refused (0 <= x < 360)', 'service', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'gyro', 360, null, null, null, null, null, null, null)$q$, 'error', 'Invalid sensor heading', '22023');
select pg_temp.t_run('V-D05 negative heading refused', 'service', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'gyro', -0.1, null, null, null, null, null, null, null)$q$, 'error', 'Invalid sensor heading', '22023');
select pg_temp.t_run('V-D06 NaN heading refused', 'service', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'gyro', 'NaN', null, null, null, null, null, null, null)$q$, 'error', 'Invalid sensor heading', '22023');
select pg_temp.t_run('V-D07 depth above 12000 m refused', 'service', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'echo_sounder', null, 12000.5, null, null, null, null, null, null)$q$, 'error', 'Invalid sensor depth', '22023');
select pg_temp.t_run('V-D08 negative depth refused', 'service', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'echo_sounder', null, -1, null, null, null, null, null, null)$q$, 'error', 'Invalid sensor depth', '22023');
select pg_temp.t_run('V-D09 air temperature 70.1 refused', 'service', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'weather_station', null, null, 70.1, null, null, null, null, null)$q$, 'error', 'Invalid sensor air temperature', '22023');
select pg_temp.t_run('V-D10 humidity 100.5 refused', 'service', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'weather_station', null, null, null, 100.5, null, null, null, null)$q$, 'error', 'Invalid sensor humidity', '22023');
select pg_temp.t_run('V-D11 pressure 799 refused', 'service', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'weather_station', null, null, null, null, 799, null, null, null)$q$, 'error', 'Invalid sensor pressure', '22023');
select pg_temp.t_run('V-D12 wind speed 201 refused', 'service', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'weather_station', null, null, null, null, null, 201, null, null)$q$, 'error', 'Invalid sensor wind speed', '22023');
select pg_temp.t_run('V-D13 wind direction 360.5 refused', 'service', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'weather_station', null, null, null, null, null, null, 360.5, null)$q$, 'error', 'Invalid sensor wind direction', '22023');
select pg_temp.t_run('V-D14 unknown source refused', 'service', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'radar', 10, null, null, null, null, null, null, null)$q$, 'error', 'Invalid sensor source', '22023');
select pg_temp.t_run('V-D15 reading without any measurement refused', 'service', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'gyro', null, null, null, null, null, null, null, '$HEHDT,,T')$q$, 'error', 'no measurement', '22023');
select pg_temp.t_run('V-D16 reading 10 minutes in the future refused', 'service', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now() + interval '10 minutes', 'gyro', 10, null, null, null, null, null, null, null)$q$, 'error', 'Invalid sensor reading time', '22023');
select pg_temp.t_run('V-D17 admin (authenticated) cannot execute the ingest function', 'a01', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'gyro', 10, null, null, null, null, null, null, null)$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('V-D18 anon cannot execute the ingest function', 'anon', $q$select public.ingest_vessel_sensor('uji-token-sensor-7e572000-rollback', now(), 'gyro', 10, null, null, null, null, null, null, null)$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('V-D19 admin cannot insert readings directly (no simulated/browser telemetry)', 'a01',
  $q$insert into public.vessel_sensor_readings (unit_id, reading_at, source, heading_true_deg) values ('{A}', now(), 'gyro', 10)$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('V-D20 admin cannot update readings', 'a01', $q$update public.vessel_sensor_readings set heading_true_deg = 1$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('V-D21 admin cannot delete readings', 'a01', $q$delete from public.vessel_sensor_readings$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('V-D22 owner session cannot update a reading (trigger)', 'owner', $q$update public.vessel_sensor_readings set heading_true_deg = 1 where unit_id = '{A}'$q$, 'error', 'Data sensor tidak dapat diubah', '42501');
select pg_temp.t_run('V-D23 service_role cannot update a reading (trigger)', 'service', $q$update public.vessel_sensor_readings set depth_m = 1 where unit_id = '{A}'$q$, 'error', 'Data sensor tidak dapat diubah', '42501');
select pg_temp.t_run('V-R01 operator reads the 5 unit A readings', 'a04', $q$select count(*)::text from public.vessel_sensor_readings$q$, 'val=5');
select pg_temp.t_run('V-R02 viewer reads the latest gyro heading', 'a07',
  $q$select heading_true_deg::text from public.vessel_sensor_readings where heading_true_deg is not null and source = 'gyro' order by reading_at desc limit 1$q$, 'val=0');
select pg_temp.t_run('V-R03 unit B admin reads none of unit A', 'b01', $q$select count(*)::text from public.vessel_sensor_readings$q$, 'val=0');
select pg_temp.t_run('V-R04 inactive account reads nothing', 'a08', $q$select count(*)::text from public.vessel_sensor_readings$q$, 'val=0');
select pg_temp.t_run('V-R05 anon cannot read', 'anon', $q$select 1 from public.vessel_sensor_readings$q$, 'error', 'permission denied', '42501');
select pg_temp.t_check('V-C02 refused ingests left no row', (select count(*) = 5 from public.vessel_sensor_readings where unit_id = pg_temp.q('{A}')::uuid));

-- X (readiness, night orders) -------------------------------------------------------
select pg_temp.t_run('X-A1 anon cannot execute the readiness policy helpers', 'anon', $q$select private.readiness_can_draft('OPS')$q$, 'error', null, '42501');
select pg_temp.t_check('X-A2 night orders and acknowledgements are in audit_logs with the acting account',
  (select count(*) filter (where table_name = 'night_orders' and action = 'INSERT' and actor_id = pg_temp.q('{a02}')::uuid) >= 1
      and count(*) filter (where table_name = 'night_orders' and action = 'DELETE' and actor_id = pg_temp.q('{a01}')::uuid) = 2
      and count(*) filter (where table_name = 'night_order_acks' and action = 'INSERT') = 4
     from public.audit_logs where unit_id = pg_temp.q('{A}')::uuid));
select pg_temp.t_check('X-A3 nothing was written to unit B by unit A accounts (readiness, night orders)',
  (select count(*) = 1 from public.readiness_reports where unit_id = pg_temp.q('{B}')::uuid)
  and not exists (select 1 from public.night_orders where unit_id = pg_temp.q('{B}')::uuid)
  and not exists (select 1 from public.night_order_acks where unit_id = pg_temp.q('{B}')::uuid));
select pg_temp.t_check('INFO-A raw-source fingerprint of the migration-1 functions (compare with the same part run locally)',
  true,
  (select md5(string_agg(p.oid::regprocedure::text || ':' || p.prosrc || ':' || p.prosecdef::text || ':' || coalesce(p.proconfig::text, '') || ':'
                         || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text collate "C"))
     from pg_proc p where p.oid in ('private.readiness_can_draft(text)'::regprocedure, 'private.readiness_can_submit(text)'::regprocedure,
       'private.guard_readiness_report()'::regprocedure, 'private.snapshot_readiness_report()'::regprocedure, 'private.guard_night_order()'::regprocedure,
       'private.guard_night_order_ack()'::regprocedure, 'private.guard_crew_notice()'::regprocedure)));
-- X (crew notices) -------------------------------------------------------------------
select pg_temp.t_check('X-B1 crew notices are in audit_logs (insert and delete) with the acting account',
  (select count(*) filter (where action = 'INSERT' and actor_id = pg_temp.q('{a03}')::uuid) = 1
      and count(*) filter (where action = 'DELETE' and actor_id = pg_temp.q('{a02}')::uuid) = 1
     from public.audit_logs where unit_id = pg_temp.q('{A}')::uuid and table_name = 'crew_notices'));
select pg_temp.t_check('X-B2 nothing was written to unit B (crew notices)',
  not exists (select 1 from public.crew_notices where unit_id = pg_temp.q('{B}')::uuid));
-- X (resupply, reference lists, sensors) ------------------------------------------------
select pg_temp.t_run('X-C1 anon cannot execute can_manage_resupply', 'anon', $q$select private.can_manage_resupply('OPS')$q$, 'error', null, '42501');
select pg_temp.t_check('X-C2 resupply plans/lines, liferafts and tide entries are in audit_logs',
  (select count(distinct table_name) = 4 from public.audit_logs where unit_id = pg_temp.q('{A}')::uuid
     and table_name in ('resupply_plans', 'resupply_plan_items', 'liferafts', 'tide_entries')));
select pg_temp.t_check('X-C3 no audit rows for sensor telemetry (high-volume, no user actor)',
  not exists (select 1 from public.audit_logs where table_name = 'vessel_sensor_readings'));
select pg_temp.t_check('X-C4 nothing was written to unit B by unit A accounts (resupply, liferafts, tide, sensors)',
  not exists (select 1 from public.resupply_plans where unit_id = pg_temp.q('{B}')::uuid)
  and (select count(*) = 1 from public.liferafts where unit_id = pg_temp.q('{B}')::uuid)
  and not exists (select 1 from public.tide_entries where unit_id = pg_temp.q('{B}')::uuid)
  and not exists (select 1 from public.vessel_sensor_readings where unit_id = pg_temp.q('{B}')::uuid));
select pg_temp.t_check('INFO-C raw-source fingerprint of the migration-2/3 functions (compare with the same part run locally)',
  true,
  (select md5(string_agg(p.oid::regprocedure::text || ':' || p.prosrc || ':' || p.prosecdef::text || ':' || coalesce(p.proconfig::text, '') || ':'
                         || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text collate "C"))
     from pg_proc p where p.oid in ('private.can_manage_resupply(text)'::regprocedure, 'private.guard_resupply_plan()'::regprocedure,
       'private.guard_resupply_plan_item()'::regprocedure, 'private.prepare_liferaft()'::regprocedure, 'private.guard_tide_entry()'::regprocedure,
       'private.block_vessel_sensor_reading_update()'::regprocedure,
       'public.ingest_vessel_sensor(text,timestamptz,text,numeric,numeric,numeric,numeric,numeric,numeric,numeric,text)'::regprocedure)));
select pg_temp.t_check('INFO-01 raw-source fingerprint of the 14 new functions (version independent; compare with the file run)',
  true,
  (select md5(string_agg(p.oid::regprocedure::text || ':' || p.prosrc || ':' || p.prosecdef::text || ':' || coalesce(p.proconfig::text, '') || ':'
                         || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text collate "C"))
     from pg_proc p join t_newfn f on p.oid = f.sig::regprocedure));
select pg_temp.t_check('INFO-02 structural fingerprint of the new tables: columns, constraints, indexes, triggers, policies, ACLs',
  true,
  md5(
    (select string_agg(table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, ''), '|' order by table_name collate "C", ordinal_position)
       from information_schema.columns where table_schema = 'public' and table_name in (select relname from t_new))
    || '#' || (select string_agg(c.relname || '.' || con.conname || ':' || pg_get_constraintdef(con.oid), '|' order by c.relname collate "C", con.conname collate "C")
       from pg_constraint con join pg_class c on c.oid = con.conrelid join t_new n on n.relname = c.relname where c.relnamespace = 'public'::regnamespace)
    || '#' || (select string_agg(pg_get_indexdef(i.indexrelid), '|' order by pg_get_indexdef(i.indexrelid) collate "C")
       from pg_index i join pg_class c on c.oid = i.indrelid join t_new n on n.relname = c.relname where c.relnamespace = 'public'::regnamespace)
    || '#' || (select string_agg(pg_get_triggerdef(t.oid), '|' order by pg_get_triggerdef(t.oid) collate "C")
       from pg_trigger t join pg_class c on c.oid = t.tgrelid join t_new n on n.relname = c.relname where not t.tgisinternal and c.relnamespace = 'public'::regnamespace)
    || '#' || (select string_agg(c.relname || '.' || pol.polname || ':' || pol.polcmd::text || ':' || pol.polroles::regrole[]::text || ':'
                                 || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '|' order by c.relname collate "C", pol.polname collate "C")
       from pg_policy pol join pg_class c on c.oid = pol.polrelid join t_new n on n.relname = c.relname)
    || '#' || (select string_agg(c.relname || ':' || c.relrowsecurity::text || ':' || (select string_agg(x.grantee::regrole::text || '=' || x.privilege_type, ',' order by x.grantee::regrole::text collate "C", x.privilege_type collate "C")
                                                          from aclexplode(c.relacl) x where x.grantee in ('anon'::regrole, 'authenticated'::regrole)), '|' order by c.relname collate "C")
       from pg_class c join t_new n on n.relname = c.relname where c.relnamespace = 'public'::regnamespace)));

-- =====================================================================================
-- Result: ONE row (last result set before ROLLBACK)
-- =====================================================================================
select count(*) as total_cases,
       count(*) filter (where pass) as passed,
       count(*) filter (where not pass) as failed,
       coalesce(string_agg(case_no || ' ' || case_name || ' | expected ' || expected || ' | got ' || outcome
                           || coalesce(' | ' || left(detail, 200), ''), E'\n' order by case_no) filter (where not pass), 'none') as failures,
       coalesce(string_agg(split_part(case_name, ' ', 1) || '=' || detail, '; ' order by case_no) filter (where case_name like 'INFO%'), '') as fingerprints,
       (select string_agg(p.proname || ':' || left(md5(p.prosrc), 8) || '/' || left(md5(regexp_replace(p.prosrc, '\s+', ' ', 'g')), 8), ' ' order by p.proname collate "C")
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname in ('private', 'public')
           and p.proname in ('readiness_can_draft', 'readiness_can_submit', 'guard_readiness_report', 'snapshot_readiness_report', 'guard_night_order',
                             'guard_night_order_ack', 'guard_crew_notice', 'can_manage_resupply', 'guard_resupply_plan', 'guard_resupply_plan_item',
                             'prepare_liferaft', 'guard_tide_entry', 'block_vessel_sensor_reading_update', 'ingest_vessel_sensor')) as fn_md5_raw_ws,
       -- Post-apply addition: md5 of the submitted batch up to and including the final ROLLBACK (any text a client
       -- appends after it is ignored); equals the md5 of the text that was sent, which proves which statements ran.
       md5(left(current_query(), length(current_query()) - strpos(reverse(current_query()), reverse('ROLLBACK;')) + 1)) as script_md5
from pg_temp.t_results;

ROLLBACK;
