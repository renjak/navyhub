BEGIN;
-- ALNAV DMS 2.1.5 - RLS / trigger / grant tests for
--   supabase/migrations/20261130120000_v215_readiness_night_notices.sql  (readiness_reports, night_orders,
--                                                                          night_order_acks, crew_notices)
--   supabase/migrations/20261130120100_v215_resupply_reference.sql       (resupply_plans,
--                                                                          resupply_plan_items, liferafts,
--                                                                          tide_entries)
--   supabase/migrations/20261130120200_v215_sensor_readings.sql          (vessel_sensor_readings,
--                                                                          ingest_vessel_sensor)
-- Runs the three migrations inline (verbatim), creates throwaway FICTIONAL fixtures (two units, fourteen
-- accounts in auth.users/profiles, inventory items, maintenance assets/records, a test hardware token for
-- the fictional unit), simulates each account with role authenticated/anon/service_role +
-- request.jwt.claims (what PostgREST does), and returns ONE result row with the counts and failures.
-- EVERYTHING IS ROLLED BACK: the script starts with BEGIN and ends with ROLLBACK (never COMMIT).
-- Run as the project owner role (postgres), e.g. SQL editor or MCP execute_sql, as ONE batch.
-- Fixture ids use the prefix 7e572000-0000-4000-8000-; no real data is read, changed or printed.
-- The only lasting side effect is sequence advancement (audit_logs.id, vessel_gps_positions.id), which
-- ROLLBACK cannot undo.
-- Token shorthand in the test SQL (expanded by pg_temp.q before running): {A}/{B} = unit ids,
-- {a01}..{a12}/{b01}/{b02} = account ids, {x:NNNN} = fixture row ids.
-- 487 cases: S structure/grants/additive-only fingerprints, R readiness chain (draft -> diajukan ->
-- diketahui, snapshot under the submitter's RLS, lock; DELTA 30 Nov 2026: fixed divisions per department
-- with case folding and the readiness_reports_division_check constraint [R-V*, S-09], and "Tarik kembali"
-- withdraw diajukan -> draft by admin / the report department's head only, content change refused, snapshot
-- recomputed on resubmit, audit row [R-W*]), N night orders + acknowledgements, C crew notices, P resupply
-- plans + lines (Class V protection, approve lock, inventory delete still works; DELTA: withdraw diajukan ->
-- draf by the plan managers only, lines editable again [P-W*]), L liferafts, T tide entries, V sensor ingest
-- (token valid/invalid, ranges, no client writes), X cross-cutting, INFO.
-- Production verification (project unrczmuesfcelqeesrnp, everything rolled back), the same statements in
-- self-contained BEGIN..ROLLBACK parts because one MCP call cannot carry the whole script:
--   30 Nov 2026 (before the delta): A = migration 1 + R/N (149/149), B = all migrations + S/C (46/46),
--     C = migrations 2-3 + P/L/T/V (180/180).
--   30 Nov 2026 (after the delta, on the schema after the 2.1.4 production release): D1 = readiness
--     section of migration 1 + fixtures + R + S-08/S-09 (159/159), D2 = resupply section of migration 2 +
--     fixtures + P (131/131), S = all three migrations + S structure/grant/additive-only checks + INFO
--     (11/11; parts are sent without whole-line comments, so the function hashes are those of the compact
--     text: INFO-01 093db65bf55cb830591f639ebeb7ef83, INFO-02 b295afe8e341054115dbd2f8366a2d1c, identical to
--     the local run of the same part).
--     Night orders, crew notices, liferafts, tide entries and sensor ingest are unchanged by the delta
--     (their behaviour cases N/C/L/T/V last ran on production before the delta: 100 % pass).
--   Local throwaway PostgreSQL 16 mock: the whole file, 487/487.
-- Every per-function source hash matched the local run of the same statements, and a follow-up query
-- confirmed nothing persisted. Aggregate hashes sort with COLLATE "C" so they do not depend on the
-- database collation.
set local lock_timeout = '5s';
set local statement_timeout = '180s';

-- Fingerprints of every pre-existing policy, function (public/private), table ACL/RLS flag, trigger and
-- column: must be identical after the migrations (additive only).
create temp table t_before as
select
  (select md5(coalesce(string_agg(c.oid::regclass::text || ':' || pol.polname || ':' || pol.polcmd::text || ':'
            || pol.polpermissive::text || ':' || pol.polroles::text || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '')
            || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '|' order by c.oid::regclass::text, pol.polname), ''))
     from pg_policy pol join pg_class c on c.oid = pol.polrelid) as policies_fp,
  (select md5(string_agg(n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || md5(p.prosrc)
            || ':' || coalesce(p.proacl::text, '') || ':' || p.prosecdef::text || ':' || coalesce(p.proconfig::text, ''), '|'
            order by n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)))
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')) as functions_fp,
  (select md5(string_agg(c.relnamespace::regnamespace::text || '.' || c.relname || ':' || coalesce(c.relacl::text, '') || ':'
            || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '|' order by c.relnamespace::regnamespace::text, c.relname))
     from pg_class c where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind in ('r', 'v', 'm', 'p')) as tables_fp,
  (select md5(string_agg(c.oid::regclass::text || ':' || t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, '|'
            order by c.oid::regclass::text, t.tgname))
     from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal) as triggers_fp,
  (select md5(string_agg(table_schema || '.' || table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':'
            || coalesce(column_default, ''), '|' order by table_schema, table_name, ordinal_position))
     from information_schema.columns where table_schema in ('public', 'private')) as columns_fp,
  (select md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || pg_get_indexdef(i.indexrelid), '|' order by n.nspname, c.relname), ''))
     from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'private')) as indexes_fp,
  (select coalesce(p.proacl::text, '') from pg_proc p
    where p.oid = 'public.ingest_vessel_gps(text, double precision, double precision, double precision, double precision, integer, text, timestamptz, text)'::regprocedure) as gps_acl;

-- ===================================================================================== migrations (verbatim)
-- ----------------------------------------------------------------------------------- 20261130120000_v215_readiness_night_notices.sql
-- ALNAV DMS 2.1.5 - Laporan Kesiapan (readiness report chain), Perintah Malam (night orders) and
-- Pengumuman (crew notices).
-- Owner request (30 Nov 2026): roll readiness up from department to the Komandan (the commander
-- acknowledges, then the report locks, like Komandan Randu); the Komandan's night orders next to the PHST
-- in the Logbook with a read acknowledgement; a notice feed for the crew.
-- Org chart (owner decision 30 Nov 2026, "Departemen tetap 4"): the four department codes OPS, SIN, EKA, LOG
-- and a fixed list of divisions, the same list as src/app/orgDivisions.ts (change both together):
--   OPS -> Senbah, Navkom   SIN -> MPK, MB   LOG -> Minlog   EKA -> no division (department level only).
-- Only these official abbreviations are stored. A readiness report is either department level (division
-- null, "Tingkat departemen") or for one division of its own department (CHECK constraint
-- readiness_reports_division_check; the guard trigger first folds the case, e.g. 'navkom' -> 'Navkom').
-- These divisions are unrelated to the watch divisions A/B/C of the duty rotation.
-- Owner decision 30 Nov 2026: the department head (or admin) may withdraw ("Tarik kembali") a submitted
-- report while the Komandan has not acknowledged it yet.
--
-- Additive only: five new tables (readiness_reports, night_orders, night_order_acks, crew_notices),
-- two policy helper functions and six trigger functions in schema private, triggers, RLS policies and
-- grants on the new tables. No existing table, row, column, policy, function or grant is changed.
-- Not applied by agents; the main session applies it after approval.
--
-- ===================================================================================================
-- Client contract (supabase-js / PostgREST). Every new table: select needs an active profile of the
-- same unit (private.current_unit_id()). Names (*_name) and timestamps are always set by triggers;
-- values sent by the client for them are ignored. Use .insert()/.update()/.delete(), never .upsert().
-- ---------------------------------------------------------------------------------------------------
-- readiness_reports  (Laporan Kesiapan)
--   columns: id, unit_id, report_date (date, WIB; default today WIB), department_code (OPS|SIN|EKA|LOG),
--     division (text|null: null = department level; otherwise a division of THIS department -
--     OPS 'Senbah'|'Navkom', SIN 'MPK'|'MB', LOG 'Minlog', EKA none; input is case-insensitive and
--     trimmed, the stored value is the canonical spelling), personel_status, materiil_status, logistik_status
--     (each 'siap'|'siap_terbatas'|'tidak_siap', NOT NULL, no default: the client must send all three),
--     summary (text|null, <= 4000), snapshot (jsonb|null, set by trigger on submit), status
--     ('draft'|'diajukan'|'diketahui'), created_by, created_by_name, created_at, updated_at,
--     submitted_by, submitted_by_name, submitted_at, acknowledged_by, acknowledged_by_name,
--     acknowledged_at, commander_note (text|null, <= 2000).
--   one report per (unit, report_date, department_code, lower(division) or '') - i.e. one department-level
--   report plus one per division, per department and date.
--   create  : insert {unit_id, report_date, department_code, division?, personel_status, materiil_status,
--             logistik_status, summary?, created_by: auth uid}  (status must be 'draft' or omitted).
--             Allowed: admin (any department), or an active account of THAT department with role
--             officer/operator, or the department head (profiles.is_department_head, role not viewer).
--   edit    : update {report_date?, division?, *_status?, summary?} where id = ... and status 'draft'
--             (same accounts as create; unit_id, department_code, created_* are kept as they are).
--   submit  : update {status: 'diajukan'} (content changes in the same update are allowed)
--             - department head of that department (role not viewer) or admin. Sets submitted_* and the
--             snapshot (see below).
--   acknowledge ("Diketahui Komandan"): update {status: 'diketahui', commander_note?} on a 'diajukan'
--             report - Komandan (commander) or admin only; no other column may change.
--   withdraw ("Tarik kembali"): update {status: 'draft'} on a 'diajukan' report, e.g.
--             .update({ status: 'draft' }).eq('id', id).eq('unit_id', unitId).eq('status', 'diajukan').select('id')
--             - admin, or an active non-viewer department head of THAT report's department
--             (private.readiness_can_submit, the same accounts that may submit). The report returns to
--             'draft': submitted_by, submitted_by_name, submitted_at and snapshot are cleared (the snapshot
--             is computed again on the next submit), the Komandan no longer sees it as waiting.
--             Content (report_date, division, personel/materiil/logistik_status, summary, commander_note)
--             cannot change in the same update (42501 'Saat menarik kembali laporan, ...'); values sent
--             for system columns (snapshot, submitted_*, acknowledged_*, created_*, unit_id,
--             department_code) are ignored as everywhere else. Returns the row (1 row) when allowed.
--             Not allowed -> 0 rows, no error: operator/officer who is not the head, heads of other
--             departments, viewer (also a viewer flagged as head), inactive accounts, other units, and
--             any report that is no longer 'diajukan' (already acknowledged: final). Exception: the
--             Komandan (commander, neither admin nor head of that department) can see submitted reports
--             in the update policy because he acknowledges them, so his attempt reaches the trigger and is
--             refused with 42501 'Laporan kesiapan yang sudah diajukan tidak dapat dikembalikan ke draf.'
--             (RLS cannot see the target status). The audit trigger records the withdraw (UPDATE row).
--   after 'diketahui' the report is final for every role (no update, no delete, no withdraw).
--   A 'diajukan' report cannot be edited or deleted; it is either acknowledged or withdrawn.
--   delete  : drafts only, by the creator, the department head of that department or admin.
--   snapshot (jsonb, set on submit from the tables the SUBMITTER can read - the trigger runs with the
--   submitter's privileges and RLS):
--     { "taken_at": timestamptz,
--       "open_faults": int  -- maintenance_records with status reported/in_progress whose asset's
--                           -- department (else the record's department) is the report department,
--       "low_stock_total": int, -- active inventory items of the department with minimum_stock > 0 and
--                               -- stock_ready < minimum_stock
--       "low_stock": [ {"item_code","item_name","stock","min","uom"} ... up to 20, lowest
--                      stock/minimum ratio first ] }
--     Class V (munisi) items are never copied into the snapshot, because every account of the unit can
--     read the report while Class V stock is restricted (private.can_access_stock_class).
-- ---------------------------------------------------------------------------------------------------
-- night_orders  (Perintah Malam)
--   columns: id, unit_id, order_date (date, WIB; default today WIB), body (1..4000), status
--     ('draf'|'terbit'), created_by, created_by_name, created_at, updated_at, issued_at, issued_by,
--     issued_by_name. Several orders per date are allowed (addenda).
--   Komandan (commander) or admin only: insert {unit_id, order_date, body, status: 'draf'|'terbit',
--     created_by: auth uid}; update {body?, order_date?, status?} of a 'draf' (any commander/admin of
--     the unit); status 'terbit' sets issued_*. After 'terbit' the order is final for every role.
--   delete: 'draf' only, by its creator or an admin.
--   select: 'terbit' orders for every active account of the unit; 'draf' only for commander/admin.
-- night_order_acks  ("Sudah dibaca")
--   columns: id, order_id, unit_id (filled from the order), user_id, user_name, acknowledged_at.
--   insert {order_id, user_id: auth uid} by an active admin/commander/officer/operator of the unit for a
--     'terbit' order; one per (order, user); final (no update/delete). select: same unit.
-- ---------------------------------------------------------------------------------------------------
-- crew_notices  (Pengumuman)
--   columns: id, unit_id, title (1..150), body (1..2000), priority ('biasa'|'penting', default
--     'biasa'), posted_by, posted_by_name, created_at, expires_at (timestamptz|null, must be later
--     than now).
--   insert {unit_id, title, body, priority?, expires_at?, posted_by: auth uid} by admin/commander/
--     officer; delete by the poster or admin/commander; no update.
--   select: same unit; expired notices (expires_at <= now()) only for admin/commander.
-- ---------------------------------------------------------------------------------------------------
-- Rows returned: insert/update with return=representation (.select()) return the row, because every
-- written row is readable by its writer (a night-order draft is readable by commander/admin, who are the
-- only writers). An update or delete outside the policies affects 0 rows (no error).
--
-- Errors raised by the triggers (SQLSTATE / message):
--   readiness_reports
--     42501 Laporan kesiapan memerlukan akun yang sedang masuk.
--     42501 Akun Anda tidak aktif atau belum terhubung ke unit.
--     42501 Laporan kesiapan hanya dapat dibuat atas nama akun sendiri.
--     42501 Laporan kesiapan hanya dapat dibuat untuk unit Anda sendiri.
--     42501 Laporan kesiapan ini bukan milik unit Anda.
--     42501 Akun Anda tidak berwenang menyusun laporan kesiapan departemen ini.
--     42501 Akun Anda tidak berwenang mengubah laporan kesiapan departemen ini.
--     42501 Hanya Kepala Departemen atau Admin yang dapat mengajukan laporan kesiapan ke Komandan.
--     42501 Hanya Komandan atau Admin yang dapat menandai laporan Diketahui Komandan.
--     42501 Laporan yang sudah diajukan tidak dapat diubah; Komandan hanya dapat menambahkan Catatan Komandan.
--     42501 Laporan kesiapan yang sudah diajukan tidak dapat diubah.
--     42501 Laporan kesiapan yang sudah diajukan tidak dapat dikembalikan ke draf.   (withdraw by an account
--           that may not withdraw but can see the row in the update policy: the Komandan who is neither
--           admin nor head of that department)
--     42501 Saat menarik kembali laporan, isi laporan tidak dapat diubah sekaligus.
--     42501 Laporan kesiapan yang sudah diajukan tidak dapat dihapus.
--     42501 Laporan kesiapan yang sudah diketahui Komandan bersifat final dan tidak dapat diubah atau dihapus.
--     23514 Laporan kesiapan baru harus disimpan sebagai draf.
--     23514 Laporan kesiapan harus diajukan Kepala Departemen sebelum diketahui Komandan.
--     23514 Status laporan kesiapan tidak valid.
--     23514 Divisi tidak sesuai struktur organisasi departemen.
--     23514 Ringkasan laporan maksimal 4000 karakter.
--     23514 Catatan Komandan maksimal 2000 karakter.
--     23505 Laporan kesiapan departemen ini untuk tanggal dan divisi tersebut sudah ada.
--   night_orders
--     42501 Perintah Malam memerlukan akun yang sedang masuk.
--     42501 Hanya Komandan atau Admin yang dapat menulis atau menerbitkan Perintah Malam.
--     42501 Perintah Malam hanya dapat dibuat atas nama akun sendiri.
--     42501 Perintah Malam hanya dapat dibuat untuk unit Anda sendiri.
--     42501 Perintah Malam ini bukan milik unit Anda.
--     42501 Perintah Malam yang sudah terbit tidak dapat diubah atau dihapus.
--     23514 Isi Perintah Malam wajib diisi (maks. 4000 karakter).
--     23514 Status Perintah Malam tidak valid.
--   night_order_acks
--     42501 Tanda baca Perintah Malam memerlukan akun yang sedang masuk.
--     42501 Tanda baca hanya dapat dicatat atas nama akun sendiri.
--     42501 Akun Anda tidak berwenang menandai Perintah Malam.
--     42501 Tanda baca Perintah Malam bersifat final dan tidak dapat diubah atau dihapus.
--     22023 Perintah Malam tidak ditemukan pada unit ini atau belum terbit.
--     23505 Anda sudah menandai Perintah Malam ini sebagai dibaca.
--   crew_notices
--     42501 Pengumuman memerlukan akun yang sedang masuk.
--     42501 Pengumuman hanya dapat dibuat atas nama akun sendiri.
--     42501 Hanya Admin, Komandan atau Perwira yang dapat membuat pengumuman.
--     42501 Pengumuman hanya dapat dibuat untuk unit Anda sendiri.
--     42501 Pengumuman tidak dapat diubah; hapus lalu buat pengumuman baru.
--     23514 Judul pengumuman wajib diisi (maks. 150 karakter).
--     23514 Isi pengumuman wajib diisi (maks. 2000 karakter).
--     23514 Batas tayang pengumuman harus setelah waktu sekarang.
-- Other refusals: 23514 check violation (status/aspect/priority values, department_code, division), 23505 unique
--   index (concurrent duplicate), 42501 "new row violates row-level security policy", 42501
--   "permission denied for table ..." (anon; UPDATE on night_order_acks/crew_notices).
-- (PostgREST HTTP status: 42501 -> 403, or 401 without a session; 23505 -> 409; 22023/23514 -> 400.)
--
-- Rollback (only while no row of these tables must be kept):
--   drop table if exists public.night_order_acks;
--   drop table if exists public.night_orders;
--   drop table if exists public.readiness_reports;
--   drop table if exists public.crew_notices;
--   drop function if exists private.guard_readiness_report();
--   drop function if exists private.snapshot_readiness_report();
--   drop function if exists private.readiness_can_draft(text);
--   drop function if exists private.readiness_can_submit(text);
--   drop function if exists private.guard_night_order();
--   drop function if exists private.guard_night_order_ack();
--   drop function if exists private.guard_crew_notice();

-- =================================================================================== readiness_reports
create table public.readiness_reports (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id),
  report_date date not null default ((now() at time zone 'Asia/Jakarta')::date),
  department_code text not null check (department_code in ('OPS', 'SIN', 'EKA', 'LOG')),
  division text,
  personel_status text not null check (personel_status in ('siap', 'siap_terbatas', 'tidak_siap')),
  materiil_status text not null check (materiil_status in ('siap', 'siap_terbatas', 'tidak_siap')),
  logistik_status text not null check (logistik_status in ('siap', 'siap_terbatas', 'tidak_siap')),
  summary text check (summary is null or char_length(summary) <= 4000),
  snapshot jsonb,
  status text not null default 'draft' check (status in ('draft', 'diajukan', 'diketahui')),
  created_by uuid not null references public.profiles(id),
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_by uuid references public.profiles(id),
  submitted_by_name text,
  submitted_at timestamptz,
  acknowledged_by uuid references public.profiles(id),
  acknowledged_by_name text,
  acknowledged_at timestamptz,
  commander_note text check (commander_note is null or char_length(commander_note) <= 2000),
  -- fixed divisions per department (same list as src/app/orgDivisions.ts); null = department level
  constraint readiness_reports_division_check check (
    division is null
    or (department_code = 'OPS' and division in ('Senbah', 'Navkom'))
    or (department_code = 'SIN' and division in ('MPK', 'MB'))
    or (department_code = 'LOG' and division = 'Minlog')
  ),
  constraint readiness_reports_chain_check check (
    (status = 'draft' and submitted_at is null and acknowledged_at is null and commander_note is null)
    or (status = 'diajukan' and submitted_by is not null and submitted_at is not null and acknowledged_at is null
        and commander_note is null)
    or (status = 'diketahui' and submitted_by is not null and submitted_at is not null
        and acknowledged_by is not null and acknowledged_at is not null)
  )
);

comment on table public.readiness_reports is
  'Laporan Kesiapan: department readiness (personel/materiil/logistik) filed by the department, submitted '
  'by the department head, acknowledged by the Komandan (then final).';
comment on column public.readiness_reports.snapshot is
  'Set by trigger on submit from what the submitter can read: open_faults, low_stock_total, low_stock[] '
  '(max 20; Class V excluded). Cleared on withdraw, computed again on the next submit.';
comment on column public.readiness_reports.division is
  'Null = department level. Otherwise a division of the report department: OPS Senbah/Navkom, SIN MPK/MB, '
  'LOG Minlog (EKA has none). Stored in canonical spelling (the guard trigger folds the case).';

create unique index readiness_reports_unit_day_dept_division_key
  on public.readiness_reports (unit_id, report_date, department_code, coalesce(lower(division), ''));
create index readiness_reports_unit_status_idx on public.readiness_reports (unit_id, status, report_date desc);
create index readiness_reports_created_by_idx on public.readiness_reports (created_by);
create index readiness_reports_submitted_by_idx on public.readiness_reports (submitted_by);
create index readiness_reports_acknowledged_by_idx on public.readiness_reports (acknowledged_by);

-- Draft authors of department p_dept: admin, or an active account of that department with role
-- officer/operator, or its department head (role not viewer).
create or replace function private.readiness_can_draft(p_dept text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select p.unit_id is not null and (
      p.role::text = 'admin'
      or (p.department_code = p_dept
          and (p.role::text in ('officer', 'operator')
               or (p.is_department_head and p.role::text in ('commander', 'officer', 'operator'))))
    )
    from public.profiles p
    where p.id = (select auth.uid()) and p.is_active = true
  ), false)
$$;

-- Submitters ("Ajukan ke Komandan") of department p_dept, who may also withdraw a submitted report
-- ("Tarik kembali"): admin, or its department head (role not viewer).
create or replace function private.readiness_can_submit(p_dept text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select p.unit_id is not null and (
      p.role::text = 'admin'
      or (p.department_code = p_dept and p.is_department_head
          and p.role::text in ('commander', 'officer', 'operator'))
    )
    from public.profiles p
    where p.id = (select auth.uid()) and p.is_active = true
  ), false)
$$;

-- BEFORE INSERT/UPDATE/DELETE: chain flow (draft -> diajukan -> diketahui, diajukan -> draft = withdraw),
-- lock, identity, division (canonical spelling + organisation check), names and timestamps.
create or replace function private.guard_readiness_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor public.profiles;
  v_name text;
begin
  if tg_op = 'DELETE' then
    if old.status = 'diketahui' then
      raise exception 'Laporan kesiapan yang sudah diketahui Komandan bersifat final dan tidak dapat diubah atau dihapus.'
        using errcode = '42501';
    elsif old.status is distinct from 'draft' then
      raise exception 'Laporan kesiapan yang sudah diajukan tidak dapat dihapus.' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and old.status = 'diketahui' then
    raise exception 'Laporan kesiapan yang sudah diketahui Komandan bersifat final dan tidak dapat diubah atau dihapus.'
      using errcode = '42501';
  end if;

  if v_uid is null then
    raise exception 'Laporan kesiapan memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null then
    raise exception 'Akun Anda tidak aktif atau belum terhubung ke unit.' using errcode = '42501';
  end if;
  v_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');

  -- Division: trimmed, then the case is folded to the canonical spelling of the fixed list
  -- (src/app/orgDivisions.ts). Whether it belongs to the report department is checked below, once the
  -- department is known (and by the CHECK constraint readiness_reports_division_check).
  new.division := nullif(btrim(new.division), '');
  new.division := case lower(new.division)
    when 'senbah' then 'Senbah'
    when 'navkom' then 'Navkom'
    when 'mpk' then 'MPK'
    when 'mb' then 'MB'
    when 'minlog' then 'Minlog'
    else new.division
  end;
  new.summary := nullif(btrim(new.summary), '');
  if char_length(new.summary) > 4000 then
    raise exception 'Ringkasan laporan maksimal 4000 karakter.' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, v_uid);
    if new.created_by is distinct from v_uid then
      raise exception 'Laporan kesiapan hanya dapat dibuat atas nama akun sendiri.' using errcode = '42501';
    end if;
    new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
    if new.unit_id is distinct from v_actor.unit_id then
      raise exception 'Laporan kesiapan hanya dapat dibuat untuk unit Anda sendiri.' using errcode = '42501';
    end if;
    new.department_code := upper(btrim(new.department_code));
    if coalesce(new.status, 'draft') <> 'draft' then
      raise exception 'Laporan kesiapan baru harus disimpan sebagai draf.' using errcode = '23514';
    end if;
    new.status := 'draft';
    if not private.readiness_can_draft(new.department_code) then
      raise exception 'Akun Anda tidak berwenang menyusun laporan kesiapan departemen ini.' using errcode = '42501';
    end if;
    if new.division is not null and not (
         (new.department_code = 'OPS' and new.division in ('Senbah', 'Navkom'))
         or (new.department_code = 'SIN' and new.division in ('MPK', 'MB'))
         or (new.department_code = 'LOG' and new.division = 'Minlog')
       ) then
      raise exception 'Divisi tidak sesuai struktur organisasi departemen.' using errcode = '23514';
    end if;
    new.report_date := coalesce(new.report_date, (now() at time zone 'Asia/Jakarta')::date);
    if exists (
      select 1 from public.readiness_reports r
      where r.unit_id = new.unit_id and r.report_date = new.report_date
        and r.department_code = new.department_code
        and coalesce(lower(r.division), '') = coalesce(lower(new.division), '')
    ) then
      raise exception 'Laporan kesiapan departemen ini untuk tanggal dan divisi tersebut sudah ada.' using errcode = '23505';
    end if;
    new.snapshot := null;
    new.submitted_by := null; new.submitted_by_name := null; new.submitted_at := null;
    new.acknowledged_by := null; new.acknowledged_by_name := null; new.acknowledged_at := null;
    new.commander_note := null;
    new.created_by_name := v_name;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE: identity columns never change.
  new.id := old.id;
  new.unit_id := old.unit_id;
  new.department_code := old.department_code;
  new.created_by := old.created_by;
  new.created_by_name := old.created_by_name;
  new.created_at := old.created_at;
  if v_actor.unit_id is distinct from old.unit_id then
    raise exception 'Laporan kesiapan ini bukan milik unit Anda.' using errcode = '42501';
  end if;

  if old.status = 'draft' and new.status in ('draft', 'diajukan') then
    if new.status = 'draft' and not private.readiness_can_draft(old.department_code) then
      raise exception 'Akun Anda tidak berwenang mengubah laporan kesiapan departemen ini.' using errcode = '42501';
    end if;
    if new.status = 'diajukan' and not private.readiness_can_submit(old.department_code) then
      raise exception 'Hanya Kepala Departemen atau Admin yang dapat mengajukan laporan kesiapan ke Komandan.'
        using errcode = '42501';
    end if;
    if new.division is not null and not (
         (new.department_code = 'OPS' and new.division in ('Senbah', 'Navkom'))
         or (new.department_code = 'SIN' and new.division in ('MPK', 'MB'))
         or (new.department_code = 'LOG' and new.division = 'Minlog')
       ) then
      raise exception 'Divisi tidak sesuai struktur organisasi departemen.' using errcode = '23514';
    end if;
    new.report_date := coalesce(new.report_date, old.report_date);
    if (new.report_date, coalesce(lower(new.division), '')) is distinct from (old.report_date, coalesce(lower(old.division), ''))
       and exists (
         select 1 from public.readiness_reports r
         where r.unit_id = new.unit_id and r.report_date = new.report_date
           and r.department_code = new.department_code
           and coalesce(lower(r.division), '') = coalesce(lower(new.division), '')
           and r.id <> old.id
       ) then
      raise exception 'Laporan kesiapan departemen ini untuk tanggal dan divisi tersebut sudah ada.' using errcode = '23505';
    end if;
    -- the snapshot is computed by private.snapshot_readiness_report (next BEFORE trigger) on submit
    new.snapshot := null;
    new.acknowledged_by := null; new.acknowledged_by_name := null; new.acknowledged_at := null;
    new.commander_note := null;
    if new.status = 'diajukan' then
      new.submitted_by := v_uid;
      new.submitted_by_name := v_name;
      new.submitted_at := now();
    else
      new.submitted_by := null; new.submitted_by_name := null; new.submitted_at := null;
    end if;
  elsif old.status = 'diajukan' and new.status = 'diketahui' then
    if v_actor.role::text not in ('admin', 'commander') then
      raise exception 'Hanya Komandan atau Admin yang dapat menandai laporan Diketahui Komandan.' using errcode = '42501';
    end if;
    if (new.report_date, new.division, new.personel_status, new.materiil_status, new.logistik_status, new.summary,
        new.snapshot, new.submitted_by, new.submitted_by_name, new.submitted_at)
       is distinct from
       (old.report_date, old.division, old.personel_status, old.materiil_status, old.logistik_status, old.summary,
        old.snapshot, old.submitted_by, old.submitted_by_name, old.submitted_at) then
      raise exception 'Laporan yang sudah diajukan tidak dapat diubah; Komandan hanya dapat menambahkan Catatan Komandan.'
        using errcode = '42501';
    end if;
    new.commander_note := nullif(btrim(new.commander_note), '');
    if char_length(new.commander_note) > 2000 then
      raise exception 'Catatan Komandan maksimal 2000 karakter.' using errcode = '23514';
    end if;
    new.acknowledged_by := v_uid;
    new.acknowledged_by_name := v_name;
    new.acknowledged_at := now();
  elsif old.status = 'draft' and new.status = 'diketahui' then
    raise exception 'Laporan kesiapan harus diajukan Kepala Departemen sebelum diketahui Komandan.' using errcode = '23514';
  elsif old.status = 'diajukan' and new.status = 'diajukan' then
    raise exception 'Laporan kesiapan yang sudah diajukan tidak dapat diubah.' using errcode = '42501';
  elsif old.status = 'diajukan' and new.status = 'draft' then
    -- Withdraw ("Tarik kembali"): admin or the head of the report's department (the accounts that may
    -- submit), only while not acknowledged (a 'diketahui' report was refused above). The update policy
    -- already hides submitted reports from everyone else except the Komandan (who acknowledges them).
    if not private.readiness_can_submit(old.department_code) then
      raise exception 'Laporan kesiapan yang sudah diajukan tidak dapat dikembalikan ke draf.' using errcode = '42501';
    end if;
    if (new.report_date, new.division, new.personel_status, new.materiil_status, new.logistik_status, new.summary,
        nullif(btrim(new.commander_note), ''))
       is distinct from
       (old.report_date, old.division, old.personel_status, old.materiil_status, old.logistik_status, old.summary,
        old.commander_note) then
      raise exception 'Saat menarik kembali laporan, isi laporan tidak dapat diubah sekaligus.' using errcode = '42501';
    end if;
    -- back to a plain draft; the snapshot is computed again on the next submit
    new.snapshot := null;
    new.submitted_by := null; new.submitted_by_name := null; new.submitted_at := null;
    new.acknowledged_by := null; new.acknowledged_by_name := null; new.acknowledged_at := null;
    new.commander_note := null;
  else
    raise exception 'Status laporan kesiapan tidak valid.' using errcode = '23514';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- BEFORE UPDATE (fires after guard_readiness_report: trigger names sort g < s): on submit, snapshot the
-- department's open faults and low stock. SECURITY INVOKER on purpose: the queries run with the
-- submitter's privileges and RLS, so only data the submitter can read is copied. Class V is excluded
-- because the report is readable by every account of the unit.
create or replace function private.snapshot_readiness_report()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.status = 'draft' and new.status = 'diajukan' then
    new.snapshot := jsonb_build_object(
      'taken_at', now(),
      'open_faults', (
        select count(*)
        from public.maintenance_records r
        left join public.maintenance_assets a on a.id = r.asset_id
        where r.unit_id = new.unit_id
          and r.status::text in ('reported', 'in_progress')
          and coalesce(a.department_code, r.department_code) = new.department_code
      ),
      'low_stock_total', (
        select count(*)
        from public.inventory_items i
        where i.unit_id = new.unit_id and i.department_code = new.department_code and i.is_active
          and i.minimum_stock > 0 and i.stock_ready < i.minimum_stock
          and coalesce(i.supply_class, '') <> 'V'
      ),
      'low_stock', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'item_code', s.item_code, 'item_name', s.item_name, 'stock', s.stock_ready,
                 'min', s.minimum_stock, 'uom', s.unit_of_measure)
               order by s.ratio, s.item_code)
        from (
          select i.item_code, i.item_name, i.stock_ready, i.minimum_stock, i.unit_of_measure,
                 i.stock_ready / i.minimum_stock as ratio
          from public.inventory_items i
          where i.unit_id = new.unit_id and i.department_code = new.department_code and i.is_active
            and i.minimum_stock > 0 and i.stock_ready < i.minimum_stock
            and coalesce(i.supply_class, '') <> 'V'
          order by ratio, i.item_code
          limit 20
        ) s
      ), '[]'::jsonb)
    );
  end if;
  return new;
end;
$$;

revoke all on function private.readiness_can_draft(text) from public, anon;
revoke all on function private.readiness_can_submit(text) from public, anon;
revoke all on function private.guard_readiness_report() from public, anon, authenticated;
revoke all on function private.snapshot_readiness_report() from public, anon, authenticated;
grant execute on function private.readiness_can_draft(text) to authenticated, service_role;
grant execute on function private.readiness_can_submit(text) to authenticated, service_role;

create trigger guard_readiness_report
  before insert or update or delete on public.readiness_reports
  for each row execute function private.guard_readiness_report();

create trigger snapshot_readiness_report
  before update on public.readiness_reports
  for each row execute function private.snapshot_readiness_report();

create trigger audit_readiness_reports
  after insert or update or delete on public.readiness_reports
  for each row execute function private.write_audit_log();

alter table public.readiness_reports enable row level security;

create policy "unit members read readiness reports" on public.readiness_reports
  for select to authenticated
  using (unit_id = (select private.current_unit_id()));

create policy "department members create readiness drafts" on public.readiness_reports
  for insert to authenticated
  with check (
    unit_id = (select private.current_unit_id())
    and created_by = (select auth.uid())
    and status = 'draft'
    and private.readiness_can_draft(department_code)
  );

-- draft: edited/submitted by its department (trigger decides edit vs submit);
-- diajukan: acknowledged by commander/admin, or withdrawn to draft by its department head/admin
-- (readiness_can_submit; the trigger decides which transition each account may make).
create policy "readiness chain updates" on public.readiness_reports
  for update to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and (
      (status = 'draft' and private.readiness_can_draft(department_code))
      or (status = 'diajukan' and ((select private.is_unit_manager()) or private.readiness_can_submit(department_code)))
    )
  )
  with check (
    unit_id = (select private.current_unit_id())
    and (
      (status = 'draft' and private.readiness_can_draft(department_code))
      or (status = 'diajukan' and private.readiness_can_submit(department_code))
      or (status = 'diketahui' and (select private.is_unit_manager()))
    )
  );

create policy "readiness drafts deleted by creator or head" on public.readiness_reports
  for delete to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and status = 'draft'
    and (created_by = (select auth.uid()) or private.readiness_can_submit(department_code))
  );

revoke all on table public.readiness_reports from anon, authenticated;
grant select, insert, update, delete on table public.readiness_reports to authenticated;

-- ======================================================================================== night_orders
create table public.night_orders (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id),
  order_date date not null default ((now() at time zone 'Asia/Jakarta')::date),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  status text not null default 'draf' check (status in ('draf', 'terbit')),
  created_by uuid not null references public.profiles(id),
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  issued_at timestamptz,
  issued_by uuid references public.profiles(id),
  issued_by_name text,
  constraint night_orders_issue_check check (
    (status = 'draf' and issued_at is null and issued_by is null)
    or (status = 'terbit' and issued_at is not null and issued_by is not null)
  )
);

comment on table public.night_orders is
  'Perintah Malam: Komandan/Admin night orders per date (addenda allowed); final once terbit.';

create index night_orders_unit_date_idx on public.night_orders (unit_id, order_date desc, created_at desc);
create index night_orders_created_by_idx on public.night_orders (created_by);
create index night_orders_issued_by_idx on public.night_orders (issued_by);

create table public.night_order_acks (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.night_orders(id) on delete restrict,
  unit_id uuid not null references public.units(id),
  user_id uuid not null references public.profiles(id),
  user_name text,
  acknowledged_at timestamptz not null default now(),
  constraint night_order_acks_order_user_key unique (order_id, user_id)
);

comment on table public.night_order_acks is
  'Perintah Malam read acknowledgements ("Sudah dibaca"): one immutable row per order and account.';

create index night_order_acks_unit_idx on public.night_order_acks (unit_id);
create index night_order_acks_user_idx on public.night_order_acks (user_id);

-- BEFORE INSERT/UPDATE/DELETE on night_orders.
create or replace function private.guard_night_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor public.profiles;
  v_name text;
begin
  if tg_op = 'DELETE' then
    if old.status = 'terbit' then
      raise exception 'Perintah Malam yang sudah terbit tidak dapat diubah atau dihapus.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status = 'terbit' then
    raise exception 'Perintah Malam yang sudah terbit tidak dapat diubah atau dihapus.' using errcode = '42501';
  end if;

  if v_uid is null then
    raise exception 'Perintah Malam memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander') then
    raise exception 'Hanya Komandan atau Admin yang dapat menulis atau menerbitkan Perintah Malam.' using errcode = '42501';
  end if;
  v_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');

  new.body := btrim(coalesce(new.body, ''));
  if char_length(new.body) not between 1 and 4000 then
    raise exception 'Isi Perintah Malam wajib diisi (maks. 4000 karakter).' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, v_uid);
    if new.created_by is distinct from v_uid then
      raise exception 'Perintah Malam hanya dapat dibuat atas nama akun sendiri.' using errcode = '42501';
    end if;
    new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
    if new.unit_id is distinct from v_actor.unit_id then
      raise exception 'Perintah Malam hanya dapat dibuat untuk unit Anda sendiri.' using errcode = '42501';
    end if;
    new.order_date := coalesce(new.order_date, (now() at time zone 'Asia/Jakarta')::date);
    new.status := coalesce(nullif(btrim(new.status), ''), 'draf');
    new.created_by_name := v_name;
    new.created_at := now();
  else
    new.id := old.id;
    new.unit_id := old.unit_id;
    new.created_by := old.created_by;
    new.created_by_name := old.created_by_name;
    new.created_at := old.created_at;
    if v_actor.unit_id is distinct from old.unit_id then
      raise exception 'Perintah Malam ini bukan milik unit Anda.' using errcode = '42501';
    end if;
    new.order_date := coalesce(new.order_date, old.order_date);
  end if;

  if new.status = 'terbit' then
    new.issued_by := v_uid;
    new.issued_by_name := v_name;
    new.issued_at := now();
  elsif new.status = 'draf' then
    new.issued_by := null;
    new.issued_by_name := null;
    new.issued_at := null;
  else
    raise exception 'Status Perintah Malam tidak valid.' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- BEFORE INSERT/UPDATE/DELETE on night_order_acks: own account, issued order of the own unit, final.
create or replace function private.guard_night_order_ack()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor public.profiles;
  v_order public.night_orders;
begin
  if tg_op <> 'INSERT' then
    raise exception 'Tanda baca Perintah Malam bersifat final dan tidak dapat diubah atau dihapus.' using errcode = '42501';
  end if;
  if v_uid is null then
    raise exception 'Tanda baca Perintah Malam memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  new.user_id := coalesce(new.user_id, v_uid);
  if new.user_id is distinct from v_uid then
    raise exception 'Tanda baca hanya dapat dicatat atas nama akun sendiri.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander', 'officer', 'operator') then
    raise exception 'Akun Anda tidak berwenang menandai Perintah Malam.' using errcode = '42501';
  end if;
  select * into v_order
  from public.night_orders o
  where o.id = new.order_id and o.unit_id = v_actor.unit_id and o.status = 'terbit';
  if v_order.id is null or v_order.unit_id is distinct from coalesce(new.unit_id, v_order.unit_id) then
    raise exception 'Perintah Malam tidak ditemukan pada unit ini atau belum terbit.' using errcode = '22023';
  end if;
  if exists (select 1 from public.night_order_acks a where a.order_id = v_order.id and a.user_id = v_uid) then
    raise exception 'Anda sudah menandai Perintah Malam ini sebagai dibaca.' using errcode = '23505';
  end if;
  new.unit_id := v_order.unit_id;
  new.user_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');
  new.acknowledged_at := now();
  return new;
end;
$$;

revoke all on function private.guard_night_order() from public, anon, authenticated;
revoke all on function private.guard_night_order_ack() from public, anon, authenticated;

create trigger guard_night_order
  before insert or update or delete on public.night_orders
  for each row execute function private.guard_night_order();

create trigger audit_night_orders
  after insert or update or delete on public.night_orders
  for each row execute function private.write_audit_log();

create trigger guard_night_order_ack
  before insert or update or delete on public.night_order_acks
  for each row execute function private.guard_night_order_ack();

create trigger audit_night_order_acks
  after insert or update or delete on public.night_order_acks
  for each row execute function private.write_audit_log();

alter table public.night_orders enable row level security;
alter table public.night_order_acks enable row level security;

create policy "unit members read issued night orders" on public.night_orders
  for select to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and (status = 'terbit' or (select private.is_unit_manager()))
  );

create policy "commanders create night orders" on public.night_orders
  for insert to authenticated
  with check (
    unit_id = (select private.current_unit_id())
    and created_by = (select auth.uid())
    and (select private.is_unit_manager())
  );

create policy "commanders edit draft night orders" on public.night_orders
  for update to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and status = 'draf'
    and (select private.is_unit_manager())
  )
  with check (
    unit_id = (select private.current_unit_id())
    and (select private.is_unit_manager())
  );

create policy "draft night orders deleted by creator or admin" on public.night_orders
  for delete to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and status = 'draf'
    and (created_by = (select auth.uid()) or (select private.current_navyhub_role()) = 'admin')
  );

create policy "unit members read night order acks" on public.night_order_acks
  for select to authenticated
  using (unit_id = (select private.current_unit_id()));

create policy "operators acknowledge issued night orders" on public.night_order_acks
  for insert to authenticated
  with check (
    unit_id = (select private.current_unit_id())
    and user_id = (select auth.uid())
    and (select private.can_operate_unit())
    and exists (
      select 1 from public.night_orders o
      where o.id = night_order_acks.order_id
        and o.unit_id = night_order_acks.unit_id
        and o.status = 'terbit'
    )
  );

revoke all on table public.night_orders from anon, authenticated;
revoke all on table public.night_order_acks from anon, authenticated;
grant select, insert, update, delete on table public.night_orders to authenticated;
grant select, insert on table public.night_order_acks to authenticated;

-- ======================================================================================== crew_notices
create table public.crew_notices (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id),
  title text not null check (char_length(btrim(title)) between 1 and 150),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  priority text not null default 'biasa' check (priority in ('biasa', 'penting')),
  posted_by uuid not null references public.profiles(id),
  posted_by_name text,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  constraint crew_notices_expiry_check check (expires_at is null or expires_at > created_at)
);

comment on table public.crew_notices is
  'Pengumuman: crew notice feed per unit; posted by admin/commander/officer; no edits.';

create index crew_notices_unit_created_idx on public.crew_notices (unit_id, created_at desc);
create index crew_notices_posted_by_idx on public.crew_notices (posted_by);

-- BEFORE INSERT/UPDATE: poster = caller (admin/commander/officer), own unit, trims; notices never change.
create or replace function private.guard_crew_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor public.profiles;
begin
  if tg_op = 'UPDATE' then
    raise exception 'Pengumuman tidak dapat diubah; hapus lalu buat pengumuman baru.' using errcode = '42501';
  end if;
  if v_uid is null then
    raise exception 'Pengumuman memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  new.posted_by := coalesce(new.posted_by, v_uid);
  if new.posted_by is distinct from v_uid then
    raise exception 'Pengumuman hanya dapat dibuat atas nama akun sendiri.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander', 'officer') then
    raise exception 'Hanya Admin, Komandan atau Perwira yang dapat membuat pengumuman.' using errcode = '42501';
  end if;
  new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
  if new.unit_id is distinct from v_actor.unit_id then
    raise exception 'Pengumuman hanya dapat dibuat untuk unit Anda sendiri.' using errcode = '42501';
  end if;
  new.title := btrim(coalesce(new.title, ''));
  if char_length(new.title) not between 1 and 150 then
    raise exception 'Judul pengumuman wajib diisi (maks. 150 karakter).' using errcode = '23514';
  end if;
  new.body := btrim(coalesce(new.body, ''));
  if char_length(new.body) not between 1 and 2000 then
    raise exception 'Isi pengumuman wajib diisi (maks. 2000 karakter).' using errcode = '23514';
  end if;
  new.priority := coalesce(nullif(lower(btrim(new.priority)), ''), 'biasa');
  if new.expires_at is not null and new.expires_at <= now() then
    raise exception 'Batas tayang pengumuman harus setelah waktu sekarang.' using errcode = '23514';
  end if;
  new.posted_by_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');
  new.created_at := now();
  return new;
end;
$$;

revoke all on function private.guard_crew_notice() from public, anon, authenticated;

create trigger guard_crew_notice
  before insert or update on public.crew_notices
  for each row execute function private.guard_crew_notice();

create trigger audit_crew_notices
  after insert or update or delete on public.crew_notices
  for each row execute function private.write_audit_log();

alter table public.crew_notices enable row level security;

create policy "unit members read active crew notices" on public.crew_notices
  for select to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and (expires_at is null or expires_at > now() or (select private.is_unit_manager()))
  );

create policy "officers post crew notices" on public.crew_notices
  for insert to authenticated
  with check (
    unit_id = (select private.current_unit_id())
    and posted_by = (select auth.uid())
    and (select private.current_navyhub_role()) in ('admin', 'commander', 'officer')
  );

create policy "poster or managers delete crew notices" on public.crew_notices
  for delete to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and (posted_by = (select auth.uid()) or (select private.is_unit_manager()))
  );

revoke all on table public.crew_notices from anon, authenticated;
grant select, insert, delete on table public.crew_notices to authenticated;

-- ----------------------------------------------------------------------------------- 20261130120100_v215_resupply_reference.sql
-- ALNAV DMS 2.1.5 - Rencana Bekal Ulang (resupply plans) and reference lists: Rakit Penolong
-- (liferaft placement) and Pasang Surut & Arus (tide and current entries).
-- Owner request (30 Nov 2026): the department head drafts a resupply plan from the real stock and tank
-- levels, edits it and submits it to the Komandan, who approves it (then it locks); simple reference
-- lists for liferafts and tide/current tables. No built-in tide data: every row is entered by an
-- account from a named source (never fabricated).
-- Owner decision 30 Nov 2026: a submitted plan may be withdrawn ("Tarik kembali") to draft by the accounts
-- that may submit it, while the Komandan has not approved it yet.
--
-- Additive only: four new tables (resupply_plans, resupply_plan_items, liferafts, tide_entries), one
-- policy helper and four trigger functions in schema private, triggers, RLS policies and grants on the
-- new tables. No existing table, row, column, policy, function or grant is changed. Deleting an
-- inventory item keeps working exactly as before: a plan line that pointed at it keeps its copied name
-- and quantities and only loses the link (item_id ON DELETE SET NULL, allowed even on locked plans).
-- Not applied by agents; the main session applies it after approval.
--
-- ===================================================================================================
-- Client contract (supabase-js / PostgREST). select needs an active profile of the same unit. Names
-- (*_name), unit_id of plan lines, and timestamps are set by triggers. Use .insert()/.update()/
-- .delete(), never .upsert().
-- ---------------------------------------------------------------------------------------------------
-- resupply_plans  (Rencana Bekal Ulang)
--   columns: id, unit_id, department_code (OPS|SIN|EKA|LOG), plan_date (date; default today WIB),
--     title (text|null, <= 150), notes (text|null, <= 2000), status ('draf'|'diajukan'|'disetujui'),
--     created_by, created_by_name, created_at, updated_at, submitted_by, submitted_by_name,
--     submitted_at, approved_by, approved_by_name, approved_at, commander_note (text|null, <= 2000).
--   "Plan managers" of department D: admin; or an active non-viewer account that is the department head
--   of D or belongs to LOG (department_code 'LOG' manages plans of every department).
--   create : insert {unit_id, department_code, plan_date?, title?, notes?, created_by: auth uid}
--            (status must be 'draf' or omitted).
--   edit   : update {plan_date?, title?, notes?} of a 'draf' (plan managers of its department).
--   submit : update {status: 'diajukan'} - plan managers; the plan needs at least one line.
--   approve ("Disetujui Komandan"): update {status: 'disetujui', commander_note?} on a 'diajukan'
--            plan - commander or admin; no other column may change. Then plan and lines are final.
--   withdraw ("Tarik kembali"): update {status: 'draf'} on a 'diajukan' plan, e.g.
--            .update({ status: 'draf' }).eq('id', id).eq('unit_id', unitId).eq('status', 'diajukan').select('id')
--            - exactly the plan managers of its department (private.can_manage_resupply, the accounts
--            that may submit it). The plan returns to 'draf': submitted_by, submitted_by_name and
--            submitted_at are cleared and its lines are editable again (they follow the plan status).
--            Content (plan_date, title, notes, commander_note) cannot change in the same update (42501
--            'Saat menarik kembali rencana, ...'); values sent for system columns (submitted_*,
--            approved_*, created_*, unit_id, department_code) are ignored as everywhere else. Returns the
--            row (1 row) when allowed. Not allowed -> 0 rows, no error: accounts that are not plan
--            managers of that department, viewers, inactive accounts, other units, and any plan that is
--            no longer 'diajukan' (approved: final). Exception: the Komandan (commander who is not a plan
--            manager: not admin, not head of that department, not LOG) can see submitted plans in the
--            update policy because he approves them, so his attempt reaches the trigger and is refused
--            with 42501 'Rencana bekal ulang yang sudah diajukan tidak dapat dikembalikan ke draf.'
--            The audit trigger records the withdraw (UPDATE row).
--   delete : 'draf' only (its lines are deleted with it) - the creator or a plan manager.
-- resupply_plan_items  (lines)
--   columns: id, plan_id, unit_id (from the plan), item_id (inventory_items.id|null), item_name
--     (1..200), unit_of_measure (text|null, <= 50), supply_class (I|III|IV|V|VIII|IX|null; copied
--     from the inventory item when item_id is set, otherwise as sent), current_qty, minimum_qty,
--     capacity_qty (numeric >= 0 | null), requested_qty (numeric > 0), notes (<= 500), created_at,
--     updated_at.
--   insert/update/delete only while the plan is 'draf', by its plan managers. item_id must be an
--   inventory item of the unit that the caller can read. Lines of a stock class the caller cannot read
--   (private.can_access_stock_class, i.e. Class V without entitlement) are invisible to that caller,
--   exactly like inventory_items, so a plan never exposes restricted stock.
--   Quantities are what the client computed from real stock values (stock < minimum -> minimum - stock;
--   tank below 70 % -> capacity - stock) or typed by the user; the database never invents them.
-- ---------------------------------------------------------------------------------------------------
-- liferafts  (Rakit Penolong)
--   columns: id, unit_id, code (1..30, unique per unit, case-insensitive), location (1..120),
--     capacity_persons (1..200|null), raft_type (<= 60|null), last_service_date, next_service_date,
--     condition ('Baik'|'Perlu Perhatian'|'Rusak Ringan'|'Rusak Berat', default 'Baik'), notes (<= 500),
--     created_at, updated_by, updated_by_name, updated_at.
--   insert/update: admin, commander, officer; delete: admin, commander.
-- tide_entries  (Pasang Surut & Arus)
--   columns: id, unit_id, station (1..120), entry_date (date), entry_time (time|null), kind
--     ('pasang'|'surut'|'arus'), height_m (-30..30|null), current_speed_kn (0..30|null),
--     current_dir_deg (0..360|null), source_ref (1..200, the table/publication the value came from),
--     notes (<= 300), created_by, created_by_name, created_at.
--   insert {unit_id, station, entry_date, entry_time?, kind, height_m?, current_speed_kn?,
--     current_dir_deg?, source_ref, notes?, created_by: auth uid} by admin/commander/officer (an array
--   insert is fine for a pasted CSV); delete by the creator or admin/commander; no update.
-- ---------------------------------------------------------------------------------------------------
-- Rows returned: insert/update with return=representation return the row (writers can read what they
-- write). An update or delete outside the policies affects 0 rows (no error).
--
-- Errors raised by the triggers (SQLSTATE / message):
--   resupply_plans
--     42501 Rencana bekal ulang memerlukan akun yang sedang masuk.
--     42501 Akun Anda tidak aktif atau belum terhubung ke unit.
--     42501 Rencana bekal ulang hanya dapat dibuat atas nama akun sendiri.
--     42501 Rencana bekal ulang hanya dapat dibuat untuk unit Anda sendiri.
--     42501 Rencana bekal ulang ini bukan milik unit Anda.
--     42501 Akun Anda tidak berwenang menyusun rencana bekal ulang departemen ini.
--     42501 Akun Anda tidak berwenang mengubah rencana bekal ulang departemen ini.
--     42501 Hanya Komandan atau Admin yang dapat menyetujui rencana bekal ulang.
--     42501 Rencana yang sudah diajukan tidak dapat diubah; Komandan hanya dapat menambahkan catatan.
--     42501 Rencana bekal ulang yang sudah diajukan tidak dapat diubah.
--     42501 Rencana bekal ulang yang sudah diajukan tidak dapat dikembalikan ke draf.   (withdraw by an account
--           that may not withdraw but can see the row in the update policy: the Komandan who is not a
--           plan manager of that department)
--     42501 Saat menarik kembali rencana, isi rencana tidak dapat diubah sekaligus.
--     42501 Rencana bekal ulang yang sudah diajukan tidak dapat dihapus.
--     42501 Rencana bekal ulang yang sudah disetujui Komandan bersifat final dan tidak dapat diubah atau dihapus.
--     23514 Rencana bekal ulang baru harus disimpan sebagai draf.
--     23514 Rencana bekal ulang belum memiliki item.
--     23514 Rencana bekal ulang harus diajukan sebelum disetujui Komandan.
--     23514 Status rencana bekal ulang tidak valid.
--     23514 Judul rencana maksimal 150 karakter.
--     23514 Catatan rencana maksimal 2000 karakter.
--     23514 Catatan Komandan maksimal 2000 karakter.
--   resupply_plan_items
--     42501 Rencana bekal ulang memerlukan akun yang sedang masuk.
--     42501 Akun Anda tidak berwenang mengubah rencana bekal ulang departemen ini.
--     42501 Item rencana bekal ulang hanya dapat diubah selama rencana masih draf.
--     42501 Akun Anda tidak berwenang atas kelas bekal ini.
--     22023 Rencana bekal ulang tidak ditemukan.
--     22023 Barang persediaan tidak ditemukan pada unit ini.
--     23514 Nama barang wajib diisi (maks. 200 karakter).
--     23514 Satuan maksimal 50 karakter.
--     23514 Keterangan item maksimal 500 karakter.
--     23514 Jumlah yang diminta harus lebih dari 0.
--   liferafts
--     42501 Data rakit penolong memerlukan akun yang sedang masuk.
--     42501 Hanya Admin, Komandan atau Perwira yang dapat mengubah data rakit penolong.
--     42501 Data rakit penolong hanya dapat disimpan untuk unit Anda sendiri.
--     23514 Kode rakit wajib diisi (maks. 30 karakter).
--     23514 Lokasi rakit wajib diisi (maks. 120 karakter).
--     23514 Jenis rakit maksimal 60 karakter.
--     23514 Keterangan rakit maksimal 500 karakter.
--     23505 Kode rakit sudah dipakai.
--   tide_entries
--     42501 Data pasang surut memerlukan akun yang sedang masuk.
--     42501 Data pasang surut hanya dapat dicatat atas nama akun sendiri.
--     42501 Hanya Admin, Komandan atau Perwira yang dapat menambah data pasang surut.
--     42501 Data pasang surut hanya dapat disimpan untuk unit Anda sendiri.
--     42501 Data pasang surut tidak dapat diubah; hapus lalu masukkan ulang.
--     23514 Nama stasiun wajib diisi (maks. 120 karakter).
--     23514 Sumber data wajib diisi (maks. 200 karakter).
--     23514 Keterangan maksimal 300 karakter.
-- Other refusals: 23514 check violation (status/kind/condition values, numeric ranges, department code,
--   supply class), 23505 unique index, 42501 "new row violates row-level security policy", 42501
--   "permission denied for table ..." (anon; UPDATE on tide_entries).
-- (PostgREST HTTP status: 42501 -> 403, or 401 without a session; 23505 -> 409; 22023/23514 -> 400.)
--
-- Rollback (only while no row of these tables must be kept):
--   drop table if exists public.resupply_plan_items;
--   drop table if exists public.resupply_plans;
--   drop table if exists public.liferafts;
--   drop table if exists public.tide_entries;
--   drop function if exists private.guard_resupply_plan();
--   drop function if exists private.guard_resupply_plan_item();
--   drop function if exists private.can_manage_resupply(text);
--   drop function if exists private.prepare_liferaft();
--   drop function if exists private.guard_tide_entry();

-- ====================================================================================== resupply_plans
create table public.resupply_plans (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id),
  department_code text not null check (department_code in ('OPS', 'SIN', 'EKA', 'LOG')),
  plan_date date not null default ((now() at time zone 'Asia/Jakarta')::date),
  title text check (title is null or char_length(title) between 1 and 150),
  notes text check (notes is null or char_length(notes) <= 2000),
  status text not null default 'draf' check (status in ('draf', 'diajukan', 'disetujui')),
  created_by uuid not null references public.profiles(id),
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_by uuid references public.profiles(id),
  submitted_by_name text,
  submitted_at timestamptz,
  approved_by uuid references public.profiles(id),
  approved_by_name text,
  approved_at timestamptz,
  commander_note text check (commander_note is null or char_length(commander_note) <= 2000),
  constraint resupply_plans_chain_check check (
    (status = 'draf' and submitted_at is null and approved_at is null and commander_note is null)
    or (status = 'diajukan' and submitted_by is not null and submitted_at is not null and approved_at is null
        and commander_note is null)
    or (status = 'disetujui' and submitted_by is not null and submitted_at is not null
        and approved_by is not null and approved_at is not null)
  )
);

comment on table public.resupply_plans is
  'Rencana Bekal Ulang: department resupply plan drafted from real stock/tank levels, submitted by the '
  'department head or LOG, approved by the Komandan (then final).';

create index resupply_plans_unit_status_idx on public.resupply_plans (unit_id, status, plan_date desc);
create index resupply_plans_created_by_idx on public.resupply_plans (created_by);
create index resupply_plans_submitted_by_idx on public.resupply_plans (submitted_by);
create index resupply_plans_approved_by_idx on public.resupply_plans (approved_by);

create table public.resupply_plan_items (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.resupply_plans(id) on delete cascade,
  unit_id uuid not null references public.units(id),
  item_id uuid references public.inventory_items(id) on delete set null,
  item_name text not null check (char_length(btrim(item_name)) between 1 and 200),
  unit_of_measure text check (unit_of_measure is null or char_length(unit_of_measure) <= 50),
  supply_class text check (supply_class is null or supply_class in ('I', 'III', 'IV', 'V', 'VIII', 'IX')),
  current_qty numeric check (current_qty is null or current_qty >= 0),
  minimum_qty numeric check (minimum_qty is null or minimum_qty >= 0),
  capacity_qty numeric check (capacity_qty is null or capacity_qty >= 0),
  requested_qty numeric not null check (requested_qty > 0),
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.resupply_plan_items is
  'Rencana Bekal Ulang lines; editable only while the plan is draf; read restricted by stock class.';

create index resupply_plan_items_plan_idx on public.resupply_plan_items (plan_id, created_at);
create index resupply_plan_items_unit_idx on public.resupply_plan_items (unit_id);
create index resupply_plan_items_item_idx on public.resupply_plan_items (item_id);

-- Plan managers of department p_dept (create, edit, submit and withdraw its plans): admin; or an active
-- non-viewer account that is the department head of p_dept or belongs to LOG.
create or replace function private.can_manage_resupply(p_dept text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select p.unit_id is not null and (
      p.role::text = 'admin'
      or (p.role::text in ('commander', 'officer', 'operator')
          and (p.department_code = 'LOG' or (p.is_department_head and p.department_code = p_dept)))
    )
    from public.profiles p
    where p.id = (select auth.uid()) and p.is_active = true
  ), false)
$$;

-- BEFORE INSERT/UPDATE/DELETE on resupply_plans: flow (draf -> diajukan -> disetujui, diajukan -> draf =
-- withdraw), lock, identity, names, timestamps.
create or replace function private.guard_resupply_plan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor public.profiles;
  v_name text;
begin
  if tg_op = 'DELETE' then
    if old.status = 'disetujui' then
      raise exception 'Rencana bekal ulang yang sudah disetujui Komandan bersifat final dan tidak dapat diubah atau dihapus.'
        using errcode = '42501';
    elsif old.status is distinct from 'draf' then
      raise exception 'Rencana bekal ulang yang sudah diajukan tidak dapat dihapus.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status = 'disetujui' then
    raise exception 'Rencana bekal ulang yang sudah disetujui Komandan bersifat final dan tidak dapat diubah atau dihapus.'
      using errcode = '42501';
  end if;

  if v_uid is null then
    raise exception 'Rencana bekal ulang memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null then
    raise exception 'Akun Anda tidak aktif atau belum terhubung ke unit.' using errcode = '42501';
  end if;
  v_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');

  new.title := nullif(btrim(new.title), '');
  new.notes := nullif(btrim(new.notes), '');
  if char_length(new.title) > 150 then
    raise exception 'Judul rencana maksimal 150 karakter.' using errcode = '23514';
  end if;
  if char_length(new.notes) > 2000 then
    raise exception 'Catatan rencana maksimal 2000 karakter.' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, v_uid);
    if new.created_by is distinct from v_uid then
      raise exception 'Rencana bekal ulang hanya dapat dibuat atas nama akun sendiri.' using errcode = '42501';
    end if;
    new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
    if new.unit_id is distinct from v_actor.unit_id then
      raise exception 'Rencana bekal ulang hanya dapat dibuat untuk unit Anda sendiri.' using errcode = '42501';
    end if;
    new.department_code := upper(btrim(new.department_code));
    if coalesce(new.status, 'draf') <> 'draf' then
      raise exception 'Rencana bekal ulang baru harus disimpan sebagai draf.' using errcode = '23514';
    end if;
    new.status := 'draf';
    if not private.can_manage_resupply(new.department_code) then
      raise exception 'Akun Anda tidak berwenang menyusun rencana bekal ulang departemen ini.' using errcode = '42501';
    end if;
    new.plan_date := coalesce(new.plan_date, (now() at time zone 'Asia/Jakarta')::date);
    new.submitted_by := null; new.submitted_by_name := null; new.submitted_at := null;
    new.approved_by := null; new.approved_by_name := null; new.approved_at := null;
    new.commander_note := null;
    new.created_by_name := v_name;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  -- UPDATE: identity columns never change.
  new.id := old.id;
  new.unit_id := old.unit_id;
  new.department_code := old.department_code;
  new.created_by := old.created_by;
  new.created_by_name := old.created_by_name;
  new.created_at := old.created_at;
  if v_actor.unit_id is distinct from old.unit_id then
    raise exception 'Rencana bekal ulang ini bukan milik unit Anda.' using errcode = '42501';
  end if;

  if old.status = 'draf' and new.status in ('draf', 'diajukan') then
    if not private.can_manage_resupply(old.department_code) then
      raise exception 'Akun Anda tidak berwenang mengubah rencana bekal ulang departemen ini.' using errcode = '42501';
    end if;
    new.plan_date := coalesce(new.plan_date, old.plan_date);
    new.approved_by := null; new.approved_by_name := null; new.approved_at := null;
    new.commander_note := null;
    if new.status = 'diajukan' then
      if not exists (select 1 from public.resupply_plan_items i where i.plan_id = old.id) then
        raise exception 'Rencana bekal ulang belum memiliki item.' using errcode = '23514';
      end if;
      new.submitted_by := v_uid;
      new.submitted_by_name := v_name;
      new.submitted_at := now();
    else
      new.submitted_by := null; new.submitted_by_name := null; new.submitted_at := null;
    end if;
  elsif old.status = 'diajukan' and new.status = 'disetujui' then
    if v_actor.role::text not in ('admin', 'commander') then
      raise exception 'Hanya Komandan atau Admin yang dapat menyetujui rencana bekal ulang.' using errcode = '42501';
    end if;
    if (new.plan_date, new.title, new.notes, new.submitted_by, new.submitted_by_name, new.submitted_at)
       is distinct from
       (old.plan_date, old.title, old.notes, old.submitted_by, old.submitted_by_name, old.submitted_at) then
      raise exception 'Rencana yang sudah diajukan tidak dapat diubah; Komandan hanya dapat menambahkan catatan.'
        using errcode = '42501';
    end if;
    new.commander_note := nullif(btrim(new.commander_note), '');
    if char_length(new.commander_note) > 2000 then
      raise exception 'Catatan Komandan maksimal 2000 karakter.' using errcode = '23514';
    end if;
    new.approved_by := v_uid;
    new.approved_by_name := v_name;
    new.approved_at := now();
  elsif old.status = 'draf' and new.status = 'disetujui' then
    raise exception 'Rencana bekal ulang harus diajukan sebelum disetujui Komandan.' using errcode = '23514';
  elsif old.status = 'diajukan' and new.status = 'diajukan' then
    raise exception 'Rencana bekal ulang yang sudah diajukan tidak dapat diubah.' using errcode = '42501';
  elsif old.status = 'diajukan' and new.status = 'draf' then
    -- Withdraw ("Tarik kembali"): the plan managers of its department (the accounts that may submit it),
    -- only while not approved (a 'disetujui' plan was refused above). The update policy already hides
    -- submitted plans from everyone else except the Komandan (who approves them).
    if not private.can_manage_resupply(old.department_code) then
      raise exception 'Rencana bekal ulang yang sudah diajukan tidak dapat dikembalikan ke draf.' using errcode = '42501';
    end if;
    if (new.plan_date, new.title, new.notes, nullif(btrim(new.commander_note), ''))
       is distinct from
       (old.plan_date, old.title, old.notes, old.commander_note) then
      raise exception 'Saat menarik kembali rencana, isi rencana tidak dapat diubah sekaligus.' using errcode = '42501';
    end if;
    new.submitted_by := null; new.submitted_by_name := null; new.submitted_at := null;
    new.approved_by := null; new.approved_by_name := null; new.approved_at := null;
    new.commander_note := null;
  else
    raise exception 'Status rencana bekal ulang tidak valid.' using errcode = '23514';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- BEFORE INSERT/UPDATE/DELETE on resupply_plan_items: lines change only while the plan is draf, by its
-- plan managers; item link and stock class validated against what the caller can read.
create or replace function private.guard_resupply_plan_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.resupply_plans;
  v_item public.inventory_items;
begin
  -- ON DELETE SET NULL from inventory_items (or a client unlinking a draft line): only the link goes,
  -- the copied name/quantities stay. Allowed for every plan state so inventory deletes keep working.
  if tg_op = 'UPDATE' and old.item_id is not null and new.item_id is null
     and (to_jsonb(new) - 'item_id') = (to_jsonb(old) - 'item_id') then
    return new;
  end if;

  -- FOR SHARE serialises line changes with a concurrent submit/approve of the plan.
  select * into v_plan
  from public.resupply_plans p
  where p.id = case when tg_op = 'INSERT' then new.plan_id else old.plan_id end
  for share;

  if tg_op = 'DELETE' then
    if v_plan.id is null then
      return old;  -- the plan itself is being deleted (cascade; only drafts can be deleted)
    end if;
    if v_plan.status <> 'draf' then
      raise exception 'Item rencana bekal ulang hanya dapat diubah selama rencana masih draf.' using errcode = '42501';
    end if;
    return old;
  end if;

  if v_plan.id is null then
    raise exception 'Rencana bekal ulang tidak ditemukan.' using errcode = '22023';
  end if;
  if v_plan.status <> 'draf' then
    raise exception 'Item rencana bekal ulang hanya dapat diubah selama rencana masih draf.' using errcode = '42501';
  end if;
  if (select auth.uid()) is null then
    raise exception 'Rencana bekal ulang memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  if (select private.current_unit_id()) is distinct from v_plan.unit_id
     or not private.can_manage_resupply(v_plan.department_code) then
    raise exception 'Akun Anda tidak berwenang mengubah rencana bekal ulang departemen ini.' using errcode = '42501';
  end if;

  new.plan_id := v_plan.id;
  new.unit_id := v_plan.unit_id;
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.created_at := old.created_at;
  else
    new.created_at := now();
  end if;

  new.item_name := btrim(coalesce(new.item_name, ''));
  if char_length(new.item_name) not between 1 and 200 then
    raise exception 'Nama barang wajib diisi (maks. 200 karakter).' using errcode = '23514';
  end if;
  new.unit_of_measure := nullif(btrim(new.unit_of_measure), '');
  if char_length(new.unit_of_measure) > 50 then
    raise exception 'Satuan maksimal 50 karakter.' using errcode = '23514';
  end if;
  new.notes := nullif(btrim(new.notes), '');
  if char_length(new.notes) > 500 then
    raise exception 'Keterangan item maksimal 500 karakter.' using errcode = '23514';
  end if;
  if new.requested_qty is null or not (new.requested_qty > 0) then
    raise exception 'Jumlah yang diminta harus lebih dari 0.' using errcode = '23514';
  end if;

  new.supply_class := nullif(upper(btrim(new.supply_class)), '');
  if new.item_id is not null then
    select * into v_item
    from public.inventory_items i
    where i.id = new.item_id and i.unit_id = v_plan.unit_id
      and private.can_access_stock_class(i.supply_class);
    if v_item.id is null then
      raise exception 'Barang persediaan tidak ditemukan pada unit ini.' using errcode = '22023';
    end if;
    new.supply_class := v_item.supply_class;
  end if;
  if not private.can_access_stock_class(new.supply_class) then
    raise exception 'Akun Anda tidak berwenang atas kelas bekal ini.' using errcode = '42501';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.can_manage_resupply(text) from public, anon;
revoke all on function private.guard_resupply_plan() from public, anon, authenticated;
revoke all on function private.guard_resupply_plan_item() from public, anon, authenticated;
grant execute on function private.can_manage_resupply(text) to authenticated, service_role;

create trigger guard_resupply_plan
  before insert or update or delete on public.resupply_plans
  for each row execute function private.guard_resupply_plan();

create trigger audit_resupply_plans
  after insert or update or delete on public.resupply_plans
  for each row execute function private.write_audit_log();

create trigger guard_resupply_plan_item
  before insert or update or delete on public.resupply_plan_items
  for each row execute function private.guard_resupply_plan_item();

create trigger audit_resupply_plan_items
  after insert or update or delete on public.resupply_plan_items
  for each row execute function private.write_audit_log();

alter table public.resupply_plans enable row level security;
alter table public.resupply_plan_items enable row level security;

create policy "unit members read resupply plans" on public.resupply_plans
  for select to authenticated
  using (unit_id = (select private.current_unit_id()));

create policy "plan managers create resupply drafts" on public.resupply_plans
  for insert to authenticated
  with check (
    unit_id = (select private.current_unit_id())
    and created_by = (select auth.uid())
    and status = 'draf'
    and private.can_manage_resupply(department_code)
  );

-- draf: edited/submitted by plan managers; diajukan: approved by commander/admin, or withdrawn to draf by
-- its plan managers (the trigger decides which transition each account may make).
create policy "resupply chain updates" on public.resupply_plans
  for update to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and (
      (status = 'draf' and private.can_manage_resupply(department_code))
      or (status = 'diajukan' and ((select private.is_unit_manager()) or private.can_manage_resupply(department_code)))
    )
  )
  with check (
    unit_id = (select private.current_unit_id())
    and (
      (status in ('draf', 'diajukan') and private.can_manage_resupply(department_code))
      or (status = 'disetujui' and (select private.is_unit_manager()))
    )
  );

create policy "resupply drafts deleted by creator or plan managers" on public.resupply_plans
  for delete to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and status = 'draf'
    and (created_by = (select auth.uid()) or private.can_manage_resupply(department_code))
  );

create policy "unit members read resupply lines by stock class" on public.resupply_plan_items
  for select to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and private.can_access_stock_class(supply_class)
  );

create policy "plan managers add lines to draft plans" on public.resupply_plan_items
  for insert to authenticated
  with check (
    unit_id = (select private.current_unit_id())
    and private.can_access_stock_class(supply_class)
    and exists (
      select 1 from public.resupply_plans p
      where p.id = resupply_plan_items.plan_id
        and p.unit_id = resupply_plan_items.unit_id
        and p.status = 'draf'
        and private.can_manage_resupply(p.department_code)
    )
  );

create policy "plan managers edit lines of draft plans" on public.resupply_plan_items
  for update to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and private.can_access_stock_class(supply_class)
    and exists (
      select 1 from public.resupply_plans p
      where p.id = resupply_plan_items.plan_id
        and p.unit_id = resupply_plan_items.unit_id
        and p.status = 'draf'
        and private.can_manage_resupply(p.department_code)
    )
  )
  with check (
    unit_id = (select private.current_unit_id())
    and private.can_access_stock_class(supply_class)
    and exists (
      select 1 from public.resupply_plans p
      where p.id = resupply_plan_items.plan_id
        and p.unit_id = resupply_plan_items.unit_id
        and p.status = 'draf'
        and private.can_manage_resupply(p.department_code)
    )
  );

create policy "plan managers delete lines of draft plans" on public.resupply_plan_items
  for delete to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and private.can_access_stock_class(supply_class)
    and exists (
      select 1 from public.resupply_plans p
      where p.id = resupply_plan_items.plan_id
        and p.unit_id = resupply_plan_items.unit_id
        and p.status = 'draf'
        and private.can_manage_resupply(p.department_code)
    )
  );

revoke all on table public.resupply_plans from anon, authenticated;
revoke all on table public.resupply_plan_items from anon, authenticated;
grant select, insert, update, delete on table public.resupply_plans to authenticated;
grant select, insert, update, delete on table public.resupply_plan_items to authenticated;

-- =========================================================================================== liferafts
create table public.liferafts (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id),
  code text not null check (char_length(btrim(code)) between 1 and 30),
  location text not null check (char_length(btrim(location)) between 1 and 120),
  capacity_persons integer check (capacity_persons is null or capacity_persons between 1 and 200),
  raft_type text check (raft_type is null or char_length(raft_type) <= 60),
  last_service_date date,
  next_service_date date,
  condition text not null default 'Baik'
    check (condition in ('Baik', 'Perlu Perhatian', 'Rusak Ringan', 'Rusak Berat')),
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id),
  updated_by_name text,
  updated_at timestamptz not null default now()
);

comment on table public.liferafts is 'Rakit Penolong: liferaft placement, capacity, service dates and condition.';

create unique index liferafts_unit_code_key on public.liferafts (unit_id, upper(code));
create index liferafts_updated_by_idx on public.liferafts (updated_by);

-- BEFORE INSERT/UPDATE: admin/commander/officer of the own unit; trims; updated_by/at.
create or replace function private.prepare_liferaft()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor public.profiles;
begin
  if v_uid is null then
    raise exception 'Data rakit penolong memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander', 'officer') then
    raise exception 'Hanya Admin, Komandan atau Perwira yang dapat mengubah data rakit penolong.' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
    new.created_at := now();
  else
    new.id := old.id;
    new.unit_id := old.unit_id;
    new.created_at := old.created_at;
  end if;
  if new.unit_id is distinct from v_actor.unit_id then
    raise exception 'Data rakit penolong hanya dapat disimpan untuk unit Anda sendiri.' using errcode = '42501';
  end if;
  new.code := btrim(coalesce(new.code, ''));
  if char_length(new.code) not between 1 and 30 then
    raise exception 'Kode rakit wajib diisi (maks. 30 karakter).' using errcode = '23514';
  end if;
  new.location := btrim(coalesce(new.location, ''));
  if char_length(new.location) not between 1 and 120 then
    raise exception 'Lokasi rakit wajib diisi (maks. 120 karakter).' using errcode = '23514';
  end if;
  new.raft_type := nullif(btrim(new.raft_type), '');
  if char_length(new.raft_type) > 60 then
    raise exception 'Jenis rakit maksimal 60 karakter.' using errcode = '23514';
  end if;
  new.notes := nullif(btrim(new.notes), '');
  if char_length(new.notes) > 500 then
    raise exception 'Keterangan rakit maksimal 500 karakter.' using errcode = '23514';
  end if;
  new.condition := coalesce(nullif(btrim(new.condition), ''), 'Baik');
  if exists (
    select 1 from public.liferafts l
    where l.unit_id = new.unit_id and upper(l.code) = upper(new.code) and l.id <> new.id
  ) then
    raise exception 'Kode rakit sudah dipakai.' using errcode = '23505';
  end if;
  new.updated_by := v_uid;
  new.updated_by_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.prepare_liferaft() from public, anon, authenticated;

create trigger prepare_liferaft
  before insert or update on public.liferafts
  for each row execute function private.prepare_liferaft();

create trigger audit_liferafts
  after insert or update or delete on public.liferafts
  for each row execute function private.write_audit_log();

alter table public.liferafts enable row level security;

create policy "unit members read liferafts" on public.liferafts
  for select to authenticated
  using (unit_id = (select private.current_unit_id()));

create policy "officers add liferafts" on public.liferafts
  for insert to authenticated
  with check (
    unit_id = (select private.current_unit_id())
    and (select private.current_navyhub_role()) in ('admin', 'commander', 'officer')
  );

create policy "officers update liferafts" on public.liferafts
  for update to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and (select private.current_navyhub_role()) in ('admin', 'commander', 'officer')
  )
  with check (
    unit_id = (select private.current_unit_id())
    and (select private.current_navyhub_role()) in ('admin', 'commander', 'officer')
  );

create policy "managers delete liferafts" on public.liferafts
  for delete to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and (select private.is_unit_manager())
  );

revoke all on table public.liferafts from anon, authenticated;
grant select, insert, update, delete on table public.liferafts to authenticated;

-- ======================================================================================== tide_entries
create table public.tide_entries (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id),
  station text not null check (char_length(btrim(station)) between 1 and 120),
  entry_date date not null,
  entry_time time,
  kind text not null check (kind in ('pasang', 'surut', 'arus')),
  height_m numeric check (height_m is null or height_m between -30 and 30),
  current_speed_kn numeric check (current_speed_kn is null or current_speed_kn between 0 and 30),
  current_dir_deg numeric check (current_dir_deg is null or current_dir_deg between 0 and 360),
  source_ref text not null check (char_length(btrim(source_ref)) between 1 and 200),
  notes text check (notes is null or char_length(notes) <= 300),
  created_by uuid not null references public.profiles(id),
  created_by_name text,
  created_at timestamptz not null default now()
);

comment on table public.tide_entries is
  'Pasang Surut & Arus: tide/current values entered from a named source (source_ref); no built-in data.';

create index tide_entries_unit_date_idx on public.tide_entries (unit_id, entry_date, entry_time);
create index tide_entries_created_by_idx on public.tide_entries (created_by);

-- BEFORE INSERT/UPDATE: creator = caller (admin/commander/officer), own unit, trims; rows never change.
create or replace function private.guard_tide_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor public.profiles;
begin
  if tg_op = 'UPDATE' then
    raise exception 'Data pasang surut tidak dapat diubah; hapus lalu masukkan ulang.' using errcode = '42501';
  end if;
  if v_uid is null then
    raise exception 'Data pasang surut memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;
  new.created_by := coalesce(new.created_by, v_uid);
  if new.created_by is distinct from v_uid then
    raise exception 'Data pasang surut hanya dapat dicatat atas nama akun sendiri.' using errcode = '42501';
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander', 'officer') then
    raise exception 'Hanya Admin, Komandan atau Perwira yang dapat menambah data pasang surut.' using errcode = '42501';
  end if;
  new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
  if new.unit_id is distinct from v_actor.unit_id then
    raise exception 'Data pasang surut hanya dapat disimpan untuk unit Anda sendiri.' using errcode = '42501';
  end if;
  new.station := btrim(coalesce(new.station, ''));
  if char_length(new.station) not between 1 and 120 then
    raise exception 'Nama stasiun wajib diisi (maks. 120 karakter).' using errcode = '23514';
  end if;
  new.source_ref := btrim(coalesce(new.source_ref, ''));
  if char_length(new.source_ref) not between 1 and 200 then
    raise exception 'Sumber data wajib diisi (maks. 200 karakter).' using errcode = '23514';
  end if;
  new.notes := nullif(btrim(new.notes), '');
  if char_length(new.notes) > 300 then
    raise exception 'Keterangan maksimal 300 karakter.' using errcode = '23514';
  end if;
  new.kind := lower(btrim(new.kind));
  new.created_by_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');
  new.created_at := now();
  return new;
end;
$$;

revoke all on function private.guard_tide_entry() from public, anon, authenticated;

create trigger guard_tide_entry
  before insert or update on public.tide_entries
  for each row execute function private.guard_tide_entry();

create trigger audit_tide_entries
  after insert or update or delete on public.tide_entries
  for each row execute function private.write_audit_log();

alter table public.tide_entries enable row level security;

create policy "unit members read tide entries" on public.tide_entries
  for select to authenticated
  using (unit_id = (select private.current_unit_id()));

create policy "officers add tide entries" on public.tide_entries
  for insert to authenticated
  with check (
    unit_id = (select private.current_unit_id())
    and created_by = (select auth.uid())
    and (select private.current_navyhub_role()) in ('admin', 'commander', 'officer')
  );

create policy "creator or managers delete tide entries" on public.tide_entries
  for delete to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and (created_by = (select auth.uid()) or (select private.is_unit_manager()))
  );

revoke all on table public.tide_entries from anon, authenticated;
grant select, insert, delete on table public.tide_entries to authenticated;

-- ----------------------------------------------------------------------------------- 20261130120200_v215_sensor_readings.sql
-- ALNAV DMS 2.1.5 - Onboard sensor readings: true heading from the gyro repeater (NMEA HDT), depth from
-- the echo sounder (DPT/DBT) and weather/wind (MDA/MWV), delivered by the onboard bridge through the
-- existing hardware ingest path (/api/gps with the onboard hardware token).
-- Rules (CLAUDE.md): COG is never heading - heading_true_deg comes ONLY from a gyro/AHRS source; demo
-- simulation is never written here (no client can insert; only the server-side ingest function with
-- the hardware token can).
--
-- Additive only: one new table, one new SECURITY DEFINER function public.ingest_vessel_sensor, one
-- immutability trigger function, one select policy. public.ingest_vessel_gps,
-- private.vessel_gps_ingest_config and public.vessel_gps_positions are NOT changed; the new function
-- validates the same hardware token in exactly the same way (SHA-256 hex digest looked up in
-- private.vessel_gps_ingest_config) and is executable only by the role ingest_vessel_gps is granted to
-- (service_role, used by /api/gps on the server). Not applied by agents.
--
-- ===================================================================================================
-- Contract
--   Server (service_role key, never in the browser):
--     rpc('ingest_vessel_sensor', { p_token, p_reading_at, p_source, p_heading, p_depth, p_air_temp,
--          p_humidity, p_pressure, p_wind_speed, p_wind_dir, p_raw })
--       p_token      text         hardware ingest token (same as ingest_vessel_gps)
--       p_reading_at timestamptz  null = now(); more than 5 minutes in the future is refused
--       p_source     text         'gyro' | 'echo_sounder' | 'weather_station' | 'onboard_sensor'
--                                 (null/'' = 'onboard_sensor'; case-insensitive)
--       p_heading    numeric      true heading, 0 <= x < 360   (HDT only; never HDG/HDM, never COG)
--       p_depth      numeric      metres, 0..12000
--       p_air_temp   numeric      deg C, -50..70
--       p_humidity   numeric      %, 0..100
--       p_pressure   numeric      hPa, 800..1100
--       p_wind_speed numeric      knots, 0..200
--       p_wind_dir   numeric      degrees, 0..360
--       p_raw        text         raw sentence, trimmed and cut to 200 characters
--     At least one measurement must be present. One call stores one row.
--     Returns jsonb {"ok": true, "reading_id": <bigint>, "unit_id": <uuid>, "source": <text>}.
--     Errors (SQLSTATE / message, English like ingest_vessel_gps):
--       42501 Invalid sensor ingest credential
--       22023 Invalid sensor source | Invalid sensor reading time | Invalid sensor heading |
--             Invalid sensor depth | Invalid sensor air temperature | Invalid sensor humidity |
--             Invalid sensor pressure | Invalid sensor wind speed | Invalid sensor wind direction |
--             Sensor reading has no measurement
--       42501 permission denied for function ingest_vessel_sensor (anon / authenticated)
--   Clients (authenticated): select vessel_sensor_readings of the own unit (active profile), e.g. the
--     latest gyro heading: .select('heading_true_deg,reading_at,source').not('heading_true_deg','is',null)
--     .order('reading_at',{ascending:false}).limit(1); freshness (gyro <= 120 s, depth/weather <= 10 min)
--     is decided by the client. No insert/update/delete for clients.
--   columns: id (bigint), unit_id, reading_at, received_at, source, heading_true_deg, depth_m,
--     air_temp_c, humidity_pct, pressure_hpa, wind_speed_kn, wind_dir_deg, raw_sentence.
--   Rows are immutable (UPDATE refused for every role: "Data sensor tidak dapat diubah.").
--
-- Rollback (only while no sensor reading must be kept):
--   drop function if exists public.ingest_vessel_sensor(text, timestamptz, text, numeric, numeric, numeric,
--     numeric, numeric, numeric, numeric, text);
--   drop table if exists public.vessel_sensor_readings;
--   drop function if exists private.block_vessel_sensor_reading_update();

create table public.vessel_sensor_readings (
  id bigint generated always as identity primary key,
  unit_id uuid not null references public.units(id),
  reading_at timestamptz not null,
  received_at timestamptz not null default now(),
  source text not null check (source in ('gyro', 'echo_sounder', 'weather_station', 'onboard_sensor')),
  heading_true_deg numeric check (heading_true_deg is null or (heading_true_deg >= 0 and heading_true_deg < 360)),
  depth_m numeric check (depth_m is null or (depth_m >= 0 and depth_m <= 12000)),
  air_temp_c numeric check (air_temp_c is null or (air_temp_c >= -50 and air_temp_c <= 70)),
  humidity_pct numeric check (humidity_pct is null or (humidity_pct >= 0 and humidity_pct <= 100)),
  pressure_hpa numeric check (pressure_hpa is null or (pressure_hpa >= 800 and pressure_hpa <= 1100)),
  wind_speed_kn numeric check (wind_speed_kn is null or (wind_speed_kn >= 0 and wind_speed_kn <= 200)),
  wind_dir_deg numeric check (wind_dir_deg is null or (wind_dir_deg >= 0 and wind_dir_deg <= 360)),
  raw_sentence text check (raw_sentence is null or char_length(raw_sentence) <= 200),
  constraint vessel_sensor_readings_measurement_check check (
    num_nonnulls(heading_true_deg, depth_m, air_temp_c, humidity_pct, pressure_hpa, wind_speed_kn, wind_dir_deg) > 0
  )
);

comment on table public.vessel_sensor_readings is
  'Onboard sensor telemetry (gyro true heading, echo-sounder depth, weather/wind). Written only by '
  'public.ingest_vessel_sensor with the hardware token; never simulated data.';
comment on column public.vessel_sensor_readings.heading_true_deg is
  'True heading from a gyro/AHRS (NMEA HDT). Never derived from GPS COG; magnetic HDG/HDM not accepted.';

create index vessel_sensor_readings_unit_time_idx on public.vessel_sensor_readings (unit_id, reading_at desc);
create index vessel_sensor_readings_unit_source_time_idx
  on public.vessel_sensor_readings (unit_id, source, reading_at desc);

-- Readings never change (every role; deleting old telemetry stays possible for the database owner).
create or replace function private.block_vessel_sensor_reading_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Data sensor tidak dapat diubah.' using errcode = '42501';
end;
$$;

revoke all on function private.block_vessel_sensor_reading_update() from public, anon, authenticated;

create trigger block_vessel_sensor_reading_update
  before update on public.vessel_sensor_readings
  for each row execute function private.block_vessel_sensor_reading_update();

alter table public.vessel_sensor_readings enable row level security;

create policy "unit members read vessel sensor readings" on public.vessel_sensor_readings
  for select to authenticated
  using (unit_id = (select private.current_unit_id()));

revoke all on table public.vessel_sensor_readings from anon, authenticated;
grant select on table public.vessel_sensor_readings to authenticated;

-- Hardware ingest. Token check identical to public.ingest_vessel_gps.
create or replace function public.ingest_vessel_sensor(
  p_token text,
  p_reading_at timestamptz,
  p_source text,
  p_heading numeric,
  p_depth numeric,
  p_air_temp numeric,
  p_humidity numeric,
  p_pressure numeric,
  p_wind_speed numeric,
  p_wind_dir numeric,
  p_raw text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_unit uuid;
  v_source text;
  v_reading_at timestamptz;
  inserted_id bigint;
begin
  select c.unit_id into target_unit
  from private.vessel_gps_ingest_config c
  where c.ingest_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');

  if target_unit is null then
    raise exception 'Invalid sensor ingest credential' using errcode = '42501';
  end if;

  v_source := coalesce(nullif(lower(btrim(p_source)), ''), 'onboard_sensor');
  if v_source not in ('gyro', 'echo_sounder', 'weather_station', 'onboard_sensor') then
    raise exception 'Invalid sensor source' using errcode = '22023';
  end if;
  v_reading_at := coalesce(p_reading_at, now());
  if v_reading_at > now() + interval '5 minutes' then
    raise exception 'Invalid sensor reading time' using errcode = '22023';
  end if;
  if p_heading is not null and not (p_heading >= 0 and p_heading < 360) then
    raise exception 'Invalid sensor heading' using errcode = '22023';
  end if;
  if p_depth is not null and not (p_depth >= 0 and p_depth <= 12000) then
    raise exception 'Invalid sensor depth' using errcode = '22023';
  end if;
  if p_air_temp is not null and not (p_air_temp >= -50 and p_air_temp <= 70) then
    raise exception 'Invalid sensor air temperature' using errcode = '22023';
  end if;
  if p_humidity is not null and not (p_humidity >= 0 and p_humidity <= 100) then
    raise exception 'Invalid sensor humidity' using errcode = '22023';
  end if;
  if p_pressure is not null and not (p_pressure >= 800 and p_pressure <= 1100) then
    raise exception 'Invalid sensor pressure' using errcode = '22023';
  end if;
  if p_wind_speed is not null and not (p_wind_speed >= 0 and p_wind_speed <= 200) then
    raise exception 'Invalid sensor wind speed' using errcode = '22023';
  end if;
  if p_wind_dir is not null and not (p_wind_dir >= 0 and p_wind_dir <= 360) then
    raise exception 'Invalid sensor wind direction' using errcode = '22023';
  end if;
  if num_nonnulls(p_heading, p_depth, p_air_temp, p_humidity, p_pressure, p_wind_speed, p_wind_dir) = 0 then
    raise exception 'Sensor reading has no measurement' using errcode = '22023';
  end if;

  insert into public.vessel_sensor_readings
    (unit_id, reading_at, received_at, source, heading_true_deg, depth_m, air_temp_c, humidity_pct,
     pressure_hpa, wind_speed_kn, wind_dir_deg, raw_sentence)
  values
    (target_unit, v_reading_at, now(), v_source, p_heading, p_depth, p_air_temp, p_humidity,
     p_pressure, p_wind_speed, p_wind_dir, nullif(left(btrim(p_raw), 200), ''))
  returning id into inserted_id;

  return jsonb_build_object('ok', true, 'reading_id', inserted_id, 'unit_id', target_unit, 'source', v_source);
end;
$$;

revoke all on function public.ingest_vessel_sensor(text, timestamptz, text, numeric, numeric, numeric, numeric,
  numeric, numeric, numeric, text) from public, anon, authenticated;
grant execute on function public.ingest_vessel_sensor(text, timestamptz, text, numeric, numeric, numeric, numeric,
  numeric, numeric, numeric, text) to service_role;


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
-- S. Structure (as owner, right after the migrations)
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

select pg_temp.t_check('S-07 pre-existing policies, functions, tables/ACLs, triggers, columns and indexes are unchanged (additive only)',
  (select md5(coalesce(string_agg(c.oid::regclass::text || ':' || pol.polname || ':' || pol.polcmd::text || ':'
            || pol.polpermissive::text || ':' || pol.polroles::text || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '')
            || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '|' order by c.oid::regclass::text, pol.polname), ''))
     from pg_policy pol join pg_class c on c.oid = pol.polrelid
    where not (c.relnamespace = 'public'::regnamespace and c.relname in (select relname from t_new))) = (select policies_fp from t_before)
  and (select md5(string_agg(n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || md5(p.prosrc)
            || ':' || coalesce(p.proacl::text, '') || ':' || p.prosecdef::text || ':' || coalesce(p.proconfig::text, ''), '|'
            order by n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)))
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.oid not in (select sig::regprocedure from t_newfn)) = (select functions_fp from t_before)
  and (select md5(string_agg(c.relnamespace::regnamespace::text || '.' || c.relname || ':' || coalesce(c.relacl::text, '') || ':'
            || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text, '|' order by c.relnamespace::regnamespace::text, c.relname))
     from pg_class c where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace) and c.relkind in ('r', 'v', 'm', 'p')
      and not (c.relnamespace = 'public'::regnamespace and c.relname in (select relname from t_new))) = (select tables_fp from t_before)
  and (select md5(string_agg(c.oid::regclass::text || ':' || t.tgname || ':' || pg_get_triggerdef(t.oid) || ':' || t.tgenabled::text, '|'
            order by c.oid::regclass::text, t.tgname))
     from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal
      and not (c.relnamespace = 'public'::regnamespace and c.relname in (select relname from t_new))) = (select triggers_fp from t_before)
  and (select md5(string_agg(table_schema || '.' || table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':'
            || coalesce(column_default, ''), '|' order by table_schema, table_name, ordinal_position))
     from information_schema.columns where table_schema in ('public', 'private')
      and not (table_schema = 'public' and table_name in (select relname from t_new))) = (select columns_fp from t_before)
  and (select md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || pg_get_indexdef(i.indexrelid), '|' order by n.nspname, c.relname), ''))
     from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace join pg_class tc on tc.oid = i.indrelid
    where n.nspname in ('public', 'private')
      and not (tc.relnamespace = 'public'::regnamespace and tc.relname in (select relname from t_new))) = (select indexes_fp from t_before)
  and (select coalesce(p.proacl::text, '') from pg_proc p
        where p.oid = 'public.ingest_vessel_gps(text, double precision, double precision, double precision, double precision, integer, text, timestamptz, text)'::regprocedure)
      = (select gps_acl from t_before));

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
                             'prepare_liferaft', 'guard_tide_entry', 'block_vessel_sensor_reading_update', 'ingest_vessel_sensor')) as fn_md5_raw_ws
from pg_temp.t_results;

ROLLBACK;
