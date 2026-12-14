-- M-067: in-app notifications for rehearsals (Phase 1). NEW migration; earlier migrations are not edited.
-- In-app ONLY: no email, SMS, WhatsApp or push. A notification is a stored row that only its recipient can read.
--  * Rows are written by triggers (never by clients), so what a member is told always matches what really happened.
--  * dedupe_key + a unique index guarantee one notification per event per person. Invitations, removals and series are keyed by the participant row,
--    changes/cancellations/restorations by the rehearsal and the moment of the edit, so replaying the same call cannot create a second one.
--  * When a rehearsal's time or venue changes (or it is restored), people who had accepted or answered "maybe" are flagged
--    needs_reconfirmation and told; their old answer is kept until they answer again. A "can't come" is left as it is.
--  * Realtime: each new row is announced on the existing private topic org:{org}:me:{membership}. The row itself is always read from the database.

-- Tenant convention (CAT-07/08): announcements already has UNIQUE (organisation_id, id) from M-065 (announcements_org_id_key); the composite foreign key below uses it.
-- (An earlier draft of this migration added a second, identical constraint; that duplicate was removed before it was applied anywhere.)

alter table public.rehearsal_participants add column needs_reconfirmation boolean not null default false;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  recipient_membership_id uuid not null,
  kind text not null check (kind in ('rehearsal_invited','rehearsal_series','rehearsal_time_changed','rehearsal_venue_changed','rehearsal_changed',
                                      'rehearsal_cancelled','rehearsal_restored','rehearsal_removed','rehearsal_reminder','rehearsal_nudge','announcement')),
  title text not null check (char_length(title) between 1 and 200),
  body text check (body is null or char_length(body) <= 500),
  rehearsal_id uuid,
  announcement_id uuid,
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 200),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (organisation_id, id),
  unique (recipient_membership_id, dedupe_key),
  foreign key (organisation_id, announcement_id) references public.announcements (organisation_id, id) on delete cascade,
  foreign key (organisation_id, recipient_membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, rehearsal_id) references public.rehearsals (organisation_id, id) on delete cascade
);
create index notifications_recipient_idx on public.notifications (organisation_id, recipient_membership_id, created_at desc);
create index notifications_unread_idx on public.notifications (recipient_membership_id, created_at desc) where read_at is null;
create index notifications_rehearsal_idx on public.notifications (organisation_id, rehearsal_id);
create index notifications_announcement_idx on public.notifications (organisation_id, announcement_id);
alter table public.notifications enable row level security;
alter table public.notifications force row level security;
create trigger notifications_forbid_org_change before update on public.notifications for each row execute function private.forbid_org_change();

-- A person reads only their own notifications. There is no insert/update/delete grant: clients cannot write, edit or delete notifications.
grant select on public.notifications to authenticated;
create policy notifications_select on public.notifications for select to authenticated
  using ( organisation_id = any ((select private.my_org_array())::uuid[])
          and recipient_membership_id = (select private.my_membership_id(organisation_id)) );

-- ------------------------------------------------------------------------------------------------ writers (server-side only)
create or replace function private.reh_time(p_at timestamptz, p_tz text) returns text
language sql immutable set search_path = '' as $$ select to_char(p_at at time zone p_tz, 'FMDy DD Mon, HH24:MI') $$;

create or replace function private.notify(p_org uuid, p_to uuid, p_kind text, p_title text, p_body text, p_rehearsal uuid, p_announcement uuid, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  -- One row per (person, event). If the same event is written again in the same transaction the unread row is refreshed, never duplicated.
  insert into public.notifications (organisation_id, recipient_membership_id, kind, title, body, rehearsal_id, announcement_id, dedupe_key)
  values (p_org, p_to, p_kind, left(p_title, 200), left(p_body, 500), p_rehearsal, p_announcement, p_key)
  on conflict (recipient_membership_id, dedupe_key) do update set kind = excluded.kind, title = excluded.title, body = excluded.body where public.notifications.read_at is null
  returning id into v_id;
  if v_id is not null then perform private.broadcast('org:' || p_org || ':me:' || p_to, 'notification', v_id); end if;
end $$;

-- A person added to a rehearsal.
create or replace function private.notify_participant_added() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals;
begin
  if coalesce(current_setting('app.notify_suppress', true), '') = 'on' then return new; end if;          -- repeat_rehearsal sends one summary instead
  select * into r from public.rehearsals where id = new.rehearsal_id;
  if not found or r.status <> 'scheduled' then return new; end if;
  if new.membership_id is not distinct from private.my_membership_id(new.organisation_id) then return new; end if;   -- not for the person doing it
  perform private.notify(new.organisation_id, new.membership_id, 'rehearsal_invited', 'New rehearsal: ' || r.title,
    private.reh_time(r.starts_at, r.timezone) || coalesce(' · ' || r.location_text, ''), r.id, null, 'invited:' || new.id);
  return new;
end $$;
create trigger rehearsal_participants_notify_added after insert on public.rehearsal_participants for each row execute function private.notify_participant_added();

-- A person removed from a rehearsal (not when the whole rehearsal is deleted, and not for a closed rehearsal).
create or replace function private.notify_participant_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals;
begin
  select * into r from public.rehearsals where id = old.rehearsal_id;
  if not found or r.status <> 'scheduled' then return old; end if;
  if old.membership_id is not distinct from private.my_membership_id(old.organisation_id) then return old; end if;
  perform private.notify(old.organisation_id, old.membership_id, 'rehearsal_removed', 'Removed from rehearsal: ' || r.title,
    'You no longer need to attend ' || private.reh_time(r.starts_at, r.timezone) || '.', r.id, null, 'removed:' || old.id);
  return old;
end $$;
create trigger rehearsal_participants_notify_removed after delete on public.rehearsal_participants for each row execute function private.notify_participant_removed();

-- Time or venue changed, cancelled, restored.
create or replace function private.notify_rehearsal_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := private.my_membership_id(new.organisation_id); v_time boolean; v_venue boolean; v_kind text; v_body text; p record;
  v_stamp text := (extract(epoch from clock_timestamp()) * 1000000)::bigint::text;      -- one value per edit: a notification per EVENT per person
begin
  if old.status = 'scheduled' and new.status = 'cancelled' then
    for p in select membership_id from public.rehearsal_participants where rehearsal_id = new.id and membership_id is distinct from v_actor loop
      perform private.notify(new.organisation_id, p.membership_id, 'rehearsal_cancelled', 'Cancelled: ' || new.title,
        'Was ' || private.reh_time(new.starts_at, new.timezone) || '.' || coalesce(' ' || new.cancel_reason, ''), new.id, null, 'cancel:' || new.id || ':' || v_stamp);
    end loop;
  elsif old.status = 'cancelled' and new.status = 'scheduled' then
    update public.rehearsal_participants set needs_reconfirmation = true where rehearsal_id = new.id and response_status in ('accepted', 'tentative');
    for p in select membership_id from public.rehearsal_participants where rehearsal_id = new.id and membership_id is distinct from v_actor loop
      perform private.notify(new.organisation_id, p.membership_id, 'rehearsal_restored', 'Back on: ' || new.title,
        private.reh_time(new.starts_at, new.timezone) || coalesce(' · ' || new.location_text, '') || '. Please confirm again.', new.id, null, 'restore:' || new.id || ':' || v_stamp);
    end loop;
  elsif old.status = 'scheduled' and new.status = 'scheduled' then
    v_time := new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at;
    v_venue := new.location_text is distinct from old.location_text;
    if v_time or v_venue then
      v_kind := case when v_time and v_venue then 'rehearsal_changed' when v_time then 'rehearsal_time_changed' else 'rehearsal_venue_changed' end;
      v_body := case when v_time then 'Now ' || private.reh_time(new.starts_at, new.timezone) || ' (was ' || private.reh_time(old.starts_at, old.timezone) || ').' else '' end
             || case when v_venue then (case when v_time then ' ' else '' end) || 'Venue: ' || coalesce(new.location_text, 'to be announced') || '.' else '' end;
      update public.rehearsal_participants set needs_reconfirmation = true where rehearsal_id = new.id and response_status in ('accepted', 'tentative');
      for p in select membership_id, response_status from public.rehearsal_participants where rehearsal_id = new.id and membership_id is distinct from v_actor loop
        perform private.notify(new.organisation_id, p.membership_id, v_kind, 'Changed: ' || new.title,
          v_body || case when p.response_status in ('accepted', 'tentative') then ' Please confirm you can still come.' else '' end,
          new.id, null, 'change:' || new.id || ':' || v_stamp);
      end loop;
    end if;
  end if;
  return null;
end $$;
create trigger rehearsals_notify_changed after update on public.rehearsals for each row execute function private.notify_rehearsal_changed();

-- Important announcements reach their audience: the members of the space, or every active member for an organisation-wide one. Not the author.
create or replace function private.notify_important_announcement() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  if not new.important or new.archived_at is not null then return null; end if;
  for p in
    select m.id as mid from public.memberships m
    where m.organisation_id = new.organisation_id and m.status = 'active' and m.id is distinct from new.author_membership_id
      and (new.space_id is null or exists (select 1 from public.space_members sm where sm.space_id = new.space_id and sm.membership_id = m.id))
  loop
    perform private.notify(new.organisation_id, p.mid, 'announcement', 'Important: ' || new.title, left(new.body, 200), null, new.id, 'announcement:' || new.id);
  end loop;
  return null;
end $$;
create trigger announcements_notify_important after insert on public.announcements for each row execute function private.notify_important_announcement();

-- ------------------------------------------------------------------------------------------------ a new answer clears the "please confirm again" flag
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
  update public.rehearsal_participants set response_status = p_status, responded_at = now(), needs_reconfirmation = false,
    responded_by_membership_id = case when v_self then null else v_me end where id = p.id;
end $$;

-- ------------------------------------------------------------------------------------------------ repeat: ONE summary per person, not one per week
create or replace function public.repeat_rehearsal(p_rehearsal uuid, p_weeks integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.rehearsals; i integer; v_new uuid; v_first uuid; v_start timestamptz; v_len interval; v_actor uuid; rec record;
begin
  select * into r from public.rehearsals where id = p_rehearsal;
  if not found or not private.reh_perm(r.organisation_id, r.team_id, 'rehearsals.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_weeks is null or p_weeks < 1 or p_weeks > 12 then raise exception 'invalid' using errcode = '22023'; end if;
  v_len := r.ends_at - r.starts_at; v_actor := private.my_membership_id(r.organisation_id);
  perform set_config('app.notify_suppress', 'on', true);
  for i in 1 .. p_weeks loop
    v_start := ((r.starts_at at time zone r.timezone) + make_interval(weeks => i)) at time zone r.timezone;
    insert into public.rehearsals (organisation_id, team_id, service_id, title, starts_at, ends_at, location_text, agenda, objectives)
    values (r.organisation_id, r.team_id, null, r.title, v_start, v_start + v_len, r.location_text, r.agenda, r.objectives) returning id into v_new;
    if v_first is null then v_first := v_new; end if;
    insert into public.rehearsal_songs (organisation_id, rehearsal_id, position, song_id, arrangement_id, focus_notes, planned_minutes)
      select s.organisation_id, v_new, s.position, s.song_id, s.arrangement_id, s.focus_notes, s.planned_minutes from public.rehearsal_songs s where s.rehearsal_id = r.id;
    insert into public.rehearsal_participants (organisation_id, rehearsal_id, membership_id, required)
      select p.organisation_id, v_new, p.membership_id, p.required from public.rehearsal_participants p join public.memberships m on m.id = p.membership_id
      where p.rehearsal_id = r.id and m.status = 'active';
  end loop;
  perform set_config('app.notify_suppress', 'off', true);
  for rec in select membership_id from public.rehearsal_participants where rehearsal_id = v_first and membership_id is distinct from v_actor loop
    perform private.notify(r.organisation_id, rec.membership_id, 'rehearsal_series', 'New weekly rehearsals: ' || r.title,
      p_weeks || ' weekly ' || case when p_weeks = 1 then 'session' else 'sessions' end || ', starting ' || private.reh_time((select starts_at from public.rehearsals where id = v_first), r.timezone) || '.',
      v_first, null, 'series:' || v_first || ':' || rec.membership_id);
  end loop;
  return p_weeks;
end $$;

-- ------------------------------------------------------------------------------------------------ my_rehearsals now says which ones need a fresh answer
drop function public.my_rehearsals(uuid);
create function public.my_rehearsals(p_org uuid)
returns table (rehearsal_id uuid, participant_id uuid, title text, starts_at timestamptz, ends_at timestamptz, timezone text, location_text text, status text, team_name text, response_status text, song_count integer, needs_reconfirmation boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org);
begin
  if v_me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select r.id, p.id, r.title, r.starts_at, r.ends_at, r.timezone, r.location_text, r.status, t.name, p.response_status,
         (select count(*)::integer from public.rehearsal_songs s where s.rehearsal_id = r.id), p.needs_reconfirmation
  from public.rehearsal_participants p join public.rehearsals r on r.id = p.rehearsal_id left join public.teams t on t.id = r.team_id
  where p.organisation_id = p_org and p.membership_id = v_me and r.ends_at >= now() - interval '1 day' order by r.starts_at;
end $$;

-- ------------------------------------------------------------------------------------------------ reading state (the only way a client changes a notification)
create or replace function public.mark_notification_read(p_notification uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  update public.notifications n set read_at = coalesce(n.read_at, now()) where n.id = p_notification and n.recipient_membership_id = private.my_membership_id(n.organisation_id);
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'forbidden' using errcode = '42501'; end if;
end $$;

create or replace function public.mark_all_notifications_read(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org); v_n integer;
begin
  if v_me is null then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.notifications set read_at = now() where organisation_id = p_org and recipient_membership_id = v_me and read_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke execute on function public.my_rehearsals(uuid), public.mark_notification_read(uuid), public.mark_all_notifications_read(uuid), public.rsvp_rehearsal(uuid,text), public.repeat_rehearsal(uuid,integer) from public, anon;
grant execute on function public.my_rehearsals(uuid), public.mark_notification_read(uuid), public.mark_all_notifications_read(uuid), public.rsvp_rehearsal(uuid,text), public.repeat_rehearsal(uuid,integer) to authenticated;
