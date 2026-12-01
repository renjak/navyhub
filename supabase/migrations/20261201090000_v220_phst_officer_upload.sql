-- ALNAV DMS 2.2.0 - PHST harian dapat diunggah oleh perwira.
-- Owner (1 Dec 2026, verbatim): "Koreksi untuk PHST, perwira jaga darat sebelumnya yang upload PHST" and
-- "ya memang aplikasi nya juga harus begitu". Asked which accounts may upload (accounts carry no NRP, so the database
-- cannot prove that the uploader was the previous Perwira Jaga): owner chose "Semua perwira" - every ACTIVE account
-- with role 'officer' may upload, besides Admin/Komandan. The procedure "the outgoing Perwira Jaga Darat uploads" is
-- followed by the ship; the database records who uploaded.
--
-- Before: phst_daily_orders writes and phst_checklist_items INSERT were Admin/Komandan only (policies
-- phst_daily_orders_manage, phst_checklist_items_insert_manager). The import in src/app/page.tsx (importPhstPlans)
-- upserts phst_daily_orders (on conflict unit_id, activity_date), upserts phst_checklist_items (on conflict
-- daily_order_id, sequence_no; UPDATE already allowed for admin/commander/officer/operator) and inserts activity_logs
-- (already allowed for admin/commander/officer/operator).
--
-- Additive only:
--   1. phst_daily_orders: new nullable columns uploaded_by, uploaded_by_name, uploaded_at (who uploaded last, when).
--   2. private.stamp_phst_daily_order_upload() + BEFORE INSERT/UPDATE trigger: for a signed-in caller the server sets
--      uploaded_by/_name/_at (cannot be spoofed by the client), created_by on insert (kept on update), updated_at on
--      update; an officer may not move an order to another date. Calls without a person (service role, SQL editor)
--      are left as they are.
--   3. AFTER INSERT/UPDATE/DELETE audit trigger on phst_daily_orders with a NEW function
--      private.write_audit_log_with_old(): same audit_logs row as private.write_audit_log(), but an UPDATE also keeps
--      the old row (the shared function stores old data only for DELETE), so a wrong re-upload can be recovered.
--   4. New policies for role 'officer' (active, same unit):
--        phst_daily_orders_insert_officer   INSERT
--        phst_daily_orders_update_officer   UPDATE, only while the day has NO Komandan Randu (phst_commander_reviews)
--        phst_checklist_items_insert_officer INSERT, only for an order of the same unit (the existing trigger
--                                            guard_phst_checklist_items_after_review still blocks a reviewed day)
--      No DELETE for officers. Operator and viewer stay read-only for PHST. Existing policies, grants, triggers,
--      functions and rows are not changed (existing rows get NULL in the three new columns).
--
-- Rollback (reverses everything above; the three columns are dropped with their values):
--   drop policy if exists phst_checklist_items_insert_officer on public.phst_checklist_items;
--   drop policy if exists phst_daily_orders_update_officer on public.phst_daily_orders;
--   drop policy if exists phst_daily_orders_insert_officer on public.phst_daily_orders;
--   drop trigger if exists audit_phst_daily_orders on public.phst_daily_orders;
--   drop function if exists private.write_audit_log_with_old();
--   drop trigger if exists stamp_phst_daily_order_upload on public.phst_daily_orders;
--   drop function if exists private.stamp_phst_daily_order_upload();
--   alter table public.phst_daily_orders drop column if exists uploaded_at, drop column if exists uploaded_by_name,
--     drop column if exists uploaded_by;
-- Tests: supabase/tests/20261201_v220_phst_officer_upload_tests.sql (allow/deny, stamping, audit, Randu lock).

alter table public.phst_daily_orders
  add column if not exists uploaded_by uuid references public.profiles(id) on delete set null,
  add column if not exists uploaded_by_name text,
  add column if not exists uploaded_at timestamptz;

comment on column public.phst_daily_orders.uploaded_by is 'Akun yang terakhir mengunggah PHST hari ini (diisi server).';
comment on column public.phst_daily_orders.uploaded_by_name is 'Pangkat dan nama pengunggah terakhir saat mengunggah (diisi server).';
comment on column public.phst_daily_orders.uploaded_at is 'Waktu unggah PHST terakhir (diisi server).';

create or replace function private.stamp_phst_daily_order_upload()
returns trigger
language plpgsql
security definer
set search_path = ''
as $f$
declare
  v_uid uuid := (select auth.uid());
  v_actor public.profiles;
begin
  if v_uid is null then
    return new; -- no person (service role / SQL editor): keep the values as given
  end if;
  select * into v_actor from public.profiles p where p.id = v_uid;
  if tg_op = 'UPDATE' then
    if new.activity_date is distinct from old.activity_date and coalesce(v_actor.role::text, '') not in ('admin', 'commander') then
      raise exception 'Tanggal PHST tidak dapat dipindahkan.' using errcode = '42501';
    end if;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_at := now();
  else
    new.created_by := v_uid;
  end if;
  new.uploaded_by := v_uid;
  new.uploaded_by_name := nullif(btrim(concat_ws(' ', nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');
  new.uploaded_at := now();
  return new;
end;
$f$;
revoke all on function private.stamp_phst_daily_order_upload() from public, anon, authenticated;

drop trigger if exists stamp_phst_daily_order_upload on public.phst_daily_orders;
create trigger stamp_phst_daily_order_upload
  before insert or update on public.phst_daily_orders
  for each row execute function private.stamp_phst_daily_order_upload();

create or replace function private.write_audit_log_with_old()
returns trigger
language plpgsql
security definer
set search_path = ''
as $f$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
begin
  insert into public.audit_logs(unit_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (nullif(v_row->>'unit_id', '')::uuid, auth.uid(), tg_op, tg_table_name, v_row->>'id', v_old, v_new);
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$f$;
revoke all on function private.write_audit_log_with_old() from public, anon, authenticated;

drop trigger if exists audit_phst_daily_orders on public.phst_daily_orders;
create trigger audit_phst_daily_orders
  after insert or update or delete on public.phst_daily_orders
  for each row execute function private.write_audit_log_with_old();

drop policy if exists phst_daily_orders_insert_officer on public.phst_daily_orders;
create policy phst_daily_orders_insert_officer on public.phst_daily_orders
  for insert to authenticated
  with check (
    unit_id = (select private.current_unit_id())
    and (select private.current_navyhub_role()) = 'officer'
  );

drop policy if exists phst_daily_orders_update_officer on public.phst_daily_orders;
create policy phst_daily_orders_update_officer on public.phst_daily_orders
  for update to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and (select private.current_navyhub_role()) = 'officer'
    and not exists (select 1 from public.phst_commander_reviews r where r.daily_order_id = phst_daily_orders.id)
  )
  with check (
    unit_id = (select private.current_unit_id())
    and (select private.current_navyhub_role()) = 'officer'
  );

drop policy if exists phst_checklist_items_insert_officer on public.phst_checklist_items;
create policy phst_checklist_items_insert_officer on public.phst_checklist_items
  for insert to authenticated
  with check (
    unit_id = (select private.current_unit_id())
    and (select private.current_navyhub_role()) = 'officer'
    and exists (select 1 from public.phst_daily_orders o
                where o.id = phst_checklist_items.daily_order_id and o.unit_id = phst_checklist_items.unit_id)
  );
