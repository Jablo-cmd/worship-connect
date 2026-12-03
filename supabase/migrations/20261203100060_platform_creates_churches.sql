-- M-060: only platform administrators add churches. A church's first Owner receives a one-time claim link.
-- Replaces the self-service create_organisation (anyone signed in could create a church). Ordinary people now get into a
-- church only through an invitation from that church's leaders (accept_invitation, unchanged).
set statement_timeout = '60s';

-- ---------------------------------------------------------------- who is a platform administrator
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from platform.admins a where a.user_id = (select auth.uid()) and a.disabled_at is null) $$;

create or replace function private.require_platform_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from platform.admins a where a.user_id = (select auth.uid()) and a.disabled_at is null and a.role in ('admin','superadmin')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------- owner claim links (hash only; the raw token is shown once)
create table platform.church_claims (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  owner_email text not null check (position('@' in owner_email) > 1),
  token_hash bytea not null unique,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  claimed_at timestamptz,
  claimed_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz
);
create index church_claims_org_idx on platform.church_claims (organisation_id);
alter table platform.church_claims enable row level security;
alter table platform.church_claims force row level security;       -- no policies and no grants: only the functions below can touch it

-- ---------------------------------------------------------------- internal: one church + its first claim link
create or replace function private.new_church_claim(p_org uuid, p_email text, out o_token text, out o_expires timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  o_token := encode(extensions.gen_random_bytes(32), 'hex');
  o_expires := now() + interval '14 days';
  insert into platform.church_claims (organisation_id, owner_email, token_hash, created_by, expires_at)
  values (p_org, lower(btrim(p_email)), extensions.digest(o_token, 'sha256'), (select auth.uid()), o_expires);
end $$;

-- ---------------------------------------------------------------- platform admin: add a church
create or replace function public.platform_create_church(
  p_name text, p_slug text, p_timezone text, p_owner_email text, p_country_code text default null)
returns table (organisation_id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_tok text; v_exp timestamptz;
begin
  perform private.require_platform_admin();
  if p_owner_email is null or position('@' in btrim(p_owner_email)) < 2 then raise exception 'invalid_email' using errcode = '22023'; end if;
  insert into public.organisations (name, slug, timezone, country_code, created_by)
  values (btrim(p_name), lower(btrim(p_slug)), p_timezone, upper(p_country_code), (select auth.uid())) returning id into v_org;
  insert into public.organisation_settings (organisation_id) values (v_org);
  select c.o_token, c.o_expires into v_tok, v_exp from private.new_church_claim(v_org, p_owner_email) c;
  perform private.write_audit(v_org, 'organisation.created', 'organisation', v_org, null, 'notice');
  return query select v_org, v_tok, v_exp;
end $$;

-- A fresh link when the first one was lost or expired (only while the church still has no Owner).
create or replace function public.platform_reissue_claim(p_org uuid, p_owner_email text)
returns table (token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_tok text; v_exp timestamptz;
begin
  perform private.require_platform_admin();
  if p_owner_email is null or position('@' in btrim(p_owner_email)) < 2 then raise exception 'invalid_email' using errcode = '22023'; end if;
  if not exists (select 1 from public.organisations o where o.id = p_org) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.membership_role_assignments a join public.roles r on r.id = a.role_id and r.system_key = 'owner'
             join public.memberships m on m.id = a.membership_id
             where a.organisation_id = p_org and a.revoked_at is null and m.status = 'active') then
    raise exception 'already_has_owner' using errcode = '23505';
  end if;
  update platform.church_claims c set revoked_at = now() where c.organisation_id = p_org and c.claimed_at is null and c.revoked_at is null;
  select n.o_token, n.o_expires into v_tok, v_exp from private.new_church_claim(p_org, p_owner_email) n;
  perform private.write_audit(p_org, 'organisation.owner_link_reissued', 'organisation', p_org, null, 'security');
  return query select v_tok, v_exp;
end $$;

create or replace function public.platform_list_churches()
returns table (organisation_id uuid, name text, slug text, created_at timestamptz, has_owner boolean, claim_email text, claim_expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  return query
    select o.id, o.name, o.slug::text, o.created_at,
           exists (select 1 from public.membership_role_assignments a join public.roles r on r.id = a.role_id and r.system_key = 'owner'
                   join public.memberships m on m.id = a.membership_id
                   where a.organisation_id = o.id and a.revoked_at is null and m.status = 'active'),
           (select c.owner_email from platform.church_claims c where c.organisation_id = o.id order by c.created_at desc limit 1),
           (select c.expires_at from platform.church_claims c where c.organisation_id = o.id and c.claimed_at is null and c.revoked_at is null order by c.created_at desc limit 1)
    from public.organisations o order by o.created_at desc;
end $$;

-- ---------------------------------------------------------------- the new Owner opens the link
create or replace function public.claim_church(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); c platform.church_claims; v_mem uuid; v_status text; v_name text;
begin
  if v_uid is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into c from platform.church_claims x
   where x.token_hash = extensions.digest(coalesce(p_token, ''), 'sha256') and x.claimed_at is null and x.revoked_at is null and x.expires_at > now() for update;
  if not found then raise exception 'invalid_claim' using errcode = '22023'; end if;       -- one generic error: unknown, used, expired, revoked
  select id, status into v_mem, v_status from public.memberships where organisation_id = c.organisation_id and user_id = v_uid for update;
  if found and v_status = 'suspended' then raise exception 'invalid_claim' using errcode = '22023'; end if;
  if not found then
    select display_name into v_name from public.profiles where id = v_uid;
    insert into public.memberships (organisation_id, user_id, display_name) values (c.organisation_id, v_uid, coalesce(v_name, 'Owner')) returning id into v_mem;
  elsif v_status = 'removed' then
    update public.memberships set status = 'active' where id = v_mem;
  end if;
  insert into public.membership_role_assignments (organisation_id, membership_id, role_id, assigned_by_membership_id)
    select c.organisation_id, v_mem, r.id, v_mem from public.roles r where r.system_key = 'owner' on conflict do nothing;
  update platform.church_claims set claimed_at = now(), claimed_by = v_uid where id = c.id;
  perform private.write_audit(c.organisation_id, 'organisation.owner_claimed', 'organisation', c.organisation_id, null, 'security');
  return c.organisation_id;
end $$;

-- ---------------------------------------------------------------- operator tools (service role only; never callable from a browser)
create or replace function public.create_organisation_for(
  p_owner uuid, p_name text, p_slug text, p_timezone text, p_country_code text default null, p_contact_email text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_mem uuid; v_name text;
begin
  select display_name into v_name from public.profiles where id = p_owner;
  insert into public.organisations (name, slug, timezone, country_code, contact_email, created_by)
  values (btrim(p_name), lower(btrim(p_slug)), p_timezone, upper(p_country_code), p_contact_email, p_owner) returning id into v_org;
  insert into public.organisation_settings (organisation_id) values (v_org);
  insert into public.memberships (organisation_id, user_id, display_name) values (v_org, p_owner, coalesce(v_name, 'Owner')) returning id into v_mem;
  insert into public.membership_role_assignments (organisation_id, membership_id, role_id, assigned_by_membership_id)
    select v_org, v_mem, r.id, v_mem from public.roles r where r.system_key = 'owner';
  perform private.write_audit(v_org, 'organisation.created', 'organisation', v_org, null, 'notice');
  return v_org;
end $$;

create or replace function public.grant_platform_admin(p_person uuid, p_role text default 'superadmin') returns void
language sql security definer set search_path = '' as $$
  insert into platform.admins (user_id, role, created_by) values (p_person, p_role, null)
  on conflict (user_id) do update set role = excluded.role, disabled_at = null $$;

-- ---------------------------------------------------------------- the old self-service path is gone
drop function public.create_organisation(text, text, text, text, text);

revoke execute on function public.is_platform_admin(), private.require_platform_admin(), private.new_church_claim(uuid, text),
  public.platform_create_church(text, text, text, text, text), public.platform_reissue_claim(uuid, text), public.platform_list_churches(),
  public.claim_church(text), public.create_organisation_for(uuid, text, text, text, text, text), public.grant_platform_admin(uuid, text)
  from public, anon, authenticated;
grant execute on function public.is_platform_admin(), public.platform_create_church(text, text, text, text, text),
  public.platform_reissue_claim(uuid, text), public.platform_list_churches(), public.claim_church(text) to authenticated;
grant execute on function public.create_organisation_for(uuid, text, text, text, text, text), public.grant_platform_admin(uuid, text) to service_role;
