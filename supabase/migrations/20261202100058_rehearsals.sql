-- M-058: rehearsals, practice plans, RSVPs, attendance, notes and practice tasks (DATABASE_SCHEMA.md section H; D-054).
--
--  * A rehearsal belongs to an owning TEAM (or to the whole church), optionally linked to a service. Authority follows the team's
--    ancestry like everything else: a team leader manages and records for their own team.
--  * Participants are invited the moment they are added (rehearsals have no draft state). They reply accepted / declined / tentative;
--    "pending" is never treated as a yes. A leader may answer for someone (recorded).
--  * Attendance is recorded by the leader after the rehearsal has started: present, late, absent or excused. "Excused" is not "absent"
--    so approved leave never counts against anyone, and no reason is stored (health information is deliberately not collected).
--    A person sees their own record; only holders of attendance.view for that team see others'. Corrections are audited (old/new status).
--  * Practice tasks ("learn the bridge of Song X by Thursday") are assigned to participants; each assignee updates only their own progress.
--  * Not in this slice: recurring series beyond "repeat weekly", venues/rooms, recordings, notifications, reminders, member-facing attendance reports.
set lock_timeout = '10s';
set statement_timeout = '60s';

create table public.rehearsals (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id),
  team_id uuid,                                              -- the owning team; NULL = church-wide
  service_id uuid,                                           -- the service this rehearsal prepares for
  title text not null check (char_length(btrim(title)) between 1 and 200),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null,
  location_text text check (location_text is null or char_length(location_text) <= 200),
  status text not null default 'scheduled' check (status in ('scheduled','completed','cancelled')),
  agenda text check (agenda is null or char_length(agenda) <= 4000),
  objectives text check (objectives is null or char_length(objectives) <= 2000),
  cancelled_at timestamptz,
  cancelled_by_membership_id uuid,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 300),
  completed_at timestamptz,
  created_by_membership_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  check (ends_at > starts_at),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  check ((status = 'completed') = (completed_at is not null)),
  foreign key (organisation_id, team_id) references public.teams (organisation_id, id),
  foreign key (organisation_id, service_id) references public.services (organisation_id, id),
  foreign key (organisation_id, cancelled_by_membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, created_by_membership_id) references public.memberships (organisation_id, id)
);
create index rehearsals_org_start_idx on public.rehearsals (organisation_id, starts_at);
create index rehearsals_team_idx on public.rehearsals (organisation_id, team_id, starts_at);
create index rehearsals_service_idx on public.rehearsals (organisation_id, service_id);
create index rehearsals_cancelled_by_idx on public.rehearsals (organisation_id, cancelled_by_membership_id);
create index rehearsals_created_by_idx on public.rehearsals (organisation_id, created_by_membership_id);
alter table public.rehearsals enable row level security;
alter table public.rehearsals force row level security;
create trigger rehearsals_set_updated_at before update on public.rehearsals for each row execute function private.set_updated_at();
create trigger rehearsals_forbid_org_change before update on public.rehearsals for each row execute function private.forbid_org_change();

create or replace function private.stamp_rehearsal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by_membership_id := private.my_membership_id(new.organisation_id);
    new.timezone := coalesce(nullif(new.timezone, ''), (select o.timezone from public.organisations o where o.id = new.organisation_id));
  elsif new.status is distinct from old.status and not ((old.status, new.status) in (('scheduled','completed'), ('scheduled','cancelled'), ('cancelled','scheduled'))) then
    raise exception 'invalid status change' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger rehearsals_stamp before insert or update on public.rehearsals for each row execute function private.stamp_rehearsal();

create table public.rehearsal_songs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  rehearsal_id uuid not null,
  position integer not null check (position >= 1),
  song_id uuid not null,
  arrangement_id uuid,
  focus_notes text check (focus_notes is null or char_length(focus_notes) <= 500),
  planned_minutes smallint check (planned_minutes is null or planned_minutes between 0 and 240),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  constraint rehearsal_songs_pos_uq unique (rehearsal_id, position) deferrable initially deferred,
  unique (rehearsal_id, song_id),
  foreign key (organisation_id, rehearsal_id) references public.rehearsals (organisation_id, id) on delete cascade,
  foreign key (organisation_id, song_id) references public.songs (organisation_id, id),
  foreign key (organisation_id, arrangement_id) references public.song_arrangements (organisation_id, id) on delete set null (arrangement_id)
);
create index rehearsal_songs_rehearsal_idx on public.rehearsal_songs (organisation_id, rehearsal_id, position);
create index rehearsal_songs_song_idx on public.rehearsal_songs (organisation_id, song_id);
create index rehearsal_songs_arrangement_idx on public.rehearsal_songs (organisation_id, arrangement_id);
alter table public.rehearsal_songs enable row level security;
alter table public.rehearsal_songs force row level security;
create trigger rehearsal_songs_set_updated_at before update on public.rehearsal_songs for each row execute function private.set_updated_at();
create trigger rehearsal_songs_forbid_org_change before update on public.rehearsal_songs for each row execute function private.forbid_org_change();

create table public.rehearsal_participants (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  rehearsal_id uuid not null,
  membership_id uuid not null,
  required boolean not null default true,
  response_status text not null default 'pending' check (response_status in ('pending','accepted','declined','tentative')),
  invited_at timestamptz not null default now(),
  responded_at timestamptz,
  responded_by_membership_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (rehearsal_id, membership_id),
  foreign key (organisation_id, rehearsal_id) references public.rehearsals (organisation_id, id) on delete cascade,
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, responded_by_membership_id) references public.memberships (organisation_id, id)
);
create index rehearsal_participants_member_idx on public.rehearsal_participants (organisation_id, membership_id, rehearsal_id);
create index rehearsal_participants_rehearsal_idx on public.rehearsal_participants (organisation_id, rehearsal_id);
create index rehearsal_participants_responder_idx on public.rehearsal_participants (organisation_id, responded_by_membership_id);
alter table public.rehearsal_participants enable row level security;
alter table public.rehearsal_participants force row level security;
create trigger rehearsal_participants_set_updated_at before update on public.rehearsal_participants for each row execute function private.set_updated_at();
create trigger rehearsal_participants_forbid_org_change before update on public.rehearsal_participants for each row execute function private.forbid_org_change();
create trigger rehearsal_participants_check_active before insert on public.rehearsal_participants for each row execute function private.check_active_membership();

create table public.rehearsal_notes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  rehearsal_id uuid not null,
  song_id uuid,
  kind text not null default 'note' check (kind in ('note','issue','decision','follow_up')),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  status text not null default 'open' check (status in ('open','resolved')),
  visibility text not null default 'participants' check (visibility in ('participants','leaders')),
  resolved_by_membership_id uuid,
  resolved_at timestamptz,
  author_membership_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, rehearsal_id) references public.rehearsals (organisation_id, id) on delete cascade,
  foreign key (organisation_id, song_id) references public.songs (organisation_id, id),
  foreign key (organisation_id, resolved_by_membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, author_membership_id) references public.memberships (organisation_id, id)
);
create index rehearsal_notes_rehearsal_idx on public.rehearsal_notes (organisation_id, rehearsal_id);
create index rehearsal_notes_song_idx on public.rehearsal_notes (organisation_id, song_id);
create index rehearsal_notes_resolver_idx on public.rehearsal_notes (organisation_id, resolved_by_membership_id);
create index rehearsal_notes_author_idx on public.rehearsal_notes (organisation_id, author_membership_id);
alter table public.rehearsal_notes enable row level security;
alter table public.rehearsal_notes force row level security;
create trigger rehearsal_notes_set_updated_at before update on public.rehearsal_notes for each row execute function private.set_updated_at();
create trigger rehearsal_notes_forbid_org_change before update on public.rehearsal_notes for each row execute function private.forbid_org_change();

create or replace function private.stamp_rehearsal_note() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.author_membership_id := private.my_membership_id(new.organisation_id); end if;
  if new.status = 'resolved' and (tg_op = 'INSERT' or old.status <> 'resolved') then
    new.resolved_at := now(); new.resolved_by_membership_id := private.my_membership_id(new.organisation_id);
  elsif new.status = 'open' then new.resolved_at := null; new.resolved_by_membership_id := null; end if;
  return new;
end $$;
create trigger rehearsal_notes_stamp before insert or update on public.rehearsal_notes for each row execute function private.stamp_rehearsal_note();

create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  membership_id uuid not null,
  rehearsal_id uuid,
  service_id uuid,                                      -- for recording service attendance later; meeting_id arrives with meetings
  status text not null check (status in ('present','late','absent','excused')),
  arrived_at timestamptz,
  note text check (note is null or char_length(note) <= 300),
  recorded_by_membership_id uuid,
  recorded_at timestamptz not null default now(),
  corrected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  check (num_nonnulls(rehearsal_id, service_id) = 1),
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, rehearsal_id) references public.rehearsals (organisation_id, id) on delete cascade,
  foreign key (organisation_id, service_id) references public.services (organisation_id, id) on delete cascade,
  foreign key (organisation_id, recorded_by_membership_id) references public.memberships (organisation_id, id)
);
create unique index attendance_rehearsal_uq on public.attendance_records (rehearsal_id, membership_id) where rehearsal_id is not null;
create unique index attendance_service_uq on public.attendance_records (service_id, membership_id) where service_id is not null;
create index attendance_member_idx on public.attendance_records (organisation_id, membership_id);
create index attendance_rehearsal_idx on public.attendance_records (organisation_id, rehearsal_id);
create index attendance_service_idx on public.attendance_records (organisation_id, service_id);
create index attendance_recorder_idx on public.attendance_records (organisation_id, recorded_by_membership_id);
alter table public.attendance_records enable row level security;
alter table public.attendance_records force row level security;
create trigger attendance_set_updated_at before update on public.attendance_records for each row execute function private.set_updated_at();
create trigger attendance_forbid_org_change before update on public.attendance_records for each row execute function private.forbid_org_change();

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  kind text not null default 'practice' check (kind in ('preparation','practice','action_item','follow_up','other')),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text check (description is null or char_length(description) <= 2000),
  due_at timestamptz,
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  status text not null default 'open' check (status in ('open','closed','cancelled')),
  service_id uuid,
  rehearsal_id uuid,
  song_id uuid,
  created_by_membership_id uuid,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  check (num_nonnulls(service_id, rehearsal_id) <= 1),
  foreign key (organisation_id, service_id) references public.services (organisation_id, id),
  foreign key (organisation_id, rehearsal_id) references public.rehearsals (organisation_id, id) on delete cascade,
  foreign key (organisation_id, song_id) references public.songs (organisation_id, id),
  foreign key (organisation_id, created_by_membership_id) references public.memberships (organisation_id, id)
);
create index tasks_open_due_idx on public.tasks (organisation_id, due_at) where status = 'open';
create index tasks_rehearsal_idx on public.tasks (organisation_id, rehearsal_id);
create index tasks_service_idx on public.tasks (organisation_id, service_id);
create index tasks_song_idx on public.tasks (organisation_id, song_id);
create index tasks_creator_idx on public.tasks (organisation_id, created_by_membership_id);
alter table public.tasks enable row level security;
alter table public.tasks force row level security;
create trigger tasks_set_updated_at before update on public.tasks for each row execute function private.set_updated_at();
create trigger tasks_forbid_org_change before update on public.tasks for each row execute function private.forbid_org_change();

create table public.task_assignees (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  task_id uuid not null,
  membership_id uuid not null,
  status text not null default 'todo' check (status in ('todo','in_progress','done','blocked')),
  completed_at timestamptz,
  completion_note text check (completion_note is null or char_length(completion_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (task_id, membership_id),
  foreign key (organisation_id, task_id) references public.tasks (organisation_id, id) on delete cascade,
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id)
);
create index task_assignees_member_idx on public.task_assignees (organisation_id, membership_id, status);
create index task_assignees_task_idx on public.task_assignees (organisation_id, task_id);
alter table public.task_assignees enable row level security;
alter table public.task_assignees force row level security;
create trigger task_assignees_set_updated_at before update on public.task_assignees for each row execute function private.set_updated_at();
create trigger task_assignees_forbid_org_change before update on public.task_assignees for each row execute function private.forbid_org_change();

-- ------------------------------------------------------------------ authority helpers
-- A permission held over this rehearsal, by its owning team's ancestry (church-wide rehearsals need organisation scope).
create or replace function private.reh_perm(p_org uuid, p_team uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_team is null then private.has_perm(p_org, p_perm)
              else exists (select 1 from public.teams t where t.id = p_team and t.organisation_id = p_org
                           and private.has_perm(p_org, p_perm, t.campus_id, t.ministry_id, t.department_id, t.id)) end $$;

create or replace function private.reh_perm_id(p_rehearsal uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rehearsals r where r.id = p_rehearsal and private.reh_perm(r.organisation_id, r.team_id, p_perm)) $$;

create or replace function private.reh_is_participant(p_rehearsal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rehearsals r join public.rehearsal_participants p on p.rehearsal_id = r.id
                 where r.id = p_rehearsal and p.membership_id = private.my_membership_id(r.organisation_id)) $$;

create or replace function private.can_see_rehearsal(p_rehearsal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.reh_perm_id(p_rehearsal, 'rehearsals.view') or private.reh_perm_id(p_rehearsal, 'rehearsals.manage') or private.reh_is_participant(p_rehearsal) $$;

-- Editing the plan/people needs manage AND an open (scheduled) rehearsal.
create or replace function private.can_manage_rehearsal(p_rehearsal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rehearsals r where r.id = p_rehearsal and r.status = 'scheduled' and private.reh_perm(r.organisation_id, r.team_id, 'rehearsals.manage')) $$;

create or replace function private.can_task_manage(p_rehearsal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rehearsals r where r.id = p_rehearsal and private.reh_perm(r.organisation_id, r.team_id, 'tasks.manage')) $$;

grant execute on function private.reh_perm(uuid,uuid,text), private.reh_perm_id(uuid,text), private.reh_is_participant(uuid), private.can_see_rehearsal(uuid),
  private.can_manage_rehearsal(uuid), private.can_task_manage(uuid) to authenticated, service_role;

-- ------------------------------------------------------------------ grants and policies
grant select on public.rehearsals, public.rehearsal_songs, public.rehearsal_participants, public.rehearsal_notes, public.attendance_records, public.tasks, public.task_assignees to authenticated;
grant insert (organisation_id, team_id, service_id, title, starts_at, ends_at, location_text, agenda, objectives) on public.rehearsals to authenticated;
grant update (title, starts_at, ends_at, location_text, agenda, objectives, service_id) on public.rehearsals to authenticated;
grant update (focus_notes, planned_minutes) on public.rehearsal_songs to authenticated;
grant delete on public.rehearsal_songs to authenticated;
grant delete on public.rehearsal_participants to authenticated;
grant update (required) on public.rehearsal_participants to authenticated;
grant insert (organisation_id, rehearsal_id, song_id, kind, body, visibility) on public.rehearsal_notes to authenticated;
grant update (body, status, visibility) on public.rehearsal_notes to authenticated;

-- The row's OWN columns are used (not a re-query by id): INSERT ... RETURNING evaluates this policy for the row being inserted, and a
-- separate lookup inside the same statement cannot see it. (Found by CI: a team leader could insert but not read the new row back.)
create policy rehearsals_select on public.rehearsals for select to authenticated using (
  organisation_id = any ((select private.my_org_array())::uuid[])
  and ( private.reh_perm(organisation_id, team_id, 'rehearsals.view') or private.reh_perm(organisation_id, team_id, 'rehearsals.manage') or private.reh_is_participant(id) ));
create policy rehearsals_insert on public.rehearsals for insert to authenticated with check (private.reh_perm(organisation_id, team_id, 'rehearsals.manage'));
create policy rehearsals_update on public.rehearsals for update to authenticated
  using (status = 'scheduled' and private.reh_perm(organisation_id, team_id, 'rehearsals.manage'))
  with check (status = 'scheduled' and private.reh_perm(organisation_id, team_id, 'rehearsals.manage'));

create policy rehearsal_songs_select on public.rehearsal_songs for select to authenticated using (private.can_see_rehearsal(rehearsal_id));
create policy rehearsal_songs_update on public.rehearsal_songs for update to authenticated using (private.can_manage_rehearsal(rehearsal_id)) with check (private.can_manage_rehearsal(rehearsal_id));
create policy rehearsal_songs_delete on public.rehearsal_songs for delete to authenticated using (private.can_manage_rehearsal(rehearsal_id));

-- Participants see their own row; leaders (view/manage for the team) see everyone's, including who has not replied.
create policy rehearsal_participants_select on public.rehearsal_participants for select to authenticated using (
  membership_id = private.my_membership_id(organisation_id) or private.reh_perm_id(rehearsal_id, 'rehearsals.view') or private.reh_perm_id(rehearsal_id, 'rehearsals.manage'));
create policy rehearsal_participants_update on public.rehearsal_participants for update to authenticated using (private.can_manage_rehearsal(rehearsal_id)) with check (private.can_manage_rehearsal(rehearsal_id));
create policy rehearsal_participants_delete on public.rehearsal_participants for delete to authenticated using (private.can_manage_rehearsal(rehearsal_id));

-- Notes: participants read the ones meant for them; leaders read everything.
create policy rehearsal_notes_select on public.rehearsal_notes for select to authenticated using (
  private.reh_perm_id(rehearsal_id, 'rehearsals.manage') or private.reh_perm_id(rehearsal_id, 'rehearsals.view')
  or (visibility = 'participants' and private.reh_is_participant(rehearsal_id)));
create policy rehearsal_notes_insert on public.rehearsal_notes for insert to authenticated with check (private.reh_perm_id(rehearsal_id, 'rehearsals.manage'));
create policy rehearsal_notes_update on public.rehearsal_notes for update to authenticated using (private.reh_perm_id(rehearsal_id, 'rehearsals.manage')) with check (private.reh_perm_id(rehearsal_id, 'rehearsals.manage'));

-- Attendance: your own record, or (attendance.view for the rehearsal's team) everyone's. Services' attendance follows service access.
create policy attendance_select on public.attendance_records for select to authenticated using (
  membership_id = private.my_membership_id(organisation_id)
  or (rehearsal_id is not null and private.reh_perm_id(rehearsal_id, 'attendance.view'))
  or (service_id is not null and private.can_read_service_working(service_id)));

-- (Helpers avoid a policy loop: tasks and task_assignees each need to look at the other.)
create or replace function private.is_task_assignee(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.task_assignees a where a.task_id = p_task and a.membership_id = private.my_membership_id(a.organisation_id)) $$;
create or replace function private.can_see_task_progress(p_task uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tasks t where t.id = p_task
                 and (t.created_by_membership_id = private.my_membership_id(t.organisation_id) or (t.rehearsal_id is not null and private.can_task_manage(t.rehearsal_id)))) $$;
grant execute on function private.is_task_assignee(uuid), private.can_see_task_progress(uuid) to authenticated, service_role;

create policy tasks_select on public.tasks for select to authenticated using (
  organisation_id = any ((select private.my_org_array())::uuid[])
  and ( created_by_membership_id = private.my_membership_id(organisation_id) or private.is_task_assignee(id)
        or (rehearsal_id is not null and private.can_task_manage(rehearsal_id)) ));
create policy task_assignees_select on public.task_assignees for select to authenticated using (
  membership_id = private.my_membership_id(organisation_id) or private.can_see_task_progress(task_id));

create trigger rehearsals_audit after insert or update on public.rehearsals for each row execute function private.audit_row_change('title','status','starts_at');
create trigger attendance_audit after insert or update on public.attendance_records for each row execute function private.audit_row_change('status');

-- ------------------------------------------------------------------ planning
create or replace function public.add_rehearsal_song(p_rehearsal uuid, p_song uuid, p_arrangement uuid default null, p_focus text default null, p_minutes integer default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals; v_id uuid;
begin
  if not private.can_manage_rehearsal(p_rehearsal) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.rehearsals where id = p_rehearsal for update;
  if not exists (select 1 from public.songs s where s.id = p_song and s.organisation_id = r.organisation_id and s.status <> 'archived') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_arrangement is not null and not exists (select 1 from public.song_arrangements a where a.id = p_arrangement and a.song_id = p_song and a.status <> 'archived'
       and (a.status <> 'draft' or private.has_perm(r.organisation_id, 'music.manage'))) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.rehearsal_songs (organisation_id, rehearsal_id, position, song_id, arrangement_id, focus_notes, planned_minutes)
  values (r.organisation_id, p_rehearsal, coalesce((select max(x.position) from public.rehearsal_songs x where x.rehearsal_id = p_rehearsal), 0) + 1, p_song, p_arrangement,
          left(nullif(btrim(coalesce(p_focus, '')), ''), 500), p_minutes) returning id into v_id;
  return v_id;
end $$;

create or replace function public.move_rehearsal_song(p_item uuid, p_delta integer) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.rehearsal_songs; n public.rehearsal_songs;
begin
  if p_delta not in (-1, 1) then raise exception 'invalid' using errcode = '22023'; end if;
  select * into i from public.rehearsal_songs where id = p_item for update;
  if not found or not private.can_manage_rehearsal(i.rehearsal_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_delta = 1 then select * into n from public.rehearsal_songs where rehearsal_id = i.rehearsal_id and position > i.position order by position asc  limit 1 for update;
  else               select * into n from public.rehearsal_songs where rehearsal_id = i.rehearsal_id and position < i.position order by position desc limit 1 for update; end if;
  if not found then return; end if;
  update public.rehearsal_songs set position = case when id = i.id then n.position else i.position end where id in (i.id, n.id);
end $$;

-- Practise the songs for the service this rehearsal prepares: copies the service's songs (not already listed) into the plan.
create or replace function public.copy_service_songs_to_rehearsal(p_rehearsal uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals; v_n integer;
begin
  if not private.can_manage_rehearsal(p_rehearsal) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.rehearsals where id = p_rehearsal for update;
  if r.service_id is null or not private.can_read_service_working(r.service_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  with base as (select coalesce(max(x.position), 0) as m from public.rehearsal_songs x where x.rehearsal_id = p_rehearsal),
       src as (select ss.song_id, ss.arrangement_id, row_number() over (order by i.position) as rn
               from public.service_songs ss join public.service_programme_items i on i.id = ss.programme_item_id
               where ss.service_id = r.service_id and not exists (select 1 from public.rehearsal_songs y where y.rehearsal_id = p_rehearsal and y.song_id = ss.song_id))
  insert into public.rehearsal_songs (organisation_id, rehearsal_id, position, song_id, arrangement_id)
  select r.organisation_id, p_rehearsal, base.m + src.rn, src.song_id, src.arrangement_id from src, base;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- People: invite chosen members, or the whole owning team. Invited at once; they cannot see a rehearsal before this.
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
          or (p_whole_team and r.team_id is not null and exists (select 1 from public.team_memberships tm where tm.team_id = r.team_id and tm.membership_id = m.id and tm.status = 'active')) )
  on conflict (rehearsal_id, membership_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Reply for yourself, or a leader records an answer on someone's behalf.
create or replace function public.rsvp_rehearsal(p_participant uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.rehearsal_participants; r public.rehearsals; v_me uuid; v_self boolean;
begin
  if p_status not in ('accepted','declined','tentative') then raise exception 'invalid' using errcode = '22023'; end if;
  select * into p from public.rehearsal_participants where id = p_participant for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.rehearsals where id = p.rehearsal_id;
  v_me := private.my_membership_id(p.organisation_id); v_self := v_me is not null and p.membership_id = v_me;
  if not (v_self or private.reh_perm(r.organisation_id, r.team_id, 'rehearsals.manage')) then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status <> 'scheduled' then raise exception 'invalid_state' using errcode = '23514'; end if;
  update public.rehearsal_participants set response_status = p_status, responded_at = now(), responded_by_membership_id = case when v_self then null else v_me end where id = p.id;
end $$;

create or replace function public.cancel_rehearsal(p_rehearsal uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals;
begin
  select * into r from public.rehearsals where id = p_rehearsal for update;
  if not found or not private.reh_perm(r.organisation_id, r.team_id, 'rehearsals.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status <> 'scheduled' then raise exception 'invalid_state' using errcode = '23514'; end if;
  update public.rehearsals set status = 'cancelled', cancelled_at = now(), cancelled_by_membership_id = private.my_membership_id(r.organisation_id), cancel_reason = left(nullif(btrim(coalesce(p_reason, '')), ''), 300) where id = r.id;
end $$;

create or replace function public.restore_rehearsal(p_rehearsal uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals;
begin
  select * into r from public.rehearsals where id = p_rehearsal for update;
  if not found or not private.reh_perm(r.organisation_id, r.team_id, 'rehearsals.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status <> 'cancelled' then raise exception 'invalid_state' using errcode = '23514'; end if;
  update public.rehearsals set status = 'scheduled', cancelled_at = null, cancelled_by_membership_id = null, cancel_reason = null where id = r.id;
end $$;

create or replace function public.complete_rehearsal(p_rehearsal uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals;
begin
  select * into r from public.rehearsals where id = p_rehearsal for update;
  if not found or not private.reh_perm(r.organisation_id, r.team_id, 'rehearsals.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status <> 'scheduled' then raise exception 'invalid_state' using errcode = '23514'; end if;
  update public.rehearsals set status = 'completed', completed_at = now() where id = r.id;
end $$;

-- "Every Thursday": weekly copies (same wall-clock time in the church's time zone, same plan, same people, nobody pre-answered).
create or replace function public.repeat_rehearsal(p_rehearsal uuid, p_weeks integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals; i integer; v_new uuid; v_start timestamptz; v_len interval;
begin
  select * into r from public.rehearsals where id = p_rehearsal;
  if not found or not private.reh_perm(r.organisation_id, r.team_id, 'rehearsals.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_weeks is null or p_weeks < 1 or p_weeks > 12 then raise exception 'invalid' using errcode = '22023'; end if;
  v_len := r.ends_at - r.starts_at;
  for i in 1 .. p_weeks loop
    v_start := ((r.starts_at at time zone r.timezone) + make_interval(weeks => i)) at time zone r.timezone;
    insert into public.rehearsals (organisation_id, team_id, service_id, title, starts_at, ends_at, location_text, agenda, objectives)
    values (r.organisation_id, r.team_id, null, r.title, v_start, v_start + v_len, r.location_text, r.agenda, r.objectives) returning id into v_new;
    insert into public.rehearsal_songs (organisation_id, rehearsal_id, position, song_id, arrangement_id, focus_notes, planned_minutes)
      select s.organisation_id, v_new, s.position, s.song_id, s.arrangement_id, s.focus_notes, s.planned_minutes from public.rehearsal_songs s where s.rehearsal_id = r.id;
    insert into public.rehearsal_participants (organisation_id, rehearsal_id, membership_id, required)
      select p.organisation_id, v_new, p.membership_id, p.required from public.rehearsal_participants p join public.memberships m on m.id = p.membership_id
      where p.rehearsal_id = r.id and m.status = 'active';
  end loop;
  return p_weeks;
end $$;

-- ------------------------------------------------------------------ attendance
create or replace function public.record_attendance(p_rehearsal uuid, p_membership uuid, p_status text, p_arrived_at timestamptz default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals; v_me uuid; v_exists boolean;
begin
  if p_status not in ('present','late','absent','excused') then raise exception 'invalid' using errcode = '22023'; end if;
  select * into r from public.rehearsals where id = p_rehearsal for update;
  if not found or not private.reh_perm(r.organisation_id, r.team_id, 'attendance.record') then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status = 'cancelled' or r.starts_at > now() + interval '1 hour' then raise exception 'invalid_state' using errcode = '23514'; end if;
  if not exists (select 1 from public.rehearsal_participants p where p.rehearsal_id = p_rehearsal and p.membership_id = p_membership) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_me := private.my_membership_id(r.organisation_id);
  select exists (select 1 from public.attendance_records a where a.rehearsal_id = p_rehearsal and a.membership_id = p_membership) into v_exists;
  insert into public.attendance_records (organisation_id, membership_id, rehearsal_id, status, arrived_at, note, recorded_by_membership_id)
  values (r.organisation_id, p_membership, p_rehearsal, p_status, case when p_status = 'late' then p_arrived_at end, left(nullif(btrim(coalesce(p_note, '')), ''), 300), v_me)
  on conflict (rehearsal_id, membership_id) where rehearsal_id is not null do update
    set status = excluded.status, arrived_at = excluded.arrived_at, note = excluded.note, recorded_by_membership_id = excluded.recorded_by_membership_id,
        recorded_at = now(), corrected_at = now();
end $$;

create or replace function public.mark_all_present(p_rehearsal uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals; v_n integer;
begin
  select * into r from public.rehearsals where id = p_rehearsal for update;
  if not found or not private.reh_perm(r.organisation_id, r.team_id, 'attendance.record') then raise exception 'forbidden' using errcode = '42501'; end if;
  if r.status = 'cancelled' or r.starts_at > now() + interval '1 hour' then raise exception 'invalid_state' using errcode = '23514'; end if;
  insert into public.attendance_records (organisation_id, membership_id, rehearsal_id, status, recorded_by_membership_id)
  select r.organisation_id, p.membership_id, p_rehearsal, 'present', private.my_membership_id(r.organisation_id) from public.rehearsal_participants p
  where p.rehearsal_id = p_rehearsal on conflict (rehearsal_id, membership_id) where rehearsal_id is not null do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Per-person counts for a team over a period, for leaders only. "Excused" is shown separately and is never counted against anyone.
create or replace function public.rehearsal_attendance_summary(p_org uuid, p_team uuid default null, p_since date default (current_date - 90))
returns table (membership_id uuid, display_name text, rehearsals integer, present integer, late integer, absent integer, excused integer, not_recorded integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.reh_perm(p_org, p_team, 'attendance.view') then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select m.id, m.display_name, count(*)::integer,
         (count(*) filter (where a.status = 'present'))::integer, (count(*) filter (where a.status = 'late'))::integer,
         (count(*) filter (where a.status = 'absent'))::integer, (count(*) filter (where a.status = 'excused'))::integer,
         (count(*) filter (where a.id is null))::integer
  from public.rehearsals r
  join public.rehearsal_participants p on p.rehearsal_id = r.id
  join public.memberships m on m.id = p.membership_id and m.status = 'active'
  left join public.attendance_records a on a.rehearsal_id = r.id and a.membership_id = p.membership_id
  where r.organisation_id = p_org and r.status <> 'cancelled' and r.starts_at >= p_since and r.starts_at < now()
    and (p_team is null or r.team_id = p_team) and (p_team is not null or r.team_id is null or private.reh_perm(p_org, r.team_id, 'attendance.view'))
  group by m.id, m.display_name order by m.display_name;
end $$;

-- ------------------------------------------------------------------ practice tasks
create or replace function public.create_practice_task(p_rehearsal uuid, p_title text, p_description text default null, p_due timestamptz default null,
                                                       p_song uuid default null, p_assignees uuid[] default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals; v_id uuid;
begin
  select * into r from public.rehearsals where id = p_rehearsal;
  if not found or not private.reh_perm(r.organisation_id, r.team_id, 'tasks.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 200 then raise exception 'invalid' using errcode = '22023'; end if;
  if p_song is not null and not exists (select 1 from public.songs s where s.id = p_song and s.organisation_id = r.organisation_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.tasks (organisation_id, kind, title, description, due_at, rehearsal_id, song_id, created_by_membership_id)
  values (r.organisation_id, 'practice', btrim(p_title), nullif(btrim(coalesce(p_description, '')), ''), p_due, p_rehearsal, p_song, private.my_membership_id(r.organisation_id)) returning id into v_id;
  insert into public.task_assignees (organisation_id, task_id, membership_id)
  select r.organisation_id, v_id, p.membership_id from public.rehearsal_participants p
  where p.rehearsal_id = p_rehearsal and (p_assignees is null or p.membership_id = any (p_assignees));        -- only participants can be assigned
  return v_id;
end $$;

-- An assignee updates only their own progress.
create or replace function public.update_my_task(p_task uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.task_assignees;
begin
  if p_status not in ('todo','in_progress','done','blocked') then raise exception 'invalid' using errcode = '22023'; end if;
  select ta.* into a from public.task_assignees ta where ta.task_id = p_task and ta.membership_id = private.my_membership_id(ta.organisation_id) for update;
  if not found or exists (select 1 from public.tasks t where t.id = p_task and t.status <> 'open') then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.task_assignees set status = p_status, completed_at = case when p_status = 'done' then now() end, completion_note = left(nullif(btrim(coalesce(p_note, '')), ''), 500) where id = a.id;
end $$;

create or replace function public.close_task(p_task uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found or t.rehearsal_id is null or not private.can_task_manage(t.rehearsal_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.tasks set status = 'closed', closed_at = now() where id = t.id;
end $$;

-- ------------------------------------------------------------------ for the app
create or replace function public.my_rehearsal_access(p_org uuid)
returns table (can_view boolean, can_manage_org boolean, manageable_teams uuid[], can_record boolean)
language sql stable security definer set search_path = '' as $$
  select private.has_perm(p_org, 'rehearsals.view') or private.has_perm(p_org, 'rehearsals.manage'),
         private.has_perm(p_org, 'rehearsals.manage'),
         coalesce((select array_agg(t.id) from public.teams t where t.organisation_id = p_org and t.archived_at is null and private.reh_perm(p_org, t.id, 'rehearsals.manage')), '{}'::uuid[]),
         private.has_perm(p_org, 'attendance.record') or exists (select 1 from public.teams t where t.organisation_id = p_org and private.reh_perm(p_org, t.id, 'attendance.record')) $$;

create or replace function public.my_rehearsals(p_org uuid)
returns table (rehearsal_id uuid, participant_id uuid, title text, starts_at timestamptz, ends_at timestamptz, timezone text, location_text text, status text, team_name text, response_status text, song_count integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org);
begin
  if v_me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select r.id, p.id, r.title, r.starts_at, r.ends_at, r.timezone, r.location_text, r.status, t.name, p.response_status,
         (select count(*)::integer from public.rehearsal_songs s where s.rehearsal_id = r.id)
  from public.rehearsal_participants p join public.rehearsals r on r.id = p.rehearsal_id left join public.teams t on t.id = r.team_id
  where p.organisation_id = p_org and p.membership_id = v_me and r.ends_at >= now() - interval '1 day' order by r.starts_at;
end $$;

create or replace function public.my_tasks(p_org uuid)
returns table (task_id uuid, title text, description text, due_at timestamptz, priority text, status text, my_status text, rehearsal_id uuid, rehearsal_title text, song_title text)
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org);
begin
  if v_me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select t.id, t.title, t.description, t.due_at, t.priority, t.status, a.status, t.rehearsal_id, r.title, s.title
  from public.task_assignees a join public.tasks t on t.id = a.task_id left join public.rehearsals r on r.id = t.rehearsal_id left join public.songs s on s.id = t.song_id
  where a.organisation_id = p_org and a.membership_id = v_me and t.status = 'open' and a.status <> 'done' order by t.due_at nulls last, t.created_at;
end $$;

revoke execute on function
  public.add_rehearsal_song(uuid,uuid,uuid,text,integer), public.move_rehearsal_song(uuid,integer), public.copy_service_songs_to_rehearsal(uuid),
  public.add_rehearsal_participants(uuid,uuid[],boolean), public.rsvp_rehearsal(uuid,text), public.cancel_rehearsal(uuid,text), public.restore_rehearsal(uuid),
  public.complete_rehearsal(uuid), public.repeat_rehearsal(uuid,integer), public.record_attendance(uuid,uuid,text,timestamptz,text), public.mark_all_present(uuid),
  public.rehearsal_attendance_summary(uuid,uuid,date), public.create_practice_task(uuid,text,text,timestamptz,uuid,uuid[]), public.update_my_task(uuid,text,text),
  public.close_task(uuid), public.my_rehearsal_access(uuid), public.my_rehearsals(uuid), public.my_tasks(uuid) from public, anon;
grant execute on function
  public.add_rehearsal_song(uuid,uuid,uuid,text,integer), public.move_rehearsal_song(uuid,integer), public.copy_service_songs_to_rehearsal(uuid),
  public.add_rehearsal_participants(uuid,uuid[],boolean), public.rsvp_rehearsal(uuid,text), public.cancel_rehearsal(uuid,text), public.restore_rehearsal(uuid),
  public.complete_rehearsal(uuid), public.repeat_rehearsal(uuid,integer), public.record_attendance(uuid,uuid,text,timestamptz,text), public.mark_all_present(uuid),
  public.rehearsal_attendance_summary(uuid,uuid,date), public.create_practice_task(uuid,text,text,timestamptz,uuid,uuid[]), public.update_my_task(uuid,text,text),
  public.close_task(uuid), public.my_rehearsal_access(uuid), public.my_rehearsals(uuid), public.my_tasks(uuid) to authenticated;
