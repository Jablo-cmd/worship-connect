-- M-069: director dashboard data, richer RSVP (reason, running late), reschedule tracking, instructions, reminders and nudges.
-- NEW migration. Requires M-058, M-063, M-067 and M-068. Read-only RPCs are SECURITY DEFINER and re-check permissions themselves.
--  * Directors see only rehearsals they may manage (private.reh_perm(org, team, 'rehearsals.manage')); a member with no such right gets no rows.
--  * Attendance history/corrections come from the existing audit trail (attendance_audit trigger, M-058); nothing is stored twice.
--  * Reminders are in-app notifications only. private.send_rehearsal_reminders() is scheduled with pg_cron where available and is never callable by clients.
-- Forward recovery: nothing here drops data. To undo, unschedule the cron job and drop the new functions; the new columns can stay.

-- ------------------------------------------------------------------------------------------------ columns
alter table public.rehearsals add column instructions text check (instructions is null or char_length(instructions) <= 4000);
alter table public.rehearsals add column rescheduled_at timestamptz;
alter table public.rehearsals add column reschedule_count integer not null default 0;
alter table public.rehearsal_participants add column response_note text check (response_note is null or char_length(response_note) <= 200);
alter table public.rehearsal_participants add column running_late_minutes integer check (running_late_minutes is null or running_late_minutes between 1 and 240);
grant update (instructions) on public.rehearsals to authenticated;
grant insert (instructions) on public.rehearsals to authenticated;

create or replace function private.track_reschedule() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'scheduled' and new.status = 'scheduled' and (new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at) then
    new.rescheduled_at := now(); new.reschedule_count := old.reschedule_count + 1;
  end if;
  return new;
end $$;
create trigger rehearsals_track_reschedule before update on public.rehearsals for each row execute function private.track_reschedule();

-- ------------------------------------------------------------------------------------------------ member responses: reason, running late
-- A reason is optional and capped at 200 characters; the form asks only for a short, non-medical reason.
create or replace function public.respond_rehearsal(p_participant uuid, p_status text, p_note text default null, p_late_minutes integer default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_late_minutes is not null and (p_late_minutes not between 1 and 240 or p_status = 'declined') then raise exception 'invalid' using errcode = '22023'; end if;
  perform public.rsvp_rehearsal(p_participant, p_status);                 -- same permission rules, state checks and reconfirmation reset as before
  update public.rehearsal_participants set response_note = left(nullif(btrim(coalesce(p_note, '')), ''), 200), running_late_minutes = p_late_minutes where id = p_participant;
end $$;

-- ------------------------------------------------------------------------------------------------ director dashboard
create or replace function public.director_rehearsal_overview(p_org uuid, p_past_days integer default 30, p_future_days integer default 90)
returns table (rehearsal_id uuid, title text, starts_at timestamptz, ends_at timestamptz, timezone text, location_text text, status text, team_id uuid, team_name text,
  reschedule_count integer, rescheduled_at timestamptz, invited integer, accepted integer, declined integer, tentative integer, pending integer, needs_reconfirmation integer,
  running_late integer, attendance_recorded integer, present integer, late integer, absent integer, excused integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.my_membership_id(p_org) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select r.id, r.title, r.starts_at, r.ends_at, r.timezone, r.location_text, r.status, r.team_id, t.name, r.reschedule_count, r.rescheduled_at,
         coalesce(pc.n, 0), coalesce(pc.acc, 0), coalesce(pc.dec, 0), coalesce(pc.ten, 0), coalesce(pc.pen, 0), coalesce(pc.recon, 0), coalesce(pc.late_n, 0),
         coalesce(ac.n, 0), coalesce(ac.pres, 0), coalesce(ac.lat, 0), coalesce(ac.abs_n, 0), coalesce(ac.exc, 0)
  from public.rehearsals r left join public.teams t on t.id = r.team_id
  left join lateral (select count(*)::integer n, (count(*) filter (where p.response_status = 'accepted'))::integer acc, (count(*) filter (where p.response_status = 'declined'))::integer dec,
                            (count(*) filter (where p.response_status = 'tentative'))::integer ten, (count(*) filter (where p.response_status = 'pending'))::integer pen,
                            (count(*) filter (where p.needs_reconfirmation))::integer recon, (count(*) filter (where p.running_late_minutes is not null))::integer late_n
                     from public.rehearsal_participants p where p.rehearsal_id = r.id) pc on true
  left join lateral (select count(*)::integer n, (count(*) filter (where a.status = 'present'))::integer pres, (count(*) filter (where a.status = 'late'))::integer lat,
                            (count(*) filter (where a.status = 'absent'))::integer abs_n, (count(*) filter (where a.status = 'excused'))::integer exc
                     from public.attendance_records a where a.rehearsal_id = r.id) ac on true
  where r.organisation_id = p_org and r.starts_at >= now() - make_interval(days => greatest(0, least(coalesce(p_past_days, 30), 365)))
    and r.starts_at <= now() + make_interval(days => greatest(0, least(coalesce(p_future_days, 90), 365)))
    and private.reh_perm(p_org, r.team_id, 'rehearsals.manage')
  order by r.starts_at;
end $$;

create or replace function public.rehearsal_non_responders(p_rehearsal uuid)
returns table (membership_id uuid, display_name text, response_status text, needs_reconfirmation boolean, voice_parts text[], primary_instrument text, invited_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.reh_perm_id(p_rehearsal, 'rehearsals.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select m.id, m.display_name, p.response_status, p.needs_reconfirmation,
         coalesce((select array_agg(v.voice_part order by v.voice_part) from public.member_voice_parts v where v.membership_id = m.id), '{}'::text[]),
         (select i.instrument from public.member_instruments i where i.membership_id = m.id and i.is_primary limit 1), p.invited_at
  from public.rehearsal_participants p join public.memberships m on m.id = p.membership_id
  where p.rehearsal_id = p_rehearsal and (p.response_status = 'pending' or p.needs_reconfirmation) order by m.display_name;
end $$;

create or replace function public.director_alerts(p_org uuid, p_days integer default 14)
returns table (kind text, rehearsal_id uuid, membership_id uuid, display_name text, detail text, at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_days integer := greatest(1, least(coalesce(p_days, 14), 90));
begin
  if private.my_membership_id(p_org) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with mine as (select r.* from public.rehearsals r where r.organisation_id = p_org and private.reh_perm(p_org, r.team_id, 'rehearsals.manage'))
  select 'decline'::text, h.id, m.id, m.display_name, coalesce(p.response_note, 'Can''t come'), p.responded_at
    from mine h join public.rehearsal_participants p on p.rehearsal_id = h.id join public.memberships m on m.id = p.membership_id
    where h.status = 'scheduled' and h.starts_at > now() and p.response_status = 'declined' and p.responded_at >= now() - make_interval(days => v_days)
  union all
  select 'reconfirm', h.id, m.id, m.display_name, 'Asked to confirm again after a change', h.rescheduled_at
    from mine h join public.rehearsal_participants p on p.rehearsal_id = h.id join public.memberships m on m.id = p.membership_id
    where h.status = 'scheduled' and h.starts_at > now() and p.needs_reconfirmation
  union all
  select 'running_late', h.id, m.id, m.display_name, p.running_late_minutes || ' min late', p.responded_at
    from mine h join public.rehearsal_participants p on p.rehearsal_id = h.id join public.memberships m on m.id = p.membership_id
    where h.status = 'scheduled' and h.starts_at > now() and h.starts_at < now() + interval '1 day' and p.running_late_minutes is not null
  union all
  select 'unrecorded_attendance', h.id, null::uuid, null::text, 'Attendance was not recorded', h.ends_at
    from mine h where h.status in ('scheduled', 'completed') and h.ends_at < now() and h.ends_at > now() - interval '30 days'
      and exists (select 1 from public.rehearsal_participants p where p.rehearsal_id = h.id) and not exists (select 1 from public.attendance_records a where a.rehearsal_id = h.id)
  union all
  select 'repeated_absence', null::uuid, q.mid, q.dn, '3 absences in a row', max(q.st)
    from (select m.id mid, m.display_name dn, h.starts_at st, a.status ast, row_number() over (partition by m.id order by h.starts_at desc) rn
          from mine h join public.attendance_records a on a.rehearsal_id = h.id join public.memberships m on m.id = a.membership_id
          where h.status <> 'cancelled' and h.starts_at < now() and m.status = 'active') q
    where q.rn <= 3 group by q.mid, q.dn having count(*) = 3 and bool_and(q.ast = 'absent')
  order by 6 desc nulls last;
end $$;

create or replace function public.team_participation_overview(p_org uuid)
returns table (team_id uuid, team_name text, active_members integer, upcoming_rehearsals integer, invited integer, responded integer, accepted integer,
  recorded integer, attended integer, absent integer, excused integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.my_membership_id(p_org) is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select t.id, t.name,
    (select count(*)::integer from public.team_memberships tm where tm.team_id = t.id and tm.status = 'active'),
    (select count(*)::integer from public.rehearsals r where r.organisation_id = p_org and r.status = 'scheduled' and r.starts_at > now()
       and (r.team_id = t.id or exists (select 1 from public.rehearsal_audiences a where a.rehearsal_id = r.id and a.team_id = t.id))),
    coalesce(u.n, 0), coalesce(u.resp, 0), coalesce(u.acc, 0), coalesce(h.n, 0), coalesce(h.att, 0), coalesce(h.abs_n, 0), coalesce(h.exc, 0)
  from public.teams t
  left join lateral (select count(*)::integer n, (count(*) filter (where p.response_status <> 'pending'))::integer resp, (count(*) filter (where p.response_status = 'accepted'))::integer acc
      from public.rehearsals r join public.rehearsal_participants p on p.rehearsal_id = r.id
      join public.team_memberships tm on tm.membership_id = p.membership_id and tm.team_id = t.id and tm.status = 'active'
      where r.organisation_id = p_org and r.status = 'scheduled' and r.starts_at > now() and (r.team_id = t.id or exists (select 1 from public.rehearsal_audiences a where a.rehearsal_id = r.id and a.team_id = t.id))) u on true
  left join lateral (select count(*)::integer n, (count(*) filter (where a.status in ('present', 'late')))::integer att, (count(*) filter (where a.status = 'absent'))::integer abs_n,
                            (count(*) filter (where a.status = 'excused'))::integer exc
      from public.rehearsals r join public.attendance_records a on a.rehearsal_id = r.id
      join public.team_memberships tm on tm.membership_id = a.membership_id and tm.team_id = t.id and tm.status = 'active'
      where r.organisation_id = p_org and r.status <> 'cancelled' and r.starts_at > now() - interval '90 days' and r.starts_at < now()
        and (r.team_id = t.id or exists (select 1 from public.rehearsal_audiences x where x.rehearsal_id = r.id and x.team_id = t.id))) h on true
  where t.organisation_id = p_org and t.archived_at is null and (private.reh_perm(p_org, t.id, 'rehearsals.manage') or private.reh_perm(p_org, t.id, 'attendance.view'))
  order by t.name;
end $$;

-- Who recorded or corrected attendance, and what it changed from, straight from the audit trail.
create or replace function public.attendance_corrections(p_rehearsal uuid)
returns table (membership_id uuid, display_name text, old_status text, new_status text, changed_by text, at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.reh_perm_id(p_rehearsal, 'attendance.view') then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select a.membership_id, m.display_name, e.changes -> 'status' ->> 'old', e.changes -> 'status' ->> 'new', coalesce(am.display_name, 'system'), e.occurred_at
  from public.attendance_records a join public.memberships m on m.id = a.membership_id
  join public.audit_events e on e.organisation_id = a.organisation_id and e.resource_type = 'attendance_records' and e.resource_id = a.id
  left join public.memberships am on am.id = e.actor_membership_id
  where a.rehearsal_id = p_rehearsal order by e.occurred_at desc, e.id desc;
end $$;

-- ------------------------------------------------------------------------------------------------ nudges and reminders (in-app only)
create or replace function public.nudge_rehearsal_participants(p_rehearsal uuid, p_memberships uuid[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals; x record; v_n integer := 0; v_me uuid;
begin
  if not private.can_manage_rehearsal(p_rehearsal) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.rehearsals where id = p_rehearsal; v_me := private.my_membership_id(r.organisation_id);
  for x in select p.id pid, p.membership_id mid from public.rehearsal_participants p
           where p.rehearsal_id = p_rehearsal and (p.response_status = 'pending' or p.needs_reconfirmation) and p.membership_id is distinct from v_me
             and (p_memberships is null or p.membership_id = any (p_memberships)) loop
    perform private.notify(r.organisation_id, x.mid, 'rehearsal_nudge', 'Please reply: ' || r.title,
      private.reh_time(r.starts_at, r.timezone) || coalesce(' · ' || r.location_text, '') || '. Your leader is waiting for your answer.', r.id, null, 'nudge:' || x.pid || ':' || current_date);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Run by pg_cron (hourly). One reminder per person per rehearsal, for anyone who has not answered, or must confirm again, within 24 hours of the start.
create or replace function private.send_rehearsal_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare x record; v_n integer := 0;
begin
  for x in select p.id pid, p.membership_id mid, r.id rid, r.organisation_id org, r.title, r.starts_at, r.timezone, r.location_text
           from public.rehearsals r join public.rehearsal_participants p on p.rehearsal_id = r.id
           join public.memberships m on m.id = p.membership_id and m.status = 'active'
           where r.status = 'scheduled' and r.starts_at > now() and r.starts_at <= now() + interval '24 hours' and (p.response_status = 'pending' or p.needs_reconfirmation) loop
    perform private.notify(x.org, x.mid, 'rehearsal_reminder', 'Reminder: ' || x.title,
      'Starts ' || private.reh_time(x.starts_at, x.timezone) || coalesce(' · ' || x.location_text, '') || '. Please reply.', x.rid, null, 'reminder:' || x.pid);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('rehearsal-reminders', '7 * * * *', 'select private.send_rehearsal_reminders()');
  else
    raise notice 'pg_cron not available: schedule private.send_rehearsal_reminders() hourly externally';
  end if;
exception when others then
  raise notice 'pg_cron scheduling skipped: %', sqlerrm;
end $$;

revoke execute on function private.send_rehearsal_reminders(), private.track_reschedule() from public, anon, authenticated;
revoke execute on function public.respond_rehearsal(uuid,text,text,integer), public.director_rehearsal_overview(uuid,integer,integer), public.rehearsal_non_responders(uuid),
  public.director_alerts(uuid,integer), public.team_participation_overview(uuid), public.attendance_corrections(uuid), public.nudge_rehearsal_participants(uuid,uuid[]) from public, anon;
grant execute on function public.respond_rehearsal(uuid,text,text,integer), public.director_rehearsal_overview(uuid,integer,integer), public.rehearsal_non_responders(uuid),
  public.director_alerts(uuid,integer), public.team_participation_overview(uuid), public.attendance_corrections(uuid), public.nudge_rehearsal_participants(uuid,uuid[]) to authenticated;
