-- ALNAV DMS 2.1.6 - remove the database objects of "Rencana Bekal Ulang" (resupply plans) and "Rakit Penolong"
-- (liferafts).
-- Reason (owner, 30 Nov 2026): both modules were removed from the app in 2.1.6; "Tabelnya di database tetap
-- dihapus, tidak dipakai lagi, supaya tidak penuh." This deliberately reverses the resupply and liferaft parts
-- of 20261130120100_v215_resupply_reference.sql.
--
-- Scope - dropped (and nothing else):
--   tables     public.resupply_plan_items, public.resupply_plans, public.liferafts, together with what belongs
--              to them only: their columns, constraints (incl. the foreign keys to units, profiles and
--              inventory_items), indexes, row types, RLS policies (12), triggers (6: guard_resupply_plan,
--              audit_resupply_plans, guard_resupply_plan_item, audit_resupply_plan_items, prepare_liferaft,
--              audit_liferafts), grants and table comments;
--   functions  private.guard_resupply_plan_item(), private.guard_resupply_plan(),
--              private.can_manage_resupply(text), private.prepare_liferaft().
--   Exclusivity was verified on live production (30 Nov 2026, read-only catalog queries): the only pg_depend
--   references to the four functions are the policies/triggers of these three tables; no function in any
--   schema other than these four mentions resupply/liferaft in its source (pg_proc.prosrc search); no view,
--   rule, publication, cron job, column default or foreign key of another table refers to the three tables
--   (the only foreign key pointing at one of them is resupply_plan_items -> resupply_plans).
-- Kept unchanged: public.tide_entries with private.guard_tide_entry() (same 2.1.5 migration), every other
--   2.1.5 object (readiness_reports, night_orders, night_order_acks, crew_notices, vessel_sensor_readings,
--   public.ingest_vessel_sensor, private.block_vessel_sensor_reading_update and the readiness/night-order/
--   notice functions) and every shared helper the dropped objects used (private.write_audit_log,
--   private.current_unit_id, private.is_unit_manager, private.can_access_stock_class,
--   private.current_navyhub_role). public.audit_logs is not touched (0 rows of these tables on 30 Nov 2026).
--
-- Guards (the statement below is ONE DO block, so it is atomic in every client: either everything listed
-- above is dropped or nothing is):
--   * refuses with SQLSTATE 55000 and drops nothing when any of the three tables contains a row - the owner
--     must decide about that data first (export/keep) before this migration may run;
--   * refuses with SQLSTATE 55000 and drops nothing when any function outside these four mentions the
--     tables or functions in its source (a reference added after this file was written);
--   * drops one by one in dependency order WITHOUT the cascading option, so any other dependent object
--     (a policy, view or trigger elsewhere) makes the drop fail and everything rolls back;
--   * the tables are locked ACCESS EXCLUSIVE before the row check, so no row can arrive between check and drop;
--   * lock_timeout 5 s (transaction-local).
-- Locks: removing the foreign keys takes an ACCESS EXCLUSIVE lock on public.profiles, public.units and
--   public.inventory_items until commit (milliseconds on this database). Apply at a quiet moment; if a long
--   transaction holds one of these tables the migration stops after 5 s without changing anything.
--
-- Release order (not applied by agents; the main session applies it at release):
--   1. app 2.1.6 live in production and verified (it no longer reads these tables; the 2.1.5 app does);
--   2. apply this migration (e.g. Supabase apply_migration, name v216_drop_resupply_liferafts);
--   3. post-apply check: to_regclass of the three tables and to_regprocedure of the four functions are null,
--      public.tide_entries and private.guard_tide_entry() still exist.
-- Pre-apply test: supabase/tests/20261130_v216_drop_tests.sql (BEGIN ... ROLLBACK).
--
-- Rollback (restores the empty tables and the 2.1.5 behaviour; no data to restore because the guard only
-- lets the drop run on empty tables): re-run, as the migration role, in one transaction, the resupply and
-- liferaft sections of supabase/migrations/20261130120100_v215_resupply_reference.sql verbatim - lines
-- 152-728 of that file, from the line "-- ===...=== resupply_plans" (create table public.resupply_plans) up to
-- and including "grant select, insert, update, delete on table public.liferafts to authenticated;", i.e.
-- everything between the header and the "tide_entries" section. Do NOT re-run the header-less tide_entries
-- section (it was never dropped; "create table public.tide_entries" would fail). Checked on a local
-- PostgreSQL 16 mock: drop + those lines give byte-identical columns, constraints, indexes, triggers,
-- policies, ACLs, comments and function sources/ACLs to before. Then re-run the 2.1.5 post-apply test
-- supabase/tests/20261130_v215_rls_tests_postapply.sql to confirm on the live project.

do $v216_drop$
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
$v216_drop$;
