-- M-051: department spaces and the MFA gate (D-045, D-046).
--  * departments get a `space` kind (music, finance, operations ...) that decides which tools its space shows.
--  * A person is a DEPARTMENT MEMBER when they are on an active team inside a department, or hold a department-scoped
--    role in it. Archived teams and departments do not count.
--  * Department members must have a verified second factor (JWT `aal` = aal2) to use the church at all. This is enforced
--    HERE, in the authorisation helpers every policy already calls, so a direct API call at aal1 sees nothing: the screens
--    only redirect to the MFA page, they are not the control. Ordinary members are never gated.
--  * The gate is a deliberate property of the church (organisation_settings.require_mfa_for_department_members, default
--    on). It is not client-writable: only the platform (service role) can change it.
set lock_timeout = '10s';
set statement_timeout = '60s';

alter table public.departments
  add column space text not null default 'general' check (space in ('music','finance','operations','media','pastoral','general'));
alter table public.organisation_settings
  add column require_mfa_for_department_members boolean not null default true;

-- ------------------------------------------------------------------ who is in which department
create or replace function private.my_department_ids(p_org uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select d.id
  from public.memberships m
  join public.team_memberships tm on tm.membership_id = m.id and tm.organisation_id = m.organisation_id and tm.status = 'active'
  join public.teams t on t.id = tm.team_id and t.archived_at is null
  join public.departments d on d.id = t.department_id and d.archived_at is null
  where m.organisation_id = p_org and m.user_id = (select auth.uid()) and m.status = 'active'
  union
  select d.id
  from public.memberships m
  join public.membership_role_assignments a on a.membership_id = m.id and a.organisation_id = m.organisation_id
       and a.scope_type = 'department' and a.revoked_at is null and (a.expires_at is null or a.expires_at > now())
  join public.departments d on d.id = a.department_id and d.archived_at is null
  where m.organisation_id = p_org and m.user_id = (select auth.uid()) and m.status = 'active' $$;

create or replace function private.in_department(p_org uuid, p_dept uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.my_department_ids(p_org) x where x = p_dept) $$;

create or replace function private.mfa_required_for(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.require_mfa_for_department_members from public.organisation_settings s where s.organisation_id = p_org), false)
     and exists (select 1 from private.my_department_ids(p_org)) $$;

-- True when the caller may use this church right now. aal2 short-circuits, so verified sessions pay nothing.
create or replace function private.mfa_ok(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt())->>'aal', 'aal1') = 'aal2' or not private.mfa_required_for(p_org) $$;

-- ------------------------------------------------------------------ the gate, applied to every helper that reads memberships
create or replace function private.my_org_ids() returns setof uuid
language sql stable security definer set search_path = '' rows 5 as $$
  select m.organisation_id from public.memberships m join public.organisations o on o.id = m.organisation_id
  where m.user_id = (select auth.uid()) and m.status = 'active' and o.status = 'active' and private.mfa_ok(m.organisation_id) $$;

create or replace function private.my_org_array() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.organisation_id), '{}'::uuid[]) from public.memberships m join public.organisations o on o.id = m.organisation_id
  where m.user_id = (select auth.uid()) and m.status = 'active' and o.status = 'active' and private.mfa_ok(m.organisation_id) $$;

create or replace function private.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m join public.organisations o on o.id = m.organisation_id
    where m.organisation_id = p_org and m.user_id = (select auth.uid()) and m.status = 'active' and o.status = 'active'
      and private.mfa_ok(p_org)) $$;

create or replace function private.my_membership_id(p_org uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select m.id from public.memberships m join public.organisations o on o.id = m.organisation_id
  where m.organisation_id = p_org and m.user_id = (select auth.uid()) and m.status = 'active' and o.status = 'active'
    and private.mfa_ok(p_org) $$;

create or replace function private.has_perm(
  p_org uuid, p_perm text,
  p_campus uuid default null, p_ministry uuid default null, p_department uuid default null, p_team uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.memberships m
    join public.organisations o on o.id = m.organisation_id and o.status = 'active'
    join public.membership_role_assignments a on a.membership_id = m.id and a.organisation_id = m.organisation_id
         and a.revoked_at is null and (a.expires_at is null or a.expires_at > now())
    join public.role_permissions rp on rp.role_id = a.role_id and rp.permission_key = p_perm
    join public.permissions pm on pm.key = rp.permission_key
    where m.organisation_id = p_org and m.user_id = (select auth.uid()) and m.status = 'active'
      and a.scope_type = any (pm.allowed_scopes)
      and ( a.scope_type = 'organisation'
         or (a.scope_type = 'campus'     and a.campus_id     = p_campus)
         or (a.scope_type = 'ministry'   and a.ministry_id   = p_ministry)
         or (a.scope_type = 'department' and a.department_id = p_department)
         or (a.scope_type = 'team'       and a.team_id       = p_team))
      and private.mfa_ok(p_org) ) $$;

create or replace function private.has_perm_over_member(p_org uuid, p_perm text, p_target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.memberships me
    join public.organisations o on o.id = me.organisation_id and o.status = 'active'
    join public.membership_role_assignments a on a.membership_id = me.id and a.organisation_id = me.organisation_id
         and a.revoked_at is null and (a.expires_at is null or a.expires_at > now())
    join public.role_permissions rp on rp.role_id = a.role_id and rp.permission_key = p_perm
    join public.permissions pm on pm.key = rp.permission_key and a.scope_type = any (pm.allowed_scopes)
    join public.memberships tgt on tgt.id = p_target and tgt.organisation_id = me.organisation_id
    where me.organisation_id = p_org and me.user_id = (select auth.uid()) and me.status = 'active'
      and private.mfa_ok(p_org)
      and ( a.scope_type = 'organisation'
         or (a.scope_type = 'campus' and (tgt.home_campus_id = a.campus_id or exists (
               select 1 from public.team_memberships tm join public.teams t on t.id = tm.team_id
               where tm.membership_id = tgt.id and tm.status = 'active' and t.campus_id = a.campus_id)))
         or (a.scope_type = 'ministry' and exists (
               select 1 from public.team_memberships tm join public.teams t on t.id = tm.team_id
               where tm.membership_id = tgt.id and tm.status = 'active' and t.ministry_id = a.ministry_id))
         or (a.scope_type = 'department' and exists (
               select 1 from public.team_memberships tm join public.teams t on t.id = tm.team_id
               where tm.membership_id = tgt.id and tm.status = 'active' and t.department_id = a.department_id))
         or (a.scope_type = 'team' and exists (
               select 1 from public.team_memberships tm
               where tm.membership_id = tgt.id and tm.status = 'active' and tm.team_id = a.team_id))) ) $$;

-- ------------------------------------------------------------------ RPCs for the app
-- The workspace list is deliberately NOT gated (a user at aal1 must learn that they need a second factor). It reveals only
-- the caller's own memberships, which they could always see, plus two booleans about themselves.
drop function public.my_workspaces();
create function public.my_workspaces()
returns table (organisation_id uuid, name text, slug text, my_status text, mfa_required boolean, mfa_satisfied boolean)
language sql stable security definer set search_path = '' as $$
  select m.organisation_id, o.name, o.slug::text, m.status,
         (m.status = 'active' and private.mfa_required_for(m.organisation_id)),
         (m.status <> 'active' or private.mfa_ok(m.organisation_id))
  from public.memberships m join public.organisations o on o.id = m.organisation_id
  where m.user_id = (select auth.uid()) and m.status in ('active','suspended') $$;
revoke execute on function public.my_workspaces() from public, anon;
grant  execute on function public.my_workspaces() to authenticated;

-- The department tiles: departments the caller belongs to, plus all of them for people who manage structure.
create or replace function public.my_departments(p_org uuid)
returns table (department_id uuid, name text, space text, description text, is_member boolean)
language sql stable security definer set search_path = '' as $$
  select d.id, d.name, d.space, d.description, private.in_department(p_org, d.id)
  from public.departments d
  where d.organisation_id = p_org and d.archived_at is null and private.is_member(p_org)
    and ( private.in_department(p_org, d.id) or private.has_perm(p_org, 'structure.manage', d.campus_id, d.ministry_id, d.id) )
  order by d.name $$;
revoke execute on function public.my_departments(uuid) from public, anon;
grant  execute on function public.my_departments(uuid) to authenticated;

-- Who is in a department space (names and teams only). Visible to the department's own members and to structure managers.
create or replace function public.department_roster(p_dept uuid)
returns table (membership_id uuid, display_name text, team_names text[])
language plpgsql stable security definer set search_path = '' as $$
declare d public.departments;
begin
  select * into d from public.departments x where x.id = p_dept;
  if not found or d.archived_at is not null or not private.is_member(d.organisation_id)
     or not (private.in_department(d.organisation_id, d.id) or private.has_perm(d.organisation_id, 'structure.manage', d.campus_id, d.ministry_id, d.id)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    with ppl as (
      select tm.membership_id as mid, t.name as tname
      from public.team_memberships tm join public.teams t on t.id = tm.team_id
      where tm.organisation_id = d.organisation_id and t.department_id = d.id and t.archived_at is null and tm.status = 'active'
      union all
      select a.membership_id, null::text
      from public.membership_role_assignments a
      where a.organisation_id = d.organisation_id and a.scope_type = 'department' and a.department_id = d.id
        and a.revoked_at is null and (a.expires_at is null or a.expires_at > now()) )
    select m.id, m.display_name, coalesce(array_agg(distinct p.tname) filter (where p.tname is not null), '{}'::text[])
    from ppl p join public.memberships m on m.id = p.mid and m.status = 'active'
    group by m.id, m.display_name order by m.display_name;
end $$;
revoke execute on function public.department_roster(uuid) from public, anon;
grant  execute on function public.department_roster(uuid) to authenticated;
