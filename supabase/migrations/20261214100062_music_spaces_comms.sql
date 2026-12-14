-- M-062: music-organisation communication: spaces (one public space plus group spaces such as Vocals, Band, Engineers), chat,
-- urgent pings with acknowledgement, announcements, instant meetings, and the music leadership roles. Decision D-056.
--
--  * A SPACE is a room. Exactly one PUBLIC space per organisation (everyone active is in it, no membership rows needed) and any
--    number of GROUP spaces (members only). Spaces never grant cross-group reading: `channels.manage` lets a leader create and
--    populate a group, not read it (matrix 2.6).
--  * Everything is written through RPCs (never direct table writes) so rate limits, audit and realtime fan-out are in one place.
--  * Realtime follows D-035: private Broadcast, ID-ONLY payloads, sent from triggers/RPCs. Topics:
--      org:{org}:space:{space}      new/edited messages, announcements, meetings of that space (read = can_read_space)
--      org:{org}:me:{membership}    pings addressed to that person and acknowledgements of pings they sent (exactly that person)
--  * A PING is a person-to-person alert ("monitor 3 is dead, check the wedge") that stays 'sent' until the recipient answers with a
--    one-tap reply. It is limited to people who share the space, so you cannot ping a stranger.
--  * MEETINGS are rooms inside a space. Any number can run at once in any space. The room code is unguessable and readable only by
--    people who can read the space; the video itself is delivered by an external room provider chosen in the app.
set lock_timeout = '10s';
set statement_timeout = '60s';

-- ------------------------------------------------------------------------------------------------ member craft line
-- "Background Vocal / Lead Singer, Alto" or "Bass Guitar": what a person plays or sings, shown beside their name.
alter table public.memberships add column craft text check (craft is null or char_length(craft) <= 120);
grant update (craft) on public.memberships to authenticated;

-- ------------------------------------------------------------------------------------------------ music roles
-- Permission sets are COPIED from existing system roles, so no new permission keys and no privilege that is not already in the matrix.
insert into public.roles (id, system_key, name, description, is_system, assignable_scopes, show_in_directory) values
  ('00000000-0000-4000-8000-000000000009', 'music_director', 'Music Director', 'Leads the whole music ministry: songs, services, rehearsals and people', true, '{organisation,campus}', true),
  ('00000000-0000-4000-8000-00000000000a', 'vocal_coach', 'Vocal Coach', 'Trains and runs rehearsals for the vocal groups', true, '{organisation,department,team}', true),
  ('00000000-0000-4000-8000-00000000000b', 'choir_leader', 'Choir Leader', 'Leads the choir and its rehearsals', true, '{organisation,department,team}', true),
  ('00000000-0000-4000-8000-00000000000c', 'band_director', 'Band Director', 'Leads the band and its rehearsals', true, '{organisation,department,team}', true);

insert into public.role_permissions (role_id, permission_key)
select n.id, rp.permission_key
from (values ('music_director', 'worship_director'), ('vocal_coach', 'team_leader'), ('choir_leader', 'department_leader'), ('band_director', 'department_leader')) as m (new_key, src_key)
join public.roles n on n.system_key = m.new_key
join public.roles s on s.system_key = m.src_key
join public.role_permissions rp on rp.role_id = s.id;

-- ------------------------------------------------------------------------------------------------ spaces
create table public.spaces (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id),
  kind text not null check (kind in ('public','group')),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text check (description is null or char_length(description) <= 300),
  icon text check (icon is null or char_length(icon) <= 8),
  archived_at timestamptz,
  created_by_membership_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, created_by_membership_id) references public.memberships (organisation_id, id)
);
create unique index spaces_one_public_uq on public.spaces (organisation_id) where kind = 'public' and archived_at is null;
create unique index spaces_name_uq on public.spaces (organisation_id, lower(name)) where archived_at is null;
create index spaces_created_by_idx on public.spaces (organisation_id, created_by_membership_id);
alter table public.spaces enable row level security;
alter table public.spaces force row level security;
create trigger spaces_set_updated_at before update on public.spaces for each row execute function private.set_updated_at();
create trigger spaces_forbid_org_change before update on public.spaces for each row execute function private.forbid_org_change();

create table public.space_members (
  space_id uuid not null,
  organisation_id uuid not null,
  membership_id uuid not null,
  role text not null default 'member' check (role in ('member','moderator')),
  title text check (title is null or char_length(btrim(title)) between 1 and 60),     -- "FOH Engineer", "Monitor Engineer", "Alto lead"
  added_at timestamptz not null default now(),
  primary key (space_id, membership_id),
  foreign key (organisation_id, space_id) references public.spaces (organisation_id, id) on delete cascade,
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id)
);
create index space_members_member_idx on public.space_members (organisation_id, membership_id);
alter table public.space_members enable row level security;
alter table public.space_members force row level security;

create table public.space_reads (
  space_id uuid not null,
  organisation_id uuid not null,
  membership_id uuid not null,
  last_read_at timestamptz not null default now(),
  primary key (space_id, membership_id),
  foreign key (organisation_id, space_id) references public.spaces (organisation_id, id) on delete cascade,
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id)
);
create index space_reads_member_idx on public.space_reads (organisation_id, membership_id);
alter table public.space_reads enable row level security;
alter table public.space_reads force row level security;

-- ------------------------------------------------------------------------------------------------ access helpers
create or replace function private.can_read_space(p_space uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.spaces s
    where s.id = p_space and s.archived_at is null and private.is_member(s.organisation_id)
      and (s.kind = 'public' or exists (select 1 from public.space_members sm
                                         where sm.space_id = s.id and sm.membership_id = private.my_membership_id(s.organisation_id)))) $$;

create or replace function private.can_run_space(p_space uuid) returns boolean      -- moderator of the space, or holder of channels.manage
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.spaces s
    where s.id = p_space and s.archived_at is null and private.is_member(s.organisation_id)
      and (private.has_perm(s.organisation_id, 'channels.manage')
           or exists (select 1 from public.space_members sm where sm.space_id = s.id and sm.role = 'moderator'
                       and sm.membership_id = private.my_membership_id(s.organisation_id)))) $$;

create or replace function private.shares_space(p_space uuid, p_membership uuid) returns boolean   -- can that other person read this space?
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.spaces s join public.memberships m on m.id = p_membership and m.organisation_id = s.organisation_id and m.status = 'active'
    where s.id = p_space and s.archived_at is null
      and (s.kind = 'public' or exists (select 1 from public.space_members sm where sm.space_id = s.id and sm.membership_id = p_membership))) $$;

-- Realtime: extend the topic policy with the space topic.
create or replace function private.can_read_topic(p_topic text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare p text[] := string_to_array(p_topic, ':'); v_org uuid := private.try_uuid(p[2]); v_id uuid := private.try_uuid(p[4]);
begin
  if p[1] is distinct from 'org' or v_org is null or not private.is_member(v_org) then return false; end if;
  return case p[3]
    when 'me'       then v_id is not null and v_id = private.my_membership_id(v_org)
    when 'presence' then p[4] is null
    when 'space'    then v_id is not null and private.can_read_space(v_id)
    else false end;
end $$;

-- ------------------------------------------------------------------------------------------------ messages
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  space_id uuid not null,
  sender_membership_id uuid not null,
  kind text not null default 'text' check (kind in ('text','system')),
  body text not null check (char_length(body) <= 4000),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by_membership_id uuid,
  check (deleted_at is not null or char_length(btrim(body)) >= 1),
  foreign key (organisation_id, space_id) references public.spaces (organisation_id, id) on delete cascade,
  foreign key (organisation_id, sender_membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, deleted_by_membership_id) references public.memberships (organisation_id, id)
);
create index messages_space_time_idx on public.messages (space_id, created_at desc);
create index messages_sender_idx on public.messages (organisation_id, sender_membership_id, created_at desc);
create index messages_deleted_by_idx on public.messages (organisation_id, deleted_by_membership_id);
alter table public.messages enable row level security;
alter table public.messages force row level security;

-- ------------------------------------------------------------------------------------------------ pings
create table public.pings (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  space_id uuid,
  from_membership_id uuid not null,
  to_membership_id uuid not null,
  message text check (message is null or char_length(btrim(message)) between 1 and 280),
  urgent boolean not null default false,
  status text not null default 'sent' check (status in ('sent','acknowledged')),
  response text check (response in ('on_it','need_a_minute','cannot_now')),
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  check ((status = 'acknowledged') = (acknowledged_at is not null)),
  check (from_membership_id <> to_membership_id),
  foreign key (organisation_id, space_id) references public.spaces (organisation_id, id) on delete set null (space_id),
  foreign key (organisation_id, from_membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, to_membership_id) references public.memberships (organisation_id, id)
);
create index pings_to_idx on public.pings (organisation_id, to_membership_id, created_at desc);
create index pings_from_idx on public.pings (organisation_id, from_membership_id, created_at desc);
create index pings_space_idx on public.pings (organisation_id, space_id);
alter table public.pings enable row level security;
alter table public.pings force row level security;

-- ------------------------------------------------------------------------------------------------ announcements
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  space_id uuid,                                      -- NULL = the whole organisation
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  important boolean not null default false,
  pinned boolean not null default false,
  author_membership_id uuid,
  expires_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (organisation_id, space_id) references public.spaces (organisation_id, id) on delete cascade,
  foreign key (organisation_id, author_membership_id) references public.memberships (organisation_id, id)
);
create index announcements_org_idx on public.announcements (organisation_id, created_at desc);
create index announcements_space_idx on public.announcements (space_id, created_at desc);
create index announcements_author_idx on public.announcements (organisation_id, author_membership_id);
alter table public.announcements enable row level security;
alter table public.announcements force row level security;

-- ------------------------------------------------------------------------------------------------ meetings
create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  space_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  room_code text not null unique default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  started_by_membership_id uuid,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  foreign key (organisation_id, space_id) references public.spaces (organisation_id, id) on delete cascade,
  foreign key (organisation_id, started_by_membership_id) references public.memberships (organisation_id, id)
);
create index meetings_space_idx on public.meetings (space_id, started_at desc);
create index meetings_starter_idx on public.meetings (organisation_id, started_by_membership_id);
alter table public.meetings enable row level security;
alter table public.meetings force row level security;

-- ------------------------------------------------------------------------------------------------ RLS (read-only for clients)
grant select on public.spaces, public.space_members, public.space_reads, public.messages, public.pings, public.announcements, public.meetings to authenticated;

create policy spaces_select on public.spaces for select to authenticated
  using ( archived_at is null and organisation_id = any ((select private.my_org_array())::uuid[])
          and ( kind = 'public' or private.can_read_space(id) or private.has_perm(organisation_id, 'channels.manage') ) );
create policy space_members_select on public.space_members for select to authenticated
  using ( organisation_id = any ((select private.my_org_array())::uuid[])
          and ( private.can_read_space(space_id) or private.has_perm(organisation_id, 'channels.manage') ) );
create policy space_reads_select on public.space_reads for select to authenticated
  using ( membership_id = (select private.my_membership_id(organisation_id)) );
create policy messages_select on public.messages for select to authenticated
  using ( organisation_id = any ((select private.my_org_array())::uuid[]) and private.can_read_space(space_id) );
create policy pings_select on public.pings for select to authenticated
  using ( organisation_id = any ((select private.my_org_array())::uuid[])
          and (select private.my_membership_id(organisation_id)) in (from_membership_id, to_membership_id) );
create policy announcements_select on public.announcements for select to authenticated
  using ( organisation_id = any ((select private.my_org_array())::uuid[]) and archived_at is null
          and ( space_id is null or private.can_read_space(space_id) ) );
create policy meetings_select on public.meetings for select to authenticated
  using ( organisation_id = any ((select private.my_org_array())::uuid[]) and private.can_read_space(space_id) );

-- ------------------------------------------------------------------------------------------------ realtime fan-out (id-only)
create or replace function private.broadcast(p_topic text, p_event text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(jsonb_build_object('id', p_id), p_event, p_topic, true);
exception when others then null;     -- the database is the source of truth; a lost broadcast only delays a refresh
end $$;

create or replace function private.messages_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.broadcast('org:' || new.organisation_id || ':space:' || new.space_id, 'message', new.id);
  return new;
end $$;
create trigger messages_broadcast after insert or update on public.messages for each row execute function private.messages_broadcast();

create or replace function private.announcements_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.space_id is not null then perform private.broadcast('org:' || new.organisation_id || ':space:' || new.space_id, 'announcement', new.id); end if;
  return new;
end $$;
create trigger announcements_broadcast after insert on public.announcements for each row execute function private.announcements_broadcast();

create or replace function private.meetings_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.broadcast('org:' || new.organisation_id || ':space:' || new.space_id, 'meeting', new.id);
  return new;
end $$;
create trigger meetings_broadcast after insert or update on public.meetings for each row execute function private.meetings_broadcast();

-- ------------------------------------------------------------------------------------------------ standard spaces
-- Not callable by clients. Runs for every new organisation and once for existing ones below.
create or replace function private.seed_standard_spaces(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.spaces (organisation_id, kind, name, description, icon) values
    (p_org, 'public', 'Public space', 'Everyone in the music ministry. Quick meetings, general chat and notices.', '🎶')
  on conflict do nothing;
  insert into public.spaces (organisation_id, kind, name, description, icon) values
    (p_org, 'group', 'Vocals', 'Singers: lead, background, choir.', '🎤'),
    (p_org, 'group', 'Band', 'Musicians: keys, guitars, bass, drums.', '🎸'),
    (p_org, 'group', 'Engineers', 'FOH, monitors, stage, lighting and broadcast. Use pings for live problems.', '🎚️'),
    (p_org, 'group', 'Leadership', 'Music director, choir leader, band director and vocal coach.', '⭐')
  on conflict do nothing;
end $$;

create or replace function private.seed_spaces_on_new_org() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform private.seed_standard_spaces(new.id); return new; end $$;
create trigger organisations_seed_spaces after insert on public.organisations for each row execute function private.seed_spaces_on_new_org();

select private.seed_standard_spaces(o.id) from public.organisations o;

-- ------------------------------------------------------------------------------------------------ RPCs: spaces
create or replace function public.create_space(p_org uuid, p_name text, p_description text default null, p_icon text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_me uuid := private.my_membership_id(p_org);
begin
  if v_me is null or not private.has_perm(p_org, 'channels.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.spaces (organisation_id, kind, name, description, icon, created_by_membership_id)
  values (p_org, 'group', btrim(p_name), nullif(btrim(coalesce(p_description, '')), ''), nullif(btrim(coalesce(p_icon, '')), ''), v_me) returning id into v_id;
  insert into public.space_members (space_id, organisation_id, membership_id, role) values (v_id, p_org, v_me, 'moderator');
  perform private.write_audit(p_org, 'space.created', 'space', v_id);
  return v_id;
end $$;

create or replace function public.archive_space(p_space uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.spaces;
begin
  select * into s from public.spaces where id = p_space and archived_at is null for update;
  if not found or s.kind = 'public' or not private.is_member(s.organisation_id) or not private.has_perm(s.organisation_id, 'channels.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.spaces set archived_at = now() where id = p_space;
  perform private.write_audit(s.organisation_id, 'space.archived', 'space', p_space);
end $$;

create or replace function public.add_space_member(p_space uuid, p_membership uuid, p_title text default null, p_moderator boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.spaces;
begin
  select * into s from public.spaces where id = p_space and archived_at is null;
  if not found or s.kind = 'public' or not private.can_run_space(p_space) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships m where m.id = p_membership and m.organisation_id = s.organisation_id and m.status = 'active') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.space_members (space_id, organisation_id, membership_id, role, title)
  values (p_space, s.organisation_id, p_membership, case when p_moderator then 'moderator' else 'member' end, nullif(btrim(coalesce(p_title, '')), ''))
  on conflict (space_id, membership_id) do update set title = excluded.title, role = excluded.role;
  perform private.write_audit(s.organisation_id, 'space.member_set', 'space', p_space, jsonb_build_object('membership_id', p_membership));
end $$;

create or replace function public.remove_space_member(p_space uuid, p_membership uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.spaces; v_me uuid;
begin
  select * into s from public.spaces where id = p_space and archived_at is null;
  if not found or s.kind = 'public' then raise exception 'forbidden' using errcode = '42501'; end if;
  v_me := private.my_membership_id(s.organisation_id);
  if v_me is null or not (p_membership = v_me or private.can_run_space(p_space)) then raise exception 'forbidden' using errcode = '42501'; end if;
  if exists (select 1 from public.space_members where space_id = p_space and membership_id = p_membership and role = 'moderator')
     and (select count(*) from public.space_members where space_id = p_space and role = 'moderator') = 1 and p_membership = v_me
     and not private.has_perm(s.organisation_id, 'channels.manage') then
    raise exception 'last_moderator' using errcode = '23514';
  end if;
  delete from public.space_members where space_id = p_space and membership_id = p_membership;
end $$;

-- Add everyone currently on a team to a group space in one step (people who join the team later are added by repeating it).
create or replace function public.add_team_to_space(p_space uuid, p_team uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.spaces; v_n integer;
begin
  select * into s from public.spaces where id = p_space and archived_at is null;
  if not found or s.kind = 'public' or not private.can_run_space(p_space) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.teams t where t.id = p_team and t.organisation_id = s.organisation_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.space_members (space_id, organisation_id, membership_id)
  select p_space, s.organisation_id, tm.membership_id from public.team_memberships tm
  join public.memberships m on m.id = tm.membership_id and m.status = 'active'
  where tm.team_id = p_team and tm.organisation_id = s.organisation_id and tm.status = 'active'
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- My spaces with the newest activity and how many messages I have not read.
create or replace function public.my_spaces(p_org uuid)
returns table (id uuid, kind text, name text, description text, icon text, member_count integer, my_role text, last_message_at timestamptz, unread integer, open_meetings integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org);
begin
  if v_me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select s.id, s.kind, s.name, s.description, s.icon,
         case when s.kind = 'public' then (select count(*)::int from public.memberships m where m.organisation_id = p_org and m.status = 'active')
              else (select count(*)::int from public.space_members sm where sm.space_id = s.id) end,
         (select sm.role from public.space_members sm where sm.space_id = s.id and sm.membership_id = v_me),
         (select max(x.created_at) from public.messages x where x.space_id = s.id),
         (select count(*)::int from public.messages x where x.space_id = s.id and x.sender_membership_id <> v_me and x.deleted_at is null
            and x.created_at > coalesce((select r.last_read_at from public.space_reads r where r.space_id = s.id and r.membership_id = v_me), '-infinity')),
         (select count(*)::int from public.meetings mt where mt.space_id = s.id and mt.ended_at is null and mt.started_at > now() - interval '12 hours')
  from public.spaces s
  where s.organisation_id = p_org and s.archived_at is null and private.can_read_space(s.id)
  order by (s.kind = 'public') desc, s.name;
end $$;

create or replace function public.mark_space_read(p_space uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.spaces;
begin
  select * into s from public.spaces where id = p_space;
  if not found or not private.can_read_space(p_space) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.space_reads (space_id, organisation_id, membership_id, last_read_at)
  values (p_space, s.organisation_id, private.my_membership_id(s.organisation_id), now())
  on conflict (space_id, membership_id) do update set last_read_at = now();
end $$;

-- ------------------------------------------------------------------------------------------------ RPCs: chat
create or replace function public.send_message(p_space uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.spaces; v_me uuid; v_id uuid;
begin
  select * into s from public.spaces where id = p_space and archived_at is null;
  if not found or not private.can_read_space(p_space) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_me := private.my_membership_id(s.organisation_id);
  if char_length(btrim(coalesce(p_body, ''))) = 0 or char_length(p_body) > 4000 then raise exception 'invalid_message' using errcode = '23514'; end if;
  if (select count(*) from public.messages x where x.sender_membership_id = v_me and x.created_at > now() - interval '1 minute') >= 40 then
    raise exception 'throttled' using errcode = '54000';
  end if;
  insert into public.messages (organisation_id, space_id, sender_membership_id, body) values (s.organisation_id, p_space, v_me, btrim(p_body)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.edit_message(p_message uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = p_message and deleted_at is null for update;
  if not found or m.sender_membership_id is distinct from private.my_membership_id(m.organisation_id) or not private.can_read_space(m.space_id)
     or m.created_at < now() - interval '1 day' then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_body, ''))) = 0 or char_length(p_body) > 4000 then raise exception 'invalid_message' using errcode = '23514'; end if;
  update public.messages set body = btrim(p_body), edited_at = now() where id = p_message;
end $$;

-- Own messages anywhere; anyone else's only by a moderator of a group space or a holder of messages.moderate in the PUBLIC space
-- (matrix 2.6: moderation never reaches into private conversations).
create or replace function public.delete_message(p_message uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.messages; s public.spaces; v_me uuid;
begin
  select * into m from public.messages where id = p_message and deleted_at is null for update;
  if not found or not private.can_read_space(m.space_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into s from public.spaces where id = m.space_id;
  v_me := private.my_membership_id(m.organisation_id);
  if not ( m.sender_membership_id = v_me
        or (s.kind = 'public' and private.has_perm(m.organisation_id, 'messages.moderate'))
        or (s.kind = 'group' and exists (select 1 from public.space_members sm where sm.space_id = s.id and sm.membership_id = v_me and sm.role = 'moderator')) ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.messages set body = '', deleted_at = now(), deleted_by_membership_id = v_me where id = p_message;
  if m.sender_membership_id <> v_me then perform private.write_audit(m.organisation_id, 'message.removed', 'message', p_message); end if;
end $$;

-- ------------------------------------------------------------------------------------------------ RPCs: pings
create or replace function public.send_ping(p_space uuid, p_to uuid[], p_message text default null, p_urgent boolean default true) returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.spaces; v_me uuid; t uuid; v_id uuid; v_n integer := 0;
begin
  select * into s from public.spaces where id = p_space and archived_at is null;
  if not found or not private.can_read_space(p_space) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_me := private.my_membership_id(s.organisation_id);
  if p_to is null or cardinality(p_to) = 0 or cardinality(p_to) > 10 then raise exception 'invalid_ping' using errcode = '23514'; end if;
  if p_message is not null and char_length(btrim(p_message)) > 280 then raise exception 'invalid_ping' using errcode = '23514'; end if;
  if (select count(*) from public.pings x where x.from_membership_id = v_me and x.created_at > now() - interval '1 minute') + cardinality(p_to) > 30 then
    raise exception 'throttled' using errcode = '54000';
  end if;
  foreach t in array (select array_agg(distinct x) from unnest(p_to) x) loop
    if t = v_me or not private.shares_space(p_space, t) then raise exception 'forbidden' using errcode = '42501'; end if;
    insert into public.pings (organisation_id, space_id, from_membership_id, to_membership_id, message, urgent)
    values (s.organisation_id, p_space, v_me, t, nullif(btrim(coalesce(p_message, '')), ''), coalesce(p_urgent, true)) returning id into v_id;
    perform private.broadcast('org:' || s.organisation_id || ':me:' || t, 'ping', v_id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function public.answer_ping(p_ping uuid, p_response text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.pings;
begin
  select * into p from public.pings where id = p_ping for update;
  if not found or p.to_membership_id is distinct from private.my_membership_id(p.organisation_id) or p_response not in ('on_it','need_a_minute','cannot_now') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.pings set status = 'acknowledged', response = p_response, acknowledged_at = now() where id = p_ping;
  perform private.broadcast('org:' || p.organisation_id || ':me:' || p.from_membership_id, 'ping_answer', p_ping);
end $$;

-- People I can ping in a space, with the title they hold there ("Monitor Engineer"). Never returns anyone outside the space.
create or replace function public.space_people(p_space uuid)
returns table (membership_id uuid, display_name text, craft text, title text, role text)
language plpgsql stable security definer set search_path = '' as $$
declare s public.spaces;
begin
  select * into s from public.spaces where id = p_space and archived_at is null;
  if not found or not private.can_read_space(p_space) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select m.id, m.display_name, m.craft, sm.title, sm.role
  from public.memberships m
  left join public.space_members sm on sm.space_id = p_space and sm.membership_id = m.id
  where m.organisation_id = s.organisation_id and m.status = 'active' and (s.kind = 'public' or sm.membership_id is not null)
  order by (sm.role = 'moderator') desc nulls last, m.display_name;
end $$;

-- ------------------------------------------------------------------------------------------------ RPCs: announcements and meetings
create or replace function public.post_announcement(p_org uuid, p_space uuid, p_title text, p_body text, p_important boolean default false, p_pinned boolean default false, p_expires_at timestamptz default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org); v_id uuid;
begin
  if v_me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_space is null then
    if not private.has_perm(p_org, 'announcements.publish') then raise exception 'forbidden' using errcode = '42501'; end if;
  else
    if not exists (select 1 from public.spaces s where s.id = p_space and s.organisation_id = p_org and s.archived_at is null)
       or not (private.has_perm(p_org, 'announcements.publish') or private.can_run_space(p_space)) or not private.can_read_space(p_space) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;
  insert into public.announcements (organisation_id, space_id, title, body, important, pinned, author_membership_id, expires_at)
  values (p_org, p_space, btrim(p_title), btrim(p_body), coalesce(p_important, false), coalesce(p_pinned, false), v_me, p_expires_at) returning id into v_id;
  perform private.write_audit(p_org, 'announcement.posted', 'announcement', v_id);
  return v_id;
end $$;

create or replace function public.archive_announcement(p_announcement uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.announcements;
begin
  select * into a from public.announcements where id = p_announcement and archived_at is null for update;
  if not found or not private.is_member(a.organisation_id)
     or not ( a.author_membership_id = private.my_membership_id(a.organisation_id) or private.has_perm(a.organisation_id, 'announcements.publish')
              or (a.space_id is not null and private.can_run_space(a.space_id)) ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.announcements set archived_at = now() where id = p_announcement;
end $$;

create or replace function public.start_meeting(p_space uuid, p_title text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.spaces; v_me uuid; v_id uuid;
begin
  select * into s from public.spaces where id = p_space and archived_at is null;
  if not found or not private.can_read_space(p_space) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_me := private.my_membership_id(s.organisation_id);
  if (select count(*) from public.meetings x where x.space_id = p_space and x.ended_at is null and x.started_at > now() - interval '12 hours') >= 10 then
    raise exception 'too_many_meetings' using errcode = '54000';
  end if;
  insert into public.meetings (organisation_id, space_id, title, started_by_membership_id)
  values (s.organisation_id, p_space, coalesce(nullif(btrim(coalesce(p_title, '')), ''), 'Quick meeting'), v_me) returning id into v_id;
  return v_id;
end $$;

create or replace function public.end_meeting(p_meeting uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.meetings;
begin
  select * into m from public.meetings where id = p_meeting and ended_at is null for update;
  if not found or not private.can_read_space(m.space_id)
     or not ( m.started_by_membership_id = private.my_membership_id(m.organisation_id) or private.can_run_space(m.space_id) ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.meetings set ended_at = now() where id = p_meeting;
end $$;

-- ------------------------------------------------------------------------------------------------ privileges
revoke execute on function private.seed_standard_spaces(uuid), private.seed_spaces_on_new_org(), private.broadcast(text,text,uuid),
  private.messages_broadcast(), private.announcements_broadcast(), private.meetings_broadcast() from public, anon, authenticated;
grant execute on function private.can_read_space(uuid), private.can_run_space(uuid), private.shares_space(uuid,uuid), private.can_read_topic(text) to authenticated, service_role;

revoke execute on function
  public.create_space(uuid,text,text,text), public.archive_space(uuid), public.add_space_member(uuid,uuid,text,boolean), public.remove_space_member(uuid,uuid),
  public.add_team_to_space(uuid,uuid), public.my_spaces(uuid), public.mark_space_read(uuid), public.send_message(uuid,text), public.edit_message(uuid,text),
  public.delete_message(uuid), public.send_ping(uuid,uuid[],text,boolean), public.answer_ping(uuid,text), public.space_people(uuid),
  public.post_announcement(uuid,uuid,text,text,boolean,boolean,timestamptz), public.archive_announcement(uuid), public.start_meeting(uuid,text), public.end_meeting(uuid)
  from public, anon;
grant execute on function
  public.create_space(uuid,text,text,text), public.archive_space(uuid), public.add_space_member(uuid,uuid,text,boolean), public.remove_space_member(uuid,uuid),
  public.add_team_to_space(uuid,uuid), public.my_spaces(uuid), public.mark_space_read(uuid), public.send_message(uuid,text), public.edit_message(uuid,text),
  public.delete_message(uuid), public.send_ping(uuid,uuid[],text,boolean), public.answer_ping(uuid,text), public.space_people(uuid),
  public.post_announcement(uuid,uuid,text,text,boolean,boolean,timestamptz), public.archive_announcement(uuid), public.start_meeting(uuid,text), public.end_meeting(uuid)
  to authenticated;
