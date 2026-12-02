-- M-041: arrangements and their ordered sections (structure only; lyrics/chord text arrives with the rights gate).
set lock_timeout = '10s';
set statement_timeout = '60s';

create table public.song_arrangements (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  song_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  key text check (key is null or key ~ '^[A-G](#|b)?m?$'),
  bpm smallint check (bpm is null or bpm between 20 and 400),
  time_signature text check (time_signature is null or time_signature ~ '^[1-9][0-9]?/(1|2|4|8|16)$'),
  capo smallint check (capo is null or capo between 0 and 12),
  duration_seconds integer check (duration_seconds is null or duration_seconds between 1 and 7200),
  description text check (description is null or char_length(description) <= 1000),
  status text not null default 'draft' check (status in ('draft','approved','archived')),
  is_default boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, song_id) references public.songs (organisation_id, id) on delete cascade
);
create unique index song_arrangements_name_uq on public.song_arrangements (song_id, lower(name));
create unique index song_arrangements_default_uq on public.song_arrangements (song_id) where is_default and status <> 'archived';
create index song_arrangements_org_song_idx on public.song_arrangements (organisation_id, song_id);
alter table public.song_arrangements enable row level security;
alter table public.song_arrangements force row level security;
create trigger song_arrangements_set_updated_at before update on public.song_arrangements for each row execute function private.set_updated_at();
create trigger song_arrangements_forbid_org_change before update on public.song_arrangements for each row execute function private.forbid_org_change();

-- version increments when the performance-relevant fields change (sections bump it from their own trigger).
create or replace function private.bump_arrangement_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.name, new.key, new.bpm, new.time_signature, new.capo, new.duration_seconds)
     is distinct from (old.name, old.key, old.bpm, old.time_signature, old.capo, old.duration_seconds) then
    new.version := old.version + 1;
  end if;
  return new;
end $$;
create trigger song_arrangements_bump_version before update on public.song_arrangements for each row execute function private.bump_arrangement_version();

create table public.arrangement_sections (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  arrangement_id uuid not null,
  position integer not null check (position >= 1),
  section_type text not null check (section_type in ('intro','verse','pre_chorus','chorus','bridge','instrumental','interlude','vamp','tag','turnaround','outro','ending','other')),
  label text check (label is null or char_length(label) <= 100),
  repeat_count smallint not null default 1 check (repeat_count between 1 and 32),
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, arrangement_id) references public.song_arrangements (organisation_id, id) on delete cascade,
  constraint arrangement_sections_pos_uq unique (arrangement_id, position) deferrable initially deferred   -- allows swaps inside one transaction
);
create index arrangement_sections_org_idx on public.arrangement_sections (organisation_id, arrangement_id);
alter table public.arrangement_sections enable row level security;
alter table public.arrangement_sections force row level security;
create trigger arrangement_sections_set_updated_at before update on public.arrangement_sections for each row execute function private.set_updated_at();
create trigger arrangement_sections_forbid_org_change before update on public.arrangement_sections for each row execute function private.forbid_org_change();

-- Any section change bumps its arrangement's version.
create or replace function private.bump_version_from_section() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_arr uuid := coalesce(new.arrangement_id, old.arrangement_id);
begin update public.song_arrangements set version = version + 1 where id = v_arr; return null; end $$;
create trigger arrangement_sections_bump after insert or update or delete on public.arrangement_sections for each row execute function private.bump_version_from_section();

-- Reorder: swap a section with its neighbour (-1 up, +1 down). Permission is checked against the ROW's organisation.
create or replace function public.move_arrangement_section(p_section uuid, p_delta integer) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.arrangement_sections; n public.arrangement_sections;
begin
  if p_delta not in (-1, 1) then raise exception 'invalid' using errcode = '22023'; end if;
  select * into s from public.arrangement_sections where id = p_section for update;
  if not found or not private.has_perm(s.organisation_id, 'music.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into n from public.arrangement_sections where arrangement_id = s.arrangement_id and position = s.position + p_delta for update;
  if not found then return; end if;
  update public.arrangement_sections set position = case when id = s.id then n.position else s.position end where id in (s.id, n.id);
end $$;
revoke all on function public.move_arrangement_section(uuid, integer) from public, anon;
grant execute on function public.move_arrangement_section(uuid, integer) to authenticated;
