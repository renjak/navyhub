BEGIN;
-- ALNAV DMS 2.1.7 - RLS / trigger / grant / rollback tests for
--   supabase/migrations/20261130150000_v217_command_board.sql  (public.command_board, private.guard_command_board)
-- Runs the migration inline (verbatim, between the markers below), then simulates each account with role
-- authenticated/anon/service_role + request.jwt.claims (what PostgREST does) and returns ONE result row with the
-- counts and failures (no names, no personal data).
-- Accounts: the REAL admin, commander and officer profiles of unit 'KRI-ALAMANG-644' are looked up by role
-- (ids only, nothing printed). Roles without a real profile (operator, viewer, inactive admin/commander, admin
-- without unit, accounts of another unit) are FICTIONAL fixtures created inside this transaction
-- (auth.users -> private.handle_new_user -> profiles) in a throwaway unit 'TEST-KOMANDO-B-ROLLBACK'.
-- EVERYTHING IS ROLLED BACK: the script starts with BEGIN and ends with ROLLBACK (never COMMIT).
-- Run as the project owner role (postgres), e.g. SQL editor or MCP execute_sql, as ONE batch.
-- Fixture ids use the prefix 7e572000-0000-4000-8000-0000000c. The only lasting side effect is sequence
-- advancement (audit_logs.id), which ROLLBACK cannot undo.
-- Confirm afterwards (separate statement): to_regclass('public.command_board') is null (before the migration
-- is applied), no auth.users/profiles id like '7e572000-0000-4000-8000-0000000c%', no unit code
-- 'TEST-KOMANDO-B-ROLLBACK', no audit_logs row with table_name 'command_board'.
-- Cases: S structure/grants/additive-only fingerprints/seed, R read, W allowed writes (admin, Komandan; spoofed
-- *_by/_name/_at, id, unit_id, created_at ignored), V validation, I insert path (unit B), D denied (officer,
-- operator, viewer, inactive, no unit, cross-unit, anon, no JWT subject, DELETE/TRUNCATE), Y server role,
-- U audit, Z documented rollback statements (inside a subtransaction) restore every fingerprint.
-- 103 cases. Verification:
--   30 Nov 2026, production project unrczmuesfcelqeesrnp (BEFORE the migration is applied), as ONE execute_sql batch
--     of this file without whole-line comments: 103/103 passed, everything rolled back. Follow-up query: table and
--     guard function absent, no fixture auth.users/profiles/units, no audit_logs row for command_board, units and
--     profiles counts unchanged.
--   Local throwaway PostgreSQL 16 with a minimal Supabase mock: 103/103.
-- After the migration has been applied the S-00 precondition (table absent) and the inline migration no longer
-- fit; re-run only the R/W/V/I/D/Y/U cases against the applied table (wrap in BEGIN ... ROLLBACK the same way).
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
create temp table t_audit (tag text primary key, n bigint not null);

-- Runs p_sql as p_role and records PASS/FAIL.
--   p_role: 'authenticated' (JWT sub = p_uid), 'nosub' (authenticated without a JWT subject), 'anon',
--           'service' (service_role without subject), 'owner' (no role switch, no JWT).
--   p_expect: 'ok' | 'rows=N' | 'error' (+ optional message part and SQLSTATE).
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
          p_expect || coalesce(' ' || p_code, '') || coalesce(' [' || p_msg || ']', ''),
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

create function pg_temp.u(p_k text) returns uuid language sql stable as $f$ select id from pg_temp.t_ids where k = p_k $f$;

-- display name the trigger must store (computed, never printed)
create function pg_temp.nm(p_id uuid) returns text language sql stable as $f$
  select nullif(btrim(concat_ws(' ', nullif(btrim(p.rank_title), ''), nullif(btrim(p.full_name), ''))), '')
  from public.profiles p where p.id = p_id
$f$;

-- the unit's command_board row as jsonb (no row-type dependency, so the rollback test can drop the table)
create function pg_temp.cb(p_unit uuid) returns jsonb language plpgsql stable as $f$
declare v jsonb;
begin
  if to_regclass('public.command_board') is null then return null; end if;
  execute 'select to_jsonb(c) from public.command_board c where c.unit_id = $1' into v using p_unit;
  return v;
end
$f$;

create function pg_temp.audit_n() returns bigint language sql stable as $f$
  select count(*) from public.audit_logs where table_name = 'command_board'
$f$;

-- Fingerprints of every policy, function (public/private), table ACL/RLS flag, trigger, column, index and
-- constraint, EXCLUDING the objects of this migration (public.command_board and private.guard_command_board).
-- Equal before/after = additive only; equal before/after the rollback statements = fully reversible.
create function pg_temp.t_take(p_tag text) returns void language plpgsql as $f$
declare
  v_t oid := coalesce(to_regclass('public.command_board')::oid, 0::oid);
begin
  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'policies', md5(coalesce(string_agg(c.oid::regclass::text || ':' || pol.polname || ':' || pol.polcmd::text || ':'
           || pol.polpermissive::text || ':' || pol.polroles::text || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '')
           || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '|'
           order by c.oid::regclass::text collate "C", pol.polname collate "C"), ''))
  from pg_policy pol join pg_class c on c.oid = pol.polrelid
  where pol.polrelid <> v_t;

  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'functions', md5(string_agg(n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):'
           || md5(p.prosrc) || ':' || coalesce(p.proacl::text, '') || ':' || p.prosecdef::text || ':' || coalesce(p.proconfig::text, ''), '|'
           order by n.nspname collate "C", p.proname collate "C", pg_get_function_identity_arguments(p.oid) collate "C"))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and not (n.nspname = 'private' and p.proname = 'guard_command_board');

  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'tables', md5(string_agg(c.relnamespace::regnamespace::text || '.' || c.relname || ':' || coalesce(c.relacl::text, '') || ':'
           || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '|'
           order by c.relnamespace::regnamespace::text collate "C", c.relname collate "C"))
  from pg_class c
  where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind in ('r', 'v', 'm', 'p') and c.oid <> v_t;

  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'triggers', md5(coalesce(string_agg(c.oid::regclass::text || ':' || t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, '|'
           order by c.oid::regclass::text collate "C", t.tgname collate "C"), ''))
  from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where not t.tgisinternal and t.tgrelid <> v_t;

  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'columns', md5(string_agg(table_schema || '.' || table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':'
           || coalesce(column_default, ''), '|' order by table_schema collate "C", table_name collate "C", ordinal_position))
  from information_schema.columns
  where table_schema in ('public', 'private') and not (table_schema = 'public' and table_name = 'command_board');

  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'indexes', md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || pg_get_indexdef(i.indexrelid), '|'
           order by n.nspname collate "C", c.relname collate "C"), ''))
  from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and i.indrelid <> v_t;

  insert into pg_temp.t_fp (tag, k, v)
  select p_tag, 'constraints', md5(coalesce(string_agg(con.conrelid::regclass::text || ':' || con.conname || ':' || pg_get_constraintdef(con.oid), '|'
           order by con.conrelid::regclass::text collate "C", con.conname collate "C"), ''))
  from pg_constraint con join pg_class c on c.oid = con.conrelid
  where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and con.conrelid <> v_t;
end
$f$;

create function pg_temp.fp_diff(p_a text, p_b text) returns text language sql stable as $f$
  select coalesce(string_agg(a.k, ',' order by a.k), '')
  from pg_temp.t_fp a full join pg_temp.t_fp b on b.k = a.k and b.tag = p_b
  where a.tag = p_a and (b.v is null or a.v is distinct from b.v)
$f$;

-- =====================================================================================
-- Real unit and accounts (ids only; looked up by role; no names)
-- =====================================================================================
insert into t_ids (k, id) select 'unit', u.id from public.units u where u.code = 'KRI-ALAMANG-644';
insert into t_ids (k, id)
select 'admin', p.id from public.profiles p where p.role = 'admin' and p.is_active and p.unit_id = pg_temp.u('unit') order by p.created_at limit 1;
insert into t_ids (k, id)
select 'commander', p.id from public.profiles p where p.role = 'commander' and p.is_active and p.unit_id = pg_temp.u('unit') order by p.created_at limit 1;
insert into t_ids (k, id)
select 'officer', p.id from public.profiles p where p.role = 'officer' and p.is_active and p.unit_id = pg_temp.u('unit') order by p.created_at limit 1;
insert into t_ids (k, id) values
  ('unit_b',       '7e572000-0000-4000-8000-0000000cb170'),
  ('operator',     '7e572000-0000-4000-8000-0000000c0004'),
  ('viewer',       '7e572000-0000-4000-8000-0000000c0005'),
  ('cmd_inactive', '7e572000-0000-4000-8000-0000000c0006'),
  ('adm_inactive', '7e572000-0000-4000-8000-0000000c0007'),
  ('adm_nounit',   '7e572000-0000-4000-8000-0000000c0008'),
  ('admin_b',      '7e572000-0000-4000-8000-0000000cb001'),
  ('commander_b',  '7e572000-0000-4000-8000-0000000cb002'),
  ('viewer_b',     '7e572000-0000-4000-8000-0000000cb003'),
  ('spoof',        '7e572000-0000-4000-8000-0000000c5f00');

select pg_temp.t_check('S-00 real unit KRI-ALAMANG-644 and its active admin, commander and officer found; command_board absent before the migration',
  (select count(*) = 4 from t_ids where k in ('unit', 'admin', 'commander', 'officer') and id is not null)
  and to_regclass('public.command_board') is null
  and to_regprocedure('private.guard_command_board()') is null);

select pg_temp.t_take('before');
insert into t_audit (tag, n) values ('before_migration', (select count(*) from public.audit_logs where table_name = 'command_board'));

-- ===================================================================================== migration (verbatim)
-- ----------------------------------------------------------------------------------- 20261130150000_v217_command_board.sql
-- ALNAV DMS 2.1.7 - Papan Komando (command board): status OPERASI/BINPANG and the Komandan's standing
-- "Perintah Khusus" for the dashboard.
-- Owner request (30 Nov 2026): under "Status Kesiapan Kapal" only two lines, "OPERASI : <nama operasi>" and
-- "BINPANG", exactly one of them lit; it is a manual command setting (not derived from the ship's condition)
-- that the Komandan or Admin can change at any time. "Perintah Khusus" is the Komandan's standing additional
-- order (not per department; valid until changed). Current operation (owner-provided): "Laskar Sakti-26".
--
-- Additive only: one new table (public.command_board), one trigger function in schema private, two triggers
-- (guard + the existing private.write_audit_log), RLS policies, grants, and ONE seed row for the existing unit
-- 'KRI-ALAMANG-644' (operation_mode 'operasi', operation_name 'Laskar Sakti-26', special_order null).
-- No existing table, row, column, policy, function or grant is changed.
-- Not applied by agents; the main session applies it after approval.
--
-- ===================================================================================================
-- Client contract (supabase-js / PostgREST)
-- ---------------------------------------------------------------------------------------------------
-- command_board  (one row per unit)
--   columns: id (uuid), unit_id (uuid, unique, FK units), operation_mode ('operasi'|'binpang', NOT NULL),
--     operation_name (text|null, 1..120 after trimming; whitespace runs are collapsed to one space;
--     REQUIRED when operation_mode = 'operasi'; kept as it is when switching to 'binpang', so the dimmed
--     "OPERASI : <nama>" line can still show the last operation name), special_order (text|null, <= 4000,
--     trimmed; empty -> null), mode_updated_by, mode_updated_by_name, mode_updated_at,
--     special_order_updated_by, special_order_updated_by_name, special_order_updated_at, created_at,
--     updated_at.
--   read    : .from('command_board').select('*').eq('unit_id', unitId).maybeSingle()
--             every ACTIVE account of the same unit (all roles, viewer included). Other units: 0 rows.
--   change  : .update({ operation_mode, operation_name })  or  .update({ special_order })
--               .eq('unit_id', unitId).select().maybeSingle()
--             Komandan (commander) or Admin of that unit only (private.is_unit_manager()). Officer,
--             operator, viewer, inactive accounts, other units: 0 rows, no error.
--   create  : .insert({ unit_id, operation_mode, operation_name?, special_order? }) only when the unit has
--             no row yet (production is seeded by this migration); a second insert -> 23505.
--             Komandan/Admin of that unit only; others -> 42501.
--   delete  : not possible (no policy, no grant).
--   *_by, *_by_name, *_at, created_at, updated_at, id: always set by the trigger from auth.uid() and the
--     actor's profile (rank_title + full_name); values sent by the client are ignored. mode_updated_* changes
--     only when operation_mode or operation_name changes, special_order_updated_* only when special_order
--     changes (clearing it counts as a change). unit_id and id never change on update.
--   Writes without a JWT subject are only possible for server roles (the owner in this migration,
--   service_role); they are recorded without a person (*_by and *_by_name null). Client roles anon and
--   authenticated without a subject are refused.
--   Use .insert()/.update(), never .upsert().
--
-- Errors raised by the trigger (SQLSTATE / message):
--     42501 Papan Komando memerlukan akun yang sedang masuk.
--     42501 Status operasi dan Perintah Khusus hanya dapat diubah oleh Komandan atau Admin.
--     42501 Papan Komando hanya dapat diisi untuk unit Anda sendiri.
--     42501 Papan Komando ini bukan milik unit Anda.
--     23514 Pilih status OPERASI atau BINPANG.
--     23514 Nama operasi wajib diisi bila status OPERASI.
--     23514 Nama operasi maksimal 120 karakter.
--     23514 Perintah Khusus maksimal 4000 karakter.
-- Other refusals: 23505 (second row for a unit), 42501 "new row violates row-level security policy"
--   (insert outside the policy), 42501 "permission denied for table command_board" (anon; DELETE/TRUNCATE).
-- (PostgREST HTTP status: 42501 -> 403, or 401 without a session; 23505 -> 409; 23514 -> 400.)
--
-- Rollback (reversible; only while the rows of this table need not be kept). audit_logs rows written for
-- command_board stay (history is never deleted):
--   drop table if exists public.command_board;
--   drop function if exists private.guard_command_board();

-- ======================================================================================= command_board
create table public.command_board (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id),
  operation_mode text not null check (operation_mode in ('operasi', 'binpang')),
  operation_name text check (operation_name is null or char_length(operation_name) between 1 and 120),
  special_order text check (special_order is null or char_length(special_order) between 1 and 4000),
  mode_updated_by uuid references public.profiles(id),
  mode_updated_by_name text,
  mode_updated_at timestamptz not null default now(),
  special_order_updated_by uuid references public.profiles(id),
  special_order_updated_by_name text,
  special_order_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint command_board_unit_key unique (unit_id),
  constraint command_board_operation_name_required check (operation_mode <> 'operasi' or operation_name is not null)
);

comment on table public.command_board is
  'Papan Komando (one row per unit): OPERASI/BINPANG status with the operation name, and the Komandan''s '
  'standing Perintah Khusus. Manual command setting by Komandan/Admin; not derived from ship condition.';
comment on column public.command_board.operation_mode is
  'operasi = the line "OPERASI : <operation_name>" is lit; binpang = the line "BINPANG" is lit.';
comment on column public.command_board.operation_name is
  'Name of the current/last operation (1..120). Required when operation_mode = operasi; kept on binpang.';
comment on column public.command_board.special_order is
  'Perintah Khusus: the Komandan''s standing additional order (not per department), valid until changed.';

create index command_board_mode_updated_by_idx on public.command_board (mode_updated_by);
create index command_board_special_order_updated_by_idx on public.command_board (special_order_updated_by);

-- BEFORE INSERT/UPDATE: who may write, normalisation/validation, identity columns, *_by/_name/_at.
create or replace function private.guard_command_board()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text := coalesce(nullif(current_setting('role', true), ''), 'none');
  v_system boolean;
  v_actor public.profiles;
  v_name text;
  v_mode_changed boolean;
  v_order_changed boolean;
begin
  -- Client sessions (PostgREST roles anon/authenticated) need a signed-in, active Admin/Komandan of the unit.
  -- Without a JWT subject only server roles (the owner in a migration, service_role) may write; their writes
  -- are recorded without a person.
  v_system := v_uid is null and v_role not in ('anon', 'authenticated');
  if v_uid is null and not v_system then
    raise exception 'Papan Komando memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  if not v_system then
    select * into v_actor from public.profiles p where p.id = v_uid;
    if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
       or v_actor.role::text not in ('admin', 'commander') then
      raise exception 'Status operasi dan Perintah Khusus hanya dapat diubah oleh Komandan atau Admin.'
        using errcode = '42501';
    end if;
    v_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');
  end if;

  new.operation_mode := lower(btrim(new.operation_mode));
  if new.operation_mode is null or new.operation_mode not in ('operasi', 'binpang') then
    raise exception 'Pilih status OPERASI atau BINPANG.' using errcode = '23514';
  end if;
  new.operation_name := nullif(btrim(regexp_replace(coalesce(new.operation_name, ''), '\s+', ' ', 'g')), '');
  if char_length(new.operation_name) > 120 then
    raise exception 'Nama operasi maksimal 120 karakter.' using errcode = '23514';
  end if;
  if new.operation_mode = 'operasi' and new.operation_name is null then
    raise exception 'Nama operasi wajib diisi bila status OPERASI.' using errcode = '23514';
  end if;
  new.special_order := nullif(regexp_replace(coalesce(new.special_order, ''), '^\s+|\s+$', '', 'g'), '');
  if char_length(new.special_order) > 4000 then
    raise exception 'Perintah Khusus maksimal 4000 karakter.' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    new.id := gen_random_uuid();
    if not v_system then
      new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
      if new.unit_id is distinct from v_actor.unit_id then
        raise exception 'Papan Komando hanya dapat diisi untuk unit Anda sendiri.' using errcode = '42501';
      end if;
    end if;
    new.mode_updated_by := v_uid;
    new.mode_updated_by_name := v_name;
    new.mode_updated_at := now();
    if new.special_order is null then
      new.special_order_updated_by := null;
      new.special_order_updated_by_name := null;
      new.special_order_updated_at := null;
    else
      new.special_order_updated_by := v_uid;
      new.special_order_updated_by_name := v_name;
      new.special_order_updated_at := now();
    end if;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE: identity columns never change.
  new.id := old.id;
  new.unit_id := old.unit_id;
  new.created_at := old.created_at;
  if not v_system and v_actor.unit_id is distinct from old.unit_id then
    raise exception 'Papan Komando ini bukan milik unit Anda.' using errcode = '42501';
  end if;

  v_mode_changed := (new.operation_mode, new.operation_name) is distinct from (old.operation_mode, old.operation_name);
  v_order_changed := new.special_order is distinct from old.special_order;
  if v_mode_changed then
    new.mode_updated_by := v_uid;
    new.mode_updated_by_name := v_name;
    new.mode_updated_at := now();
  else
    new.mode_updated_by := old.mode_updated_by;
    new.mode_updated_by_name := old.mode_updated_by_name;
    new.mode_updated_at := old.mode_updated_at;
  end if;
  if v_order_changed then
    new.special_order_updated_by := v_uid;
    new.special_order_updated_by_name := v_name;
    new.special_order_updated_at := now();
  else
    new.special_order_updated_by := old.special_order_updated_by;
    new.special_order_updated_by_name := old.special_order_updated_by_name;
    new.special_order_updated_at := old.special_order_updated_at;
  end if;
  new.updated_at := case when v_mode_changed or v_order_changed then now() else old.updated_at end;
  return new;
end;
$$;

revoke all on function private.guard_command_board() from public, anon, authenticated;

create trigger guard_command_board
  before insert or update on public.command_board
  for each row execute function private.guard_command_board();

create trigger audit_command_board
  after insert or update or delete on public.command_board
  for each row execute function private.write_audit_log();

alter table public.command_board enable row level security;

create policy "unit members read command board" on public.command_board
  for select to authenticated
  using (unit_id = (select private.current_unit_id()));

create policy "unit managers create command board" on public.command_board
  for insert to authenticated
  with check (
    unit_id = (select private.current_unit_id())
    and (select private.is_unit_manager())
  );

create policy "unit managers update command board" on public.command_board
  for update to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and (select private.is_unit_manager())
  )
  with check (
    unit_id = (select private.current_unit_id())
    and (select private.is_unit_manager())
  );

revoke all on table public.command_board from anon, authenticated;
grant select, insert, update on table public.command_board to authenticated;

-- Seed (owner-provided, 30 Nov 2026): the existing unit is on operation "Laskar Sakti-26".
insert into public.command_board (unit_id, operation_mode, operation_name)
select u.id, 'operasi', 'Laskar Sakti-26'
from public.units u
where u.code = 'KRI-ALAMANG-644'
on conflict (unit_id) do nothing;
-- ===================================================================================== end of migration

select pg_temp.t_take('after');

-- =====================================================================================
-- S. Structure, grants, additive only, seed
-- =====================================================================================
select pg_temp.t_check('S-01 public.command_board exists with RLS enabled (not forced, like the other unit tables)',
  (select c.relrowsecurity and not c.relforcerowsecurity from pg_class c where c.oid = 'public.command_board'::regclass));
select pg_temp.t_check('S-02 exactly 3 policies (SELECT, INSERT, UPDATE), all permissive and only for role authenticated; no DELETE/ALL policy',
  (select count(*) = 3 and bool_and(pol.polpermissive) and bool_and(pol.polroles = array['authenticated'::regrole::oid])
          and array_agg(pol.polcmd::text order by pol.polcmd::text) = array['a', 'r', 'w']
     from pg_policy pol where pol.polrelid = 'public.command_board'::regclass));
select pg_temp.t_check('S-03 SELECT = same unit (current_unit_id); INSERT/UPDATE = same unit AND is_unit_manager(); UPDATE has USING and WITH CHECK',
  (select pg_get_expr(pol.polqual, pol.polrelid) like '%current_unit_id()%' and pol.polwithcheck is null
     from pg_policy pol where pol.polrelid = 'public.command_board'::regclass and pol.polcmd = 'r')
  and (select pg_get_expr(pol.polwithcheck, pol.polrelid) like '%current_unit_id()%' and pg_get_expr(pol.polwithcheck, pol.polrelid) like '%is_unit_manager()%'
     from pg_policy pol where pol.polrelid = 'public.command_board'::regclass and pol.polcmd = 'a')
  and (select pg_get_expr(pol.polqual, pol.polrelid) like '%current_unit_id()%' and pg_get_expr(pol.polqual, pol.polrelid) like '%is_unit_manager()%'
          and pg_get_expr(pol.polwithcheck, pol.polrelid) like '%current_unit_id()%' and pg_get_expr(pol.polwithcheck, pol.polrelid) like '%is_unit_manager()%'
     from pg_policy pol where pol.polrelid = 'public.command_board'::regclass and pol.polcmd = 'w'));
select pg_temp.t_check('S-04 grants: authenticated SELECT/INSERT/UPDATE only (no DELETE/TRUNCATE/REFERENCES/TRIGGER); anon nothing',
  has_table_privilege('authenticated', 'public.command_board', 'select')
  and has_table_privilege('authenticated', 'public.command_board', 'insert')
  and has_table_privilege('authenticated', 'public.command_board', 'update')
  and not has_table_privilege('authenticated', 'public.command_board', 'delete')
  and not has_table_privilege('authenticated', 'public.command_board', 'truncate')
  and not has_table_privilege('authenticated', 'public.command_board', 'references')
  and not has_table_privilege('authenticated', 'public.command_board', 'trigger')
  and not has_table_privilege('anon', 'public.command_board', 'select,insert,update,delete,truncate,references,trigger'));
select pg_temp.t_check('S-05 guard function: SECURITY DEFINER, search_path empty, not executable by PUBLIC/anon/authenticated',
  (select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p where p.oid = 'private.guard_command_board()'::regprocedure)
  and not has_function_privilege('anon', 'private.guard_command_board()', 'execute')
  and not has_function_privilege('authenticated', 'private.guard_command_board()', 'execute')
  and not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                   where p.oid = 'private.guard_command_board()'::regprocedure and a.grantee = 0));
select pg_temp.t_check('S-06 exactly 2 user triggers: guard BEFORE INSERT OR UPDATE (row) and audit AFTER INSERT OR UPDATE OR DELETE (row) -> private.write_audit_log()',
  (select count(*) = 2 from pg_trigger t where t.tgrelid = 'public.command_board'::regclass and not t.tgisinternal)
  and (select pg_get_triggerdef(t.oid) = 'CREATE TRIGGER guard_command_board BEFORE INSERT OR UPDATE ON public.command_board FOR EACH ROW EXECUTE FUNCTION private.guard_command_board()'
         from pg_trigger t where t.tgrelid = 'public.command_board'::regclass and t.tgname = 'guard_command_board')
  and (select pg_get_triggerdef(t.oid) = 'CREATE TRIGGER audit_command_board AFTER INSERT OR DELETE OR UPDATE ON public.command_board FOR EACH ROW EXECUTE FUNCTION private.write_audit_log()'
         from pg_trigger t where t.tgrelid = 'public.command_board'::regclass and t.tgname = 'audit_command_board'),
  (select string_agg(pg_get_triggerdef(t.oid), ' || ') from pg_trigger t where t.tgrelid = 'public.command_board'::regclass and not t.tgisinternal));
select pg_temp.t_check('S-07 constraints: PK id, UNIQUE unit_id, FK unit_id->units, FK *_updated_by->profiles, CHECK mode/name/special order/name-required',
  (select count(*) = 1 from pg_constraint where conrelid = 'public.command_board'::regclass and contype = 'p')
  and (select count(*) = 1 from pg_constraint where conrelid = 'public.command_board'::regclass and contype = 'u' and pg_get_constraintdef(oid) = 'UNIQUE (unit_id)')
  and (select count(*) = 1 from pg_constraint where conrelid = 'public.command_board'::regclass and contype = 'f' and confrelid = 'public.units'::regclass)
  and (select count(*) = 2 from pg_constraint where conrelid = 'public.command_board'::regclass and contype = 'f' and confrelid = 'public.profiles'::regclass)
  and (select count(*) = 4 from pg_constraint where conrelid = 'public.command_board'::regclass and contype = 'c')
  and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'command_board' and column_name = 'operation_mode' and is_nullable = 'NO')
  and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'command_board' and column_name = 'unit_id' and is_nullable = 'NO'));
select pg_temp.t_check('S-08 exactly the 13 documented columns, in this order',
  (select array_agg(column_name::text order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'command_board')
    = array['id', 'unit_id', 'operation_mode', 'operation_name', 'special_order', 'mode_updated_by', 'mode_updated_by_name', 'mode_updated_at',
            'special_order_updated_by', 'special_order_updated_by_name', 'special_order_updated_at', 'created_at', 'updated_at']);
select pg_temp.t_check('S-08b FK columns are indexed (mode_updated_by, special_order_updated_by)',
  exists (select 1 from pg_index i where i.indrelid = 'public.command_board'::regclass and pg_get_indexdef(i.indexrelid) like '%(mode_updated_by)%')
  and exists (select 1 from pg_index i where i.indrelid = 'public.command_board'::regclass and pg_get_indexdef(i.indexrelid) like '%(special_order_updated_by)%'));
select pg_temp.t_check('S-09 additive only: every pre-existing policy, function, table ACL/RLS flag, trigger, column, index and constraint is unchanged',
  pg_temp.fp_diff('before', 'after') = '' and (select count(*) = 7 from t_fp where tag = 'after'),
  nullif(pg_temp.fp_diff('before', 'after'), ''));
select pg_temp.t_check('S-10 seed: exactly one row, for the real unit: operasi / Laskar Sakti-26 / no special order; written without a person',
  (select count(*) = 1 from public.command_board)
  and (select c.unit_id = pg_temp.u('unit') and c.operation_mode = 'operasi' and c.operation_name = 'Laskar Sakti-26' and c.special_order is null
              and c.mode_updated_by is null and c.mode_updated_by_name is null and c.mode_updated_at = now()
              and c.special_order_updated_by is null and c.special_order_updated_by_name is null and c.special_order_updated_at is null
              and c.created_at = now() and c.updated_at = now()
         from public.command_board c));
insert into t_ids (k, id) select 'row_a', c.id from public.command_board c where c.unit_id = pg_temp.u('unit');
select pg_temp.t_check('S-11 seed was audited: one INSERT audit row for command_board, record_id = row id, unit = real unit, no actor',
  (select count(*) = 1 from public.audit_logs a where a.table_name = 'command_board')
  and exists (select 1 from public.audit_logs a where a.table_name = 'command_board' and a.action = 'INSERT' and a.record_id = pg_temp.u('row_a')::text
              and a.unit_id = pg_temp.u('unit') and a.actor_id is null and a.new_data->>'operation_name' = 'Laskar Sakti-26'));

-- =====================================================================================
-- Fixtures (fictional; one throwaway unit B; all rolled back)
-- =====================================================================================
insert into public.units (id, code, name) values (pg_temp.u('unit_b'), 'TEST-KOMANDO-B-ROLLBACK', 'Unit uji papan komando B (rollback)');

insert into auth.users (id, aud, role, email, raw_user_meta_data)
select t.id, 'authenticated', 'authenticated', f.email, jsonb_build_object('full_name', f.full_name)
from (values
  ('operator',     'komando-operator-a@test.invalid',       'Uji Operator A'),
  ('viewer',       'komando-viewer-a@test.invalid',         'Uji Viewer A'),
  ('cmd_inactive', 'komando-cmd-nonaktif-a@test.invalid',   'Uji Komandan Nonaktif A'),
  ('adm_inactive', 'komando-admin-nonaktif-a@test.invalid', 'Uji Admin Nonaktif A'),
  ('adm_nounit',   'komando-admin-tanpa-unit@test.invalid', 'Uji Admin Tanpa Unit'),
  ('admin_b',      'komando-admin-b@test.invalid',          'Uji Admin B'),
  ('commander_b',  'komando-commander-b@test.invalid',      'Uji Komandan B'),
  ('viewer_b',     'komando-viewer-b@test.invalid',         'Uji Viewer B')
) as f(k, email, full_name)
join t_ids t on t.k = f.k;

update public.profiles p
   set unit_id = f.unit_id, role = f.role::public.navyhub_role, is_active = f.is_active, rank_title = f.rank_title, department_code = null
from (values
  ('operator',     pg_temp.u('unit'),   'operator',  true,  null::text),
  ('viewer',       pg_temp.u('unit'),   'viewer',    true,  null),
  ('cmd_inactive', pg_temp.u('unit'),   'commander', false, null),
  ('adm_inactive', pg_temp.u('unit'),   'admin',     false, null),
  ('adm_nounit',   null::uuid,          'admin',     true,  null),
  ('admin_b',      pg_temp.u('unit_b'), 'admin',     true,  null),
  ('commander_b',  pg_temp.u('unit_b'), 'commander', true,  'Letkol Laut (P)'),
  ('viewer_b',     pg_temp.u('unit_b'), 'viewer',    true,  null)
) as f(k, unit_id, role, is_active, rank_title)
join t_ids t on t.k = f.k
where p.id = t.id;

select pg_temp.t_check('F-01 fixtures: 8 fictional profiles with the intended role/active/unit; unit B has no command_board row',
  (select count(*) = 8 from public.profiles p join t_ids t on t.id = p.id
    where (t.k = 'operator' and p.role = 'operator' and p.is_active and p.unit_id = pg_temp.u('unit'))
       or (t.k = 'viewer' and p.role = 'viewer' and p.is_active and p.unit_id = pg_temp.u('unit'))
       or (t.k = 'cmd_inactive' and p.role = 'commander' and not p.is_active and p.unit_id = pg_temp.u('unit'))
       or (t.k = 'adm_inactive' and p.role = 'admin' and not p.is_active and p.unit_id = pg_temp.u('unit'))
       or (t.k = 'adm_nounit' and p.role = 'admin' and p.is_active and p.unit_id is null)
       or (t.k = 'admin_b' and p.role = 'admin' and p.is_active and p.unit_id = pg_temp.u('unit_b'))
       or (t.k = 'commander_b' and p.role = 'commander' and p.is_active and p.unit_id = pg_temp.u('unit_b'))
       or (t.k = 'viewer_b' and p.role = 'viewer' and p.is_active and p.unit_id = pg_temp.u('unit_b')))
  and pg_temp.cb(pg_temp.u('unit_b')) is null
  and pg_temp.nm(pg_temp.u('commander_b')) = 'Letkol Laut (P) Uji Komandan B'
  and pg_temp.nm(pg_temp.u('admin_b')) = 'Uji Admin B');

-- =====================================================================================
-- R. Read
-- =====================================================================================
select pg_temp.t_run('R-01 admin reads own unit row', 'authenticated', pg_temp.u('admin'),
  format($q$select * from public.command_board where unit_id = %L$q$, pg_temp.u('unit')), 'rows=1');
select pg_temp.t_run('R-02 Komandan reads own unit row', 'authenticated', pg_temp.u('commander'),
  format($q$select * from public.command_board where unit_id = %L$q$, pg_temp.u('unit')), 'rows=1');
select pg_temp.t_run('R-03 officer reads own unit row', 'authenticated', pg_temp.u('officer'),
  format($q$select * from public.command_board where unit_id = %L$q$, pg_temp.u('unit')), 'rows=1');
select pg_temp.t_run('R-04 operator reads own unit row', 'authenticated', pg_temp.u('operator'),
  format($q$select * from public.command_board where unit_id = %L$q$, pg_temp.u('unit')), 'rows=1');
select pg_temp.t_run('R-05 viewer reads the documented client columns of own unit row', 'authenticated', pg_temp.u('viewer'),
  format($q$select id, unit_id, operation_mode, operation_name, special_order, mode_updated_by, mode_updated_by_name, mode_updated_at,
            special_order_updated_by, special_order_updated_by_name, special_order_updated_at, created_at, updated_at
          from public.command_board where unit_id = %L$q$, pg_temp.u('unit')), 'rows=1');
select pg_temp.t_run('R-06 viewer sees exactly one row in total (no other unit)', 'authenticated', pg_temp.u('viewer'),
  'select * from public.command_board', 'rows=1');
select pg_temp.t_run('R-07 inactive Komandan reads nothing', 'authenticated', pg_temp.u('cmd_inactive'),
  'select * from public.command_board', 'rows=0');
select pg_temp.t_run('R-08 inactive admin reads nothing', 'authenticated', pg_temp.u('adm_inactive'),
  'select * from public.command_board', 'rows=0');
select pg_temp.t_run('R-09 admin without unit reads nothing', 'authenticated', pg_temp.u('adm_nounit'),
  'select * from public.command_board', 'rows=0');
select pg_temp.t_run('R-10 admin of another unit cannot read unit A', 'authenticated', pg_temp.u('admin_b'),
  format($q$select * from public.command_board where unit_id = %L$q$, pg_temp.u('unit')), 'rows=0');
select pg_temp.t_run('R-11 anon select -> permission denied', 'anon', null,
  'select * from public.command_board', 'error', 'permission denied', '42501');
select pg_temp.t_run('R-12 authenticated without JWT subject reads nothing', 'nosub', null,
  'select * from public.command_board', 'rows=0');

-- =====================================================================================
-- W. Allowed writes on unit A (real admin and Komandan); spoofed system columns are ignored
-- =====================================================================================
insert into t_audit (tag, n) values ('before_w', pg_temp.audit_n());
select pg_temp.t_run('W-01 admin switches to BINPANG (client shape: update ... eq unit_id ... returning *)', 'authenticated', pg_temp.u('admin'),
  format($q$update public.command_board set operation_mode = 'binpang' where unit_id = %L returning *$q$, pg_temp.u('unit')), 'rows=1');
select pg_temp.t_check('W-02 BINPANG stored; operation name kept; mode_updated_* = admin (id, rank+name) at now(); special order fields untouched',
  (select (c->>'operation_mode') = 'binpang' and (c->>'operation_name') = 'Laskar Sakti-26'
          and (c->>'mode_updated_by')::uuid = pg_temp.u('admin') and (c->>'mode_updated_by_name') is not distinct from pg_temp.nm(pg_temp.u('admin'))
          and (c->>'mode_updated_at')::timestamptz = now() and (c->>'updated_at')::timestamptz = now()
          and (c->>'special_order') is null and (c->>'special_order_updated_by') is null and (c->>'special_order_updated_at') is null
     from (select pg_temp.cb(pg_temp.u('unit')) as c) x));
select pg_temp.t_run('W-03 Komandan sets OPERASI with a padded name and spoofs id/unit_id/created_at/updated_at/mode_updated_*', 'authenticated', pg_temp.u('commander'),
  format($q$update public.command_board
              set operation_mode = 'operasi', operation_name = '  Laskar   Sakti-26  ', id = %L, unit_id = %L,
                  mode_updated_by = %L, mode_updated_by_name = 'Palsu', mode_updated_at = '2000-01-01T00:00:00Z',
                  created_at = '2000-01-01T00:00:00Z', updated_at = '2000-01-01T00:00:00Z'
            where unit_id = %L returning id$q$, pg_temp.u('spoof'), pg_temp.u('unit_b'), pg_temp.u('admin'), pg_temp.u('unit')), 'rows=1');
select pg_temp.t_check('W-04 name trimmed and collapsed; mode_updated_* = Komandan at now(); id, unit_id, created_at unchanged (spoofs ignored)',
  (select (c->>'operation_mode') = 'operasi' and (c->>'operation_name') = 'Laskar Sakti-26'
          and (c->>'id')::uuid = pg_temp.u('row_a') and (c->>'unit_id')::uuid = pg_temp.u('unit')
          and (c->>'mode_updated_by')::uuid = pg_temp.u('commander') and (c->>'mode_updated_by_name') is not distinct from pg_temp.nm(pg_temp.u('commander'))
          and (c->>'mode_updated_by_name') is distinct from 'Palsu'
          and (c->>'mode_updated_at')::timestamptz = now() and (c->>'created_at')::timestamptz = now() and (c->>'updated_at')::timestamptz = now()
     from (select pg_temp.cb(pg_temp.u('unit')) as c) x)
  and pg_temp.cb(pg_temp.u('unit_b')) is null and pg_temp.cb(pg_temp.u('spoof')) is null);
select pg_temp.t_run('W-05 Komandan writes Perintah Khusus and spoofs special_order_updated_*', 'authenticated', pg_temp.u('commander'),
  format($q$update public.command_board
              set special_order = E'\n  Tingkatkan pengamatan alur (uji)\nLaporkan setiap kontak (uji)  \n',
                  special_order_updated_by = %L, special_order_updated_by_name = 'Palsu', special_order_updated_at = '2000-01-01T00:00:00Z'
            where unit_id = %L returning *$q$, pg_temp.u('admin'), pg_temp.u('unit')), 'rows=1');
select pg_temp.t_check('W-06 special order trimmed (inner newline kept); special_order_updated_* = Komandan at now(); mode_updated_* unchanged',
  (select (c->>'special_order') = E'Tingkatkan pengamatan alur (uji)\nLaporkan setiap kontak (uji)'
          and (c->>'special_order_updated_by')::uuid = pg_temp.u('commander')
          and (c->>'special_order_updated_by_name') is not distinct from pg_temp.nm(pg_temp.u('commander'))
          and (c->>'special_order_updated_at')::timestamptz = now()
          and (c->>'mode_updated_by')::uuid = pg_temp.u('commander') and (c->>'operation_mode') = 'operasi'
     from (select pg_temp.cb(pg_temp.u('unit')) as c) x));
select pg_temp.t_run('W-07 admin edits only the Perintah Khusus', 'authenticated', pg_temp.u('admin'),
  format($q$update public.command_board set special_order = 'Perintah khusus admin (uji)' where unit_id = %L$q$, pg_temp.u('unit')), 'rows=1');
select pg_temp.t_check('W-08 special_order_updated_by = admin; mode_updated_by still the Komandan (a special-order edit does not touch mode_*)',
  (select (c->>'special_order_updated_by')::uuid = pg_temp.u('admin') and (c->>'mode_updated_by')::uuid = pg_temp.u('commander')
     from (select pg_temp.cb(pg_temp.u('unit')) as c) x));
select pg_temp.t_run('W-09 Komandan identity update (nothing changes)', 'authenticated', pg_temp.u('commander'),
  format($q$update public.command_board set operation_mode = operation_mode, operation_name = operation_name, special_order = special_order where unit_id = %L$q$, pg_temp.u('unit')), 'rows=1');
select pg_temp.t_check('W-10 identity update keeps mode_updated_by (Komandan) and special_order_updated_by (admin)',
  (select (c->>'special_order_updated_by')::uuid = pg_temp.u('admin') and (c->>'mode_updated_by')::uuid = pg_temp.u('commander')
     from (select pg_temp.cb(pg_temp.u('unit')) as c) x));
select pg_temp.t_run('W-11 Komandan clears the Perintah Khusus with whitespace only', 'authenticated', pg_temp.u('commander'),
  format($q$update public.command_board set special_order = E'  \n\t  ' where unit_id = %L$q$, pg_temp.u('unit')), 'rows=1');
select pg_temp.t_check('W-12 cleared special order is NULL and the clearing is attributed to the Komandan',
  (select (c->>'special_order') is null and (c->>'special_order_updated_by')::uuid = pg_temp.u('commander')
          and (c->>'special_order_updated_at')::timestamptz = now()
     from (select pg_temp.cb(pg_temp.u('unit')) as c) x));
select pg_temp.t_run('W-13 admin switches to BINPANG and clears the operation name (allowed for binpang)', 'authenticated', pg_temp.u('admin'),
  format($q$update public.command_board set operation_mode = 'binpang', operation_name = null where unit_id = %L$q$, pg_temp.u('unit')), 'rows=1');
select pg_temp.t_check('W-14 binpang without a name stored',
  (select (c->>'operation_mode') = 'binpang' and (c->>'operation_name') is null and (c->>'mode_updated_by')::uuid = pg_temp.u('admin')
     from (select pg_temp.cb(pg_temp.u('unit')) as c) x));
select pg_temp.t_run('W-15 Komandan sets OPERASI again with a name containing a newline and a tab', 'authenticated', pg_temp.u('commander'),
  format($q$update public.command_board set operation_mode = 'operasi', operation_name = E'Laskar\n\tSakti-26' where unit_id = %L$q$, pg_temp.u('unit')), 'rows=1');
select pg_temp.t_check('W-16 whitespace collapsed to one space',
  (select (c->>'operation_name') = 'Laskar Sakti-26' and (c->>'operation_mode') = 'operasi' from (select pg_temp.cb(pg_temp.u('unit')) as c) x));
select pg_temp.t_check('U-01 audit: each of the 8 successful updates on unit A (3 admin, 5 Komandan) wrote one UPDATE audit row (new_data) with the acting account',
  pg_temp.audit_n() = (select n from t_audit where tag = 'before_w') + 8
  and (select count(*) = 8 from public.audit_logs a where a.table_name = 'command_board' and a.action = 'UPDATE' and a.record_id = pg_temp.u('row_a')::text
         and a.unit_id = pg_temp.u('unit') and a.actor_id in (pg_temp.u('admin'), pg_temp.u('commander')) and a.new_data is not null)
  and (select count(*) = 3 from public.audit_logs a where a.table_name = 'command_board' and a.action = 'UPDATE' and a.actor_id = pg_temp.u('admin'))
  and (select count(*) = 5 from public.audit_logs a where a.table_name = 'command_board' and a.action = 'UPDATE' and a.actor_id = pg_temp.u('commander')));

-- =====================================================================================
-- V. Validation (Komandan / admin of unit A)
-- =====================================================================================
select pg_temp.t_run('V-01 OPERASI without a name -> 23514', 'authenticated', pg_temp.u('commander'),
  format($q$update public.command_board set operation_mode = 'operasi', operation_name = null where unit_id = %L$q$, pg_temp.u('unit')),
  'error', 'Nama operasi wajib diisi', '23514');
select pg_temp.t_run('V-02 OPERASI with a whitespace-only name -> 23514', 'authenticated', pg_temp.u('commander'),
  format($q$update public.command_board set operation_name = E'  \t ' where unit_id = %L$q$, pg_temp.u('unit')),
  'error', 'Nama operasi wajib diisi', '23514');
select pg_temp.t_run('V-03 name of 121 characters -> 23514', 'authenticated', pg_temp.u('admin'),
  format($q$update public.command_board set operation_name = %L where unit_id = %L$q$, repeat('x', 121), pg_temp.u('unit')),
  'error', 'maksimal 120', '23514');
select pg_temp.t_run('V-04 name of exactly 120 characters (padded with spaces) is accepted', 'authenticated', pg_temp.u('admin'),
  format($q$update public.command_board set operation_name = %L where unit_id = %L$q$, '   ' || repeat('y', 120) || '   ', pg_temp.u('unit')), 'rows=1');
select pg_temp.t_run('V-05 unknown mode ''patroli'' -> 23514', 'authenticated', pg_temp.u('admin'),
  format($q$update public.command_board set operation_mode = 'patroli' where unit_id = %L$q$, pg_temp.u('unit')),
  'error', 'Pilih status OPERASI atau BINPANG', '23514');
select pg_temp.t_run('V-06 mode NULL -> 23514', 'authenticated', pg_temp.u('admin'),
  format($q$update public.command_board set operation_mode = null where unit_id = %L$q$, pg_temp.u('unit')),
  'error', 'Pilih status OPERASI atau BINPANG', '23514');
select pg_temp.t_run('V-07 mode '' BINPANG '' is normalised', 'authenticated', pg_temp.u('commander'),
  format($q$update public.command_board set operation_mode = ' BINPANG ' where unit_id = %L$q$, pg_temp.u('unit')), 'rows=1');
select pg_temp.t_check('V-08 stored as ''binpang''; the 120-character name of V-04 is kept',
  (select (c->>'operation_mode') = 'binpang' and (c->>'operation_name') = repeat('y', 120) from (select pg_temp.cb(pg_temp.u('unit')) as c) x));
select pg_temp.t_run('V-09 Perintah Khusus of 4001 characters -> 23514', 'authenticated', pg_temp.u('commander'),
  format($q$update public.command_board set special_order = %L where unit_id = %L$q$, repeat('z', 4001), pg_temp.u('unit')),
  'error', 'maksimal 4000', '23514');
select pg_temp.t_run('V-10 Perintah Khusus of exactly 4000 characters (padded with whitespace) is accepted', 'authenticated', pg_temp.u('commander'),
  format($q$update public.command_board set special_order = %L where unit_id = %L$q$, E' \n' || repeat('z', 4000) || E'\n ', pg_temp.u('unit')), 'rows=1');
select pg_temp.t_check('V-11 the 4000-character order is stored trimmed',
  (select char_length(c->>'special_order') = 4000 from (select pg_temp.cb(pg_temp.u('unit')) as c) x));
select pg_temp.t_run('V-12 a second row for the same unit (admin insert) -> 23505', 'authenticated', pg_temp.u('admin'),
  format($q$insert into public.command_board (unit_id, operation_mode) values (%L, 'binpang')$q$, pg_temp.u('unit')),
  'error', null, '23505');
select pg_temp.t_run('V-13 insert without unit_id defaults to the own unit -> duplicate 23505 (not another unit)', 'authenticated', pg_temp.u('commander'),
  $q$insert into public.command_board (operation_mode, operation_name) values ('operasi', 'Uji')$q$,
  'error', null, '23505');
select pg_temp.t_run('V-14 Komandan restores OPERASI Laskar Sakti-26', 'authenticated', pg_temp.u('commander'),
  format($q$update public.command_board set operation_mode = 'operasi', operation_name = 'Laskar Sakti-26' where unit_id = %L$q$, pg_temp.u('unit')), 'rows=1');

-- =====================================================================================
-- I. Insert path (unit B has no row)
-- =====================================================================================
select pg_temp.t_run('I-01 Komandan B insert without operation_mode -> 23514', 'authenticated', pg_temp.u('commander_b'),
  format($q$insert into public.command_board (unit_id) values (%L)$q$, pg_temp.u('unit_b')),
  'error', 'Pilih status OPERASI atau BINPANG', '23514');
select pg_temp.t_run('I-02 Komandan B insert OPERASI without a name -> 23514', 'authenticated', pg_temp.u('commander_b'),
  format($q$insert into public.command_board (unit_id, operation_mode) values (%L, 'operasi')$q$, pg_temp.u('unit_b')),
  'error', 'Nama operasi wajib diisi', '23514');
select pg_temp.t_run('I-03 viewer B insert -> 42501', 'authenticated', pg_temp.u('viewer_b'),
  format($q$insert into public.command_board (unit_id, operation_mode) values (%L, 'binpang')$q$, pg_temp.u('unit_b')),
  'error', null, '42501');
select pg_temp.t_run('I-04 admin of unit A inserts for unit B -> 42501', 'authenticated', pg_temp.u('admin'),
  format($q$insert into public.command_board (unit_id, operation_mode) values (%L, 'binpang')$q$, pg_temp.u('unit_b')),
  'error', null, '42501');
select pg_temp.t_run('I-05 admin B inserts the unit B row with spoofed id/*_by/*_name/*_at (returning *)', 'authenticated', pg_temp.u('admin_b'),
  format($q$insert into public.command_board (id, unit_id, operation_mode, special_order, mode_updated_by, mode_updated_by_name, mode_updated_at,
              special_order_updated_by, special_order_updated_by_name, special_order_updated_at, created_at, updated_at)
            values (%L, %L, 'binpang', '  Perintah uji B  ', %L, 'Palsu', '2000-01-01T00:00:00Z', %L, 'Palsu', '2000-01-01T00:00:00Z',
              '2000-01-01T00:00:00Z', '2000-01-01T00:00:00Z') returning *$q$,
         pg_temp.u('spoof'), pg_temp.u('unit_b'), pg_temp.u('admin'), pg_temp.u('admin')), 'rows=1');
select pg_temp.t_check('I-06 unit B row: new id (spoof ignored), mode_* and special_order_* = admin B (name without rank) at now(), order trimmed',
  (select (c->>'id')::uuid is distinct from pg_temp.u('spoof') and (c->>'operation_mode') = 'binpang' and (c->>'operation_name') is null
          and (c->>'special_order') = 'Perintah uji B'
          and (c->>'mode_updated_by')::uuid = pg_temp.u('admin_b') and (c->>'mode_updated_by_name') = 'Uji Admin B' and (c->>'mode_updated_at')::timestamptz = now()
          and (c->>'special_order_updated_by')::uuid = pg_temp.u('admin_b') and (c->>'special_order_updated_by_name') = 'Uji Admin B'
          and (c->>'special_order_updated_at')::timestamptz = now() and (c->>'created_at')::timestamptz = now() and (c->>'updated_at')::timestamptz = now()
     from (select pg_temp.cb(pg_temp.u('unit_b')) as c) x)
  and not exists (select 1 from public.command_board where id = pg_temp.u('spoof')));
insert into t_ids (k, id) select 'row_b', c.id from public.command_board c where c.unit_id = pg_temp.u('unit_b');
select pg_temp.t_run('I-07 Komandan B sets OPERASI with a name', 'authenticated', pg_temp.u('commander_b'),
  format($q$update public.command_board set operation_mode = 'operasi', operation_name = 'Uji Operasi B' where unit_id = %L returning *$q$, pg_temp.u('unit_b')), 'rows=1');
select pg_temp.t_check('I-08 mode_updated_by_name = rank + full name of Komandan B; special order still attributed to admin B',
  (select (c->>'mode_updated_by_name') = 'Letkol Laut (P) Uji Komandan B' and (c->>'mode_updated_by')::uuid = pg_temp.u('commander_b')
          and (c->>'special_order_updated_by')::uuid = pg_temp.u('admin_b')
     from (select pg_temp.cb(pg_temp.u('unit_b')) as c) x));
select pg_temp.t_run('I-09 viewer B reads only the unit B row', 'authenticated', pg_temp.u('viewer_b'), 'select * from public.command_board', 'rows=1');
select pg_temp.t_run('I-10 viewer B cannot read unit A', 'authenticated', pg_temp.u('viewer_b'),
  format($q$select * from public.command_board where unit_id = %L$q$, pg_temp.u('unit')), 'rows=0');
select pg_temp.t_run('I-11 admin B second insert (no unit_id) -> 23505', 'authenticated', pg_temp.u('admin_b'),
  $q$insert into public.command_board (operation_mode) values ('binpang')$q$, 'error', null, '23505');
select pg_temp.t_check('I-12 audit: unit B insert + update audited with unit B and the acting accounts',
  (select count(*) = 1 from public.audit_logs a where a.table_name = 'command_board' and a.action = 'INSERT' and a.record_id = pg_temp.u('row_b')::text
         and a.unit_id = pg_temp.u('unit_b') and a.actor_id = pg_temp.u('admin_b'))
  and (select count(*) = 1 from public.audit_logs a where a.table_name = 'command_board' and a.action = 'UPDATE' and a.record_id = pg_temp.u('row_b')::text
         and a.unit_id = pg_temp.u('unit_b') and a.actor_id = pg_temp.u('commander_b')));

-- =====================================================================================
-- D. Denied (no change, no audit row)
-- =====================================================================================
create temp table t_row_a as select pg_temp.cb(pg_temp.u('unit')) as c, pg_temp.cb(pg_temp.u('unit_b')) as cb;
insert into t_audit (tag, n) values ('before_d', pg_temp.audit_n());
select pg_temp.t_run('D-01 officer update -> 0 rows', 'authenticated', pg_temp.u('officer'),
  format($q$update public.command_board set operation_mode = 'binpang' where unit_id = %L$q$, pg_temp.u('unit')), 'rows=0');
select pg_temp.t_run('D-02 officer update of the Perintah Khusus -> 0 rows', 'authenticated', pg_temp.u('officer'),
  format($q$update public.command_board set special_order = 'Uji ditolak' where unit_id = %L$q$, pg_temp.u('unit')), 'rows=0');
select pg_temp.t_run('D-03 officer insert -> 42501', 'authenticated', pg_temp.u('officer'),
  format($q$insert into public.command_board (unit_id, operation_mode) values (%L, 'binpang')$q$, pg_temp.u('unit')), 'error', null, '42501');
select pg_temp.t_run('D-04 operator update -> 0 rows', 'authenticated', pg_temp.u('operator'),
  format($q$update public.command_board set operation_mode = 'binpang' where unit_id = %L$q$, pg_temp.u('unit')), 'rows=0');
select pg_temp.t_run('D-05 operator insert -> 42501', 'authenticated', pg_temp.u('operator'),
  format($q$insert into public.command_board (unit_id, operation_mode) values (%L, 'binpang')$q$, pg_temp.u('unit')), 'error', null, '42501');
select pg_temp.t_run('D-06 viewer update -> 0 rows', 'authenticated', pg_temp.u('viewer'),
  format($q$update public.command_board set special_order = 'Uji ditolak' where unit_id = %L$q$, pg_temp.u('unit')), 'rows=0');
select pg_temp.t_run('D-07 viewer insert -> 42501', 'authenticated', pg_temp.u('viewer'),
  format($q$insert into public.command_board (unit_id, operation_mode) values (%L, 'binpang')$q$, pg_temp.u('unit')), 'error', null, '42501');
select pg_temp.t_run('D-08 inactive Komandan update -> 0 rows', 'authenticated', pg_temp.u('cmd_inactive'),
  format($q$update public.command_board set operation_mode = 'binpang' where unit_id = %L$q$, pg_temp.u('unit')), 'rows=0');
select pg_temp.t_run('D-09 inactive Komandan insert -> 42501', 'authenticated', pg_temp.u('cmd_inactive'),
  format($q$insert into public.command_board (unit_id, operation_mode) values (%L, 'binpang')$q$, pg_temp.u('unit')), 'error', null, '42501');
select pg_temp.t_run('D-10 inactive admin update -> 0 rows', 'authenticated', pg_temp.u('adm_inactive'),
  format($q$update public.command_board set operation_mode = 'binpang' where unit_id = %L$q$, pg_temp.u('unit')), 'rows=0');
select pg_temp.t_run('D-11 admin without unit update -> 0 rows', 'authenticated', pg_temp.u('adm_nounit'),
  'update public.command_board set operation_mode = ''binpang''', 'rows=0');
select pg_temp.t_run('D-12 admin without unit insert -> 42501', 'authenticated', pg_temp.u('adm_nounit'),
  format($q$insert into public.command_board (unit_id, operation_mode) values (%L, 'binpang')$q$, pg_temp.u('unit')), 'error', null, '42501');
select pg_temp.t_run('D-13 admin of unit B updates unit A -> 0 rows', 'authenticated', pg_temp.u('admin_b'),
  format($q$update public.command_board set operation_mode = 'binpang' where unit_id = %L$q$, pg_temp.u('unit')), 'rows=0');
select pg_temp.t_run('D-14 Komandan of unit B updates every row he can reach -> only his own (1 row), never unit A', 'authenticated', pg_temp.u('commander_b'),
  'update public.command_board set special_order = ''Uji lintas unit'' returning unit_id', 'rows=1');
select pg_temp.t_run('D-15 real admin updates unit B -> 0 rows', 'authenticated', pg_temp.u('admin'),
  format($q$update public.command_board set operation_mode = 'binpang' where unit_id = %L$q$, pg_temp.u('unit_b')), 'rows=0');
select pg_temp.t_run('D-16 anon update -> permission denied', 'anon', null,
  'update public.command_board set operation_mode = ''binpang''', 'error', 'permission denied', '42501');
select pg_temp.t_run('D-17 anon insert -> permission denied', 'anon', null,
  format($q$insert into public.command_board (unit_id, operation_mode) values (%L, 'binpang')$q$, pg_temp.u('unit')), 'error', 'permission denied', '42501');
select pg_temp.t_run('D-18 anon delete -> permission denied', 'anon', null,
  'delete from public.command_board', 'error', 'permission denied', '42501');
select pg_temp.t_run('D-19 admin delete -> permission denied (no DELETE grant/policy)', 'authenticated', pg_temp.u('admin'),
  format($q$delete from public.command_board where unit_id = %L$q$, pg_temp.u('unit')), 'error', 'permission denied', '42501');
select pg_temp.t_run('D-20 Komandan delete -> permission denied', 'authenticated', pg_temp.u('commander'),
  'delete from public.command_board', 'error', 'permission denied', '42501');
select pg_temp.t_run('D-21 admin truncate -> permission denied', 'authenticated', pg_temp.u('admin'),
  'truncate public.command_board', 'error', 'permission denied', '42501');
select pg_temp.t_run('D-22 authenticated without JWT subject update -> 0 rows', 'nosub', null,
  'update public.command_board set operation_mode = ''binpang''', 'rows=0');
select pg_temp.t_run('D-23 authenticated without JWT subject insert -> 42501 (needs a signed-in account)', 'nosub', null,
  format($q$insert into public.command_board (unit_id, operation_mode) values (%L, 'binpang')$q$, pg_temp.u('unit_b')),
  'error', 'memerlukan akun yang sedang masuk', '42501');
select pg_temp.t_run('D-24 viewer with spoofed *_by and unit filter -> 0 rows', 'authenticated', pg_temp.u('viewer'),
  format($q$update public.command_board set operation_mode = 'binpang', mode_updated_by = %L where unit_id = %L and id = %L$q$,
         pg_temp.u('commander'), pg_temp.u('unit'), pg_temp.u('row_a')), 'rows=0');
select pg_temp.t_check('D-25 unit A row unchanged by every denied attempt; unit B changed only by its own Komandan (D-14)',
  pg_temp.cb(pg_temp.u('unit')) = (select c from t_row_a)
  and (pg_temp.cb(pg_temp.u('unit_b'))->>'special_order') = 'Uji lintas unit'
  and (pg_temp.cb(pg_temp.u('unit_b'))->>'special_order_updated_by')::uuid = pg_temp.u('commander_b'));
select pg_temp.t_check('D-26 audit: the denied attempts wrote no audit row (only D-14, the allowed own-unit update)',
  pg_temp.audit_n() = (select n from t_audit where tag = 'before_d') + 1);

-- =====================================================================================
-- Y. Server role (service_role without JWT subject; bypasses RLS like every server write)
-- =====================================================================================
select pg_temp.t_run('Y-01 service_role updates the Perintah Khusus of unit B', 'service', null,
  format($q$update public.command_board set special_order = 'Perintah server (uji)', special_order_updated_by = %L, special_order_updated_by_name = 'Palsu'
            where unit_id = %L$q$, pg_temp.u('admin'), pg_temp.u('unit_b')), 'rows=1');
select pg_temp.t_check('Y-02 server write recorded without a person (*_by and *_by_name NULL, spoofs ignored), mode_* untouched',
  (select (c->>'special_order') = 'Perintah server (uji)' and (c->>'special_order_updated_by') is null and (c->>'special_order_updated_by_name') is null
          and (c->>'special_order_updated_at')::timestamptz = now() and (c->>'mode_updated_by')::uuid = pg_temp.u('commander_b')
     from (select pg_temp.cb(pg_temp.u('unit_b')) as c) x));
select pg_temp.t_run('Y-03 service_role cannot store an invalid mode (trigger validation still applies) -> 23514', 'service', null,
  format($q$update public.command_board set operation_mode = 'x' where unit_id = %L$q$, pg_temp.u('unit_b')), 'error', 'Pilih status', '23514');

-- =====================================================================================
-- Final state of the real unit row (would be the state after the migration if nothing else ran)
-- =====================================================================================
select pg_temp.t_check('P-01 unit A ends with OPERASI Laskar Sakti-26 (V-14); exactly two rows exist (unit A, unit B)',
  (pg_temp.cb(pg_temp.u('unit'))->>'operation_mode') = 'operasi' and (pg_temp.cb(pg_temp.u('unit'))->>'operation_name') = 'Laskar Sakti-26'
  and (select count(*) = 2 from public.command_board));

-- =====================================================================================
-- Z. The documented rollback statements (run in a subtransaction that is undone afterwards)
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
    drop table if exists public.command_board;
    drop function if exists private.guard_command_board();
    perform pg_temp.t_take('rolled_back');
    v_gone := to_regclass('public.command_board') is null
              and to_regprocedure('private.guard_command_board()') is null
              and to_regtype('public.command_board') is null
              and not exists (select 1 from pg_policy pol join pg_class c on c.oid = pol.polrelid where c.relname = 'command_board')
              and not exists (select 1 from pg_trigger t where t.tgname in ('guard_command_board', 'audit_command_board'));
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
  perform pg_temp.t_check('Z-01 rollback statements remove the table (policies, triggers, indexes), its row type and the guard function', v_gone);
  perform pg_temp.t_check('Z-02 after the rollback statements every fingerprint equals the state before the migration',
    v_diff = '' and v_fps = 7, nullif(v_diff, ''));
  perform pg_temp.t_check('Z-03 audit_logs history of command_board is kept by the rollback (no audit row deleted)',
    v_audit_after = v_audit_before and v_audit_before > 0);
  perform pg_temp.t_check('Z-04 the rollback test itself was undone (table and function exist again)',
    to_regclass('public.command_board') is not null and to_regprocedure('private.guard_command_board()') is not null);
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
