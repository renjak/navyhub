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
