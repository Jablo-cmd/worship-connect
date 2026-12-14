-- M-064: live tracks and performances (D-058).
--
--  * A TRACK is an audio file a band performs with (backing track, click, full mix, stem, loop). Audio lives in its own PRIVATE bucket
--    `performance-tracks`; the path is pre-registered by register_track() exactly like the files registry (M-018), so a client can only
--    upload to a path the database already issued, and only the uploader can use that issued path while the track is 'uploading'.
--    finish_track() checks the object really arrived (size and type read from storage) before the track becomes 'ready'.
--  * A PERFORMANCE is an ordered queue of tracks for an event (optionally linked to a service). Each queued item can carry a cue
--    note ("start after the offering") and may auto-play the next item. The DEFAULT IS NEVER TO AUTO-PLAY: a track ends and the next
--    one is cued, not started, so music cannot begin by surprise.
--  * Who may manage: holders of music.manage or production.manage for the organisation, and anyone who leads a team or department with
--    rehearsals.manage (band directors, vocal coaches, team leaders). Every active member can see and play ready tracks and performances,
--    because the players need them on stage. No new permission key is introduced.
--  * Rights: uploading requires the uploader to confirm the organisation may use the recording; the confirmation is stored with the
--    track. The platform does not verify rights (same stance as lyrics, D-040).
--  * Limits (technical guards, entitlements come later): 50 MB per file, 500 tracks and 2 GB of tracks per organisation.
--  * Removing a track archives it (it stops playing everywhere at once). The stored object is removed by a later server job, never by clients.
set lock_timeout = '10s';
set statement_timeout = '60s';

-- ------------------------------------------------------------------------------------------------ helpers
create or replace function private.holds_perm_anywhere(p_org uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.memberships m
    join public.organisations o on o.id = m.organisation_id and o.status = 'active'
    join public.membership_role_assignments a on a.membership_id = m.id and a.organisation_id = m.organisation_id
         and a.revoked_at is null and (a.expires_at is null or a.expires_at > now())
    join public.role_permissions rp on rp.role_id = a.role_id and rp.permission_key = p_perm
    join public.permissions pm on pm.key = rp.permission_key and a.scope_type = any (pm.allowed_scopes)
    where m.organisation_id = p_org and m.user_id = (select auth.uid()) and m.status = 'active') $$;

create or replace function private.can_manage_tracks(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member(p_org)
     and (private.has_perm(p_org, 'music.manage') or private.has_perm(p_org, 'production.manage') or private.holds_perm_anywhere(p_org, 'rehearsals.manage')) $$;

-- ------------------------------------------------------------------------------------------------ tracks
create table public.tracks (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id),
  title text not null check (char_length(btrim(title)) between 1 and 150),
  artist text check (artist is null or char_length(artist) <= 150),
  kind text not null default 'backing' check (kind in ('backing','click','full_mix','stem','loop','other')),
  song_id uuid,
  musical_key text check (musical_key is null or char_length(musical_key) <= 10),
  bpm smallint check (bpm is null or bpm between 20 and 300),
  notes text check (notes is null or char_length(notes) <= 500),
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('audio/mpeg','audio/mp4','audio/x-m4a','audio/wav','audio/x-wav','audio/ogg','audio/aac','audio/flac','audio/webm')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 52428800),
  duration_seconds integer check (duration_seconds is null or duration_seconds between 1 and 14400),
  status text not null default 'uploading' check (status in ('uploading','ready','archived')),
  rights_confirmed_at timestamptz not null,
  uploaded_by_membership_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  check (storage_path = organisation_id::text || '/' || id::text || '/' || split_part(storage_path, '/', 3)),
  foreign key (organisation_id, song_id) references public.songs (organisation_id, id),
  foreign key (organisation_id, uploaded_by_membership_id) references public.memberships (organisation_id, id)
);
create index tracks_org_idx on public.tracks (organisation_id, status, title);
create index tracks_song_idx on public.tracks (organisation_id, song_id);
create index tracks_uploader_idx on public.tracks (organisation_id, uploaded_by_membership_id);
alter table public.tracks enable row level security;
alter table public.tracks force row level security;
create trigger tracks_set_updated_at before update on public.tracks for each row execute function private.set_updated_at();
create trigger tracks_forbid_org_change before update on public.tracks for each row execute function private.forbid_org_change();

-- ------------------------------------------------------------------------------------------------ performances
create table public.performances (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  service_id uuid,
  event_at timestamptz,
  notes text check (notes is null or char_length(notes) <= 1000),
  archived_at timestamptz,
  created_by_membership_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, service_id) references public.services (organisation_id, id),
  foreign key (organisation_id, created_by_membership_id) references public.memberships (organisation_id, id)
);
create index performances_org_idx on public.performances (organisation_id, event_at desc nulls last);
create index performances_service_idx on public.performances (organisation_id, service_id);
create index performances_creator_idx on public.performances (organisation_id, created_by_membership_id);
alter table public.performances enable row level security;
alter table public.performances force row level security;
create trigger performances_set_updated_at before update on public.performances for each row execute function private.set_updated_at();
create trigger performances_forbid_org_change before update on public.performances for each row execute function private.forbid_org_change();

create table public.performance_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  performance_id uuid not null,
  track_id uuid not null,
  position integer not null check (position >= 1),
  cue_note text check (cue_note is null or char_length(cue_note) <= 200),
  auto_next boolean not null default false,
  gap_seconds smallint not null default 0 check (gap_seconds between 0 and 60),
  created_at timestamptz not null default now(),
  foreign key (organisation_id, performance_id) references public.performances (organisation_id, id) on delete cascade,
  foreign key (organisation_id, track_id) references public.tracks (organisation_id, id)
);
create index performance_items_perf_idx on public.performance_items (performance_id, position);
create index performance_items_track_idx on public.performance_items (organisation_id, track_id);
alter table public.performance_items enable row level security;
alter table public.performance_items force row level security;

-- ------------------------------------------------------------------------------------------------ RLS (read-only for clients)
grant select on public.tracks, public.performances, public.performance_items to authenticated;
create policy tracks_select on public.tracks for select to authenticated
  using ( organisation_id = any ((select private.my_org_array())::uuid[])
          and ( status = 'ready' or private.can_manage_tracks(organisation_id) ) );
create policy performances_select on public.performances for select to authenticated
  using ( organisation_id = any ((select private.my_org_array())::uuid[]) and archived_at is null );
create policy performance_items_select on public.performance_items for select to authenticated
  using ( organisation_id = any ((select private.my_org_array())::uuid[]) );

-- ------------------------------------------------------------------------------------------------ storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('performance-tracks', 'performance-tracks', false, 52428800,
        array['audio/mpeg','audio/mp4','audio/x-m4a','audio/wav','audio/x-wav','audio/ogg','audio/aac','audio/flac','audio/webm'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function private.can_upload_track_object(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tracks t
    where t.storage_path = p_name and t.status = 'uploading' and private.is_member(t.organisation_id)
      and t.uploaded_by_membership_id = private.my_membership_id(t.organisation_id)) $$;

create or replace function private.can_read_track_object(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tracks t where t.storage_path = p_name and t.status = 'ready' and private.is_member(t.organisation_id)) $$;
grant execute on function private.holds_perm_anywhere(uuid,text), private.can_manage_tracks(uuid), private.can_upload_track_object(text), private.can_read_track_object(text) to authenticated, service_role;

create policy perf_tracks_insert on storage.objects for insert to authenticated
  with check ( bucket_id = 'performance-tracks' and private.can_upload_track_object(name) );
create policy perf_tracks_read on storage.objects for select to authenticated
  using ( bucket_id = 'performance-tracks' and private.can_read_track_object(name) );
-- No UPDATE or DELETE policy: no overwrite and no client deletion. Removal is a server job.

-- ------------------------------------------------------------------------------------------------ RPCs: tracks
create or replace function public.register_track(
  p_org uuid, p_filename text, p_mime text, p_size bigint, p_title text, p_artist text default null, p_kind text default 'backing',
  p_song uuid default null, p_key text default null, p_bpm integer default null, p_duration integer default null, p_rights_confirmed boolean default false)
returns table (track_id uuid, storage_path text)
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := gen_random_uuid(); v_safe text; v_path text; v_me uuid := private.my_membership_id(p_org);
begin
  if v_me is null or not private.can_manage_tracks(p_org) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not coalesce(p_rights_confirmed, false) then raise exception 'rights_not_confirmed' using errcode = '23514'; end if;
  if (select count(*) from public.tracks t where t.organisation_id = p_org and t.status = 'uploading' and t.created_at > now() - interval '1 day') >= 30
     or (select count(*) from public.tracks t where t.organisation_id = p_org and t.status <> 'archived') >= 500
     or coalesce((select sum(t.size_bytes) from public.tracks t where t.organisation_id = p_org and t.status <> 'archived'), 0) + coalesce(p_size, 0) > 2147483648 then
    raise exception 'quota_exceeded' using errcode = '53400';
  end if;
  v_safe := left(regexp_replace(coalesce(nullif(btrim(p_filename), ''), 'track'), '[^A-Za-z0-9._-]', '_', 'g'), 120);
  v_path := p_org::text || '/' || v_id::text || '/' || v_safe;
  insert into public.tracks (id, organisation_id, title, artist, kind, song_id, musical_key, bpm, storage_path, mime_type, size_bytes, duration_seconds, rights_confirmed_at, uploaded_by_membership_id)
  values (v_id, p_org, btrim(p_title), nullif(btrim(coalesce(p_artist, '')), ''), p_kind, p_song, nullif(btrim(coalesce(p_key, '')), ''), p_bpm, v_path, p_mime, p_size, p_duration, now(), v_me);
  return query select v_id, v_path;
end $$;

-- Confirms the object arrived (size and type come from storage itself, not from the client) and makes the track playable.
create or replace function public.finish_track(p_track uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tracks; o record;
begin
  select * into t from public.tracks where id = p_track and status = 'uploading' for update;
  if not found or t.uploaded_by_membership_id is distinct from private.my_membership_id(t.organisation_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  select (metadata->>'size')::bigint as size, metadata->>'mimetype' as mime into o from storage.objects where bucket_id = 'performance-tracks' and name = t.storage_path;
  if not found then raise exception 'upload_missing' using errcode = '23514'; end if;
  if o.size is null or o.size <= 0 or o.size > 52428800 then raise exception 'upload_missing' using errcode = '23514'; end if;
  update public.tracks set status = 'ready', size_bytes = o.size where id = p_track;
  perform private.write_audit(t.organisation_id, 'track.uploaded', 'track', p_track);
end $$;

create or replace function public.update_track(p_track uuid, p_title text, p_artist text, p_kind text, p_key text, p_bpm integer, p_notes text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tracks;
begin
  select * into t from public.tracks where id = p_track and status <> 'archived' for update;
  if not found or not private.can_manage_tracks(t.organisation_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.tracks set title = btrim(p_title), artist = nullif(btrim(coalesce(p_artist, '')), ''), kind = p_kind, musical_key = nullif(btrim(coalesce(p_key, '')), ''),
         bpm = p_bpm, notes = nullif(btrim(coalesce(p_notes, '')), '') where id = p_track;
end $$;

create or replace function public.archive_track(p_track uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tracks;
begin
  select * into t from public.tracks where id = p_track and status <> 'archived' for update;
  if not found or not private.can_manage_tracks(t.organisation_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.tracks set status = 'archived' where id = p_track;
  delete from public.performance_items where track_id = p_track;
  perform private.write_audit(t.organisation_id, 'track.archived', 'track', p_track, null, 'notice');
end $$;

-- ------------------------------------------------------------------------------------------------ RPCs: performances
create or replace function private.renumber_performance(p_performance uuid) returns void
language sql security definer set search_path = '' as $$
  update public.performance_items i set position = n.rn
  from (select id, row_number() over (order by position, created_at, id)::integer as rn from public.performance_items where performance_id = p_performance) n
  where i.id = n.id and i.position <> n.rn $$;

create or replace function public.create_performance(p_org uuid, p_title text, p_service uuid default null, p_event_at timestamptz default null, p_notes text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_me uuid := private.my_membership_id(p_org);
begin
  if v_me is null or not private.can_manage_tracks(p_org) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.performances (organisation_id, title, service_id, event_at, notes, created_by_membership_id)
  values (p_org, btrim(p_title), p_service, p_event_at, nullif(btrim(coalesce(p_notes, '')), ''), v_me) returning id into v_id;
  perform private.write_audit(p_org, 'performance.created', 'performance', v_id);
  return v_id;
end $$;

create or replace function public.update_performance(p_performance uuid, p_title text, p_service uuid, p_event_at timestamptz, p_notes text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.performances;
begin
  select * into p from public.performances where id = p_performance and archived_at is null for update;
  if not found or not private.can_manage_tracks(p.organisation_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.performances set title = btrim(p_title), service_id = p_service, event_at = p_event_at, notes = nullif(btrim(coalesce(p_notes, '')), '') where id = p_performance;
end $$;

create or replace function public.archive_performance(p_performance uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.performances;
begin
  select * into p from public.performances where id = p_performance and archived_at is null for update;
  if not found or not private.can_manage_tracks(p.organisation_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.performances set archived_at = now() where id = p_performance;
end $$;

create or replace function public.add_performance_item(p_performance uuid, p_track uuid, p_cue text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.performances; v_id uuid;
begin
  select * into p from public.performances where id = p_performance and archived_at is null for update;
  if not found or not private.can_manage_tracks(p.organisation_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.tracks t where t.id = p_track and t.organisation_id = p.organisation_id and t.status = 'ready') then raise exception 'forbidden' using errcode = '42501'; end if;
  if (select count(*) from public.performance_items i where i.performance_id = p_performance) >= 100 then raise exception 'too_many_items' using errcode = '54000'; end if;
  insert into public.performance_items (organisation_id, performance_id, track_id, position, cue_note)
  values (p.organisation_id, p_performance, p_track, coalesce((select max(position) from public.performance_items where performance_id = p_performance), 0) + 1, nullif(btrim(coalesce(p_cue, '')), ''))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.set_performance_item(p_item uuid, p_cue text, p_auto_next boolean, p_gap integer) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.performance_items;
begin
  select * into i from public.performance_items where id = p_item for update;
  if not found or not private.can_manage_tracks(i.organisation_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.performance_items set cue_note = nullif(btrim(coalesce(p_cue, '')), ''), auto_next = coalesce(p_auto_next, false), gap_seconds = greatest(0, least(coalesce(p_gap, 0), 60)) where id = p_item;
end $$;

create or replace function public.remove_performance_item(p_item uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.performance_items;
begin
  select * into i from public.performance_items where id = p_item for update;
  if not found or not private.can_manage_tracks(i.organisation_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.performance_items where id = p_item;
  perform private.renumber_performance(i.performance_id);
end $$;

create or replace function public.move_performance_item(p_item uuid, p_delta integer) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.performance_items; v_other uuid;
begin
  select * into i from public.performance_items where id = p_item for update;
  if not found or not private.can_manage_tracks(i.organisation_id) or p_delta not in (-1, 1) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.renumber_performance(i.performance_id);
  select * into i from public.performance_items where id = p_item;
  select id into v_other from public.performance_items where performance_id = i.performance_id and position = i.position + p_delta;
  if v_other is null then return; end if;
  update public.performance_items set position = case when id = p_item then i.position + p_delta else i.position end where id in (p_item, v_other);
end $$;

create or replace function public.duplicate_performance(p_performance uuid, p_title text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.performances; v_id uuid;
begin
  select * into p from public.performances where id = p_performance and archived_at is null;
  if not found or not private.can_manage_tracks(p.organisation_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.performances (organisation_id, title, notes, created_by_membership_id)
  values (p.organisation_id, coalesce(nullif(btrim(coalesce(p_title, '')), ''), left(p.title || ' (copy)', 120)), p.notes, private.my_membership_id(p.organisation_id)) returning id into v_id;
  insert into public.performance_items (organisation_id, performance_id, track_id, position, cue_note, auto_next, gap_seconds)
  select i.organisation_id, v_id, i.track_id, i.position, i.cue_note, i.auto_next, i.gap_seconds
  from public.performance_items i join public.tracks t on t.id = i.track_id and t.status = 'ready' where i.performance_id = p_performance;
  perform private.renumber_performance(v_id);
  return v_id;
end $$;

-- Do I manage tracks here? (menus only; every action is checked again by the functions above)
create or replace function public.my_track_access(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select private.can_manage_tracks(p_org) $$;

revoke execute on function private.renumber_performance(uuid) from public, anon, authenticated;
revoke execute on function
  public.register_track(uuid,text,text,bigint,text,text,text,uuid,text,integer,integer,boolean), public.finish_track(uuid), public.update_track(uuid,text,text,text,text,integer,text),
  public.archive_track(uuid), public.create_performance(uuid,text,uuid,timestamptz,text), public.update_performance(uuid,text,uuid,timestamptz,text), public.archive_performance(uuid),
  public.add_performance_item(uuid,uuid,text), public.set_performance_item(uuid,text,boolean,integer), public.remove_performance_item(uuid), public.move_performance_item(uuid,integer),
  public.duplicate_performance(uuid,text), public.my_track_access(uuid) from public, anon;
grant execute on function
  public.register_track(uuid,text,text,bigint,text,text,text,uuid,text,integer,integer,boolean), public.finish_track(uuid), public.update_track(uuid,text,text,text,text,integer,text),
  public.archive_track(uuid), public.create_performance(uuid,text,uuid,timestamptz,text), public.update_performance(uuid,text,uuid,timestamptz,text), public.archive_performance(uuid),
  public.add_performance_item(uuid,uuid,text), public.set_performance_item(uuid,text,boolean,integer), public.remove_performance_item(uuid), public.move_performance_item(uuid,integer),
  public.duplicate_performance(uuid,text), public.my_track_access(uuid) to authenticated;
