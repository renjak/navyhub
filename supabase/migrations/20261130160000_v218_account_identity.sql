-- ALNAV DMS 2.1.8 - Admin edits the account name and rank (profiles.full_name, profiles.rank_title).
-- Owner request (30 Nov 2026, verbatim): "Di web maupun di aplikasi, nama akun dan pangkat dapat di edit oleh admin,
-- kalau di web oleh user yang aktif pakai web nya". In the app (login) only the active Admin may change them; in the web
-- demo the active web user is the demo Admin (supabase/demo/v218.sql, same signature, rules and messages).
-- Also from the owner: only the Admin is ever asked for GPS. This migration has nothing to do with location.
--
-- Why a function: profiles grants UPDATE only on (role, updated_at) to authenticated and the only UPDATE policy is
-- the main-admin role policy, so a direct .update({ full_name, rank_title }) is refused ("permission denied"). This
-- SECURITY DEFINER function (same pattern as 20261126140222_admin_update_account.sql) checks that the caller is the
-- ACTIVE Admin of the same unit, normalises and validates the input, changes ONLY full_name, rank_title and
-- updated_at, and writes one audit_logs row. Column grants and RLS stay exactly as they are (nothing is widened).
--
-- Additive only: one new function public.admin_update_account_identity(uuid, text, text) and its EXECUTE grants.
-- No existing table, row, column, policy, trigger, function or grant is changed. Existing rows are not touched.
-- Not applied by agents; the main session applies it after approval.
--
-- ===================================================================================================
-- Client contract (supabase-js / PostgREST)
-- ---------------------------------------------------------------------------------------------------
--   sb.rpc('admin_update_account_identity', { p_profile_id, p_full_name, p_rank_title })   -> void (HTTP 204)
--   Caller : the active Admin (profiles.role = 'admin', is_active, unit_id not null). Every other caller is refused
--            (commander, officer, operator, viewer, inactive Admin, Admin without unit, anon, no JWT subject,
--            service_role without a person).
--   Target : any account of the caller's unit, the Admin's OWN account included, active or not, any role. Only the
--            identity changes; role, is_active, unit_id, department_code, is_department_head, stock_classes and
--            can_access_class_v are never touched.
--   p_full_name : whitespace runs (\s: space, tab, newline, CR, FF, VT and Unicode spaces such as U+00A0/U+3000)
--            become one space, then leading/trailing spaces are removed; required, 2..120 characters (char_length).
--   p_rank_title: same normalisation; empty (or null) -> null; at most 60 characters.
--   Audit  : one public.audit_logs row per successful call: action 'admin_update_account_identity', table_name
--            'profiles', record_id = target id, actor_id = caller, unit_id = caller's unit,
--            old_data = {full_name, rank_title} before, new_data = {full_name, rank_title} after.
--   Function missing (before this migration is applied): PostgREST answers PGRST202 (HTTP 404); the UI shows
--            "Ubah nama dan pangkat belum aktif di database ini." and never crashes.
--
-- Errors (SQLSTATE / message), checked in this order:
--     42501 Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.
--     P0002 Akun tidak ditemukan di satuan ini.
--     22023 Nama akun wajib diisi (2–120 karakter).
--     22023 Pangkat maksimal 60 karakter.
--   anon: 42501 "permission denied for function admin_update_account_identity".
--   (PostgREST HTTP status: 42501 -> 403, or 401 without a session; P0002 -> 404; 22023 -> 400.)
--
-- Rollback (reversible; audit_logs rows written by the function stay, history is never deleted):
--   drop function if exists public.admin_update_account_identity(uuid, text, text);

create or replace function public.admin_update_account_identity(p_profile_id uuid, p_full_name text, p_rank_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles;
  target public.profiles;
  v_name text := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  v_rank text := nullif(btrim(regexp_replace(coalesce(p_rank_title, ''), '\s+', ' ', 'g')), '');
begin
  select * into actor from public.profiles where id = (select auth.uid());
  if actor.id is null or not actor.is_active or actor.role::text <> 'admin' or actor.unit_id is null then
    raise exception 'Hanya Admin aktif yang dapat mengubah nama dan pangkat akun.' using errcode = '42501';
  end if;
  select * into target from public.profiles where id = p_profile_id for update;
  if target.id is null or target.unit_id is distinct from actor.unit_id then
    raise exception 'Akun tidak ditemukan di satuan ini.' using errcode = 'P0002';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Nama akun wajib diisi (2–120 karakter).' using errcode = '22023';
  end if;
  if char_length(v_rank) > 60 then
    raise exception 'Pangkat maksimal 60 karakter.' using errcode = '22023';
  end if;

  update public.profiles set
    full_name = v_name,
    rank_title = v_rank,
    updated_at = now()
  where id = target.id;

  insert into public.audit_logs (unit_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (actor.unit_id, actor.id, 'admin_update_account_identity', 'profiles', target.id::text,
    jsonb_build_object('full_name', target.full_name, 'rank_title', target.rank_title),
    (select jsonb_build_object('full_name', p.full_name, 'rank_title', p.rank_title) from public.profiles p where p.id = target.id));
end;
$$;

comment on function public.admin_update_account_identity(uuid, text, text) is
  'ALNAV DMS 2.1.8: the active Admin changes full_name and rank_title of an account of the same unit (own account '
  'included). Normalises whitespace, validates (name 2..120, rank <= 60, empty rank -> null), audits. No privilege '
  'column is changed.';

revoke all on function public.admin_update_account_identity(uuid, text, text) from public, anon;
grant execute on function public.admin_update_account_identity(uuid, text, text) to authenticated;
