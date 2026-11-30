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
