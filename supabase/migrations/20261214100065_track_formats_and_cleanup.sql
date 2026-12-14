-- M-065 (DRAFT: written but NOT applied to any database; needs explicit approval before it is applied to worship-connect-prod).
--
--  1. Version 1 audio formats: stereo MP3 and WAV only. The table check and the bucket allow-list stop accepting M4A, OGG, AAC, FLAC and WebM
--     (M-064 allowed them). Storage can only compare the declared type, not look inside a file; content is checked by the browser and by
--     /api/tracks/verify using the same rules (src/lib/audio-validate.ts).
--  2. Cleanup of removed tracks' files. archive_track now queues the stored object for deletion after a 7-day grace period. A server job
--     (/api/cron/track-cleanup, service role) claims due rows, deletes the objects through the Storage API, and records success or the
--     error; failures are retried with growing delays. A file is never deleted while any performance item still references its track.
--     Uploads that were never finished within a day are archived and queued the same way.
--  3. Catalogue conformance. M-062 and M-064 created eight tenant tables without the catalogue's UNIQUE (organisation_id, id) target and
--     the organisation_id immutability trigger (pgTAP CAT-07 and CAT-14 fail on them). Only RPCs write these tables, so nothing was
--     exploitable, but the release gate requires both. This adds them; it changes no data.
--  4. Closes the finish_track bypass. A track can only become ready after the SERVER has read its stored bytes and recorded
--     content_verified_at through mark_track_verified (service role only, never callable by a signed-in user). finish_track also
--     re-checks that the caller may still manage tracks and that the stored object's size and type equal what was registered.
--  Forward-recovery: nothing here drops data. To undo 1, re-add the wider check; to undo 2, stop the cron route (the queue table is inert).
set lock_timeout = '10s';
set statement_timeout = '60s';

-- ------------------------------------------------------------------------------------------------ 1. formats
alter table public.tracks drop constraint tracks_mime_type_check;
alter table public.tracks add constraint tracks_mime_type_check check (mime_type in ('audio/mpeg', 'audio/wav', 'audio/x-wav'));
update storage.buckets set allowed_mime_types = array['audio/mpeg', 'audio/wav', 'audio/x-wav'] where id = 'performance-tracks';

-- ------------------------------------------------------------------------------------------------ 2. cleanup queue
create table public.track_file_cleanup (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id),
  track_id uuid not null,
  storage_path text not null unique,
  reason text not null check (reason in ('archived', 'abandoned_upload')),
  due_at timestamptz not null default now() + interval '7 days',
  attempts integer not null default 0,
  last_error text check (last_error is null or char_length(last_error) <= 500),
  locked_until timestamptz,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organisation_id, id)
);
create trigger track_file_cleanup_forbid_org_change before update on public.track_file_cleanup for each row execute function private.forbid_org_change();
create index track_file_cleanup_due_idx on public.track_file_cleanup (due_at) where done_at is null;
create index track_file_cleanup_org_idx on public.track_file_cleanup (organisation_id);
alter table public.track_file_cleanup enable row level security;
alter table public.track_file_cleanup force row level security;
revoke all on public.track_file_cleanup from anon, authenticated;       -- no client policy and no grant: server job only

create or replace function public.archive_track(p_track uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tracks;
begin
  select * into t from public.tracks where id = p_track and status <> 'archived' for update;
  if not found or not private.can_manage_tracks(t.organisation_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.tracks set status = 'archived' where id = p_track;
  delete from public.performance_items where track_id = p_track;
  insert into public.track_file_cleanup (organisation_id, track_id, storage_path, reason)
  values (t.organisation_id, t.id, t.storage_path, 'archived') on conflict (storage_path) do nothing;
  perform private.write_audit(t.organisation_id, 'track.archived', 'track', p_track, null, 'notice');
end $$;

-- Unfinished uploads older than a day are archived and queued (their object, if any, is removed after the grace period).
create or replace function private.sweep_abandoned_uploads() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with gone as (
    update public.tracks set status = 'archived' where status = 'uploading' and created_at < now() - interval '1 day' returning id, organisation_id, storage_path)
  insert into public.track_file_cleanup (organisation_id, track_id, storage_path, reason, due_at)
  select organisation_id, id, storage_path, 'abandoned_upload', now() from gone on conflict (storage_path) do nothing;
  get diagnostics n = row_count; return n;
end $$;

-- Claim due work for the server job. Only archived tracks nothing references; each claim holds the row for 10 minutes.
create or replace function public.claim_track_cleanup(p_limit integer default 20) returns table (id uuid, storage_path text)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.sweep_abandoned_uploads();
  return query
  with due as (
    select c.id from public.track_file_cleanup c
    join public.tracks t on t.id = c.track_id and t.status = 'archived'
    where c.done_at is null and c.due_at <= now() and (c.locked_until is null or c.locked_until < now()) and c.attempts < 12
      and not exists (select 1 from public.performance_items pi where pi.track_id = c.track_id)
    order by c.due_at limit greatest(1, least(coalesce(p_limit, 20), 100)) for update of c skip locked)
  update public.track_file_cleanup c set attempts = c.attempts + 1, locked_until = now() + interval '10 minutes'
  from due where c.id = due.id returning c.id, c.storage_path;
end $$;

-- Record the outcome. Success is final and idempotent; an error schedules a retry after 2^attempts minutes (capped at about a day).
create or replace function public.complete_track_cleanup(p_id uuid, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_error is null then
    update public.track_file_cleanup set done_at = coalesce(done_at, now()), last_error = null, locked_until = null where id = p_id;
  else
    update public.track_file_cleanup set last_error = left(p_error, 500), locked_until = now() + least(power(2, attempts), 1440) * interval '1 minute' where id = p_id and done_at is null;
  end if;
end $$;

revoke execute on function public.claim_track_cleanup(integer), public.complete_track_cleanup(uuid, text), private.sweep_abandoned_uploads() from public, anon, authenticated;
grant execute on function public.claim_track_cleanup(integer), public.complete_track_cleanup(uuid, text) to service_role;

-- ------------------------------------------------------------------------------------------------ 3. catalogue conformance (CAT-07, CAT-14)
-- space_members and space_reads are (space, member) junctions with no id column: they get the immutability trigger only and are listed with the other leaf tables in CAT-07.
alter table public.messages add constraint messages_org_id_key unique (organisation_id, id);
alter table public.pings add constraint pings_org_id_key unique (organisation_id, id);
alter table public.announcements add constraint announcements_org_id_key unique (organisation_id, id);
alter table public.meetings add constraint meetings_org_id_key unique (organisation_id, id);
alter table public.performance_items add constraint performance_items_org_id_key unique (organisation_id, id);
create trigger space_members_forbid_org_change before update on public.space_members for each row execute function private.forbid_org_change();
create trigger space_reads_forbid_org_change before update on public.space_reads for each row execute function private.forbid_org_change();
create trigger messages_forbid_org_change before update on public.messages for each row execute function private.forbid_org_change();
create trigger pings_forbid_org_change before update on public.pings for each row execute function private.forbid_org_change();
create trigger announcements_forbid_org_change before update on public.announcements for each row execute function private.forbid_org_change();
create trigger meetings_forbid_org_change before update on public.meetings for each row execute function private.forbid_org_change();
create trigger performance_items_forbid_org_change before update on public.performance_items for each row execute function private.forbid_org_change();

-- ------------------------------------------------------------------------------------------------ 4. finish_track gate
alter table public.tracks add column content_verified_at timestamptz;
alter table public.tracks add column content_format text check (content_format is null or content_format in ('mp3', 'wav'));

-- Service role only: the server route calls this after it has read the stored bytes and applied the audio rules. Never granted to clients.
create or replace function public.mark_track_verified(p_track uuid, p_format text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.tracks set content_verified_at = now(), content_format = p_format where id = p_track and status = 'uploading';
  if not found then raise exception 'not_uploading' using errcode = '23514'; end if;
end $$;
revoke execute on function public.mark_track_verified(uuid, text) from public, anon, authenticated;
grant execute on function public.mark_track_verified(uuid, text) to service_role;

create or replace function public.finish_track(p_track uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tracks; o record;
begin
  select * into t from public.tracks where id = p_track and status = 'uploading' for update;
  -- same generic answer for "no such upload", "not yours" and "no longer allowed", so nothing is revealed
  if not found or t.uploaded_by_membership_id is distinct from private.my_membership_id(t.organisation_id) or not private.can_manage_tracks(t.organisation_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if t.content_verified_at is null then raise exception 'not_verified' using errcode = '23514'; end if;
  select (metadata->>'size')::bigint as size, metadata->>'mimetype' as mime into o from storage.objects where bucket_id = 'performance-tracks' and name = t.storage_path;
  if not found then raise exception 'upload_missing' using errcode = '23514'; end if;
  -- the object must be exactly what was registered and verified: same size, same declared type (x-wav and wav are one type)
  if o.size is distinct from t.size_bytes or replace(coalesce(o.mime, ''), 'audio/x-wav', 'audio/wav') <> replace(t.mime_type, 'audio/x-wav', 'audio/wav') then
    raise exception 'upload_mismatch' using errcode = '23514';
  end if;
  update public.tracks set status = 'ready' where id = p_track;
  perform private.write_audit(t.organisation_id, 'track.uploaded', 'track', p_track);
end $$;
