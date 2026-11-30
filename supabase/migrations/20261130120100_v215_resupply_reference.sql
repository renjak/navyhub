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
