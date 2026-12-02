-- ORA-*/DEP-*/MFA-*: oracle numbers, department spaces and the MFA gate (M-050, M-051). Direct SQL with simulated JWTs
-- (`aal` claim = authenticator assurance level). Fixtures are created inside the transaction and rolled back.
-- Requires the synthetic seed users (supabase/seed.sql): alice 01, dan 04, erin 06, heidi 09, ivan 10, judy 11.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ------------------------------------------------------------------ fixtures (as the migration owner)
insert into public.organisations (id, name, slug, timezone) values
  ('b1000000-0000-4000-8000-000000000001', 'Church One', 'church-one-t3', 'UTC'),
  ('b1000000-0000-4000-8000-000000000002', 'Church Two', 'church-two-t3', 'UTC');
insert into public.organisation_settings (organisation_id) values
  ('b1000000-0000-4000-8000-000000000001'), ('b1000000-0000-4000-8000-000000000002');
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('c1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice'),
  ('c1000000-0000-4000-8000-000000000004', 'b1000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'Dan'),
  ('c1000000-0000-4000-8000-000000000006', 'b1000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'Erin'),
  ('c1000000-0000-4000-8000-000000000009', 'b1000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000009', 'Heidi'),
  ('c1000000-0000-4000-8000-000000000010', 'b1000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000010', 'Ivan'),
  ('c1000000-0000-4000-8000-000000000011', 'b1000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000011', 'Judy'),
  ('c2000000-0000-4000-8000-000000000004', 'b1000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000004', 'Dan Two');
insert into public.departments (id, organisation_id, name, space) values
  ('d1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'Finance', 'finance'),
  ('d1000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', 'Music', 'music');
insert into public.teams (id, organisation_id, name, department_id, archived_at) values
  ('e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'Finance Team', 'd1000000-0000-4000-8000-000000000001', null),
  ('e1000000-0000-4000-8000-000000000002', 'b1000000-0000-4000-8000-000000000001', 'Choir',        'd1000000-0000-4000-8000-000000000002', null),
  ('e1000000-0000-4000-8000-000000000003', 'b1000000-0000-4000-8000-000000000001', 'Old Finance',  'd1000000-0000-4000-8000-000000000001', now());
insert into public.team_memberships (organisation_id, team_id, membership_id) values
  ('b1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000004'),   -- Dan: Finance Team
  ('b1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000010');   -- Ivan: archived team only
-- every membership gets the baseline member role automatically (trigger); Alice is also Owner; Heidi leads the Music department (no team at all)
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on r.system_key = 'owner' where m.display_name = 'Alice';
insert into public.membership_role_assignments (organisation_id, membership_id, role_id, scope_type, department_id)
  select m.organisation_id, m.id, r.id, 'department', 'd1000000-0000-4000-8000-000000000002'
  from public.memberships m join public.roles r on r.system_key = 'department_leader' where m.display_name = 'Heidi';

-- ------------------------------------------------------------------ ORA: numbers
select is((select count(*) from public.memberships m where not exists (select 1 from public.member_numbers n where n.membership_id = m.id)), 0::bigint,
          'ORA-01 every membership has an oracle number');
select is((select count(*) from public.member_numbers where oracle_number !~ '^[1-9][0-9]{4}$'), 0::bigint, 'ORA-02 every number is exactly five digits, no leading zero');
select is((select count(*) from (select organisation_id, oracle_number from public.member_numbers group by 1, 2 having count(*) > 1) d), 0::bigint,
          'ORA-03 numbers are unique within a church');
select throws_ok($$ update public.member_numbers set oracle_number = '12345' where membership_id = 'c1000000-0000-4000-8000-000000000004' $$, '42501', null, 'ORA-04 a number can never be changed');
select throws_ok($$ delete from public.member_numbers where membership_id = 'c1000000-0000-4000-8000-000000000004' $$, '42501', null, 'ORA-05 a number can never be deleted (so it is never reused)');
select throws_ok($$ insert into public.member_numbers (membership_id, organisation_id, oracle_number) values ('c1000000-0000-4000-8000-000000000006', 'b1000000-0000-4000-8000-000000000001', '12345') $$,
                 null, null, 'ORA-06 a member cannot be given a second number');

-- visibility (aal2 sessions so the gate is out of the picture here)
reset role; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal2"}', true);   -- Erin: plain member
select is((select count(*) from public.member_numbers), 1::bigint, 'ORA-07 a plain member sees only their own number');
select throws_ok($$ insert into public.member_numbers (membership_id, organisation_id, oracle_number) values (gen_random_uuid(), 'b1000000-0000-4000-8000-000000000001', '54321') $$,
                 '42501', null, 'ORA-08 clients cannot write numbers');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);   -- Alice: owner
select is((select count(*) from public.member_numbers where organisation_id = 'b1000000-0000-4000-8000-000000000001'), 6::bigint, 'ORA-09 a leader who may see contact details sees everyone''s number');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000011","role":"authenticated","aal":"aal2"}', true);   -- Judy: member of church one only, plain
select is((select count(*) from public.member_numbers where organisation_id = 'b1000000-0000-4000-8000-000000000002'), 0::bigint, 'ORA-10 numbers of another church are invisible');
reset role;

-- ------------------------------------------------------------------ DEP: who counts as a department member
select throws_ok($$ insert into public.departments (organisation_id, name, space) values ('b1000000-0000-4000-8000-000000000001', 'Bad', 'bogus') $$, '23514', null, 'DEP-01 unknown space kind rejected');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2"}', true);   -- Dan, verified
select is((select string_agg(name, ',' order by name) from public.my_departments('b1000000-0000-4000-8000-000000000001')), 'Finance', 'DEP-02 a team member sees exactly their own department tile');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000009","role":"authenticated","aal":"aal2"}', true);   -- Heidi, verified
select is((select string_agg(name, ',' order by name) from public.my_departments('b1000000-0000-4000-8000-000000000001')), 'Music', 'DEP-03 a department-scoped role holder belongs to that department without a team');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal2"}', true);   -- Erin
select is((select count(*) from public.my_departments('b1000000-0000-4000-8000-000000000001')), 0::bigint, 'DEP-04 a plain member with no team has no department tiles');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);   -- Alice, owner
select is((select string_agg(name, ',' order by name) from public.my_departments('b1000000-0000-4000-8000-000000000001')), 'Finance,Music', 'DEP-05 a structure manager sees every department');
select is((select count(*) from public.my_departments('b1000000-0000-4000-8000-000000000002')), 0::bigint, 'DEP-06 the department list never crosses churches');

select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2"}', true);   -- Dan
select is((select string_agg(display_name, ',' order by display_name) from public.department_roster('d1000000-0000-4000-8000-000000000001')), 'Dan', 'DEP-07 a member can read the roster of their own department');
select throws_ok($$ select * from public.department_roster('d1000000-0000-4000-8000-000000000002') $$, '42501', null, 'DEP-08 ...but not another department''s');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);   -- Alice
select is((select count(*) from public.department_roster('d1000000-0000-4000-8000-000000000001')), 1::bigint, 'DEP-09 a structure manager can read any roster');
select throws_ok($$ select * from public.department_roster(gen_random_uuid()) $$, '42501', null, 'DEP-10 an unknown department gives the same generic error');

-- ------------------------------------------------------------------ MFA: the gate
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan, password only
select is((select count(*) from public.departments), 0::bigint, 'MFA-01 a department member without a second factor sees no church data');
select is((select count(*) from public.memberships where organisation_id = 'b1000000-0000-4000-8000-000000000001'), 1::bigint, 'MFA-02 ...not even the directory: only their own membership row remains visible (by design, so they can learn their status)');
select is((select count(*) from public.my_departments('b1000000-0000-4000-8000-000000000001')), 0::bigint, 'MFA-03 ...and gets no department tiles');
select throws_ok($$ select * from public.department_roster('d1000000-0000-4000-8000-000000000001') $$, '42501', null, 'MFA-04 ...nor a department roster');
select is((select mfa_required from public.my_workspaces() where slug = 'church-one-t3'), true,  'MFA-05 my_workspaces tells the app a second factor is required');
select is((select mfa_satisfied from public.my_workspaces() where slug = 'church-one-t3'), false, 'MFA-06 ...and that this session does not satisfy it');
select is((select mfa_required from public.my_workspaces() where slug = 'church-two-t3'), false, 'MFA-07 the requirement is per church: Dan is a plain member of church two');
select is((select count(*) from public.memberships where organisation_id = 'b1000000-0000-4000-8000-000000000002'), 1::bigint, 'MFA-08 ...so church two stays fully usable at aal1');
select throws_ok($$ insert into public.campuses (organisation_id, name) values ('b1000000-0000-4000-8000-000000000001', 'Sneaky') $$, '42501', null, 'MFA-09 a gated session cannot write either');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2"}', true);   -- Dan, verified
select is((select count(*) from public.departments), 2::bigint, 'MFA-10 the same person with a verified second factor sees the church');
select is((select mfa_satisfied from public.my_workspaces() where slug = 'church-one-t3'), true, 'MFA-11 ...and my_workspaces reports it satisfied');

select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000009","role":"authenticated","aal":"aal1"}', true);   -- Heidi, role-only member
select is((select count(*) from public.departments), 0::bigint, 'MFA-12 a department-scoped role holder is gated too, even with no team');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin, plain
select is((select count(*) from public.departments), 2::bigint, 'MFA-13 an ordinary member is never asked for a second factor');
select is((select mfa_required from public.my_workspaces() where slug = 'church-one-t3'), false, 'MFA-14 ...and is told so');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000010","role":"authenticated","aal":"aal1"}', true);   -- Ivan, archived team only
select is((select count(*) from public.departments), 2::bigint, 'MFA-15 belonging only to an archived team does not trigger the gate');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}', true);   -- Alice, owner but on no team yet
select is((select count(*) from public.departments), 2::bigint, 'MFA-16 an owner who is not in a department is not gated');
select is((select count(*) from public.my_workspaces()), 1::bigint, 'MFA-17 my_workspaces lists the church whether or not the session is gated');

-- the gate follows membership of a department live
reset role;
insert into public.team_memberships (organisation_id, team_id, membership_id) values
  ('b1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000001');   -- Alice joins the Choir
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.organisations where id = 'b1000000-0000-4000-8000-000000000001'), 0::bigint, 'MFA-18 the moment an owner joins a department team, a password-only session loses the church');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.organisations where id = 'b1000000-0000-4000-8000-000000000001'), 1::bigint, 'MFA-19 ...and gets it back with a verified factor');

-- the switch belongs to the platform, not to church admins
select throws_ok($$ update public.organisation_settings set require_mfa_for_department_members = false where organisation_id = 'b1000000-0000-4000-8000-000000000001' $$,
                 '42501', null, 'MFA-20 a church admin cannot switch the requirement off');
reset role;
update public.organisation_settings set require_mfa_for_department_members = false where organisation_id = 'b1000000-0000-4000-8000-000000000001';   -- platform (service role / owner)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.departments), 2::bigint, 'MFA-21 when the platform switches it off for a church the gate disappears');

select * from finish();
rollback;
