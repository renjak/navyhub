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
