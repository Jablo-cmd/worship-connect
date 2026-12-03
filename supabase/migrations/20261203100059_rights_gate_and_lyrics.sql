-- M-059: the copyright acceptance step, then lyrics (D-016, D-040, D-055).
--
-- The rule: a church may store song lyrics only after (1) the person responsible for music rights has read and accepted the church's
-- music-rights policy (recorded, with its version), and (2) the song's rights record says on what basis the church may use it, and
-- (3) that person has switched lyrics storage on FOR THAT SONG. Fellowship Divine does not verify rights; it records the church's attestation.
--   * Switching storage off hides the lyrics from everyone except rights managers at once; they can purge them (a takedown).
--   * Lyrics live in their own table and are read LIVE, never copied into published service snapshots, so a takedown reaches every view.
--   * Each lyric belongs to an arrangement section. A service section remembers which arrangement section it was copied from
--     (source_section_id), so a service shows exactly the sections the plan uses, in the plan's order and repeats.
--   * Attribution is mandatory wherever lyrics are shown: the copyright holder, year, publisher and licence reference come with every row.
-- Not in this slice: chord charts and audio (their flags can be set but no content type uses them yet), per-church licence numbers, takedown requests from rights holders.
set lock_timeout = '10s';
set statement_timeout = '60s';

-- ------------------------------------------------------------------ service sections remember their source
alter table public.service_song_sections add column source_section_id uuid;
alter table public.service_song_sections
  add foreign key (organisation_id, source_section_id) references public.arrangement_sections (organisation_id, id) on delete set null (source_section_id);
create index service_sections_source_idx on public.service_song_sections (organisation_id, source_section_id);
-- Existing rows: best-effort link by arrangement, position and type. (The touch trigger is paused so this does not mark every service as changed.)
alter table public.service_song_sections disable trigger service_sections_touch;
update public.service_song_sections x set source_section_id = a.id
  from public.service_songs ss join public.arrangement_sections a on a.arrangement_id = ss.arrangement_id
 where x.service_song_id = ss.id and a.position = x.position and a.section_type = x.section_type and x.source_section_id is null;
alter table public.service_song_sections enable trigger service_sections_touch;


-- ------------------------------------------------------------------ the policy and the gate
create or replace function private.music_rights_policy_version() returns text
language sql immutable set search_path = '' as $$ select 'v1'::text $$;     -- bump with the text in src/lib/rights.ts to require everyone to accept again

create or replace function private.has_accepted_music_rights(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.policy_acceptances pa
                 where pa.organisation_id = p_org and pa.membership_id = private.my_membership_id(p_org)
                   and pa.policy_key = 'music_rights' and pa.policy_version = private.music_rights_policy_version()) $$;

create or replace function public.accept_music_rights_policy(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org);
begin
  if v_me is null or not private.has_perm(p_org, 'music.rights.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.policy_acceptances (organisation_id, membership_id, policy_key, policy_version)
  values (p_org, v_me, 'music_rights', private.music_rights_policy_version()) on conflict (membership_id, policy_key, policy_version) do nothing;
  perform private.write_audit(p_org, 'music.rights_policy_accepted', 'policy', null, jsonb_build_object('version', private.music_rights_policy_version()), 'security');
end $$;

-- Switching storage ON needs: the acceptance, a recorded rights basis, and a licence reference where the basis is a licence or a permission.
create or replace function public.set_song_storage(p_song uuid, p_lyrics boolean, p_chart boolean default null, p_audio boolean default null) returns void
language plpgsql security definer set search_path = '' as $$
declare so public.songs; r public.song_rights; v_on boolean;
begin
  select * into so from public.songs where id = p_song;
  if not found or not private.has_perm(so.organisation_id, 'music.rights.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.song_rights where song_id = p_song for update;
  v_on := coalesce(p_lyrics, false) or coalesce(p_chart, false) or coalesce(p_audio, false);
  if v_on then
    if not private.has_accepted_music_rights(so.organisation_id) then raise exception 'policy_not_accepted' using errcode = '42501'; end if;
    if r.rights_basis = 'unknown' then raise exception 'rights_basis_required' using errcode = '23514'; end if;
    if r.rights_basis in ('licensed_ccli','licensed_other','permission_granted') and nullif(btrim(coalesce(r.licence_reference, '')), '') is null then
      raise exception 'licence_reference_required' using errcode = '23514';
    end if;
  end if;
  update public.song_rights set allow_lyrics_storage = coalesce(p_lyrics, allow_lyrics_storage), allow_chart_storage = coalesce(p_chart, allow_chart_storage),
         allow_audio_storage = coalesce(p_audio, allow_audio_storage) where song_id = p_song;
  perform private.write_audit(so.organisation_id, 'music.storage_changed', 'song', p_song,
    jsonb_build_object('lyrics', p_lyrics, 'chart', p_chart, 'audio', p_audio, 'basis', r.rights_basis), 'security');
end $$;

-- Taking a rights basis away switches storage off by itself (the church can no longer say on what basis it holds the content).
create or replace function private.gate_storage_flags() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.rights_basis = 'unknown'
     or (new.rights_basis in ('licensed_ccli','licensed_other','permission_granted') and nullif(btrim(coalesce(new.licence_reference, '')), '') is null) then
    new.allow_lyrics_storage := false; new.allow_chart_storage := false; new.allow_audio_storage := false;
  end if;
  return new;
end $$;
create trigger song_rights_gate_flags before update on public.song_rights for each row execute function private.gate_storage_flags();

-- ------------------------------------------------------------------ lyrics
create table public.arrangement_section_lyrics (
  section_id uuid primary key,
  organisation_id uuid not null,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  updated_by_membership_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organisation_id, section_id) references public.arrangement_sections (organisation_id, id) on delete cascade,
  foreign key (organisation_id, updated_by_membership_id) references public.memberships (organisation_id, id)
);
create index arrangement_section_lyrics_updater_idx on public.arrangement_section_lyrics (organisation_id, updated_by_membership_id);
alter table public.arrangement_section_lyrics enable row level security;
alter table public.arrangement_section_lyrics force row level security;
create trigger arrangement_section_lyrics_set_updated_at before update on public.arrangement_section_lyrics for each row execute function private.set_updated_at();
create trigger arrangement_section_lyrics_forbid_org_change before update on public.arrangement_section_lyrics for each row execute function private.forbid_org_change();

create or replace function private.lyrics_allowed_for_section(p_section uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.arrangement_sections s join public.song_arrangements a on a.id = s.arrangement_id
                 join public.song_rights r on r.song_id = a.song_id where s.id = p_section and r.allow_lyrics_storage) $$;

create or replace function private.can_read_section_lyrics(p_org uuid, p_section uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_perm(p_org, 'music.rights.manage')
      or ( private.has_perm(p_org, 'music.view') and private.lyrics_allowed_for_section(p_section)
           and exists (select 1 from public.arrangement_sections s join public.song_arrangements a on a.id = s.arrangement_id
                       where s.id = p_section and (a.status <> 'draft' or private.has_perm(p_org, 'music.manage'))) ) $$;
grant execute on function private.lyrics_allowed_for_section(uuid), private.can_read_section_lyrics(uuid,uuid) to authenticated, service_role;

grant select on public.arrangement_section_lyrics to authenticated;            -- writes only through save_section_lyrics()
create policy arrangement_section_lyrics_select on public.arrangement_section_lyrics for select to authenticated
  using (organisation_id = any ((select private.my_org_array())::uuid[]) and private.can_read_section_lyrics(organisation_id, section_id));

create or replace function public.save_section_lyrics(p_section uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.arrangement_sections; v_me uuid;
begin
  select * into s from public.arrangement_sections where id = p_section for update;
  if not found or not private.has_perm(s.organisation_id, 'music.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  v_me := private.my_membership_id(s.organisation_id);
  if nullif(btrim(coalesce(p_body, '')), '') is null then                              -- clearing is always allowed
    delete from public.arrangement_section_lyrics where section_id = p_section;
  else
    if not private.lyrics_allowed_for_section(p_section) then raise exception 'storage_not_allowed' using errcode = '42501'; end if;
    if char_length(p_body) > 4000 then raise exception 'too_long' using errcode = '23514'; end if;
    insert into public.arrangement_section_lyrics (section_id, organisation_id, body, updated_by_membership_id)
    values (p_section, s.organisation_id, btrim(p_body), v_me)
    on conflict (section_id) do update set body = excluded.body, updated_by_membership_id = excluded.updated_by_membership_id;
  end if;
  update public.song_arrangements set version = version + 1 where id = s.arrangement_id;
end $$;

-- A takedown: remove every stored lyric of a song (the rights holder asked, or the church lost its basis).
create or replace function public.purge_song_lyrics(p_song uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare so public.songs; v_n integer;
begin
  select * into so from public.songs where id = p_song;
  if not found or not private.has_perm(so.organisation_id, 'music.rights.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.arrangement_section_lyrics l using public.arrangement_sections s, public.song_arrangements a
   where l.section_id = s.id and a.id = s.arrangement_id and a.song_id = p_song;
  get diagnostics v_n = row_count;
  perform private.write_audit(so.organisation_id, 'music.lyrics_purged', 'song', p_song, jsonb_build_object('sections', v_n), 'security');
  return v_n;
end $$;

create or replace function public.my_music_rights(p_org uuid)
returns table (policy_version text, accepted boolean, can_manage_rights boolean, can_manage_music boolean)
language sql stable security definer set search_path = '' as $$
  select private.music_rights_policy_version(), private.has_accepted_music_rights(p_org), private.has_perm(p_org, 'music.rights.manage'), private.has_perm(p_org, 'music.manage') $$;

-- ------------------------------------------------------------------ reading lyrics where they are used
-- Same columns for services and rehearsals. Rows exist only where the song's rights flag allows storage, and always carry the attribution.
create or replace function public.service_lyrics(p_service uuid)
returns table (item_position integer, song_id uuid, song_title text, section_position integer, label text, section_type text, repeat_count smallint, body text,
               copyright_holder text, copyright_year smallint, publisher text, licence_reference text, attribution_text text)
language plpgsql stable security definer set search_path = '' as $$
declare s public.services;
begin
  select * into s from public.services where id = p_service;
  if not found or not private.has_perm(s.organisation_id, 'music.view') then raise exception 'forbidden' using errcode = '42501'; end if;
  if private.has_perm(s.organisation_id, 'services.view_drafts', s.campus_id) then
    return query
    select i.position, ss.song_id, so.title, x.position, x.label, x.section_type, x.repeat_count, l.body,
           r.copyright_holder, r.copyright_year, r.publisher, r.licence_reference, r.attribution_text
    from public.service_programme_items i
    join public.service_songs ss on ss.programme_item_id = i.id
    join public.songs so on so.id = ss.song_id
    join public.service_song_sections x on x.service_song_id = ss.id
    join public.arrangement_section_lyrics l on l.section_id = x.source_section_id
    join public.arrangement_sections sec on sec.id = x.source_section_id
    join public.song_arrangements ar on ar.id = sec.arrangement_id
    join public.song_rights r on r.song_id = ss.song_id and r.allow_lyrics_storage
    where i.service_id = p_service and (ar.status <> 'draft' or private.has_perm(s.organisation_id, 'music.manage'))
    order by i.position, x.position;
  else
    if s.last_published_revision = 0 or not private.has_perm(s.organisation_id, 'services.view', s.campus_id) then raise exception 'forbidden' using errcode = '42501'; end if;
    return query
    select (it.value ->> 'position')::integer, (it.value -> 'song' ->> 'song_id')::uuid, it.value -> 'song' ->> 'song_title', sc.ord::integer,
           sc.value ->> 'label', sc.value ->> 'section_type', (sc.value ->> 'repeat_count')::smallint, l.body,
           r.copyright_holder, r.copyright_year, r.publisher, r.licence_reference, r.attribution_text
    from public.service_revisions rev
    cross join lateral jsonb_array_elements(rev.snapshot -> 'items') as it(value)
    cross join lateral jsonb_array_elements(it.value -> 'song' -> 'sections') with ordinality as sc(value, ord)
    join public.arrangement_section_lyrics l on l.section_id = nullif(sc.value ->> 'source_section_id', '')::uuid
    join public.song_rights r on r.song_id = (it.value -> 'song' ->> 'song_id')::uuid and r.allow_lyrics_storage
    where rev.service_id = p_service and rev.revision_number = s.last_published_revision
    order by (it.value ->> 'position')::integer, sc.ord;
  end if;
end $$;

create or replace function public.rehearsal_lyrics(p_rehearsal uuid)
returns table (item_position integer, song_id uuid, song_title text, section_position integer, label text, section_type text, repeat_count smallint, body text,
               copyright_holder text, copyright_year smallint, publisher text, licence_reference text, attribution_text text)
language plpgsql stable security definer set search_path = '' as $$
declare rh public.rehearsals;
begin
  select * into rh from public.rehearsals where id = p_rehearsal;
  if not found or not private.has_perm(rh.organisation_id, 'music.view') or not private.can_see_rehearsal(p_rehearsal) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select rs.position, rs.song_id, so.title, sec.position, sec.label, sec.section_type, sec.repeat_count, l.body,
         r.copyright_holder, r.copyright_year, r.publisher, r.licence_reference, r.attribution_text
  from public.rehearsal_songs rs
  join public.songs so on so.id = rs.song_id
  join public.song_arrangements ar on ar.id = coalesce(rs.arrangement_id, (select d.id from public.song_arrangements d where d.song_id = rs.song_id and d.is_default and d.status <> 'archived'))
  join public.arrangement_sections sec on sec.arrangement_id = ar.id
  join public.arrangement_section_lyrics l on l.section_id = sec.id
  join public.song_rights r on r.song_id = rs.song_id and r.allow_lyrics_storage
  where rs.rehearsal_id = p_rehearsal and (ar.status <> 'draft' or private.has_perm(rh.organisation_id, 'music.manage'))
  order by rs.position, sec.position;
end $$;

revoke execute on function public.accept_music_rights_policy(uuid), public.set_song_storage(uuid,boolean,boolean,boolean), public.save_section_lyrics(uuid,text),
  public.purge_song_lyrics(uuid), public.my_music_rights(uuid), public.service_lyrics(uuid), public.rehearsal_lyrics(uuid) from public, anon;
grant execute on function public.accept_music_rights_policy(uuid), public.set_song_storage(uuid,boolean,boolean,boolean), public.save_section_lyrics(uuid,text),
  public.purge_song_lyrics(uuid), public.my_music_rights(uuid), public.service_lyrics(uuid), public.rehearsal_lyrics(uuid) to authenticated;

-- ------------------------------------------------------------------ earlier functions, replaced so sections remember their source

create or replace function public.add_song_to_service(p_service uuid, p_song uuid, p_arrangement uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.services; so public.songs; ar public.song_arrangements; v_item uuid; v_ss uuid;
begin
  if not private.can_edit_service(p_service) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into s from public.services where id = p_service for update;
  select * into so from public.songs where id = p_song and organisation_id = s.organisation_id and status <> 'archived';
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_arrangement is not null then
    select * into ar from public.song_arrangements a where a.id = p_arrangement and a.song_id = so.id and a.status <> 'archived';
    if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  else
    select * into ar from public.song_arrangements a where a.song_id = so.id and a.is_default and a.status <> 'archived';
  end if;
  if ar.id is not null and ar.status = 'draft' and not private.has_perm(s.organisation_id, 'music.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.service_programme_items (organisation_id, service_id, position, item_type, title, planned_duration_seconds)
  values (s.organisation_id, p_service, coalesce((select max(i.position) from public.service_programme_items i where i.service_id = p_service), 0) + 1, 'song', so.title, ar.duration_seconds)
  returning id into v_item;
  insert into public.service_songs (organisation_id, service_id, programme_item_id, song_id, arrangement_id, performance_key, bpm, time_signature, capo)
  values (s.organisation_id, p_service, v_item, so.id, ar.id, coalesce(ar.key, so.default_key), coalesce(ar.bpm, so.default_bpm), coalesce(ar.time_signature, so.default_time_signature), ar.capo)
  returning id into v_ss;
  if ar.id is not null then
    insert into public.service_song_sections (organisation_id, service_id, service_song_id, position, section_type, label, repeat_count, notes, source_section_id)
    select s.organisation_id, p_service, v_ss, x.position, x.section_type, x.label, x.repeat_count, x.notes, x.id from public.arrangement_sections x where x.arrangement_id = ar.id;
  end if;
  return v_item;
end $$;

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
      insert into public.service_song_sections (organisation_id, service_id, service_song_id, position, section_type, label, repeat_count, notes, source_section_id)
      select x.organisation_id, v_new, v_ss, x.position, x.section_type, x.label, x.repeat_count, x.notes, x.source_section_id
      from public.service_song_sections x join public.service_songs old_ss on old_ss.id = x.service_song_id where old_ss.programme_item_id = r.id;
    end if;
    v_ss := null;
  end loop;
  insert into public.service_assignments (organisation_id, service_id, position_id, slot_number, team_id, vocal_part)
  select a.organisation_id, v_new, a.position_id, a.slot_number, a.team_id, a.vocal_part
  from public.service_assignments a where a.service_id = p_service and exists (select 1 from public.positions p where p.id = a.position_id and p.archived_at is null);
  return v_new;
end $$;

create or replace function private.service_snapshot(p_service uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'title', s.title, 'description', s.description, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'timezone', s.timezone, 'status', s.status,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'position', i.position, 'item_type', i.item_type, 'title', i.title, 'instructions', i.instructions,
        'planned_duration_seconds', i.planned_duration_seconds, 'scripture_reference', i.scripture_reference,
        'leader_name', (select m.display_name from public.memberships m where m.id = i.leader_membership_id),
        'song', (select jsonb_build_object(
            'song_id', ss.song_id, 'song_title', so.title, 'artist', so.original_artist, 'arrangement_name', ar.name,
            'key', ss.performance_key, 'bpm', ss.bpm, 'time_signature', ss.time_signature, 'capo', ss.capo, 'notes', ss.notes,
            'lead_name', (select m.display_name from public.memberships m where m.id = ss.lead_membership_id),
            'sections', coalesce((select jsonb_agg(jsonb_build_object('section_type', x.section_type, 'label', x.label, 'repeat_count', x.repeat_count, 'notes', x.notes, 'source_section_id', x.source_section_id) order by x.position)
                                  from public.service_song_sections x where x.service_song_id = ss.id), '[]'::jsonb))
          from public.service_songs ss join public.songs so on so.id = ss.song_id left join public.song_arrangements ar on ar.id = ss.arrangement_id
          where ss.programme_item_id = i.id)
      ) order by i.position) from public.service_programme_items i where i.service_id = s.id), '[]'::jsonb))
  from public.services s where s.id = p_service $$;
