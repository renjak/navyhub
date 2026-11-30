-- =====================================================================================
-- ALNAV DMS — FUNGSI, TRIGGER DAN RPC DATABASE DEMO (web demo KABUZEN)
-- Target: HANYA proyek Supabase demo "ALNAV DMS" (rjuldxmnfljslehxzsom). JANGAN di produksi.
-- Jalankan setelah schema.sql. Dapat dijalankan ulang tanpa perintah destruktif (create or replace function/trigger).
-- Semua pemanggilan datang dari proxy server /api/demo dengan service_role, sehingga
-- auth.uid() kosong: helper di bawah memakai DEMO_USER_ID (KABUZEN, admin) dan DEMO_UNIT_ID.
-- RPC yang dapat dipanggil service_role: personnel_directory, admin_update_account,
-- report_maintenance_fault, demo_invite_user, demo_manage_user, demo_ensure_today.
-- demo_reset() tidak diberikan ke peran API mana pun (hanya dari SQL editor sebagai pemilik).
-- =====================================================================================

do $guard$
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null or to_regproc('public.ingest_vessel_gps') is not null then
    raise exception 'STOP: database ini tampak seperti PRODUKSI ALNAV DMS.';
  end if;
  if to_regclass('public.demo_meta') is null then
    raise exception 'STOP: public.demo_meta tidak ada. Jalankan schema.sql demo lebih dulu (dan hanya di proyek demo).';
  end if;
end
$guard$;

-- ===================== helper (identitas demo, tanggal WIB) =====================
create or replace function private.demo_unit_id() returns uuid
language sql immutable set search_path = '' as $$ select '6440d3a0-0000-4000-8000-000000000644'::uuid $$;

create or replace function private.demo_user_id() returns uuid
language sql stable set search_path = '' as $$ select coalesce((select auth.uid()), '6440d3a0-0000-4000-8000-0000000000a1'::uuid) $$;

create or replace function private.demo_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Jakarta')::date $$;

create or replace function private.demo_day(p_offset integer) returns date
language sql stable set search_path = '' as $$ select private.demo_today() + p_offset $$;

/* Waktu relatif terhadap tengah malam WIB hari ini (ms), tidak pernah melewati now(). Dipakai seed. */
create or replace function private.demo_ts(p_ms bigint) returns timestamptz
language sql stable set search_path = '' as $$
  select least((private.demo_today()::timestamp at time zone 'Asia/Jakarta') + make_interval(secs => p_ms / 1000.0), now())
$$;

/* Pengganti helper produksi: dengan service_role (auth.uid() kosong) bertindak sebagai KABUZEN. */
create or replace function private.current_unit_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.unit_id from public.profiles p where p.id = private.demo_user_id() and p.is_active = true),
    case when (select auth.uid()) is null then private.demo_unit_id() end)
$$;

create or replace function private.current_navyhub_role() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.role::text from public.profiles p where p.id = private.demo_user_id() and p.is_active = true),
    case when (select auth.uid()) is null then 'admin' end)
$$;

create or replace function private.current_department_code() returns text
language sql stable security definer set search_path = '' as $$
  select p.department_code from public.profiles p where p.id = private.demo_user_id() and p.is_active = true
$$;

create or replace function private.is_unit_manager() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.current_navyhub_role() in ('admin','commander'), false)
$$;

create or replace function private.can_operate_unit() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.current_navyhub_role() in ('admin','commander','officer','operator'), false)
$$;

create or replace function private.can_access_stock_class(p_class text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_class, '') = ''
      or exists (select 1 from public.profiles p
                 where p.id = private.demo_user_id() and p.is_active
                   and (p.role::text in ('admin','commander') or p_class = any(p.stock_classes)))
$$;

/* Urutan kondisi aset: Baik < Perlu Perhatian < Rusak Ringan < Rusak Berat (teks lain = Baik). */
create or replace function private.condition_rank(p_label text) returns integer
language sql immutable set search_path = '' as $$
  select case lower(btrim(coalesce(p_label, '')))
           when 'perlu perhatian' then 1 when 'rusak ringan' then 2 when 'rusak berat' then 3 else 0 end
$$;

-- ===================== trigger bisnis (sama dengan produksi, disesuaikan untuk demo) =====================
create or replace function private.sync_profile_stock_classes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.stock_classes is distinct from old.stock_classes then
    new.can_access_class_v := 'V' = any(new.stock_classes);
  elsif new.can_access_class_v is distinct from old.can_access_class_v then
    if new.can_access_class_v then
      new.stock_classes := array(select distinct unnest(new.stock_classes || array['V']));
    else
      new.stock_classes := array_remove(new.stock_classes, 'V');
    end if;
  end if;
  return new;
end;
$$;

create or replace function private.write_audit_log() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb; v_new jsonb; v_unit uuid; v_id text;
begin
  if (tg_op = 'DELETE') then
    v_old := to_jsonb(old); v_unit := nullif(v_old->>'unit_id','')::uuid; v_id := v_old->>'id';
  else
    v_new := to_jsonb(new); v_unit := nullif(v_new->>'unit_id','')::uuid; v_id := v_new->>'id';
  end if;
  insert into public.audit_logs(unit_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (v_unit, private.demo_user_id(), tg_op, tg_table_name, v_id, v_old, v_new);
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

create or replace function private.fill_watch_officer_identity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o public.personnel; n public.personnel;
begin
  if tg_op = 'UPDATE'
     and new.old_watch_personnel_id is not distinct from old.old_watch_personnel_id
     and new.new_watch_personnel_id is not distinct from old.new_watch_personnel_id then
    new.old_watch_name := old.old_watch_name; new.old_watch_rank := old.old_watch_rank; new.old_watch_nrp := old.old_watch_nrp;
    new.new_watch_name := old.new_watch_name; new.new_watch_rank := old.new_watch_rank; new.new_watch_nrp := old.new_watch_nrp;
    return new;
  end if;
  if new.old_watch_personnel_id is null and new.new_watch_personnel_id is null then return new; end if;
  select * into o from public.personnel where id = new.old_watch_personnel_id and unit_id = new.unit_id;
  select * into n from public.personnel where id = new.new_watch_personnel_id and unit_id = new.unit_id;
  if o.id is null or n.id is null then
    raise exception 'Perwira Jaga tidak ditemukan pada personel unit ini' using errcode = '23503';
  end if;
  if nullif(btrim(o.rank_title), '') is null or nullif(btrim(o.nrp), '') is null
     or nullif(btrim(n.rank_title), '') is null or nullif(btrim(n.nrp), '') is null then
    raise exception 'Lengkapi pangkat dan NRP kedua Perwira Jaga di PERSONEL sebelum menetapkan jaga.' using errcode = '23514';
  end if;
  new.old_watch_name := o.full_name; new.old_watch_rank := o.rank_title; new.old_watch_nrp := o.nrp;
  new.new_watch_name := n.full_name; new.new_watch_rank := n.rank_title; new.new_watch_nrp := n.nrp;
  return new;
end;
$$;

/* Varian demo: pelaku = KABUZEN (admin) saat lewat service_role. Produksi hanya mengizinkan
   role commander; di demo admin juga boleh karena setiap pengunjung adalah KABUZEN
   (keputusan pemilik: KABUZEN dapat memakai tampilan Paga dan Komandan). */
create or replace function private.guard_daily_watch_report() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := private.demo_user_id();
  actor_role text;
begin
  select p.role::text into actor_role from public.profiles p where p.id = v_actor and p.is_active;

  if tg_op = 'INSERT' then
    if (select auth.uid()) is not null and new.created_by is distinct from (select auth.uid()) then
      raise exception 'Pembuat laporan harus sama dengan pengguna yang masuk.';
    end if;
    if new.approval_text is not null or new.approved_by is not null or new.approved_at is not null then
      raise exception 'Laporan tidak dapat disetujui saat dibuat.';
    end if;
    return new;
  end if;

  if old.approved_at is not null then
    raise exception 'Laporan jaga yang sudah disetujui tidak dapat diubah.';
  end if;

  if new.approval_text is distinct from old.approval_text then
    if coalesce(actor_role, '') not in ('commander', 'admin') or new.approval_text is distinct from 'APPROVED' then
      raise exception 'Hanya akun Komandan yang dapat menyetujui laporan.';
    end if;
    new.approved_by := v_actor;
    new.approved_at := now();
    new.status := 'approved';
  else
    new.approved_by := old.approved_by;
    new.approved_at := old.approved_at;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

/* Mesin saldo stok (salinan persis produksi). BBM/Air Tawar = tangki (not_applicable, kapasitas);
   kategori lain wajib ready/unready. movement_type 'adjustment' tidak mengubah saldo. */
create or replace function public.apply_stock_movement_balance() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_category text;
  v_ready numeric(14,2);
  v_unready numeric(14,2);
  v_capacity numeric(14,2);
  v_delta numeric(14,2);
begin
  select category, stock_ready, stock_unready, capacity_liters
    into v_category, v_ready, v_unready, v_capacity
  from public.inventory_items
  where id = new.item_id and unit_id = new.unit_id and is_active = true
  for update;

  if not found then
    raise exception 'Item persediaan tidak ditemukan atau tidak aktif';
  end if;

  v_delta := case when new.movement_type = 'inbound' then new.quantity
                  when new.movement_type = 'outbound' then -new.quantity
                  else 0 end;

  if v_category in ('BBM','Air Tawar') then
    if new.condition_status <> 'not_applicable' then
      raise exception 'Status kondisi tidak berlaku untuk BBM/Air Tawar';
    end if;
    if v_ready + v_delta < 0 then
      raise exception 'Stok tidak mencukupi';
    end if;
    if v_capacity is not null and v_ready + v_delta > v_capacity then
      raise exception 'Transaksi melebihi kapasitas maksimum';
    end if;
    update public.inventory_items set stock_ready = v_ready + v_delta, updated_at = now()
      where id = new.item_id;
  else
    if new.condition_status not in ('ready','unready') then
      raise exception 'Pilih kondisi stok amunisi';
    end if;
    if new.condition_status = 'ready' then
      if v_ready + v_delta < 0 then raise exception 'Stok siap tidak mencukupi'; end if;
      update public.inventory_items set stock_ready = v_ready + v_delta, updated_at = now()
        where id = new.item_id;
    else
      if v_unready + v_delta < 0 then raise exception 'Stok tidak siap tidak mencukupi'; end if;
      update public.inventory_items set stock_unready = v_unready + v_delta, updated_at = now()
        where id = new.item_id;
    end if;
  end if;
  return new;
end;
$$;

-- ===================== P1 Komandan Randu (varian demo) =====================
/* Nama fungsi/trigger, kode galat dan pesan sama dengan migrasi produksi
   20261129150000_phst_commander_reviews.sql. Perbedaan demo: bila auth.uid() kosong
   (service_role lewat proxy), peninjau = reviewed_by atau DEMO_USER_ID (KABUZEN). */
create or replace function private.prepare_phst_commander_review() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor public.profiles;
  v_order public.phst_daily_orders;
  v_total integer;
  v_pending integer;
begin
  if v_uid is not null then
    new.reviewed_by := coalesce(new.reviewed_by, v_uid);
    if new.reviewed_by is distinct from v_uid then
      raise exception 'Komandan Randu hanya dapat dicatat atas nama akun sendiri.' using errcode = '42501';
    end if;
  else
    new.reviewed_by := coalesce(new.reviewed_by, private.demo_user_id());
  end if;

  select * into v_actor from public.profiles p where p.id = new.reviewed_by;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander') then
    raise exception 'Hanya Komandan atau Admin yang dapat melakukan Komandan Randu.' using errcode = '42501';
  end if;

  -- Kunci baris order: diserialkan dengan perubahan ceklis yang berjalan bersamaan.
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

/* Randu final untuk semua peran, termasuk service_role dan SQL editor. */
create or replace function private.block_phst_commander_review_changes() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Komandan Randu bersifat final dan tidak dapat diubah atau dihapus.' using errcode = '42501';
end;
$$;

/* Ceklis terkunci setelah Randu (INSERT/UPDATE/DELETE). FOR KEY SHARE pada order menunggu
   Randu yang sedang berjalan (FOR UPDATE) sehingga pemeriksaan melihat Randu yang sudah commit. */
create or replace function private.guard_phst_checklist_items_after_review() returns trigger
language plpgsql security definer set search_path = '' as $$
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

-- ===================== batas baris & pemangkasan audit (khusus demo) =====================
create or replace function private.demo_row_cap() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_count bigint;
  v_cap bigint := coalesce(nullif(tg_argv[0], '')::bigint, 5000);
begin
  execute format('select count(*) from %I.%I', tg_table_schema, tg_table_name) into v_count;
  if v_count > v_cap then
    raise exception 'Batas data demo tercapai (% baris pada %). Data demo perlu di-reset oleh pengelola.', v_cap, tg_table_name
      using errcode = 'P0001';
  end if;
  return null;
end;
$$;

create or replace function private.demo_prune_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.audit_logs where id <= (select max(id) from public.audit_logs) - 5000;
  return null;
end;
$$;

-- ===================== pemasangan trigger =====================
create or replace trigger audit_activity_logs after insert or delete or update on public.activity_logs for each row execute function private.write_audit_log();
create or replace trigger audit_checklist_runs after insert or delete or update on public.checklist_runs for each row execute function private.write_audit_log();
create or replace trigger fill_watch_officer_identity before insert or update on public.daily_watch_assignments for each row execute function private.fill_watch_officer_identity();
create or replace trigger guard_daily_watch_report_changes before insert or update on public.daily_watch_reports for each row execute function private.guard_daily_watch_report();
create or replace trigger audit_maintenance_records after insert or delete or update on public.maintenance_records for each row execute function private.write_audit_log();
create or replace trigger sync_profile_stock_classes before insert or update on public.profiles for each row execute function private.sync_profile_stock_classes();
create or replace trigger audit_sea_watch_rotations after insert or delete or update on public.sea_watch_rotations for each row execute function private.write_audit_log();
create or replace trigger audit_stock_movements after insert or delete or update on public.stock_movements for each row execute function private.write_audit_log();
create or replace trigger trg_apply_stock_movement_balance before insert on public.stock_movements for each row execute function public.apply_stock_movement_balance();

create or replace trigger prepare_phst_commander_review before insert on public.phst_commander_reviews for each row execute function private.prepare_phst_commander_review();
create or replace trigger guard_phst_commander_review_immutable before update or delete on public.phst_commander_reviews for each row execute function private.block_phst_commander_review_changes();
create or replace trigger audit_phst_commander_reviews after insert or update or delete on public.phst_commander_reviews for each row execute function private.write_audit_log();
create or replace trigger guard_phst_checklist_items_after_review before insert or update or delete on public.phst_checklist_items for each row execute function private.guard_phst_checklist_items_after_review();

create or replace trigger demo_prune_audit after insert on public.audit_logs for each statement execute function private.demo_prune_audit();

do $caps$
declare t text;
begin
  foreach t in array array['profiles','personnel','inventory_items','stock_movements','maintenance_assets','maintenance_records',
                           'activity_logs','phst_daily_orders','phst_checklist_items','phst_commander_reviews','sea_watch_rotations',
                           'daily_watch_assignments','daily_watch_reports'] loop
    execute format('create or replace trigger demo_row_cap after insert on public.%I for each statement execute function private.demo_row_cap(%L)', t, '5000');
  end loop;
end
$caps$;

-- ===================== RPC dengan tanda tangan produksi =====================
create or replace function public.personnel_directory()
returns table(id uuid, unit_id uuid, roster_period date, sequence_no integer, full_name text, rank_title text, nrp text, "position" text,
              department_code text, has_nrp boolean, created_at timestamp with time zone, updated_at timestamp with time zone)
language sql stable security definer set search_path = '' as $$
  select p.id, p.unit_id, p.roster_period, p.sequence_no, p.full_name, p.rank_title, p.nrp, p.position,
         p.department_code, (nullif(btrim(p.nrp), '') is not null), p.created_at, p.updated_at
  from public.personnel p
  where p.unit_id = (select private.current_unit_id())
  order by p.sequence_no
$$;

/* Varian demo: tanpa pemeriksaan auth (pelaku = KABUZEN); tetap menolak akun KABUZEN sendiri dan akun admin. */
create or replace function public.admin_update_account(p_profile_id uuid, p_role text, p_department_code text, p_is_department_head boolean, p_stock_classes text[], p_is_active boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  actor public.profiles;
  target public.profiles;
  v_dept text := nullif(upper(btrim(coalesce(p_department_code, ''))), '');
begin
  select * into actor from public.profiles where id = private.demo_user_id();
  if actor.id is null or actor.unit_id is null then
    raise exception 'Akun Admin demo tidak ditemukan.' using errcode = '42501';
  end if;
  select * into target from public.profiles where id = p_profile_id for update;
  if target.id is null or target.unit_id is distinct from actor.unit_id then
    raise exception 'Akun tidak ditemukan pada unit ini.' using errcode = 'P0002';
  end if;
  if target.id = actor.id or target.id = '6440d3a0-0000-4000-8000-0000000000a1'::uuid or target.role::text = 'admin' then
    raise exception 'Akun Admin tidak dapat diubah di sini.' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('viewer', 'operator', 'officer', 'commander') then
    raise exception 'Peran tidak diizinkan.' using errcode = '22023';
  end if;
  if v_dept is not null and v_dept not in ('OPS', 'SIN', 'EKA', 'LOG') then
    raise exception 'Departemen tidak dikenal.' using errcode = '22023';
  end if;
  if coalesce(p_is_department_head, false) and v_dept is null then
    raise exception 'Kepala Departemen harus memiliki departemen.' using errcode = '22023';
  end if;
  if p_stock_classes is not null and not (p_stock_classes <@ array['I','III','IV','V','VIII','IX']) then
    raise exception 'Kelas stok tidak valid.' using errcode = '22023';
  end if;
  update public.profiles set
    role = p_role::public.navyhub_role,
    department_code = v_dept,
    is_department_head = coalesce(p_is_department_head, false) and v_dept is not null,
    stock_classes = coalesce(p_stock_classes, stock_classes),
    is_active = coalesce(p_is_active, is_active),
    updated_at = now()
  where id = p_profile_id;
  insert into public.audit_logs (unit_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (actor.unit_id, actor.id, 'admin_update_account', 'profiles', p_profile_id::text,
    jsonb_build_object('role', target.role, 'department_code', target.department_code, 'is_department_head', target.is_department_head, 'stock_classes', target.stock_classes, 'is_active', target.is_active),
    (select jsonb_build_object('role', p.role, 'department_code', p.department_code, 'is_department_head', p.is_department_head, 'stock_classes', p.stock_classes, 'is_active', p.is_active) from public.profiles p where p.id = p_profile_id));
end;
$$;

/* P11 (varian demo). Kode galat, pesan dan langkah sama dengan migrasi produksi
   20261129150100_report_maintenance_fault.sql. Perbedaan demo: pelapor = DEMO_USER_ID bila
   auth.uid() kosong; unit = DEMO_UNIT_ID. Menyimpan laporan dan menaikkan kondisi aset
   (tidak pernah menurunkan); perubahan kondisi dicatat di audit_logs. */
create or replace function public.report_maintenance_fault(
  p_issue text,
  p_priority text default 'sedang',
  p_asset_id uuid default null,
  p_part_code text default null,
  p_part_name text default null,
  p_category text default null,
  p_location text default null,
  p_report_date date default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.demo_user_id();
  v_unit uuid := private.demo_unit_id();
  v_actor public.profiles;
  v_issue text := btrim(coalesce(p_issue, ''));
  v_priority text := lower(btrim(coalesce(p_priority, 'sedang')));
  v_code text := nullif(upper(btrim(coalesce(p_part_code, ''))), '');
  v_category text := nullif(upper(btrim(coalesce(p_category, ''))), '');
  v_today date := private.demo_today();
  v_report_date date := coalesce(p_report_date, private.demo_today());
  v_asset public.maintenance_assets;
  v_created boolean := false;
  v_target text;
  v_new_condition text;
  v_record_id uuid;
begin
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

  v_target := case v_priority when 'rendah' then 'Perlu Perhatian' when 'sedang' then 'Rusak Ringan' when 'tinggi' then 'Rusak Berat' end;
  if v_target is null then
    raise exception 'Prioritas tidak dikenal (gunakan rendah, sedang, atau tinggi).' using errcode = '22023';
  end if;
  if v_report_date > v_today then
    raise exception 'Tanggal laporan tidak boleh melewati hari ini (WIB).' using errcode = '22023';
  end if;

  if p_asset_id is not null then
    select * into v_asset from public.maintenance_assets a where a.id = p_asset_id and a.unit_id = v_unit for update;
    if v_asset.id is null then
      raise exception 'Aset tidak ditemukan pada unit ini.' using errcode = '22023';
    end if;
  elsif v_code is not null then
    if v_code !~ '^3D-[A-Z0-9][A-Z0-9_-]{0,39}$' then
      raise exception 'Kode bagian 3D tidak valid.' using errcode = '22023';
    end if;
    select * into v_asset from public.maintenance_assets a where a.unit_id = v_unit and a.asset_code = v_code for update;
    if v_asset.id is null then
      if v_category is null or v_category not in ('SEWACO', 'PLATFORM') then
        raise exception 'Kategori aset harus SEWACO atau PLATFORM.' using errcode = '22023';
      end if;
      insert into public.maintenance_assets (unit_id, asset_code, asset_name, category, location_label, condition_label, is_active)
      values (v_unit, v_code, coalesce(nullif(btrim(p_part_name), ''), v_code), v_category, nullif(btrim(p_location), ''), 'Baik', true)
      on conflict (unit_id, asset_code) do nothing;
      v_created := found;
      select * into v_asset from public.maintenance_assets a where a.unit_id = v_unit and a.asset_code = v_code for update;
    end if;
  end if;

  insert into public.maintenance_records (unit_id, asset_id, report_date, issue_description, status, reported_by, department_code)
  values (v_unit, v_asset.id, v_report_date, v_issue, 'reported', v_uid, v_asset.department_code)
  returning id into v_record_id;

  if v_asset.id is not null then
    v_new_condition := case when private.condition_rank(v_target) > private.condition_rank(v_asset.condition_label)
                            then v_target else v_asset.condition_label end;
    update public.maintenance_assets set condition_label = v_new_condition, updated_at = now() where id = v_asset.id;
    insert into public.audit_logs (unit_id, actor_id, action, table_name, record_id, old_data, new_data)
    values (v_unit, v_uid, 'report_maintenance_fault', 'maintenance_assets', v_asset.id::text,
      case when v_created then null else jsonb_build_object('condition_label', v_asset.condition_label) end,
      jsonb_build_object('condition_label', v_new_condition, 'priority', v_priority,
                         'maintenance_record_id', v_record_id, 'asset_created', v_created));
  end if;

  return v_record_id;
end;
$$;

-- ===================== fungsi khusus demo =====================
/* Emulasi edge function admin-invite-user: validasi sama, tanpa email/akun auth.
   Alamat email TIDAK disimpan. Mengembalikan {success, profile, message} atau {success:false, error}. */
create or replace function public.demo_invite_user(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  all_classes text[] := array['I','III','IV','V','VIII','IX'];
  v_email text := lower(btrim(coalesce(p->>'email', '')));
  v_name text := btrim(coalesce(p->>'full_name', ''));
  v_rank text := nullif(btrim(coalesce(p->>'rank_title', '')), '');
  v_dept text := nullif(upper(btrim(coalesce(p->>'department_code', ''))), '');
  v_role text := lower(btrim(coalesce(nullif(p->>'role', ''), 'viewer')));
  v_head boolean := coalesce(p->'is_department_head' = 'true'::jsonb, false);
  v_classv boolean := coalesce(p->'can_access_class_v' = 'true'::jsonb, false);
  v_req text[];
  v_classes text[];
  v_row public.profiles;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    return jsonb_build_object('success', false, 'error', 'Permintaan tidak valid');
  end if;
  if jsonb_typeof(p->'stock_classes') = 'array' then
    select coalesce(array_agg(upper(btrim(x))), '{}') into v_req from jsonb_array_elements_text(p->'stock_classes') as x;
    if exists (select 1 from unnest(v_req) c where not (c = any(all_classes))) then
      return jsonb_build_object('success', false, 'error', 'Kelas stok tidak valid');
    end if;
    v_classes := array(select c from unnest(all_classes) with ordinality u(c, o) where c = any(v_req) order by o);
  else
    v_classes := array(select c from unnest(all_classes) with ordinality u(c, o) where c <> 'V' or v_classv order by o);
  end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 254 then
    return jsonb_build_object('success', false, 'error', 'Email tidak valid');
  end if;
  if char_length(v_name) < 3 or char_length(v_name) > 120 then
    return jsonb_build_object('success', false, 'error', 'Nama lengkap wajib diisi (3–120 karakter)');
  end if;
  if v_rank is not null and char_length(v_rank) > 120 then
    return jsonb_build_object('success', false, 'error', 'Pangkat terlalu panjang (maksimal 120 karakter)');
  end if;
  if v_dept is not null and v_dept not in ('OPS','SIN','EKA','LOG') then
    return jsonb_build_object('success', false, 'error', 'Departemen tidak valid');
  end if;
  if v_role not in ('officer','operator','viewer') then
    return jsonb_build_object('success', false, 'error', 'Peran akun tidak diizinkan');
  end if;
  if v_head and v_dept is null then
    return jsonb_build_object('success', false, 'error', 'Kepala departemen harus memiliki departemen');
  end if;

  insert into public.profiles (id, full_name, rank_title, unit_id, role, is_active, department_code, is_department_head, stock_classes)
  values (gen_random_uuid(), v_name, v_rank, private.demo_unit_id(), v_role::public.navyhub_role, true, v_dept, v_head, v_classes)
  returning * into v_row;

  insert into public.audit_logs (unit_id, actor_id, action, table_name, record_id, new_data)
  values (v_row.unit_id, private.demo_user_id(), 'invite_department_user', 'profiles', v_row.id::text,
          jsonb_build_object('full_name', v_row.full_name, 'role', v_row.role, 'department_code', v_row.department_code,
                             'is_department_head', v_row.is_department_head, 'stock_classes', v_row.stock_classes, 'demo', true));

  return jsonb_build_object('success', true, 'message', 'Akun demo dibuat (tanpa email undangan).',
    'profile', jsonb_build_object('id', v_row.id, 'full_name', v_row.full_name, 'rank_title', v_row.rank_title, 'unit_id', v_row.unit_id,
      'role', v_row.role, 'is_active', v_row.is_active, 'department_code', v_row.department_code,
      'is_department_head', v_row.is_department_head, 'can_access_class_v', v_row.can_access_class_v, 'stock_classes', v_row.stock_classes));
end;
$$;

/* Emulasi edge function admin-manage-user. delete: hapus permanen bila tidak ada catatan terkait
   (dan bukan akun bawaan demo), selain itu is_active=false; restore: is_active=true.
   Kunci hasil "result" sama dengan yang dibaca AdminAccess.tsx. */
create or replace function public.demo_manage_user(p_profile_id uuid, p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_action text := lower(btrim(coalesce(p_action, '')));
  t public.profiles;
  v_linked boolean := false;
  v_seeded boolean;
  l record;
begin
  if v_action not in ('delete','restore') or p_profile_id is null then
    return jsonb_build_object('success', false, 'error', 'Permintaan tidak valid');
  end if;
  if p_profile_id = private.demo_user_id() or p_profile_id = '6440d3a0-0000-4000-8000-0000000000a1'::uuid then
    return jsonb_build_object('success', false, 'error', 'Akun Admin Anda sendiri tidak dapat dihapus');
  end if;
  select * into t from public.profiles where id = p_profile_id for update;
  if t.id is null or t.unit_id is distinct from private.demo_unit_id() then
    return jsonb_build_object('success', false, 'error', 'Akun tidak ditemukan pada unit ini');
  end if;
  if t.role::text = 'admin' then
    return jsonb_build_object('success', false, 'error', 'Akun Admin tidak dapat dihapus di sini');
  end if;

  if v_action = 'restore' then
    update public.profiles set is_active = true, updated_at = now() where id = t.id;
    insert into public.audit_logs (unit_id, actor_id, action, table_name, record_id, old_data, new_data)
    values (t.unit_id, private.demo_user_id(), 'admin_restore_account', 'profiles', t.id::text,
            jsonb_build_object('full_name', t.full_name, 'is_active', t.is_active), jsonb_build_object('is_active', true));
    return jsonb_build_object('success', true, 'result', 'restored');
  end if;

  for l in select * from (values
      ('activity_logs','created_by'), ('activity_logs','verified_by'), ('checklist_runs','performed_by'), ('checklists','created_by'),
      ('daily_watch_assignments','selected_by'), ('daily_watch_reports','created_by'), ('daily_watch_reports','approved_by'),
      ('maintenance_records','reported_by'), ('maintenance_records','assigned_to'), ('phst_execution_records','executed_by'),
      ('phst_schedule_items','created_by'), ('phst_templates','created_by'), ('phst_verifications','verified_by'),
      ('phst_checklist_items','checked_by'), ('phst_daily_orders','created_by'), ('phst_commander_reviews','reviewed_by'),
      ('sea_watch_rotations','set_by'), ('stock_movements','recorded_by'), ('stock_movements','approved_by'), ('audit_logs','actor_id')
    ) as x(tbl, col) loop
    execute format('select exists (select 1 from public.%I where %I = $1)', l.tbl, l.col) into v_linked using t.id;
    exit when v_linked;
  end loop;
  v_seeded := t.id::text like '6440d3a0-0000-4000-8000-%';

  if v_linked or v_seeded then
    update public.profiles set is_active = false, updated_at = now() where id = t.id;
    insert into public.audit_logs (unit_id, actor_id, action, table_name, record_id, old_data, new_data)
    values (t.unit_id, private.demo_user_id(), 'admin_remove_account_keep_history', 'profiles', t.id::text,
            jsonb_build_object('full_name', t.full_name, 'is_active', t.is_active), jsonb_build_object('is_active', false));
    return jsonb_build_object('success', true, 'result', 'disabled',
      'message', 'Akun ini memiliki riwayat catatan, jadi riwayatnya disimpan. Akun dinonaktifkan.');
  end if;

  insert into public.audit_logs (unit_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (t.unit_id, private.demo_user_id(), 'admin_delete_account', 'profiles', t.id::text,
          jsonb_build_object('full_name', t.full_name, 'is_active', t.is_active), jsonb_build_object('deleted', true));
  delete from public.profiles where id = t.id;
  return jsonb_build_object('success', true, 'result', 'deleted');
end;
$$;

/* Membuat logbook PHST hari ini (WIB) bila belum ada: order + 12 butir Bagian C (pending) +
   log A/B/C/D/F, papan Jaga Laut hari ini, serah terima Perwira Jaga hari ini, dan laporan jaga
   kemarin (seperti job produksi 08.00 WIB). Idempoten; aman dipanggil berulang/bersamaan. */
create or replace function public.demo_ensure_today() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_unit uuid := private.demo_unit_id();
  v_today date := private.demo_today();
  v_daynum integer := private.demo_today() - date '2000-01-01';
  v_n integer;
  v_variants integer;
  r private.demo_duty_roster;
  v_prev private.demo_duty_roster;
  v_order uuid;
  v_created boolean := false;
  v_report integer := 0;
  v_setter uuid;
begin
  perform pg_advisory_xact_lock(6440644);
  select count(*) into v_n from private.demo_duty_roster;
  if v_n = 0 then
    raise exception 'Templat demo belum diisi; jalankan supabase/demo/seed.sql.';
  end if;
  select * into r from private.demo_duty_roster where idx = v_daynum % v_n;
  select * into v_prev from private.demo_duty_roster where idx = (v_daynum - 1) % v_n;
  select id into v_setter from public.profiles where id = r.officer_profile_id and is_active;
  v_setter := coalesce(v_setter, private.demo_user_id());

  select id into v_order from public.phst_daily_orders where unit_id = v_unit and activity_date = v_today;
  if v_order is null then
    insert into public.phst_daily_orders (unit_id, activity_date, duty_officer, duty_officer_nrp, duty_division, duty_nco, duty_messenger,
                                          duty_attire, situation, readiness_level, main_task, source_file, source_verified, created_by)
    values (v_unit, v_today, r.duty_officer, r.duty_officer_nrp, r.duty_division, r.duty_nco, r.duty_messenger,
            r.duty_attire, r.situation, r.readiness_level, r.main_task, r.source_file, true, private.demo_user_id())
    returning id into v_order;
    insert into public.phst_checklist_items (unit_id, daily_order_id, sequence_no, scheduled_time, activity_text)
    select v_unit, v_order, t.seq, t.scheduled_time, t.activity_text from private.demo_phst_template t order by t.seq;
    select greatest(count(distinct variant), 1) into v_variants from private.demo_day_logs;
    insert into public.activity_logs (unit_id, activity_date, activity_time, title, description, category, status, created_by, department_code)
    select v_unit, v_today, l.activity_time, l.title, l.description, l.category, 'draft', private.demo_user_id(),
           case when l.category = 'D. KHUSUS' and l.title in ('OPS','SIN','EKA','LOG') then l.title end
    from private.demo_day_logs l where l.variant = v_daynum % v_variants order by l.sort;
    v_created := true;
  end if;

  if not exists (select 1 from public.sea_watch_rotations where unit_id = v_unit and duty_date = v_today) then
    insert into public.sea_watch_rotations (unit_id, duty_date, watch_code, division, set_by)
    select v_unit, v_today, w.code, (array['A','B','C'])[((w.i - 1 + v_daynum % 3) % 3) + 1], v_setter
    from (values (1, 'PH-MH'), (2, 'PT-DH'), (3, 'SH-LM')) as w(i, code);
  end if;

  begin
    insert into public.daily_watch_assignments (unit_id, duty_date, duty_role, selected_by, watch_type, old_watch_personnel_id, new_watch_personnel_id, handover_notes)
    values (v_unit, v_today, 'Perwira Jaga', v_setter, 'Jaga Darat', v_prev.personnel_id, r.personnel_id,
            'Serah terima jaga berjalan lancar; inventaris pos jaga lengkap (demo)')
    on conflict (unit_id, duty_date) do nothing;
  exception when others then
    raise notice 'demo_ensure_today: serah terima jaga dilewati (%).', sqlerrm;
  end;

  begin
    insert into public.daily_watch_reports (unit_id, duty_date, assignment_id, report_data, created_by, status)
    select a.unit_id, a.duty_date, a.id,
           jsonb_build_object(
             'watch_assignment', to_jsonb(a),
             'activity_logs', coalesce((select jsonb_agg(to_jsonb(al) order by al.activity_time nulls last, al.created_at)
                                        from public.activity_logs al where al.unit_id = a.unit_id and al.activity_date = a.duty_date), '[]'::jsonb),
             'checklists', '[]'::jsonb),
           a.selected_by, 'draft'
    from public.daily_watch_assignments a
    where a.unit_id = v_unit and a.duty_date = v_today - 1
    on conflict (unit_id, duty_date) do nothing;
    get diagnostics v_report = row_count;
  exception when others then
    raise notice 'demo_ensure_today: laporan jaga kemarin dilewati (%).', sqlerrm;
  end;

  return jsonb_build_object('date', v_today, 'daily_order_id', v_order, 'created', v_created, 'report_created', v_report > 0);
end;
$$;

/* Reset penuh data demo: kosongkan semua tabel demo lalu isi ulang dari private.demo_seed()
   (dibuat oleh seed.sql). HANYA dari SQL editor (pemilik); tidak diberikan ke peran API mana pun. */
create or replace function public.demo_reset() returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_other boolean;
  v_counts jsonb := '{}'::jsonb;
  v_n bigint;
  t text;
begin
  if to_regclass('public.demo_meta') is null or to_regclass('private.vessel_gps_ingest_config') is not null then
    raise exception 'STOP: demo_reset hanya untuk database demo (tabel demo_meta tidak ada atau ada objek produksi).';
  end if;
  select exists (select 1 from public.units where id <> private.demo_unit_id()) into v_other;
  if v_other then
    raise exception 'STOP: ada unit selain unit demo; reset dibatalkan.';
  end if;
  if to_regprocedure('private.demo_seed()') is null then
    raise exception 'private.demo_seed() belum ada; jalankan supabase/demo/seed.sql.';
  end if;
  truncate table public.phst_commander_reviews, public.phst_checklist_items, public.phst_daily_orders, public.activity_logs,
    public.sea_watch_rotations, public.daily_watch_reports, public.daily_watch_assignments, public.checklist_responses,
    public.checklist_runs, public.checklist_items, public.checklists, public.phst_verifications, public.phst_execution_records,
    public.phst_schedule_items, public.phst_templates, public.maintenance_records, public.maintenance_assets, public.stock_movements,
    public.inventory_items, public.personnel, public.profiles, public.audit_logs, public.departments, public.units
    restart identity;
  execute 'select private.demo_seed()';
  perform public.demo_ensure_today();
  insert into public.demo_meta (id, is_demo) values (1, true) on conflict (id) do nothing;
  foreach t in array array['units','departments','profiles','personnel','inventory_items','stock_movements','maintenance_assets',
                           'maintenance_records','phst_daily_orders','phst_checklist_items','phst_commander_reviews','activity_logs',
                           'sea_watch_rotations','daily_watch_assignments','daily_watch_reports','audit_logs'] loop
    execute format('select count(*) from public.%I', t) into v_n;
    v_counts := v_counts || jsonb_build_object(t, v_n);
  end loop;
  return jsonb_build_object('ok', true, 'today', private.demo_today(), 'counts', v_counts);
end;
$$;

-- ===================== hak eksekusi =====================
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated, service_role;
revoke all on function public.demo_reset() from service_role;
revoke all on function public.apply_stock_movement_balance() from service_role;

grant execute on function public.personnel_directory() to service_role;
grant execute on function public.admin_update_account(uuid, text, text, boolean, text[], boolean) to service_role;
grant execute on function public.report_maintenance_fault(text, text, uuid, text, text, text, text, date) to service_role;
grant execute on function public.demo_invite_user(jsonb) to service_role;
grant execute on function public.demo_manage_user(uuid, text) to service_role;
grant execute on function public.demo_ensure_today() to service_role;
