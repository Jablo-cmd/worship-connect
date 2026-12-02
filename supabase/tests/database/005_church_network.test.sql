-- NET-*: church network (M-054, M-055): consent to link, what a headquarters can and cannot see, the live light, leaving.
-- Direct SQL with simulated JWTs. Requires the synthetic seed users: priya 14, quentin 15, rosa 16, sam 17, tariq 18, uma 19, vince 20, wendy 21.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ------------------------------------------------------------------ fixtures (as the migration owner)
insert into public.organisations (id, name, slug, timezone) values
  ('b5000000-0000-4000-8000-000000000001', 'FD Bedford View',  'fd-bedford-t5', 'UTC'),
  ('b5000000-0000-4000-8000-000000000002', 'FD Boksburg',      'fd-boksburg-t5', 'UTC'),
  ('b5000000-0000-4000-8000-000000000003', 'FD Vaal',          'fd-vaal-t5', 'UTC'),
  ('b5000000-0000-4000-8000-000000000004', 'Unrelated Church', 'unrelated-t5', 'UTC');
insert into public.organisation_settings (organisation_id)
  select id from public.organisations where slug like '%-t5';
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('c5000000-0000-4000-8000-000000000017', 'b5000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000017', 'Sam HQ Owner'),
  ('c5000000-0000-4000-8000-000000000020', 'b5000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000020', 'Vince HQ Pastor'),
  ('c5000000-0000-4000-8000-000000000021', 'b5000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000021', 'Wendy HQ Member'),
  ('c5000000-0000-4000-8000-000000000018', 'b5000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000018', 'Tariq Boksburg Owner'),
  ('c5000000-0000-4000-8000-000000000015', 'b5000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000015', 'Quentin Boksburg Pastor'),
  ('c5000000-0000-4000-8000-000000000016', 'b5000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000016', 'Rosa Boksburg Member'),
  ('c5000000-0000-4000-8000-000000000019', 'b5000000-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000019', 'Uma Vaal Owner'),
  ('c5000000-0000-4000-8000-000000000014', 'b5000000-0000-4000-8000-000000000004', 'aaaaaaaa-0000-4000-8000-000000000014', 'Priya Other Owner');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on r.system_key = 'owner'
  where m.display_name in ('Sam HQ Owner', 'Tariq Boksburg Owner', 'Uma Vaal Owner', 'Priya Other Owner');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on r.system_key = 'pastor'
  where m.display_name in ('Vince HQ Pastor', 'Quentin Boksburg Pastor');
-- cells: HQ one active; Boksburg one healthy + one silent for 60 days; Vaal one inactive; Boksburg one closed (never counted)
insert into public.home_cells (id, organisation_id, name, area, status, approx_lat, approx_lng, created_at) values
  ('f5000000-0000-4000-8000-000000000001', 'b5000000-0000-4000-8000-000000000001', 'HQ Cell',    'Bedford View', 'active',   -26.18, 28.13, now() - interval '90 days'),
  ('f5000000-0000-4000-8000-000000000002', 'b5000000-0000-4000-8000-000000000002', 'Bok Cell A',  'Boksburg',     'active',   -26.21, 28.26, now() - interval '90 days'),
  ('f5000000-0000-4000-8000-000000000003', 'b5000000-0000-4000-8000-000000000002', 'Bok Cell B',  'Boksburg',     'active',   -26.22, 28.25, now() - interval '90 days'),
  ('f5000000-0000-4000-8000-000000000004', 'b5000000-0000-4000-8000-000000000003', 'Vaal Cell',   'Vanderbijlpark', 'inactive', -26.70, 27.83, now() - interval '90 days'),
  ('f5000000-0000-4000-8000-000000000005', 'b5000000-0000-4000-8000-000000000002', 'Bok Old',     'Boksburg',     'closed',   null, null, now() - interval '300 days');
insert into public.home_cell_meetings (organisation_id, cell_id, met_on, attendance) values
  ('b5000000-0000-4000-8000-000000000001', 'f5000000-0000-4000-8000-000000000001', current_date - 4, 8),
  ('b5000000-0000-4000-8000-000000000002', 'f5000000-0000-4000-8000-000000000002', current_date - 2, 12),
  ('b5000000-0000-4000-8000-000000000002', 'f5000000-0000-4000-8000-000000000003', current_date - 60, 5);
-- an expired code, valid by hash, for the expiry test (issued by a real headquarters below, so the row is added after linking starts)
create temp table _tok (label text, token text);
grant all on _tok to authenticated;

-- ------------------------------------------------------------------ creating the network (HQ)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000021","role":"authenticated","aal":"aal1"}', true);   -- Wendy, plain member
select throws_ok($$ select public.create_church_group('b5000000-0000-4000-8000-000000000001', 'Fellowship Divine Ministries') $$, '42501', null, 'NET-01 a plain member cannot create a network');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000020","role":"authenticated","aal":"aal1"}', true);   -- Vince, pastor
select throws_ok($$ select public.create_church_group('b5000000-0000-4000-8000-000000000001', 'Fellowship Divine Ministries') $$, '42501', null, 'NET-02 even a pastor cannot: network.manage is the Owner''s');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000017","role":"authenticated","aal":"aal1"}', true);   -- Sam, HQ owner
select throws_ok($$ select public.create_church_group('b5000000-0000-4000-8000-000000000002', 'Not mine') $$, '42501', null, 'NET-03 an owner cannot create a network for a church they do not belong to');
select lives_ok($$ select public.create_church_group('b5000000-0000-4000-8000-000000000001', 'Fellowship Divine Ministries') $$, 'NET-04 the Owner makes their church the headquarters');
select throws_ok($$ select public.create_church_group('b5000000-0000-4000-8000-000000000001', 'Again') $$, '23505', null, 'NET-05 a church can be in only one network');
select is((select (group_name, my_role, can_view, can_manage, can_set_live)::text from public.my_network('b5000000-0000-4000-8000-000000000001')),
          '("Fellowship Divine Ministries",headquarters,t,t,t)', 'NET-06 my_network describes the headquarters');

-- ------------------------------------------------------------------ inviting branches
select throws_ok($$ select * from public.create_branch_invitation('b5000000-0000-4000-8000-000000000002', 'Boksburg') $$, '42501', null, 'NET-10 only a headquarters can invite');
insert into _tok select 'bok', token from public.create_branch_invitation('b5000000-0000-4000-8000-000000000001', 'Boksburg');
insert into _tok select 'vaal', token from public.create_branch_invitation('b5000000-0000-4000-8000-000000000001', 'Vaal');
insert into _tok select 'revoked', token from public.create_branch_invitation('b5000000-0000-4000-8000-000000000001', 'Nobody');
select is((select count(*) from public.branch_invitations where organisation_id = 'b5000000-0000-4000-8000-000000000001'), 3::bigint, 'NET-11 the Owner can list the codes they issued');
select throws_ok($$ select token_hash from public.branch_invitations $$, '42501', null, 'NET-12 the stored hash of a code is never readable');
select lives_ok($$ select public.revoke_branch_invitation((select id from public.branch_invitations where label = 'Nobody')) $$, 'NET-13 an unused code can be revoked');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000020","role":"authenticated","aal":"aal1"}', true);   -- Vince
select is((select count(*) from public.branch_invitations), 0::bigint, 'NET-14 a pastor cannot even see the list of codes');
select throws_ok($$ select * from public.create_branch_invitation('b5000000-0000-4000-8000-000000000001', 'Nope') $$, '42501', null, 'NET-15 or issue one');

-- ------------------------------------------------------------------ accepting (consent from the branch side)
reset role;
insert into public.branch_invitations (organisation_id, label, token_hash, expires_at, created_by_membership_id)
  values ('b5000000-0000-4000-8000-000000000001', 'Expired', extensions.digest('expired-code', 'sha256'), now() - interval '1 minute', 'c5000000-0000-4000-8000-000000000017');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000015","role":"authenticated","aal":"aal1"}', true);   -- Quentin, Boksburg pastor
select throws_ok($$ select public.accept_branch_invitation('b5000000-0000-4000-8000-000000000002', (select token from _tok where label = 'bok')) $$, '42501', null, 'NET-20 a branch pastor cannot accept: only the Owner consents');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000018","role":"authenticated","aal":"aal1"}', true);   -- Tariq, Boksburg owner
select throws_ok($$ select public.accept_branch_invitation('b5000000-0000-4000-8000-000000000002', 'not-a-real-code') $$, '42501', null, 'NET-21 a wrong code gets the generic error');
select throws_ok($$ select public.accept_branch_invitation('b5000000-0000-4000-8000-000000000002', 'expired-code') $$, '42501', null, 'NET-22 an expired code is refused');
select throws_ok($$ select public.accept_branch_invitation('b5000000-0000-4000-8000-000000000002', (select token from _tok where label = 'revoked')) $$, '42501', null, 'NET-23 a revoked code is refused');
select throws_ok($$ select public.accept_branch_invitation('b5000000-0000-4000-8000-000000000004', (select token from _tok where label = 'bok')) $$, '42501', null, 'NET-24 you cannot accept on behalf of a church you do not belong to');
select lives_ok($$ select public.accept_branch_invitation('b5000000-0000-4000-8000-000000000002', (select token from _tok where label = 'bok')) $$, 'NET-25 the branch Owner accepts and Boksburg is linked');
select throws_ok($$ select public.accept_branch_invitation('b5000000-0000-4000-8000-000000000002', (select token from _tok where label = 'bok')) $$, '42501', null, 'NET-26 a code works only once');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000019","role":"authenticated","aal":"aal1"}', true);   -- Uma, Vaal owner
select throws_ok($$ select public.accept_branch_invitation('b5000000-0000-4000-8000-000000000003', (select token from _tok where label = 'bok')) $$, '42501', null, 'NET-27 ...and cannot be reused by someone else');
select lives_ok($$ select public.accept_branch_invitation('b5000000-0000-4000-8000-000000000003', (select token from _tok where label = 'vaal')) $$, 'NET-28 Vaal joins with its own code');
select is((select (group_name, my_role, hq_name, can_view, can_manage)::text from public.my_network('b5000000-0000-4000-8000-000000000003')),
          '("Fellowship Divine Ministries",branch,"FD Bedford View",f,t)', 'NET-29 a branch is told who its headquarters is, and has no network view');

-- ------------------------------------------------------------------ what the head office sees
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000020","role":"authenticated","aal":"aal2"}', true);   -- Vince, HQ pastor
select is((select string_agg(church_name, ',' order by (not is_headquarters), church_name) from public.network_overview('b5000000-0000-4000-8000-000000000001')),
          'FD Bedford View,FD Boksburg,FD Vaal', 'NET-30 the HQ pastor sees the headquarters and both branches (headquarters first)');
select is((select (members, cells_active, cells_needing_attention, cells_total)::text from public.network_overview('b5000000-0000-4000-8000-000000000001') where church_name = 'FD Boksburg'),
          '(3,2,1,2)', 'NET-31 Boksburg: 3 members, 2 active cells, 1 needing attention, closed cells not counted');
select is((select (members, cells_active, cells_total)::text from public.network_overview('b5000000-0000-4000-8000-000000000001') where church_name = 'FD Vaal'),
          '(1,0,1)', 'NET-32 Vaal: 1 member, its only cell is inactive');
select is((select count(*) from public.network_overview('b5000000-0000-4000-8000-000000000001') where is_live), 0::bigint, 'NET-33 nobody is live yet');
select is((select count(*) from public.network_cells('b5000000-0000-4000-8000-000000000001')), 4::bigint, 'NET-34 four open cells across the network');
select is((select count(*) from public.network_cells('b5000000-0000-4000-8000-000000000001', 'b5000000-0000-4000-8000-000000000002')), 2::bigint, 'NET-35 drilling into one branch shows just its cells');
select is((select count(*) from information_schema.parameters where specific_schema = 'public' and specific_name like 'network_cells%' and parameter_mode = 'OUT' and parameter_name ~* '(leader|email|phone|contact|display|person|user)'),
          0::bigint, 'NET-36 the cell list has no column that could carry a person''s details');
select is((select count(*) from information_schema.parameters where specific_schema = 'public' and specific_name like 'network_overview%' and parameter_mode = 'OUT' and parameter_name ~* '(leader|email|phone|contact|display|person|user)'),
          0::bigint, 'NET-37 neither does the overview');
-- isolation is untouched: the head office reads NO rows of a branch's own tables
select is((select count(*) from public.memberships where organisation_id = 'b5000000-0000-4000-8000-000000000002'), 0::bigint, 'NET-38 the HQ pastor still cannot read Boksburg''s members');
select is((select count(*) from public.home_cells where organisation_id = 'b5000000-0000-4000-8000-000000000002'), 0::bigint, 'NET-39 or its cells table');
select throws_ok($$ select * from public.network_cells('b5000000-0000-4000-8000-000000000001', 'b5000000-0000-4000-8000-000000000004') $$, '42501', null, 'NET-40 a church outside the network cannot be queried');

-- who may NOT see the network
select throws_ok($$ select * from public.network_overview('b5000000-0000-4000-8000-000000000002') $$, '42501', null, 'NET-41 a branch pastor cannot view the network (not their headquarters)');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000018","role":"authenticated","aal":"aal2"}', true);   -- Tariq, branch owner
select throws_ok($$ select * from public.network_overview('b5000000-0000-4000-8000-000000000002') $$, '42501', null, 'NET-42 not even a branch Owner');
select throws_ok($$ select * from public.network_overview('b5000000-0000-4000-8000-000000000001') $$, '42501', null, 'NET-43 and naming the headquarters instead does not help (not their church)');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000021","role":"authenticated","aal":"aal2"}', true);   -- Wendy, plain HQ member
select throws_ok($$ select * from public.network_overview('b5000000-0000-4000-8000-000000000001') $$, '42501', null, 'NET-44 a plain member of the headquarters has no view either');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000014","role":"authenticated","aal":"aal2"}', true);   -- Priya, unrelated owner
select throws_ok($$ select * from public.network_overview('b5000000-0000-4000-8000-000000000001') $$, '42501', null, 'NET-45 an unrelated church cannot read the network');
select throws_ok($$ select * from public.network_overview('b5000000-0000-4000-8000-000000000004') $$, '42501', null, 'NET-46 a church with no network has nothing to view');

-- ------------------------------------------------------------------ the live light
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000016","role":"authenticated","aal":"aal2"}', true);   -- Rosa, Boksburg member
select throws_ok($$ select public.set_live_status('b5000000-0000-4000-8000-000000000002', true, 'Sneaky') $$, '42501', null, 'NET-50 a plain member cannot switch the church live');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000015","role":"authenticated","aal":"aal2"}', true);   -- Quentin, Boksburg pastor
select throws_ok($$ select public.set_live_status('b5000000-0000-4000-8000-000000000001', true, 'Wrong church') $$, '42501', null, 'NET-51 a pastor cannot switch another church live');
select lives_ok($$ select public.set_live_status('b5000000-0000-4000-8000-000000000002', true, 'Sunday Service', 99) $$, 'NET-52 a pastor switches their own church live');
select is((select is_live from public.church_live_status where organisation_id = 'b5000000-0000-4000-8000-000000000002'), true, 'NET-53 members can see their own church''s light');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000020","role":"authenticated","aal":"aal2"}', true);   -- Vince
select is((select (is_live, live_title)::text from public.network_overview('b5000000-0000-4000-8000-000000000001') where church_name = 'FD Boksburg'), '(t,"Sunday Service")', 'NET-54 the head office sees the green light and what is on');
select is((select count(*) from public.network_overview('b5000000-0000-4000-8000-000000000001') where is_live), 1::bigint, 'NET-55 only that church is live');
reset role;
select is((select live_until <= now() + interval '12 hours 1 minute' from public.church_live_status where organisation_id = 'b5000000-0000-4000-8000-000000000002'), true, 'NET-56 a request for 99 hours is capped at 12');
update public.church_live_status set live_until = now() - interval '1 minute' where organisation_id = 'b5000000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000020","role":"authenticated","aal":"aal2"}', true);
select is((select (is_live, last_live_at is not null)::text from public.network_overview('b5000000-0000-4000-8000-000000000001') where church_name = 'FD Boksburg'), '(f,t)', 'NET-57 a forgotten switch expires by itself and shows when the church was last live');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000015","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$ select public.set_live_status('b5000000-0000-4000-8000-000000000002', true, 'Midweek', 2) $$, 'NET-58 switched on again');
select lives_ok($$ select public.set_live_status('b5000000-0000-4000-8000-000000000002', false) $$, 'NET-59 and off');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000020","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.network_overview('b5000000-0000-4000-8000-000000000001') where is_live), 0::bigint, 'NET-60 ending it turns the light off at once');

-- ------------------------------------------------------------------ the department MFA gate still applies to the network view
reset role;
insert into public.departments (id, organisation_id, name) values ('d5000000-0000-4000-8000-000000000001', 'b5000000-0000-4000-8000-000000000001', 'Admin');
insert into public.teams (id, organisation_id, name, department_id) values ('e5000000-0000-4000-8000-000000000001', 'b5000000-0000-4000-8000-000000000001', 'Admin Team', 'd5000000-0000-4000-8000-000000000001');
insert into public.team_memberships (organisation_id, team_id, membership_id) values ('b5000000-0000-4000-8000-000000000001', 'e5000000-0000-4000-8000-000000000001', 'c5000000-0000-4000-8000-000000000020');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000020","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select * from public.network_overview('b5000000-0000-4000-8000-000000000001') $$, '42501', null, 'NET-65 a department member with only a password cannot use the network view');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000020","role":"authenticated","aal":"aal2"}', true);
select is((select count(*) from public.network_overview('b5000000-0000-4000-8000-000000000001')), 3::bigint, 'NET-66 ...but can once the second factor is verified');

-- ------------------------------------------------------------------ leaving and removing
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000015","role":"authenticated","aal":"aal2"}', true);   -- Quentin, branch pastor
select throws_ok($$ select public.leave_church_group('b5000000-0000-4000-8000-000000000002') $$, '42501', null, 'NET-70 a branch pastor cannot take the church out of the network');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000018","role":"authenticated","aal":"aal2"}', true);   -- Tariq
select lives_ok($$ select public.leave_church_group('b5000000-0000-4000-8000-000000000002') $$, 'NET-71 the branch Owner leaves');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000020","role":"authenticated","aal":"aal2"}', true);
select is((select string_agg(church_name, ',' order by church_name) from public.network_overview('b5000000-0000-4000-8000-000000000001')), 'FD Bedford View,FD Vaal', 'NET-72 Boksburg disappears from the head office''s view immediately');
select is((select count(*) from public.network_cells('b5000000-0000-4000-8000-000000000001') where church_name = 'FD Boksburg'), 0::bigint, 'NET-73 and so do its cells');
select throws_ok($$ select * from public.network_cells('b5000000-0000-4000-8000-000000000001', 'b5000000-0000-4000-8000-000000000002') $$, '42501', null, 'NET-74 a former branch can no longer be queried');
select throws_ok($$ select public.remove_branch('b5000000-0000-4000-8000-000000000001', 'b5000000-0000-4000-8000-000000000003') $$, '42501', null, 'NET-75 a pastor cannot remove a branch');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000017","role":"authenticated","aal":"aal2"}', true);   -- Sam
select throws_ok($$ select public.leave_church_group('b5000000-0000-4000-8000-000000000001') $$, '23514', null, 'NET-76 a headquarters with branches cannot dissolve the network');
select throws_ok($$ select public.remove_branch('b5000000-0000-4000-8000-000000000001', 'b5000000-0000-4000-8000-000000000004') $$, '42501', null, 'NET-77 only linked branches can be removed');
select lives_ok($$ select public.remove_branch('b5000000-0000-4000-8000-000000000001', 'b5000000-0000-4000-8000-000000000003') $$, 'NET-78 the headquarters Owner removes Vaal');
select lives_ok($$ select public.leave_church_group('b5000000-0000-4000-8000-000000000001') $$, 'NET-79 and may then dissolve the empty network');
select is((select group_name from public.my_network('b5000000-0000-4000-8000-000000000001')), null, 'NET-80 the headquarters is an ordinary church again');
reset role;
select is((select count(*) from public.church_groups), 0::bigint, 'NET-81 the empty group row is gone');
select is((select count(*) >= 8 from public.audit_events where action like 'network.%'), true, 'NET-82 every link, unlink and invitation is in the audit log');

select * from finish();
rollback;
