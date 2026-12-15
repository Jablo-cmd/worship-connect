begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ------------------------------------------------------------------ fixtures (synthetic seed users; run as the migration owner)
insert into public.organisations (id, name, slug, timezone) values ('bb000000-0000-4000-8000-000000000001', 'Choir One', 'choir-one-cb', 'Africa/Johannesburg'), ('bb000000-0000-4000-8000-000000000002', 'Choir Two', 'choir-two-cb', 'UTC');
insert into public.organisation_settings (organisation_id) values ('bb000000-0000-4000-8000-000000000001'), ('bb000000-0000-4000-8000-000000000002');
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('cb000000-0000-4000-8000-000000000001', 'bb000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice Owner'),
  ('cb000000-0000-4000-8000-000000000003', 'bb000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000003', 'Carol Pastor'),
  ('cb000000-0000-4000-8000-000000000004', 'bb000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'Dan Director'),
  ('cb000000-0000-4000-8000-000000000006', 'bb000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'Erin Member'),
  ('cb000000-0000-4000-8000-000000000007', 'bb000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000007', 'Felix TeamLeader'),
  ('cb000000-0000-4000-8000-000000000008', 'bb000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000008', 'Grace Singer'),
  ('cb000000-0000-4000-8000-000000000010', 'bb000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000010', 'Ivan Singer'),
  ('cb000000-0000-4000-8000-000000000009', 'bb000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000009', 'Heidi Other');
insert into public.teams (id, organisation_id, name, category) values ('eb000000-0000-4000-8000-000000000001', 'bb000000-0000-4000-8000-000000000001', 'Team T', 'choir'), ('eb000000-0000-4000-8000-000000000002', 'bb000000-0000-4000-8000-000000000001', 'Team U', 'band');
insert into public.team_memberships (organisation_id, team_id, membership_id) values
  ('bb000000-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-000000000001', 'cb000000-0000-4000-8000-000000000007'), ('bb000000-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-000000000001', 'cb000000-0000-4000-8000-000000000008'), ('bb000000-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-000000000001', 'cb000000-0000-4000-8000-000000000010');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on
    (r.system_key = 'owner' and m.display_name in ('Alice Owner', 'Heidi Other')) or (r.system_key = 'pastor' and m.display_name = 'Carol Pastor')
    or (r.system_key = 'worship_director' and m.display_name = 'Dan Director');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id, scope_type, team_id)
  select m.organisation_id, m.id, r.id, 'team', 'eb000000-0000-4000-8000-000000000001' from public.memberships m join public.roles r on r.system_key = 'choir_leader' where m.display_name in ('Felix TeamLeader', 'Dan Director');
create temp table _s (k text, v uuid);
grant all on _s to authenticated;
create function pg_temp.as_user(n text) returns void language sql as $$ select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000' || n || '","role":"authenticated","aal":"aal1"}', true) $$;
grant execute on function pg_temp.as_user(text) to authenticated;

-- IV-*: Phase 0 corrections (M-066): whole-organisation invitations, atomic create_rehearsal, selected-team invitations, announcement publishing.
-- The organisation has 7 active members (01 03 04 06 07 08 10); Team T = 07 08 10.

set local role authenticated;
select pg_temp.as_user('04');   -- Dan, worship director with organisation scope
insert into _s select 'org', rehearsal_id from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-000000000001', null, 'Whole choir night', now() + interval '4 days', now() + interval '4 days 2 hours', 'Main hall', 'Warm-ups', 'Learn the bridge', 'team');
select is((select count(*) from public.rehearsal_participants where rehearsal_id = (select v from _s where k = 'org')), 3::bigint, 'IV-01 a team rehearsal invites the team''s 3 members (organisation-wide rehearsals can no longer be planned)');
select is((select (location_text, agenda, objectives, team_id is not null, status)::text from public.rehearsals where id = (select v from _s where k = 'org')), '("Main hall",Warm-ups,"Learn the bridge",t,scheduled)', 'IV-02 and keeps every detail');
select is((select invited from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-000000000001', null, 'Second org-wide', now() + interval '6 days', now() + interval '6 days 2 hours', null, null, null, 'team')), 3, 'IV-03 the function reports how many were invited');
select is((select public.add_rehearsal_participants((select v from _s where k = 'org'), null, true)), 0, 'IV-04 inviting again adds nobody (no duplicates)');
select is((select invited from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-000000000001', null, 'Nobody yet', now() + interval '8 days', now() + interval '8 days 2 hours', null, null, null, 'none')), 0, 'IV-05 audience "none" creates it without invitations');

select pg_temp.as_user('08');   -- Grace, plain member of Team T: invited through the team rehearsal
select is((select count(*) from public.rehearsals where title = 'Whole choir night'), 1::bigint, 'IV-06 a plain member SEES the rehearsal her team was invited to');
select is((select count(*) from public.rehearsals where title = 'Nobody yet'), 0::bigint, 'IV-07 but not one nobody was invited to');
select is((select count(*) from public.my_rehearsals('bb000000-0000-4000-8000-000000000001') where title = 'Whole choir night'), 1::bigint, 'IV-08 and it is in her list');
select pg_temp.as_user('06');   -- Erin, plain member outside Team T
select is((select count(*) from public.rehearsals where title = 'Whole choir night'), 0::bigint, 'IV-08b a member outside the team does not see it');
select throws_ok($$ select * from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', null, null, 'Sneaky', now() + interval '2 days', now() + interval '2 days 2 hours', null, null, null, 'organisation') $$, '42501', null, 'IV-09 a plain member cannot create one');
select pg_temp.as_user('09');   -- Heidi, other organisation
select is((select count(*) from public.rehearsals), 0::bigint, 'IV-10 another organisation sees none of it');
select throws_ok($$ select * from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', null, null, 'Cross-tenant', now() + interval '2 days', now() + interval '2 days 2 hours', null, null, null, 'organisation') $$, '42501', null, 'IV-11 and cannot create into this organisation');

select pg_temp.as_user('07');   -- Felix, leader of Team T only
insert into _s select 'team', rehearsal_id from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-000000000001', null, 'Team T practice', now() + interval '5 days', now() + interval '5 days 2 hours', 'Room 2', null, null, 'team');
select is((select count(*) from public.rehearsal_participants where rehearsal_id = (select v from _s where k = 'team')), 3::bigint, 'IV-12 a selected-team rehearsal invites exactly that team''s 3 members');
select is((select string_agg(m.display_name, ',' order by m.display_name) from public.rehearsal_participants p join public.memberships m on m.id = p.membership_id where p.rehearsal_id = (select v from _s where k = 'team')), 'Felix TeamLeader,Grace Singer,Ivan Singer', 'IV-13 who are Felix, Grace and Ivan');
select throws_ok($$ select * from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-000000000002', null, 'Other team', now() + interval '5 days', now() + interval '5 days 2 hours', null, null, null, 'team') $$, '42501', null, 'IV-14 a team leader cannot create for another team');
select throws_ok($$ select * from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', null, null, 'Org-wide by team leader', now() + interval '5 days', now() + interval '5 days 2 hours', null, null, null, 'organisation') $$, '42501', null, 'IV-15 nor for the whole organisation');
select throws_ok($$ select * from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-000000000002', null, 'Wrong team', now() + interval '5 days', now() + interval '5 days 2 hours', null, null, null, 'team') $$, '42501', null, 'IV-16 and a leader of one team cannot plan for another');
select throws_ok($$ select * from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-000000000001', null, 'Mixed', now() + interval '5 days', now() + interval '5 days 2 hours', null, null, null, 'organisation') $$, '22023', null, 'IV-17 "organisation" with a team selected is refused');
select throws_ok($$ select * from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', null, null, 'No team', now() + interval '5 days', now() + interval '5 days 2 hours', null, null, null, 'team') $$, '22023', null, 'IV-18 "team" with no team is refused');
select throws_ok($$ select * from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-000000000001', null, 'Bad audience', now() + interval '5 days', now() + interval '5 days 2 hours', null, null, null, 'everyone') $$, '22023', null, 'IV-19 an unknown audience is refused');

-- Atomic: a failure leaves nothing behind
select throws_ok($$ select * from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-000000000001', null, 'Ends before it starts', now() + interval '5 days', now() + interval '4 days', null, null, null, 'team') $$, '23514', null, 'IV-20 a rehearsal that ends before it starts is refused');
select throws_ok($$ select * from public.create_rehearsal('bb000000-0000-4000-8000-000000000001', 'eb000000-0000-4000-8000-000000000001', '99999999-0000-4000-8000-000000000099', 'Bad service', now() + interval '5 days', now() + interval '5 days 2 hours', null, null, null, 'team') $$, '23503', null, 'IV-21 a service that does not exist is refused');
select pg_temp.as_user('04');
select is((select count(*) from public.rehearsals where title in ('Ends before it starts', 'Bad service')), 0::bigint, 'IV-22 and neither left a half-created rehearsal behind');
select is((select count(*) from public.rehearsals where title in ('Whole choir night', 'Second org-wide', 'Nobody yet', 'Team T practice')), 4::bigint, 'IV-23 while the four good ones exist');

-- Announcement publishing (M-066 fix)
select pg_temp.as_user('04');
insert into _s select 'vocals', id from public.spaces where name = 'Vocals' and organisation_id = 'bb000000-0000-4000-8000-000000000001';
select is((select (select count(*) from public.space_members where space_id = (select v from _s where k = 'vocals')))::int, 0, 'IV-30 precondition: the seeded Vocals space has no members, so the director is not in it');
select lives_ok($$ select public.post_announcement('bb000000-0000-4000-8000-000000000001', (select v from _s where k = 'vocals'), 'Alto call', 'Bring pencils', false, false, null) $$, 'IV-31 a director with announcements.publish posts to Vocals without joining it first');
select is((select count(*) from public.announcements where title = 'Alto call'), 0::bigint, 'IV-32 reading is unchanged: someone outside the space still cannot read it (the director is not a member)');
select pg_temp.as_user('08');
select throws_ok($$ select public.add_team_to_space((select v from _s where k = 'vocals'), 'eb000000-0000-4000-8000-000000000001') $$, '42501', null, 'IV-33 a plain member still cannot add people to a space');
select throws_ok($$ select public.post_announcement('bb000000-0000-4000-8000-000000000001', (select v from _s where k = 'vocals'), 'x', 'y', false, false, null) $$, '42501', null, 'IV-34 a plain member (not a publisher) still cannot post to a group space');
select pg_temp.as_user('06');
select throws_ok($$ select public.post_announcement('bb000000-0000-4000-8000-000000000001', (select v from _s where k = 'vocals'), 'x', 'y', false, false, null) $$, '42501', null, 'IV-35 neither can a member who is not in it');
select pg_temp.as_user('09');
select throws_ok($$ select public.post_announcement('bb000000-0000-4000-8000-000000000001', (select v from _s where k = 'vocals'), 'x', 'y', false, false, null) $$, '42501', null, 'IV-36 and another organisation cannot post into this one''s space');
select pg_temp.as_user('04');
insert into _s select 'band', id from public.spaces where name = 'Band' and organisation_id = 'bb000000-0000-4000-8000-000000000001';
select lives_ok($$ select public.archive_space((select v from _s where k = 'band')) $$, 'IV-37 (setup) archive the Band space');
select throws_ok($$ select public.post_announcement('bb000000-0000-4000-8000-000000000001', (select v from _s where k = 'band'), 'x', 'y', false, false, null) $$, '42501', null, 'IV-38 nobody can post into an archived space');

select * from finish();
rollback;
