-- M-057: positions, service assignments, responses, availability and conflict checks (DATABASE_SCHEMA.md D and G; D-050).
--
-- One row of service_assignments is one SLOT: a position (Lead vocal, Keys, Sound engineer ...) on a service, optionally owned by a
-- team, optionally filled by a person. An unfilled slot is how "we still need a drummer" is recorded.
--  * Invitations: assigning a person does not tell them anything. A planner sends invitations once the service is PUBLISHED; until
--    then the person cannot see the slot. Changing the person resets the response and withdraws the invitation.
--  * Responses: pending, accepted, declined, tentative. A missing reply is never treated as a yes. A decline reason is private to
--    the person and to those who may assign. A leader may answer on someone's behalf and the row records that they did (D-026).
--  * Conflicts: before a person is placed, the database reports double-booking (another service overlapping in time) and
--    unavailable dates. A planner must explicitly acknowledge to proceed, and the acknowledgement is recorded on the row.
--  * Who may assign: services.assign by the slot's team ancestry (a team leader fills their own team's slots; a slot with no team
--    needs organisation scope or the service's campus). Assignments are LIVE data and are not part of the published revision.
set lock_timeout = '10s';
set statement_timeout = '60s';

create table public.positions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  category text not null default 'other' check (category in ('vocal','instrument','technical','leadership','other')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id)
);
create unique index positions_name_uq on public.positions (organisation_id, lower(name)) where archived_at is null;
alter table public.positions enable row level security;
alter table public.positions force row level security;
create trigger positions_set_updated_at before update on public.positions for each row execute function private.set_updated_at();
create trigger positions_forbid_org_change before update on public.positions for each row execute function private.forbid_org_change();

create table public.service_assignments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  service_id uuid not null,
  position_id uuid not null,
  slot_number smallint not null default 1 check (slot_number between 1 and 20),
  team_id uuid,                                        -- the team accountable for filling this slot (drives who may assign)
  membership_id uuid,                                  -- the person serving; NULL = unfilled
  vocal_part text check (vocal_part is null or vocal_part in ('lead','soprano','alto','tenor','bass','harmony','backing','other')),
  call_time timestamptz,
  instructions text check (instructions is null or char_length(instructions) <= 500),
  response_status text not null default 'pending' check (response_status in ('pending','accepted','declined','tentative')),
  invited_at timestamptz,
  responded_at timestamptz,
  responded_by_membership_id uuid,
  assigned_by_membership_id uuid,
  conflict_acknowledged_by_membership_id uuid,
  conflict_acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (service_id, position_id, slot_number),
  check (membership_id is not null or (response_status = 'pending' and responded_at is null and invited_at is null)),
  foreign key (organisation_id, service_id) references public.services (organisation_id, id) on delete cascade,
  foreign key (organisation_id, position_id) references public.positions (organisation_id, id),
  foreign key (organisation_id, team_id) references public.teams (organisation_id, id),
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, responded_by_membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, assigned_by_membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, conflict_acknowledged_by_membership_id) references public.memberships (organisation_id, id)
);
create unique index service_assignments_person_uq on public.service_assignments (service_id, membership_id, position_id) where membership_id is not null;
create index service_assignments_member_idx on public.service_assignments (organisation_id, membership_id, service_id);
create index service_assignments_service_idx on public.service_assignments (organisation_id, service_id);
create index service_assignments_position_idx on public.service_assignments (organisation_id, position_id);
create index service_assignments_team_idx on public.service_assignments (organisation_id, team_id);
create index service_assignments_responder_idx on public.service_assignments (organisation_id, responded_by_membership_id);
create index service_assignments_assigner_idx on public.service_assignments (organisation_id, assigned_by_membership_id);
create index service_assignments_ack_idx on public.service_assignments (organisation_id, conflict_acknowledged_by_membership_id);
alter table public.service_assignments enable row level security;
alter table public.service_assignments force row level security;
create trigger service_assignments_set_updated_at before update on public.service_assignments for each row execute function private.set_updated_at();
create trigger service_assignments_forbid_org_change before update on public.service_assignments for each row execute function private.forbid_org_change();

-- Changing the person resets everything that belonged to the previous person.
create or replace function private.guard_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.membership_id is not null and not exists (select 1 from public.memberships m where m.id = new.membership_id and m.organisation_id = new.organisation_id and m.status = 'active') then
    raise exception 'membership is not active' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    new.assigned_by_membership_id := private.my_membership_id(new.organisation_id);
  elsif new.membership_id is distinct from old.membership_id then
    new.response_status := 'pending'; new.responded_at := null; new.responded_by_membership_id := null; new.invited_at := null;
    new.assigned_by_membership_id := private.my_membership_id(new.organisation_id);
    new.conflict_acknowledged_by_membership_id := null; new.conflict_acknowledged_at := null;
    delete from public.service_assignment_private p where p.assignment_id = new.id;
  end if;
  return new;
end $$;

create table public.service_assignment_private (
  assignment_id uuid primary key,
  organisation_id uuid not null,
  membership_id uuid not null,                         -- the assigned person (for the policy)
  decline_reason text check (decline_reason is null or char_length(decline_reason) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organisation_id, assignment_id) references public.service_assignments (organisation_id, id) on delete cascade,
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id)
);
create index service_assignment_private_member_idx on public.service_assignment_private (organisation_id, membership_id);
alter table public.service_assignment_private enable row level security;
alter table public.service_assignment_private force row level security;
create trigger service_assignment_private_set_updated_at before update on public.service_assignment_private for each row execute function private.set_updated_at();
create trigger service_assignment_private_forbid_org_change before update on public.service_assignment_private for each row execute function private.forbid_org_change();

-- Dates a person cannot serve. Dates only: no reason is stored.
create table public.member_unavailability (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  membership_id uuid not null,
  starts_on date not null,
  ends_on date not null,
  created_at timestamptz not null default now(),
  unique (organisation_id, id),
  check (ends_on >= starts_on and ends_on - starts_on <= 366),
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id)
);
create index member_unavailability_member_idx on public.member_unavailability (organisation_id, membership_id, starts_on);
alter table public.member_unavailability enable row level security;
alter table public.member_unavailability force row level security;
create trigger member_unavailability_forbid_org_change before update on public.member_unavailability for each row execute function private.forbid_org_change();

-- ------------------------------------------------------------------ authority helpers
-- Permission to assign for a slot, by the slot's team ancestry. No status check (used for reading).
create or replace function private.assign_scope_ok(p_service uuid, p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.services s where s.id = p_service and (
      (p_team is null and private.has_perm(s.organisation_id, 'services.assign', s.campus_id))
      or (p_team is not null and exists (select 1 from public.teams t where t.id = p_team and t.organisation_id = s.organisation_id
            and private.has_perm(s.organisation_id, 'services.assign', t.campus_id, t.ministry_id, t.department_id, t.id))))) $$;

create or replace function private.can_assign_slot(p_service uuid, p_team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.assign_scope_ok(p_service, p_team) and exists (select 1 from public.services s where s.id = p_service and s.status in ('draft','published')) $$;

create or replace function private.can_assign_row(p_assignment uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.service_assignments a where a.id = p_assignment and private.can_assign_slot(a.service_id, a.team_id)) $$;

grant execute on function private.assign_scope_ok(uuid,uuid), private.can_assign_slot(uuid,uuid), private.can_assign_row(uuid) to authenticated, service_role;

-- ------------------------------------------------------------------ grants and policies
grant select on public.positions, public.service_assignments, public.service_assignment_private, public.member_unavailability to authenticated;
grant insert (organisation_id, name, category) on public.positions to authenticated;
grant update (name, category, archived_at) on public.positions to authenticated;
grant update (vocal_part, call_time, instructions) on public.service_assignments to authenticated;
grant insert (organisation_id, membership_id, starts_on, ends_on) on public.member_unavailability to authenticated;
grant delete on public.member_unavailability to authenticated;

create policy positions_select on public.positions for select to authenticated using (organisation_id = any ((select private.my_org_array())::uuid[]));
create policy positions_insert on public.positions for insert to authenticated with check (private.has_perm(organisation_id, 'services.templates.manage'));
create policy positions_update on public.positions for update to authenticated
  using (private.has_perm(organisation_id, 'services.templates.manage')) with check (private.has_perm(organisation_id, 'services.templates.manage'));

-- A person sees their own slots once invited; planners see everything; a team leader sees their own team's slots.
create policy service_assignments_select on public.service_assignments for select to authenticated using (
  organisation_id = any ((select private.my_org_array())::uuid[])
  and ( (membership_id = private.my_membership_id(organisation_id) and invited_at is not null)
        or private.can_read_service_working(service_id)
        or private.assign_scope_ok(service_id, team_id) ));
create policy service_assignments_update on public.service_assignments for update to authenticated
  using (private.can_assign_slot(service_id, team_id)) with check (private.can_assign_slot(service_id, team_id));

create policy service_assignment_private_select on public.service_assignment_private for select to authenticated
  using (membership_id = private.my_membership_id(organisation_id) or private.can_assign_row(assignment_id));

create policy member_unavailability_select on public.member_unavailability for select to authenticated
  using (membership_id = private.my_membership_id(organisation_id) or private.has_perm_over_member(organisation_id, 'services.assign', membership_id));
create policy member_unavailability_insert on public.member_unavailability for insert to authenticated with check (membership_id = private.my_membership_id(organisation_id));
create policy member_unavailability_delete on public.member_unavailability for delete to authenticated using (membership_id = private.my_membership_id(organisation_id));

create trigger service_assignments_guard before insert or update on public.service_assignments for each row execute function private.guard_assignment();
create trigger service_assignments_audit after insert or update on public.service_assignments for each row execute function private.audit_row_change('membership_id','response_status');

-- ------------------------------------------------------------------ conflicts
-- [] when the person is free. Otherwise a list of {type, ...}. Compared in the church's own dates.
create or replace function private.assignment_conflicts(p_service uuid, p_membership uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.services; v_out jsonb := '[]'::jsonb; r record; v_from date; v_to date;
begin
  select * into s from public.services where id = p_service;
  v_from := (s.starts_at at time zone s.timezone)::date; v_to := (s.ends_at at time zone s.timezone)::date;
  for r in select o.id, o.title, o.starts_at, o.status from public.services o
           where o.organisation_id = s.organisation_id and o.id <> s.id and o.status in ('draft','published')
             and tstzrange(o.starts_at, o.ends_at) && tstzrange(s.starts_at, s.ends_at)
             and exists (select 1 from public.service_assignments a where a.service_id = o.id and a.membership_id = p_membership and a.response_status <> 'declined') loop
    v_out := v_out || jsonb_build_array(jsonb_build_object('type', 'double_booked', 'service', r.title, 'starts_at', r.starts_at, 'status', r.status));
  end loop;
  for r in select u.starts_on, u.ends_on from public.member_unavailability u
           where u.organisation_id = s.organisation_id and u.membership_id = p_membership and daterange(u.starts_on, u.ends_on, '[]') && daterange(v_from, v_to, '[]') loop
    v_out := v_out || jsonb_build_array(jsonb_build_object('type', 'unavailable', 'from', r.starts_on, 'to', r.ends_on));
  end loop;
  return v_out;
end $$;

-- ------------------------------------------------------------------ planning the roster
create or replace function public.seed_standard_positions(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if not private.has_perm(p_org, 'services.templates.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  with std (name, category) as (values
    ('Worship leader','leadership'), ('Lead vocal','vocal'), ('Backing vocal','vocal'), ('Choir','vocal'), ('Acoustic guitar','instrument'), ('Electric guitar','instrument'),
    ('Bass guitar','instrument'), ('Keys','instrument'), ('Piano','instrument'), ('Drums','instrument'), ('Percussion','instrument'), ('Violin','instrument'),
    ('Sound engineer','technical'), ('Lighting','technical'), ('Slides / projection','technical'), ('Livestream','technical'), ('Camera','technical'))
  insert into public.positions (organisation_id, name, category) select p_org, std.name, std.category from std
  where not exists (select 1 from public.positions x where x.organisation_id = p_org and lower(x.name) = lower(std.name) and x.archived_at is null);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Add a slot (and optionally put a person in it). Returns {ok, id, conflicts}. With conflicts and no acknowledgement nothing is written.
create or replace function public.add_assignment(p_service uuid, p_position uuid, p_membership uuid default null, p_team uuid default null,
                                                 p_vocal_part text default null, p_call_time timestamptz default null, p_instructions text default null, p_acknowledge boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.services; v_conf jsonb := '[]'::jsonb; v_id uuid; v_slot integer; v_me uuid;
begin
  if not private.can_assign_slot(p_service, p_team) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into s from public.services where id = p_service for update;
  if not exists (select 1 from public.positions p where p.id = p_position and p.organisation_id = s.organisation_id and p.archived_at is null) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_team is not null and not exists (select 1 from public.teams t where t.id = p_team and t.organisation_id = s.organisation_id and t.archived_at is null) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_me := private.my_membership_id(s.organisation_id);
  if p_membership is not null then
    if not exists (select 1 from public.memberships m where m.id = p_membership and m.organisation_id = s.organisation_id and m.status = 'active') then raise exception 'forbidden' using errcode = '42501'; end if;
    v_conf := private.assignment_conflicts(p_service, p_membership);
    if jsonb_array_length(v_conf) > 0 and not coalesce(p_acknowledge, false) then return jsonb_build_object('ok', false, 'conflicts', v_conf); end if;
  end if;
  select coalesce(max(a.slot_number), 0) + 1 into v_slot from public.service_assignments a where a.service_id = p_service and a.position_id = p_position;
  insert into public.service_assignments (organisation_id, service_id, position_id, slot_number, team_id, membership_id, vocal_part, call_time, instructions,
                                          conflict_acknowledged_by_membership_id, conflict_acknowledged_at)
  values (s.organisation_id, p_service, p_position, v_slot, p_team, p_membership, nullif(p_vocal_part, ''), p_call_time, nullif(btrim(coalesce(p_instructions, '')), ''),
          case when jsonb_array_length(v_conf) > 0 then v_me end, case when jsonb_array_length(v_conf) > 0 then now() end)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'conflicts', v_conf);
end $$;

-- Put a person into an existing slot, replace the person, or empty it (p_membership null).
create or replace function public.fill_assignment(p_assignment uuid, p_membership uuid, p_acknowledge boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.service_assignments; v_conf jsonb := '[]'::jsonb; v_me uuid;
begin
  select * into a from public.service_assignments where id = p_assignment for update;
  if not found or not private.can_assign_slot(a.service_id, a.team_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_me := private.my_membership_id(a.organisation_id);
  if p_membership is not null then
    if not exists (select 1 from public.memberships m where m.id = p_membership and m.organisation_id = a.organisation_id and m.status = 'active') then raise exception 'forbidden' using errcode = '42501'; end if;
    v_conf := private.assignment_conflicts(a.service_id, p_membership);
    if jsonb_array_length(v_conf) > 0 and not coalesce(p_acknowledge, false) then return jsonb_build_object('ok', false, 'conflicts', v_conf); end if;
  end if;
  update public.service_assignments set membership_id = p_membership,
         conflict_acknowledged_by_membership_id = case when jsonb_array_length(v_conf) > 0 then v_me end,
         conflict_acknowledged_at = case when jsonb_array_length(v_conf) > 0 then now() end
   where id = a.id;
  return jsonb_build_object('ok', true, 'id', a.id, 'conflicts', v_conf);
end $$;

create or replace function public.remove_assignment(p_assignment uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.service_assignments;
begin
  select * into a from public.service_assignments where id = p_assignment for update;
  if not found or not private.can_assign_slot(a.service_id, a.team_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.service_assignments where id = a.id;
end $$;

-- Invitations go out only for a PUBLISHED service. Returns how many people were newly invited.
create or replace function public.send_invitations(p_service uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.services; v_n integer;
begin
  select * into s from public.services where id = p_service;
  if not found or not private.has_perm(s.organisation_id, 'services.view_drafts', s.campus_id) and not exists (
       select 1 from public.service_assignments a where a.service_id = p_service and private.assign_scope_ok(a.service_id, a.team_id)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if s.status <> 'published' then raise exception 'invalid_state' using errcode = '23514'; end if;
  update public.service_assignments a set invited_at = now()
   where a.service_id = p_service and a.membership_id is not null and a.invited_at is null and private.can_assign_slot(a.service_id, a.team_id);
  get diagnostics v_n = row_count;
  if v_n > 0 then perform private.write_audit(s.organisation_id, 'service.invitations_sent', 'service', s.id, jsonb_build_object('count', v_n), 'info'); end if;
  return v_n;
end $$;

-- The person answers for themselves, or a leader answers on their behalf (recorded on the row).
create or replace function public.respond_to_assignment(p_assignment uuid, p_status text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.service_assignments; s public.services; v_me uuid; v_self boolean;
begin
  if p_status not in ('accepted','declined','tentative') then raise exception 'invalid' using errcode = '22023'; end if;
  select * into a from public.service_assignments where id = p_assignment for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  v_me := private.my_membership_id(a.organisation_id);
  v_self := v_me is not null and a.membership_id = v_me;
  if not (v_self or private.can_assign_slot(a.service_id, a.team_id)) then raise exception 'forbidden' using errcode = '42501'; end if;
  if a.membership_id is null or a.invited_at is null then raise exception 'invalid_state' using errcode = '23514'; end if;
  select * into s from public.services where id = a.service_id;
  if s.status <> 'published' then raise exception 'invalid_state' using errcode = '23514'; end if;
  update public.service_assignments set response_status = p_status, responded_at = now(), responded_by_membership_id = case when v_self then null else v_me end where id = a.id;
  delete from public.service_assignment_private where assignment_id = a.id;
  if p_status = 'declined' and nullif(btrim(coalesce(p_reason, '')), '') is not null then
    insert into public.service_assignment_private (assignment_id, organisation_id, membership_id, decline_reason) values (a.id, a.organisation_id, a.membership_id, left(btrim(p_reason), 300));
  end if;
  perform private.write_audit(a.organisation_id, 'assignment.responded', 'service_assignment', a.id, jsonb_build_object('status', p_status, 'on_behalf', not v_self), 'info');
end $$;

-- "Who is serving": for everyone who may see the published service. Invited people only; declines are not shown to members.
create or replace function public.service_roster(p_service uuid)
returns table (position_name text, category text, slot_number smallint, person_name text, vocal_part text, call_time timestamptz, response_status text)
language plpgsql stable security definer set search_path = '' as $$
declare s public.services;
begin
  select * into s from public.services where id = p_service;
  if not found or s.last_published_revision = 0 or s.status in ('cancelled') or not private.has_perm(s.organisation_id, 'services.view', s.campus_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select p.name, p.category, a.slot_number, m.display_name, a.vocal_part, a.call_time, a.response_status
  from public.service_assignments a join public.positions p on p.id = a.position_id join public.memberships m on m.id = a.membership_id
  where a.service_id = p_service and a.invited_at is not null and a.response_status <> 'declined' and m.status = 'active'
  order by p.category, p.name, a.slot_number;
end $$;

-- A person's own upcoming schedule, with the service facts they need, from the published revision.
create or replace function public.my_schedule(p_org uuid)
returns table (assignment_id uuid, service_id uuid, service_title text, starts_at timestamptz, ends_at timestamptz, timezone text, service_status text,
               position_name text, vocal_part text, call_time timestamptz, instructions text, response_status text, invited_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org);
begin
  if v_me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select a.id, s.id, r.title, r.starts_at, s.ends_at, s.timezone, s.status, p.name, a.vocal_part, a.call_time, a.instructions, a.response_status, a.invited_at
  from public.service_assignments a
  join public.services s on s.id = a.service_id
  join public.positions p on p.id = a.position_id
  join public.service_revisions r on r.service_id = s.id and r.revision_number = s.last_published_revision
  where a.organisation_id = p_org and a.membership_id = v_me and a.invited_at is not null and s.last_published_revision > 0 and s.ends_at >= now() - interval '1 day'
  order by r.starts_at;
end $$;

revoke execute on function
  public.seed_standard_positions(uuid), public.add_assignment(uuid,uuid,uuid,uuid,text,timestamptz,text,boolean), public.fill_assignment(uuid,uuid,boolean),
  public.remove_assignment(uuid), public.send_invitations(uuid), public.respond_to_assignment(uuid,text,text), public.service_roster(uuid), public.my_schedule(uuid)
  from public, anon;
grant execute on function
  public.seed_standard_positions(uuid), public.add_assignment(uuid,uuid,uuid,uuid,text,timestamptz,text,boolean), public.fill_assignment(uuid,uuid,boolean),
  public.remove_assignment(uuid), public.send_invitations(uuid), public.respond_to_assignment(uuid,text,text), public.service_roster(uuid), public.my_schedule(uuid)
  to authenticated;

-- ------------------------------------------------------------------ duplicate_service now also copies the SLOTS (empty: nobody is assigned silently)
create or replace function public.duplicate_service(p_service uuid, p_starts_at timestamptz, p_title text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.services; v_new uuid; r record; v_item uuid; v_ss uuid;
begin
  select * into s from public.services where id = p_service;
  if not found or not private.has_perm(s.organisation_id, 'services.view_drafts', s.campus_id) or not private.has_perm(s.organisation_id, 'services.create', s.campus_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.services (organisation_id, campus_id, title, description, starts_at, ends_at)
  values (s.organisation_id, s.campus_id, coalesce(nullif(btrim(p_title), ''), s.title), s.description, p_starts_at, p_starts_at + (s.ends_at - s.starts_at)) returning id into v_new;
  for r in select * from public.service_programme_items i where i.service_id = p_service order by i.position loop
    insert into public.service_programme_items (organisation_id, service_id, position, item_type, title, instructions, planned_duration_seconds, leader_membership_id, scripture_reference)
    select r.organisation_id, v_new, r.position, r.item_type, r.title, r.instructions, r.planned_duration_seconds,
           (select m.id from public.memberships m where m.id = r.leader_membership_id and m.status = 'active'), r.scripture_reference returning id into v_item;
    insert into public.service_songs (organisation_id, service_id, programme_item_id, song_id, arrangement_id, performance_key, bpm, time_signature, capo, lead_membership_id, notes)
    select ss.organisation_id, v_new, v_item, ss.song_id, ss.arrangement_id, ss.performance_key, ss.bpm, ss.time_signature, ss.capo,
           (select m.id from public.memberships m where m.id = ss.lead_membership_id and m.status = 'active'), ss.notes
    from public.service_songs ss where ss.programme_item_id = r.id returning id into v_ss;
    if v_ss is not null then
      insert into public.service_song_sections (organisation_id, service_id, service_song_id, position, section_type, label, repeat_count, notes)
      select x.organisation_id, v_new, v_ss, x.position, x.section_type, x.label, x.repeat_count, x.notes
      from public.service_song_sections x join public.service_songs old_ss on old_ss.id = x.service_song_id where old_ss.programme_item_id = r.id;
    end if;
    v_ss := null;
  end loop;
  insert into public.service_assignments (organisation_id, service_id, position_id, slot_number, team_id, vocal_part)
  select a.organisation_id, v_new, a.position_id, a.slot_number, a.team_id, a.vocal_part
  from public.service_assignments a where a.service_id = p_service and exists (select 1 from public.positions p where p.id = a.position_id and p.archived_at is null);
  return v_new;
end $$;

-- my_service_access gains two flags (a return-type change, so it is dropped and recreated).
drop function public.my_service_access(uuid);
create function public.my_service_access(p_org uuid)
returns table (can_view boolean, can_view_drafts boolean, can_create boolean, can_edit boolean, can_publish boolean, can_delete boolean, can_assign boolean, can_manage_positions boolean)
language sql stable security definer set search_path = '' as $$
  select private.has_perm(p_org, 'services.view'), private.has_perm(p_org, 'services.view_drafts'), private.has_perm(p_org, 'services.create'),
         private.has_perm(p_org, 'services.edit'), private.has_perm(p_org, 'services.publish'), private.has_perm(p_org, 'services.delete'),
         private.has_perm(p_org, 'services.assign'), private.has_perm(p_org, 'services.templates.manage') $$;
revoke execute on function public.my_service_access(uuid) from public, anon;
grant  execute on function public.my_service_access(uuid) to authenticated;
