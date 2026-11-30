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
