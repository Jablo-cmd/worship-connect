-- ASG-*: positions, service assignments, invitations, responses, availability and conflicts (M-057).
-- Requires the synthetic seed users: alice 01 (owner), carol 03 (pastor), dan 04 (worship director), erin 06 (member), felix 07 (team leader of Team T),
-- grace 08 (member of Team T), heidi 09 (other church), ivan 10 (member).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ------------------------------------------------------------------ fixtures (as the migration owner)
insert into public.organisations (id, name, slug, timezone) values
  ('b7000000-0000-4000-8000-000000000001', 'Roster One', 'roster-one-t7', 'Africa/Johannesburg'),
  ('b7000000-0000-4000-8000-000000000002', 'Roster Two', 'roster-two-t7', 'UTC');
insert into public.organisation_settings (organisation_id) values ('b7000000-0000-4000-8000-000000000001'), ('b7000000-0000-4000-8000-000000000002');
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('c7000000-0000-4000-8000-000000000001', 'b7000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice Owner'),
  ('c7000000-0000-4000-8000-000000000003', 'b7000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000003', 'Carol Pastor'),
  ('c7000000-0000-4000-8000-000000000004', 'b7000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'Dan Director'),
  ('c7000000-0000-4000-8000-000000000006', 'b7000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'Erin Member'),
  ('c7000000-0000-4000-8000-000000000007', 'b7000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000007', 'Felix TeamLeader'),
  ('c7000000-0000-4000-8000-000000000008', 'b7000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000008', 'Grace TeamMember'),
  ('c7000000-0000-4000-8000-000000000010', 'b7000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000010', 'Ivan Member'),
  ('c7000000-0000-4000-8000-000000000009', 'b7000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000009', 'Heidi Other');
insert into public.teams (id, organisation_id, name) values
  ('e7000000-0000-4000-8000-000000000001', 'b7000000-0000-4000-8000-000000000001', 'Team T'),
  ('e7000000-0000-4000-8000-000000000002', 'b7000000-0000-4000-8000-000000000001', 'Team U');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on
    (r.system_key = 'owner' and m.display_name in ('Alice Owner', 'Heidi Other')) or (r.system_key = 'pastor' and m.display_name = 'Carol Pastor')
    or (r.system_key = 'worship_director' and m.display_name = 'Dan Director');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id, scope_type, team_id)
  select m.organisation_id, m.id, r.id, 'team', 'e7000000-0000-4000-8000-000000000001' from public.memberships m join public.roles r on r.system_key = 'team_leader' where m.display_name = 'Felix TeamLeader';
create temp table _s (k text, v uuid);
grant all on _s to authenticated;
insert into public.positions (id, organisation_id, name, category) values ('a7000000-0000-4000-8000-000000000009', 'b7000000-0000-4000-8000-000000000002', 'Other church position', 'vocal');

-- ------------------------------------------------------------------ positions
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin, member
select throws_ok($$ insert into public.positions (organisation_id, name) values ('b7000000-0000-4000-8000-000000000001', 'Sneaky') $$, '42501', null, 'ASG-01 a member cannot create positions');
select throws_ok($$ select public.seed_standard_positions('b7000000-0000-4000-8000-000000000001') $$, '42501', null, 'ASG-02 nor load the standard list');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan, worship director
select is((select public.seed_standard_positions('b7000000-0000-4000-8000-000000000001')), 17, 'ASG-03 a director loads the 17 standard positions');
select is((select public.seed_standard_positions('b7000000-0000-4000-8000-000000000001')), 0, 'ASG-04 loading them again adds nothing');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.positions), 17::bigint, 'ASG-05 every member can read the positions');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);

-- services: S1 (the one we roster), S2 overlapping S1 (draft), S3 on another day
insert into public.services (organisation_id, title, starts_at, ends_at) values
  ('b7000000-0000-4000-8000-000000000001', 'Roster Service', date_trunc('day', now()) + interval '10 days 7 hours', date_trunc('day', now()) + interval '10 days 9 hours'),
  ('b7000000-0000-4000-8000-000000000001', 'Overlapping Service', date_trunc('day', now()) + interval '10 days 8 hours', date_trunc('day', now()) + interval '10 days 10 hours'),
  ('b7000000-0000-4000-8000-000000000001', 'Another Day', date_trunc('day', now()) + interval '17 days 7 hours', date_trunc('day', now()) + interval '17 days 9 hours');
insert into _s select 's1', id from public.services where title = 'Roster Service';
insert into _s select 's2', id from public.services where title = 'Overlapping Service';
insert into _s select 's3', id from public.services where title = 'Another Day';
insert into _s select 'vocal', id from public.positions where organisation_id = 'b7000000-0000-4000-8000-000000000001' and name = 'Lead vocal';
insert into _s select 'keys', id from public.positions where organisation_id = 'b7000000-0000-4000-8000-000000000001' and name = 'Keys';

-- ------------------------------------------------------------------ slots and people
select is((select (public.add_assignment((select v from _s where k = 's1'), (select v from _s where k = 'vocal'))) ->> 'ok'), 'true', 'ASG-10 add an empty slot (we need a lead vocal)');
select is((select (public.add_assignment((select v from _s where k = 's1'), (select v from _s where k = 'vocal'))) ->> 'ok'), 'true', 'ASG-11 and a second one');
select is((select string_agg(slot_number::text, ',' order by slot_number) from public.service_assignments where service_id = (select v from _s where k = 's1')), '1,2', 'ASG-12 slots of one position are numbered 1, 2');
select is((select count(*) from public.service_assignments where service_id = (select v from _s where k = 's1') and membership_id is null), 2::bigint, 'ASG-13 both are unfilled');
select throws_ok($$ select public.add_assignment((select v from _s where k = 's1'), 'a7000000-0000-4000-8000-000000000009') $$, '42501', null, 'ASG-14 another church''s position is refused');
select throws_ok($$ select public.add_assignment((select v from _s where k = 's1'), (select v from _s where k = 'vocal'), 'c7000000-0000-4000-8000-000000000009') $$, '42501', null, 'ASG-15 and another church''s member');
select is((select (r ->> 'ok') from (select public.add_assignment((select v from _s where k = 's1'), (select v from _s where k = 'keys'), 'c7000000-0000-4000-8000-000000000006', null, null, null, 'Arrive early') as r) x), 'true', 'ASG-16 add Erin on keys');
select is((select (response_status, invited_at is null, assigned_by_membership_id = 'c7000000-0000-4000-8000-000000000004')::text from public.service_assignments where membership_id = 'c7000000-0000-4000-8000-000000000006' and service_id = (select v from _s where k = 's1')),
          '(pending,t,t)', 'ASG-17 she is pending, not yet invited, and the assigner is stamped');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select is((select count(*) from public.service_assignments), 0::bigint, 'ASG-18 Erin cannot see her slot before invitations go out');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.send_invitations((select v from _s where k = 's1')) $$, '23514', null, 'ASG-19 invitations cannot be sent for a draft service');
select is((select public.publish_service((select v from _s where k = 's1'))), 1, 'ASG-20 publish the service');
select is((select public.send_invitations((select v from _s where k = 's1'))), 1, 'ASG-21 invitations go to the one person assigned (empty slots invite nobody)');
select is((select public.send_invitations((select v from _s where k = 's1'))), 0, 'ASG-22 sending again invites nobody new');

-- ------------------------------------------------------------------ responses
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select is((select count(*) from public.service_assignments), 1::bigint, 'ASG-30 once invited, Erin sees exactly her own slot');
select is((select (service_title, position_name, response_status)::text from public.my_schedule('b7000000-0000-4000-8000-000000000001')), '("Roster Service",Keys,pending)', 'ASG-31 and it shows in her schedule as awaiting her reply');
insert into _s select 'erin_slot', id from public.service_assignments;
select throws_ok($$ select public.respond_to_assignment((select v from _s where k = 'erin_slot'), 'pending') $$, '22023', null, 'ASG-32 you cannot "reply" with pending');
select lives_ok($$ select public.respond_to_assignment((select v from _s where k = 'erin_slot'), 'declined', 'Family wedding') $$, 'ASG-33 Erin declines with a reason');
select is((select (response_status, responded_by_membership_id is null)::text from public.service_assignments), '(declined,t)', 'ASG-34 recorded as her own answer');
select is((select decline_reason from public.service_assignment_private), 'Family wedding', 'ASG-35 she can read her own reason');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000010","role":"authenticated","aal":"aal1"}', true);   -- Ivan, another member
select is((select count(*) from public.service_assignment_private) + (select count(*) from public.service_assignments), 0::bigint, 'ASG-36 another member sees neither her slot nor her reason');
select throws_ok($$ select public.respond_to_assignment((select v from _s where k = 'erin_slot'), 'accepted') $$, '42501', null, 'ASG-37 and cannot answer for her');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);   -- Carol, pastor (view drafts, no assign)
select is((select count(*) from public.service_assignments), 3::bigint, 'ASG-38 a pastor can read the roster (3 slots)');
select is((select count(*) from public.service_assignment_private), 0::bigint, 'ASG-39 but not decline reasons (not hers to see)');
select throws_ok($$ select public.add_assignment((select v from _s where k = 's1'), (select v from _s where k = 'keys')) $$, '42501', null, 'ASG-40 and cannot assign (services.assign is not hers)');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
select is((select decline_reason from public.service_assignment_private), 'Family wedding', 'ASG-41 the director can read the reason');
select lives_ok($$ select public.respond_to_assignment((select v from _s where k = 'erin_slot'), 'tentative') $$, 'ASG-42 the director records her as "maybe" after a phone call');
select is((select (response_status, responded_by_membership_id = 'c7000000-0000-4000-8000-000000000004')::text from public.service_assignments where id = (select v from _s where k = 'erin_slot')), '(tentative,t)', 'ASG-43 the row says the director answered, not Erin');
select is((select count(*) from public.service_assignment_private), 0::bigint, 'ASG-44 and the old decline reason is gone');

-- replacing the person withdraws the invitation and clears the old answer
select is((select (r ->> 'ok') from (select public.fill_assignment((select v from _s where k = 'erin_slot'), 'c7000000-0000-4000-8000-000000000010') as r) x), 'true', 'ASG-45 replace Erin with Ivan');
select is((select (response_status, invited_at is null, responded_at is null)::text from public.service_assignments where id = (select v from _s where k = 'erin_slot')), '(pending,t,t)', 'ASG-46 Ivan starts as pending and uninvited');
select throws_ok($$ select public.fill_assignment((select v from _s where k = 'erin_slot'), 'c7000000-0000-4000-8000-000000000009') $$, '42501', null, 'ASG-47 another church''s member cannot be placed');
select is((select (r ->> 'ok') from (select public.fill_assignment((select v from _s where k = 'erin_slot'), null) as r) x), 'true', 'ASG-48 the slot can be emptied again');
select is((select (r ->> 'ok') from (select public.fill_assignment((select v from _s where k = 'erin_slot'), 'c7000000-0000-4000-8000-000000000006') as r) x), 'true', 'ASG-49 and refilled');
select public.send_invitations((select v from _s where k = 's1'));
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin accepts this time
select lives_ok($$ select public.respond_to_assignment((select v from _s where k = 'erin_slot'), 'accepted') $$, 'ASG-50 Erin accepts');

-- ------------------------------------------------------------------ the roster members see
select is((select string_agg(position_name || ':' || person_name || ':' || response_status, ',') from public.service_roster((select v from _s where k = 's1'))), 'Keys:Erin Member:accepted', 'ASG-51 members see who is serving (invited, not declined)');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000009","role":"authenticated","aal":"aal1"}', true);   -- Heidi, other church
select throws_ok($$ select * from public.service_roster((select v from _s where k = 's1')) $$, '42501', null, 'ASG-52 another church cannot read the roster');
select throws_ok($$ select public.add_assignment((select v from _s where k = 's1'), 'a7000000-0000-4000-8000-000000000009') $$, '42501', null, 'ASG-53 or add to it');

-- ------------------------------------------------------------------ conflicts
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
select is((select (r ->> 'ok') from (select public.add_assignment((select v from _s where k = 's2'), (select v from _s where k = 'keys'), 'c7000000-0000-4000-8000-000000000006') as r) x), 'false', 'ASG-60 placing Erin on an overlapping service is refused as a double booking');
select is((select (r -> 'conflicts' -> 0 ->> 'type') from (select public.add_assignment((select v from _s where k = 's2'), (select v from _s where k = 'keys'), 'c7000000-0000-4000-8000-000000000006') as r) x), 'double_booked', 'ASG-61 and says why');
select is((select count(*) from public.service_assignments where service_id = (select v from _s where k = 's2')), 0::bigint, 'ASG-62 nothing was written');
select is((select (r ->> 'ok') from (select public.add_assignment((select v from _s where k = 's2'), (select v from _s where k = 'keys'), 'c7000000-0000-4000-8000-000000000006', null, null, null, null, true) as r) x), 'true', 'ASG-63 acknowledging the conflict allows it');
select is((select (conflict_acknowledged_by_membership_id = 'c7000000-0000-4000-8000-000000000004', conflict_acknowledged_at is not null)::text from public.service_assignments where service_id = (select v from _s where k = 's2')), '(t,t)', 'ASG-64 the acknowledgement is recorded on the row');

select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000010","role":"authenticated","aal":"aal1"}', true);   -- Ivan marks himself unavailable on S3's date
insert into public.member_unavailability (organisation_id, membership_id, starts_on, ends_on)
  values ('b7000000-0000-4000-8000-000000000001', 'c7000000-0000-4000-8000-000000000010', (now() + interval '16 days')::date, (now() + interval '18 days')::date);
select throws_ok($$ insert into public.member_unavailability (organisation_id, membership_id, starts_on, ends_on) values ('b7000000-0000-4000-8000-000000000001', 'c7000000-0000-4000-8000-000000000006', current_date, current_date) $$, '42501', null, 'ASG-65 nobody can mark someone else unavailable');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select is((select count(*) from public.member_unavailability), 0::bigint, 'ASG-66 a member cannot see another member''s unavailable dates');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
select is((select count(*) from public.member_unavailability), 1::bigint, 'ASG-67 but the director can');
select is((select (r -> 'conflicts' -> 0 ->> 'type') from (select public.add_assignment((select v from _s where k = 's3'), (select v from _s where k = 'keys'), 'c7000000-0000-4000-8000-000000000010') as r) x), 'unavailable', 'ASG-68 placing Ivan on a day he is unavailable is flagged');
select is((select (r ->> 'ok') from (select public.add_assignment((select v from _s where k = 's3'), (select v from _s where k = 'keys'), 'c7000000-0000-4000-8000-000000000006') as r) x), 'true', 'ASG-69 while someone free on that day is placed without fuss');

-- ------------------------------------------------------------------ team-scoped authority
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan creates Team T's and Team U's slots
select public.add_assignment((select v from _s where k = 's1'), (select v from _s where k = 'keys'), null, 'e7000000-0000-4000-8000-000000000001');
select public.add_assignment((select v from _s where k = 's1'), (select v from _s where k = 'keys'), null, 'e7000000-0000-4000-8000-000000000002');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix, Team T leader
select is((select count(*) from public.service_assignments where service_id = (select v from _s where k = 's1')), 1::bigint, 'ASG-70 a team leader sees only their own team''s slot');
insert into _s select 'tslot', id from public.service_assignments where service_id = (select v from _s where k = 's1') and team_id = 'e7000000-0000-4000-8000-000000000001';
select is((select (r ->> 'ok') from (select public.fill_assignment((select v from _s where k = 'tslot'), 'c7000000-0000-4000-8000-000000000008') as r) x), 'true', 'ASG-71 and can put Grace in it');
select throws_ok($$ select public.add_assignment((select v from _s where k = 's1'), (select v from _s where k = 'keys'), null, 'e7000000-0000-4000-8000-000000000002') $$, '42501', null, 'ASG-72 but cannot create a slot for another team');
select throws_ok($$ select public.add_assignment((select v from _s where k = 's1'), (select v from _s where k = 'keys')) $$, '42501', null, 'ASG-73 nor an organisation-wide slot');
select throws_ok($$ select public.remove_assignment((select id from public.service_assignments where service_id = (select v from _s where k = 's1') and membership_id = 'c7000000-0000-4000-8000-000000000006')) $$, '42501', null, 'ASG-74 nor touch a slot they cannot see');
select is((select public.send_invitations((select v from _s where k = 's1'))), 1, 'ASG-75 a team leader can invite the people they placed (only theirs)');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000008","role":"authenticated","aal":"aal1"}', true);   -- Grace
select lives_ok($$ select public.respond_to_assignment((select id from public.service_assignments), 'accepted') $$, 'ASG-76 Grace accepts her slot');

-- ------------------------------------------------------------------ locked services, duplicate, cleanup
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
insert into _s select 'copy', public.duplicate_service((select v from _s where k = 's1'), (select starts_at + interval '7 days' from public.services where id = (select v from _s where k = 's1')), 'Next week');
select is((select (count(*), count(membership_id))::text from public.service_assignments where service_id = (select v from _s where k = 'copy')), '(5,0)', 'ASG-80 a copied service gets the same five slots, all EMPTY (nobody is assigned silently)');
select lives_ok($$ select public.cancel_service((select v from _s where k = 's1'), 'Venue flooded') $$, 'ASG-81 cancel the service');
select throws_ok($$ select public.add_assignment((select v from _s where k = 's1'), (select v from _s where k = 'keys')) $$, '42501', null, 'ASG-82 a cancelled service cannot be rostered');
select throws_ok($$ select public.respond_to_assignment((select v from _s where k = 'erin_slot'), 'declined') $$, '42501', null, 'ASG-83 a leader can no longer answer for anyone on it');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select throws_ok($$ select * from public.service_roster((select v from _s where k = 's1')) $$, '42501', null, 'ASG-84 members no longer get a roster for a cancelled service');
select throws_ok($$ select public.respond_to_assignment((select v from _s where k = 'erin_slot'), 'declined') $$, '23514', null, 'ASG-84b and the person themselves cannot answer it any more');
select is((select service_status from public.my_schedule('b7000000-0000-4000-8000-000000000001') where service_title = 'Roster Service'), 'cancelled', 'ASG-85 but their schedule shows it as cancelled');
reset role;
select is((select count(*) >= 4 from public.audit_events where action in ('assignment.responded', 'service.invitations_sent')), true, 'ASG-90 invitations and responses are in the audit log');

select * from finish();
rollback;
