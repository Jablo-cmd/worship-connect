-- M-061: department codes on member numbers (D-054) and the musicians of each song in a service.
--  * departments.code (1-3 capital letters): a person's number is shown as CODE + oracle number, e.g. M54992 for Music, US54992 for Ushers.
--    The stored oracle number never changes (M-050); only the displayed prefix follows the person's department.
--  * service_song_musicians: who plays or sings a song in a service, and on which position (instrument or voice).
set lock_timeout = '10s';
set statement_timeout = '60s';

alter table public.departments add column code text check (code is null or code ~ '^[A-Z]{1,3}$');
update public.departments set code = case space when 'music' then 'M' when 'finance' then 'FN' when 'operations' then 'OP' when 'media' then 'MD' when 'pastoral' then 'PC' else null end where code is null;
create or replace function private.default_department_code() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.code is null then
    new.code := case new.space when 'music' then 'M' when 'finance' then 'FN' when 'operations' then 'OP' when 'media' then 'MD' when 'pastoral' then 'PC' else null end;
  end if;
  return new;
end $$;
create trigger departments_default_code before insert on public.departments for each row execute function private.default_department_code();

-- The number as people read it. Same visibility as member_numbers (yourself, and leaders who may see contact details), but the
-- department is looked up with definer rights so every viewer sees the same string for the same person.
create or replace function public.member_display_numbers(p_org uuid)
returns table (membership_id uuid, display_number text, department_name text)
language sql stable security definer set search_path = '' as $$
  select n.membership_id, coalesce(d.code, '') || n.oracle_number, d.name
  from public.member_numbers n
  left join lateral (
    select dep.code, dep.name
    from public.team_memberships tm
    join public.teams t on t.id = tm.team_id and t.archived_at is null
    join public.departments dep on dep.id = t.department_id and dep.archived_at is null and dep.code is not null
    where tm.membership_id = n.membership_id and tm.status = 'active'
    order by tm.joined_on, tm.created_at, dep.name limit 1) d on true
  where n.organisation_id = p_org
    and p_org = any ((select private.my_org_array())::uuid[])
    and (n.membership_id = private.my_membership_id(p_org) or private.has_perm_over_member(p_org, 'members.view_contact', n.membership_id)) $$;
revoke execute on function public.member_display_numbers(uuid) from public, anon;
grant execute on function public.member_display_numbers(uuid) to authenticated;

-- ---------------------------------------------------------------- musicians of a song in a service
create table public.service_song_musicians (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  service_id uuid not null,
  service_song_id uuid not null,
  membership_id uuid not null,
  position_id uuid not null,
  created_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (service_song_id, membership_id, position_id),
  foreign key (organisation_id, service_id, service_song_id) references public.service_songs (organisation_id, service_id, id) on delete cascade,
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, position_id) references public.positions (organisation_id, id)
);
create index service_song_musicians_service_idx on public.service_song_musicians (organisation_id, service_id, service_song_id);
create index service_song_musicians_member_idx on public.service_song_musicians (organisation_id, membership_id);
create index service_song_musicians_position_idx on public.service_song_musicians (organisation_id, position_id);
alter table public.service_song_musicians enable row level security;
alter table public.service_song_musicians force row level security;
create trigger service_song_musicians_forbid_org_change before update on public.service_song_musicians for each row execute function private.forbid_org_change();
create trigger service_song_musicians_touch after insert or update or delete on public.service_song_musicians for each row execute function private.touch_service();

grant select, insert (organisation_id, service_id, service_song_id, membership_id, position_id), delete on public.service_song_musicians to authenticated;
create policy service_song_musicians_select on public.service_song_musicians for select to authenticated using (private.can_read_service_working(service_id));
create policy service_song_musicians_insert on public.service_song_musicians for insert to authenticated with check (private.can_edit_service(service_id));
create policy service_song_musicians_delete on public.service_song_musicians for delete to authenticated using (private.can_edit_service(service_id));
