begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ------------------------------------------------------------------ fixtures (synthetic seed users; run as the migration owner)
insert into public.organisations (id, name, slug, timezone) values ('ba000000-0000-4000-8000-000000000001', 'Choir One', 'choir-one-ca', 'Africa/Johannesburg'), ('ba000000-0000-4000-8000-000000000002', 'Choir Two', 'choir-two-ca', 'UTC');
insert into public.organisation_settings (organisation_id) values ('ba000000-0000-4000-8000-000000000001'), ('ba000000-0000-4000-8000-000000000002');
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('ca000000-0000-4000-8000-000000000001', 'ba000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice Owner'),
  ('ca000000-0000-4000-8000-000000000003', 'ba000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000003', 'Carol Pastor'),
  ('ca000000-0000-4000-8000-000000000004', 'ba000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'Dan Director'),
  ('ca000000-0000-4000-8000-000000000006', 'ba000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'Erin Member'),
  ('ca000000-0000-4000-8000-000000000007', 'ba000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000007', 'Felix TeamLeader'),
  ('ca000000-0000-4000-8000-000000000008', 'ba000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000008', 'Grace Singer'),
  ('ca000000-0000-4000-8000-000000000010', 'ba000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000010', 'Ivan Singer'),
  ('ca000000-0000-4000-8000-000000000009', 'ba000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000009', 'Heidi Other');
insert into public.teams (id, organisation_id, name) values ('ea000000-0000-4000-8000-000000000001', 'ba000000-0000-4000-8000-000000000001', 'Team T'), ('ea000000-0000-4000-8000-000000000002', 'ba000000-0000-4000-8000-000000000001', 'Team U');
insert into public.team_memberships (organisation_id, team_id, membership_id) values
  ('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 'ca000000-0000-4000-8000-000000000007'), ('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 'ca000000-0000-4000-8000-000000000008'), ('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 'ca000000-0000-4000-8000-000000000010');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on
    (r.system_key = 'owner' and m.display_name in ('Alice Owner', 'Heidi Other')) or (r.system_key = 'pastor' and m.display_name = 'Carol Pastor')
    or (r.system_key = 'worship_director' and m.display_name = 'Dan Director');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id, scope_type, team_id)
  select m.organisation_id, m.id, r.id, 'team', 'ea000000-0000-4000-8000-000000000001' from public.memberships m join public.roles r on r.system_key = 'team_leader' where m.display_name = 'Felix TeamLeader';
create temp table _s (k text, v uuid);
grant all on _s to authenticated;
create function pg_temp.as_user(n text) returns void language sql as $$ select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000' || n || '","role":"authenticated","aal":"aal1"}', true) $$;
grant execute on function pg_temp.as_user(text) to authenticated;

-- AS-*: attendance consistency scores (M-063). Hand-computed expectations:
--   Grace on 5 past rehearsals + 1 cancelled + 1 future: present, present, late, absent, excused  -> counted 4, score round((200+60)/4) = 65, 'irregular', streak 0
--   Ivan: present x4, then nothing recorded                                                       -> counted 4, score 100, 'consistent', streak 4, not_recorded 1
-- Excused, cancelled, future and unrecorded rehearsals never count against anyone.

insert into public.rehearsals (id, organisation_id, team_id, title, starts_at, ends_at, status, cancelled_at) values
  ('da000000-0000-4000-8000-000000000001', 'ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 'R1', now() - interval '20 days', now() - interval '20 days' + interval '2 hours', 'scheduled', null),
  ('da000000-0000-4000-8000-000000000002', 'ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 'R2', now() - interval '15 days', now() - interval '15 days' + interval '2 hours', 'scheduled', null),
  ('da000000-0000-4000-8000-000000000003', 'ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 'R3', now() - interval '10 days', now() - interval '10 days' + interval '2 hours', 'scheduled', null),
  ('da000000-0000-4000-8000-000000000004', 'ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 'R4', now() - interval '5 days', now() - interval '5 days' + interval '2 hours', 'scheduled', null),
  ('da000000-0000-4000-8000-000000000005', 'ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 'R5', now() - interval '2 days', now() - interval '2 days' + interval '2 hours', 'scheduled', null),
  ('da000000-0000-4000-8000-000000000006', 'ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 'Cancelled', now() - interval '3 days', now() - interval '3 days' + interval '2 hours', 'cancelled', now() - interval '4 days'),
  ('da000000-0000-4000-8000-000000000007', 'ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 'Future', now() + interval '3 days', now() + interval '3 days' + interval '2 hours', 'scheduled', null);
insert into public.rehearsal_participants (organisation_id, rehearsal_id, membership_id)
  select 'ba000000-0000-4000-8000-000000000001', r.id, m.id from public.rehearsals r cross join public.memberships m where r.organisation_id = 'ba000000-0000-4000-8000-000000000001' and m.id in ('ca000000-0000-4000-8000-000000000008', 'ca000000-0000-4000-8000-000000000010');
insert into public.attendance_records (organisation_id, membership_id, rehearsal_id, status, recorded_by_membership_id)
  select 'ba000000-0000-4000-8000-000000000001', m, r, s, 'ca000000-0000-4000-8000-000000000007' from (values
    ('ca000000-0000-4000-8000-000000000008'::uuid, 'da000000-0000-4000-8000-000000000001'::uuid, 'present'), ('ca000000-0000-4000-8000-000000000008', 'da000000-0000-4000-8000-000000000002', 'present'),
    ('ca000000-0000-4000-8000-000000000008', 'da000000-0000-4000-8000-000000000003', 'late'), ('ca000000-0000-4000-8000-000000000008', 'da000000-0000-4000-8000-000000000004', 'absent'),
    ('ca000000-0000-4000-8000-000000000008', 'da000000-0000-4000-8000-000000000005', 'excused'), ('ca000000-0000-4000-8000-000000000008', 'da000000-0000-4000-8000-000000000006', 'absent'),
    ('ca000000-0000-4000-8000-000000000010', 'da000000-0000-4000-8000-000000000001', 'present'), ('ca000000-0000-4000-8000-000000000010', 'da000000-0000-4000-8000-000000000002', 'present'),
    ('ca000000-0000-4000-8000-000000000010', 'da000000-0000-4000-8000-000000000003', 'present'), ('ca000000-0000-4000-8000-000000000010', 'da000000-0000-4000-8000-000000000004', 'present')) v(m, r, s);

set local role authenticated;
select pg_temp.as_user('07');   -- Felix leads Team T (attendance.view and record at team scope)
select is((select string_agg(display_name || ':' || score || ':' || band, ',' order by score desc) from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', current_date - 90)),
          'Ivan Singer:100:consistent,Grace Singer:65:irregular', 'AS-01 the leader sees both singers, scored by present = 100, late = 60, absent = 0');
select is((select (rehearsals, counted, present, late, absent, excused, not_recorded)::text from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', current_date - 90) where display_name = 'Grace Singer'),
          '(5,4,2,1,1,1,0)', 'AS-02 Grace: 5 rehearsals counted, 4 scored; the excused one and the cancelled one count for nothing');
select is((select (rehearsals, counted, present, not_recorded)::text from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', current_date - 90) where display_name = 'Ivan Singer'),
          '(5,4,4,1)', 'AS-03 Ivan: an unrecorded rehearsal is "not recorded", never an absence');
select is((select streak from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', current_date - 90) where display_name = 'Ivan Singer'), 4, 'AS-04 Ivan''s streak is every scored rehearsal');
select is((select streak from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', current_date - 90) where display_name = 'Grace Singer'), 0, 'AS-05 Grace''s latest scored rehearsal was an absence, so her streak is 0');
select is((select recent::text from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', current_date - 90) where display_name = 'Grace Singer'), '{excused,absent,late,present,present}', 'AS-06 the last five outcomes, newest first');
select is((select recent::text from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', current_date - 90) where display_name = 'Ivan Singer'), '{none,present,present,present,present}', 'AS-07 and "none" for an unrecorded one');
select is((select (counted, score, band)::text from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', current_date - 7) where display_name = 'Grace Singer'), '(1,0,new)', 'AS-08 fewer than 3 scored rehearsals is "new", not a verdict');
select is((select count(*) from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', current_date + 1)), 0::bigint, 'AS-09 a period with no past rehearsals has no rows');

select throws_ok($$ select * from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', null, current_date - 90) $$, '42501', null, 'AS-10 a team leader cannot ask for the whole organisation');
select throws_ok($$ select * from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000002', current_date - 90) $$, '42501', null, 'AS-11 nor for another team');
select is((select count(*) from public.register_overview('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 30)), 5::bigint, 'AS-12 the register lists the 5 past rehearsals (not the cancelled or future one)');
select is((select string_agg(title || ':' || participants || ':' || marked, ',' order by starts_at) from public.register_overview('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 30)),
          'R1:2:2,R2:2:2,R3:2:2,R4:2:2,R5:2:1', 'AS-13 with how much of each register is filled in');
select is((select count(*) from public.register_overview('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 10)), 3::bigint, 'AS-14 the window can be narrowed to the last 10 days');
select throws_ok($$ select * from public.register_overview('ba000000-0000-4000-8000-000000000001', null, 30) $$, '42501', null, 'AS-15 the register needs a team');

select pg_temp.as_user('04');   -- Dan, worship director (organisation scope)
select is((select count(*) from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', null, current_date - 90)), 2::bigint, 'AS-16 a director with organisation scope may score the whole organisation');
select is((select count(*) from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', current_date - 90)), 2::bigint, 'AS-17 or one team');

select pg_temp.as_user('08');   -- Grace
select is((select count(*) from public.my_attendance('ba000000-0000-4000-8000-000000000001', current_date - 90)), 1::bigint, 'AS-18 a singer gets exactly one row: their own');
select is((select (display_name, score, band)::text from public.my_attendance('ba000000-0000-4000-8000-000000000001', current_date - 90)), '("Grace Singer",65,irregular)', 'AS-19 which is Grace''s own score');
select throws_ok($$ select * from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', current_date - 90) $$, '42501', null, 'AS-20 but she cannot see her teammates'' scores');
select throws_ok($$ select * from public.register_overview('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 30) $$, '42501', null, 'AS-21 or the register');
select is((select count(*) from public.attendance_records where membership_id = 'ca000000-0000-4000-8000-000000000010'), 0::bigint, 'AS-22 and the underlying records of others stay hidden (RLS)');

select pg_temp.as_user('06');   -- Erin, in no rehearsal
select is((select count(*) from public.my_attendance('ba000000-0000-4000-8000-000000000001', current_date - 90)), 0::bigint, 'AS-23 a member who is in no rehearsal has no score');

select pg_temp.as_user('09');   -- Heidi, other organisation
select throws_ok($$ select * from public.my_attendance('ba000000-0000-4000-8000-000000000001', current_date - 90) $$, '42501', null, 'AS-24 another organisation cannot ask');
select throws_ok($$ select * from public.team_attendance_scores('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', current_date - 90) $$, '42501', null, 'AS-25 nor score someone else''s team');
select throws_ok($$ select * from public.register_overview('ba000000-0000-4000-8000-000000000001', 'ea000000-0000-4000-8000-000000000001', 30) $$, '42501', null, 'AS-26 nor read the register');

select pg_temp.as_user('04');
select throws_ok($$ select * from private.attendance_scores('ba000000-0000-4000-8000-000000000001', null, current_date - 90, null) $$, '42501', null, 'AS-27 the unrestricted scoring helper is not callable by clients');
select * from finish();
rollback;
