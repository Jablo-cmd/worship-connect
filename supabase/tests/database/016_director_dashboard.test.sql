begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ------------------------------------------------------------------ fixtures (synthetic seed users; run as the migration owner)
insert into public.organisations (id, name, slug, timezone) values ('bc000000-0000-4000-8000-000000000001', 'Choir One', 'choir-one-cc', 'Africa/Johannesburg'), ('bc000000-0000-4000-8000-000000000002', 'Choir Two', 'choir-two-cc', 'UTC');
insert into public.organisation_settings (organisation_id) values ('bc000000-0000-4000-8000-000000000001'), ('bc000000-0000-4000-8000-000000000002');
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('cc000000-0000-4000-8000-000000000001', 'bc000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice Owner'),
  ('cc000000-0000-4000-8000-000000000003', 'bc000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000003', 'Carol Pastor'),
  ('cc000000-0000-4000-8000-000000000004', 'bc000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'Dan Director'),
  ('cc000000-0000-4000-8000-000000000006', 'bc000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'Erin Member'),
  ('cc000000-0000-4000-8000-000000000007', 'bc000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000007', 'Felix TeamLeader'),
  ('cc000000-0000-4000-8000-000000000008', 'bc000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000008', 'Grace Singer'),
  ('cc000000-0000-4000-8000-000000000010', 'bc000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000010', 'Ivan Singer'),
  ('cc000000-0000-4000-8000-000000000009', 'bc000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000009', 'Heidi Other');
insert into public.teams (id, organisation_id, name, category) values ('ec000000-0000-4000-8000-000000000001', 'bc000000-0000-4000-8000-000000000001', 'Team T', 'choir'), ('ec000000-0000-4000-8000-000000000002', 'bc000000-0000-4000-8000-000000000001', 'Team U', 'band');
insert into public.team_memberships (organisation_id, team_id, membership_id) values
  ('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000007'), ('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000008'), ('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000010');
insert into public.teams (id, organisation_id, name, category) values ('ec000000-0000-4000-8000-000000000003', 'bc000000-0000-4000-8000-000000000001', 'Whole choir', 'choir');
insert into public.team_memberships (organisation_id, team_id, membership_id) select 'bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000003', id from public.memberships where organisation_id = 'bc000000-0000-4000-8000-000000000001' and status = 'active';
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on
    (r.system_key = 'owner' and m.display_name in ('Alice Owner', 'Heidi Other')) or (r.system_key = 'pastor' and m.display_name = 'Carol Pastor')
    or (r.system_key = 'worship_director' and m.display_name = 'Dan Director');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id, scope_type, team_id)
  select m.organisation_id, m.id, r.id, 'team', 'ec000000-0000-4000-8000-000000000003' from public.memberships m join public.roles r on r.system_key = 'choir_leader' where m.display_name = 'Dan Director';
insert into public.membership_role_assignments (organisation_id, membership_id, role_id, scope_type, team_id)
  select m.organisation_id, m.id, r.id, 'team', 'ec000000-0000-4000-8000-000000000001' from public.memberships m join public.roles r on r.system_key = 'choir_leader' where m.display_name in ('Felix TeamLeader', 'Dan Director');
create temp table _s (k text, v uuid);
grant all on _s to authenticated;
create function pg_temp.as_user(n text) returns void language sql as $$ select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000' || n || '","role":"authenticated","aal":"aal1"}', true) $$;
grant execute on function pg_temp.as_user(text) to authenticated;

-- NT-*: in-app notifications (M-067). Recipient-only visibility, tenant isolation, no duplicates, no client writes, and what happens when a
-- rehearsal changes after people have answered. In-app only: this table is the whole delivery mechanism (no email, SMS or push exists).
-- Organisation: 7 active members. 04 Dan is the actor throughout, so he never notifies himself.
create temp table _c (k text, n bigint);
grant all on _c to authenticated;

-- DD-*: director dashboard data, richer RSVP, reschedule tracking, alerts, nudges, reminders, attendance corrections (M-069).
-- Org: 01 Alice owner, 03 Carol pastor, 04 Dan worship director (the director here), 06 Erin member, 07 Felix (leads Team T), 08 Grace, 10 Ivan. 09 Heidi = other organisation.
create function pg_temp.sid(k text) returns uuid language sql as $$ select v from _s where k = $1 $$;
create function pg_temp.pid(rid uuid, mid uuid) returns uuid language sql as $$ select id from public.rehearsal_participants where rehearsal_id = rid and membership_id = mid $$;
grant execute on function pg_temp.sid(text), pg_temp.pid(uuid, uuid) to authenticated;
create function pg_temp.ov(k text, col text) returns text language plpgsql as $$ declare res text; begin execute format('select %I::text from public.director_rehearsal_overview(%L) where rehearsal_id = %L', col, 'bc000000-0000-4000-8000-000000000001', (select s.v from _s s where s.k = $1)) into res; return res; end $$;
grant execute on function pg_temp.ov(text, text) to authenticated;

set local role authenticated; select pg_temp.as_user('04');
insert into _s select 'main', rehearsal_id from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000003', null, 'Main rehearsal', now() + interval '2 days', now() + interval '2 days 2 hours', 'Hall', null, null, '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000003"}]'::jsonb);
insert into _s select 'soon', rehearsal_id from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000003', null, 'Tonight', now() + interval '5 hours', now() + interval '7 hours', 'Hall', null, null, '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000003"}]'::jsonb);
select pg_temp.as_user('07');
insert into _s select 'tonly', rehearsal_id from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'Team T session', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000001"}]'::jsonb);
select pg_temp.as_user('08'); select public.respond_rehearsal(pg_temp.pid(pg_temp.sid('main'), 'cc000000-0000-4000-8000-000000000008'), 'accepted');
select pg_temp.as_user('06'); select public.respond_rehearsal(pg_temp.pid(pg_temp.sid('main'), 'cc000000-0000-4000-8000-000000000006'), 'declined', 'Work shift');
select pg_temp.as_user('07'); select public.respond_rehearsal(pg_temp.pid(pg_temp.sid('main'), 'cc000000-0000-4000-8000-000000000007'), 'tentative');
select pg_temp.as_user('10'); select public.respond_rehearsal(pg_temp.pid(pg_temp.sid('main'), 'cc000000-0000-4000-8000-000000000010'), 'accepted', null, 15);
select public.respond_rehearsal(pg_temp.pid(pg_temp.sid('soon'), 'cc000000-0000-4000-8000-000000000010'), 'accepted', null, 10);

-- ------------------------------------------------------------------ the overview
select pg_temp.as_user('04');
select is(pg_temp.ov('main', 'invited') || '/' || pg_temp.ov('main', 'accepted') || '/' || pg_temp.ov('main', 'declined') || '/' || pg_temp.ov('main', 'tentative') || '/' || pg_temp.ov('main', 'pending'), '7/2/1/1/3', 'DD-01 the director sees invited/accepted/declined/tentative/pending at a glance');
select is(pg_temp.ov('main', 'running_late'), '1', 'DD-01b and who said they are running late');
select is((select count(*) from public.director_rehearsal_overview('bc000000-0000-4000-8000-000000000001') where rehearsal_id = pg_temp.sid('tonly')), 1::bigint, 'DD-01c including rehearsals of a team');
select pg_temp.as_user('06');
select is((select count(*) from public.director_rehearsal_overview('bc000000-0000-4000-8000-000000000001')), 0::bigint, 'DD-02 a plain member gets no rows from the director overview');
select pg_temp.as_user('07');
select is((select count(*) from public.director_rehearsal_overview('bc000000-0000-4000-8000-000000000001') where rehearsal_id = pg_temp.sid('main')), 0::bigint, 'DD-03 a team leader does not see the organisation-wide rehearsal');
select is((select count(*) from public.director_rehearsal_overview('bc000000-0000-4000-8000-000000000001') where rehearsal_id = pg_temp.sid('tonly')), 1::bigint, 'DD-03b but sees their own team''s');
select pg_temp.as_user('09');
select throws_ok($$ select * from public.director_rehearsal_overview('bc000000-0000-4000-8000-000000000001') $$, '42501', null, 'DD-15 another organisation is refused');
select throws_ok($$ select * from public.director_alerts('bc000000-0000-4000-8000-000000000001') $$, '42501', null, 'DD-15b and from the alerts');
select throws_ok($$ select * from public.team_participation_overview('bc000000-0000-4000-8000-000000000001') $$, '42501', null, 'DD-15c and from the team overview');
select pg_temp.as_user('04');

-- ------------------------------------------------------------------ non-responders
select is((select string_agg(display_name, ',' order by display_name) from public.rehearsal_non_responders(pg_temp.sid('main'))), 'Alice Owner,Carol Pastor,Dan Director', 'DD-04 the non-responders are named');
select pg_temp.as_user('06');
select throws_ok($$ select * from public.rehearsal_non_responders(pg_temp.sid('main')) $$, '42501', null, 'DD-04b a member cannot list them');
select pg_temp.as_user('07');
select throws_ok($$ select * from public.rehearsal_non_responders(pg_temp.sid('main')) $$, '42501', null, 'DD-04c nor a team leader for a rehearsal that is not theirs');
select lives_ok($$ select * from public.rehearsal_non_responders(pg_temp.sid('tonly')) $$, 'DD-04d but they can for their own');

-- ------------------------------------------------------------------ a change: reconfirmation and reschedule tracking
select pg_temp.as_user('04');
update public.rehearsals set location_text = 'Chapel' where id = pg_temp.sid('main');
select is(pg_temp.ov('main', 'reschedule_count'), '0', 'DD-16 a venue change is not a reschedule');
update public.rehearsals set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour' where id = pg_temp.sid('main');
select is(pg_temp.ov('main', 'reschedule_count'), '1', 'DD-05 a time change counts as a reschedule');
select is(pg_temp.ov('main', 'needs_reconfirmation'), '3', 'DD-05b and accepted/tentative people (Grace, Felix, Ivan) must confirm again');
select is((select count(*) from public.rehearsal_non_responders(pg_temp.sid('main'))), 6::bigint, 'DD-05c so the follow-up list grows to 6 (3 unanswered + 3 to reconfirm)');
select is((select count(*) from public.director_alerts('bc000000-0000-4000-8000-000000000001') where kind = 'reconfirm' and rehearsal_id = pg_temp.sid('main')), 3::bigint, 'DD-05d with an alert for each');
select is((select detail from public.director_alerts('bc000000-0000-4000-8000-000000000001') where kind = 'decline' and display_name = 'Erin Member'), 'Work shift', 'DD-06 a decline alert carries the reason');
select is((select detail from public.director_alerts('bc000000-0000-4000-8000-000000000001') where kind = 'running_late'), '10 min late', 'DD-06b and a running-late alert appears for tonight''s rehearsal');
select pg_temp.as_user('08');
select is((select needs_reconfirmation from public.rehearsal_participants where id = pg_temp.pid(pg_temp.sid('main'), 'cc000000-0000-4000-8000-000000000008')), true, 'DD-05e Grace sees her own flag');
select public.respond_rehearsal(pg_temp.pid(pg_temp.sid('main'), 'cc000000-0000-4000-8000-000000000008'), 'accepted');
select is((select needs_reconfirmation from public.rehearsal_participants where id = pg_temp.pid(pg_temp.sid('main'), 'cc000000-0000-4000-8000-000000000008')), false, 'DD-05f and answering clears it');

-- ------------------------------------------------------------------ respond details
select pg_temp.as_user('06');
select lives_ok($$ select public.respond_rehearsal(pg_temp.pid(pg_temp.sid('main'), 'cc000000-0000-4000-8000-000000000006'), 'declined', repeat('x', 400)) $$, 'DD-11 an over-long reason is accepted but cut');
select is((select char_length(response_note) from public.rehearsal_participants where id = pg_temp.pid(pg_temp.sid('main'), 'cc000000-0000-4000-8000-000000000006')), 200, 'DD-11a to 200 characters');
select throws_ok($$ select public.respond_rehearsal(pg_temp.pid(pg_temp.sid('main'), 'cc000000-0000-4000-8000-000000000006'), 'declined', 'x', 10) $$, '22023', null, 'DD-11b running late makes no sense with "can''t come"');
select throws_ok($$ select public.respond_rehearsal(pg_temp.pid(pg_temp.sid('main'), 'cc000000-0000-4000-8000-000000000006'), 'accepted', 'x', 0) $$, '22023', null, 'DD-11c and 0 minutes is not valid');
select throws_ok($$ select public.respond_rehearsal(pg_temp.pid(pg_temp.sid('main'), 'cc000000-0000-4000-8000-000000000008'), 'declined', 'x') $$, '42501', null, 'DD-11d a member cannot answer for someone else');
select pg_temp.as_user('09');
select throws_ok($$ select public.respond_rehearsal(pg_temp.pid(pg_temp.sid('main'), 'cc000000-0000-4000-8000-000000000008'), 'declined', 'x') $$, '42501', null, 'DD-11e nor from another organisation');

-- ------------------------------------------------------------------ nudges
select pg_temp.as_user('04');
select is(public.nudge_rehearsal_participants(pg_temp.sid('main')), 4::integer, 'DD-09 a nudge goes to the 4 others who owe an answer: Alice, Carol (unanswered), Felix, Ivan (to confirm again); not the director himself');
select public.nudge_rehearsal_participants(pg_temp.sid('main'));
reset role;
select is((select count(*) from public.notifications where rehearsal_id = pg_temp.sid('main') and kind = 'rehearsal_nudge' and recipient_membership_id = 'cc000000-0000-4000-8000-000000000003'), 1::bigint, 'DD-09b nudging twice in a day still leaves one notification each');
select is((select count(*) from public.notifications where rehearsal_id = pg_temp.sid('main') and kind = 'rehearsal_nudge' and recipient_membership_id = 'cc000000-0000-4000-8000-000000000004'), 0::bigint, 'DD-09c and none for the director');
set local role authenticated; select pg_temp.as_user('06');
select throws_ok($$ select public.nudge_rehearsal_participants(pg_temp.sid('main')) $$, '42501', null, 'DD-09d a member cannot nudge');
select pg_temp.as_user('09');
select throws_ok($$ select public.nudge_rehearsal_participants(pg_temp.sid('main')) $$, '42501', null, 'DD-09e nor another organisation');

-- ------------------------------------------------------------------ reminders (run by the scheduler, never by a client)
select throws_ok($$ select private.send_rehearsal_reminders() $$, '42501', null, 'DD-10 clients cannot run the reminder job');
reset role;
select is(private.send_rehearsal_reminders(), 6::integer, 'DD-10b tonight''s rehearsal: the 6 unanswered people are reminded (Ivan already replied)');
select is(private.send_rehearsal_reminders(), 6::integer, 'DD-10c a second run sends nothing new...');
select is((select count(*) from public.notifications where kind = 'rehearsal_reminder'), 6::bigint, 'DD-10d ...because each person gets only one reminder');
select is((select count(*) from public.notifications where kind = 'rehearsal_reminder' and rehearsal_id = pg_temp.sid('main')), 0::bigint, 'DD-10e and nothing for a rehearsal that is days away');

-- ------------------------------------------------------------------ attendance: history, alerts, corrections, privacy
insert into public.rehearsals (id, organisation_id, team_id, title, starts_at, ends_at, timezone) values
  ('d1000000-0000-4000-8000-000000000001', 'bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000003', 'Past 1', now() - interval '9 days', now() - interval '9 days' + interval '2 hours', 'UTC'),
  ('d1000000-0000-4000-8000-000000000002', 'bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000003', 'Past 2', now() - interval '6 days', now() - interval '6 days' + interval '2 hours', 'UTC'),
  ('d1000000-0000-4000-8000-000000000003', 'bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000003', 'Past 3', now() - interval '3 days', now() - interval '3 days' + interval '2 hours', 'UTC');
insert into public.rehearsal_participants (organisation_id, rehearsal_id, membership_id) select 'bc000000-0000-4000-8000-000000000001', r.id, 'cc000000-0000-4000-8000-000000000008' from public.rehearsals r where r.title like 'Past %';
select is((select count(*) from public.notifications n join public.rehearsals r on r.id = n.rehearsal_id where r.title like 'Past %'), 3::bigint, 'DD-17 (setup) the past rehearsals are real');
set local role authenticated; select pg_temp.as_user('04');
select is((select count(*) from public.director_alerts('bc000000-0000-4000-8000-000000000001') where kind = 'unrecorded_attendance'), 3::bigint, 'DD-07 finished rehearsals with no attendance are flagged');
select public.record_attendance('d1000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000008', 'absent');
select public.record_attendance('d1000000-0000-4000-8000-000000000002', 'cc000000-0000-4000-8000-000000000008', 'absent');
select public.record_attendance('d1000000-0000-4000-8000-000000000003', 'cc000000-0000-4000-8000-000000000008', 'absent');
select is((select count(*) from public.director_alerts('bc000000-0000-4000-8000-000000000001') where kind = 'unrecorded_attendance'), 0::bigint, 'DD-07b recording attendance clears the flag');
select is((select display_name from public.director_alerts('bc000000-0000-4000-8000-000000000001') where kind = 'repeated_absence'), 'Grace Singer', 'DD-08 three absences in a row raise an alert');
select public.record_attendance('d1000000-0000-4000-8000-000000000002', 'cc000000-0000-4000-8000-000000000008', 'excused');
select is((select count(*) from public.director_alerts('bc000000-0000-4000-8000-000000000001') where kind = 'repeated_absence'), 0::bigint, 'DD-08b an excused absence breaks the run (it is never held against anyone)');
select is((select old_status || '>' || new_status || ' by ' || changed_by from public.attendance_corrections('d1000000-0000-4000-8000-000000000002') where old_status is not null), 'absent>excused by Dan Director', 'DD-13 a correction shows what it changed and who did it');
select is((select count(*) from public.attendance_corrections('d1000000-0000-4000-8000-000000000002')), 2::bigint, 'DD-13b with the original entry kept in the history');
select pg_temp.as_user('08');
select throws_ok($$ select * from public.attendance_corrections('d1000000-0000-4000-8000-000000000002') $$, '42501', null, 'DD-13c a member cannot read the correction history');
select throws_ok($$ update public.attendance_records set status = 'present' $$, '42501', null, 'DD-14 a member cannot edit attendance records');
select throws_ok($$ insert into public.attendance_records (organisation_id, membership_id, rehearsal_id, status) values ('bc000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000008', 'd1000000-0000-4000-8000-000000000001', 'present') $$, '42501', null, 'DD-14b or create them');
select throws_ok($$ select public.record_attendance('d1000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000008', 'present') $$, '42501', null, 'DD-14c or record their own');
select is((select count(*) from public.attendance_records), 3::bigint, 'DD-14d a member can read only their own attendance');
select pg_temp.as_user('06');
select is((select count(*) from public.attendance_records), 0::bigint, 'DD-14e and Erin sees none of Grace''s');

-- ------------------------------------------------------------------ team overview
select pg_temp.as_user('04');
select is((select string_agg(team_name || ':' || active_members, ',' order by team_name) from public.team_participation_overview('bc000000-0000-4000-8000-000000000001')), 'Team T:3,Team U:0,Whole choir:7', 'DD-12 the director sees every team with its size');
select pg_temp.as_user('07');
select is((select string_agg(team_name, ',') from public.team_participation_overview('bc000000-0000-4000-8000-000000000001')), 'Team T', 'DD-12b a team leader sees only their team');
select pg_temp.as_user('06');
select is((select count(*) from public.team_participation_overview('bc000000-0000-4000-8000-000000000001')), 0::bigint, 'DD-12c a member sees none');

select * from finish();
rollback;
