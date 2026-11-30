BEGIN;
set transaction isolation level repeatable read;
-- ALNAV DMS 2.1.6 - pre-apply test for supabase/migrations/20261130140000_v216_drop_resupply_liferafts.sql
-- (drops public.resupply_plan_items, public.resupply_plans, public.liferafts and the four functions used only by
-- them: private.guard_resupply_plan_item(), private.guard_resupply_plan(), private.can_manage_resupply(text),
-- private.prepare_liferaft()). Owner decision 30 Nov 2026 (spec item 14).
-- EVERYTHING IS ROLLED BACK: the script starts with BEGIN and ends with ROLLBACK (never COMMIT). Run it as the
-- project owner role (postgres), e.g. SQL editor or MCP execute_sql, as ONE batch, BEFORE the migration is applied.
-- What it does:
--   * stores the migration statement (the single DO block of the file, verbatim; P-05 checks its md5) in a temp
--     table and executes exactly that text, so the test runs the real migration inline;
--   * P: pre-state - the three tables, their 12 policies and 6 triggers, the four functions exist; the tables are
--     empty; exclusivity re-verified from the catalog (pg_depend, pg_proc.prosrc, foreign keys, rewrite rules);
--   * G: guard refusals, each inside a PL/pgSQL exception block (a subtransaction = savepoint) that is always
--     rolled back: a liferaft row, a resupply plan, a plan with a line (fixtures written by a fictional Admin
--     through the real 2.1.5 triggers and policies), and a function that still references the tables; each must
--     be refused with SQLSTATE 55000 naming the counts / the function, with nothing dropped; afterwards no fixture
--     is left and the whole catalog + every row count is identical to before (G-05);
--   * D: the real drop on the empty tables, then: the 3 tables (with row types, policies, triggers, indexes,
--     constraints, grants) and the 4 functions are gone; every OTHER object is byte-identical (per-object
--     fingerprints of relations, columns, constraints, indexes, user triggers, foreign-key triggers, policies,
--     functions, types, event triggers, schema ACLs) and every row count in public/private/auth/storage plus
--     max(audit_logs.id) is unchanged; explicit checks for tide_entries, readiness_reports, night_orders,
--     night_order_acks, crew_notices, vessel_sensor_readings and their functions and the shared helpers; object
--     count deltas exactly -3 tables, -4 functions, -12 policies, -6 triggers, -12 indexes; no dangling
--     dependency or foreign-key trigger;
--   * B: behaviour after the drop as fictional accounts (role authenticated + request.jwt.claims, what PostgREST
--     does): tide entries insert/update-refused/delete, the dropped table and function are gone for clients
--     (42P01 / 42883), 2.1.5 tables still readable, an inventory item can still be inserted and deleted.
-- Locks: the real drop (D-01) takes ACCESS EXCLUSIVE locks on public.profiles, public.units and
-- public.inventory_items (removal of the foreign-key triggers) and on the three tables, held until the final
-- ROLLBACK - the D and B sections run in milliseconds, but run the script at a quiet moment. lock_timeout 5 s.
-- Isolation: REPEATABLE READ, so concurrent app traffic (GPS fixes, logins) cannot change the row counts between
-- the snapshots; the script itself only adds throwaway fixtures.
-- Fixture ids use the prefix 7e572160-0000-4000-8000-; no real data is read, changed or printed (row counts are
-- only compared, never returned). The only lasting side effect is sequence advancement (audit_logs.id through the
-- audit triggers of the fixture writes), which ROLLBACK cannot undo.
-- No PL/pgSQL helper in this script mentions the dropped names in its body (the migration refuses when any
-- function source mentions them); the fixture statements are passed as text arguments.
-- Verification record (30 Nov 2026):
--   * production project unrczmuesfcelqeesrnp: read-only catalog inspection first (pg_depend, pg_policy,
--     pg_trigger, pg_proc.prosrc, pg_constraint, pg_views, pg_publication_tables, cron.job, event triggers):
--     the four functions are referenced only by the 12 policies / 6 triggers of the three tables, the only
--     foreign key into them is resupply_plan_items -> resupply_plans, no view/publication/cron job refers to
--     them, the three tables hold 0 rows; then THIS FILE as ONE execute_sql batch (rolled back): 46/46 passed,
--     mig_md5 fd978a48ead9f9eea975aeea6b8e4fd5; a follow-up read-only query confirmed nothing persisted (the
--     three tables, their 12 policies and 6 triggers and the four functions still exist, 0 rows each, no
--     fixture left);
--   * local throwaway PostgreSQL 16 mock (the 2.1.5 migrations verbatim on a stub of the base schema): 46/46;
--     six mutants of the migration (no row guard, a tide policy dropped as well, a data row written, the
--     cascading option, a row already present, a function kept) are each caught by at least one case.
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- =====================================================================================
-- Harness (temporary objects; everything below is rolled back)
-- =====================================================================================
create temp table t_results (
  case_no serial primary key,
  case_name text not null,
  expected text not null,
  outcome text not null,
  pass boolean not null,
  detail text
);

create function pg_temp.t_check(p_case text, p_pass boolean, p_detail text default null)
returns void
language sql
as $f$
  insert into pg_temp.t_results (case_name, expected, outcome, pass, detail)
  values (p_case, 'true', coalesce(p_pass::text, 'null'), coalesce(p_pass, false), p_detail);
$f$;

-- Executes p_sql as p_who: 'owner' (migration role, no JWT) or an account id (role authenticated + JWT sub).
-- Returns 'ok rows=N' or 'error SQLSTATE: message'; never raises (the inner block is a subtransaction).
create function pg_temp.t_exec(p_who text, p_sql text)
returns text
language plpgsql
as $f$
declare
  v_rows bigint;
  v_res text;
begin
  if p_who <> 'owner' then
    perform set_config('request.jwt.claims', json_build_object('sub', p_who, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
  end if;
  begin
    execute p_sql;
    get diagnostics v_rows = row_count;
    v_res := 'ok rows=' || v_rows;
  exception when others then
    v_res := 'error ' || sqlstate || ': ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
  return v_res;
end;
$f$;

-- p_expect: 'ok rows=N' (exact) or 'error SQLSTATE' (+ optional message part p_msg).
create function pg_temp.t_run(p_case text, p_who text, p_sql text, p_expect text, p_msg text default null)
returns void
language plpgsql
as $f$
declare
  v_res text := pg_temp.t_exec(p_who, p_sql);
begin
  insert into pg_temp.t_results (case_name, expected, outcome, pass, detail)
  values (p_case, p_expect || coalesce(' [' || p_msg || ']', ''), split_part(v_res, ':', 1),
          (v_res = p_expect or v_res like p_expect || ': %') and (p_msg is null or strpos(v_res, p_msg) > 0), v_res);
end;
$f$;

-- The objects the migration removes (read by the helpers below, so no helper body names them).
create temp table t_gone_rel (relname text primary key);
insert into t_gone_rel values ('resupply_plan_items'), ('resupply_plans'), ('liferafts');
create temp table t_gone_fn (sig text primary key);
insert into t_gone_fn values ('private.guard_resupply_plan_item()'), ('private.guard_resupply_plan()'),
  ('private.can_manage_resupply(text)'), ('private.prepare_liferaft()');

-- Catalog state of the gone objects: tables, policies, triggers (user), functions, row types (live count).
create function pg_temp.t_gone_state()
returns text
language sql
as $f$
  select 'tables=' || (select count(*) from pg_class c join pg_temp.t_gone_rel g on g.relname = c.relname where c.relnamespace = 'public'::regnamespace)
      || ' policies=' || (select count(*) from pg_policy pol join pg_class c on c.oid = pol.polrelid join pg_temp.t_gone_rel g on g.relname = c.relname where c.relnamespace = 'public'::regnamespace)
      || ' triggers=' || (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_temp.t_gone_rel g on g.relname = c.relname where c.relnamespace = 'public'::regnamespace and not t.tgisinternal)
      || ' functions=' || (select count(*) from pg_temp.t_gone_fn f where to_regprocedure(f.sig) is not null)
      || ' rowtypes=' || (select count(*) from pg_temp.t_gone_rel g where to_regtype('public.' || g.relname) is not null);
$f$;

-- Per-object fingerprints + row counts, stored under p_tag.
create temp table t_snap (tag text not null, k text not null, v text, primary key (tag, k));
create temp table t_cnt (tag text primary key, rels bigint, fns bigint, pols bigint, trgs bigint, idx bigint, orphans bigint);

create function pg_temp.t_take(p_tag text)
returns void
language plpgsql
as $f$
declare
  r record;
  v_n bigint;
begin
  insert into pg_temp.t_snap (tag, k, v)
  select p_tag, 'rel:' || n.nspname || '.' || c.relname,
         concat_ws('|', c.relkind::text, pg_get_userbyid(c.relowner), c.relacl::text, c.relrowsecurity::text,
                   c.relforcerowsecurity::text, obj_description(c.oid, 'pg_class'))
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
  union all
  select p_tag, 'col:' || n.nspname || '.' || c.relname,
         md5(string_agg(concat_ws(':', a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull::text, a.attidentity::text,
                                  a.attgenerated::text, pg_get_expr(d.adbin, d.adrelid), a.attacl::text), '|' order by a.attnum))
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
   where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm', 'f')
   group by n.nspname, c.relname
  union all
  select p_tag, 'con:' || n.nspname || '.' || c.relname,
         md5(string_agg(con.conname || ':' || pg_get_constraintdef(con.oid), '|' order by con.conname collate "C"))
    from pg_constraint con join pg_class c on c.oid = con.conrelid join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'private', 'auth', 'storage')
   group by n.nspname, c.relname
  union all
  select p_tag, 'idx:' || n.nspname || '.' || c.relname,
         md5(string_agg(pg_get_indexdef(i.indexrelid), '|' order by pg_get_indexdef(i.indexrelid) collate "C"))
    from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'private', 'auth', 'storage')
   group by n.nspname, c.relname
  union all
  select p_tag, 'trg:' || n.nspname || '.' || c.relname,
         md5(string_agg(t.tgname || ':' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid), '|' order by t.tgname collate "C"))
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
   where not t.tgisinternal and n.nspname not in ('pg_catalog', 'information_schema')
   group by n.nspname, c.relname
  union all
  -- foreign-key (internal) triggers, except those of the foreign keys that belong to the gone tables
  select p_tag, 'itrg:' || n.nspname || '.' || c.relname,
         md5(string_agg(t.tgname || ':' || t.tgenabled::text || ':' || t.tgfoid::regproc::text || ':' || coalesce(t.tgconstrrelid::regclass::text, ''),
                        '|' order by t.tgname collate "C"))
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
   where t.tgisinternal and n.nspname not in ('pg_catalog', 'information_schema')
     and t.tgconstrrelid not in (select c2.oid from pg_class c2 join pg_temp.t_gone_rel g on g.relname = c2.relname where c2.relnamespace = 'public'::regnamespace)
   group by n.nspname, c.relname
  union all
  select p_tag, 'pol:' || n.nspname || '.' || c.relname,
         md5(string_agg(pol.polname || ':' || pol.polcmd::text || ':' || pol.polpermissive::text || ':' || pol.polroles::regrole[]::text || ':'
                        || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''),
                        '|' order by pol.polname collate "C"))
    from pg_policy pol join pg_class c on c.oid = pol.polrelid join pg_namespace n on n.oid = c.relnamespace
   group by n.nspname, c.relname
  union all
  select p_tag, 'fn:' || p.oid::regprocedure::text,
         concat_ws('|', md5(p.prosrc), p.proacl::text, p.prosecdef::text, p.proconfig::text, p.provolatile::text,
                   pg_get_function_result(p.oid), pg_get_userbyid(p.proowner), p.prolang::text)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private')
  union all
  select p_tag, 'type:' || n.nspname || '.' || t.typname,
         t.typtype::text || ':' || coalesce((select string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid), '')
         || ':' || coalesce(format_type(t.typbasetype, t.typtypmod), '') || ':' || coalesce(t.typacl::text, '')
    from pg_type t join pg_namespace n on n.oid = t.typnamespace
   where n.nspname in ('public', 'private')
     and (t.typtype in ('e', 'd') or (t.typtype = 'c' and (select c.relkind from pg_class c where c.oid = t.typrelid) = 'c'))
  union all
  select p_tag, 'evt:' || e.evtname, e.evtevent || ':' || e.evtfoid::regproc::text || ':' || e.evtenabled::text || ':' || coalesce(e.evttags::text, '')
    from pg_event_trigger e
  union all
  select p_tag, 'nsp:' || n.nspname, coalesce(n.nspacl::text, '') || ':' || pg_get_userbyid(n.nspowner)
    from pg_namespace n where n.nspname in ('public', 'private', 'auth', 'storage');

  -- Row counts of every table the migration role can read in public, private, auth and storage.
  for r in
    select n.nspname, c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('public', 'private', 'auth', 'storage') and c.relkind in ('r', 'p')
       and has_table_privilege(c.oid, 'select')
  loop
    execute format('select count(*) from %I.%I', r.nspname, r.relname) into v_n;
    insert into pg_temp.t_snap (tag, k, v) values (p_tag, 'rows:' || r.nspname || '.' || r.relname, v_n::text);
  end loop;
  insert into pg_temp.t_snap (tag, k, v)
  values (p_tag, 'maxid:public.audit_logs', (select coalesce(max(id), 0)::text from public.audit_logs));

  insert into pg_temp.t_cnt (tag, rels, fns, pols, trgs, idx, orphans)
  select p_tag,
    (select count(*) from pg_class c where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind in ('r', 'p', 'v', 'm')),
    (select count(*) from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)),
    (select count(*) from pg_policy),
    (select count(*) from pg_trigger where not tgisinternal),
    (select count(*) from pg_index i join pg_class c on c.oid = i.indexrelid where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)),
    (select count(*) from pg_depend d
      where (d.refclassid = 'pg_class'::regclass and not exists (select 1 from pg_class c where c.oid = d.refobjid))
         or (d.refclassid = 'pg_proc'::regclass and not exists (select 1 from pg_proc p where p.oid = d.refobjid))
         or (d.refclassid = 'pg_type'::regclass and not exists (select 1 from pg_type t where t.oid = d.refobjid))
         or (d.classid = 'pg_class'::regclass and not exists (select 1 from pg_class c where c.oid = d.objid))
         or (d.classid = 'pg_policy'::regclass and not exists (select 1 from pg_policy p where p.oid = d.objid))
         or (d.classid = 'pg_trigger'::regclass and not exists (select 1 from pg_trigger t where t.oid = d.objid)))
    + (select count(*) from pg_trigger t where t.tgconstrrelid <> 0 and not exists (select 1 from pg_class c where c.oid = t.tgconstrrelid));
end;
$f$;

-- Guard case: inside a subtransaction (PL/pgSQL exception block = savepoint) that is ALWAYS rolled back, write the
-- fixture statements as p_who, optionally create a referencing function (p_ref_sql), run the migration statement,
-- and record: fixtures written, refusal (55000 + message part), nothing dropped, nothing left afterwards.
create function pg_temp.t_guard(p_case text, p_who text, p_fixture_sql text[], p_ref_sql text, p_msg text)
returns void
language plpgsql
as $f$
declare
  v_stmt text;
  v_fix text[] := '{}';
  v_mig text;
  v_state_before text := pg_temp.t_gone_state();
  v_state_inside text;
  v_rows_inside bigint;
  v_rows_after bigint;
  v_err text;
begin
  begin
    foreach v_stmt in array p_fixture_sql loop
      v_fix := v_fix || pg_temp.t_exec(p_who, v_stmt);
    end loop;
    if p_ref_sql is not null then
      v_fix := v_fix || pg_temp.t_exec('owner', p_ref_sql);
    end if;
    v_mig := pg_temp.t_exec('owner', (select m.sql from pg_temp.t_mig m));
    v_state_inside := pg_temp.t_gone_state();
    execute 'select ' || (select string_agg(format('(select count(*) from public.%I)', g.relname), ' + ') from pg_temp.t_gone_rel g)
      into v_rows_inside;
    raise exception using errcode = 'ZX216', message = 'v216 guard case: roll back';
  exception
    when sqlstate 'ZX216' then
      null;
    when others then
      v_err := 'unexpected error ' || sqlstate || ': ' || sqlerrm;  -- recorded below; the subtransaction is rolled back
  end;
  execute 'select ' || (select string_agg(format('(select count(*) from public.%I)', g.relname), ' + ') from pg_temp.t_gone_rel g)
    into v_rows_after;

  perform pg_temp.t_check(p_case || 'a fixtures written through the real triggers and policies',
    cardinality(v_fix) = cardinality(p_fixture_sql) + (p_ref_sql is not null)::int
      and (select bool_and(x like 'ok rows=%') from unnest(v_fix) x),
    array_to_string(v_fix, ' / '));
  perform pg_temp.t_check(p_case || ' migration refused with SQLSTATE 55000 [' || p_msg || ']',
    v_mig like 'error 55000: %' and strpos(v_mig, p_msg) > 0 and strpos(v_mig, 'Tidak ada yang dihapus') > 0, v_mig);
  perform pg_temp.t_check(p_case || 'b nothing dropped by the refused run (tables, policies, triggers, functions, row types, fixture rows)',
    v_state_inside = v_state_before
      and v_state_inside = 'tables=3 policies=12 triggers=6 functions=4 rowtypes=3'
      and v_rows_inside = (select count(*) from unnest(p_fixture_sql) s where s ilike 'insert%') and v_err is null,
    concat_ws(' ', v_state_inside, 'fixture_rows=' || coalesce(v_rows_inside::text, '<null>'), v_err));
  perform pg_temp.t_check(p_case || 'c savepoint rolled back: no fixture row, no referencing function left',
    v_rows_after = 0 and pg_temp.t_gone_state() = v_state_before
      and not exists (select 1 from pg_proc p where p.proname = 'v216_ref'),
    'rows=' || v_rows_after || ' ' || pg_temp.t_gone_state());
end;
$f$;

-- =====================================================================================
-- The migration statement, verbatim (P-05 checks its md5 against the repository file)
-- =====================================================================================
create temp table t_mig (sql text not null);
insert into t_mig (sql) values ($mig$do $v216_drop$
declare
  v_items bigint;
  v_plans bigint;
  v_rafts bigint;
  v_refs text;
begin
  perform pg_catalog.set_config('lock_timeout', '5s', true);

  lock table public.resupply_plan_items, public.resupply_plans, public.liferafts in access exclusive mode;

  select count(*) into v_items from public.resupply_plan_items;
  select count(*) into v_plans from public.resupply_plans;
  select count(*) into v_rafts from public.liferafts;
  if v_items > 0 or v_plans > 0 or v_rafts > 0 then
    raise exception 'Migrasi 2.1.6 dibatalkan: tabel Rencana Bekal Ulang / Rakit Penolong masih berisi data (resupply_plans=%, resupply_plan_items=%, liferafts=%). Tidak ada yang dihapus.',
      v_plans, v_items, v_rafts
      using errcode = '55000',
            hint = 'Pemilik harus memutuskan dulu (ekspor/simpan datanya) sebelum migrasi ini dijalankan.';
  end if;

  select string_agg(p.oid::pg_catalog.regprocedure::text, ', ' order by p.oid::pg_catalog.regprocedure::text)
    into v_refs
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname not in ('pg_catalog', 'information_schema')
    and p.oid not in ('private.guard_resupply_plan_item()'::pg_catalog.regprocedure,
                      'private.guard_resupply_plan()'::pg_catalog.regprocedure,
                      'private.can_manage_resupply(text)'::pg_catalog.regprocedure,
                      'private.prepare_liferaft()'::pg_catalog.regprocedure)
    and p.prosrc ~* '(resupply_plan|liferaft|can_manage_resupply)';
  if v_refs is not null then
    raise exception 'Migrasi 2.1.6 dibatalkan: fungsi lain masih merujuk tabel/fungsi Rencana Bekal Ulang / Rakit Penolong: %. Tidak ada yang dihapus.',
      v_refs
      using errcode = '55000';
  end if;

  -- Tables in dependency order (resupply_plan_items references resupply_plans). Their policies, triggers,
  -- indexes, constraints and grants belong to them and go with them.
  drop table public.resupply_plan_items;
  drop table public.resupply_plans;
  drop table public.liferafts;

  -- Functions used only by the tables above (their triggers and policies are gone now).
  drop function private.guard_resupply_plan_item();
  drop function private.guard_resupply_plan();
  drop function private.can_manage_resupply(text);
  drop function private.prepare_liferaft();
end
$v216_drop$;$mig$);

-- =====================================================================================
-- P. Pre-state and exclusivity (as owner, live catalog)
-- =====================================================================================
select pg_temp.t_check('P-01 the three tables exist with RLS, 12 policies and 6 user triggers; four functions exist; row types exist',
  pg_temp.t_gone_state() = 'tables=3 policies=12 triggers=6 functions=4 rowtypes=3'
    and (select bool_and(c.relrowsecurity) from pg_class c join t_gone_rel g on g.relname = c.relname where c.relnamespace = 'public'::regnamespace),
  pg_temp.t_gone_state());

select pg_temp.t_check('P-02 the three tables are empty (precondition of the drop; otherwise the guard refuses, see D-01)',
  (select count(*) from public.resupply_plan_items) = 0 and (select count(*) from public.resupply_plans) = 0
    and (select count(*) from public.liferafts) = 0);

select pg_temp.t_check('P-03 exclusivity: pg_depend references to the four functions come only from policies/triggers of the three tables',
  not exists (
    select 1 from pg_depend d
     where d.refclassid = 'pg_proc'::regclass
       and d.refobjid in (select to_regprocedure(f.sig) from t_gone_fn f)
       and not (
         (d.classid = 'pg_policy'::regclass and (select pol.polrelid from pg_policy pol where pol.oid = d.objid)
            in (select c.oid from pg_class c join t_gone_rel g on g.relname = c.relname where c.relnamespace = 'public'::regnamespace))
         or (d.classid = 'pg_trigger'::regclass and (select t.tgrelid from pg_trigger t where t.oid = d.objid)
            in (select c.oid from pg_class c join t_gone_rel g on g.relname = c.relname where c.relnamespace = 'public'::regnamespace))
       )),
  (select string_agg(d.classid::regclass::text || ':' || d.objid, ', ') from pg_depend d
    where d.refclassid = 'pg_proc'::regclass and d.refobjid in (select to_regprocedure(f.sig) from t_gone_fn f)));

select pg_temp.t_check('P-04 exclusivity: no function source outside the four, no view/rule, no column default and no foreign key of another table refers to them',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname not in ('pg_catalog', 'information_schema')
                 and p.oid not in (select to_regprocedure(f.sig) from t_gone_fn f)
                 and p.prosrc ~* '(resupply_plan|liferaft|can_manage_resupply)')
  and not exists (select 1 from pg_depend d join pg_rewrite r on r.oid = d.objid
                   where d.classid = 'pg_rewrite'::regclass and d.refclassid = 'pg_class'::regclass
                     and d.refobjid in (select c.oid from pg_class c join t_gone_rel g on g.relname = c.relname where c.relnamespace = 'public'::regnamespace))
  and not exists (select 1 from pg_attrdef a where pg_get_expr(a.adbin, a.adrelid) ~* '(resupply_plan|liferaft|can_manage_resupply)')
  and not exists (select 1 from pg_policy pol
                   where pol.polrelid not in (select c.oid from pg_class c join t_gone_rel g on g.relname = c.relname where c.relnamespace = 'public'::regnamespace)
                     and coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '') ~* '(resupply_plan|liferaft|can_manage_resupply)')
  and (select string_agg(con.conrelid::regclass::text || '->' || con.confrelid::regclass::text, ',')
         from pg_constraint con
        where con.contype = 'f'
          and con.confrelid in (select c.oid from pg_class c join t_gone_rel g on g.relname = c.relname where c.relnamespace = 'public'::regnamespace))
      = 'resupply_plan_items->resupply_plans');

select pg_temp.t_check('P-05 the inline statement is the migration file statement (md5) - one DO block, seven plain drops in dependency order, no cascading option',
  (select md5(m.sql) = 'fd978a48ead9f9eea975aeea6b8e4fd5'
          and m.sql !~* '\mcascade\M'
          and (select count(*) from regexp_matches(m.sql, '\mdrop (table|function)\M', 'gi')) = 7
          and strpos(m.sql, 'drop table public.resupply_plan_items;') < strpos(m.sql, 'drop table public.resupply_plans;')
          and strpos(m.sql, 'drop table public.resupply_plans;') < strpos(m.sql, 'drop table public.liferafts;')
          and strpos(m.sql, 'drop table public.liferafts;') < strpos(m.sql, 'drop function private.guard_resupply_plan_item();')
          and strpos(m.sql, 'drop function private.can_manage_resupply(text);') > strpos(m.sql, 'drop function private.guard_resupply_plan();')
          and strpos(m.sql, 'drop function private.prepare_liferaft();') > 0
          and m.sql !~* 'tide'
     from t_mig m),
  (select md5(m.sql) from t_mig m));

-- =====================================================================================
-- Fixtures (fictional; one throwaway unit, two accounts; all rolled back)
-- =====================================================================================
insert into public.units (id, code, name) values
  ('7e572160-0000-4000-8000-00000000aaaa', 'TEST-V216-ROLLBACK', 'Unit uji 2.1.6 (rollback)');

insert into public.departments (unit_id, code, name)
select '7e572160-0000-4000-8000-00000000aaaa'::uuid, d.code, d.code || ' uji (rollback)'
from (values ('OPS'), ('SIN'), ('EKA'), ('LOG')) as d(code);

insert into auth.users (id, aud, role, email, raw_user_meta_data)
select f.id::uuid, 'authenticated', 'authenticated', f.email, jsonb_build_object('full_name', f.full_name)
from (values
  ('7e572160-0000-4000-8000-000000000a01', 'v216-admin-a@test.invalid',   'Uji Admin 216'),
  ('7e572160-0000-4000-8000-000000000a02', 'v216-officer-a@test.invalid', 'Uji Perwira 216')
) as f(id, email, full_name);

update public.profiles p
   set unit_id = '7e572160-0000-4000-8000-00000000aaaa'::uuid, role = f.role::public.navyhub_role, rank_title = f.rank_title,
       is_active = true, department_code = 'OPS', is_department_head = false
from (values
  ('7e572160-0000-4000-8000-000000000a01', 'admin',   'Kolonel'),
  ('7e572160-0000-4000-8000-000000000a02', 'officer', 'Lettu')
) as f(id, role, rank_title)
where p.id = f.id::uuid;

select pg_temp.t_check('F-01 fixtures: one fictional unit, two active fictional profiles (admin, officer)',
  (select count(*) = 2 from public.profiles p
    where p.id::text like '7e572160-0000-4000-8000-%' and p.unit_id = '7e572160-0000-4000-8000-00000000aaaa' and p.is_active));

select pg_temp.t_take('s0');

-- =====================================================================================
-- G. Guard refusals (each in an always-rolled-back subtransaction)
-- =====================================================================================
select pg_temp.t_guard('G-01', '7e572160-0000-4000-8000-000000000a01',
  array[$q$insert into public.liferafts (unit_id, code, location, capacity_persons) values ('7e572160-0000-4000-8000-00000000aaaa', 'UJI-216', 'Geladak uji (rollback)', 25)$q$],
  null, 'resupply_plans=0, resupply_plan_items=0, liferafts=1');

select pg_temp.t_guard('G-02', '7e572160-0000-4000-8000-000000000a01',
  array[$q$insert into public.resupply_plans (id, unit_id, department_code, title, created_by) values ('7e572160-0000-4000-8000-00000000e001', '7e572160-0000-4000-8000-00000000aaaa', 'OPS', 'Rencana uji (rollback)', '7e572160-0000-4000-8000-000000000a01')$q$],
  null, 'resupply_plans=1, resupply_plan_items=0, liferafts=0');

select pg_temp.t_guard('G-03', '7e572160-0000-4000-8000-000000000a01',
  array[$q$insert into public.resupply_plans (id, unit_id, department_code, title, created_by) values ('7e572160-0000-4000-8000-00000000e001', '7e572160-0000-4000-8000-00000000aaaa', 'OPS', 'Rencana uji (rollback)', '7e572160-0000-4000-8000-000000000a01')$q$,
        $q$insert into public.resupply_plan_items (plan_id, unit_id, item_name, unit_of_measure, supply_class, requested_qty) values ('7e572160-0000-4000-8000-00000000e001', '7e572160-0000-4000-8000-00000000aaaa', 'Barang uji (rollback)', 'buah', 'I', 2)$q$],
  null, 'resupply_plans=1, resupply_plan_items=1, liferafts=0');

select pg_temp.t_guard('G-04', '7e572160-0000-4000-8000-000000000a01',
  array[]::text[],
  $q$create function pg_temp.v216_ref() returns bigint language sql as 'select count(*) from public.liferafts'$q$,
  'fungsi lain masih merujuk tabel/fungsi Rencana Bekal Ulang / Rakit Penolong: pg_temp');

select pg_temp.t_take('s1');

select pg_temp.t_check('G-05 the guard cases left no trace: every catalog fingerprint and every row count identical to before them',
  not exists (select 1 from (select k, v from t_snap where tag = 's0') a full join (select k, v from t_snap where tag = 's1') b on b.k = a.k
               where a.k is null or b.k is null or a.v is distinct from b.v)
    and (select count(*) from t_snap where tag = 's0') > 0,
  (select string_agg(coalesce(a.k, b.k), ', ') from (select * from t_snap where tag = 's0') a
     full join (select * from t_snap where tag = 's1') b on b.k = a.k where a.k is null or b.k is null or a.v is distinct from b.v));

-- =====================================================================================
-- D. The real drop (empty tables), then the catalog and data checks
-- =====================================================================================
select pg_temp.t_run('D-01 migration statement runs without error on the empty tables', 'owner', (select m.sql from t_mig m), 'ok rows=0');

select pg_temp.t_take('s2');

select pg_temp.t_check('D-02 the three tables, their row types, policies and triggers are gone',
  pg_temp.t_gone_state() = 'tables=0 policies=0 triggers=0 functions=0 rowtypes=0'
    and to_regclass('public.resupply_plan_items') is null and to_regclass('public.resupply_plans') is null
    and to_regclass('public.liferafts') is null
    and not exists (select 1 from pg_type t where t.typnamespace = 'public'::regnamespace
                     and t.typname in ('resupply_plans', 'resupply_plan_items', 'liferafts', '_resupply_plans', '_resupply_plan_items', '_liferafts')),
  pg_temp.t_gone_state());

select pg_temp.t_check('D-03 the four functions are gone',
  to_regprocedure('private.guard_resupply_plan_item()') is null and to_regprocedure('private.guard_resupply_plan()') is null
    and to_regprocedure('private.can_manage_resupply(text)') is null and to_regprocedure('private.prepare_liferaft()') is null);

select pg_temp.t_check('D-04 exactly the objects of the three tables and the four functions disappeared (28 fingerprint keys), nothing appeared',
  (select array_agg(a.k order by a.k collate "C") from (select k from t_snap where tag = 's1') a
     where not exists (select 1 from t_snap b where b.tag = 's2' and b.k = a.k))
  = (select array_agg(a.k order by a.k collate "C") from (select k from t_snap where tag = 's1') a
      where a.k ~ '^(rel|col|con|idx|trg|itrg|pol|rows):public\.(resupply_plans|resupply_plan_items|liferafts)$'
         or a.k in ('fn:private.guard_resupply_plan_item()', 'fn:private.guard_resupply_plan()', 'fn:private.can_manage_resupply(text)', 'fn:private.prepare_liferaft()'))
  and (select count(*) from t_snap a where a.tag = 's1'
        and (a.k ~ '^(rel|col|con|idx|trg|itrg|pol|rows):public\.(resupply_plans|resupply_plan_items|liferafts)$'
             or a.k in ('fn:private.guard_resupply_plan_item()', 'fn:private.guard_resupply_plan()', 'fn:private.can_manage_resupply(text)', 'fn:private.prepare_liferaft()'))) = 28
  and not exists (select 1 from t_snap b where b.tag = 's2' and not exists (select 1 from t_snap a where a.tag = 's1' and a.k = b.k)),
  (select string_agg(a.k, ', ' order by a.k collate "C") from (select k from t_snap where tag = 's1') a
     where not exists (select 1 from t_snap b where b.tag = 's2' and b.k = a.k)));

select pg_temp.t_check('D-05 every other object is unchanged: relations, columns, constraints, indexes, triggers (user and foreign-key), policies, functions, types, event triggers, schema ACLs',
  not exists (select 1 from t_snap a join t_snap b on b.k = a.k and b.tag = 's2'
               where a.tag = 's1' and a.k !~ '^(rows|maxid):' and a.v is distinct from b.v),
  (select string_agg(a.k, ', ') from t_snap a join t_snap b on b.k = a.k and b.tag = 's2'
     where a.tag = 's1' and a.k !~ '^(rows|maxid):' and a.v is distinct from b.v));

select pg_temp.t_check('D-06 every other row count (public, private, auth, storage) and max(audit_logs.id) is unchanged; the drop wrote no audit row',
  not exists (select 1 from t_snap a join t_snap b on b.k = a.k and b.tag = 's2'
               where a.tag = 's1' and a.k ~ '^(rows|maxid):' and a.v is distinct from b.v)
    and (select count(*) from t_snap where tag = 's2'
          and k in ('rows:public.tide_entries', 'rows:public.profiles', 'rows:public.inventory_items', 'rows:public.audit_logs', 'rows:auth.users')) = 5,
  (select count(*) || ' tables compared' from t_snap where tag = 's2' and k ~ '^rows:')
    || coalesce('; changed: ' || (select string_agg(a.k, ', ') from t_snap a join t_snap b on b.k = a.k and b.tag = 's2'
                                    where a.tag = 's1' and a.k ~ '^(rows|maxid):' and a.v is distinct from b.v), ''));

select pg_temp.t_check('D-07 tide_entries unchanged: table, RLS, 3 policies, 2 enabled triggers, grants (authenticated: select/insert/delete), indexes, constraints, guard_tide_entry()',
  (select count(*) from t_snap a join t_snap b on b.k = a.k and b.tag = 's2'
     where a.tag = 's1' and a.k ~ '^(rel|col|con|idx|trg|itrg|pol|rows):public\.tide_entries$' and a.v = b.v) = 8
  and (select count(*) from pg_policy where polrelid = 'public.tide_entries'::regclass) = 3
  and (select string_agg(tgname || ':' || tgenabled::text, ',' order by tgname collate "C") from pg_trigger
        where tgrelid = 'public.tide_entries'::regclass and not tgisinternal) = 'audit_tide_entries:O,guard_tide_entry:O'
  and (select relrowsecurity from pg_class where oid = 'public.tide_entries'::regclass)
  and has_table_privilege('authenticated', 'public.tide_entries', 'select') and has_table_privilege('authenticated', 'public.tide_entries', 'insert')
  and has_table_privilege('authenticated', 'public.tide_entries', 'delete') and not has_table_privilege('authenticated', 'public.tide_entries', 'update')
  and not has_table_privilege('anon', 'public.tide_entries', 'select')
  and to_regprocedure('private.guard_tide_entry()') is not null
  and exists (select 1 from t_snap a join t_snap b on b.k = a.k and b.tag = 's2' where a.tag = 's1' and a.k = 'fn:private.guard_tide_entry()' and a.v = b.v));

select pg_temp.t_check('D-08 the other 2.1.5 tables unchanged (readiness_reports, night_orders, night_order_acks, crew_notices, vessel_sensor_readings): all fingerprint keys equal',
  (select count(distinct substring(a.k from ':(.*)$')) from t_snap a join t_snap b on b.k = a.k and b.tag = 's2'
     where a.tag = 's1' and a.k ~ ':public\.(readiness_reports|night_orders|night_order_acks|crew_notices|vessel_sensor_readings)$' and a.v = b.v) = 5
  and not exists (select 1 from t_snap a left join t_snap b on b.k = a.k and b.tag = 's2'
                   where a.tag = 's1' and a.k ~ ':public\.(readiness_reports|night_orders|night_order_acks|crew_notices|vessel_sensor_readings)$'
                     and a.v is distinct from b.v)
  and (select count(*) from t_snap a where a.tag = 's1' and a.k ~ '^(rel|pol|trg):public\.(readiness_reports|night_orders|night_order_acks|crew_notices|vessel_sensor_readings)$') = 15);

select pg_temp.t_check('D-09 the 2.1.5 functions and every shared helper of the dropped objects are unchanged (15 functions)',
  (select count(*) from t_snap a join t_snap b on b.k = a.k and b.tag = 's2'
     where a.tag = 's1' and a.v = b.v
       and a.k ~ '^fn:(private\.|public\.)?(readiness_can_draft|readiness_can_submit|guard_readiness_report|snapshot_readiness_report|guard_night_order|guard_night_order_ack|guard_crew_notice|block_vessel_sensor_reading_update|ingest_vessel_sensor|guard_tide_entry|write_audit_log|current_unit_id|is_unit_manager|can_access_stock_class|current_navyhub_role)\(') = 15
  and (select count(*) from t_snap a
        where a.tag = 's1'
          and a.k ~ '^fn:(private\.|public\.)?(readiness_can_draft|readiness_can_submit|guard_readiness_report|snapshot_readiness_report|guard_night_order|guard_night_order_ack|guard_crew_notice|block_vessel_sensor_reading_update|ingest_vessel_sensor|guard_tide_entry|write_audit_log|current_unit_id|is_unit_manager|can_access_stock_class|current_navyhub_role)\(') = 15);

select pg_temp.t_check('D-10 object count deltas: -3 tables, -4 functions, -12 policies, -6 user triggers, -12 indexes; no dangling dependency or foreign-key trigger',
  (select a.rels - b.rels = 3 and a.fns - b.fns = 4 and a.pols - b.pols = 12 and a.trgs - b.trgs = 6 and a.idx - b.idx = 12 and b.orphans = a.orphans
     from t_cnt a, t_cnt b where a.tag = 's1' and b.tag = 's2'),
  (select format('s1 rels=%s fns=%s pols=%s trgs=%s idx=%s orphans=%s / s2 rels=%s fns=%s pols=%s trgs=%s idx=%s orphans=%s',
                 a.rels, a.fns, a.pols, a.trgs, a.idx, a.orphans, b.rels, b.fns, b.pols, b.trgs, b.idx, b.orphans)
     from t_cnt a, t_cnt b where a.tag = 's1' and b.tag = 's2'));

select pg_temp.t_check('D-11 nothing left refers to the dropped names (function sources, policy expressions, views, column defaults, foreign keys)',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname not in ('pg_catalog', 'information_schema') and p.prosrc ~* '(resupply_plan|liferaft|can_manage_resupply)')
  and not exists (select 1 from pg_policy pol
                   where coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '') ~* '(resupply_plan|liferaft|can_manage_resupply)')
  and not exists (select 1 from pg_views where schemaname not in ('pg_catalog', 'information_schema') and definition ~* '(resupply_plan|liferaft)')
  and not exists (select 1 from pg_attrdef a where pg_get_expr(a.adbin, a.adrelid) ~* '(resupply_plan|liferaft|can_manage_resupply)')
  and not exists (select 1 from pg_constraint con where con.contype = 'f' and (con.conname ~* '(resupply_plan|liferaft)')));

-- =====================================================================================
-- B. Behaviour after the drop (fictional accounts; role authenticated + JWT, like PostgREST)
-- =====================================================================================
select pg_temp.t_run('B-01 officer adds a tide entry (tide_entries still works)', '7e572160-0000-4000-8000-000000000a02',
  $q$insert into public.tide_entries (id, unit_id, station, entry_date, entry_time, kind, height_m, source_ref, created_by) values ('7e572160-0000-4000-8000-00000000e201', '7e572160-0000-4000-8000-00000000aaaa', 'Stasiun uji (rollback)', '2026-11-30', '06:00', 'pasang', 1.4, 'Tabel uji (rollback)', '7e572160-0000-4000-8000-000000000a02')$q$,
  'ok rows=1');
select pg_temp.t_run('B-02 tide entries still cannot be updated', '7e572160-0000-4000-8000-000000000a02',
  $q$update public.tide_entries set height_m = 1.5 where id = '7e572160-0000-4000-8000-00000000e201'$q$,
  'error 42501');
select pg_temp.t_run('B-03 creator deletes own tide entry', '7e572160-0000-4000-8000-000000000a02',
  $q$delete from public.tide_entries where id = '7e572160-0000-4000-8000-00000000e201'$q$,
  'ok rows=1');
select pg_temp.t_run('B-04 the dropped liferaft table is gone for clients (42P01)', '7e572160-0000-4000-8000-000000000a01',
  $q$select count(*) from public.liferafts$q$, 'error 42P01');
select pg_temp.t_run('B-05 the dropped resupply plan table is gone for clients (42P01)', '7e572160-0000-4000-8000-000000000a01',
  $q$select count(*) from public.resupply_plans$q$, 'error 42P01');
select pg_temp.t_run('B-06 the dropped helper can no longer be called (42883)', '7e572160-0000-4000-8000-000000000a01',
  $q$select private.can_manage_resupply('OPS')$q$, 'error 42883');
select pg_temp.t_run('B-07 readiness reports still readable under RLS (own unit: none)', '7e572160-0000-4000-8000-000000000a01',
  $q$select id from public.readiness_reports$q$, 'ok rows=0');
select pg_temp.t_run('B-08 night orders still readable under RLS (own unit: none)', '7e572160-0000-4000-8000-000000000a01',
  $q$select id from public.night_orders$q$, 'ok rows=0');
select pg_temp.t_run('B-09 crew notices still readable under RLS (own unit: none)', '7e572160-0000-4000-8000-000000000a01',
  $q$select id from public.crew_notices$q$, 'ok rows=0');
select pg_temp.t_run('B-10 sensor readings still readable under RLS (own unit: none)', '7e572160-0000-4000-8000-000000000a01',
  $q$select id from public.vessel_sensor_readings$q$, 'ok rows=0');
select pg_temp.t_run('B-11 an inventory item can still be added (owner)', 'owner',
  $q$insert into public.inventory_items (id, unit_id, item_code, item_name, category, unit_of_measure, minimum_stock, stock_ready, supply_class, department_code, is_active) values ('7e572160-0000-4000-8000-00000000e101', '7e572160-0000-4000-8000-00000000aaaa', 'UJI-216-01', 'Barang uji (rollback)', 'Logistik', 'buah', 1, 0, 'I', 'OPS', true)$q$,
  'ok rows=1');
select pg_temp.t_run('B-12 and deleted again (the foreign key from the plan lines is gone, nothing blocks)', 'owner',
  $q$delete from public.inventory_items where id = '7e572160-0000-4000-8000-00000000e101'$q$,
  'ok rows=1');

-- =====================================================================================
-- Result: ONE row (last result set before ROLLBACK)
-- =====================================================================================
select count(*) as total_cases,
       count(*) filter (where pass) as passed,
       count(*) filter (where not pass) as failed,
       coalesce(string_agg(case_no || ' ' || case_name || ' | expected ' || expected || ' | got ' || outcome
                           || coalesce(' | ' || left(detail, 300), ''), E'\n' order by case_no) filter (where not pass), 'none') as failures,
       (select md5(m.sql) from t_mig m) as mig_md5,
       (select detail from pg_temp.t_results where case_name like 'D-10%') as object_counts,
       md5(left(current_query(), length(current_query()) - strpos(reverse(current_query()), reverse('ROLLBACK;')) + 1)) as script_md5
from pg_temp.t_results;

ROLLBACK;
