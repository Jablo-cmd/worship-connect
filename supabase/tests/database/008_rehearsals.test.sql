-- RH-*: rehearsals, practice plans, RSVPs, attendance, notes and practice tasks (M-058).
-- Requires the synthetic seed users: alice 01 (owner), carol 03 (pastor), dan 04 (worship director), erin 06 (member), felix 07 (leader of Team T),
-- grace 08 (member of Team T), heidi 09 (other church), ivan 10 (member of Team T).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ------------------------------------------------------------------ fixtures (as the migration owner)
insert into public.organisations (id, name, slug, timezone) values
  ('b8000000-0000-4000-8000-000000000001', 'Rehearse One', 'rehearse-one-t8', 'Africa/Johannesburg'),
  ('b8000000-0000-4000-8000-000000000002', 'Rehearse Two', 'rehearse-two-t8', 'UTC');
insert into public.organisation_settings (organisation_id) values ('b8000000-0000-4000-8000-000000000001'), ('b8000000-0000-4000-8000-000000000002');
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('c8000000-0000-4000-8000-000000000001', 'b8000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice Owner'),
  ('c8000000-0000-4000-8000-000000000003', 'b8000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000003', 'Carol Pastor'),
  ('c8000000-0000-4000-8000-000000000004', 'b8000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'Dan Director'),
  ('c8000000-0000-4000-8000-000000000006', 'b8000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'Erin Outsider'),
  ('c8000000-0000-4000-8000-000000000007', 'b8000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000007', 'Felix TeamLeader'),
  ('c8000000-0000-4000-8000-000000000008', 'b8000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000008', 'Grace Singer'),
  ('c8000000-0000-4000-8000-000000000010', 'b8000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000010', 'Ivan Singer'),
  ('c8000000-0000-4000-8000-000000000009', 'b8000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000009', 'Heidi Other');
insert into public.teams (id, organisation_id, name, category) values
  ('e8000000-0000-4000-8000-000000000001', 'b8000000-0000-4000-8000-000000000001', 'Team T', 'choir'),
  ('e8000000-0000-4000-8000-000000000002', 'b8000000-0000-4000-8000-000000000001', 'Team U', 'band');
insert into public.team_memberships (organisation_id, team_id, membership_id) values
  ('b8000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000007'),
  ('b8000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000008'),
  ('b8000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000010');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on
    (r.system_key = 'owner' and m.display_name in ('Alice Owner', 'Heidi Other')) or (r.system_key = 'pastor' and m.display_name = 'Carol Pastor')
    or (r.system_key = 'worship_director' and m.display_name = 'Dan Director');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id, scope_type, team_id)
  select m.organisation_id, m.id, r.id, 'team', 'e8000000-0000-4000-8000-000000000001' from public.memberships m join public.roles r on r.system_key = 'choir_leader' where m.display_name = 'Felix TeamLeader';
insert into public.songs (id, organisation_id, title, default_key) values
  ('58000000-0000-4000-8000-000000000001', 'b8000000-0000-4000-8000-000000000001', 'Amazing Grace', 'G'),
  ('58000000-0000-4000-8000-000000000002', 'b8000000-0000-4000-8000-000000000001', 'Great Are You Lord', 'D');
-- a past rehearsal for attendance, a future one for the plan, and one for Team U
insert into public.rehearsals (id, organisation_id, team_id, title, starts_at, ends_at) values
  ('d8000000-0000-4000-8000-000000000001', 'b8000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000001', 'Past Thursday', now() - interval '3 hours', now() - interval '1 hour'),
  ('d8000000-0000-4000-8000-000000000003', 'b8000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000002', 'Team U practice', now() + interval '3 days', now() + interval '3 days 2 hours');
create temp table _s (k text, v uuid);
grant all on _s to authenticated;

-- ------------------------------------------------------------------ who may schedule
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin, member
select throws_ok($$ insert into public.rehearsals (organisation_id, team_id, title, starts_at, ends_at) values ('b8000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000001', 'Sneaky', now() + interval '2 days', now() + interval '2 days 2 hours') $$, '42501', null, 'RH-01 a member cannot schedule a rehearsal');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix, Team T leader
insert into public.rehearsals (organisation_id, team_id, title, starts_at, ends_at, agenda, location_text)
  values ('b8000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000001', 'Thursday practice', date_trunc('day', now()) + interval '5 days 16 hours', date_trunc('day', now()) + interval '5 days 18 hours', 'Warm-up, then Amazing Grace', 'Church hall');
insert into _s select 'r2', id from public.rehearsals where title = 'Thursday practice';
select is((select (status, timezone, created_by_membership_id = 'c8000000-0000-4000-8000-000000000007')::text from public.rehearsals where title = 'Thursday practice'), '(scheduled,Africa/Johannesburg,t)', 'RH-02 a team leader schedules a rehearsal for their team; zone and author are stamped');
select lives_ok($$ insert into public.rehearsals (organisation_id, team_id, title, starts_at, ends_at) values ('b8000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000001', 'Returning row', now() + interval '6 days', now() + interval '6 days 2 hours') returning id $$,
                'RH-02b the creator gets the new row back (INSERT ... RETURNING), which is what the app and PostgREST do');
select throws_ok($$ insert into public.rehearsals (organisation_id, team_id, title, starts_at, ends_at) values ('b8000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000002', 'Other team', now() + interval '2 days', now() + interval '2 days 2 hours') $$, '42501', null, 'RH-03 but not for another team');
select throws_ok($$ insert into public.rehearsals (organisation_id, title, starts_at, ends_at) values ('b8000000-0000-4000-8000-000000000001', 'Church-wide', now() + interval '2 days', now() + interval '2 days 2 hours') $$, '42501', null, 'RH-04 nor church-wide');
select throws_ok($$ update public.rehearsals set status = 'completed' where title = 'Thursday practice' $$, '42501', null, 'RH-05 status changes only through the functions');
select is((select string_agg(title, ',' order by title) from public.rehearsals), 'Past Thursday,Returning row,Thursday practice', 'RH-06 a team leader sees only their own team''s rehearsals');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan, worship director (organisation scope)
select is((select count(*) from public.rehearsals), 4::bigint, 'RH-07 a worship director sees every rehearsal');
select throws_ok($$ insert into public.rehearsals (organisation_id, title, starts_at, ends_at) values ('b8000000-0000-4000-8000-000000000001', 'Group-wide', now() + interval '9 days', now() + interval '9 days 2 hours') $$, '42501', null, 'RH-08 but cannot plan one (only a choir leader or band director plans rehearsals)');
select throws_ok($$ insert into public.rehearsals (organisation_id, team_id, title, starts_at, ends_at) values ('b8000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000001', 'Director plan', now() + interval '9 days', now() + interval '9 days 2 hours') $$, '42501', null, 'RH-08b not even for the choir team');

-- ------------------------------------------------------------------ people
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000008","role":"authenticated","aal":"aal1"}', true);   -- Grace
select is((select count(*) from public.rehearsals), 0::bigint, 'RH-10 Grace (a Team T member) sees nothing until she is invited');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix
select is((select public.add_rehearsal_participants((select v from _s where k = 'r2'), null, true)), 3, 'RH-11 inviting the whole team invites its 3 members');
select is((select public.add_rehearsal_participants((select v from _s where k = 'r2'), null, true)), 0, 'RH-12 inviting again adds nobody');
select throws_ok($$ select public.add_rehearsal_participants('d8000000-0000-4000-8000-000000000003', null, true) $$, '42501', null, 'RH-13 a team leader cannot invite people to another team''s rehearsal');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000008","role":"authenticated","aal":"aal1"}', true);   -- Grace
select is((select count(*) from public.rehearsals), 1::bigint, 'RH-14 once invited, Grace sees the rehearsal');
select is((select (title, song_count)::text from public.my_rehearsals('b8000000-0000-4000-8000-000000000001')), '("Thursday practice",0)', 'RH-15 and it is in her list');
select is((select count(*) from public.rehearsal_participants), 1::bigint, 'RH-16 she sees only her own invitation, not the other singers');
insert into _s select 'grace_p', id from public.rehearsal_participants;
select lives_ok($$ select public.rsvp_rehearsal((select v from _s where k = 'grace_p'), 'accepted') $$, 'RH-17 Grace accepts');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin, not invited
select is((select count(*) from public.rehearsals), 0::bigint, 'RH-18 a member who was not invited sees nothing');
select throws_ok($$ select public.rsvp_rehearsal((select v from _s where k = 'grace_p'), 'declined') $$, '42501', null, 'RH-19 and cannot answer for Grace');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix
select is((select string_agg(display_name || ':' || response_status, ',' order by display_name) from public.rehearsal_participants p join public.memberships m on m.id = p.membership_id where p.rehearsal_id = (select v from _s where k = 'r2')),
          'Felix TeamLeader:pending,Grace Singer:accepted,Ivan Singer:pending', 'RH-20 the leader sees who has replied; silence shows as pending, never as a yes');
select lives_ok($$ select public.rsvp_rehearsal((select id from public.rehearsal_participants where membership_id = 'c8000000-0000-4000-8000-000000000010' and rehearsal_id = (select v from _s where k = 'r2')), 'tentative') $$, 'RH-21 the leader records Ivan''s phone answer');
select is((select responded_by_membership_id = 'c8000000-0000-4000-8000-000000000007' from public.rehearsal_participants where membership_id = 'c8000000-0000-4000-8000-000000000010' and rehearsal_id = (select v from _s where k = 'r2')), true, 'RH-22 and the row says the leader answered');

-- ------------------------------------------------------------------ practice plan and notes
select lives_ok($$ select public.add_rehearsal_song((select v from _s where k = 'r2'), '58000000-0000-4000-8000-000000000001', null, 'Bridge harmonies', 20) $$, 'RH-30 add a song to the practice plan');
select lives_ok($$ select public.add_rehearsal_song((select v from _s where k = 'r2'), '58000000-0000-4000-8000-000000000002') $$, 'RH-31 and a second');
select throws_ok($$ select public.add_rehearsal_song((select v from _s where k = 'r2'), '58000000-0000-4000-8000-000000000001') $$, '23505', null, 'RH-32 the same song twice is refused');
select lives_ok($$ select public.move_rehearsal_song((select id from public.rehearsal_songs where song_id = '58000000-0000-4000-8000-000000000002'), -1) $$, 'RH-33 reorder the plan');
select is((select string_agg(s.title, ' > ' order by rs.position) from public.rehearsal_songs rs join public.songs s on s.id = rs.song_id where rs.rehearsal_id = (select v from _s where k = 'r2')), 'Great Are You Lord > Amazing Grace', 'RH-34 the order changed');
select throws_ok($$ select public.copy_service_songs_to_rehearsal((select v from _s where k = 'r2')) $$, '42501', null, 'RH-35 copying a service''s songs needs a linked service (and access to it)');
insert into public.rehearsal_notes (organisation_id, rehearsal_id, kind, body, visibility) values
  ('b8000000-0000-4000-8000-000000000001', (select v from _s where k = 'r2'), 'note', 'Bring your folders', 'participants'),
  ('b8000000-0000-4000-8000-000000000001', (select v from _s where k = 'r2'), 'issue', 'Altos are weak on the bridge (leaders only)', 'leaders');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000008","role":"authenticated","aal":"aal1"}', true);   -- Grace
select is((select count(*) from public.rehearsal_notes), 1::bigint, 'RH-36 a participant reads only the notes meant for participants');
select is((select count(*) from public.rehearsal_songs), 2::bigint, 'RH-37 and sees the practice plan');
select throws_ok($$ insert into public.rehearsal_notes (organisation_id, rehearsal_id, body) values ('b8000000-0000-4000-8000-000000000001', (select v from _s where k = 'r2'), 'hax') $$, '42501', null, 'RH-38 but cannot write notes');
select throws_ok($$ select public.add_rehearsal_song((select v from _s where k = 'r2'), '58000000-0000-4000-8000-000000000001') $$, '42501', null, 'RH-39 or change the plan');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);   -- Carol, pastor
select is((select count(*) from public.rehearsal_notes), 2::bigint, 'RH-40 a pastor (rehearsals.view) reads every note');

-- linking a service and copying its songs (director only)
reset role;
insert into public.services (id, organisation_id, title, starts_at, ends_at) values ('f8000000-0000-4000-8000-000000000001', 'b8000000-0000-4000-8000-000000000001', 'Sunday', now() + interval '8 days', now() + interval '8 days 2 hours');
insert into public.service_programme_items (id, organisation_id, service_id, position, item_type, title) values ('f8000000-0000-4000-8000-0000000000a1', 'b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000001', 1, 'song', 'Amazing Grace');
insert into public.service_songs (organisation_id, service_id, programme_item_id, song_id) values ('b8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-000000000001', 'f8000000-0000-4000-8000-0000000000a1', '58000000-0000-4000-8000-000000000001');
update public.rehearsals set service_id = 'f8000000-0000-4000-8000-000000000001' where id = (select v from _s where k = 'r2');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix cannot read the service's working copy
select throws_ok($$ select public.copy_service_songs_to_rehearsal((select v from _s where k = 'r2')) $$, '42501', null, 'RH-41 a team leader cannot copy from a service whose working copy they cannot read');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan can
select throws_ok($$ select public.copy_service_songs_to_rehearsal((select v from _s where k = 'r2')) $$, '42501', null, 'RH-42 a worship director can no longer change a rehearsal plan (planning is for the choir leader or band director)');

-- ------------------------------------------------------------------ attendance (the past rehearsal)
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix
select public.add_rehearsal_participants('d8000000-0000-4000-8000-000000000001', null, true);
select lives_ok($$ select public.record_attendance('d8000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000008', 'late', now() - interval '2 hours 40 minutes') $$, 'RH-50 the leader marks Grace late');
select lives_ok($$ select public.record_attendance('d8000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000010', 'excused') $$, 'RH-51 and Ivan excused');
select throws_ok($$ select public.record_attendance('d8000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000006', 'present') $$, '42501', null, 'RH-52 someone who is not a participant cannot be marked');
select throws_ok($$ select public.record_attendance((select v from _s where k = 'r2'), 'c8000000-0000-4000-8000-000000000008', 'present') $$, '23514', null, 'RH-53 a rehearsal that has not started cannot have attendance');
select throws_ok($$ select public.record_attendance('d8000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000008', 'sick') $$, '22023', null, 'RH-54 only present, late, absent or excused exist');
select is((select public.mark_all_present('d8000000-0000-4000-8000-000000000001')), 1, 'RH-55 "mark everyone present" fills only the person not yet recorded (Felix)');
select lives_ok($$ select public.record_attendance('d8000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000008', 'present') $$, 'RH-56 a correction (late to present)');
select is((select (status, corrected_at is not null)::text from public.attendance_records where membership_id = 'c8000000-0000-4000-8000-000000000008'), '(present,t)', 'RH-57 is recorded as a correction');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000008","role":"authenticated","aal":"aal1"}', true);   -- Grace
select is((select count(*) from public.attendance_records), 1::bigint, 'RH-58 a member sees only their own attendance record');
select throws_ok($$ select public.record_attendance('d8000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000008', 'present') $$, '42501', null, 'RH-59 and cannot record their own');
select throws_ok($$ select * from public.rehearsal_attendance_summary('b8000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000001') $$, '42501', null, 'RH-60 or read the team summary');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);   -- Carol, pastor
select is((select count(*) from public.attendance_records), 3::bigint, 'RH-61 a pastor (attendance.view) reads everyone''s');
select throws_ok($$ select public.record_attendance('d8000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000008', 'absent') $$, '42501', null, 'RH-62 but cannot record (attendance.record is the leader''s)');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix
select is((select (display_name, rehearsals, present, excused, absent)::text from public.rehearsal_attendance_summary('b8000000-0000-4000-8000-000000000001', 'e8000000-0000-4000-8000-000000000001') where display_name = 'Ivan Singer'), '("Ivan Singer",1,0,1,0)', 'RH-63 the summary shows Ivan as excused, not absent');
reset role;
select is((select count(*) >= 3 from public.audit_events where action = 'attendance_records.updated' or action = 'attendance_records.created'), true, 'RH-64 attendance changes, with old and new status, are in the audit log');
set local role authenticated;

-- ------------------------------------------------------------------ practice tasks
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix
insert into _s select 'task', public.create_practice_task((select v from _s where k = 'r2'), 'Learn the alto line', 'Bars 17 to 32', now() + interval '4 days', '58000000-0000-4000-8000-000000000001', array['c8000000-0000-4000-8000-000000000008'::uuid]);
select is((select count(*) from public.task_assignees where task_id = (select v from _s where k = 'task')), 1::bigint, 'RH-70 a practice task goes to the chosen participant only');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000008","role":"authenticated","aal":"aal1"}', true);   -- Grace
select is((select title from public.my_tasks('b8000000-0000-4000-8000-000000000001')), 'Learn the alto line', 'RH-71 Grace sees it in "what to practise"');
select lives_ok($$ select public.update_my_task((select v from _s where k = 'task'), 'done', 'Learned it') $$, 'RH-72 and marks it done');
select is((select count(*) from public.my_tasks('b8000000-0000-4000-8000-000000000001')), 0::bigint, 'RH-73 it leaves her list');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000010","role":"authenticated","aal":"aal1"}', true);   -- Ivan (participant, not assigned)
select is((select count(*) from public.tasks) + (select count(*) from public.task_assignees), 0::bigint, 'RH-74 someone not assigned sees neither the task nor its progress');
select throws_ok($$ select public.update_my_task((select v from _s where k = 'task'), 'done') $$, '42501', null, 'RH-75 and cannot update it');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix
select is((select status from public.task_assignees where task_id = (select v from _s where k = 'task')), 'done', 'RH-76 the leader sees the progress');
select lives_ok($$ select public.close_task((select v from _s where k = 'task')) $$, 'RH-77 and can close the task');
select throws_ok($$ select public.create_practice_task('d8000000-0000-4000-8000-000000000003', 'Not yours') $$, '42501', null, 'RH-78 a team leader cannot create tasks for another team''s rehearsal');

-- ------------------------------------------------------------------ repeat, cancel, complete
select is((select public.repeat_rehearsal((select v from _s where k = 'r2'), 2)), 2, 'RH-80 repeat weekly for two more weeks');
select is((select count(*) from public.rehearsals where title = 'Thursday practice'), 3::bigint, 'RH-81 three Thursdays now exist');
select is((select (count(distinct starts_at at time zone 'Africa/Johannesburg'::text) , max((starts_at at time zone 'Africa/Johannesburg')::time) = min((starts_at at time zone 'Africa/Johannesburg')::time))::text from public.rehearsals where title = 'Thursday practice'), '(3,t)', 'RH-82 each at the same wall-clock time in the church''s zone');
select is((select (count(*), count(*) filter (where response_status = 'pending'))::text from public.rehearsal_participants where rehearsal_id in (select id from public.rehearsals where title = 'Thursday practice' and id <> (select v from _s where k = 'r2'))), '(6,6)', 'RH-83 copies carry the people, with nobody pre-answered');
select is((select count(*) from public.rehearsal_songs where rehearsal_id in (select id from public.rehearsals where title = 'Thursday practice' and id <> (select v from _s where k = 'r2'))), 4::bigint, 'RH-84 and the practice plan');
select lives_ok($$ select public.cancel_rehearsal((select v from _s where k = 'r2'), 'Hall booked') $$, 'RH-85 cancel one');
select throws_ok($$ select public.add_rehearsal_song((select v from _s where k = 'r2'), '58000000-0000-4000-8000-000000000001') $$, '42501', null, 'RH-86 a cancelled rehearsal is locked');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000008","role":"authenticated","aal":"aal1"}', true);   -- Grace
select is((select (status, cancel_reason)::text from public.rehearsals where id = (select v from _s where k = 'r2')), '(cancelled,"Hall booked")', 'RH-87 participants see that it is cancelled and why');
select throws_ok($$ select public.rsvp_rehearsal((select v from _s where k = 'grace_p'), 'accepted') $$, '23514', null, 'RH-88 and cannot reply to it');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.restore_rehearsal((select v from _s where k = 'r2')) $$, 'RH-89 it can be restored');
select lives_ok($$ select public.complete_rehearsal('d8000000-0000-4000-8000-000000000001') $$, 'RH-90 the past rehearsal is marked completed');
select throws_ok($$ select public.cancel_rehearsal('d8000000-0000-4000-8000-000000000001') $$, '23514', null, 'RH-91 a completed rehearsal cannot be cancelled');
select lives_ok($$ select public.record_attendance('d8000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000010', 'absent') $$, 'RH-92 but attendance can still be corrected after completion');

-- ------------------------------------------------------------------ another church
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000009","role":"authenticated","aal":"aal1"}', true);   -- Heidi
select is((select count(*) from public.rehearsals) + (select count(*) from public.rehearsal_participants) + (select count(*) from public.attendance_records) + (select count(*) from public.tasks), 0::bigint, 'RH-95 another church sees none of it');
select throws_ok($$ select public.record_attendance('d8000000-0000-4000-8000-000000000001', 'c8000000-0000-4000-8000-000000000008', 'present') $$, '42501', null, 'RH-96 cannot record attendance');
select throws_ok($$ select public.add_rehearsal_participants('d8000000-0000-4000-8000-000000000001', array['c8000000-0000-4000-8000-000000000009'::uuid]) $$, '42501', null, 'RH-97 or invite people');
select throws_ok($$ select public.repeat_rehearsal('d8000000-0000-4000-8000-000000000001', 1) $$, '42501', null, 'RH-98 or copy a rehearsal');

select * from finish();
rollback;
