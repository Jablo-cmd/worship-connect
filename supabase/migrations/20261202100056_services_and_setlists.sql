-- M-056: services and setlists (DATABASE_SCHEMA.md section G, first slice; D-049).
-- Slice contents: services, ordered programme items, songs chosen for a service (with the arrangement's sections COPIED, never
-- referenced), immutable published revisions with a plain-language change list, publish / cancel / restore / complete, duplicate.
-- Not in this slice: assignments and responses, service types/templates/recurrence, notes, notifications.
--
-- The rule that shapes everything: leaders edit a WORKING COPY; members read only the LAST PUBLISHED REVISION (a snapshot). So a
-- half-finished edit is never seen by members, and the catalogue changing later never rewrites a published plan.
--   * Working-copy tables are readable only with services.view_drafts and editable only with services.edit.
--   * service_revisions is written only by publish_service()/cancel_service(); members may read just the LATEST revision of each service.
set lock_timeout = '10s';
set statement_timeout = '60s';

create table public.services (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id),
  campus_id uuid,                                        -- NULL = organisation-wide
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text check (description is null or char_length(description) <= 2000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null,                                -- IANA zone of the church; filled from the organisation on insert
  status text not null default 'draft' check (status in ('draft','published','completed','cancelled')),
  published_at timestamptz,
  published_by_membership_id uuid,
  last_published_revision integer not null default 0,
  has_unpublished_changes boolean not null default false,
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
  foreign key (organisation_id, campus_id) references public.campuses (organisation_id, id),
  foreign key (organisation_id, created_by_membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, published_by_membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, cancelled_by_membership_id) references public.memberships (organisation_id, id)
);
create index services_org_start_idx on public.services (organisation_id, starts_at);
create index services_campus_idx on public.services (organisation_id, campus_id, starts_at);
create index services_created_by_idx on public.services (organisation_id, created_by_membership_id);
create index services_published_by_idx on public.services (organisation_id, published_by_membership_id);
create index services_cancelled_by_idx on public.services (organisation_id, cancelled_by_membership_id);
alter table public.services enable row level security;
alter table public.services force row level security;
create trigger services_set_updated_at before update on public.services for each row execute function private.set_updated_at();
create trigger services_forbid_org_change before update on public.services for each row execute function private.forbid_org_change();

create or replace function private.stamp_service() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by_membership_id := private.my_membership_id(new.organisation_id);
    new.timezone := coalesce(nullif(new.timezone, ''), (select o.timezone from public.organisations o where o.id = new.organisation_id));
  else
    -- Editing what members will see makes the working copy differ from the published revision.
    if new.last_published_revision > 0 and (new.title, new.description, new.starts_at, new.ends_at, new.campus_id)
         is distinct from (old.title, old.description, old.starts_at, old.ends_at, old.campus_id) then
      new.has_unpublished_changes := true;
    end if;
    if new.status is distinct from old.status and not ((old.status, new.status) in
         (('draft','published'), ('published','completed'), ('draft','cancelled'), ('published','cancelled'), ('cancelled','draft'))) then
      raise exception 'invalid status change' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger services_stamp before insert or update on public.services for each row execute function private.stamp_service();

create table public.service_programme_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  service_id uuid not null,
  position integer not null check (position >= 1),
  item_type text not null check (item_type in ('song','prayer','scripture','announcement','offering','sermon','communion','video','transition','other')),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  instructions text check (instructions is null or char_length(instructions) <= 1000),
  planned_duration_seconds integer check (planned_duration_seconds is null or planned_duration_seconds between 0 and 14400),
  leader_membership_id uuid,
  scripture_reference text check (scripture_reference is null or char_length(scripture_reference) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (organisation_id, service_id, id),
  constraint service_items_pos_uq unique (service_id, position) deferrable initially deferred,
  foreign key (organisation_id, service_id) references public.services (organisation_id, id) on delete cascade,
  foreign key (organisation_id, leader_membership_id) references public.memberships (organisation_id, id)
);
create index service_items_leader_idx on public.service_programme_items (organisation_id, leader_membership_id);
create index service_items_service_idx on public.service_programme_items (organisation_id, service_id, position);
alter table public.service_programme_items enable row level security;
alter table public.service_programme_items force row level security;
create trigger service_items_set_updated_at before update on public.service_programme_items for each row execute function private.set_updated_at();
create trigger service_items_forbid_org_change before update on public.service_programme_items for each row execute function private.forbid_org_change();

-- A song chosen for a programme item. It never rewrites the library: key, tempo and structure here are this service's own.
create table public.service_songs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  service_id uuid not null,
  programme_item_id uuid not null unique,
  song_id uuid not null,
  arrangement_id uuid,
  performance_key text check (performance_key is null or performance_key ~ '^[A-G](#|b)?m?$'),
  bpm smallint check (bpm is null or bpm between 20 and 400),
  time_signature text check (time_signature is null or time_signature ~ '^[1-9][0-9]?/(1|2|4|8|16)$'),
  capo smallint check (capo is null or capo between 0 and 12),
  lead_membership_id uuid,
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (organisation_id, service_id, id),
  foreign key (organisation_id, service_id, programme_item_id) references public.service_programme_items (organisation_id, service_id, id) on delete cascade,
  foreign key (organisation_id, song_id) references public.songs (organisation_id, id),                      -- a song used in a service cannot be deleted
  foreign key (organisation_id, arrangement_id) references public.song_arrangements (organisation_id, id) on delete set null (arrangement_id),
  foreign key (organisation_id, lead_membership_id) references public.memberships (organisation_id, id)
);
create index service_songs_song_idx on public.service_songs (organisation_id, song_id);
create index service_songs_arrangement_idx on public.service_songs (organisation_id, arrangement_id);
create index service_songs_lead_idx on public.service_songs (organisation_id, lead_membership_id);
create index service_songs_service_idx on public.service_songs (organisation_id, service_id, programme_item_id);
alter table public.service_songs enable row level security;
alter table public.service_songs force row level security;
create trigger service_songs_set_updated_at before update on public.service_songs for each row execute function private.set_updated_at();
create trigger service_songs_forbid_org_change before update on public.service_songs for each row execute function private.forbid_org_change();

-- The service's own copy of the arrangement's sections, taken when the song is added.
create table public.service_song_sections (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  service_id uuid not null,
  service_song_id uuid not null,
  position integer not null check (position >= 1),
  section_type text not null check (section_type in ('intro','verse','pre_chorus','chorus','bridge','instrumental','interlude','vamp','tag','turnaround','outro','ending','other')),
  label text check (label is null or char_length(label) <= 100),
  repeat_count smallint not null default 1 check (repeat_count between 1 and 32),
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  constraint service_sections_pos_uq unique (service_song_id, position) deferrable initially deferred,
  foreign key (organisation_id, service_id, service_song_id) references public.service_songs (organisation_id, service_id, id) on delete cascade
);
create index service_sections_service_idx on public.service_song_sections (organisation_id, service_id, service_song_id);
alter table public.service_song_sections enable row level security;
alter table public.service_song_sections force row level security;
create trigger service_sections_set_updated_at before update on public.service_song_sections for each row execute function private.set_updated_at();
create trigger service_sections_forbid_org_change before update on public.service_song_sections for each row execute function private.forbid_org_change();

-- Immutable plan history. Created only by publish_service() / cancel_service().
create table public.service_revisions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  service_id uuid not null,
  revision_number integer not null check (revision_number >= 1),
  kind text not null check (kind in ('published','amended','cancelled')),
  summary text check (summary is null or char_length(summary) <= 500),
  is_material boolean not null default false,                       -- will drive member notification when notifications exist
  change_summary jsonb not null default '[]'::jsonb,                -- plain-language list of what changed since the previous revision
  snapshot jsonb not null,                                          -- the complete plan as members see it
  snapshot_schema_version smallint not null default 1,
  title text not null,                                              -- copies of header fields, for listing without opening the snapshot
  starts_at timestamptz not null,
  campus_id uuid,
  created_by_membership_id uuid,
  created_at timestamptz not null default now(),
  unique (organisation_id, id),
  unique (service_id, revision_number),
  foreign key (organisation_id, service_id) references public.services (organisation_id, id),
  foreign key (organisation_id, campus_id) references public.campuses (organisation_id, id),
  foreign key (organisation_id, created_by_membership_id) references public.memberships (organisation_id, id)
);
create index service_revisions_start_idx on public.service_revisions (organisation_id, starts_at);
create index service_revisions_campus_idx on public.service_revisions (organisation_id, campus_id);
create index service_revisions_creator_idx on public.service_revisions (organisation_id, created_by_membership_id);
alter table public.service_revisions enable row level security;
alter table public.service_revisions force row level security;
create trigger service_revisions_forbid_org_change before update on public.service_revisions for each row execute function private.forbid_org_change();
create trigger service_revisions_immutable before update or delete on public.service_revisions for each row execute function private.block_mutation();

-- ------------------------------------------------------------------ helpers
create or replace function private.can_read_service_working(p_service uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.services s where s.id = p_service and private.has_perm(s.organisation_id, 'services.view_drafts', s.campus_id)) $$;

create or replace function private.can_edit_service(p_service uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.services s where s.id = p_service and s.status in ('draft','published')
                 and private.has_perm(s.organisation_id, 'services.edit', s.campus_id)) $$;

-- Members see only the newest revision of each service.
create or replace function private.is_latest_revision(p_service uuid, p_revision integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.services s where s.id = p_service and s.last_published_revision = p_revision) $$;

grant execute on function private.can_read_service_working(uuid), private.can_edit_service(uuid), private.is_latest_revision(uuid,integer) to authenticated, service_role;

-- Any change below a published service makes the working copy differ from the published revision.
create or replace function private.touch_service() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_service uuid := coalesce(new.service_id, old.service_id);
begin
  update public.services set has_unpublished_changes = true where id = v_service and last_published_revision > 0 and not has_unpublished_changes;
  return null;
end $$;
create trigger service_items_touch after insert or update or delete on public.service_programme_items for each row execute function private.touch_service();
create trigger service_songs_touch after insert or update or delete on public.service_songs for each row execute function private.touch_service();
create trigger service_sections_touch after insert or update or delete on public.service_song_sections for each row execute function private.touch_service();

-- ------------------------------------------------------------------ grants and policies
grant select on public.services, public.service_programme_items, public.service_songs, public.service_song_sections, public.service_revisions to authenticated;
grant insert (organisation_id, campus_id, title, description, starts_at, ends_at) on public.services to authenticated;
grant update (title, description, starts_at, ends_at) on public.services to authenticated;
grant delete on public.services to authenticated;
grant update (title, instructions, planned_duration_seconds, leader_membership_id, scripture_reference) on public.service_programme_items to authenticated;
grant delete on public.service_programme_items to authenticated;
grant update (performance_key, bpm, time_signature, capo, lead_membership_id, notes) on public.service_songs to authenticated;
grant update (label, repeat_count, notes) on public.service_song_sections to authenticated;
grant delete on public.service_song_sections to authenticated;

create policy services_select on public.services for select to authenticated
  using (organisation_id = any ((select private.my_org_array())::uuid[]) and private.has_perm(organisation_id, 'services.view_drafts', campus_id));
create policy services_insert on public.services for insert to authenticated with check (private.has_perm(organisation_id, 'services.create', campus_id));
create policy services_update on public.services for update to authenticated
  using (status in ('draft','published') and private.has_perm(organisation_id, 'services.edit', campus_id))
  with check (status in ('draft','published') and private.has_perm(organisation_id, 'services.edit', campus_id));
create policy services_delete on public.services for delete to authenticated
  using (status = 'draft' and last_published_revision = 0 and private.has_perm(organisation_id, 'services.delete', campus_id));

create policy service_items_select on public.service_programme_items for select to authenticated using (private.can_read_service_working(service_id));
create policy service_items_update on public.service_programme_items for update to authenticated using (private.can_edit_service(service_id)) with check (private.can_edit_service(service_id));
create policy service_items_delete on public.service_programme_items for delete to authenticated using (private.can_edit_service(service_id));
create policy service_songs_select on public.service_songs for select to authenticated using (private.can_read_service_working(service_id));
create policy service_songs_update on public.service_songs for update to authenticated using (private.can_edit_service(service_id)) with check (private.can_edit_service(service_id));
create policy service_sections_select on public.service_song_sections for select to authenticated using (private.can_read_service_working(service_id));
create policy service_sections_update on public.service_song_sections for update to authenticated using (private.can_edit_service(service_id)) with check (private.can_edit_service(service_id));
create policy service_sections_delete on public.service_song_sections for delete to authenticated using (private.can_edit_service(service_id));

create policy service_revisions_select on public.service_revisions for select to authenticated using (
  organisation_id = any ((select private.my_org_array())::uuid[])
  and ( private.has_perm(organisation_id, 'services.view_drafts', campus_id)
        or (private.has_perm(organisation_id, 'services.view', campus_id) and private.is_latest_revision(service_id, revision_number)) ));

create trigger services_audit after insert or update on public.services for each row execute function private.audit_row_change('title','status','starts_at');

-- ------------------------------------------------------------------ snapshot and change list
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
            'sections', coalesce((select jsonb_agg(jsonb_build_object('section_type', x.section_type, 'label', x.label, 'repeat_count', x.repeat_count, 'notes', x.notes) order by x.position)
                                  from public.service_song_sections x where x.service_song_id = ss.id), '[]'::jsonb))
          from public.service_songs ss join public.songs so on so.id = ss.song_id left join public.song_arrangements ar on ar.id = ss.arrangement_id
          where ss.programme_item_id = i.id)
      ) order by i.position) from public.service_programme_items i where i.service_id = s.id), '[]'::jsonb))
  from public.services s where s.id = p_service $$;

create or replace function private.service_changes(p_old jsonb, p_new jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v_out jsonb := '[]'::jsonb; r record; tz text := coalesce(p_new ->> 'timezone', 'UTC'); v_old_order text; v_new_order text;
begin
  if (p_old ->> 'starts_at')::timestamptz is distinct from (p_new ->> 'starts_at')::timestamptz then
    v_out := v_out || to_jsonb(('Time changed from ' || to_char((p_old ->> 'starts_at')::timestamptz at time zone tz, 'Dy DD Mon HH24:MI')
                                || ' to ' || to_char((p_new ->> 'starts_at')::timestamptz at time zone tz, 'Dy DD Mon HH24:MI'))::text);
  end if;
  if p_old ->> 'title' is distinct from p_new ->> 'title' then v_out := v_out || to_jsonb(('Title changed to "' || (p_new ->> 'title') || '"')::text); end if;
  for r in select n.value as v from jsonb_array_elements(p_new -> 'items') n
           where not exists (select 1 from jsonb_array_elements(p_old -> 'items') o where o.value ->> 'id' = n.value ->> 'id') loop
    v_out := v_out || to_jsonb(('Added: ' || (r.v ->> 'title'))::text);
  end loop;
  for r in select o.value as v from jsonb_array_elements(p_old -> 'items') o
           where not exists (select 1 from jsonb_array_elements(p_new -> 'items') n where n.value ->> 'id' = o.value ->> 'id') loop
    v_out := v_out || to_jsonb(('Removed: ' || (r.v ->> 'title'))::text);
  end loop;
  for r in select n.value as nv, o.value as ov from jsonb_array_elements(p_new -> 'items') n
           join jsonb_array_elements(p_old -> 'items') o on o.value ->> 'id' = n.value ->> 'id'
           where (n.value -> 'song') is not null and (o.value -> 'song') is not null and (n.value -> 'song' ->> 'key') is distinct from (o.value -> 'song' ->> 'key') loop
    v_out := v_out || to_jsonb(((r.nv ->> 'title') || ': key ' || coalesce(r.ov -> 'song' ->> 'key', 'none') || ' to ' || coalesce(r.nv -> 'song' ->> 'key', 'none'))::text);
  end loop;
  select string_agg(n.value ->> 'id', ',' order by (n.value ->> 'position')::integer) into v_new_order from jsonb_array_elements(p_new -> 'items') n
    where exists (select 1 from jsonb_array_elements(p_old -> 'items') o where o.value ->> 'id' = n.value ->> 'id');
  select string_agg(o.value ->> 'id', ',' order by (o.value ->> 'position')::integer) into v_old_order from jsonb_array_elements(p_old -> 'items') o
    where exists (select 1 from jsonb_array_elements(p_new -> 'items') n where n.value ->> 'id' = o.value ->> 'id');
  if v_new_order is distinct from v_old_order then v_out := v_out || to_jsonb('Order changed'::text); end if;
  return v_out;
end $$;

-- ------------------------------------------------------------------ building the plan
create or replace function public.add_programme_item(p_service uuid, p_type text, p_title text, p_instructions text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.services; v_id uuid;
begin
  if not private.can_edit_service(p_service) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_type = 'song' then raise exception 'use add_song_to_service' using errcode = '22023'; end if;
  select * into s from public.services where id = p_service for update;
  insert into public.service_programme_items (organisation_id, service_id, position, item_type, title, instructions)
  values (s.organisation_id, p_service, coalesce((select max(i.position) from public.service_programme_items i where i.service_id = p_service), 0) + 1, p_type, btrim(p_title), nullif(btrim(p_instructions), ''))
  returning id into v_id;
  return v_id;
end $$;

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
    insert into public.service_song_sections (organisation_id, service_id, service_song_id, position, section_type, label, repeat_count, notes)
    select s.organisation_id, p_service, v_ss, x.position, x.section_type, x.label, x.repeat_count, x.notes from public.arrangement_sections x where x.arrangement_id = ar.id;
  end if;
  return v_item;
end $$;

create or replace function public.move_programme_item(p_item uuid, p_delta integer) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.service_programme_items; n public.service_programme_items;
begin
  if p_delta not in (-1, 1) then raise exception 'invalid' using errcode = '22023'; end if;
  select * into i from public.service_programme_items where id = p_item for update;
  if not found or not private.can_edit_service(i.service_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_delta = 1 then select * into n from public.service_programme_items where service_id = i.service_id and position > i.position order by position asc  limit 1 for update;
  else               select * into n from public.service_programme_items where service_id = i.service_id and position < i.position order by position desc limit 1 for update; end if;
  if not found then return; end if;
  update public.service_programme_items set position = case when id = i.id then n.position else i.position end where id in (i.id, n.id);
end $$;

-- A new draft with the same programme, songs (key, tempo, sections) and leaders: "do what we did last Sunday, then adjust".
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
  return v_new;
end $$;

-- ------------------------------------------------------------------ publishing
create or replace function public.publish_service(p_service uuid, p_summary text default null, p_is_material boolean default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.services; v_prev jsonb; v_snap jsonb; v_rev integer; v_changes jsonb := '[]'::jsonb; v_me uuid;
begin
  select * into s from public.services where id = p_service for update;
  if not found or not private.has_perm(s.organisation_id, 'services.publish', s.campus_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if s.status not in ('draft','published') then raise exception 'invalid_state' using errcode = '23514'; end if;
  if s.status = 'published' and not s.has_unpublished_changes then raise exception 'nothing_to_publish' using errcode = '23514'; end if;
  v_me := private.my_membership_id(s.organisation_id);
  if s.status = 'draft' then update public.services set status = 'published', published_at = coalesce(published_at, now()), published_by_membership_id = coalesce(published_by_membership_id, v_me) where id = s.id; end if;
  v_snap := private.service_snapshot(s.id);
  if s.last_published_revision > 0 then
    select r.snapshot into v_prev from public.service_revisions r where r.service_id = s.id and r.revision_number = s.last_published_revision;
    v_changes := private.service_changes(v_prev, v_snap);
  end if;
  v_rev := s.last_published_revision + 1;
  insert into public.service_revisions (organisation_id, service_id, revision_number, kind, summary, is_material, change_summary, snapshot, title, starts_at, campus_id, created_by_membership_id)
  values (s.organisation_id, s.id, v_rev, case when s.last_published_revision = 0 then 'published' else 'amended' end, left(nullif(btrim(coalesce(p_summary, '')), ''), 500),
          coalesce(p_is_material, jsonb_array_length(v_changes) > 0), v_changes, v_snap, s.title, s.starts_at, s.campus_id, v_me);
  update public.services set last_published_revision = v_rev, has_unpublished_changes = false where id = s.id;
  perform private.write_audit(s.organisation_id, 'service.published', 'service', s.id, jsonb_build_object('revision', v_rev), 'notice');
  return v_rev;
end $$;

create or replace function public.cancel_service(p_service uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.services; v_me uuid; v_snap jsonb; v_rev integer;
begin
  select * into s from public.services where id = p_service for update;
  if not found or not private.has_perm(s.organisation_id, 'services.publish', s.campus_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if s.status not in ('draft','published') then raise exception 'invalid_state' using errcode = '23514'; end if;
  v_me := private.my_membership_id(s.organisation_id);
  update public.services set status = 'cancelled', cancelled_at = now(), cancelled_by_membership_id = v_me, cancel_reason = left(nullif(btrim(coalesce(p_reason, '')), ''), 300) where id = s.id;
  if s.last_published_revision > 0 then            -- members had seen it: tell them it is off
    v_snap := private.service_snapshot(s.id); v_rev := s.last_published_revision + 1;
    insert into public.service_revisions (organisation_id, service_id, revision_number, kind, summary, is_material, change_summary, snapshot, title, starts_at, campus_id, created_by_membership_id)
    values (s.organisation_id, s.id, v_rev, 'cancelled', left(nullif(btrim(coalesce(p_reason, '')), ''), 500), true, '["Service cancelled"]'::jsonb, v_snap, s.title, s.starts_at, s.campus_id, v_me);
    update public.services set last_published_revision = v_rev where id = s.id;
  end if;
  perform private.write_audit(s.organisation_id, 'service.cancelled', 'service', s.id, null, 'notice');
end $$;

create or replace function public.restore_service(p_service uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.services;
begin
  select * into s from public.services where id = p_service for update;
  if not found or not private.has_perm(s.organisation_id, 'services.publish', s.campus_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if s.status <> 'cancelled' then raise exception 'invalid_state' using errcode = '23514'; end if;
  update public.services set status = 'draft', cancelled_at = null, cancelled_by_membership_id = null, cancel_reason = null,
         has_unpublished_changes = (last_published_revision > 0) where id = s.id;
  perform private.write_audit(s.organisation_id, 'service.restored', 'service', s.id, null, 'notice');
end $$;

create or replace function public.complete_service(p_service uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.services;
begin
  select * into s from public.services where id = p_service for update;
  if not found or not private.has_perm(s.organisation_id, 'services.publish', s.campus_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if s.status <> 'published' then raise exception 'invalid_state' using errcode = '23514'; end if;
  update public.services set status = 'completed', completed_at = now() where id = s.id;
  perform private.write_audit(s.organisation_id, 'service.completed', 'service', s.id, null, 'info');
end $$;

revoke execute on function
  public.add_programme_item(uuid,text,text,text), public.add_song_to_service(uuid,uuid,uuid), public.move_programme_item(uuid,integer),
  public.duplicate_service(uuid,timestamptz,text), public.publish_service(uuid,text,boolean), public.cancel_service(uuid,text),
  public.restore_service(uuid), public.complete_service(uuid) from public, anon;
grant execute on function
  public.add_programme_item(uuid,text,text,text), public.add_song_to_service(uuid,uuid,uuid), public.move_programme_item(uuid,integer),
  public.duplicate_service(uuid,timestamptz,text), public.publish_service(uuid,text,boolean), public.cancel_service(uuid,text),
  public.restore_service(uuid), public.complete_service(uuid) to authenticated;

-- What may the caller do with services in this church? Drives which screens and buttons the app shows (the database still enforces each action).
create or replace function public.my_service_access(p_org uuid)
returns table (can_view boolean, can_view_drafts boolean, can_create boolean, can_edit boolean, can_publish boolean, can_delete boolean)
language sql stable security definer set search_path = '' as $$
  select private.has_perm(p_org, 'services.view'), private.has_perm(p_org, 'services.view_drafts'), private.has_perm(p_org, 'services.create'),
         private.has_perm(p_org, 'services.edit'), private.has_perm(p_org, 'services.publish'), private.has_perm(p_org, 'services.delete') $$;
revoke execute on function public.my_service_access(uuid) from public, anon;
grant  execute on function public.my_service_access(uuid) to authenticated;
