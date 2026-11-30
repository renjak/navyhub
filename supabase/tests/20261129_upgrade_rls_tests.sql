BEGIN;
-- ALNAV DMS upgrade round (29 Nov 2026) - RLS / trigger / RPC tests for
--   supabase/migrations/20261129150000_phst_commander_reviews.sql   (P1 Komandan Randu)
--   supabase/migrations/20261129150100_report_maintenance_fault.sql (P11 fault report raises asset condition)
-- Runs the two migrations, creates throwaway fixtures (two fictional units, eight fictional accounts in
-- auth.users/profiles, PHST orders, checklist items, assets), simulates each role with
-- role authenticated/anon + request.jwt.claims, and returns one PASS/FAIL row per case.
-- EVERYTHING IS ROLLED BACK: the script starts with BEGIN and ends with ROLLBACK (never COMMIT).
-- Run as the project owner role (postgres), e.g. via the SQL editor or MCP execute_sql, as ONE statement batch.
-- Fixture ids use the prefix 7e570000-0000-4000-8000-; no real data is read or printed.
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- ===================================================================================== migration 1
-- Komandan Randu (owner decision P1, 29 Nov 2026): the Commander (or Admin) confirms a day's PHST
-- logbook once every Section C item has been marked. One review per daily order, immutable (no
-- undo, no edit), optional "Catatan Komandan" (max 2000 characters). After the review the day's
-- Section C checklist is locked for everyone (trigger on phst_checklist_items).
--
-- "All items marked" = the order has at least one phst_checklist_items row and none with
-- result = 'pending' (legacy 'issue' counts as marked = Tidak Terlaksana).
--
-- Additive only: one new table, four trigger functions in schema private, four triggers, two RLS
-- policies. No existing row, column, policy or function is changed. Existing PHST rows untouched.
--
-- Client contract (PostgREST):
--   insert  phst_commander_reviews {unit_id, daily_order_id, reviewed_by: auth uid, commander_note?}
--           (use .insert(), not .upsert(); duty_date, reviewed_at, reviewed_by_name are set by trigger)
--   select  phst_commander_reviews (same unit, active profile)
--   No UPDATE / DELETE privilege or policy for clients.
--
-- Errors raised (code / message):
--   42501  Komandan Randu memerlukan akun yang sedang masuk.
--   42501  Komandan Randu hanya dapat dicatat atas nama akun sendiri.
--   42501  Hanya Komandan atau Admin yang dapat melakukan Komandan Randu.
--   22023  Logbook PHST tidak ditemukan pada unit ini.
--   23505  Logbook tanggal ini sudah di-Randu Komandan.
--   23514  Ceklis belum lengkap: masih ada item yang belum ditandai.
--   23514  Catatan Komandan maksimal 2000 karakter.
--   42501  Komandan Randu bersifat final dan tidak dapat diubah atau dihapus.
--   P0001  Logbook tanggal ini sudah di-Randu Komandan; ceklis tidak dapat diubah.   (phst_checklist_items)
-- (PostgREST HTTP status: 42501 -> 403, or 401 without a session; 23505 -> 409; 22023/23514/P0001 -> 400.)
--
-- Note: a PHST re-import (upsert of Section C rows) for a date that has already been reviewed is
-- refused by the checklist lock as well; the import UI should skip or report such dates.
--
-- Rollback (only while no review must be kept):
--   drop trigger if exists guard_phst_checklist_items_after_review on public.phst_checklist_items;
--   drop table if exists public.phst_commander_reviews;
--   drop function if exists private.guard_phst_checklist_items_after_review();
--   drop function if exists private.prepare_phst_commander_review();
--   drop function if exists private.block_phst_commander_review_changes();

create table public.phst_commander_reviews (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id),
  daily_order_id uuid not null unique references public.phst_daily_orders(id) on delete restrict,
  duty_date date not null,
  reviewed_by uuid not null references public.profiles(id),
  reviewed_by_name text,
  reviewed_at timestamptz not null default now(),
  commander_note text check (commander_note is null or char_length(commander_note) <= 2000),
  created_at timestamptz not null default now()
);

comment on table public.phst_commander_reviews is
  'Komandan Randu: one immutable Commander/Admin review per PHST daily order; locks the day''s Section C checklist.';

create index phst_commander_reviews_unit_date_idx on public.phst_commander_reviews (unit_id, duty_date desc);
create index phst_commander_reviews_reviewed_by_idx on public.phst_commander_reviews (reviewed_by);

-- BEFORE INSERT: validate the reviewer and the order, require a complete checklist, fill snapshots.
-- SECURITY DEFINER so the completeness check sees every item of the order and can lock the order row.
create or replace function private.prepare_phst_commander_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor public.profiles;
  v_order public.phst_daily_orders;
  v_total integer;
  v_pending integer;
begin
  if v_uid is null then
    raise exception 'Komandan Randu memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;

  new.reviewed_by := coalesce(new.reviewed_by, v_uid);
  if new.reviewed_by is distinct from v_uid then
    raise exception 'Komandan Randu hanya dapat dicatat atas nama akun sendiri.' using errcode = '42501';
  end if;

  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander') then
    raise exception 'Hanya Komandan atau Admin yang dapat melakukan Komandan Randu.' using errcode = '42501';
  end if;

  -- Row lock on the order serialises this review with concurrent checklist changes
  -- (private.guard_phst_checklist_items_after_review takes FOR KEY SHARE on the same row).
  select * into v_order
  from public.phst_daily_orders o
  where o.id = new.daily_order_id and o.unit_id = v_actor.unit_id
  for update;
  if v_order.id is null or v_order.unit_id is distinct from coalesce(new.unit_id, v_order.unit_id) then
    raise exception 'Logbook PHST tidak ditemukan pada unit ini.' using errcode = '22023';
  end if;
  new.unit_id := v_order.unit_id;

  if exists (select 1 from public.phst_commander_reviews r where r.daily_order_id = v_order.id) then
    raise exception 'Logbook tanggal ini sudah di-Randu Komandan.' using errcode = '23505';
  end if;

  select count(*), count(*) filter (where c.result = 'pending')
    into v_total, v_pending
  from public.phst_checklist_items c
  where c.daily_order_id = v_order.id;
  if v_total = 0 or v_pending > 0 then
    raise exception 'Ceklis belum lengkap: masih ada item yang belum ditandai.' using errcode = '23514';
  end if;

  new.commander_note := nullif(btrim(new.commander_note), '');
  if char_length(new.commander_note) > 2000 then
    raise exception 'Catatan Komandan maksimal 2000 karakter.' using errcode = '23514';
  end if;

  new.duty_date := v_order.activity_date;
  new.reviewed_at := now();
  new.created_at := now();
  new.reviewed_by_name := nullif(btrim(concat_ws(' ',
    nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');
  return new;
end;
$$;

-- BEFORE UPDATE OR DELETE: a review is final for every role (clients have no UPDATE/DELETE
-- privilege anyway; this also covers service-role and SQL-editor sessions).
create or replace function private.block_phst_commander_review_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Komandan Randu bersifat final dan tidak dapat diubah atau dihapus.' using errcode = '42501';
end;
$$;

-- BEFORE INSERT/UPDATE/DELETE on phst_checklist_items: refuse any change once the order is reviewed.
create or replace function private.guard_phst_checklist_items_after_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_ids uuid[];
begin
  if tg_op = 'INSERT' then
    v_order_ids := array[new.daily_order_id];
  elsif tg_op = 'DELETE' then
    v_order_ids := array[old.daily_order_id];
  else
    v_order_ids := array[old.daily_order_id, new.daily_order_id];
  end if;

  -- Waits for a concurrent Komandan Randu on the same order (FOR UPDATE in
  -- private.prepare_phst_commander_review); the check below then sees the committed review.
  perform 1 from public.phst_daily_orders o where o.id = any(v_order_ids) order by o.id for key share;

  if exists (select 1 from public.phst_commander_reviews r where r.daily_order_id = any(v_order_ids)) then
    raise exception 'Logbook tanggal ini sudah di-Randu Komandan; ceklis tidak dapat diubah.' using errcode = 'P0001';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function private.prepare_phst_commander_review() from public;
revoke all on function private.block_phst_commander_review_changes() from public;
revoke all on function private.guard_phst_checklist_items_after_review() from public;

create trigger prepare_phst_commander_review
  before insert on public.phst_commander_reviews
  for each row execute function private.prepare_phst_commander_review();

create trigger guard_phst_commander_review_immutable
  before update or delete on public.phst_commander_reviews
  for each row execute function private.block_phst_commander_review_changes();

create trigger audit_phst_commander_reviews
  after insert or update or delete on public.phst_commander_reviews
  for each row execute function private.write_audit_log();

create trigger guard_phst_checklist_items_after_review
  before insert or update or delete on public.phst_checklist_items
  for each row execute function private.guard_phst_checklist_items_after_review();

alter table public.phst_commander_reviews enable row level security;

create policy "read unit commander reviews" on public.phst_commander_reviews
  for select to authenticated
  using (unit_id = (select private.current_unit_id()));

-- Commander and Admin only (private.is_unit_manager = active admin/commander), own name, own unit.
create policy "commanders insert own review" on public.phst_commander_reviews
  for insert to authenticated
  with check (
    unit_id = (select private.current_unit_id())
    and reviewed_by = (select auth.uid())
    and (select private.is_unit_manager())
    and exists (
      select 1 from public.phst_daily_orders o
      where o.id = phst_commander_reviews.daily_order_id
        and o.unit_id = phst_commander_reviews.unit_id
    )
  );

-- No UPDATE / DELETE policies. Table privileges: read + insert only for signed-in users.
revoke all on table public.phst_commander_reviews from anon, authenticated;
grant select, insert on table public.phst_commander_reviews to authenticated;

-- ===================================================================================== migration 2
-- Laporan kerusakan menaikkan kondisi aset (owner decision P11, 29 Nov 2026).
-- Officers and operators may INSERT maintenance_records but may not UPDATE/INSERT
-- maintenance_assets (manager-only RLS), so a client-side "also raise the asset condition" is
-- silently filtered for them. This SECURITY DEFINER function performs both steps for any active
-- admin/commander/officer/operator of the caller's own unit:
--   1. resolve the asset: p_asset_id (must belong to the caller's unit), else p_part_code
--      ('3D-<PARTID>', found by unit_id + asset_code, created with condition 'Baik' when missing),
--      else no asset;
--   2. insert maintenance_records (status 'reported', reported_by = caller);
--   3. raise maintenance_assets.condition_label to the priority's minimum condition, never lower:
--      rendah -> Perlu Perhatian, sedang -> Rusak Ringan, tinggi -> Rusak Berat
--      (order Baik < Perlu Perhatian < Rusak Ringan < Rusak Berat; unknown text counts as Baik);
--      updated_at = now(); an audit_logs row records the change (maintenance_assets has no audit trigger).
-- Completing a fault does not reset the condition (unchanged manager flow).
--
-- Additive only: one new function. No table, policy or existing function is changed.
-- Execute: authenticated only (revoked from public and anon).
--
-- Errors raised (code / message):
--   42501  Sesi tidak valid. Silakan masuk kembali.
--   42501  Akun Anda tidak berwenang melaporkan kerusakan.
--   22023  Uraian kerusakan wajib diisi.
--   22023  Uraian kerusakan terlalu panjang (maks. 4000 karakter).
--   22023  Prioritas tidak dikenal (gunakan rendah, sedang, atau tinggi).
--   22023  Tanggal laporan tidak boleh melewati hari ini (WIB).
--   22023  Aset tidak ditemukan pada unit ini.
--   22023  Kode bagian 3D tidak valid.
--   22023  Kategori aset harus SEWACO atau PLATFORM.
-- (PostgREST HTTP status: 42501 -> 403, or 401 without a session; 22023 -> 400.)
--
-- Rollback: drop function if exists public.report_maintenance_fault(text, text, uuid, text, text, text, text, date);

create or replace function public.report_maintenance_fault(
  p_issue text,
  p_priority text default 'sedang',
  p_asset_id uuid default null,
  p_part_code text default null,
  p_part_name text default null,
  p_category text default null,
  p_location text default null,
  p_report_date date default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor public.profiles;
  v_issue text := btrim(coalesce(p_issue, ''));
  v_priority text := lower(btrim(coalesce(p_priority, 'sedang')));
  v_code text := nullif(upper(btrim(coalesce(p_part_code, ''))), '');
  v_category text := nullif(upper(btrim(coalesce(p_category, ''))), '');
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_report_date date := coalesce(p_report_date, (now() at time zone 'Asia/Jakarta')::date);
  v_asset public.maintenance_assets;
  v_created boolean := false;
  v_target text;
  v_target_rank integer;
  v_current_rank integer;
  v_new_condition text;
  v_record_id uuid;
begin
  if v_uid is null then
    raise exception 'Sesi tidak valid. Silakan masuk kembali.' using errcode = '42501';
  end if;

  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander', 'officer', 'operator') then
    raise exception 'Akun Anda tidak berwenang melaporkan kerusakan.' using errcode = '42501';
  end if;

  if v_issue = '' then
    raise exception 'Uraian kerusakan wajib diisi.' using errcode = '22023';
  end if;
  if char_length(v_issue) > 4000 then
    raise exception 'Uraian kerusakan terlalu panjang (maks. 4000 karakter).' using errcode = '22023';
  end if;

  v_target := case v_priority
    when 'rendah' then 'Perlu Perhatian'
    when 'sedang' then 'Rusak Ringan'
    when 'tinggi' then 'Rusak Berat'
  end;
  if v_target is null then
    raise exception 'Prioritas tidak dikenal (gunakan rendah, sedang, atau tinggi).' using errcode = '22023';
  end if;

  if v_report_date > v_today then
    raise exception 'Tanggal laporan tidak boleh melewati hari ini (WIB).' using errcode = '22023';
  end if;

  -- Resolve the asset (always inside the caller's unit).
  if p_asset_id is not null then
    select * into v_asset
    from public.maintenance_assets a
    where a.id = p_asset_id and a.unit_id = v_actor.unit_id
    for update;
    if v_asset.id is null then
      raise exception 'Aset tidak ditemukan pada unit ini.' using errcode = '22023';
    end if;
  elsif v_code is not null then
    if v_code !~ '^3D-[A-Z0-9][A-Z0-9_-]{0,39}$' then
      raise exception 'Kode bagian 3D tidak valid.' using errcode = '22023';
    end if;
    select * into v_asset
    from public.maintenance_assets a
    where a.unit_id = v_actor.unit_id and a.asset_code = v_code
    for update;
    if v_asset.id is null then
      if v_category is null or v_category not in ('SEWACO', 'PLATFORM') then
        raise exception 'Kategori aset harus SEWACO atau PLATFORM.' using errcode = '22023';
      end if;
      insert into public.maintenance_assets (unit_id, asset_code, asset_name, category, location_label, condition_label, is_active)
      values (v_actor.unit_id, v_code,
              coalesce(nullif(btrim(p_part_name), ''), v_code),
              v_category,
              nullif(btrim(p_location), ''),
              'Baik', true)
      on conflict (unit_id, asset_code) do nothing;
      v_created := found;
      select * into v_asset
      from public.maintenance_assets a
      where a.unit_id = v_actor.unit_id and a.asset_code = v_code
      for update;
    end if;
  end if;

  insert into public.maintenance_records (unit_id, asset_id, report_date, issue_description, status, reported_by, department_code)
  values (v_actor.unit_id, v_asset.id, v_report_date, v_issue, 'reported', v_uid, v_asset.department_code)
  returning id into v_record_id;

  if v_asset.id is not null then
    v_target_rank := case v_target when 'Perlu Perhatian' then 1 when 'Rusak Ringan' then 2 else 3 end;
    v_current_rank := case lower(btrim(coalesce(v_asset.condition_label, '')))
      when 'perlu perhatian' then 1
      when 'rusak ringan' then 2
      when 'rusak berat' then 3
      else 0
    end;
    v_new_condition := case when v_target_rank > v_current_rank then v_target else v_asset.condition_label end;

    update public.maintenance_assets
       set condition_label = v_new_condition,
           updated_at = now()
     where id = v_asset.id;

    insert into public.audit_logs (unit_id, actor_id, action, table_name, record_id, old_data, new_data)
    values (v_actor.unit_id, v_uid, 'report_maintenance_fault', 'maintenance_assets', v_asset.id::text,
      case when v_created then null else jsonb_build_object('condition_label', v_asset.condition_label) end,
      jsonb_build_object('condition_label', v_new_condition, 'priority', v_priority,
                         'maintenance_record_id', v_record_id, 'asset_created', v_created));
  end if;

  return v_record_id;
end;
$$;

revoke all on function public.report_maintenance_fault(text, text, uuid, text, text, text, text, date) from public, anon;
grant execute on function public.report_maintenance_fault(text, text, uuid, text, text, text, text, date) to authenticated;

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

-- Runs p_sql as p_role ('authenticated' with JWT sub = p_uid, 'anon', or 'owner' = migration role
-- without JWT) and records PASS/FAIL. p_expect: 'ok' | 'rows=N' | 'error' (+ optional message part and SQLSTATE).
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
  values (p_case, p_expect || coalesce(' ' || p_code, '') || coalesce(' [' || p_msg || ']', ''),
          case when v_ok then 'ok rows=' || v_rows else 'error ' || v_state end,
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

-- =====================================================================================
-- Fixtures (fictional; two throwaway units; all rolled back)
-- =====================================================================================
insert into public.units (id, code, name) values
  ('7e570000-0000-4000-8000-00000000aaaa', 'TEST-RLS-A-ROLLBACK', 'Unit uji A (rollback)'),
  ('7e570000-0000-4000-8000-00000000bbbb', 'TEST-RLS-B-ROLLBACK', 'Unit uji B (rollback)');

-- auth.users rows (profiles.id references auth.users); trigger private.handle_new_user creates profiles
insert into auth.users (id, aud, role, email, raw_user_meta_data)
select f.id::uuid, 'authenticated', 'authenticated', f.email, jsonb_build_object('full_name', f.full_name)
from (values
  ('7e570000-0000-4000-8000-0000000a0001',  'rls-admin-a@test.invalid',     'Uji Admin A'),
  ('7e570000-0000-4000-8000-0000000a0002',  'rls-commander-a@test.invalid', 'Uji Komandan A'),
  ('7e570000-0000-4000-8000-0000000a0003',  'rls-officer-a@test.invalid',   'Uji Perwira A'),
  ('7e570000-0000-4000-8000-0000000a0004',  'rls-operator-a@test.invalid',  'Uji Operator A'),
  ('7e570000-0000-4000-8000-0000000a0005',  'rls-viewer-a@test.invalid',    'Uji Viewer A'),
  ('7e570000-0000-4000-8000-0000000a0006', 'rls-inactive-a@test.invalid',  'Uji Komandan Nonaktif A'),
  ('7e570000-0000-4000-8000-0000000b0002', 'rls-commander-b@test.invalid', 'Uji Komandan B'),
  ('7e570000-0000-4000-8000-0000000b0004', 'rls-operator-b@test.invalid',  'Uji Operator B')
) as f(id, email, full_name);

update public.profiles p
   set unit_id = f.unit_id::uuid, role = f.role::public.navyhub_role, rank_title = f.rank_title, is_active = f.is_active
from (values
  ('7e570000-0000-4000-8000-0000000a0001',  '7e570000-0000-4000-8000-00000000aaaa', 'admin',     'Kolonel', true),
  ('7e570000-0000-4000-8000-0000000a0002',  '7e570000-0000-4000-8000-00000000aaaa', 'commander', 'Letkol',  true),
  ('7e570000-0000-4000-8000-0000000a0003',  '7e570000-0000-4000-8000-00000000aaaa', 'officer',   'Kapten',  true),
  ('7e570000-0000-4000-8000-0000000a0004',  '7e570000-0000-4000-8000-00000000aaaa', 'operator',  'Serma',   true),
  ('7e570000-0000-4000-8000-0000000a0005',  '7e570000-0000-4000-8000-00000000aaaa', 'viewer',    'Kopda',   true),
  ('7e570000-0000-4000-8000-0000000a0006', '7e570000-0000-4000-8000-00000000aaaa', 'commander', 'Mayor',   false),
  ('7e570000-0000-4000-8000-0000000b0002', '7e570000-0000-4000-8000-00000000bbbb', 'commander', 'Letkol',  true),
  ('7e570000-0000-4000-8000-0000000b0004', '7e570000-0000-4000-8000-00000000bbbb', 'operator',  'Serma',   true)
) as f(id, unit_id, role, rank_title, is_active)
where p.id = f.id::uuid;

insert into public.phst_daily_orders (id, unit_id, activity_date, duty_officer) values
  ('7e570000-0000-4000-8000-000000d00a01', '7e570000-0000-4000-8000-00000000aaaa', '2026-01-01', 'Perwira jaga uji'),   -- complete (completed / not_done / legacy issue)
  ('7e570000-0000-4000-8000-000000d00a02', '7e570000-0000-4000-8000-00000000aaaa', '2026-01-02', 'Perwira jaga uji'),   -- complete
  ('7e570000-0000-4000-8000-000000d00a03', '7e570000-0000-4000-8000-00000000aaaa', '2026-01-03', 'Perwira jaga uji'),   -- incomplete (one pending)
  ('7e570000-0000-4000-8000-000000d00a04', '7e570000-0000-4000-8000-00000000aaaa', '2026-01-04', 'Perwira jaga uji'),   -- no Section C items
  ('7e570000-0000-4000-8000-000000d00a05', '7e570000-0000-4000-8000-00000000aaaa', '2026-01-05', 'Perwira jaga uji'),   -- complete, used for deny cases, never reviewed
  ('7e570000-0000-4000-8000-000000d00b01', '7e570000-0000-4000-8000-00000000bbbb', '2026-01-01', 'Perwira jaga uji B'); -- complete, other unit

insert into public.phst_checklist_items (unit_id, daily_order_id, sequence_no, activity_text, result) values
  ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a01', 1, 'Apel pagi (uji)', 'completed'),
  ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a01', 2, 'Pemeriksaan geladak (uji)', 'not_done'),
  ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a01', 3, 'Butir lama (uji)', 'issue'),
  ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a02', 1, 'Apel pagi (uji)', 'completed'),
  ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a02', 2, 'Apel malam (uji)', 'completed'),
  ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a03', 1, 'Apel pagi (uji)', 'completed'),
  ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a03', 2, 'Apel malam (uji)', 'pending'),
  ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a05', 1, 'Apel pagi (uji)', 'completed'),
  ('7e570000-0000-4000-8000-00000000bbbb', '7e570000-0000-4000-8000-000000d00b01', 1, 'Apel pagi (uji B)', 'completed');

insert into public.maintenance_assets (id, unit_id, asset_code, asset_name, category, condition_label) values
  ('7e570000-0000-4000-8000-000000e00a01', '7e570000-0000-4000-8000-00000000aaaa', 'TEST-ME-1', 'Mesin uji 1', 'PLATFORM', 'Baik'),
  ('7e570000-0000-4000-8000-000000e00a02', '7e570000-0000-4000-8000-00000000aaaa', 'TEST-ME-2', 'Mesin uji 2', 'PLATFORM', 'Rusak Berat'),
  ('7e570000-0000-4000-8000-000000e00a03', '7e570000-0000-4000-8000-00000000aaaa', 'TEST-ME-3', 'Mesin uji 3', 'PLATFORM', 'Good'),
  ('7e570000-0000-4000-8000-000000e00b01', '7e570000-0000-4000-8000-00000000bbbb', 'TEST-ME-B', 'Mesin uji B', 'PLATFORM', 'Baik');

-- =====================================================================================
-- P1 phst_commander_reviews: INSERT deny paths
-- =====================================================================================
select pg_temp.t_run('P1-01 officer insert review refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0003',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a05', '7e570000-0000-4000-8000-0000000a0003')$q$,
  'error', 'Hanya Komandan atau Admin', '42501');
select pg_temp.t_run('P1-02 operator insert review refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a05', '7e570000-0000-4000-8000-0000000a0004')$q$,
  'error', 'Hanya Komandan atau Admin');
select pg_temp.t_run('P1-03 viewer insert review refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0005',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a05', '7e570000-0000-4000-8000-0000000a0005')$q$,
  'error', 'Hanya Komandan atau Admin');
select pg_temp.t_run('P1-04 inactive commander insert review refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0006',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a05', '7e570000-0000-4000-8000-0000000a0006')$q$,
  'error', 'Hanya Komandan atau Admin');
select pg_temp.t_run('P1-05 anon insert review refused', 'anon', null,
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a05', '7e570000-0000-4000-8000-0000000a0002')$q$,
  'error', 'permission denied', '42501');
select pg_temp.t_run('P1-06 owner session without signed-in user refused', 'owner', null,
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a05', '7e570000-0000-4000-8000-0000000a0002')$q$,
  'error', 'memerlukan akun yang sedang masuk');
select pg_temp.t_run('P1-07 commander: incomplete day (pending item) refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a03', '7e570000-0000-4000-8000-0000000a0002')$q$,
  'error', 'Ceklis belum lengkap: masih ada item yang belum ditandai.', '23514');
select pg_temp.t_run('P1-08 commander: day without Section C items refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a04', '7e570000-0000-4000-8000-0000000a0002')$q$,
  'error', 'Ceklis belum lengkap');
select pg_temp.t_run('P1-09 commander: reviewed_by of another account refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a05', '7e570000-0000-4000-8000-0000000a0001')$q$,
  'error', 'atas nama akun sendiri', '42501');
select pg_temp.t_run('P1-10 commander A: other unit order with other unit_id refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000bbbb', '7e570000-0000-4000-8000-000000d00b01', '7e570000-0000-4000-8000-0000000a0002')$q$,
  'error', 'tidak ditemukan pada unit ini', '22023');
select pg_temp.t_run('P1-11 commander A: other unit order with own unit_id refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00b01', '7e570000-0000-4000-8000-0000000a0002')$q$,
  'error', 'tidak ditemukan pada unit ini', '22023');
select pg_temp.t_run('P1-12 commander B: unit A order refused (cross-unit insert)', 'authenticated', '7e570000-0000-4000-8000-0000000b0002',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a05', '7e570000-0000-4000-8000-0000000b0002')$q$,
  'error', 'tidak ditemukan pada unit ini', '22023');
select pg_temp.t_run('P1-13 commander: note longer than 2000 characters refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by, commander_note) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a05', '7e570000-0000-4000-8000-0000000a0002', repeat('x', 2001))$q$,
  'error', 'maksimal 2000', '23514');

-- =====================================================================================
-- P1 INSERT allow paths
-- =====================================================================================
select pg_temp.t_run('P1-14 commander: complete day (completed/not_done/legacy issue) allowed; spoofed snapshots ignored', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by, commander_note, duty_date, reviewed_at, reviewed_by_name)
     values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a01', '7e570000-0000-4000-8000-0000000a0002', '  Laksanakan perbaikan geladak (uji)  ', '1999-01-01', '2000-01-01', 'Palsu')$q$,
  'rows=1');
select pg_temp.t_check('P1-15 review row: duty_date from order, reviewer snapshot, note trimmed, reviewed_at = now()',
  (select r.unit_id = '7e570000-0000-4000-8000-00000000aaaa' and r.duty_date = date '2026-01-01' and r.reviewed_by = '7e570000-0000-4000-8000-0000000a0002'
          and r.reviewed_by_name = 'Letkol Uji Komandan A' and r.commander_note = 'Laksanakan perbaikan geladak (uji)'
          and r.reviewed_at = now() and r.created_at = now()
     from public.phst_commander_reviews r where r.daily_order_id = '7e570000-0000-4000-8000-000000d00a01'));
select pg_temp.t_run('P1-16 commander: second review of the same day refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a01', '7e570000-0000-4000-8000-0000000a0002')$q$,
  'error', 'sudah di-Randu Komandan', '23505');
select pg_temp.t_run('P1-17 admin: complete day allowed (reviewed_by omitted -> auth.uid())', 'authenticated', '7e570000-0000-4000-8000-0000000a0001',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a02')$q$,
  'rows=1');
select pg_temp.t_check('P1-18 admin review row: reviewed_by = admin, empty note stored as null',
  (select r.reviewed_by = '7e570000-0000-4000-8000-0000000a0001' and r.commander_note is null and r.reviewed_by_name = 'Kolonel Uji Admin A'
     from public.phst_commander_reviews r where r.daily_order_id = '7e570000-0000-4000-8000-000000d00a02'));
select pg_temp.t_run('P1-19 commander B: own unit complete day allowed', 'authenticated', '7e570000-0000-4000-8000-0000000b0002',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000bbbb', '7e570000-0000-4000-8000-000000d00b01', '7e570000-0000-4000-8000-0000000b0002')$q$,
  'rows=1');

-- =====================================================================================
-- P1 SELECT
-- =====================================================================================
select pg_temp.t_run('P1-20 officer A reads unit A reviews (2)', 'authenticated', '7e570000-0000-4000-8000-0000000a0003',
  $q$select 1 from public.phst_commander_reviews$q$, 'rows=2');
select pg_temp.t_run('P1-21 operator A reads unit A reviews (2)', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$select 1 from public.phst_commander_reviews$q$, 'rows=2');
select pg_temp.t_run('P1-22 viewer A reads unit A reviews (2)', 'authenticated', '7e570000-0000-4000-8000-0000000a0005',
  $q$select 1 from public.phst_commander_reviews$q$, 'rows=2');
select pg_temp.t_run('P1-23 commander A cannot read unit B review (cross-unit select)', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$select 1 from public.phst_commander_reviews where unit_id = '7e570000-0000-4000-8000-00000000bbbb'$q$, 'rows=0');
select pg_temp.t_run('P1-24 commander B reads only its own unit (1)', 'authenticated', '7e570000-0000-4000-8000-0000000b0002',
  $q$select 1 from public.phst_commander_reviews$q$, 'rows=1');
select pg_temp.t_run('P1-25 inactive profile reads nothing', 'authenticated', '7e570000-0000-4000-8000-0000000a0006',
  $q$select 1 from public.phst_commander_reviews$q$, 'rows=0');
select pg_temp.t_run('P1-26 anon select refused', 'anon', null,
  $q$select 1 from public.phst_commander_reviews$q$, 'error', 'permission denied');

-- =====================================================================================
-- P1 immutability (no UPDATE / DELETE for anyone)
-- =====================================================================================
select pg_temp.t_run('P1-27 commander update own review refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$update public.phst_commander_reviews set commander_note = 'ubah' where daily_order_id = '7e570000-0000-4000-8000-000000d00a01'$q$, 'error', 'permission denied');
select pg_temp.t_run('P1-28 admin update review refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0001',
  $q$update public.phst_commander_reviews set commander_note = 'ubah' where daily_order_id = '7e570000-0000-4000-8000-000000d00a01'$q$, 'error', 'permission denied');
select pg_temp.t_run('P1-29 commander delete (undo) review refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$delete from public.phst_commander_reviews where daily_order_id = '7e570000-0000-4000-8000-000000d00a01'$q$, 'error', 'permission denied');
select pg_temp.t_run('P1-30 admin delete review refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0001',
  $q$delete from public.phst_commander_reviews where daily_order_id = '7e570000-0000-4000-8000-000000d00a02'$q$, 'error', 'permission denied');
select pg_temp.t_run('P1-31 owner/service session update review refused by trigger', 'owner', null,
  $q$update public.phst_commander_reviews set commander_note = 'ubah' where daily_order_id = '7e570000-0000-4000-8000-000000d00a01'$q$, 'error', 'bersifat final');
select pg_temp.t_run('P1-32 owner/service session delete review refused by trigger', 'owner', null,
  $q$delete from public.phst_commander_reviews where daily_order_id = '7e570000-0000-4000-8000-000000d00a01'$q$, 'error', 'bersifat final');

-- =====================================================================================
-- P1 checklist lock after review (every role)
-- =====================================================================================
select pg_temp.t_run('P1-33 operator update item of reviewed day refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$update public.phst_checklist_items set result = 'completed' where daily_order_id = '7e570000-0000-4000-8000-000000d00a01' and sequence_no = 2$q$,
  'error', 'sudah di-Randu Komandan; ceklis tidak dapat diubah', 'P0001');
select pg_temp.t_run('P1-34 officer update item of reviewed day refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0003',
  $q$update public.phst_checklist_items set result = 'pending' where daily_order_id = '7e570000-0000-4000-8000-000000d00a01' and sequence_no = 1$q$,
  'error', 'ceklis tidak dapat diubah');
select pg_temp.t_run('P1-35 commander update item of reviewed day refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$update public.phst_checklist_items set execution_notes = 'ubah' where daily_order_id = '7e570000-0000-4000-8000-000000d00a01'$q$,
  'error', 'ceklis tidak dapat diubah');
select pg_temp.t_run('P1-36 admin update item of reviewed day refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0001',
  $q$update public.phst_checklist_items set activity_text = 'ubah' where daily_order_id = '7e570000-0000-4000-8000-000000d00a01' and sequence_no = 3$q$,
  'error', 'ceklis tidak dapat diubah');
select pg_temp.t_run('P1-37 viewer update item of reviewed day: 0 rows (RLS)', 'authenticated', '7e570000-0000-4000-8000-0000000a0005',
  $q$update public.phst_checklist_items set result = 'completed' where daily_order_id = '7e570000-0000-4000-8000-000000d00a01'$q$, 'rows=0');
select pg_temp.t_run('P1-38 admin insert item into reviewed day refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0001',
  $q$insert into public.phst_checklist_items (unit_id, daily_order_id, sequence_no, activity_text) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a01', 9, 'Butir baru (uji)')$q$,
  'error', 'ceklis tidak dapat diubah');
select pg_temp.t_run('P1-39 admin PHST re-import upsert into reviewed day refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0001',
  $q$insert into public.phst_checklist_items (unit_id, daily_order_id, sequence_no, activity_text) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a01', 1, 'Impor ulang (uji)')
     on conflict (daily_order_id, sequence_no) do update set activity_text = excluded.activity_text$q$,
  'error', 'ceklis tidak dapat diubah');
select pg_temp.t_run('P1-40 admin delete item of reviewed day: 0 rows (no delete policy)', 'authenticated', '7e570000-0000-4000-8000-0000000a0001',
  $q$delete from public.phst_checklist_items where daily_order_id = '7e570000-0000-4000-8000-000000d00a01'$q$, 'rows=0');
select pg_temp.t_run('P1-41 owner/service update item of reviewed day refused', 'owner', null,
  $q$update public.phst_checklist_items set result = 'pending' where daily_order_id = '7e570000-0000-4000-8000-000000d00a01'$q$, 'error', 'ceklis tidak dapat diubah');
select pg_temp.t_run('P1-42 owner/service insert item into reviewed day refused', 'owner', null,
  $q$insert into public.phst_checklist_items (unit_id, daily_order_id, sequence_no, activity_text) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a01', 8, 'Butir baru (uji)')$q$,
  'error', 'ceklis tidak dapat diubah');
select pg_temp.t_run('P1-43 owner/service delete item of reviewed day refused', 'owner', null,
  $q$delete from public.phst_checklist_items where daily_order_id = '7e570000-0000-4000-8000-000000d00a01'$q$, 'error', 'ceklis tidak dapat diubah');
select pg_temp.t_run('P1-44 admin delete reviewed order refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0001',
  $q$delete from public.phst_daily_orders where id = '7e570000-0000-4000-8000-000000d00a01'$q$, 'error');
select pg_temp.t_check('P1-45 reviewed day items unchanged (3 rows, original results)',
  (select count(*) = 3 and count(*) filter (where result = 'completed') = 1 and count(*) filter (where result = 'not_done') = 1
          and count(*) filter (where result = 'issue') = 1 and bool_and(execution_notes = '') and bool_and(activity_text not in ('ubah', 'Impor ulang (uji)'))
     from public.phst_checklist_items where daily_order_id = '7e570000-0000-4000-8000-000000d00a01'));

-- =====================================================================================
-- P1 regressions: unreviewed days behave as before
-- =====================================================================================
select pg_temp.t_run('P1-46 operator marks pending item of unreviewed day (allowed)', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$update public.phst_checklist_items set result = 'not_done', checked_by = '7e570000-0000-4000-8000-0000000a0004', checked_at = now() where daily_order_id = '7e570000-0000-4000-8000-000000d00a03' and sequence_no = 2$q$,
  'rows=1');
select pg_temp.t_run('P1-47 commander reviews the day once every item is marked (allowed)', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$insert into public.phst_commander_reviews (unit_id, daily_order_id, reviewed_by) values ('7e570000-0000-4000-8000-00000000aaaa', '7e570000-0000-4000-8000-000000d00a03', '7e570000-0000-4000-8000-0000000a0002')$q$,
  'rows=1');
select pg_temp.t_run('P1-48 that day is now locked for the operator', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$update public.phst_checklist_items set result = 'completed' where daily_order_id = '7e570000-0000-4000-8000-000000d00a03' and sequence_no = 2$q$,
  'error', 'ceklis tidak dapat diubah', 'P0001');
select pg_temp.t_run('P1-49 commander B cannot update unit A items: 0 rows (RLS)', 'authenticated', '7e570000-0000-4000-8000-0000000b0002',
  $q$update public.phst_checklist_items set result = 'completed' where daily_order_id = '7e570000-0000-4000-8000-000000d00a05'$q$, 'rows=0');
select pg_temp.t_run('P1-50 admin deletes unreviewed empty order (allowed)', 'authenticated', '7e570000-0000-4000-8000-0000000a0001',
  $q$delete from public.phst_daily_orders where id = '7e570000-0000-4000-8000-000000d00a04'$q$, 'rows=1');
select pg_temp.t_run('P1-51 admin deletes unreviewed order with items, cascade passes lock (allowed)', 'authenticated', '7e570000-0000-4000-8000-0000000a0001',
  $q$delete from public.phst_daily_orders where id = '7e570000-0000-4000-8000-000000d00a05'$q$, 'rows=1');
select pg_temp.t_check('P1-52 audit_logs has one INSERT row per review (A1, A2, A3)',
  (select count(*) = 3 from public.audit_logs where unit_id = '7e570000-0000-4000-8000-00000000aaaa' and table_name = 'phst_commander_reviews' and action = 'INSERT'));
select pg_temp.t_check('P1-53 privileges: authenticated SELECT+INSERT only; anon none; RLS enabled',
  has_table_privilege('authenticated', 'public.phst_commander_reviews', 'SELECT')
  and has_table_privilege('authenticated', 'public.phst_commander_reviews', 'INSERT')
  and not has_table_privilege('authenticated', 'public.phst_commander_reviews', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.phst_commander_reviews', 'DELETE')
  and not has_table_privilege('authenticated', 'public.phst_commander_reviews', 'TRUNCATE')
  and not has_table_privilege('anon', 'public.phst_commander_reviews', 'SELECT')
  and not has_table_privilege('anon', 'public.phst_commander_reviews', 'INSERT')
  and (select relrowsecurity from pg_class where oid = 'public.phst_commander_reviews'::regclass));

-- =====================================================================================
-- P11 report_maintenance_fault
-- =====================================================================================
select pg_temp.t_run('P11-01 operator reports fault on asset, priority rendah (allowed)', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$select public.report_maintenance_fault('Kebocoran oli kecil (uji)', 'rendah', '7e570000-0000-4000-8000-000000e00a01')$q$, 'rows=1');
select pg_temp.t_check('P11-02 asset raised Baik -> Perlu Perhatian; record reported by operator, WIB date, linked',
  (select a.condition_label = 'Perlu Perhatian' and a.updated_at = now() from public.maintenance_assets a where a.id = '7e570000-0000-4000-8000-000000e00a01')
  and (select count(*) = 1 from public.maintenance_records r
        where r.unit_id = '7e570000-0000-4000-8000-00000000aaaa' and r.asset_id = '7e570000-0000-4000-8000-000000e00a01' and r.reported_by = '7e570000-0000-4000-8000-0000000a0004' and r.status = 'reported'
          and r.issue_description = 'Kebocoran oli kecil (uji)' and r.report_date = (now() at time zone 'Asia/Jakarta')::date));
select pg_temp.t_run('P11-03 operator reports priority tinggi on same asset (allowed)', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$select public.report_maintenance_fault(p_issue => 'Mesin mati (uji)', p_priority => 'tinggi', p_asset_id => '7e570000-0000-4000-8000-000000e00a01')$q$, 'rows=1');
select pg_temp.t_check('P11-04 asset raised -> Rusak Berat',
  (select a.condition_label = 'Rusak Berat' from public.maintenance_assets a where a.id = '7e570000-0000-4000-8000-000000e00a01'));
select pg_temp.t_run('P11-05 officer reports priority rendah on Rusak Berat asset (allowed)', 'authenticated', '7e570000-0000-4000-8000-0000000a0003',
  $q$select public.report_maintenance_fault('Cat mengelupas (uji)', 'rendah', '7e570000-0000-4000-8000-000000e00a01')$q$, 'rows=1');
select pg_temp.t_check('P11-06 condition never lowered (still Rusak Berat)',
  (select a.condition_label = 'Rusak Berat' from public.maintenance_assets a where a.id = '7e570000-0000-4000-8000-000000e00a01'));
select pg_temp.t_run('P11-07 commander reports priority sedang on Rusak Berat asset (allowed)', 'authenticated', '7e570000-0000-4000-8000-0000000a0002',
  $q$select public.report_maintenance_fault('Getaran berlebih (uji)', 'sedang', '7e570000-0000-4000-8000-000000e00a02')$q$, 'rows=1');
select pg_temp.t_check('P11-08 condition never lowered (AS2 still Rusak Berat)',
  (select a.condition_label = 'Rusak Berat' from public.maintenance_assets a where a.id = '7e570000-0000-4000-8000-000000e00a02'));
select pg_temp.t_run('P11-09 admin reports priority rendah on asset with unknown condition text (allowed)', 'authenticated', '7e570000-0000-4000-8000-0000000a0001',
  $q$select public.report_maintenance_fault('Lampu indikator redup (uji)', 'RENDAH', '7e570000-0000-4000-8000-000000e00a03')$q$, 'rows=1');
select pg_temp.t_check('P11-10 unknown condition counts as Baik -> Perlu Perhatian',
  (select a.condition_label = 'Perlu Perhatian' from public.maintenance_assets a where a.id = '7e570000-0000-4000-8000-000000e00a03'));
select pg_temp.t_run('P11-11 operator reports on new 3D part code (asset created)', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$select public.report_maintenance_fault(p_issue => 'Mekanisme elevasi macet (uji)', p_priority => 'sedang', p_part_code => '3d-gun',
     p_part_name => 'Meriam 30 MM', p_category => 'sewaco', p_location => 'Haluan')$q$, 'rows=1');
select pg_temp.t_check('P11-12 3D-GUN asset created (Meriam 30 MM, SEWACO, Haluan, Rusak Ringan) and record linked',
  (select count(*) = 1 and bool_and(a.asset_name = 'Meriam 30 MM' and a.category = 'SEWACO' and a.location_label = 'Haluan'
          and a.condition_label = 'Rusak Ringan' and a.is_active)
     from public.maintenance_assets a where a.unit_id = '7e570000-0000-4000-8000-00000000aaaa' and a.asset_code = '3D-GUN')
  and (select count(*) = 1 from public.maintenance_records r join public.maintenance_assets a on a.id = r.asset_id
        where a.unit_id = '7e570000-0000-4000-8000-00000000aaaa' and a.asset_code = '3D-GUN' and r.reported_by = '7e570000-0000-4000-8000-0000000a0004'));
select pg_temp.t_run('P11-13 second report on existing 3D part, priority rendah (allowed)', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$select public.report_maintenance_fault(p_issue => 'Bunyi kasar (uji)', p_priority => 'rendah', p_part_code => '3D-GUN',
     p_part_name => 'Meriam 30 MM', p_category => 'SEWACO')$q$, 'rows=1');
select pg_temp.t_check('P11-14 no duplicate 3D asset; condition kept Rusak Ringan; 2 linked records',
  (select count(*) = 1 and bool_and(a.condition_label = 'Rusak Ringan') from public.maintenance_assets a where a.unit_id = '7e570000-0000-4000-8000-00000000aaaa' and a.asset_code = '3D-GUN')
  and (select count(*) = 2 from public.maintenance_records r join public.maintenance_assets a on a.id = r.asset_id
        where a.unit_id = '7e570000-0000-4000-8000-00000000aaaa' and a.asset_code = '3D-GUN'));
select pg_temp.t_run('P11-15 operator reports without asset (generic form, allowed)', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$select public.report_maintenance_fault('Keluhan umum tanpa aset (uji)')$q$, 'rows=1');
select pg_temp.t_check('P11-16 generic record stored with asset_id null, status reported',
  (select count(*) = 1 from public.maintenance_records r where r.unit_id = '7e570000-0000-4000-8000-00000000aaaa' and r.asset_id is null
      and r.issue_description = 'Keluhan umum tanpa aset (uji)' and r.status = 'reported'));
select pg_temp.t_run('P11-17 viewer refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0005',
  $q$select public.report_maintenance_fault('Uji viewer', 'sedang', '7e570000-0000-4000-8000-000000e00a01')$q$, 'error', 'tidak berwenang', '42501');
select pg_temp.t_run('P11-18 inactive profile refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0006',
  $q$select public.report_maintenance_fault('Uji nonaktif', 'sedang', '7e570000-0000-4000-8000-000000e00a01')$q$, 'error', 'tidak berwenang');
select pg_temp.t_run('P11-19 operator A: asset of unit B refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$select public.report_maintenance_fault('Uji lintas unit', 'tinggi', '7e570000-0000-4000-8000-000000e00b01')$q$, 'error', 'Aset tidak ditemukan pada unit ini', '22023');
select pg_temp.t_run('P11-20 anon refused (no EXECUTE)', 'anon', null,
  $q$select public.report_maintenance_fault('Uji anon', 'sedang', '7e570000-0000-4000-8000-000000e00a01')$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('P11-21 owner session without signed-in user refused', 'owner', null,
  $q$select public.report_maintenance_fault('Uji tanpa sesi', 'sedang', '7e570000-0000-4000-8000-000000e00a01')$q$, 'error', 'Sesi tidak valid');
select pg_temp.t_run('P11-22 unknown priority refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$select public.report_maintenance_fault('Uji prioritas', 'darurat', '7e570000-0000-4000-8000-000000e00a01')$q$, 'error', 'Prioritas tidak dikenal', '22023');
select pg_temp.t_run('P11-23 part code without 3D- prefix refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$select public.report_maintenance_fault(p_issue => 'Uji kode', p_part_code => 'GUN', p_category => 'SEWACO')$q$, 'error', 'Kode bagian 3D tidak valid');
select pg_temp.t_run('P11-24 new part code without category refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$select public.report_maintenance_fault(p_issue => 'Uji kategori', p_part_code => '3D-NEWPART')$q$, 'error', 'Kategori aset harus SEWACO atau PLATFORM');
select pg_temp.t_run('P11-25 empty issue refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$select public.report_maintenance_fault('   ', 'sedang', '7e570000-0000-4000-8000-000000e00a01')$q$, 'error', 'Uraian kerusakan wajib diisi');
select pg_temp.t_run('P11-26 future report date refused', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$select public.report_maintenance_fault(p_issue => 'Uji tanggal', p_asset_id => '7e570000-0000-4000-8000-000000e00a01', p_report_date => ((now() at time zone 'Asia/Jakarta')::date + 2))$q$,
  'error', 'tidak boleh melewati hari ini');
select pg_temp.t_run('P11-27 operator B: same 3D code in own unit creates its own asset (allowed)', 'authenticated', '7e570000-0000-4000-8000-0000000b0004',
  $q$select public.report_maintenance_fault(p_issue => 'Uji unit B', p_priority => 'tinggi', p_part_code => '3D-GUN', p_part_name => 'Meriam 30 MM', p_category => 'SEWACO')$q$,
  'rows=1');
select pg_temp.t_check('P11-28 unit B 3D-GUN = Rusak Berat, unit A 3D-GUN untouched (Rusak Ringan), unit B asset BS1 untouched',
  (select a.condition_label = 'Rusak Berat' from public.maintenance_assets a where a.unit_id = '7e570000-0000-4000-8000-00000000bbbb' and a.asset_code = '3D-GUN')
  and (select a.condition_label = 'Rusak Ringan' from public.maintenance_assets a where a.unit_id = '7e570000-0000-4000-8000-00000000aaaa' and a.asset_code = '3D-GUN')
  and (select a.condition_label = 'Baik' from public.maintenance_assets a where a.id = '7e570000-0000-4000-8000-000000e00b01'));
select pg_temp.t_run('P11-29 operator direct UPDATE of asset still filtered by RLS: 0 rows', 'authenticated', '7e570000-0000-4000-8000-0000000a0004',
  $q$update public.maintenance_assets set condition_label = 'Baik' where id = '7e570000-0000-4000-8000-000000e00a01'$q$, 'rows=0');
select pg_temp.t_check('P11-30 refused calls left no rows: unit A has exactly 8 records from the 8 allowed calls',
  (select count(*) = 8 from public.maintenance_records where unit_id = '7e570000-0000-4000-8000-00000000aaaa'));
select pg_temp.t_check('P11-31 audit_logs: one report_maintenance_fault row per linked report (7 in unit A)',
  (select count(*) = 7 from public.audit_logs where unit_id = '7e570000-0000-4000-8000-00000000aaaa' and action = 'report_maintenance_fault' and table_name = 'maintenance_assets'));
select pg_temp.t_check('P11-32 EXECUTE: authenticated yes, anon no, no PUBLIC grant; SECURITY DEFINER with fixed search_path',
  has_function_privilege('authenticated', 'public.report_maintenance_fault(text, text, uuid, text, text, text, text, date)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.report_maintenance_fault(text, text, uuid, text, text, text, text, date)', 'EXECUTE')
  and not exists (select 1 from pg_proc p, aclexplode(p.proacl) x
                   where p.oid = 'public.report_maintenance_fault(text, text, uuid, text, text, text, text, date)'::regprocedure and x.grantee = 0)
  and (select p.prosecdef and p.proconfig::text like '%search_path=public, pg_temp%' from pg_proc p
        where p.oid = 'public.report_maintenance_fault(text, text, uuid, text, text, text, text, date)'::regprocedure));

select pg_temp.t_check('INFO-01 fingerprint of the migration functions/policies (identical to the files; compare runs)',
  true,
  (select md5(string_agg(p.proname || ':' || p.prosrc, '|' order by p.proname))
     from pg_proc p
    where p.oid in ('private.prepare_phst_commander_review()'::regprocedure,
                    'private.block_phst_commander_review_changes()'::regprocedure,
                    'private.guard_phst_checklist_items_after_review()'::regprocedure,
                    'public.report_maintenance_fault(text, text, uuid, text, text, text, text, date)'::regprocedure))
  || ' / ' ||
  (select md5(string_agg(pol.polname || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '|' order by pol.polname))
     from pg_policy pol where pol.polrelid = 'public.phst_commander_reviews'::regclass));

-- =====================================================================================
-- Result (last result set before ROLLBACK)
-- =====================================================================================
select case_no, case_name, expected, outcome,
       case when pass then 'PASS' else 'FAIL' end as result,
       left(detail, 200) as detail,
       count(*) filter (where not pass) over () as total_fail,
       count(*) over () as total_cases
from pg_temp.t_results
order by case_no;

ROLLBACK;
