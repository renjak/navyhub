BEGIN;
-- ALNAV DMS 2.1.4 - Pusat Arsip: RLS / trigger / storage-policy tests for
--   supabase/migrations/20261130090000_archive_documents.sql
-- Runs the migration inline, creates throwaway fictional fixtures (two units, eleven accounts in
-- auth.users/profiles, archive documents, storage.objects rows in bucket arsip-kapal), simulates each
-- account with role authenticated/anon + request.jwt.claims (exactly what PostgREST and the Storage API
-- do), and returns ONE result row with the counts and the failures.
-- EVERYTHING IS ROLLED BACK: the script starts with BEGIN and ends with ROLLBACK (never COMMIT).
-- Run as the project owner role (postgres), e.g. via the SQL editor or MCP execute_sql, as ONE batch.
-- Fixture ids use the prefix 7e571000-0000-4000-8000-; no real data is read or printed.
-- 209 cases: structure, uploads, inserts, reads, custodian, deletes, RETURNING, plus section X
-- (security review: classification through storage, spoofing, cross-unit, forged audit rows, and the
-- storage binding fixes: a row must point at the caller's own uploaded object, and no upload is
-- accepted at a path that already has a row).
-- Storage notes:
--   * storage.objects rows are inserted directly as role authenticated (owner/owner_id = JWT sub, as the
--     Storage API does), so the INSERT policy is tested for real.
--   * Direct SQL DELETE on storage.objects is blocked by Supabase's statement trigger storage.protect_delete
--     unless storage.allow_delete_query = 'true' (the Storage API sets it). Case SD-00 proves the block;
--     afterwards the script sets the flag (transaction-local) so the DELETE policy itself is exercised.
--   * The only lasting side effect is sequence advancement (audit_logs.id), which ROLLBACK cannot undo.
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- Snapshot of the existing bucket navyhub-files and its policies (must be unchanged by the migration).
create temp table t_before as
select
  (select md5(row(b.id, b.public, b.file_size_limit, b.allowed_mime_types)::text) from storage.buckets b where b.id = 'navyhub-files') as bucket_fp,
  (select md5(coalesce(string_agg(pol.polname || ':' || pol.polcmd::text || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '|' order by pol.polname), ''))
     from pg_policy pol where pol.polrelid = 'storage.objects'::regclass) as storage_policies_fp,
  (select count(*) from pg_policy pol where pol.polrelid = 'storage.objects'::regclass) as storage_policy_count;

-- ===================================================================================== migration (verbatim)
-- ALNAV DMS 2.1.4 - Pusat Arsip: ship document archive ("Komandemen kapal").
-- Owner request (30 Nov 2026): the archive stores any ship document (surat masuk/keluar, nota dinas,
-- surat perintah, telegram, laporan kerusakan, surat pengajuan, laporan, PHST/logbook, lain-lain) as a
-- file of any type, with add and delete.
-- Owner decisions:
--   * upload: every active operational account (admin, commander, officer, operator); viewer read-only;
--   * delete: ONLY DEPLOG accounts (active, profiles.department_code = 'LOG', role <> 'viewer');
--     Admin/Commander outside LOG cannot delete;
--   * classification (sifat) enforced in the database, for the row AND the file:
--       biasa    = every active account of the unit,
--       terbatas = admin, commander, officer,
--       rahasia  = admin, commander and the uploader.
--
-- Additive only: one new table, five new functions in schema private, three triggers, three table
-- policies, one new private Storage bucket 'arsip-kapal' and three storage.objects policies scoped to
-- that bucket. No existing row, column, policy, function or bucket is changed (navyhub-files and its
-- policies are untouched). Not applied by agents; the main session applies it after approval.
--
-- Client contract (supabase-js; bucket 'arsip-kapal'; path '<unit_id>/<uuid>/<sanitised file name>'):
--   upload  : storage.from('arsip-kapal').upload(path, file, { upsert: false, contentType })
--             then insert archive_documents {unit_id, title, category, doc_number?, doc_date?,
--             department_code?, classification, description?, storage_path: path, file_name, mime_type?,
--             size_bytes, uploaded_by: auth uid}   (.insert(), not .upsert(); uploaded_by_name and
--             created_at are set by the trigger). The row is accepted only when the object at
--             storage_path exists and was uploaded by the same account (so nobody can register, and
--             thereby publish, someone else's orphan file). An object cannot be uploaded at a path
--             that already has an archive_documents row (so nobody can substitute the file behind an
--             existing row whose object went missing). If the insert fails, remove the uploaded
--             object (the uploader may remove an object that has no archive_documents row).
--   read    : select archive_documents (RLS per classification); createSignedUrl(path, 60[, {download}])
--             works only for objects whose row the caller can read.
--   delete  : ALWAYS row first: delete archive_documents where id = ... (DEPLOG only; audit_logs keeps
--             the old row), then storage.from('arsip-kapal').remove([path]) (allowed for the account that
--             deleted the row, or for the object's uploader once no row exists). The storage policy still
--             lets a DEPLOG account remove the object of a row it can read (recovery of a half-finished
--             delete); the path stays bound to its row, because new uploads at a path that has a row
--             are refused.
--   No UPDATE privilege or policy (table or bucket) in 2.1.4.
--
-- Errors raised by the trigger (code / message):
--   42501  Menambahkan dokumen arsip memerlukan akun yang sedang masuk.
--   42501  Dokumen arsip hanya dapat diunggah atas nama akun sendiri.
--   42501  Akun Anda tidak berwenang menambahkan dokumen arsip.
--   42501  Dokumen arsip hanya dapat disimpan pada unit Anda sendiri.
--   22023  Lokasi file arsip tidak valid.
--   23514  Judul dokumen wajib diisi (maks. 200 karakter).
--   42501  File arsip belum diunggah atau bukan unggahan akun Anda.   (AFTER INSERT trigger: raised
--          after the check constraints and the unique key, so those errors keep precedence)
-- Other refusals: 23514 check violation (category, classification, department_code, doc_number > 100,
--   description > 2000, file_name, size_bytes 1..52428800), 23505 duplicate storage_path,
--   42501 "new row violates row-level security policy" (insert outside the policy),
--   42501 "permission denied" (anon, or UPDATE). A delete outside the policy affects 0 rows (no error).
-- (PostgREST HTTP status: 42501 -> 403, or 401 without a session; 23505 -> 409; 22023/23514 -> 400.)
-- Storage API: an upload outside the insert policy (other unit, viewer/inactive, or a path that
--   already has an archive_documents row) returns 403 "new row violates row-level security policy"; createSignedUrl on an object the caller cannot read returns 400/404 "Object not found";
--   remove() of objects the caller may not delete returns an empty list (nothing removed).
--
-- Design note (deviation from the first draft, required for the delete/cleanup flow to work):
--   PostgreSQL applies SELECT policies to the rows a DELETE reads, and Storage remove() deletes with a
--   WHERE clause. A read policy of only "a visible archive_documents row exists" would hide the object
--   as soon as its row is deleted (row-first delete flow) or before the row exists (orphan cleanup), so
--   remove() would silently delete nothing. The read and delete policies therefore also allow an object
--   that has NO archive_documents row (checked with RLS bypassed, so a hidden rahasia row still counts
--   as a row) to the object's uploader and to the account that deleted its row (audit_logs DELETE entry
--   for that storage_path). Such orphans are never visible to anyone else in the unit.
--
-- Rollback (only while no archive document must be kept; empty the bucket via the Storage API first):
--   drop policy if exists "arsip kapal upload by unit operators" on storage.objects;
--   drop policy if exists "arsip kapal read via archive documents" on storage.objects;
--   drop policy if exists "arsip kapal delete by deplog or orphan owner" on storage.objects;
--   drop table if exists public.archive_documents;   -- drops its policies, indexes and triggers
--   drop function if exists private.check_archive_document_object();
--   drop function if exists private.archive_path_unclaimed(text);
--   drop function if exists private.archive_orphan_accessible(text, text);
--   drop function if exists private.is_archive_custodian();
--   drop function if exists private.prepare_archive_document();
--   Bucket 'arsip-kapal': delete it from the Storage dashboard/API once empty (direct SQL deletes on
--   storage tables are blocked by storage.protect_delete).

-- ===================================================================================== table
create table public.archive_documents (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  category text not null check (category in ('surat_masuk', 'surat_keluar', 'nota_dinas', 'surat_perintah',
    'telegram', 'laporan_kerusakan', 'surat_pengajuan', 'laporan', 'phst_logbook', 'lain_lain')),
  doc_number text check (char_length(doc_number) <= 100),
  doc_date date,
  department_code text check (department_code in ('OPS', 'SIN', 'EKA', 'LOG')),
  classification text not null default 'biasa' check (classification in ('biasa', 'terbatas', 'rahasia')),
  description text check (char_length(description) <= 2000),
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 255),
  mime_type text check (char_length(mime_type) <= 255),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 52428800),
  uploaded_by uuid not null references public.profiles(id),
  uploaded_by_name text,
  created_at timestamptz not null default now()
);

comment on table public.archive_documents is
  'Pusat Arsip (Komandemen): ship documents of any type; file in private bucket arsip-kapal at storage_path. '
  'Read per classification (biasa/terbatas/rahasia), upload by operational accounts, delete by DEPLOG only.';
comment on column public.archive_documents.storage_path is
  'Object name in bucket arsip-kapal: <unit_id>/<uuid>/<sanitised file name>.';

create index archive_documents_unit_created_idx on public.archive_documents (unit_id, created_at desc);
create index archive_documents_unit_category_idx on public.archive_documents (unit_id, category);
create index archive_documents_uploaded_by_idx on public.archive_documents (uploaded_by);

-- ===================================================================================== helpers
-- DEPLOG custodian: active profile with a unit, department LOG, operational role (not viewer).
create or replace function private.is_archive_custodian()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select p.department_code = 'LOG'
       and p.role::text in ('admin', 'commander', 'officer', 'operator')
    from public.profiles p
    where p.id = (select auth.uid()) and p.is_active = true and p.unit_id is not null
  ), false)
$$;

-- An arsip-kapal object with NO archive_documents row (RLS bypassed) that the caller uploaded, or whose
-- row the caller deleted (audit_logs DELETE entry in the caller's unit). Used by the storage policies so
-- the uploader can clean up after a failed row insert and the deleting DEPLOG account can remove the file
-- after deleting the row.
create or replace function private.archive_orphan_accessible(p_name text, p_owner_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
     and p_name is not null
     and not exists (select 1 from public.archive_documents d where d.storage_path = p_name)
     and (
       p_owner_id = (select auth.uid())::text
       or exists (
         select 1
         from public.audit_logs a
         where a.unit_id = (select private.current_unit_id())
           and a.table_name = 'archive_documents'
           and a.action = 'DELETE'
           and a.actor_id = (select auth.uid())
           and a.old_data->>'storage_path' = p_name
       )
     )
$$;

-- BEFORE INSERT: uploader = caller, caller's own unit, path inside the unit folder, snapshots, trims.
create or replace function private.prepare_archive_document()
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
    raise exception 'Menambahkan dokumen arsip memerlukan akun yang sedang masuk.' using errcode = '42501';
  end if;

  new.uploaded_by := coalesce(new.uploaded_by, v_uid);
  if new.uploaded_by is distinct from v_uid then
    raise exception 'Dokumen arsip hanya dapat diunggah atas nama akun sendiri.' using errcode = '42501';
  end if;

  select * into v_actor from public.profiles p where p.id = v_uid;
  if v_actor.id is null or not v_actor.is_active or v_actor.unit_id is null
     or v_actor.role::text not in ('admin', 'commander', 'officer', 'operator') then
    raise exception 'Akun Anda tidak berwenang menambahkan dokumen arsip.' using errcode = '42501';
  end if;

  new.unit_id := coalesce(new.unit_id, v_actor.unit_id);
  if new.unit_id is distinct from v_actor.unit_id then
    raise exception 'Dokumen arsip hanya dapat disimpan pada unit Anda sendiri.' using errcode = '42501';
  end if;

  if new.storage_path is null
     or not starts_with(new.storage_path, new.unit_id::text || '/')
     or char_length(new.storage_path) <= char_length(new.unit_id::text) + 1
     or right(new.storage_path, 1) = '/' then
    raise exception 'Lokasi file arsip tidak valid.' using errcode = '22023';
  end if;

  new.title := btrim(coalesce(new.title, ''));
  if char_length(new.title) not between 1 and 200 then
    raise exception 'Judul dokumen wajib diisi (maks. 200 karakter).' using errcode = '23514';
  end if;
  new.doc_number := nullif(btrim(new.doc_number), '');
  new.description := nullif(btrim(new.description), '');
  new.department_code := nullif(upper(btrim(new.department_code)), '');
  new.classification := coalesce(nullif(btrim(new.classification), ''), 'biasa');
  new.file_name := btrim(new.file_name);
  new.mime_type := nullif(btrim(new.mime_type), '');
  new.uploaded_by_name := nullif(btrim(concat_ws(' ',
    nullif(btrim(v_actor.rank_title), ''), nullif(btrim(v_actor.full_name), ''))), '');
  new.created_at := now();
  return new;
end;
$$;

-- AFTER INSERT: the file at storage_path must already exist in bucket arsip-kapal and belong to the
-- caller (the Storage API sets owner_id/owner = JWT sub on upload). Without this, an operational account
-- that knows the path of someone else's orphan object (left behind when a row insert or its cleanup
-- failed) could register it as 'biasa' and make that private file readable by the whole unit.
-- AFTER (not BEFORE) so that check-constraint and unique-key violations are reported first; the
-- exception still aborts the INSERT statement.
create or replace function private.check_archive_document_object()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from storage.objects o
    where o.bucket_id = 'arsip-kapal'
      and o.name = new.storage_path
      and coalesce(o.owner_id, o.owner::text) = (select auth.uid())::text
  ) then
    raise exception 'File arsip belum diunggah atau bukan unggahan akun Anda.' using errcode = '42501';
  end if;
  return null;
end;
$$;

-- Storage INSERT guard: true when no archive_documents row (RLS bypassed, so hidden rahasia rows count)
-- uses this object name. Stops anyone from uploading a different file at the path of an existing row
-- whose object was removed (the row would then serve the substitute to every reader).
create or replace function private.archive_path_unclaimed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_name is not null
     and not exists (select 1 from public.archive_documents d where d.storage_path = p_name)
$$;

revoke all on function private.is_archive_custodian() from public, anon;
revoke all on function private.archive_orphan_accessible(text, text) from public, anon;
revoke all on function private.archive_path_unclaimed(text) from public, anon;
revoke all on function private.prepare_archive_document() from public, anon, authenticated;
revoke all on function private.check_archive_document_object() from public, anon, authenticated;
grant execute on function private.is_archive_custodian() to authenticated, service_role;
grant execute on function private.archive_orphan_accessible(text, text) to authenticated, service_role;
grant execute on function private.archive_path_unclaimed(text) to authenticated, service_role;

create trigger prepare_archive_document
  before insert on public.archive_documents
  for each row execute function private.prepare_archive_document();

create trigger check_archive_document_object
  after insert on public.archive_documents
  for each row execute function private.check_archive_document_object();

create trigger audit_archive_documents
  after insert or update or delete on public.archive_documents
  for each row execute function private.write_audit_log();

-- ===================================================================================== table RLS
alter table public.archive_documents enable row level security;

create policy "unit members read archive documents by classification" on public.archive_documents
  for select to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and (
      classification = 'biasa'
      or (classification = 'terbatas'
          and (select private.current_navyhub_role()) in ('admin', 'commander', 'officer'))
      or (classification = 'rahasia'
          and ((select private.current_navyhub_role()) in ('admin', 'commander')
               or uploaded_by = (select auth.uid())))
    )
  );

create policy "unit operators insert archive documents" on public.archive_documents
  for insert to authenticated
  with check (
    unit_id = (select private.current_unit_id())
    and (select private.can_operate_unit())
    and uploaded_by = (select auth.uid())
  );

create policy "deplog delete visible archive documents" on public.archive_documents
  for delete to authenticated
  using (
    unit_id = (select private.current_unit_id())
    and (select private.is_archive_custodian())
    and (
      classification = 'biasa'
      or (classification = 'terbatas'
          and (select private.current_navyhub_role()) in ('admin', 'commander', 'officer'))
      or (classification = 'rahasia'
          and ((select private.current_navyhub_role()) in ('admin', 'commander')
               or uploaded_by = (select auth.uid())))
    )
  );

revoke all on table public.archive_documents from anon, authenticated;
grant select, insert, delete on table public.archive_documents to authenticated;

-- ===================================================================================== storage
-- Private bucket, 50 MB per file, any file type. (The project-wide Storage upload limit must be at
-- least 50 MB for the bucket limit to take effect.)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('arsip-kapal', 'arsip-kapal', false, 52428800, null)
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = null;

-- Upload into the own unit folder by an operational account, never at a path that already has an
-- archive_documents row (no file substitution behind an existing document).
create policy "arsip kapal upload by unit operators" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'arsip-kapal'
    and (storage.foldername(name))[1] = (select private.current_unit_id())::text
    and (select private.can_operate_unit())
    and private.archive_path_unclaimed(name)
  );

-- Readable when the caller can read the object's archive_documents row (table RLS applies inside the
-- subquery), or when it is an orphan the caller uploaded / whose row the caller deleted.
create policy "arsip kapal read via archive documents" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'arsip-kapal'
    and (
      exists (select 1 from public.archive_documents d where d.storage_path = objects.name)
      or (
        (storage.foldername(objects.name))[1] = (select private.current_unit_id())::text
        and private.archive_orphan_accessible(objects.name, coalesce(objects.owner_id, objects.owner::text))
      )
    )
  );

-- DEPLOG may delete an object whose row it can read; the uploader / row deleter may delete an orphan.
create policy "arsip kapal delete by deplog or orphan owner" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'arsip-kapal'
    and (storage.foldername(objects.name))[1] = (select private.current_unit_id())::text
    and (
      ((select private.is_archive_custodian())
       and exists (select 1 from public.archive_documents d where d.storage_path = objects.name))
      or private.archive_orphan_accessible(objects.name, coalesce(objects.owner_id, objects.owner::text))
    )
  );

-- No UPDATE policy for bucket arsip-kapal: objects cannot be overwritten or moved by clients.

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

-- SQL builders (evaluated as owner; the returned statement runs as the simulated account).
-- Archive row insert, as the client sends it.
create function pg_temp.ins(p_id text, p_unit text, p_title text, p_category text, p_class text, p_path text,
                            p_uploader text, p_size bigint default 1234, p_dept text default null, p_docno text default null)
returns text
language sql
as $f$
  select format(
    'insert into public.archive_documents (id, unit_id, title, category, doc_number, doc_date, department_code, classification, description, storage_path, file_name, mime_type, size_bytes, uploaded_by) '
    || 'values (%L, %L, %L, %L, %L, %L, %L, %L, %L, %L, %L, %L, %s, %L)',
    p_id, p_unit, p_title, p_category, p_docno, '2026-11-01', p_dept, p_class, 'Dokumen uji (rollback)',
    p_path, regexp_replace(p_path, '^.*/', ''), 'application/pdf', p_size, p_uploader);
$f$;
-- Storage upload = INSERT into storage.objects with owner/owner_id = JWT sub (what the Storage API does).
create function pg_temp.up(p_path text, p_owner text)
returns text
language sql
as $f$
  select format('insert into storage.objects (bucket_id, name, owner, owner_id, metadata) values (%L, %L, %L, %L, %L)',
                'arsip-kapal', p_path, p_owner, p_owner, '{"size": 1234, "mimetype": "application/pdf"}');
$f$;
-- Storage read (createSignedUrl / download / list check the SELECT policy on the object row).
create function pg_temp.sel_obj(p_path text)
returns text
language sql
as $f$
  select format('select 1 from storage.objects where bucket_id = %L and name = %L', 'arsip-kapal', p_path);
$f$;
-- Storage remove() = DELETE ... WHERE name IN (...) RETURNING (needs SELECT + DELETE policies).
create function pg_temp.del_obj(p_path text)
returns text
language sql
as $f$
  select format('delete from storage.objects where bucket_id = %L and name in (%L) returning name', 'arsip-kapal', p_path);
$f$;

-- =====================================================================================
-- S. Structure (as owner, after the migration)
-- =====================================================================================
select pg_temp.t_check('S-01 RLS enabled on archive_documents',
  (select c.relrowsecurity from pg_class c where c.oid = 'public.archive_documents'::regclass));

select pg_temp.t_check('S-02 table privileges: authenticated = select, insert, delete only; anon none',
  has_table_privilege('authenticated', 'public.archive_documents', 'SELECT')
  and has_table_privilege('authenticated', 'public.archive_documents', 'INSERT')
  and has_table_privilege('authenticated', 'public.archive_documents', 'DELETE')
  and not has_table_privilege('authenticated', 'public.archive_documents', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.archive_documents', 'TRUNCATE')
  and not has_table_privilege('authenticated', 'public.archive_documents', 'REFERENCES')
  and not has_table_privilege('authenticated', 'public.archive_documents', 'TRIGGER')
  and not has_table_privilege('anon', 'public.archive_documents', 'SELECT')
  and not has_table_privilege('anon', 'public.archive_documents', 'INSERT')
  and not has_table_privilege('anon', 'public.archive_documents', 'UPDATE')
  and not has_table_privilege('anon', 'public.archive_documents', 'DELETE'));

select pg_temp.t_check('S-03 table policies: select + insert + delete for authenticated, no update/all policy',
  (select count(*) = 3
      and count(*) filter (where pol.polcmd = 'r') = 1
      and count(*) filter (where pol.polcmd = 'a') = 1
      and count(*) filter (where pol.polcmd = 'd') = 1
      and bool_and(pol.polroles = array['authenticated'::regrole]::oid[])
     from pg_policy pol where pol.polrelid = 'public.archive_documents'::regclass));

select pg_temp.t_check('S-04 bucket arsip-kapal: private, 50 MB, any MIME type',
  (select b.public = false and b.file_size_limit = 52428800 and b.allowed_mime_types is null
     from storage.buckets b where b.id = 'arsip-kapal'));

select pg_temp.t_check('S-05 bucket navyhub-files and its policies unchanged; exactly 3 new storage policies',
  (select md5(row(b.id, b.public, b.file_size_limit, b.allowed_mime_types)::text) from storage.buckets b where b.id = 'navyhub-files')
    = (select bucket_fp from pg_temp.t_before)
  and (select md5(coalesce(string_agg(pol.polname || ':' || pol.polcmd::text || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '|' order by pol.polname), ''))
         from pg_policy pol where pol.polrelid = 'storage.objects'::regclass and pol.polname not like 'arsip kapal %')
    = (select storage_policies_fp from pg_temp.t_before)
  and (select count(*) from pg_policy pol where pol.polrelid = 'storage.objects'::regclass)
    = (select storage_policy_count from pg_temp.t_before) + 3);

select pg_temp.t_check('S-06 arsip-kapal storage policies: insert + select + delete for authenticated, scoped to the bucket, no update',
  (select count(*) = 3
      and count(*) filter (where pol.polcmd = 'a') = 1
      and count(*) filter (where pol.polcmd = 'r') = 1
      and count(*) filter (where pol.polcmd = 'd') = 1
      and bool_and(pol.polroles = array['authenticated'::regrole]::oid[])
      and bool_and(coalesce(pg_get_expr(pol.polqual, pol.polrelid), pg_get_expr(pol.polwithcheck, pol.polrelid)) like '%bucket_id = ''arsip-kapal''::text%')
     from pg_policy pol where pol.polrelid = 'storage.objects'::regclass and pol.polname like 'arsip kapal %')
  and not exists (select 1 from pg_policy pol where pol.polrelid = 'storage.objects'::regclass and pol.polcmd in ('w', '*')
                    and coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '') like '%arsip-kapal%'));

select pg_temp.t_check('S-07 helper functions: SECURITY DEFINER, search_path empty, execute authenticated only (not anon/public); trigger functions not callable',
  (select count(*) = 5 and bool_and(p.prosecdef and p.proconfig = array['search_path=""']::text[])
     from pg_proc p where p.oid in ('private.is_archive_custodian()'::regprocedure,
                                    'private.archive_orphan_accessible(text, text)'::regprocedure,
                                    'private.archive_path_unclaimed(text)'::regprocedure,
                                    'private.prepare_archive_document()'::regprocedure,
                                    'private.check_archive_document_object()'::regprocedure))
  and has_function_privilege('authenticated', 'private.is_archive_custodian()', 'EXECUTE')
  and has_function_privilege('authenticated', 'private.archive_orphan_accessible(text, text)', 'EXECUTE')
  and has_function_privilege('authenticated', 'private.archive_path_unclaimed(text)', 'EXECUTE')
  and not has_function_privilege('anon', 'private.is_archive_custodian()', 'EXECUTE')
  and not has_function_privilege('anon', 'private.archive_orphan_accessible(text, text)', 'EXECUTE')
  and not has_function_privilege('anon', 'private.archive_path_unclaimed(text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'private.prepare_archive_document()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'private.check_archive_document_object()', 'EXECUTE')
  and not exists (select 1 from pg_proc p, aclexplode(p.proacl) x
                   where p.oid in ('private.is_archive_custodian()'::regprocedure,
                                   'private.archive_orphan_accessible(text, text)'::regprocedure,
                                   'private.archive_path_unclaimed(text)'::regprocedure,
                                   'private.prepare_archive_document()'::regprocedure,
                                   'private.check_archive_document_object()'::regprocedure)
                     and x.grantee = 0));

select pg_temp.t_check('S-08 triggers: BEFORE INSERT prepare + AFTER INSERT object check + AFTER INSERT/UPDATE/DELETE audit',
  (select count(*) = 3 from pg_trigger t
    where t.tgrelid = 'public.archive_documents'::regclass and not t.tgisinternal
      and t.tgname in ('prepare_archive_document', 'check_archive_document_object', 'audit_archive_documents'))
  and (select count(*) = 3 from pg_trigger t
        where t.tgrelid = 'public.archive_documents'::regclass and not t.tgisinternal));

-- =====================================================================================
-- Fixtures (fictional; two throwaway units; all rolled back)
-- =====================================================================================
insert into public.units (id, code, name) values
  ('7e571000-0000-4000-8000-00000000aaaa', 'TEST-ARSIP-A-ROLLBACK', 'Unit uji arsip A (rollback)'),
  ('7e571000-0000-4000-8000-00000000bbbb', 'TEST-ARSIP-B-ROLLBACK', 'Unit uji arsip B (rollback)');

insert into public.departments (unit_id, code, name)
select u.id, d.code, d.code || ' uji (rollback)'
from (values ('7e571000-0000-4000-8000-00000000aaaa'::uuid), ('7e571000-0000-4000-8000-00000000bbbb'::uuid)) as u(id)
cross join (values ('OPS'), ('SIN'), ('EKA'), ('LOG')) as d(code);

-- auth.users rows (profiles.id references auth.users); trigger private.handle_new_user creates profiles
insert into auth.users (id, aud, role, email, raw_user_meta_data)
select f.id::uuid, 'authenticated', 'authenticated', f.email, jsonb_build_object('full_name', f.full_name)
from (values
  ('7e571000-0000-4000-8000-0000000a0001', 'arsip-admin-ops-a@test.invalid',      'Uji Admin A'),
  ('7e571000-0000-4000-8000-0000000a0002', 'arsip-commander-ops-a@test.invalid',  'Uji Komandan A'),
  ('7e571000-0000-4000-8000-0000000a0003', 'arsip-officer-ops-a@test.invalid',    'Uji Perwira A'),
  ('7e571000-0000-4000-8000-0000000a0004', 'arsip-operator-sin-a@test.invalid',   'Uji Operator A'),
  ('7e571000-0000-4000-8000-0000000a0005', 'arsip-viewer-log-a@test.invalid',     'Uji Viewer Log A'),
  ('7e571000-0000-4000-8000-0000000a0006', 'arsip-inactive-log-a@test.invalid',   'Uji Komandan Nonaktif A'),
  ('7e571000-0000-4000-8000-0000000a0007', 'arsip-officer-log-a@test.invalid',    'Uji Perwira Log A'),
  ('7e571000-0000-4000-8000-0000000a0008', 'arsip-operator-log-a@test.invalid',   'Uji Operator Log A'),
  ('7e571000-0000-4000-8000-0000000a0009', 'arsip-admin-log-a@test.invalid',      'Uji Admin Log A'),
  ('7e571000-0000-4000-8000-0000000b0001', 'arsip-admin-log-b@test.invalid',      'Uji Admin Log B'),
  ('7e571000-0000-4000-8000-0000000b0002', 'arsip-operator-ops-b@test.invalid',   'Uji Operator B')
) as f(id, email, full_name);

update public.profiles p
   set unit_id = f.unit_id::uuid, role = f.role::public.navyhub_role, rank_title = f.rank_title,
       is_active = f.is_active, department_code = f.dept
from (values
  ('7e571000-0000-4000-8000-0000000a0001', '7e571000-0000-4000-8000-00000000aaaa', 'admin',     'Kolonel', true,  'OPS'),
  ('7e571000-0000-4000-8000-0000000a0002', '7e571000-0000-4000-8000-00000000aaaa', 'commander', 'Letkol',  true,  'OPS'),
  ('7e571000-0000-4000-8000-0000000a0003', '7e571000-0000-4000-8000-00000000aaaa', 'officer',   'Kapten',  true,  'OPS'),
  ('7e571000-0000-4000-8000-0000000a0004', '7e571000-0000-4000-8000-00000000aaaa', 'operator',  'Serma',   true,  'SIN'),
  ('7e571000-0000-4000-8000-0000000a0005', '7e571000-0000-4000-8000-00000000aaaa', 'viewer',    'Kopda',   true,  'LOG'),
  ('7e571000-0000-4000-8000-0000000a0006', '7e571000-0000-4000-8000-00000000aaaa', 'commander', 'Mayor',   false, 'LOG'),
  ('7e571000-0000-4000-8000-0000000a0007', '7e571000-0000-4000-8000-00000000aaaa', 'officer',   'Lettu',   true,  'LOG'),
  ('7e571000-0000-4000-8000-0000000a0008', '7e571000-0000-4000-8000-00000000aaaa', 'operator',  'Serka',   true,  'LOG'),
  ('7e571000-0000-4000-8000-0000000a0009', '7e571000-0000-4000-8000-00000000aaaa', 'admin',     'Kolonel', true,  'LOG'),
  ('7e571000-0000-4000-8000-0000000b0001', '7e571000-0000-4000-8000-00000000bbbb', 'admin',     'Kolonel', true,  'LOG'),
  ('7e571000-0000-4000-8000-0000000b0002', '7e571000-0000-4000-8000-00000000bbbb', 'operator',  'Serma',   true,  'OPS')
) as f(id, unit_id, role, rank_title, is_active, dept)
where p.id = f.id::uuid;

select pg_temp.t_check('F-01 fixtures: 11 fictional profiles with unit, role and department',
  (select count(*) = 11 from public.profiles p where p.id::text like '7e571000-0000-4000-8000-%' and p.unit_id is not null and p.department_code is not null));

-- Paths (bucket arsip-kapal):
--   P1 A/.../f00001/surat-masuk-uji.pdf                 D1 biasa    by operator SIN   (a0004)
--   P2 A/.../f00002/nota-dinas-terbatas-uji.pdf         D2 terbatas by officer OPS    (a0003)
--   P3 A/.../f00003/laporan-kerusakan-rahasia-uji.pdf   D3 rahasia  by operator SIN   (a0004)
--   P4 A/.../f00004/pengajuan-rahasia-deplog-uji.pdf    D4 rahasia  by officer LOG    (a0007)
--   P5 A/.../f00005/surat-keluar-uji.pdf                D5 biasa    by admin OPS      (a0001)
--   P6 A/.../f00006/surat-perintah-terbatas-uji.pdf     D6 terbatas by commander OPS  (a0002)
--   PO A/.../f000a1/yatim-uji.pdf                       orphan (no row) by operator SIN (a0004)
--   PB B/.../f000b1/laporan-unit-b-uji.pdf              DB1 biasa   by operator unit B (b0002)

-- =====================================================================================
-- ST. Storage upload (INSERT policy on storage.objects)
-- =====================================================================================
select pg_temp.t_run('ST-A01 operator SIN uploads P1 into own unit folder', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'), 'rows=1');
select pg_temp.t_run('ST-A02 officer OPS uploads P2', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00002/nota-dinas-terbatas-uji.pdf', '7e571000-0000-4000-8000-0000000a0003'), 'rows=1');
select pg_temp.t_run('ST-A03 operator SIN uploads P3', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00003/laporan-kerusakan-rahasia-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'), 'rows=1');
select pg_temp.t_run('ST-A04 officer LOG uploads P4', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00004/pengajuan-rahasia-deplog-uji.pdf', '7e571000-0000-4000-8000-0000000a0007'), 'rows=1');
select pg_temp.t_run('ST-A05 admin OPS uploads P5', 'authenticated', '7e571000-0000-4000-8000-0000000a0001',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00005/surat-keluar-uji.pdf', '7e571000-0000-4000-8000-0000000a0001'), 'rows=1');
select pg_temp.t_run('ST-A06 commander OPS uploads P6', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00006/surat-perintah-terbatas-uji.pdf', '7e571000-0000-4000-8000-0000000a0002'), 'rows=1');
select pg_temp.t_run('ST-A07 operator SIN uploads orphan PO (row insert will be skipped)', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000a1/yatim-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'), 'rows=1');
select pg_temp.t_run('ST-A08 operator unit B uploads PB into unit B folder', 'authenticated', '7e571000-0000-4000-8000-0000000b0002',
  pg_temp.up('7e571000-0000-4000-8000-00000000bbbb/7e571000-0000-4000-8000-000000f000b1/laporan-unit-b-uji.pdf', '7e571000-0000-4000-8000-0000000b0002'), 'rows=1');

select pg_temp.t_run('ST-D01 viewer (LOG) upload refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000c1/viewer-uji.pdf', '7e571000-0000-4000-8000-0000000a0005'),
  'error', 'row-level security', '42501');
select pg_temp.t_run('ST-D02 inactive commander upload refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0006',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000c2/nonaktif-uji.pdf', '7e571000-0000-4000-8000-0000000a0006'),
  'error', 'row-level security', '42501');
select pg_temp.t_run('ST-D03 operator unit A upload into unit B folder refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.up('7e571000-0000-4000-8000-00000000bbbb/7e571000-0000-4000-8000-000000f000c3/silang-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'row-level security', '42501');
select pg_temp.t_run('ST-D04 admin unit B upload into unit A folder refused', 'authenticated', '7e571000-0000-4000-8000-0000000b0001',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000c4/silang-b-uji.pdf', '7e571000-0000-4000-8000-0000000b0001'),
  'error', 'row-level security', '42501');
select pg_temp.t_run('ST-D05 upload into a folder that is not the unit id refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.up('lain-lain/7e571000-0000-4000-8000-000000f000c5/salah-folder-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'row-level security', '42501');
select pg_temp.t_run('ST-D06 upload at bucket root (no unit folder) refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.up('akar-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'row-level security', '42501');
select pg_temp.t_run('ST-D07 anon upload refused', 'anon', null,
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000c7/anon-uji.pdf', null),
  'error', 'row-level security', '42501');
select pg_temp.t_run('ST-D08 overwrite (upsert) of an existing object refused: no UPDATE policy', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  format('update storage.objects set metadata = %L where bucket_id = %L and name = %L', '{"size": 1}', 'arsip-kapal',
         '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'),
  'rows=0');
select pg_temp.t_run('ST-D09 LOG admin cannot move/rename an object: no UPDATE policy', 'authenticated', '7e571000-0000-4000-8000-0000000a0009',
  format('update storage.objects set name = name || %L where bucket_id = %L and name = %L', '.x', 'arsip-kapal',
         '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00005/surat-keluar-uji.pdf'),
  'rows=0');

-- =====================================================================================
-- AD. archive_documents INSERT (trigger + policy)
-- =====================================================================================
select pg_temp.t_run('AD-A01 operator SIN inserts D1 biasa (untrimmed title, blank number, forged name/created_at)', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  $q$insert into public.archive_documents (id, unit_id, title, category, doc_number, doc_date, department_code, classification, description, storage_path, file_name, mime_type, size_bytes, uploaded_by, uploaded_by_name, created_at)
     values ('7e571000-0000-4000-8000-000000d00001', '7e571000-0000-4000-8000-00000000aaaa', '   Surat masuk uji (rollback)  ', 'surat_masuk', '   ', '2026-11-01', ' sin ', 'biasa', '  ',
             '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf', 'surat-masuk-uji.pdf', 'application/pdf', 1234,
             '7e571000-0000-4000-8000-0000000a0004', 'Nama palsu', '2000-01-01T00:00:00Z')$q$,
  'rows=1');
select pg_temp.t_run('AD-A02 officer OPS inserts D2 terbatas', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.ins('7e571000-0000-4000-8000-000000d00002', '7e571000-0000-4000-8000-00000000aaaa', 'Nota dinas terbatas uji', 'nota_dinas', 'terbatas',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00002/nota-dinas-terbatas-uji.pdf', '7e571000-0000-4000-8000-0000000a0003', 2048, 'OPS', 'ND/01/XI/2026'),
  'rows=1');
select pg_temp.t_run('AD-A03 operator SIN inserts D3 rahasia', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000d00003', '7e571000-0000-4000-8000-00000000aaaa', 'Laporan kerusakan rahasia uji', 'laporan_kerusakan', 'rahasia',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00003/laporan-kerusakan-rahasia-uji.pdf', '7e571000-0000-4000-8000-0000000a0004', 52428800, 'SIN'),
  'rows=1');
select pg_temp.t_run('AD-A04 officer LOG inserts D4 rahasia', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  pg_temp.ins('7e571000-0000-4000-8000-000000d00004', '7e571000-0000-4000-8000-00000000aaaa', 'Surat pengajuan rahasia uji', 'surat_pengajuan', 'rahasia',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00004/pengajuan-rahasia-deplog-uji.pdf', '7e571000-0000-4000-8000-0000000a0007', 4096, 'LOG'),
  'rows=1');
select pg_temp.t_run('AD-A05 admin OPS inserts D5 biasa without unit_id/uploaded_by/classification (trigger fills them)', 'authenticated', '7e571000-0000-4000-8000-0000000a0001',
  $q$insert into public.archive_documents (id, title, category, storage_path, file_name, size_bytes)
     values ('7e571000-0000-4000-8000-000000d00005', 'Surat keluar uji', 'surat_keluar',
             '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00005/surat-keluar-uji.pdf', 'surat-keluar-uji.pdf', 1)$q$,
  'rows=1');
select pg_temp.t_run('AD-A06 commander OPS inserts D6 terbatas', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  pg_temp.ins('7e571000-0000-4000-8000-000000d00006', '7e571000-0000-4000-8000-00000000aaaa', 'Surat perintah terbatas uji', 'surat_perintah', 'terbatas',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00006/surat-perintah-terbatas-uji.pdf', '7e571000-0000-4000-8000-0000000a0002'),
  'rows=1');
select pg_temp.t_run('AD-A07 operator unit B inserts DB1 biasa in unit B', 'authenticated', '7e571000-0000-4000-8000-0000000b0002',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000b1', '7e571000-0000-4000-8000-00000000bbbb', 'Laporan unit B uji', 'laporan', 'biasa',
              '7e571000-0000-4000-8000-00000000bbbb/7e571000-0000-4000-8000-000000f000b1/laporan-unit-b-uji.pdf', '7e571000-0000-4000-8000-0000000b0002'),
  'rows=1');

select pg_temp.t_check('AD-C01 D1 normalised by trigger: title trimmed, blank number/description null, department upper-cased, name snapshot, created_at = now()',
  (select d.title = 'Surat masuk uji (rollback)' and d.doc_number is null and d.description is null and d.department_code = 'SIN'
          and d.uploaded_by_name = 'Serma Uji Operator A' and d.created_at = now() and d.uploaded_by = '7e571000-0000-4000-8000-0000000a0004'
     from public.archive_documents d where d.id = '7e571000-0000-4000-8000-000000d00001'));
select pg_temp.t_check('AD-C02 D5 filled by trigger: unit = caller unit, uploaded_by = caller, classification biasa',
  (select d.unit_id = '7e571000-0000-4000-8000-00000000aaaa' and d.uploaded_by = '7e571000-0000-4000-8000-0000000a0001'
          and d.classification = 'biasa' and d.uploaded_by_name = 'Kolonel Uji Admin A'
     from public.archive_documents d where d.id = '7e571000-0000-4000-8000-000000d00005'));
select pg_temp.t_check('AD-C03 audit_logs has an INSERT entry for each of the 7 fixture documents with the actor',
  (select count(*) = 7 from public.audit_logs a
    where a.table_name = 'archive_documents' and a.action = 'INSERT' and a.record_id like '7e571000-0000-4000-8000-%'
      and a.actor_id::text = a.new_data->>'uploaded_by'));

select pg_temp.t_run('AD-D01 viewer (LOG) insert refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000c1', '7e571000-0000-4000-8000-00000000aaaa', 'Viewer uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000c1/viewer-uji.pdf', '7e571000-0000-4000-8000-0000000a0005'),
  'error', 'tidak berwenang menambahkan dokumen arsip', '42501');
select pg_temp.t_run('AD-D02 inactive commander insert refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0006',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000c2', '7e571000-0000-4000-8000-00000000aaaa', 'Nonaktif uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000c2/nonaktif-uji.pdf', '7e571000-0000-4000-8000-0000000a0006'),
  'error', 'tidak berwenang menambahkan dokumen arsip', '42501');
select pg_temp.t_run('AD-D03 insert on behalf of another account refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000c3', '7e571000-0000-4000-8000-00000000aaaa', 'Atas nama orang lain uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000c3/palsu-uji.pdf', '7e571000-0000-4000-8000-0000000a0003'),
  'error', 'atas nama akun sendiri', '42501');
select pg_temp.t_run('AD-D04 operator unit A insert for unit B refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000c4', '7e571000-0000-4000-8000-00000000bbbb', 'Unit lain uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000bbbb/7e571000-0000-4000-8000-000000f000c4/unit-lain-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'unit Anda sendiri', '42501');
select pg_temp.t_run('AD-D05 admin unit B insert for unit A refused', 'authenticated', '7e571000-0000-4000-8000-0000000b0001',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000c5', '7e571000-0000-4000-8000-00000000aaaa', 'Silang uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000c5/silang-uji.pdf', '7e571000-0000-4000-8000-0000000b0001'),
  'error', 'unit Anda sendiri', '42501');
select pg_temp.t_run('AD-D06 storage_path outside the unit folder refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000c6', '7e571000-0000-4000-8000-00000000aaaa', 'Jalur salah uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000bbbb/7e571000-0000-4000-8000-000000f000c6/jalur-salah-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'Lokasi file arsip tidak valid', '22023');
select pg_temp.t_run('AD-D07 storage_path that is only the unit folder refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000c7', '7e571000-0000-4000-8000-00000000aaaa', 'Folder saja uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'Lokasi file arsip tidak valid', '22023');
select pg_temp.t_run('AD-D08 blank title refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000c8', '7e571000-0000-4000-8000-00000000aaaa', '    ', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000c8/judul-kosong-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'Judul dokumen wajib diisi', '23514');
select pg_temp.t_run('AD-D09 title longer than 200 characters refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000c9', '7e571000-0000-4000-8000-00000000aaaa', repeat('J', 201), 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000c9/judul-panjang-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'Judul dokumen wajib diisi', '23514');
select pg_temp.t_run('AD-D10 unknown category refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000ca', '7e571000-0000-4000-8000-00000000aaaa', 'Kategori salah uji', 'rahasia_negara', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000ca/kategori-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'archive_documents_category_check', '23514');
select pg_temp.t_run('AD-D11 unknown classification refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000cb', '7e571000-0000-4000-8000-00000000aaaa', 'Sifat salah uji', 'lain_lain', 'sangat_rahasia',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000cb/sifat-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'archive_documents_classification_check', '23514');
select pg_temp.t_run('AD-D12 size 0 refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000cc', '7e571000-0000-4000-8000-00000000aaaa', 'Ukuran nol uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000cc/nol-uji.pdf', '7e571000-0000-4000-8000-0000000a0004', 0),
  'error', 'archive_documents_size_bytes_check', '23514');
select pg_temp.t_run('AD-D13 size above 50 MB refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000cd', '7e571000-0000-4000-8000-00000000aaaa', 'Terlalu besar uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000cd/besar-uji.pdf', '7e571000-0000-4000-8000-0000000a0004', 52428801),
  'error', 'archive_documents_size_bytes_check', '23514');
select pg_temp.t_run('AD-D14 unknown department refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000ce', '7e571000-0000-4000-8000-00000000aaaa', 'Departemen salah uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000ce/dept-uji.pdf', '7e571000-0000-4000-8000-0000000a0004', 1234, 'XYZ'),
  'error', 'archive_documents_department_code_check', '23514');
select pg_temp.t_run('AD-D15 document number longer than 100 characters refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000cf', '7e571000-0000-4000-8000-00000000aaaa', 'Nomor panjang uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000cf/nomor-uji.pdf', '7e571000-0000-4000-8000-0000000a0004', 1234, null, repeat('9', 101)),
  'error', 'archive_documents_doc_number_check', '23514');
select pg_temp.t_run('AD-D16 duplicate storage_path refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000d0', '7e571000-0000-4000-8000-00000000aaaa', 'Duplikat uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf', '7e571000-0000-4000-8000-0000000a0003'),
  'error', 'archive_documents_storage_path_key', '23505');
select pg_temp.t_run('AD-D17 anon insert refused (no privilege)', 'anon', null,
  pg_temp.ins('7e571000-0000-4000-8000-000000d000d1', '7e571000-0000-4000-8000-00000000aaaa', 'Anon uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000d1/anon-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'permission denied', '42501');
select pg_temp.t_run('AD-D18 session without a signed-in account (no JWT) refused by the trigger', 'owner', null,
  pg_temp.ins('7e571000-0000-4000-8000-000000d000d2', '7e571000-0000-4000-8000-00000000aaaa', 'Tanpa sesi uji', 'lain_lain', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000d2/tanpa-sesi-uji.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'memerlukan akun yang sedang masuk', '42501');

-- =====================================================================================
-- UP. No UPDATE for clients
-- =====================================================================================
select pg_temp.t_run('UP-D01 commander update refused (no UPDATE privilege)', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  $q$update public.archive_documents set title = 'Diubah' where id = '7e571000-0000-4000-8000-000000d00001'$q$,
  'error', 'permission denied', '42501');
select pg_temp.t_run('UP-D02 LOG admin update refused (no UPDATE privilege)', 'authenticated', '7e571000-0000-4000-8000-0000000a0009',
  $q$update public.archive_documents set classification = 'biasa' where id = '7e571000-0000-4000-8000-000000d00003'$q$,
  'error', 'permission denied', '42501');

-- =====================================================================================
-- RD. archive_documents SELECT per classification (fixture rows D1..D6 in unit A, DB1 in unit B)
--   biasa D1 D5 | terbatas D2 D6 | rahasia D3 (operator SIN) D4 (officer LOG)
-- =====================================================================================
select pg_temp.t_run('RD-01 admin OPS sees all 6 unit-A documents (incl. rahasia)', 'authenticated', '7e571000-0000-4000-8000-0000000a0001',
  $q$select 1 from public.archive_documents where id::text like '7e571000-0000-4000-8000-000000d%'$q$, 'rows=6');
select pg_temp.t_run('RD-02 commander OPS sees all 6', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  $q$select 1 from public.archive_documents where id::text like '7e571000-0000-4000-8000-000000d%'$q$, 'rows=6');
select pg_temp.t_run('RD-03 officer OPS sees biasa + terbatas only (4)', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  $q$select 1 from public.archive_documents where id::text like '7e571000-0000-4000-8000-000000d%'$q$, 'rows=4');
select pg_temp.t_run('RD-04 operator SIN sees biasa + own rahasia (3)', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  $q$select 1 from public.archive_documents where id::text like '7e571000-0000-4000-8000-000000d%'$q$, 'rows=3');
select pg_temp.t_run('RD-05 viewer sees biasa only (2)', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  $q$select 1 from public.archive_documents where id::text like '7e571000-0000-4000-8000-000000d%'$q$, 'rows=2');
select pg_temp.t_run('RD-06 inactive account sees nothing', 'authenticated', '7e571000-0000-4000-8000-0000000a0006',
  $q$select 1 from public.archive_documents where id::text like '7e571000-0000-4000-8000-000000d%'$q$, 'rows=0');
select pg_temp.t_run('RD-07 officer LOG sees biasa + terbatas + own rahasia (5)', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  $q$select 1 from public.archive_documents where id::text like '7e571000-0000-4000-8000-000000d%'$q$, 'rows=5');
select pg_temp.t_run('RD-08 operator LOG sees biasa only (2)', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  $q$select 1 from public.archive_documents where id::text like '7e571000-0000-4000-8000-000000d%'$q$, 'rows=2');
select pg_temp.t_run('RD-09 admin LOG sees all 6', 'authenticated', '7e571000-0000-4000-8000-0000000a0009',
  $q$select 1 from public.archive_documents where id::text like '7e571000-0000-4000-8000-000000d%'$q$, 'rows=6');
select pg_temp.t_run('RD-10 admin unit B sees only the unit-B document (cross-unit denied)', 'authenticated', '7e571000-0000-4000-8000-0000000b0001',
  $q$select 1 from public.archive_documents where id::text like '7e571000-0000-4000-8000-000000d%'$q$, 'rows=1');
select pg_temp.t_run('RD-11 anon select refused (no privilege)', 'anon', null,
  $q$select 1 from public.archive_documents$q$, 'error', 'permission denied', '42501');
select pg_temp.t_run('RD-12 officer OPS cannot see rahasia D3 of another uploader', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  $q$select 1 from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00003'$q$, 'rows=0');
select pg_temp.t_run('RD-13 operator SIN sees own rahasia D3', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  $q$select 1 from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00003'$q$, 'rows=1');
select pg_temp.t_run('RD-14 operator SIN cannot see terbatas D2', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  $q$select 1 from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00002'$q$, 'rows=0');
select pg_temp.t_run('RD-15 officer OPS sees terbatas D2', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  $q$select 1 from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00002'$q$, 'rows=1');
select pg_temp.t_run('RD-16 commander sees rahasia D4 of officer LOG', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  $q$select 1 from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00004'$q$, 'rows=1');
select pg_temp.t_run('RD-17 viewer cannot see terbatas D6', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  $q$select 1 from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00006'$q$, 'rows=0');
select pg_temp.t_run('RD-18 operator LOG cannot see rahasia D4 of officer LOG', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  $q$select 1 from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00004'$q$, 'rows=0');

-- =====================================================================================
-- SR. storage.objects SELECT (signed URL / download / list) follows the row's classification
-- =====================================================================================
select pg_temp.t_run('SR-01 viewer reads biasa file P1', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'), 'rows=1');
select pg_temp.t_run('SR-02 viewer cannot read terbatas file P2', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00002/nota-dinas-terbatas-uji.pdf'), 'rows=0');
select pg_temp.t_run('SR-03 operator SIN cannot read terbatas file P2', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00002/nota-dinas-terbatas-uji.pdf'), 'rows=0');
select pg_temp.t_run('SR-04 officer OPS reads terbatas file P2', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00002/nota-dinas-terbatas-uji.pdf'), 'rows=1');
select pg_temp.t_run('SR-05 officer OPS cannot read rahasia file P3', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00003/laporan-kerusakan-rahasia-uji.pdf'), 'rows=0');
select pg_temp.t_run('SR-06 uploader (operator SIN) reads own rahasia file P3', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00003/laporan-kerusakan-rahasia-uji.pdf'), 'rows=1');
select pg_temp.t_run('SR-07 commander reads rahasia file P3', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00003/laporan-kerusakan-rahasia-uji.pdf'), 'rows=1');
select pg_temp.t_run('SR-08 operator LOG (DEPLOG) cannot read rahasia file P4', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00004/pengajuan-rahasia-deplog-uji.pdf'), 'rows=0');
select pg_temp.t_run('SR-09 admin unit B cannot read unit-A file P1', 'authenticated', '7e571000-0000-4000-8000-0000000b0001',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'), 'rows=0');
select pg_temp.t_run('SR-10 admin unit B reads unit-B file PB', 'authenticated', '7e571000-0000-4000-8000-0000000b0001',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000bbbb/7e571000-0000-4000-8000-000000f000b1/laporan-unit-b-uji.pdf'), 'rows=1');
select pg_temp.t_run('SR-11 anon cannot read file P1', 'anon', null,
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'), 'rows=0');
select pg_temp.t_run('SR-12 inactive account cannot read file P1', 'authenticated', '7e571000-0000-4000-8000-0000000a0006',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'), 'rows=0');
select pg_temp.t_run('SR-13 uploader reads own orphan PO (no row yet: upload-then-insert / cleanup)', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000a1/yatim-uji.pdf'), 'rows=1');
select pg_temp.t_run('SR-14 commander cannot read someone else''s orphan PO', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000a1/yatim-uji.pdf'), 'rows=0');
select pg_temp.t_run('SR-15 admin LOG cannot read someone else''s orphan PO', 'authenticated', '7e571000-0000-4000-8000-0000000a0009',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000a1/yatim-uji.pdf'), 'rows=0');
select pg_temp.t_run('SR-16 list unit-A folder as viewer: biasa files only (2)', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  $q$select 1 from storage.objects where bucket_id = 'arsip-kapal' and name like '7e571000-0000-4000-8000-00000000aaaa/%'$q$, 'rows=2');
select pg_temp.t_run('SR-17 list unit-A folder as officer OPS: biasa + terbatas (4)', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  $q$select 1 from storage.objects where bucket_id = 'arsip-kapal' and name like '7e571000-0000-4000-8000-00000000aaaa/%'$q$, 'rows=4');
select pg_temp.t_run('SR-18 list unit-A folder as admin OPS: all 6 documents, not the orphan', 'authenticated', '7e571000-0000-4000-8000-0000000a0001',
  $q$select 1 from storage.objects where bucket_id = 'arsip-kapal' and name like '7e571000-0000-4000-8000-00000000aaaa/%'$q$, 'rows=6');
select pg_temp.t_run('SR-19 list unit-A folder as operator SIN: biasa + own rahasia + own orphan (4)', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  $q$select 1 from storage.objects where bucket_id = 'arsip-kapal' and name like '7e571000-0000-4000-8000-00000000aaaa/%'$q$, 'rows=4');

-- =====================================================================================
-- CU. DEPLOG custodian helper
-- =====================================================================================
select pg_temp.t_run('CU-01 officer LOG is custodian', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  $q$select 1 where private.is_archive_custodian()$q$, 'rows=1');
select pg_temp.t_run('CU-02 operator LOG is custodian', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  $q$select 1 where private.is_archive_custodian()$q$, 'rows=1');
select pg_temp.t_run('CU-03 admin LOG is custodian', 'authenticated', '7e571000-0000-4000-8000-0000000a0009',
  $q$select 1 where private.is_archive_custodian()$q$, 'rows=1');
select pg_temp.t_run('CU-04 viewer LOG is NOT custodian', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  $q$select 1 where private.is_archive_custodian()$q$, 'rows=0');
select pg_temp.t_run('CU-05 admin OPS is NOT custodian', 'authenticated', '7e571000-0000-4000-8000-0000000a0001',
  $q$select 1 where private.is_archive_custodian()$q$, 'rows=0');
select pg_temp.t_run('CU-06 commander OPS is NOT custodian', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  $q$select 1 where private.is_archive_custodian()$q$, 'rows=0');
select pg_temp.t_run('CU-07 inactive commander LOG is NOT custodian', 'authenticated', '7e571000-0000-4000-8000-0000000a0006',
  $q$select 1 where private.is_archive_custodian()$q$, 'rows=0');
select pg_temp.t_run('CU-08 anon cannot execute the helper', 'anon', null,
  $q$select private.is_archive_custodian()$q$, 'error', 'permission denied', '42501');

-- =====================================================================================
-- DL. archive_documents DELETE: deny paths (0 rows affected, rows kept)
-- =====================================================================================
select pg_temp.t_run('DL-D01 admin OPS (non-LOG) cannot delete, even own document', 'authenticated', '7e571000-0000-4000-8000-0000000a0001',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00005'$q$, 'rows=0');
select pg_temp.t_run('DL-D02 commander OPS (non-LOG) cannot delete', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00001'$q$, 'rows=0');
select pg_temp.t_run('DL-D03 officer OPS (non-LOG) cannot delete own document', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00002'$q$, 'rows=0');
select pg_temp.t_run('DL-D04 operator SIN (non-LOG) cannot delete own document', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00001'$q$, 'rows=0');
select pg_temp.t_run('DL-D05 viewer LOG cannot delete', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00001'$q$, 'rows=0');
select pg_temp.t_run('DL-D06 inactive commander LOG cannot delete', 'authenticated', '7e571000-0000-4000-8000-0000000a0006',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00001'$q$, 'rows=0');
select pg_temp.t_run('DL-D07 admin LOG of unit B cannot delete a unit-A document', 'authenticated', '7e571000-0000-4000-8000-0000000b0001',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00001'$q$, 'rows=0');
select pg_temp.t_run('DL-D08 operator LOG cannot delete terbatas D2 (not readable)', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00002'$q$, 'rows=0');
select pg_temp.t_run('DL-D09 operator LOG cannot delete rahasia D3 (not readable)', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00003'$q$, 'rows=0');
select pg_temp.t_run('DL-D10 officer LOG cannot delete rahasia D3 of another uploader', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00003'$q$, 'rows=0');
select pg_temp.t_run('DL-D11 anon delete refused (no privilege)', 'anon', null,
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00001'$q$, 'error', 'permission denied', '42501');
select pg_temp.t_check('DL-C01 all 7 fixture documents still exist after the deny cases',
  (select count(*) = 7 from public.archive_documents d where d.id::text like '7e571000-0000-4000-8000-000000d%'));

-- =====================================================================================
-- SD. storage.objects DELETE (Storage remove()): deny paths
-- =====================================================================================
select pg_temp.t_run('SD-00 direct SQL delete on storage.objects blocked by Supabase (Storage API only)', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00005/surat-keluar-uji.pdf'),
  'error', 'Direct deletion from storage tables is not allowed', '42501');

-- From here on emulate the Storage API, which sets this flag before its own DELETE (transaction-local).
select set_config('storage.allow_delete_query', 'true', true);

select pg_temp.t_run('SD-D01 admin OPS cannot remove own file P5 while its row exists', 'authenticated', '7e571000-0000-4000-8000-0000000a0001',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00005/surat-keluar-uji.pdf'), 'rows=0');
select pg_temp.t_run('SD-D02 commander OPS cannot remove file P1', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'), 'rows=0');
select pg_temp.t_run('SD-D03 uploader (operator SIN) cannot remove own file P3 while its row exists', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00003/laporan-kerusakan-rahasia-uji.pdf'), 'rows=0');
select pg_temp.t_run('SD-D04 viewer LOG cannot remove file P1', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'), 'rows=0');
select pg_temp.t_run('SD-D05 inactive commander LOG cannot remove file P1', 'authenticated', '7e571000-0000-4000-8000-0000000a0006',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'), 'rows=0');
select pg_temp.t_run('SD-D06 admin LOG of unit B cannot remove unit-A file P1', 'authenticated', '7e571000-0000-4000-8000-0000000b0001',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'), 'rows=0');
select pg_temp.t_run('SD-D07 operator LOG cannot remove terbatas file P2 (row not readable)', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00002/nota-dinas-terbatas-uji.pdf'), 'rows=0');
select pg_temp.t_run('SD-D08 operator LOG cannot remove someone else''s orphan PO', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000a1/yatim-uji.pdf'), 'rows=0');
select pg_temp.t_run('SD-D09 admin LOG cannot remove someone else''s orphan PO', 'authenticated', '7e571000-0000-4000-8000-0000000a0009',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000a1/yatim-uji.pdf'), 'rows=0');
select pg_temp.t_run('SD-D10 anon cannot remove file P1', 'anon', null,
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'), 'rows=0');
select pg_temp.t_check('SD-C01 all 8 fixture objects still exist after the deny cases',
  (select count(*) = 8 from storage.objects o where o.bucket_id = 'arsip-kapal' and o.name like '7e571000-0000-4000-8000-%'));

-- =====================================================================================
-- DA. Allowed deletes
-- =====================================================================================
-- Flow 1 (client default): delete the row first, then remove the object.
select pg_temp.t_run('DA-01 operator LOG deletes biasa D1', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00001'$q$, 'rows=1');
select pg_temp.t_run('DA-02 after the row delete, the deleter (operator LOG) still reads orphan P1', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'), 'rows=1');
select pg_temp.t_run('DA-03 after the row delete, the viewer no longer reads P1', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'), 'rows=0');
select pg_temp.t_run('DA-04 after the row delete, another DEPLOG (officer LOG) does not read orphan P1', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'), 'rows=0');
select pg_temp.t_run('DA-05 operator LOG removes P1 (Storage remove after row delete)', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00001/surat-masuk-uji.pdf'), 'rows=1');

select pg_temp.t_run('DA-06 officer LOG deletes terbatas D2', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00002'$q$, 'rows=1');
select pg_temp.t_run('DA-07 officer LOG removes P2', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00002/nota-dinas-terbatas-uji.pdf'), 'rows=1');

select pg_temp.t_run('DA-08 officer LOG deletes own rahasia D4', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00004'$q$, 'rows=1');
select pg_temp.t_run('DA-09 officer LOG removes P4', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00004/pengajuan-rahasia-deplog-uji.pdf'), 'rows=1');

select pg_temp.t_run('DA-10 admin LOG deletes rahasia D3 of operator SIN', 'authenticated', '7e571000-0000-4000-8000-0000000a0009',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00003'$q$, 'rows=1');
select pg_temp.t_run('DA-11 rahasia orphan P3 not readable by operator LOG (no leak after row delete)', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00003/laporan-kerusakan-rahasia-uji.pdf'), 'rows=0');
select pg_temp.t_run('DA-12 rahasia orphan P3 not removable by operator LOG', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00003/laporan-kerusakan-rahasia-uji.pdf'), 'rows=0');
select pg_temp.t_run('DA-13 rahasia orphan P3 not readable by officer OPS', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00003/laporan-kerusakan-rahasia-uji.pdf'), 'rows=0');
select pg_temp.t_run('DA-14 admin LOG removes P3', 'authenticated', '7e571000-0000-4000-8000-0000000a0009',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00003/laporan-kerusakan-rahasia-uji.pdf'), 'rows=1');

-- Recovery path (not the client flow): a DEPLOG account removes the object of a row it can read,
-- then deletes the row. Re-uploading at that path is refused while the row exists (see X-S04).
select pg_temp.t_run('DA-15 officer LOG removes terbatas file P6 while the row exists', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00006/surat-perintah-terbatas-uji.pdf'), 'rows=1');
select pg_temp.t_run('DA-16 officer LOG then deletes row D6', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00006'$q$, 'rows=1');

-- Orphan cleanup after a failed row insert: the uploader removes its own object.
select pg_temp.t_run('DA-17 uploader (operator SIN, non-LOG) removes own orphan PO', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f000a1/yatim-uji.pdf'), 'rows=1');

-- Unit B: its own DEPLOG admin.
select pg_temp.t_run('DA-18 admin LOG unit B deletes unit-B row DB1', 'authenticated', '7e571000-0000-4000-8000-0000000b0001',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d000b1'$q$, 'rows=1');
select pg_temp.t_run('DA-19 admin LOG unit B removes PB', 'authenticated', '7e571000-0000-4000-8000-0000000b0001',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000bbbb/7e571000-0000-4000-8000-000000f000b1/laporan-unit-b-uji.pdf'), 'rows=1');

select pg_temp.t_check('DA-C01 only D5 (row + file) remains among the fixtures',
  (select count(*) = 1 and bool_and(d.id = '7e571000-0000-4000-8000-000000d00005')
     from public.archive_documents d where d.id::text like '7e571000-0000-4000-8000-000000d%')
  and (select count(*) = 1 and bool_and(o.name like '%/surat-keluar-uji.pdf')
     from storage.objects o where o.bucket_id = 'arsip-kapal' and o.name like '7e571000-0000-4000-8000-%'));
select pg_temp.t_check('DA-C02 audit_logs keeps each deleted row (old_data incl. storage_path) with the deleting account',
  (select count(*) = 6
      and bool_and(a.old_data->>'storage_path' is not null and a.new_data is null)
      and bool_and(case a.record_id
            when '7e571000-0000-4000-8000-000000d00001' then a.actor_id = '7e571000-0000-4000-8000-0000000a0008'
            when '7e571000-0000-4000-8000-000000d00002' then a.actor_id = '7e571000-0000-4000-8000-0000000a0007'
            when '7e571000-0000-4000-8000-000000d00003' then a.actor_id = '7e571000-0000-4000-8000-0000000a0009'
            when '7e571000-0000-4000-8000-000000d00004' then a.actor_id = '7e571000-0000-4000-8000-0000000a0007'
            when '7e571000-0000-4000-8000-000000d00006' then a.actor_id = '7e571000-0000-4000-8000-0000000a0007'
            when '7e571000-0000-4000-8000-000000d000b1' then a.actor_id = '7e571000-0000-4000-8000-0000000b0001'
            else false end)
     from public.audit_logs a
    where a.table_name = 'archive_documents' and a.action = 'DELETE' and a.record_id like '7e571000-0000-4000-8000-%'));

-- =====================================================================================
-- RT. RETURNING behaviour (what supabase-js .select() after insert/delete does)
-- =====================================================================================
select pg_temp.t_run('RT-01 DEPLOG delete with RETURNING (client .delete().eq().select(''id'')) returns the row', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000d00005' returning id$q$, 'rows=1');
select pg_temp.t_run('RT-02 deleter removes P5 afterwards', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000f00005/surat-keluar-uji.pdf'), 'rows=1');
select pg_temp.t_run('RT-00 operator unit B uploads PB2 (file for DB2)', 'authenticated', '7e571000-0000-4000-8000-0000000b0002',
  pg_temp.up('7e571000-0000-4000-8000-00000000bbbb/7e571000-0000-4000-8000-000000f000b2/terbatas-operator-uji.pdf', '7e571000-0000-4000-8000-0000000b0002'), 'rows=1');
select pg_temp.t_run('RT-03 operator inserting a terbatas row WITH RETURNING fails (row not readable by an operator): client must not chain .select()', 'authenticated', '7e571000-0000-4000-8000-0000000b0002',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000b2', '7e571000-0000-4000-8000-00000000bbbb', 'Terbatas oleh operator uji', 'nota_dinas', 'terbatas',
              '7e571000-0000-4000-8000-00000000bbbb/7e571000-0000-4000-8000-000000f000b2/terbatas-operator-uji.pdf', '7e571000-0000-4000-8000-0000000b0002') || ' returning id',
  'error', 'row-level security', '42501');
select pg_temp.t_run('RT-04 the same insert WITHOUT RETURNING (supabase-js .insert() alone, return=minimal) succeeds', 'authenticated', '7e571000-0000-4000-8000-0000000b0002',
  pg_temp.ins('7e571000-0000-4000-8000-000000d000b2', '7e571000-0000-4000-8000-00000000bbbb', 'Terbatas oleh operator uji', 'nota_dinas', 'terbatas',
              '7e571000-0000-4000-8000-00000000bbbb/7e571000-0000-4000-8000-000000f000b2/terbatas-operator-uji.pdf', '7e571000-0000-4000-8000-0000000b0002'),
  'rows=1');
select pg_temp.t_run('RT-05 the operator who uploaded a terbatas document cannot read it afterwards (by design: terbatas = admin/commander/officer)', 'authenticated', '7e571000-0000-4000-8000-0000000b0002',
  $q$select 1 from public.archive_documents where id = '7e571000-0000-4000-8000-000000d000b2'$q$, 'rows=0');
select pg_temp.t_check('RT-C01 no fixture document row remains in unit A; one (DB2) in unit B',
  (select count(*) filter (where d.unit_id = '7e571000-0000-4000-8000-00000000aaaa') = 0
      and count(*) filter (where d.unit_id = '7e571000-0000-4000-8000-00000000bbbb') = 1
     from public.archive_documents d where d.id::text like '7e571000-0000-4000-8000-%'));

-- =====================================================================================
-- X. Extra security cases (security review, 30 Nov 2026).
-- State here: no unit-A fixture rows remain; fixture accounts still exist.
-- PX1 rahasia by operator SIN, PX2 biasa by officer OPS, PX3 terbatas by operator SIN, PXO orphan of inactive commander.
-- =====================================================================================
select pg_temp.t_run('X-A01 operator SIN uploads PX1', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00001/rahasia-x.pdf', '7e571000-0000-4000-8000-0000000a0004'), 'rows=1');
select pg_temp.t_run('X-A02 operator SIN inserts DX1 rahasia for PX1', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d001', '7e571000-0000-4000-8000-00000000aaaa', 'Rahasia X', 'laporan', 'rahasia',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00001/rahasia-x.pdf', '7e571000-0000-4000-8000-0000000a0004'), 'rows=1');
select pg_temp.t_run('X-A03 officer OPS uploads PX2', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00002/biasa-x.pdf', '7e571000-0000-4000-8000-0000000a0003'), 'rows=1');
select pg_temp.t_run('X-A04 officer OPS inserts DX2 biasa for PX2', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d002', '7e571000-0000-4000-8000-00000000aaaa', 'Biasa X', 'surat_masuk', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00002/biasa-x.pdf', '7e571000-0000-4000-8000-0000000a0003'), 'rows=1');
select pg_temp.t_run('X-A05 operator SIN uploads PX3', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00003/terbatas-x.pdf', '7e571000-0000-4000-8000-0000000a0004'), 'rows=1');
select pg_temp.t_run('X-A06 operator SIN inserts DX3 terbatas for PX3 (no RETURNING)', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d003', '7e571000-0000-4000-8000-00000000aaaa', 'Terbatas X', 'nota_dinas', 'terbatas',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00003/terbatas-x.pdf', '7e571000-0000-4000-8000-0000000a0004'), 'rows=1');

-- rahasia file through storage
select pg_temp.t_run('X-D01 officer OPS cannot read rahasia file PX1 through storage', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00001/rahasia-x.pdf'), 'rows=0');
select pg_temp.t_run('X-D02 officer OPS folder listing (prefix) of unit A does not include rahasia PX1', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  $q$select 1 from storage.objects where bucket_id = 'arsip-kapal' and name like '7e571000-0000-4000-8000-00000000aaaa/%' and name like '%rahasia-x.pdf'$q$, 'rows=0');
select pg_temp.t_run('X-D03 viewer cannot read rahasia file PX1', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00001/rahasia-x.pdf'), 'rows=0');
select pg_temp.t_run('X-D04 officer OPS cannot claim hidden rahasia path PX1 with a biasa row (unique)', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d004', '7e571000-0000-4000-8000-00000000aaaa', 'Klaim X', 'laporan', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00001/rahasia-x.pdf', '7e571000-0000-4000-8000-0000000a0003'),
  'error', 'archive_documents_storage_path_key', '23505');
select pg_temp.t_run('X-D05 officer OPS still cannot read PX1 after the failed claim', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00001/rahasia-x.pdf'), 'rows=0');
-- uploader of a terbatas row (operator) has no file access once the row exists
select pg_temp.t_run('X-D06 operator SIN (uploader) cannot read own terbatas file PX3 while its row exists', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00003/terbatas-x.pdf'), 'rows=0');
select pg_temp.t_run('X-D07 operator SIN (uploader) cannot remove own terbatas file PX3 while its row exists', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00003/terbatas-x.pdf'), 'rows=0');

-- non-LOG delete / DEPLOG limits
select pg_temp.t_run('X-D08 commander OPS (non-LOG) cannot delete biasa DX2', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000e0d002'$q$, 'rows=0');
select pg_temp.t_run('X-D09 commander OPS (non-LOG) cannot remove file PX2', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00002/biasa-x.pdf'), 'rows=0');
select pg_temp.t_run('X-D10 operator SIN (non-LOG uploader) cannot delete own rahasia DX1', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000e0d001'$q$, 'rows=0');
select pg_temp.t_run('X-D11 operator LOG (DEPLOG) cannot delete rahasia DX1 of another uploader', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000e0d001'$q$, 'rows=0');
select pg_temp.t_run('X-D12 operator LOG (DEPLOG) cannot remove rahasia file PX1', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00001/rahasia-x.pdf'), 'rows=0');
select pg_temp.t_run('X-D13 admin LOG upsert (ON CONFLICT DO UPDATE) on DX2 refused: no UPDATE privilege', 'authenticated', '7e571000-0000-4000-8000-0000000a0009',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d002', '7e571000-0000-4000-8000-00000000aaaa', 'Timpa X', 'surat_masuk', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00009/timpa-x.pdf', '7e571000-0000-4000-8000-0000000a0009')
  || ' on conflict (id) do update set classification = ''biasa'', title = excluded.title',
  'error', 'permission denied', '42501');

-- viewer insert / uploaded_by spoofing
select pg_temp.t_run('X-D14 viewer insert with uploaded_by = viewer refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d005', '7e571000-0000-4000-8000-00000000aaaa', 'Viewer X', 'laporan', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00005/viewer-x.pdf', '7e571000-0000-4000-8000-0000000a0005'),
  'error', null, '42501');
select pg_temp.t_run('X-D15 viewer insert spoofing uploaded_by = admin refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d006', '7e571000-0000-4000-8000-00000000aaaa', 'Viewer X2', 'laporan', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00006/viewer-x2.pdf', '7e571000-0000-4000-8000-0000000a0001'),
  'error', null, '42501');
select pg_temp.t_run('X-D16 officer OPS insert spoofing uploaded_by = commander refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d007', '7e571000-0000-4000-8000-00000000aaaa', 'Spoof X', 'laporan', 'rahasia',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00007/spoof-x.pdf', '7e571000-0000-4000-8000-0000000a0002'),
  'error', 'atas nama akun sendiri', '42501');

-- cross-unit / path shape
select pg_temp.t_run('X-D17 operator unit B cannot claim unit-A file PX2 with a unit-B row (path not under own unit)', 'authenticated', '7e571000-0000-4000-8000-0000000b0002',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d008', '7e571000-0000-4000-8000-00000000bbbb', 'Silang X', 'laporan', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00002/biasa-x.pdf', '7e571000-0000-4000-8000-0000000b0002'),
  'error', 'Lokasi file arsip tidak valid', '22023');
select pg_temp.t_run('X-D18 admin unit B cannot read unit-A file PX2', 'authenticated', '7e571000-0000-4000-8000-0000000b0001',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00002/biasa-x.pdf'), 'rows=0');
select pg_temp.t_run('X-D19 admin LOG unit B cannot remove unit-A file PX2', 'authenticated', '7e571000-0000-4000-8000-0000000b0001',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00002/biasa-x.pdf'), 'rows=0');
select pg_temp.t_run('X-D20 row with upper-case unit folder refused (path not under unit)', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d009', '7e571000-0000-4000-8000-00000000aaaa', 'Huruf X', 'laporan', 'biasa',
              '7E571000-0000-4000-8000-00000000AAAA/7e571000-0000-4000-8000-000000e00010/huruf-x.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'Lokasi file arsip tidak valid', '22023');
select pg_temp.t_run('X-D21 upload with leading slash refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.up('/7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00011/garis-x.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'row-level security', '42501');
select pg_temp.t_run('X-D22 operator unit B upload ''<B>/../<A>/...'' is a literal key in the B folder (allowed)', 'authenticated', '7e571000-0000-4000-8000-0000000b0002',
  pg_temp.up('7e571000-0000-4000-8000-00000000bbbb/../7e571000-0000-4000-8000-00000000aaaa/titik-x.pdf', '7e571000-0000-4000-8000-0000000b0002'), 'rows=1');
select pg_temp.t_run('X-D23 admin unit A cannot read the ''<B>/../<A>/...'' object (no traversal into unit A)', 'authenticated', '7e571000-0000-4000-8000-0000000a0001',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000bbbb/../7e571000-0000-4000-8000-00000000aaaa/titik-x.pdf'), 'rows=0');
select pg_temp.t_run('X-D24 the owner (operator unit B) reads its literal-key orphan; nobody else does', 'authenticated', '7e571000-0000-4000-8000-0000000b0002',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000bbbb/../7e571000-0000-4000-8000-00000000aaaa/titik-x.pdf'), 'rows=1');

-- orphan access cannot be forged
select pg_temp.t_run('X-D25 viewer cannot forge an audit_logs DELETE entry (would grant orphan access)', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  $q$insert into public.audit_logs (unit_id, actor_id, action, table_name, old_data) values ('7e571000-0000-4000-8000-00000000aaaa', '7e571000-0000-4000-8000-0000000a0005', 'DELETE', 'archive_documents', '{"storage_path":"x"}')$q$,
  'error', null, '42501');
select pg_temp.t_run('X-D26 operator LOG cannot forge an audit_logs DELETE entry', 'authenticated', '7e571000-0000-4000-8000-0000000a0008',
  $q$insert into public.audit_logs (unit_id, actor_id, action, table_name, old_data) values ('7e571000-0000-4000-8000-00000000aaaa', '7e571000-0000-4000-8000-0000000a0008', 'DELETE', 'archive_documents', '{"storage_path":"x"}')$q$,
  'error', null, '42501');
select pg_temp.t_run('X-D27 anon cannot execute private.archive_orphan_accessible', 'anon', null,
  $q$select private.archive_orphan_accessible('x', 'y')$q$, 'error', null, '42501');
select pg_temp.t_run('X-D28 anon cannot read file PX2', 'anon', null,
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00002/biasa-x.pdf'), 'rows=0');
-- orphan owned by the inactive commander (created as owner role, as the Storage API would have earlier)
insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
values ('arsip-kapal', '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00012/nonaktif-x.pdf',
        '7e571000-0000-4000-8000-0000000a0006', '7e571000-0000-4000-8000-0000000a0006', '{"size": 1234, "mimetype": "application/pdf"}');
select pg_temp.t_run('X-D29 inactive account cannot read its own orphan', 'authenticated', '7e571000-0000-4000-8000-0000000a0006',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00012/nonaktif-x.pdf'), 'rows=0');
select pg_temp.t_run('X-D30 inactive account cannot remove its own orphan', 'authenticated', '7e571000-0000-4000-8000-0000000a0006',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00012/nonaktif-x.pdf'), 'rows=0');
-- X-S. Storage binding (security review SEC-1 / SEC-2): a row can only point at the caller's own uploaded
-- object, and a path that has a row cannot receive a new upload.
select pg_temp.t_run('X-S01 commander OPS cannot register the inactive account''s orphan as a biasa row (SEC-1)', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d010', '7e571000-0000-4000-8000-00000000aaaa', 'Klaim yatim X', 'laporan', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00012/nonaktif-x.pdf', '7e571000-0000-4000-8000-0000000a0002'),
  'error', 'bukan unggahan akun Anda', '42501');
select pg_temp.t_run('X-S02 the viewer still cannot read that orphan', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00012/nonaktif-x.pdf'), 'rows=0');
select pg_temp.t_run('X-S03 operator SIN uploads orphan PXY (row insert never happens)', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00013/rahasia-yatim.pdf', '7e571000-0000-4000-8000-0000000a0004'), 'rows=1');
select pg_temp.t_run('X-S04 viewer cannot read orphan PXY', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00013/rahasia-yatim.pdf'), 'rows=0');
select pg_temp.t_run('X-S05 commander OPS cannot claim orphan PXY with a biasa row (SEC-1)', 'authenticated', '7e571000-0000-4000-8000-0000000a0002',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d011', '7e571000-0000-4000-8000-00000000aaaa', 'Klaim yatim Y', 'laporan', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00013/rahasia-yatim.pdf', '7e571000-0000-4000-8000-0000000a0002'),
  'error', 'bukan unggahan akun Anda', '42501');
select pg_temp.t_run('X-S06 admin LOG cannot claim orphan PXY either', 'authenticated', '7e571000-0000-4000-8000-0000000a0009',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d012', '7e571000-0000-4000-8000-00000000aaaa', 'Klaim yatim Y2', 'laporan', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00013/rahasia-yatim.pdf', '7e571000-0000-4000-8000-0000000a0009'),
  'error', 'bukan unggahan akun Anda', '42501');
select pg_temp.t_run('X-S07 viewer still cannot read orphan PXY after the refused claims', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  pg_temp.sel_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00013/rahasia-yatim.pdf'), 'rows=0');
select pg_temp.t_run('X-S08 a row for a path with no uploaded object is refused', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d013', '7e571000-0000-4000-8000-00000000aaaa', 'Tanpa file X', 'laporan', 'biasa',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00014/tanpa-file.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'belum diunggah', '42501');
select pg_temp.t_run('X-S09 the uploader (operator SIN) can still register own orphan PXY (normal upload-then-insert)', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.ins('7e571000-0000-4000-8000-000000e0d014', '7e571000-0000-4000-8000-00000000aaaa', 'Rahasia yatim Y', 'laporan', 'rahasia',
              '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00013/rahasia-yatim.pdf', '7e571000-0000-4000-8000-0000000a0004'), 'rows=1');
select pg_temp.t_run('X-S10 DEPLOG recovery path: officer LOG removes file PX2 but keeps row DX2', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  pg_temp.del_obj('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00002/biasa-x.pdf'), 'rows=1');
select pg_temp.t_run('X-S11 operator SIN cannot upload a different file at the dangling path of DX2 (SEC-2)', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00002/biasa-x.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', 'row-level security', '42501');
select pg_temp.t_run('X-S12 the original uploader (officer OPS) cannot re-upload at that path either while the row exists', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00002/biasa-x.pdf', '7e571000-0000-4000-8000-0000000a0003'),
  'error', 'row-level security', '42501');
select pg_temp.t_run('X-S13 operator SIN cannot upload at the path of hidden rahasia row DX1 (object exists: also no overwrite)', 'authenticated', '7e571000-0000-4000-8000-0000000a0004',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00001/rahasia-x.pdf', '7e571000-0000-4000-8000-0000000a0004'),
  'error', null, null);
select pg_temp.t_run('X-S14 viewer: no object of another account behind row DX2', 'authenticated', '7e571000-0000-4000-8000-0000000a0005',
  $q$select 1 from storage.objects o join public.archive_documents d on d.storage_path = o.name
      where o.bucket_id = 'arsip-kapal' and d.id = '7e571000-0000-4000-8000-000000e0d002'$q$, 'rows=0');
select pg_temp.t_check('X-S15 no object exists at the dangling path of DX2 (nothing substituted)',
  not exists (select 1 from storage.objects o where o.bucket_id = 'arsip-kapal'
                and o.name = '7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00002/biasa-x.pdf'));
select pg_temp.t_run('X-S16 after DEPLOG deletes row DX2 (row first), the path is free again for a new upload', 'authenticated', '7e571000-0000-4000-8000-0000000a0007',
  $q$delete from public.archive_documents where id = '7e571000-0000-4000-8000-000000e0d002'$q$, 'rows=1');
select pg_temp.t_run('X-S17 officer OPS uploads at the freed path (no row binds it any more)', 'authenticated', '7e571000-0000-4000-8000-0000000a0003',
  pg_temp.up('7e571000-0000-4000-8000-00000000aaaa/7e571000-0000-4000-8000-000000e00002/biasa-x.pdf', '7e571000-0000-4000-8000-0000000a0003'), 'rows=1');
select pg_temp.t_run('X-S18 anon cannot execute private.archive_path_unclaimed', 'anon', null,
  $q$select private.archive_path_unclaimed('x')$q$, 'error', null, '42501');
select pg_temp.t_check('X-C01 DX1, DX3 and PXY rows exist; DX2 deleted; the refused claims left no row',
  (select count(*) = 3 from public.archive_documents where id in ('7e571000-0000-4000-8000-000000e0d001', '7e571000-0000-4000-8000-000000e0d003', '7e571000-0000-4000-8000-000000e0d014'))
  and not exists (select 1 from public.archive_documents where id in ('7e571000-0000-4000-8000-000000e0d002', '7e571000-0000-4000-8000-000000e0d010',
                    '7e571000-0000-4000-8000-000000e0d011', '7e571000-0000-4000-8000-000000e0d012', '7e571000-0000-4000-8000-000000e0d013')));

select pg_temp.t_check('INFO-01 fingerprint of the migration functions/policies (compare runs)',
  true,
  (select md5(string_agg(p.proname || ':' || p.prosrc, '|' order by p.proname))
     from pg_proc p
    where p.oid in ('private.is_archive_custodian()'::regprocedure,
                    'private.archive_orphan_accessible(text, text)'::regprocedure,
                    'private.archive_path_unclaimed(text)'::regprocedure,
                    'private.prepare_archive_document()'::regprocedure,
                    'private.check_archive_document_object()'::regprocedure))
  || ' / ' ||
  (select md5(string_agg(pol.polname || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '|' order by pol.polname))
     from pg_policy pol where pol.polrelid in ('public.archive_documents'::regclass, 'storage.objects'::regclass)
      and (pol.polrelid = 'public.archive_documents'::regclass or pol.polname like 'arsip kapal %')));

-- =====================================================================================
-- Result: ONE row (last result set before ROLLBACK)
-- =====================================================================================
select count(*) as total_cases,
       count(*) filter (where pass) as passed,
       count(*) filter (where not pass) as failed,
       coalesce(string_agg(case_no || ' ' || case_name || ' | expected ' || expected || ' | got ' || outcome
                           || coalesce(' | ' || left(detail, 160), ''), E'\n' order by case_no) filter (where not pass), 'none') as failures,
       max(detail) filter (where case_name like 'INFO-01%') as fingerprint
from pg_temp.t_results;

ROLLBACK;
