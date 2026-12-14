-- M-063: attendance consistency scores for team registers (D-057).
--
-- The register itself already exists (record_attendance / mark_all_present, M-058). This adds the SCORE a leader reads from it.
-- Scoring rule (shown to everyone in the app, so nobody is surprised):
--   present = 100 points, late = 60, absent = 0. Excused rehearsals and rehearsals whose register was never marked are NOT counted
--   for or against anyone (excused is never held against a person; an unmarked register is the leader's gap, not the member's).
--   score = round(points / counted rehearsals), blank until at least one rehearsal is counted.
--   band: consistent >= 85, steady 70-84, irregular 50-69, at_risk < 50, and 'new' while fewer than 3 rehearsals are counted.
--   streak = how many of the most recent COUNTED rehearsals in a row the person attended (present or late).
--   recent = status of the 5 most recent rehearsals, newest first ('none' = register not marked).
-- Who may see what is unchanged: a person always sees their own score; others' scores need attendance.view for that team.
set lock_timeout = '10s';
set statement_timeout = '60s';

create or replace function private.attendance_scores(p_org uuid, p_team uuid, p_since date, p_member uuid)
returns table (membership_id uuid, display_name text, rehearsals integer, counted integer, present integer, late integer, absent integer,
               excused integer, not_recorded integer, score integer, band text, streak integer, recent text[])
language sql stable security definer set search_path = '' as $$
  with rows as (
    select m.id as mid, m.display_name as dn, r.starts_at, a.status as st,
           row_number() over (partition by m.id order by r.starts_at desc) as rn
    from public.rehearsals r
    join public.rehearsal_participants p on p.rehearsal_id = r.id
    join public.memberships m on m.id = p.membership_id and m.status = 'active'
    left join public.attendance_records a on a.rehearsal_id = r.id and a.membership_id = p.membership_id
    where r.organisation_id = p_org and r.status <> 'cancelled' and r.starts_at >= p_since and r.starts_at < now()
      and (p_team is null or r.team_id = p_team) and (p_member is null or m.id = p_member)
  ), counted as (
    select mid, st, row_number() over (partition by mid order by starts_at desc) as rn2 from rows where st in ('present','late','absent')
  ), streaks as (
    select mid, coalesce(min(rn2) filter (where st = 'absent') - 1, count(*))::integer as streak from counted group by mid
  ), agg as (
    select mid, dn,
           count(*)::integer as n,
           (count(*) filter (where st in ('present','late','absent')))::integer as c,
           (count(*) filter (where st = 'present'))::integer as pr,
           (count(*) filter (where st = 'late'))::integer as la,
           (count(*) filter (where st = 'absent'))::integer as ab,
           (count(*) filter (where st = 'excused'))::integer as ex,
           (count(*) filter (where st is null))::integer as nr,
           (array_agg(coalesce(st, 'none') order by starts_at desc) filter (where rn <= 5)) as rec
    from rows group by mid, dn
  )
  select g.mid, g.dn, g.n, g.c, g.pr, g.la, g.ab, g.ex, g.nr,
         case when g.c > 0 then round((100.0 * g.pr + 60.0 * g.la) / g.c)::integer end,
         case when g.c < 3 then 'new'
              when (100.0 * g.pr + 60.0 * g.la) / g.c >= 85 then 'consistent'
              when (100.0 * g.pr + 60.0 * g.la) / g.c >= 70 then 'steady'
              when (100.0 * g.pr + 60.0 * g.la) / g.c >= 50 then 'irregular'
              else 'at_risk' end,
         coalesce(s.streak, 0), coalesce(g.rec, '{}'::text[])
  from agg g left join streaks s on s.mid = g.mid
  order by case when g.c > 0 then (100.0 * g.pr + 60.0 * g.la) / g.c end desc nulls last, g.dn $$;

-- Leaders: a team (or, with p_team NULL, the whole organisation for holders of the organisation-wide permission).
create or replace function public.team_attendance_scores(p_org uuid, p_team uuid default null, p_since date default (current_date - 90))
returns table (membership_id uuid, display_name text, rehearsals integer, counted integer, present integer, late integer, absent integer,
               excused integer, not_recorded integer, score integer, band text, streak integer, recent text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_member(p_org) or not private.reh_perm(p_org, p_team, 'attendance.view') then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select * from private.attendance_scores(p_org, p_team, p_since, null);
end $$;

-- Everyone: my own score across the teams I rehearse with.
create or replace function public.my_attendance(p_org uuid, p_since date default (current_date - 90))
returns table (membership_id uuid, display_name text, rehearsals integer, counted integer, present integer, late integer, absent integer,
               excused integer, not_recorded integer, score integer, band text, streak integer, recent text[])
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org);
begin
  if v_me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select * from private.attendance_scores(p_org, null, p_since, v_me);
end $$;

-- Past rehearsals of a team with how much of the register is filled in, newest first (leaders who may record).
create or replace function public.register_overview(p_org uuid, p_team uuid, p_days integer default 30)
returns table (rehearsal_id uuid, title text, starts_at timestamptz, timezone text, status text, participants integer, marked integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_team is null or not private.is_member(p_org) or not private.reh_perm(p_org, p_team, 'attendance.record') then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select r.id, r.title, r.starts_at, r.timezone, r.status,
         (select count(*)::integer from public.rehearsal_participants p where p.rehearsal_id = r.id),
         (select count(*)::integer from public.attendance_records a where a.rehearsal_id = r.id)
  from public.rehearsals r
  where r.organisation_id = p_org and r.team_id = p_team and r.status <> 'cancelled'
    and r.starts_at <= now() + interval '1 hour' and r.starts_at >= now() - make_interval(days => greatest(1, least(p_days, 365)))
  order by r.starts_at desc;
end $$;

revoke execute on function private.attendance_scores(uuid,uuid,date,uuid) from public, anon, authenticated;
revoke execute on function public.team_attendance_scores(uuid,uuid,date), public.my_attendance(uuid,date), public.register_overview(uuid,uuid,integer) from public, anon;
grant execute on function public.team_attendance_scores(uuid,uuid,date), public.my_attendance(uuid,date), public.register_overview(uuid,uuid,integer) to authenticated;
