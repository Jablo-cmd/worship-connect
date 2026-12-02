-- M-040: music library core (DATABASE_SCHEMA.md section F): songs, tags, song_tags, song_rights.
-- Lyrics/chord TEXT and file/link resources are deliberately NOT here: they are gated by song_rights.allow_*_storage (D-016)
-- and arrive in a later migration together with that gate.
set lock_timeout = '10s';
set statement_timeout = '60s';

create table public.songs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  subtitle text check (subtitle is null or char_length(subtitle) <= 200),
  original_artist text check (original_artist is null or char_length(original_artist) <= 200),
  default_key text check (default_key is null or default_key ~ '^[A-G](#|b)?m?$'),
  default_bpm smallint check (default_bpm is null or default_bpm between 20 and 400),
  default_time_signature text check (default_time_signature is null or default_time_signature ~ '^[1-9][0-9]?/(1|2|4|8|16)$'),
  language text not null default 'en' check (char_length(language) between 2 and 20),
  ccli_song_number text check (ccli_song_number is null or char_length(ccli_song_number) <= 30),
  description text check (description is null or char_length(description) <= 2000),
  status text not null default 'active' check (status in ('draft','active','archived')),
  archived_at timestamptz,
  search tsvector generated always as (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(subtitle, '') || ' ' || coalesce(original_artist, ''))) stored,
  created_by_membership_id uuid,
  updated_by_membership_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  check ((status = 'archived') = (archived_at is not null)),
  foreign key (organisation_id, created_by_membership_id) references public.memberships (organisation_id, id),
  foreign key (organisation_id, updated_by_membership_id) references public.memberships (organisation_id, id)
);
create index songs_org_status_idx on public.songs (organisation_id, status);
create index songs_search_idx on public.songs using gin (search);
create index songs_title_trgm_idx on public.songs using gin (title extensions.gin_trgm_ops);
create index songs_created_by_idx on public.songs (organisation_id, created_by_membership_id);
create index songs_updated_by_idx on public.songs (organisation_id, updated_by_membership_id);
alter table public.songs enable row level security;
alter table public.songs force row level security;

-- Server-stamped authorship (never trusted from the client).
create or replace function private.stamp_song_actor() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.created_by_membership_id := private.my_membership_id(new.organisation_id); end if;
  new.updated_by_membership_id := private.my_membership_id(new.organisation_id);
  return new;
end $$;
create trigger songs_stamp_actor before insert or update on public.songs for each row execute function private.stamp_song_actor();
create trigger songs_set_updated_at before update on public.songs for each row execute function private.set_updated_at();
create trigger songs_forbid_org_change before update on public.songs for each row execute function private.forbid_org_change();

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  kind text not null default 'custom' check (kind in ('theme','season','style','tempo','language','custom')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id)
);
create unique index tags_name_uq on public.tags (organisation_id, kind, lower(name));
alter table public.tags enable row level security;
alter table public.tags force row level security;
create trigger tags_set_updated_at before update on public.tags for each row execute function private.set_updated_at();
create trigger tags_forbid_org_change before update on public.tags for each row execute function private.forbid_org_change();

create table public.song_tags (
  organisation_id uuid not null,
  song_id uuid not null,
  tag_id uuid not null,
  primary key (song_id, tag_id),
  foreign key (organisation_id, song_id) references public.songs (organisation_id, id) on delete cascade,
  foreign key (organisation_id, tag_id) references public.tags (organisation_id, id) on delete cascade
);
create index song_tags_tag_idx on public.song_tags (organisation_id, tag_id);
alter table public.song_tags enable row level security;
alter table public.song_tags force row level security;

-- Copyright/licensing record, 1:1 with the song. The platform does not verify rights; it records the tenant's attestation.
create table public.song_rights (
  song_id uuid primary key,
  organisation_id uuid not null,
  rights_basis text not null default 'unknown' check (rights_basis in ('unknown','original_work','public_domain','licensed_ccli','licensed_other','permission_granted')),
  copyright_holder text check (copyright_holder is null or char_length(copyright_holder) <= 200),
  copyright_year smallint check (copyright_year is null or copyright_year between 1000 and 2200),
  publisher text check (publisher is null or char_length(publisher) <= 200),
  licence_reference text check (licence_reference is null or char_length(licence_reference) <= 200),
  attribution_text text check (attribution_text is null or char_length(attribution_text) <= 500),
  restrictions text check (restrictions is null or char_length(restrictions) <= 1000),
  allow_lyrics_storage boolean not null default false,
  allow_chart_storage boolean not null default false,
  allow_audio_storage boolean not null default false,
  reviewed_by_membership_id uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organisation_id, song_id) references public.songs (organisation_id, id) on delete cascade,
  foreign key (organisation_id, reviewed_by_membership_id) references public.memberships (organisation_id, id)
);
create index song_rights_org_idx on public.song_rights (organisation_id);
create index song_rights_reviewer_idx on public.song_rights (organisation_id, reviewed_by_membership_id);
alter table public.song_rights enable row level security;
alter table public.song_rights force row level security;
create trigger song_rights_set_updated_at before update on public.song_rights for each row execute function private.set_updated_at();
create trigger song_rights_forbid_org_change before update on public.song_rights for each row execute function private.forbid_org_change();

-- Every song gets its (default-restrictive) rights row, created by the server so clients never insert it.
create or replace function private.create_song_rights() returns trigger
language plpgsql security definer set search_path = '' as $$
begin insert into public.song_rights (song_id, organisation_id) values (new.id, new.organisation_id); return new; end $$;
create trigger songs_create_rights after insert on public.songs for each row execute function private.create_song_rights();

-- Stamp who reviewed the rights record, server-side.
create or replace function private.stamp_rights_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin new.reviewed_by_membership_id := private.my_membership_id(new.organisation_id); new.reviewed_at := now(); return new; end $$;
create trigger song_rights_stamp_review before update on public.song_rights for each row execute function private.stamp_rights_review();
