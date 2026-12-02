-- M-055: church network (D-048). Independent churches linked under a head office, with a "service live" light per church.
--
-- Security model (this is the first place one church's workspace is visible to another, so it is deliberately narrow):
--  * Each church stays its own tenant. Linking changes NO row-level-security policy: a headquarters can still not read a
--    single row of a branch's tables. It reads SUMMARIES through the functions below, and only those.
--  * Linking needs consent from both sides: the headquarters' Owner (network.manage) issues a single-use, hashed, expiring
--    code; the branch's Owner (network.manage) enters it. Either side can end the link at any time and visibility stops at once.
--  * The group is always derived from the caller's own church. A client never names a group, and can only ask about a branch
--    that is currently linked to the caller's own headquarters.
--  * Summaries expose counts and cell names/areas/status/approximate locations/last-met dates and the live light. They never
--    include member names, contact details, messages, files or finances.
set lock_timeout = '10s';
set statement_timeout = '60s';

-- ------------------------------------------------------------------ the network itself
create table public.church_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);
alter table public.church_groups enable row level security;
alter table public.church_groups force row level security;          -- no grants and no policies: reachable only through the functions below

alter table public.organisations
  add column group_id uuid references public.church_groups (id),
  add column group_role text check (group_role in ('headquarters','branch')),
  add constraint organisations_group_chk check ((group_id is null) = (group_role is null));
create unique index organisations_one_hq_uq on public.organisations (group_id) where group_role = 'headquarters';
create index organisations_group_idx on public.organisations (group_id);

create table public.branch_invitations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id),             -- the headquarters that issued the code
  label text not null check (char_length(btrim(label)) between 1 and 100),         -- who it is meant for, e.g. "Boksburg"
  token_hash bytea not null unique,                                              -- the raw code is shown once and never stored
  status text not null default 'pending' check (status in ('pending','accepted','revoked')),
  expires_at timestamptz not null default (now() + interval '14 days'),
  created_by_membership_id uuid not null,
  accepted_organisation_id uuid references public.organisations (id),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, created_by_membership_id) references public.memberships (organisation_id, id),
  check (status <> 'accepted' or (accepted_organisation_id is not null and accepted_at is not null))
);
create index branch_invitations_creator_idx on public.branch_invitations (organisation_id, created_by_membership_id);
create index branch_invitations_accepted_idx on public.branch_invitations (accepted_organisation_id);
alter table public.branch_invitations enable row level security;
alter table public.branch_invitations force row level security;
create trigger branch_invitations_set_updated_at before update on public.branch_invitations for each row execute function private.set_updated_at();
create trigger branch_invitations_forbid_org_change before update on public.branch_invitations for each row execute function private.forbid_org_change();
-- Column-level read grant: token_hash is never selectable. All writes go through the functions.
grant select (id, organisation_id, label, status, expires_at, accepted_organisation_id, accepted_at, created_at) on public.branch_invitations to authenticated;
create policy branch_invitations_select on public.branch_invitations for select to authenticated using (private.has_perm(organisation_id, 'network.manage'));

-- ------------------------------------------------------------------ the live light
create table public.church_live_status (
  organisation_id uuid primary key references public.organisations (id),
  is_live boolean not null default false,
  title text check (title is null or char_length(title) <= 100),
  live_since timestamptz,
  live_until timestamptz,                                  -- a forgotten switch expires by itself: "live" means is_live AND live_until > now()
  set_by_membership_id uuid,
  updated_at timestamptz not null default now(),
  foreign key (organisation_id, set_by_membership_id) references public.memberships (organisation_id, id)
);
create index church_live_status_setter_idx on public.church_live_status (organisation_id, set_by_membership_id);
alter table public.church_live_status enable row level security;
alter table public.church_live_status force row level security;
create trigger church_live_status_forbid_org_change before update on public.church_live_status for each row execute function private.forbid_org_change();
grant select on public.church_live_status to authenticated;          -- members see their own church's light; writes only through set_live_status()
create policy church_live_status_select on public.church_live_status for select to authenticated using (organisation_id = any ((select private.my_org_array())::uuid[]));

-- ------------------------------------------------------------------ linking
create or replace function public.create_church_group(p_org uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_grp uuid; v_new uuid;
begin
  if not private.has_perm(p_org, 'network.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 120 then raise exception 'invalid_name' using errcode = '22023'; end if;
  select o.group_id into v_grp from public.organisations o where o.id = p_org and o.status = 'active' for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_grp is not null then raise exception 'already_in_network' using errcode = '23505'; end if;
  insert into public.church_groups (name) values (btrim(p_name)) returning id into v_new;
  update public.organisations set group_id = v_new, group_role = 'headquarters' where id = p_org;
  perform private.write_audit(p_org, 'network.created', 'church_group', v_new, jsonb_build_object('name', btrim(p_name)), 'security');
  return v_new;
end $$;

create or replace function public.create_branch_invitation(p_org uuid, p_label text)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org); v_token text := encode(extensions.gen_random_bytes(32), 'hex');
        v_id uuid; v_exp timestamptz := now() + interval '14 days';
begin
  if v_me is null or not private.has_perm(p_org, 'network.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if (select o.group_role from public.organisations o where o.id = p_org) is distinct from 'headquarters' then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_label, ''))) not between 1 and 100 then raise exception 'invalid_label' using errcode = '22023'; end if;
  if (select count(*) from public.branch_invitations b where b.organisation_id = p_org and b.status = 'pending' and b.expires_at > now()) >= 20 then
    raise exception 'too_many_pending' using errcode = '53400';
  end if;
  insert into public.branch_invitations (organisation_id, label, token_hash, expires_at, created_by_membership_id)
  values (p_org, btrim(p_label), extensions.digest(v_token, 'sha256'), v_exp, v_me) returning id into v_id;
  perform private.write_audit(p_org, 'network.invitation_created', 'branch_invitation', v_id, jsonb_build_object('label', btrim(p_label)), 'security');
  return query select v_id, v_token, v_exp;          -- the raw code is returned ONCE to the headquarters' Owner; only its hash is stored
end $$;

create or replace function public.revoke_branch_invitation(p_invitation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.branch_invitations;
begin
  select * into i from public.branch_invitations b where b.id = p_invitation and b.status = 'pending' for update;
  if not found or not private.has_perm(i.organisation_id, 'network.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.branch_invitations set status = 'revoked' where id = i.id;
  perform private.write_audit(i.organisation_id, 'network.invitation_revoked', 'branch_invitation', i.id, null, 'security');
end $$;

-- The branch's Owner enters the code. Every failure is the same generic error (no hint whether the code, the church or the rights were wrong).
create or replace function public.accept_branch_invitation(p_org uuid, p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.branch_invitations; hq public.organisations; v_branch_name text;
begin
  if not private.has_perm(p_org, 'network.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into i from public.branch_invitations b
    where b.token_hash = extensions.digest(coalesce(p_token, ''), 'sha256') and b.status = 'pending' and b.expires_at > now() for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into hq from public.organisations o where o.id = i.organisation_id and o.group_role = 'headquarters' and o.status = 'active';
  if not found or hq.id = p_org then raise exception 'forbidden' using errcode = '42501'; end if;
  select o.name into v_branch_name from public.organisations o where o.id = p_org and o.group_id is null and o.status = 'active' for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.organisations set group_id = hq.group_id, group_role = 'branch' where id = p_org;
  update public.branch_invitations set status = 'accepted', accepted_organisation_id = p_org, accepted_at = now() where id = i.id;
  perform private.write_audit(hq.id, 'network.branch_linked', 'organisation', p_org, jsonb_build_object('branch', v_branch_name), 'security');
  perform private.write_audit(p_org, 'network.joined', 'church_group', hq.group_id, jsonb_build_object('headquarters', hq.name), 'security');
  return hq.group_id;
end $$;

-- A branch leaves, or an empty headquarters dissolves its network. Either way visibility stops immediately.
create or replace function public.leave_church_group(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_grp uuid; v_role text; v_hq uuid;
begin
  if not private.has_perm(p_org, 'network.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  select o.group_id, o.group_role into v_grp, v_role from public.organisations o where o.id = p_org for update;
  if v_grp is null then raise exception 'not_in_network' using errcode = '23514'; end if;
  if v_role = 'headquarters' then
    if exists (select 1 from public.organisations o where o.group_id = v_grp and o.id <> p_org) then raise exception 'has_branches' using errcode = '23514'; end if;
    update public.branch_invitations set status = 'revoked' where organisation_id = p_org and status = 'pending';
    update public.organisations set group_id = null, group_role = null where id = p_org;
    delete from public.church_groups where id = v_grp;
    perform private.write_audit(p_org, 'network.dissolved', 'church_group', v_grp, null, 'security');
  else
    select o.id into v_hq from public.organisations o where o.group_id = v_grp and o.group_role = 'headquarters';
    update public.organisations set group_id = null, group_role = null where id = p_org;
    perform private.write_audit(p_org, 'network.left', 'church_group', v_grp, null, 'security');
    if v_hq is not null then perform private.write_audit(v_hq, 'network.branch_left', 'organisation', p_org, null, 'security'); end if;
  end if;
end $$;

create or replace function public.remove_branch(p_org uuid, p_branch uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_grp uuid;
begin
  if not private.has_perm(p_org, 'network.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  select o.group_id into v_grp from public.organisations o where o.id = p_org and o.group_role = 'headquarters';
  if v_grp is null or not exists (select 1 from public.organisations b where b.id = p_branch and b.group_id = v_grp and b.group_role = 'branch') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.organisations set group_id = null, group_role = null where id = p_branch;
  perform private.write_audit(p_org, 'network.branch_removed', 'organisation', p_branch, null, 'security');
  perform private.write_audit(p_branch, 'network.removed_by_headquarters', 'church_group', v_grp, null, 'security');
end $$;

-- ------------------------------------------------------------------ the live light
create or replace function public.set_live_status(p_org uuid, p_live boolean, p_title text default null, p_hours integer default 4) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := private.my_membership_id(p_org); v_until timestamptz; v_since timestamptz; v_title text := left(nullif(btrim(coalesce(p_title, '')), ''), 100);
begin
  if v_me is null or not private.has_perm(p_org, 'live.manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_live then
    v_until := now() + make_interval(hours => least(greatest(coalesce(p_hours, 4), 1), 12));
    select case when s.is_live and s.live_until > now() then s.live_since end into v_since from public.church_live_status s where s.organisation_id = p_org;
    insert into public.church_live_status (organisation_id, is_live, title, live_since, live_until, set_by_membership_id, updated_at)
    values (p_org, true, v_title, coalesce(v_since, now()), v_until, v_me, now())
    on conflict (organisation_id) do update set is_live = true, title = excluded.title, live_since = excluded.live_since,
      live_until = excluded.live_until, set_by_membership_id = excluded.set_by_membership_id, updated_at = now();
  else
    insert into public.church_live_status (organisation_id, is_live, live_until, set_by_membership_id, updated_at)
    values (p_org, false, now(), v_me, now())
    on conflict (organisation_id) do update set is_live = false, live_until = now(), set_by_membership_id = excluded.set_by_membership_id, updated_at = now();
  end if;
  perform private.write_audit(p_org, case when p_live then 'live.on' else 'live.off' end, 'organisation', p_org, null, 'info');
end $$;

-- ------------------------------------------------------------------ what the app needs to know about the caller's own church
create or replace function public.my_network(p_org uuid)
returns table (group_name text, my_role text, hq_name text, branch_count integer, can_view boolean, can_manage boolean, can_set_live boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_member(p_org) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  select g.name, o.group_role, hq.name,
         (select count(*)::integer from public.organisations b where b.group_id = o.group_id and b.group_role = 'branch'),
         private.has_perm(p_org, 'network.view') and o.group_role = 'headquarters',
         private.has_perm(p_org, 'network.manage'),
         private.has_perm(p_org, 'live.manage')
  from public.organisations o
  left join public.church_groups g on g.id = o.group_id
  left join public.organisations hq on hq.group_id = o.group_id and hq.group_role = 'headquarters'
  where o.id = p_org;
end $$;

-- ------------------------------------------------------------------ the head office's view (network.view, headquarters only)
create or replace function private.network_group_of_hq(p_org uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_grp uuid;
begin
  if not private.has_perm(p_org, 'network.view') then raise exception 'forbidden' using errcode = '42501'; end if;
  select o.group_id into v_grp from public.organisations o where o.id = p_org and o.group_role = 'headquarters';
  if v_grp is null then raise exception 'forbidden' using errcode = '42501'; end if;
  return v_grp;
end $$;

create or replace function public.network_overview(p_org uuid)
returns table (organisation_id uuid, church_name text, is_headquarters boolean, church_status text, members integer, cells_active integer, cells_needing_attention integer,
               cells_total integer, is_live boolean, live_title text, live_since timestamptz, live_until timestamptz, last_live_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_grp uuid := private.network_group_of_hq(p_org);
begin
  return query
  select o.id, o.name, (o.group_role = 'headquarters'), o.status,
         (select count(*)::integer from public.memberships m where m.organisation_id = o.id and m.status = 'active'),
         (select count(*)::integer from public.home_cells c where c.organisation_id = o.id and c.status = 'active'),
         (select count(*)::integer from public.home_cells c where c.organisation_id = o.id and c.status = 'active'
            and coalesce((select max(t.met_on) from public.home_cell_meetings t where t.cell_id = c.id), c.created_at::date) < current_date - 30),
         (select count(*)::integer from public.home_cells c where c.organisation_id = o.id and c.status <> 'closed'),
         (o.status = 'active' and coalesce(ls.is_live and ls.live_until > now(), false)),
         case when o.status = 'active' and ls.is_live and ls.live_until > now() then ls.title end,
         case when o.status = 'active' and ls.is_live and ls.live_until > now() then ls.live_since end,
         case when o.status = 'active' and ls.is_live and ls.live_until > now() then ls.live_until end,
         case when ls.is_live and ls.live_until > now() then null else ls.live_until end
  from public.organisations o
  left join public.church_live_status ls on ls.organisation_id = o.id
  where o.group_id = v_grp
  order by (o.group_role = 'headquarters') desc, o.name;
end $$;

-- Cells across the network (or one branch): names, areas, status and approximate locations only. No people.
create or replace function public.network_cells(p_org uuid, p_branch uuid default null)
returns table (organisation_id uuid, church_name text, name text, area text, status text, approx_lat numeric, approx_lng numeric,
               member_count integer, last_met_on date, needs_attention boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_grp uuid := private.network_group_of_hq(p_org);
begin
  if p_branch is not null and not exists (select 1 from public.organisations b where b.id = p_branch and b.group_id = v_grp) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select o.id, o.name, c.name, c.area, c.status, c.approx_lat, c.approx_lng,
         (select count(*)::integer from public.home_cell_members hm where hm.cell_id = c.id and hm.status = 'active'),
         lm.last_met,
         (c.status = 'active' and coalesce(lm.last_met, c.created_at::date) < current_date - 30),
         c.created_at
  from public.organisations o
  join public.home_cells c on c.organisation_id = o.id and c.status <> 'closed'
  left join lateral (select max(t.met_on) as last_met from public.home_cell_meetings t where t.cell_id = c.id) lm on true
  where o.group_id = v_grp and o.status = 'active' and (p_branch is null or o.id = p_branch)
  order by o.name, c.name;
end $$;

revoke execute on function
  public.create_church_group(uuid,text), public.create_branch_invitation(uuid,text), public.revoke_branch_invitation(uuid),
  public.accept_branch_invitation(uuid,text), public.leave_church_group(uuid), public.remove_branch(uuid,uuid),
  public.set_live_status(uuid,boolean,text,integer), public.my_network(uuid), public.network_overview(uuid), public.network_cells(uuid,uuid)
  from public, anon;
grant execute on function
  public.create_church_group(uuid,text), public.create_branch_invitation(uuid,text), public.revoke_branch_invitation(uuid),
  public.accept_branch_invitation(uuid,text), public.leave_church_group(uuid), public.remove_branch(uuid,uuid),
  public.set_live_status(uuid,boolean,text,integer), public.my_network(uuid), public.network_overview(uuid), public.network_cells(uuid,uuid)
  to authenticated;
