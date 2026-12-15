-- RP-*: only a Choir Leader or a Band Director may plan rehearsals (M-070).
-- Seed users: 01 owner, 03 admin, 04 worship director, 06 plain member, 07 choir leader (team scope), 08 band director (department scope),
-- 10 team leader, 11 choir leader (organisation scope), 12 department leader. 
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into public.organisations (id, name, slug, timezone) values ('b7000000-0000-4000-8000-000000000001', 'Planning One', 'planning-one-t17', 'UTC');
insert into public.organisation_settings (organisation_id) values ('b7000000-0000-4000-8000-000000000001');
insert into public.departments (id, organisation_id, name) values
  ('d7000000-0000-4000-8000-000000000001', 'b7000000-0000-4000-8000-000000000001', 'Music'),
  ('d7000000-0000-4000-8000-000000000002', 'b7000000-0000-4000-8000-000000000001', 'Media');
insert into public.memberships (id, organisation_id, user_id, display_name) select ('c7000000-0000-4000-8000-0000000000' || n)::uuid, 'b7000000-0000-4000-8000-000000000001', ('aaaaaaaa-0000-4000-8000-0000000000' || n)::uuid, nm
  from (values ('01','Alice Owner'), ('03','Carol Admin'), ('04','Dan Director'), ('06','Erin Member'), ('07','Felix Choir'), ('08','Grace Band'), ('10','Ivan TeamLeader')) v(n, nm);
insert into public.teams (id, organisation_id, name, category, department_id) values
  ('e7000000-0000-4000-8000-000000000001', 'b7000000-0000-4000-8000-000000000001', 'Main Choir', 'choir', 'd7000000-0000-4000-8000-000000000001'),
  ('e7000000-0000-4000-8000-000000000002', 'b7000000-0000-4000-8000-000000000001', 'House Band', 'band', 'd7000000-0000-4000-8000-000000000001'),
  ('e7000000-0000-4000-8000-000000000003', 'b7000000-0000-4000-8000-000000000001', 'Sound Crew', 'sound', 'd7000000-0000-4000-8000-000000000002');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on
    (r.system_key = 'owner' and m.display_name = 'Alice Owner') or (r.system_key = 'admin' and m.display_name = 'Carol Admin')
    or (r.system_key = 'worship_director' and m.display_name = 'Dan Director');
-- Felix: choir leader of Main Choir only. Grace: band director over the Music department. Ivan: plain team leader of Main Choir.
insert into public.membership_role_assignments (organisation_id, membership_id, role_id, scope_type, team_id)
  select m.organisation_id, m.id, r.id, 'team', 'e7000000-0000-4000-8000-000000000001' from public.memberships m join public.roles r on
    (r.system_key = 'choir_leader' and m.display_name = 'Felix Choir') or (r.system_key = 'team_leader' and m.display_name = 'Ivan TeamLeader');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id, scope_type, department_id)
  select m.organisation_id, m.id, r.id, 'department', 'd7000000-0000-4000-8000-000000000001' from public.memberships m join public.roles r on r.system_key = 'band_director' where m.display_name = 'Grace Band';
create temp table _s (k text, v uuid);
grant all on _s to authenticated;
create function pg_temp.as_user(n text) returns void language sql as $$ select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000' || n || '","role":"authenticated","aal":"aal1"}', true) $$;
grant execute on function pg_temp.as_user(text) to authenticated;
create function pg_temp.plan(t text) returns void language sql as $$
  insert into public.rehearsals (organisation_id, team_id, title, starts_at, ends_at)
  values ('b7000000-0000-4000-8000-000000000001', t::uuid, 'Plan ' || coalesce(t, 'org') || ' ' || gen_random_uuid(), now() + interval '2 days', now() + interval '2 days 2 hours') $$;
grant execute on function pg_temp.plan(text) to authenticated;

set local role authenticated;
select pg_temp.as_user('07');   -- Felix, choir leader of Main Choir
select lives_ok($$ select pg_temp.plan('e7000000-0000-4000-8000-000000000001') $$, 'RP-01 the choir leader plans a rehearsal for their choir');
select throws_ok($$ select pg_temp.plan('e7000000-0000-4000-8000-000000000002') $$, '42501', null, 'RP-02 but not for a team they do not lead');
select throws_ok($$ select pg_temp.plan(null) $$, '42501', null, 'RP-03 nor organisation-wide');
select is((select can_manage_org from public.my_rehearsal_access('b7000000-0000-4000-8000-000000000001')), false, 'RP-04 the app is told they may not plan organisation-wide');
select is((select manageable_teams from public.my_rehearsal_access('b7000000-0000-4000-8000-000000000001')), array['e7000000-0000-4000-8000-000000000001']::uuid[], 'RP-05 and is offered exactly their own team');

select pg_temp.as_user('08');   -- Grace, band director over the Music department
select lives_ok($$ select pg_temp.plan('e7000000-0000-4000-8000-000000000002') $$, 'RP-10 a band director plans for a team inside their department');
select lives_ok($$ select pg_temp.plan('e7000000-0000-4000-8000-000000000001') $$, 'RP-11 including the other Music team');
select throws_ok($$ select pg_temp.plan('e7000000-0000-4000-8000-000000000003') $$, '42501', null, 'RP-12 but not a team in another department');
select is((select count(*) from public.my_rehearsal_access('b7000000-0000-4000-8000-000000000001') a, unnest(a.manageable_teams) t), 2::bigint, 'RP-13 the app offers exactly the two Music teams');

select pg_temp.as_user('10');   -- Ivan, ordinary team leader of Main Choir
select throws_ok($$ select pg_temp.plan('e7000000-0000-4000-8000-000000000001') $$, '42501', null, 'RP-20 an ordinary team leader cannot plan rehearsals, even for their own team');
select is((select manageable_teams from public.my_rehearsal_access('b7000000-0000-4000-8000-000000000001')), '{}'::uuid[], 'RP-21 and the app shows them no planning form');
select cmp_ok((select count(*) from public.rehearsals), '>', 0::bigint, 'RP-22 yet they still see their team''s rehearsals');

select pg_temp.as_user('01');   -- Alice, owner
select throws_ok($$ select pg_temp.plan('e7000000-0000-4000-8000-000000000001') $$, '42501', null, 'RP-30 the owner cannot plan one');
select throws_ok($$ select * from public.create_rehearsal_targeted('b7000000-0000-4000-8000-000000000001', null, null, 'Whole group', now() + interval '2 days', now() + interval '2 days 2 hours', null, null, null, '[{"kind":"organisation"}]'::jsonb) $$, '42501', null, 'RP-31 nor organisation-wide through the audience route');
select is((select count(*) from public.rehearsals), 3::bigint, 'RP-32 yet the owner still sees every rehearsal');
select pg_temp.as_user('03');   -- Carol, admin
select throws_ok($$ select pg_temp.plan('e7000000-0000-4000-8000-000000000001') $$, '42501', null, 'RP-33 an admin cannot plan one');
select pg_temp.as_user('04');   -- Dan, worship director
select throws_ok($$ select pg_temp.plan('e7000000-0000-4000-8000-000000000002') $$, '42501', null, 'RP-34 a worship director cannot plan one');
select throws_ok($$ select * from public.create_rehearsal('b7000000-0000-4000-8000-000000000001', 'e7000000-0000-4000-8000-000000000001', null, 'x', now() + interval '2 days', now() + interval '2 days 2 hours', null, null, null, 'team') $$, '42501', null, 'RP-35 not through create_rehearsal either');
with u as (update public.rehearsals set title = 'Hijacked' where team_id = 'e7000000-0000-4000-8000-000000000001' returning 1)
select is((select count(*) from u), 0::bigint, 'RP-36 nor edit a choir leader''s rehearsal (no row can be changed)');
select pg_temp.as_user('06');   -- Erin, member
select throws_ok($$ select pg_temp.plan('e7000000-0000-4000-8000-000000000001') $$, '42501', null, 'RP-40 a plain member cannot');

-- organisation-wide choir leader, revocation
reset role;
insert into public.memberships (id, organisation_id, user_id, display_name) values ('c7000000-0000-4000-8000-000000000011', 'b7000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000011', 'Hanna OrgChoir')
  on conflict do nothing;
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on r.system_key = 'choir_leader' where m.display_name = 'Hanna OrgChoir';
set local role authenticated;
select pg_temp.as_user('11');
select lives_ok($$ select pg_temp.plan('e7000000-0000-4000-8000-000000000003') $$, 'RP-50 a choir leader for the whole organisation plans for any team');
select lives_ok($$ select pg_temp.plan(null) $$, 'RP-51 and organisation-wide');
reset role;
update public.membership_role_assignments set revoked_at = now() where membership_id = 'c7000000-0000-4000-8000-000000000011';
set local role authenticated;
select pg_temp.as_user('11');
select throws_ok($$ select pg_temp.plan('e7000000-0000-4000-8000-000000000003') $$, '42501', null, 'RP-52 once the role is taken away they cannot plan any more');

select * from finish();
rollback;
