-- M-050: oracle numbers. Every membership gets a 5-digit member number, unique within its church (D-044).
-- It is an IDENTIFIER for leaders and registers, NOT a credential: only 90,000 values exist, so it is guessable and
-- must never be used to sign in or to prove identity. Numbers are assigned by the database, are immutable, and are
-- never reused (a removed member keeps theirs), so an old register entry can never point at a different person.
-- Visibility mirrors membership_contacts: the member themselves, and leaders who may see that member's contact details.
set lock_timeout = '10s';
set statement_timeout = '60s';

create table public.member_numbers (
  membership_id uuid primary key,
  organisation_id uuid not null,
  oracle_number text not null check (oracle_number ~ '^[1-9][0-9]{4}$'),
  assigned_at timestamptz not null default now(),
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id),
  unique (organisation_id, oracle_number)
);
alter table public.member_numbers enable row level security;
alter table public.member_numbers force row level security;

-- Next free number for a church: random first (so numbers do not leak join order), then a deterministic scan when the
-- space is crowded. The advisory lock serialises assignment per church so two simultaneous joins cannot collide.
create or replace function private.next_oracle_number(p_org uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_num text; v_try integer := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('oracle:' || p_org::text, 0));
  loop
    v_try := v_try + 1;
    v_num := (10000 + floor(random() * 90000))::integer::text;
    exit when not exists (select 1 from public.member_numbers n where n.organisation_id = p_org and n.oracle_number = v_num);
    if v_try >= 40 then
      select g::text into v_num from generate_series(10000, 99999) g
        where not exists (select 1 from public.member_numbers n where n.organisation_id = p_org and n.oracle_number = g::text) limit 1;
      if v_num is null then raise exception 'oracle_numbers_exhausted' using errcode = '53400'; end if;
      exit;
    end if;
  end loop;
  return v_num;
end $$;

create or replace function private.assign_oracle_number() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.member_numbers (membership_id, organisation_id, oracle_number)
  values (new.id, new.organisation_id, private.next_oracle_number(new.organisation_id));
  return null;
end $$;
create trigger memberships_assign_oracle after insert on public.memberships for each row execute function private.assign_oracle_number();

create or replace function private.forbid_oracle_change() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'oracle numbers are permanent' using errcode = '42501'; end $$;
create trigger member_numbers_forbid_org_change before update on public.member_numbers for each row execute function private.forbid_org_change();
create trigger member_numbers_immutable before update or delete on public.member_numbers for each row execute function private.forbid_oracle_change();

-- Existing members receive their number now.
do $$ declare r record; begin
  for r in select m.id, m.organisation_id from public.memberships m
           where not exists (select 1 from public.member_numbers n where n.membership_id = m.id) order by m.joined_at, m.id loop
    insert into public.member_numbers (membership_id, organisation_id, oracle_number) values (r.id, r.organisation_id, private.next_oracle_number(r.organisation_id));
  end loop;
end $$;

grant select on public.member_numbers to authenticated;
create policy member_numbers_select on public.member_numbers for select to authenticated
  using (membership_id = private.my_membership_id(organisation_id) or private.has_perm_over_member(organisation_id, 'members.view_contact', membership_id));
