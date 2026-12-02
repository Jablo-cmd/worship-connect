-- M-053: home cells (D-047). Small groups that meet in homes: cells, their members, meeting reports, and the oversight
-- functions behind the pastor's view (summary, per-cell overview, growth trend).
--  * Home cells are NOT departments. Belonging to a cell never triggers the department MFA requirement (D-046).
--  * Privacy: a cell stores an AREA name and an APPROXIMATE point only. approx_lat/approx_lng are numeric(5,2), so the
--    database itself rounds them to two decimals (about 1.1 km); no street address is stored anywhere.
--  * Access: cells.view (pastor, admin, owner) sees every cell; a member always sees their own cell and its roster; a cell's
--    leader/assistant manages that cell; cells.manage can do everything including appointing leaders.
--  * "Active" = status is active. "Needs attention" = active but no meeting report within the stale window (default 30 days;
--    a brand-new cell gets the same grace period from its creation date).
set lock_timeout = '10s';
set statement_timeout = '60s';

create table public.home_cells (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  area text check (area is null or char_length(area) <= 100),
  campus_id uuid,
  parent_cell_id uuid,                                           -- the cell this one multiplied out of
  status text not null default 'active' check (status in ('active','inactive','closed')),
  meeting_day smallint check (meeting_day is null or meeting_day between 0 and 6),   -- 0 = Sunday
  meeting_time time,
  approx_lat numeric(5,2) check (approx_lat between -90 and 90),
  approx_lng numeric(5,2) check (approx_lng between -180 and 180),
  notes text check (notes is null or char_length(notes) <= 1000),
  closed_at timestamptz,
  created_by_membership_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  check ((approx_lat is null) = (approx_lng is null)),
  check ((status = 'closed') = (closed_at is not null)),
  foreign key (organisation_id, campus_id) references public.campuses (organisation_id, id),
  foreign key (organisation_id, parent_cell_id) references public.home_cells (organisation_id, id),
  foreign key (organisation_id, created_by_membership_id) references public.memberships (organisation_id, id)
);
create unique index home_cells_name_uq on public.home_cells (organisation_id, lower(name)) where status <> 'closed';
create index home_cells_org_status_idx on public.home_cells (organisation_id, status);
create index home_cells_campus_idx on public.home_cells (organisation_id, campus_id);
create index home_cells_parent_idx on public.home_cells (organisation_id, parent_cell_id);
create index home_cells_created_by_idx on public.home_cells (organisation_id, created_by_membership_id);
alter table public.home_cells enable row level security;
alter table public.home_cells force row level security;
create trigger home_cells_set_updated_at before update on public.home_cells for each row execute function private.set_updated_at();
create trigger home_cells_forbid_org_change before update on public.home_cells for each row execute function private.forbid_org_change();

create or replace function private.stamp_home_cell() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.created_by_membership_id := private.my_membership_id(new.organisation_id); end if;
  if new.status = 'closed' then new.closed_at := coalesce(case when tg_op = 'UPDATE' then old.closed_at end, now()); else new.closed_at := null; end if;
  return new;
end $$;
create trigger home_cells_stamp before insert or update on public.home_cells for each row execute function private.stamp_home_cell();

create table public.home_cell_members (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  cell_id uuid not null,
  membership_id uuid not null,
  role text not null default 'member' check (role in ('leader','assistant','host','member')),
  status text not null default 'active' check (status in ('active','left')),
  joined_on date not null default current_date,
  left_on date,
  added_by_membership_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (cell_id, membership_id),
  check ((status = 'left') = (left_on is not null)),
  foreign key (organisation_id, cell_id) references public.home_cells (organisation_id, id),
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, added_by_membership_id) references public.memberships (organisation_id, id)
);
-- A person belongs to one cell at a time, so counts never double-count anyone.
create unique index home_cell_members_one_active_uq on public.home_cell_members (membership_id) where status = 'active';
create index home_cell_members_cell_idx on public.home_cell_members (organisation_id, cell_id);
create index home_cell_members_member_idx on public.home_cell_members (organisation_id, membership_id);
create index home_cell_members_added_by_idx on public.home_cell_members (organisation_id, added_by_membership_id);
alter table public.home_cell_members enable row level security;
alter table public.home_cell_members force row level security;
create trigger home_cell_members_set_updated_at before update on public.home_cell_members for each row execute function private.set_updated_at();
create trigger home_cell_members_forbid_org_change before update on public.home_cell_members for each row execute function private.forbid_org_change();
create trigger home_cell_members_check_active before insert on public.home_cell_members for each row execute function private.check_active_membership();

create or replace function private.guard_home_cell_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.added_by_membership_id := private.my_membership_id(new.organisation_id);
    if exists (select 1 from public.home_cells c where c.id = new.cell_id and c.status = 'closed') then
      raise exception 'cell is closed' using errcode = '23514';
    end if;
  end if;
  -- Only cells.manage appoints leaders, assistants and hosts (a leader cannot promote themselves or anyone else).
  if (tg_op = 'INSERT' and new.role <> 'member') or (tg_op = 'UPDATE' and new.role is distinct from old.role) then
    -- (Trusted server-side callers such as the service role carry no user identity and are not subject to this rule.)
    if (select auth.uid()) is not null and not private.has_perm(new.organisation_id, 'cells.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  end if;
  if new.status = 'left' then new.left_on := coalesce(case when tg_op = 'UPDATE' then old.left_on end, current_date); else new.left_on := null; end if;
  return new;
end $$;
create trigger home_cell_members_guard before insert or update on public.home_cell_members for each row execute function private.guard_home_cell_member();

create table public.home_cell_meetings (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  cell_id uuid not null,
  met_on date not null,
  attendance smallint not null check (attendance between 0 and 500),
  visitors smallint not null default 0 check (visitors between 0 and 500),
  notes text check (notes is null or char_length(notes) <= 2000),
  reported_by_membership_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (cell_id, met_on),
  foreign key (organisation_id, cell_id) references public.home_cells (organisation_id, id),
  foreign key (organisation_id, reported_by_membership_id) references public.memberships (organisation_id, id)
);
create index home_cell_meetings_cell_idx on public.home_cell_meetings (organisation_id, cell_id, met_on desc);
create index home_cell_meetings_date_idx on public.home_cell_meetings (organisation_id, met_on);
create index home_cell_meetings_reporter_idx on public.home_cell_meetings (organisation_id, reported_by_membership_id);
alter table public.home_cell_meetings enable row level security;
alter table public.home_cell_meetings force row level security;
create trigger home_cell_meetings_set_updated_at before update on public.home_cell_meetings for each row execute function private.set_updated_at();
create trigger home_cell_meetings_forbid_org_change before update on public.home_cell_meetings for each row execute function private.forbid_org_change();

create or replace function private.guard_home_cell_meeting() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- One day of slack for time zones; reports for the future are rejected, and so is anything older than a year.
  if new.met_on > current_date + 1 or new.met_on < current_date - 366 then raise exception 'meeting date out of range' using errcode = '23514'; end if;
  if tg_op = 'INSERT' and exists (select 1 from public.home_cells c where c.id = new.cell_id and c.status = 'closed') then
    raise exception 'cell is closed' using errcode = '23514';
  end if;
  new.reported_by_membership_id := private.my_membership_id(new.organisation_id);
  return new;
end $$;
create trigger home_cell_meetings_guard before insert or update on public.home_cell_meetings for each row execute function private.guard_home_cell_meeting();

-- ------------------------------------------------------------------ access helpers
create or replace function private.is_cell_member(p_org uuid, p_cell uuid, p_leaders_only boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.home_cell_members m
    where m.cell_id = p_cell and m.organisation_id = p_org and m.status = 'active'
      and m.membership_id = private.my_membership_id(p_org)
      and (not p_leaders_only or m.role in ('leader','assistant'))) $$;

create or replace function private.can_lead_cell(p_org uuid, p_cell uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_perm(p_org, 'cells.manage') or private.is_cell_member(p_org, p_cell, true) $$;

grant execute on function private.is_cell_member(uuid,uuid,boolean), private.can_lead_cell(uuid,uuid) to authenticated, service_role;

-- ------------------------------------------------------------------ grants and policies
grant select on public.home_cells, public.home_cell_members, public.home_cell_meetings to authenticated;
grant insert (organisation_id, name, area, campus_id, parent_cell_id, status, meeting_day, meeting_time, approx_lat, approx_lng, notes) on public.home_cells to authenticated;
grant update (name, area, status, meeting_day, meeting_time, approx_lat, approx_lng, notes) on public.home_cells to authenticated;
grant insert (organisation_id, cell_id, membership_id, role) on public.home_cell_members to authenticated;
grant update (role, status) on public.home_cell_members to authenticated;
grant insert (organisation_id, cell_id, met_on, attendance, visitors, notes) on public.home_cell_meetings to authenticated;
grant update (attendance, visitors, notes) on public.home_cell_meetings to authenticated;

create policy home_cells_select on public.home_cells for select to authenticated
  using (organisation_id = any ((select private.my_org_array())::uuid[])
         and (private.has_perm(organisation_id, 'cells.view') or private.is_cell_member(organisation_id, id)));
create policy home_cells_insert on public.home_cells for insert to authenticated with check (private.has_perm(organisation_id, 'cells.manage'));
create policy home_cells_update on public.home_cells for update to authenticated
  using (private.can_lead_cell(organisation_id, id)) with check (private.can_lead_cell(organisation_id, id));

-- Roster and reports are visible exactly when their cell is (the sub-select applies the cell's own policy).
create policy home_cell_members_select on public.home_cell_members for select to authenticated
  using (exists (select 1 from public.home_cells c where c.id = home_cell_members.cell_id and c.organisation_id = home_cell_members.organisation_id));
create policy home_cell_members_insert on public.home_cell_members for insert to authenticated
  with check (private.can_lead_cell(organisation_id, cell_id));
-- A leader/manager edits the roster; any member may also mark THEMSELVES as having left (the trigger blocks role changes).
create policy home_cell_members_update on public.home_cell_members for update to authenticated
  using (private.can_lead_cell(organisation_id, cell_id) or membership_id = private.my_membership_id(organisation_id))
  with check (private.can_lead_cell(organisation_id, cell_id) or membership_id = private.my_membership_id(organisation_id));

create policy home_cell_meetings_select on public.home_cell_meetings for select to authenticated
  using (exists (select 1 from public.home_cells c where c.id = home_cell_meetings.cell_id and c.organisation_id = home_cell_meetings.organisation_id));
create policy home_cell_meetings_insert on public.home_cell_meetings for insert to authenticated
  with check (private.can_lead_cell(organisation_id, cell_id));
create policy home_cell_meetings_update on public.home_cell_meetings for update to authenticated
  using (private.can_lead_cell(organisation_id, cell_id)) with check (private.can_lead_cell(organisation_id, cell_id));

create trigger home_cells_audit        after insert or update on public.home_cells        for each row execute function private.audit_row_change('name','status','area');
create trigger home_cell_members_audit after insert or update on public.home_cell_members for each row execute function private.audit_row_change('role','status');

-- ------------------------------------------------------------------ oversight functions (cells.view)
create or replace function public.home_cell_overview(p_org uuid, p_stale_days integer default 30)
returns table (cell_id uuid, name text, area text, status text, meeting_day smallint, meeting_time time, approx_lat numeric, approx_lng numeric,
               parent_cell_id uuid, parent_name text, leaders text, member_count integer, last_met_on date, meetings_30d integer,
               needs_attention boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_stale integer := least(greatest(coalesce(p_stale_days, 30), 7), 180);
begin
  if not private.has_perm(p_org, 'cells.view') then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select c.id, c.name, c.area, c.status, c.meeting_day, c.meeting_time, c.approx_lat, c.approx_lng, c.parent_cell_id, pc.name,
         (select string_agg(m.display_name, ', ' order by m.display_name) from public.home_cell_members hm
            join public.memberships m on m.id = hm.membership_id where hm.cell_id = c.id and hm.status = 'active' and hm.role = 'leader'),
         (select count(*)::integer from public.home_cell_members hm where hm.cell_id = c.id and hm.status = 'active'),
         lm.last_met, coalesce(lm.n30, 0),
         (c.status = 'active' and coalesce(lm.last_met, c.created_at::date) < current_date - v_stale),
         c.created_at
  from public.home_cells c
  left join public.home_cells pc on pc.id = c.parent_cell_id
  left join lateral (select max(t.met_on) as last_met, count(*) filter (where t.met_on >= current_date - 30)::integer as n30
                     from public.home_cell_meetings t where t.cell_id = c.id) lm on true
  where c.organisation_id = p_org
  order by (c.status = 'active') desc, c.name;
end $$;

create or replace function public.home_cell_summary(p_org uuid, p_stale_days integer default 30)
returns table (total_cells integer, active_cells integer, inactive_cells integer, closed_cells integer, needs_attention integer, reporting_ok integer,
               members_in_cells integer, started_90d integer, multiplied_12m integer, meetings_30d integer, avg_attendance_30d numeric, visitors_30d integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_perm(p_org, 'cells.view') then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select count(*)::integer,
         (count(*) filter (where o.status = 'active'))::integer,
         (count(*) filter (where o.status = 'inactive'))::integer,
         (count(*) filter (where o.status = 'closed'))::integer,
         (count(*) filter (where o.needs_attention))::integer,
         (count(*) filter (where o.status = 'active' and not o.needs_attention))::integer,
         (select count(distinct hm.membership_id)::integer from public.home_cell_members hm join public.home_cells c on c.id = hm.cell_id
            where hm.organisation_id = p_org and hm.status = 'active' and c.status = 'active'),
         (count(*) filter (where o.created_at >= now() - interval '90 days'))::integer,
         (count(*) filter (where o.parent_cell_id is not null and o.created_at >= now() - interval '365 days'))::integer,
         (select count(*)::integer from public.home_cell_meetings t where t.organisation_id = p_org and t.met_on >= current_date - 30),
         (select round(avg(t.attendance)::numeric, 1) from public.home_cell_meetings t where t.organisation_id = p_org and t.met_on >= current_date - 30),
         (select coalesce(sum(t.visitors), 0)::integer from public.home_cell_meetings t where t.organisation_id = p_org and t.met_on >= current_date - 30)
  from public.home_cell_overview(p_org, p_stale_days) o;
end $$;

-- Growth: one row per calendar month, oldest first.
create or replace function public.home_cell_trend(p_org uuid, p_months integer default 12)
returns table (month date, cells_total integer, cells_started integer, multiplications integer, cells_closed integer,
               cells_reporting integer, meetings integer, attendance integer, visitors integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_n integer := least(greatest(coalesce(p_months, 12), 1), 36);
begin
  if not private.has_perm(p_org, 'cells.view') then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select g.m::date,
         (select count(*)::integer from public.home_cells c where c.organisation_id = p_org and c.created_at < g.m + interval '1 month'
            and (c.closed_at is null or c.closed_at >= g.m + interval '1 month')),
         (select count(*)::integer from public.home_cells c where c.organisation_id = p_org and c.created_at >= g.m and c.created_at < g.m + interval '1 month'),
         (select count(*)::integer from public.home_cells c where c.organisation_id = p_org and c.parent_cell_id is not null and c.created_at >= g.m and c.created_at < g.m + interval '1 month'),
         (select count(*)::integer from public.home_cells c where c.organisation_id = p_org and c.closed_at >= g.m and c.closed_at < g.m + interval '1 month'),
         (select count(distinct t.cell_id)::integer from public.home_cell_meetings t where t.organisation_id = p_org and t.met_on >= g.m and t.met_on < g.m + interval '1 month'),
         (select count(*)::integer from public.home_cell_meetings t where t.organisation_id = p_org and t.met_on >= g.m and t.met_on < g.m + interval '1 month'),
         (select coalesce(sum(t.attendance), 0)::integer from public.home_cell_meetings t where t.organisation_id = p_org and t.met_on >= g.m and t.met_on < g.m + interval '1 month'),
         (select coalesce(sum(t.visitors), 0)::integer from public.home_cell_meetings t where t.organisation_id = p_org and t.met_on >= g.m and t.met_on < g.m + interval '1 month')
  from generate_series(date_trunc('month', now()) - make_interval(months => v_n - 1), date_trunc('month', now()), interval '1 month') as g(m)
  order by g.m;
end $$;

-- What may the caller do with home cells in this church? Drives which screens and buttons the app shows.
create or replace function public.my_cell_access(p_org uuid)
returns table (can_view boolean, can_manage boolean, my_cell_id uuid)
language sql stable security definer set search_path = '' as $$
  select private.has_perm(p_org, 'cells.view'), private.has_perm(p_org, 'cells.manage'),
         (select m.cell_id from public.home_cell_members m
            where m.organisation_id = p_org and m.status = 'active' and m.membership_id = private.my_membership_id(p_org)) $$;
revoke execute on function public.my_cell_access(uuid) from public, anon;
grant  execute on function public.my_cell_access(uuid) to authenticated;

revoke execute on function public.home_cell_overview(uuid,integer), public.home_cell_summary(uuid,integer), public.home_cell_trend(uuid,integer) from public, anon;
grant  execute on function public.home_cell_overview(uuid,integer), public.home_cell_summary(uuid,integer), public.home_cell_trend(uuid,integer) to authenticated;
