-- M-066: Phase 0 corrections found by the rehearsal-management audit. NEW migration; M-058 and M-062 are applied and are not edited.
--  1. A rehearsal that belongs to the whole organisation (team_id NULL) can now invite everyone: add_rehearsal_participants(.., p_whole_team => true) used to return 0.
--  2. create_rehearsal(): one transaction creates the rehearsal AND its invitations, so a failure can no longer leave a rehearsal nobody was invited to.
--  3. post_announcement(): a holder of announcements.publish may post to any group space of their organisation (they no longer have to join it first).
-- Nothing here changes who can SEE a rehearsal or an announcement: reading is still governed by the existing policies.

-- ---------------------------------------------------------------------------------------------------------------- 1. invitations
create or replace function public.add_rehearsal_participants(p_rehearsal uuid, p_memberships uuid[] default null, p_whole_team boolean default false) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals; v_n integer;
begin
  if not private.can_manage_rehearsal(p_rehearsal) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.rehearsals where id = p_rehearsal for update;
  insert into public.rehearsal_participants (organisation_id, rehearsal_id, membership_id)
  select r.organisation_id, p_rehearsal, m.id from public.memberships m
  where m.organisation_id = r.organisation_id and m.status = 'active'
    and ( m.id = any (coalesce(p_memberships, '{}'::uuid[]))
          or (p_whole_team and r.team_id is not null and exists (select 1 from public.team_memberships tm where tm.team_id = r.team_id and tm.membership_id = m.id and tm.status = 'active'))
          or (p_whole_team and r.team_id is null) )                 -- a whole-organisation rehearsal: every active member (managing one already needs organisation scope)
  on conflict (rehearsal_id, membership_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------------------------------------------- 2. atomic create
-- p_audience: 'team' (the owning team's active members), 'organisation' (everyone; only for a rehearsal with no team) or 'none'.
create or replace function public.create_rehearsal(p_org uuid, p_team uuid, p_service uuid, p_title text, p_starts timestamptz, p_ends timestamptz,
  p_location text default null, p_agenda text default null, p_objectives text default null, p_audience text default 'team')
returns table (rehearsal_id uuid, invited integer)
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_n integer := 0;
begin
  if p_audience is null or p_audience not in ('none', 'team', 'organisation') then raise exception 'invalid' using errcode = '22023'; end if;
  if (p_audience = 'team' and p_team is null) or (p_audience = 'organisation' and p_team is not null) then raise exception 'invalid' using errcode = '22023'; end if;
  if not private.reh_perm(p_org, p_team, 'rehearsals.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.rehearsals (organisation_id, team_id, service_id, title, starts_at, ends_at, location_text, agenda, objectives)
  values (p_org, p_team, p_service, p_title, p_starts, p_ends, nullif(btrim(coalesce(p_location, '')), ''), nullif(btrim(coalesce(p_agenda, '')), ''), nullif(btrim(coalesce(p_objectives, '')), ''))
  returning id into v_id;
  if p_audience <> 'none' then v_n := public.add_rehearsal_participants(v_id, null, true); end if;
  return query select v_id, v_n;
end $$;

-- ---------------------------------------------------------------------------------------------------------------- 3. announcement permission
create or replace function public.post_announcement(p_org uuid, p_space uuid, p_title text, p_body text, p_important boolean default false, p_pinned boolean default false, p_expires_at timestamptz default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org); v_id uuid;
begin
  if v_me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_space is null then
    if not private.has_perm(p_org, 'announcements.publish') then raise exception 'forbidden' using errcode = '42501'; end if;
  else
    -- Publishers (and moderators or channel managers) may post to any live group space of THEIR organisation. Who can READ it is unchanged (announcements_select).
    if not exists (select 1 from public.spaces s where s.id = p_space and s.organisation_id = p_org and s.archived_at is null)
       or not (private.has_perm(p_org, 'announcements.publish') or private.can_run_space(p_space)) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;
  insert into public.announcements (organisation_id, space_id, title, body, important, pinned, author_membership_id, expires_at)
  values (p_org, p_space, btrim(p_title), btrim(p_body), coalesce(p_important, false), coalesce(p_pinned, false), v_me, p_expires_at) returning id into v_id;
  perform private.write_audit(p_org, 'announcement.posted', 'announcement', v_id);
  return v_id;
end $$;

revoke execute on function public.create_rehearsal(uuid,uuid,uuid,text,timestamptz,timestamptz,text,text,text,text) from public, anon;
grant execute on function public.create_rehearsal(uuid,uuid,uuid,text,timestamptz,timestamptz,text,text,text,text) to authenticated;
