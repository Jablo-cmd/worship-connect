-- M-070: only a Choir Leader or a Band Director may plan rehearsals.
--
-- "rehearsals.manage" (create, edit, cancel, invite, take notes) is now honoured only for an active member who holds the CHOIR LEADER or BAND DIRECTOR
-- role (roles.system_key 'choir_leader' / 'band_director', M-062) that covers the rehearsal:
--   * assigned for the whole organisation  -> any team, and organisation-wide rehearsals;
--   * assigned for a department            -> teams in that department;
--   * assigned for a team                  -> that team.
-- Owners, admins, Worship/Music Directors, pastors, department and team leaders keep every other right (they can still see rehearsals and see
-- attendance where they could before) but can no longer plan or edit a rehearsal. Every other permission passes through unchanged.
-- All writers (create_rehearsal*, set_rehearsal_audience, RLS insert/update, notes, nudges, director dashboard) already route through
-- private.reh_perm, so this one function is the single gate.
create or replace function private.reh_perm(p_org uuid, p_team uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_perm = 'rehearsals.manage' then exists (
      select 1
      from public.memberships m
      join public.organisations o on o.id = m.organisation_id and o.status = 'active'
      join public.membership_role_assignments a on a.membership_id = m.id and a.organisation_id = m.organisation_id
           and a.revoked_at is null and (a.expires_at is null or a.expires_at > now())
      join public.roles r on r.id = a.role_id and r.system_key in ('choir_leader', 'band_director')
      join public.role_permissions rp on rp.role_id = r.id and rp.permission_key = 'rehearsals.manage'
      where m.organisation_id = p_org and m.user_id = (select auth.uid()) and m.status = 'active'
        and ( a.scope_type = 'organisation'
           or (p_team is not null and a.scope_type = 'team' and a.team_id = p_team)
           or (p_team is not null and a.scope_type = 'department' and exists (
                 select 1 from public.teams t where t.id = p_team and t.organisation_id = p_org and t.department_id = a.department_id))))
    when p_team is null then private.has_perm(p_org, p_perm)
    else exists (select 1 from public.teams t where t.id = p_team and t.organisation_id = p_org
                 and private.has_perm(p_org, p_perm, t.campus_id, t.ministry_id, t.department_id, t.id)) end $$;

-- The app asks this to decide whether to show the planning form and which teams to offer.
create or replace function public.my_rehearsal_access(p_org uuid)
returns table (can_view boolean, can_manage_org boolean, manageable_teams uuid[], can_record boolean)
language sql stable security definer set search_path = '' as $$
  select private.has_perm(p_org, 'rehearsals.view') or private.reh_perm(p_org, null, 'rehearsals.manage')
           or exists (select 1 from public.teams t where t.organisation_id = p_org and t.archived_at is null and private.reh_perm(p_org, t.id, 'rehearsals.manage')),
         private.reh_perm(p_org, null, 'rehearsals.manage'),
         coalesce((select array_agg(t.id) from public.teams t where t.organisation_id = p_org and t.archived_at is null and private.reh_perm(p_org, t.id, 'rehearsals.manage')), '{}'::uuid[]),
         private.has_perm(p_org, 'attendance.record') or exists (select 1 from public.teams t where t.organisation_id = p_org and private.reh_perm(p_org, t.id, 'attendance.record')) $$;
