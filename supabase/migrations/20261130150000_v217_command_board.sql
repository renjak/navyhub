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
