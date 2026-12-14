-- M-068: multi-team / section targeting, member voice-part and instrument profiles, and team-membership synchronisation.
-- NEW migration (M-066/M-067 are not edited by this one). Requires M-058 (rehearsals), M-062 (spaces), M-065 and M-067 (notifications).
--  1. member_voice_parts / member_instruments: who sings which part and plays what (own profile, or by members.manage).
--  2. rehearsal_audiences: ONE rehearsal can target the whole organisation, teams, voice parts (optionally inside a team), instruments
--     (optionally inside a team) and named people. The audience is stored (auditable) and resolved to participants without duplicates.
--  3. Synchronisation: when someone joins/leaves a team, changes voice part or instrument, or is suspended, scheduled rehearsals that have not finished
--     are re-resolved. Only people added by the audience (added_via='audience') are ever removed; manual invitations, past rehearsals,
--     and anyone with an attendance record are never touched.
--  4. space_teams: a group space can be linked to teams; membership that came from a team follows that team (no stale access).
-- Forward recovery: nothing here drops data; to undo, drop the triggers (private.*_sync) and leave the tables inert.

-- ------------------------------------------------------------------------------------------------ 1. profiles
create table public.member_voice_parts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  membership_id uuid not null,
  voice_part text not null check (voice_part in ('lead','soprano','alto','tenor','bass','harmony','other')),
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (membership_id, voice_part),
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id) on delete cascade
);
create unique index member_voice_parts_one_primary on public.member_voice_parts (membership_id) where is_primary;
create index member_voice_parts_part_idx on public.member_voice_parts (organisation_id, voice_part);
create table public.member_instruments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  membership_id uuid not null,
  instrument text not null check (char_length(btrim(instrument)) between 1 and 60),
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id) on delete cascade
);
create unique index member_instruments_unique on public.member_instruments (membership_id, lower(instrument));
create unique index member_instruments_one_primary on public.member_instruments (membership_id) where is_primary;
create index member_instruments_name_idx on public.member_instruments (organisation_id, lower(instrument));

-- ------------------------------------------------------------------------------------------------ 2. audiences
create table public.rehearsal_audiences (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  rehearsal_id uuid not null,
  kind text not null check (kind in ('organisation','team','voice_part','instrument','member')),
  team_id uuid,
  voice_part text check (voice_part is null or voice_part in ('lead','soprano','alto','tenor','bass','harmony','other')),
  instrument text check (instrument is null or char_length(btrim(instrument)) between 1 and 60),
  membership_id uuid,
  created_by_membership_id uuid,
  created_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, rehearsal_id) references public.rehearsals (organisation_id, id) on delete cascade,
  foreign key (organisation_id, team_id) references public.teams (organisation_id, id),
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, created_by_membership_id) references public.memberships (organisation_id, id),
  check ( (kind = 'organisation' and team_id is null and voice_part is null and instrument is null and membership_id is null)
       or (kind = 'team'       and team_id is not null and voice_part is null and instrument is null and membership_id is null)
       or (kind = 'voice_part' and voice_part is not null and instrument is null and membership_id is null)
       or (kind = 'instrument' and instrument is not null and voice_part is null and membership_id is null)
       or (kind = 'member'     and membership_id is not null and team_id is null and voice_part is null and instrument is null) )
);
create unique index rehearsal_audiences_unique on public.rehearsal_audiences
  (rehearsal_id, kind, coalesce(team_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(voice_part, ''), coalesce(lower(instrument), ''), coalesce(membership_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index rehearsal_audiences_team_idx on public.rehearsal_audiences (organisation_id, team_id) where team_id is not null;
create index rehearsal_audiences_kind_idx on public.rehearsal_audiences (organisation_id, kind);

alter table public.rehearsal_participants add column added_via text not null default 'manual' check (added_via in ('manual', 'audience'));

-- ------------------------------------------------------------------------------------------------ 4. spaces follow teams
create table public.space_teams (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  space_id uuid not null,
  team_id uuid not null,
  added_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (space_id, team_id),
  foreign key (organisation_id, space_id) references public.spaces (organisation_id, id) on delete cascade,
  foreign key (organisation_id, team_id) references public.teams (organisation_id, id)
);
alter table public.space_members add column source_team_id uuid;
alter table public.space_members add constraint space_members_source_team_fk foreign key (organisation_id, source_team_id) references public.teams (organisation_id, id);

create index rehearsal_audiences_member_idx on public.rehearsal_audiences (organisation_id, membership_id) where membership_id is not null;
create index space_teams_team_idx on public.space_teams (organisation_id, team_id);
create index space_members_source_team_idx on public.space_members (organisation_id, source_team_id) where source_team_id is not null;

-- ------------------------------------------------------------------------------------------------ RLS, grants, tenant triggers
do $$ declare t text; begin
  foreach t in array array['member_voice_parts','member_instruments','rehearsal_audiences','space_teams'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create trigger %I before update on public.%I for each row execute function private.forbid_org_change()', t || '_forbid_org_change', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
-- Names, teams, voice parts and instruments are shared inside an organisation (as the permissions matrix already does for names and teams).
create policy member_voice_parts_select on public.member_voice_parts for select to authenticated using (organisation_id = any ((select private.my_org_array())::uuid[]));
create policy member_instruments_select on public.member_instruments for select to authenticated using (organisation_id = any ((select private.my_org_array())::uuid[]));
-- Who was invited, and why, is for people who run the rehearsal (and the invitee's own team leaders), not for everyone.
create policy rehearsal_audiences_select on public.rehearsal_audiences for select to authenticated
  using (organisation_id = any ((select private.my_org_array())::uuid[]) and private.reh_perm_id(rehearsal_id, 'rehearsals.manage'));
create policy space_teams_select on public.space_teams for select to authenticated using (organisation_id = any ((select private.my_org_array())::uuid[]) and private.can_read_space(space_id));

-- ------------------------------------------------------------------------------------------------ audience resolution and sync
-- The ONE place that decides who an audience means. p_audiences is the JSON form of the rows (kind, team_id, voice_part, instrument, membership_id).
create or replace function private.resolve_members(p_org uuid, p_audiences jsonb) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct m.id from jsonb_to_recordset(p_audiences) as a(kind text, team_id uuid, voice_part text, instrument text, membership_id uuid)
  join public.memberships m on m.organisation_id = p_org and m.status = 'active'
  where (
       a.kind = 'organisation'
    or (a.kind = 'team' and exists (select 1 from public.team_memberships tm where tm.team_id = a.team_id and tm.membership_id = m.id and tm.status = 'active'))
    or (a.kind = 'voice_part' and exists (select 1 from public.member_voice_parts vp where vp.membership_id = m.id and vp.voice_part = a.voice_part)
        and (a.team_id is null or exists (select 1 from public.team_memberships tm where tm.team_id = a.team_id and tm.membership_id = m.id and tm.status = 'active')))
    or (a.kind = 'instrument' and exists (select 1 from public.member_instruments mi where mi.membership_id = m.id and lower(mi.instrument) = lower(btrim(a.instrument)))
        and (a.team_id is null or exists (select 1 from public.team_memberships tm where tm.team_id = a.team_id and tm.membership_id = m.id and tm.status = 'active')))
    or (a.kind = 'member' and a.membership_id = m.id)) $$;

create or replace function private.resolve_audience(p_rehearsal uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select private.resolve_members(r.organisation_id, coalesce((select jsonb_agg(to_jsonb(a)) from public.rehearsal_audiences a where a.rehearsal_id = r.id), '[]'::jsonb))
  from public.rehearsals r where r.id = p_rehearsal $$;

-- Brings a FUTURE scheduled rehearsal's participants in line with its stored audience. Never removes manual invitations or anyone with attendance.
create or replace function private.sync_rehearsal_audience(p_rehearsal uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals;
begin
  select * into r from public.rehearsals where id = p_rehearsal;
  if not found or r.status <> 'scheduled' or r.ends_at <= now() then return; end if;      -- a rehearsal that has finished is history: never changed
  if not exists (select 1 from public.rehearsal_audiences where rehearsal_id = p_rehearsal) then return; end if;     -- legacy rehearsals: invitations stay manual
  insert into public.rehearsal_participants (organisation_id, rehearsal_id, membership_id, added_via)
  select r.organisation_id, p_rehearsal, x, 'audience' from private.resolve_audience(p_rehearsal) x
  on conflict (rehearsal_id, membership_id) do nothing;
  delete from public.rehearsal_participants p
  where p.rehearsal_id = p_rehearsal and p.added_via = 'audience'
    and p.membership_id not in (select private.resolve_audience(p_rehearsal))
    and not exists (select 1 from public.attendance_records a where a.rehearsal_id = p_rehearsal and a.membership_id = p.membership_id);
end $$;

-- The owning team (who may manage the rehearsal later): the one chosen, else the only team(s) named when everything is team-scoped, else none (organisation level).
create or replace function private.audience_owner(p_team uuid, p_audiences jsonb) returns uuid
language sql stable set search_path = '' as $$
  select coalesce(p_team, case when jsonb_typeof(p_audiences) = 'array' and jsonb_array_length(p_audiences) > 0 and not exists (
       select 1 from jsonb_to_recordset(p_audiences) as x(kind text, team_id uuid) where x.kind in ('organisation', 'member') or x.team_id is null)
     then (select min(x.team_id::text)::uuid from jsonb_to_recordset(p_audiences) as x(kind text, team_id uuid)) end) $$;

-- Shape and permission check: the caller may only invite the parts of the audience they manage.
create or replace function private.check_audiences(p_org uuid, p_owner_team uuid, p_audiences jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare a record;
begin
  if p_audiences is null or jsonb_typeof(p_audiences) <> 'array' or jsonb_array_length(p_audiences) > 50 then raise exception 'invalid' using errcode = '22023'; end if;
  for a in select * from jsonb_to_recordset(p_audiences) as x(kind text, team_id uuid, voice_part text, instrument text, membership_id uuid) loop
    if a.kind is null then raise exception 'invalid' using errcode = '22023'; end if;
    if a.kind = 'organisation' or (a.kind in ('voice_part', 'instrument') and a.team_id is null) then
      if not private.reh_perm(p_org, null, 'rehearsals.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
    elsif a.kind in ('team', 'voice_part', 'instrument') then
      if a.team_id is null or not private.reh_perm(p_org, a.team_id, 'rehearsals.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
    elsif a.kind = 'member' then
      if not private.reh_perm(p_org, p_owner_team, 'rehearsals.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
    else raise exception 'invalid' using errcode = '22023'; end if;
  end loop;
end $$;

-- Validates and stores an audience (a JSON array), then synchronises.
create or replace function private.apply_audiences(p_rehearsal uuid, p_org uuid, p_owner_team uuid, p_audiences jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org);
begin
  perform private.check_audiences(p_org, p_owner_team, p_audiences);
  delete from public.rehearsal_audiences where rehearsal_id = p_rehearsal;
  insert into public.rehearsal_audiences (organisation_id, rehearsal_id, kind, team_id, voice_part, instrument, membership_id, created_by_membership_id)
  select p_org, p_rehearsal, x.kind, x.team_id, x.voice_part, nullif(btrim(x.instrument), ''), x.membership_id, v_me
  from jsonb_to_recordset(p_audiences) as x(kind text, team_id uuid, voice_part text, instrument text, membership_id uuid) on conflict do nothing;
  perform private.sync_rehearsal_audience(p_rehearsal);
  perform private.write_audit(p_org, 'rehearsal.audience_set', 'rehearsal', p_rehearsal, jsonb_build_object('audiences', p_audiences));
end $$;

-- "How many people will this reach?" before anything is saved or sent. Same permission rules as creating.
create or replace function public.preview_audience(p_org uuid, p_team uuid, p_audiences jsonb) returns table (invited integer, sample text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.my_membership_id(p_org) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.check_audiences(p_org, private.audience_owner(p_team, p_audiences), p_audiences);
  if not private.reh_perm(p_org, private.audience_owner(p_team, p_audiences), 'rehearsals.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select count(*)::integer, (array_agg(q.display_name order by q.display_name))[1:5]
    from (select m.display_name from public.memberships m where m.id in (select private.resolve_members(p_org, p_audiences))) q;
end $$;

-- One call: create the rehearsal, store its audience, invite the resolved people. All or nothing.
create or replace function public.create_rehearsal_targeted(p_org uuid, p_team uuid, p_service uuid, p_title text, p_starts timestamptz, p_ends timestamptz,
  p_location text default null, p_agenda text default null, p_objectives text default null, p_audiences jsonb default '[]'::jsonb)
returns table (rehearsal_id uuid, invited integer)
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_owner uuid; v_n integer;
begin
  if p_audiences is null or jsonb_typeof(p_audiences) <> 'array' then raise exception 'invalid' using errcode = '22023'; end if;
  v_owner := private.audience_owner(p_team, p_audiences);
  if not private.reh_perm(p_org, v_owner, 'rehearsals.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.rehearsals (organisation_id, team_id, service_id, title, starts_at, ends_at, location_text, agenda, objectives)
  values (p_org, v_owner, p_service, p_title, p_starts, p_ends, nullif(btrim(coalesce(p_location, '')), ''), nullif(btrim(coalesce(p_agenda, '')), ''), nullif(btrim(coalesce(p_objectives, '')), ''))
  returning id into v_id;
  perform private.apply_audiences(v_id, p_org, v_owner, p_audiences);
  select count(*)::integer into v_n from public.rehearsal_participants p where p.rehearsal_id = v_id;     -- qualified: rehearsal_id is also an OUT column of this function
  return query select v_id, v_n;
end $$;

create or replace function public.set_rehearsal_audience(p_rehearsal uuid, p_audiences jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals; v_n integer;
begin
  if not private.can_manage_rehearsal(p_rehearsal) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.rehearsals where id = p_rehearsal for update;
  if r.ends_at <= now() then raise exception 'invalid_state' using errcode = '23514'; end if;
  perform private.apply_audiences(p_rehearsal, r.organisation_id, r.team_id, p_audiences);
  select count(*)::integer into v_n from public.rehearsal_participants where rehearsal_id = p_rehearsal;
  return v_n;
end $$;

-- ------------------------------------------------------------------------------------------------ profile writers
create or replace function private.write_profile(p_org uuid, p_membership uuid, p_voice text[], p_primary_voice text, p_instruments text[], p_primary_instrument text) returns void
language plpgsql security definer set search_path = '' as $$
declare v text; i text; clean text[] := '{}'; k text;
begin
  if coalesce(array_length(p_voice, 1), 0) > 7 or coalesce(array_length(p_instruments, 1), 0) > 10 then raise exception 'invalid' using errcode = '22023'; end if;
  if exists (select 1 from unnest(coalesce(p_voice, '{}')) x where x not in ('lead','soprano','alto','tenor','bass','harmony','other')) then raise exception 'invalid' using errcode = '22023'; end if;
  if p_primary_voice is not null and not (p_primary_voice = any (coalesce(p_voice, '{}'))) then raise exception 'invalid' using errcode = '22023'; end if;
  foreach i in array coalesce(p_instruments, '{}') loop
    k := btrim(i);
    if char_length(k) not between 1 and 60 then raise exception 'invalid' using errcode = '22023'; end if;
    if not (lower(k) = any (select lower(c) from unnest(clean) c)) then clean := clean || k; end if;
  end loop;
  if p_primary_instrument is not null and not (lower(btrim(p_primary_instrument)) = any (select lower(c) from unnest(clean) c)) then raise exception 'invalid' using errcode = '22023'; end if;
  delete from public.member_voice_parts where membership_id = p_membership and not (voice_part = any (coalesce(p_voice, '{}')));
  update public.member_voice_parts set is_primary = false where membership_id = p_membership and is_primary;
  foreach v in array coalesce(p_voice, '{}') loop
    insert into public.member_voice_parts (organisation_id, membership_id, voice_part) values (p_org, p_membership, v) on conflict (membership_id, voice_part) do nothing;
  end loop;
  if p_primary_voice is not null then update public.member_voice_parts set is_primary = true where membership_id = p_membership and voice_part = p_primary_voice; end if;
  delete from public.member_instruments where membership_id = p_membership and not (lower(instrument) = any (select lower(c) from unnest(clean) c));
  update public.member_instruments set is_primary = false where membership_id = p_membership and is_primary;
  foreach i in array clean loop
    insert into public.member_instruments (organisation_id, membership_id, instrument) values (p_org, p_membership, i) on conflict (membership_id, lower(instrument)) do nothing;
  end loop;
  if p_primary_instrument is not null then update public.member_instruments set is_primary = true where membership_id = p_membership and lower(instrument) = lower(btrim(p_primary_instrument)); end if;
  perform private.write_audit(p_org, 'member.profile_updated', 'membership', p_membership);
end $$;

create or replace function public.set_my_profile(p_org uuid, p_voice_parts text[], p_primary_voice text default null, p_instruments text[] default '{}', p_primary_instrument text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org);
begin
  if v_me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.write_profile(p_org, v_me, p_voice_parts, p_primary_voice, p_instruments, p_primary_instrument);
end $$;

create or replace function public.set_member_profile(p_membership uuid, p_voice_parts text[], p_primary_voice text default null, p_instruments text[] default '{}', p_primary_instrument text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  select organisation_id into v_org from public.memberships where id = p_membership;
  if v_org is null or not private.has_perm(v_org, 'members.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.write_profile(v_org, p_membership, p_voice_parts, p_primary_voice, p_instruments, p_primary_instrument);
end $$;

-- ------------------------------------------------------------------------------------------------ spaces follow linked teams
create or replace function private.sync_space_team(p_space uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.spaces; v_n integer;
begin
  select * into s from public.spaces where id = p_space and archived_at is null and kind = 'group';
  if not found then return 0; end if;
  insert into public.space_members (space_id, organisation_id, membership_id, source_team_id)
  select p_space, s.organisation_id, tm.membership_id, (array_agg(tm.team_id order by tm.team_id::text))[1]
  from public.space_teams st join public.team_memberships tm on tm.team_id = st.team_id and tm.status = 'active'
  join public.memberships m on m.id = tm.membership_id and m.status = 'active'
  where st.space_id = p_space group by tm.membership_id on conflict do nothing;
  get diagnostics v_n = row_count;
  delete from public.space_members sm where sm.space_id = p_space and sm.source_team_id is not null and sm.role = 'member'
    and not exists (select 1 from public.space_teams st join public.team_memberships tm on tm.team_id = st.team_id and tm.status = 'active'
                    join public.memberships m on m.id = tm.membership_id and m.status = 'active'
                    where st.space_id = p_space and tm.membership_id = sm.membership_id);
  return v_n;
end $$;

create or replace function public.add_team_to_space(p_space uuid, p_team uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.spaces;
begin
  select * into s from public.spaces where id = p_space and archived_at is null;
  if not found or s.kind = 'public' or not private.can_run_space(p_space) then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.teams t where t.id = p_team and t.organisation_id = s.organisation_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.space_teams (organisation_id, space_id, team_id) values (s.organisation_id, p_space, p_team) on conflict (space_id, team_id) do nothing;
  return private.sync_space_team(p_space);
end $$;

create or replace function public.remove_team_from_space(p_space uuid, p_team uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.spaces s where s.id = p_space and s.archived_at is null and s.kind = 'group') or not private.can_run_space(p_space) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.space_teams where space_id = p_space and team_id = p_team;
  perform private.sync_space_team(p_space);
end $$;

-- ------------------------------------------------------------------------------------------------ synchronisation triggers
create or replace function private.team_membership_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_team uuid := coalesce(new.team_id, old.team_id); v_org uuid := coalesce(new.organisation_id, old.organisation_id); x record;
begin
  for x in select distinct a.rehearsal_id from public.rehearsal_audiences a join public.rehearsals h on h.id = a.rehearsal_id
           where a.organisation_id = v_org and a.team_id = v_team and h.status = 'scheduled' and h.ends_at > now() loop
    perform private.sync_rehearsal_audience(x.rehearsal_id);
  end loop;
  for x in select space_id from public.space_teams where organisation_id = v_org and team_id = v_team loop
    perform private.sync_space_team(x.space_id);
  end loop;
  return null;
end $$;
create trigger team_memberships_sync after insert or update of status or delete on public.team_memberships for each row execute function private.team_membership_sync();

create or replace function private.membership_status_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
declare x record;
begin
  if new.status is not distinct from old.status then return null; end if;
  for x in select distinct a.rehearsal_id from public.rehearsal_audiences a join public.rehearsals h on h.id = a.rehearsal_id
           where a.organisation_id = new.organisation_id and h.status = 'scheduled' and h.ends_at > now() loop
    perform private.sync_rehearsal_audience(x.rehearsal_id);
  end loop;
  for x in select distinct space_id from public.space_teams where organisation_id = new.organisation_id loop
    perform private.sync_space_team(x.space_id);
  end loop;
  return null;
end $$;
create trigger memberships_audience_sync after update of status on public.memberships for each row execute function private.membership_status_sync();

create or replace function private.profile_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := coalesce(new.organisation_id, old.organisation_id); x record;
begin
  for x in select distinct a.rehearsal_id from public.rehearsal_audiences a join public.rehearsals h on h.id = a.rehearsal_id
           where a.organisation_id = v_org and a.kind in ('voice_part', 'instrument') and h.status = 'scheduled' and h.ends_at > now() loop
    perform private.sync_rehearsal_audience(x.rehearsal_id);
  end loop;
  return null;
end $$;
create trigger member_voice_parts_sync after insert or delete on public.member_voice_parts for each row execute function private.profile_sync();
create trigger member_instruments_sync after insert or delete on public.member_instruments for each row execute function private.profile_sync();

-- ------------------------------------------------------------------------------------------------ grants
revoke execute on function private.resolve_audience(uuid), private.resolve_members(uuid,jsonb), private.audience_owner(uuid,jsonb), private.check_audiences(uuid,uuid,jsonb), private.sync_rehearsal_audience(uuid), private.apply_audiences(uuid,uuid,uuid,jsonb), private.write_profile(uuid,uuid,text[],text,text[],text),
  private.sync_space_team(uuid) from public, anon, authenticated;
revoke execute on function public.create_rehearsal_targeted(uuid,uuid,uuid,text,timestamptz,timestamptz,text,text,text,jsonb), public.set_rehearsal_audience(uuid,jsonb), public.preview_audience(uuid,uuid,jsonb),
  public.set_my_profile(uuid,text[],text,text[],text), public.set_member_profile(uuid,text[],text,text[],text), public.add_team_to_space(uuid,uuid), public.remove_team_from_space(uuid,uuid) from public, anon;
grant execute on function public.create_rehearsal_targeted(uuid,uuid,uuid,text,timestamptz,timestamptz,text,text,text,jsonb), public.set_rehearsal_audience(uuid,jsonb), public.preview_audience(uuid,uuid,jsonb),
  public.set_my_profile(uuid,text[],text,text[],text), public.set_member_profile(uuid,text[],text,text[],text), public.add_team_to_space(uuid,uuid), public.remove_team_from_space(uuid,uuid) to authenticated;
