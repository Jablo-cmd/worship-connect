-- M-065 (DRAFT: written but NOT applied to any database; needs explicit approval before it is applied to worship-connect-prod).
--
--  1. Version 1 audio formats: stereo MP3 and WAV only. The table check and the bucket allow-list stop accepting M4A, OGG, AAC, FLAC and WebM
--     (M-064 allowed them). Storage can only compare the declared type, not look inside a file; content is checked by the browser and by
--     /api/tracks/verify using the same rules (src/lib/audio-validate.ts).
--  2. Cleanup of removed tracks' files. archive_track now queues the stored object for deletion after a 7-day grace period. A server job
--     (/api/cron/track-cleanup, service role) claims due rows, deletes the objects through the Storage API, and records success or the
--     error; failures are retried with growing delays. A file is never deleted while any performance item still references its track.
--     Uploads that were never finished within a day are archived and queued the same way.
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
  created_at timestamptz not null default now()
);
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
