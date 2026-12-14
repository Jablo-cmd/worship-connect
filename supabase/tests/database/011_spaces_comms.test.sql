begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ------------------------------------------------------------------ fixtures (synthetic seed users; run as the migration owner)
insert into public.organisations (id, name, slug, timezone) values ('b9000000-0000-4000-8000-000000000001', 'Choir One', 'choir-one-c9', 'Africa/Johannesburg'), ('b9000000-0000-4000-8000-000000000002', 'Choir Two', 'choir-two-c9', 'UTC');
insert into public.organisation_settings (organisation_id) values ('b9000000-0000-4000-8000-000000000001'), ('b9000000-0000-4000-8000-000000000002');
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('c9000000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice Owner'),
  ('c9000000-0000-4000-8000-000000000003', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000003', 'Carol Pastor'),
  ('c9000000-0000-4000-8000-000000000004', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'Dan Director'),
  ('c9000000-0000-4000-8000-000000000006', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'Erin Member'),
  ('c9000000-0000-4000-8000-000000000007', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000007', 'Felix TeamLeader'),
  ('c9000000-0000-4000-8000-000000000008', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000008', 'Grace Singer'),
  ('c9000000-0000-4000-8000-000000000010', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000010', 'Ivan Singer'),
  ('c9000000-0000-4000-8000-000000000009', 'b9000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000009', 'Heidi Other');
insert into public.teams (id, organisation_id, name) values ('e9000000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000001', 'Team T'), ('e9000000-0000-4000-8000-000000000002', 'b9000000-0000-4000-8000-000000000001', 'Team U');
insert into public.team_memberships (organisation_id, team_id, membership_id) values
  ('b9000000-0000-4000-8000-000000000001', 'e9000000-0000-4000-8000-000000000001', 'c9000000-0000-4000-8000-000000000007'), ('b9000000-0000-4000-8000-000000000001', 'e9000000-0000-4000-8000-000000000001', 'c9000000-0000-4000-8000-000000000008'), ('b9000000-0000-4000-8000-000000000001', 'e9000000-0000-4000-8000-000000000001', 'c9000000-0000-4000-8000-000000000010');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on
    (r.system_key = 'owner' and m.display_name in ('Alice Owner', 'Heidi Other')) or (r.system_key = 'pastor' and m.display_name = 'Carol Pastor')
    or (r.system_key = 'worship_director' and m.display_name = 'Dan Director');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id, scope_type, team_id)
  select m.organisation_id, m.id, r.id, 'team', 'e9000000-0000-4000-8000-000000000001' from public.memberships m join public.roles r on r.system_key = 'team_leader' where m.display_name = 'Felix TeamLeader';
create temp table _s (k text, v uuid);
grant all on _s to authenticated;
create function pg_temp.as_user(n text) returns void language sql as $$ select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-0000000000' || n || '","role":"authenticated","aal":"aal1"}', true) $$;
grant execute on function pg_temp.as_user(text) to authenticated;

-- SP-*: music spaces, chat, pings, announcements and meetings (M-062). Requires the synthetic seed users 01 owner, 03 pastor, 04 worship director,
-- 06 member, 07 leader of Team T, 08 and 10 singers on Team T, 09 owner of another organisation. Everything runs inside one rolled-back transaction.

select is((select count(*) from public.spaces where organisation_id = 'b9000000-0000-4000-8000-000000000001'), 5::bigint, 'SP-01 a new organisation gets its standard spaces (public, Vocals, Band, Engineers, Leadership)');
select is((select count(*) from public.spaces where organisation_id = 'b9000000-0000-4000-8000-000000000001' and kind = 'public'), 1::bigint, 'SP-02 exactly one of them is the public space');

set local role authenticated;
select pg_temp.as_user('06');   -- Erin, plain member
select is((select string_agg(name, ',') from public.spaces), 'Public space', 'SP-03 a plain member sees only the public space (group spaces are invitation-only)');
select is((select count(*) from public.my_spaces('b9000000-0000-4000-8000-000000000001')), 1::bigint, 'SP-04 and my_spaces agrees');
select throws_ok($$ select public.create_space('b9000000-0000-4000-8000-000000000001', 'Sneaky', null, null) $$, '42501', null, 'SP-05 a plain member cannot create a space');
select throws_ok($$ select public.add_space_member((select id from public.spaces where name = 'Vocals' limit 1), 'c9000000-0000-4000-8000-000000000006', null, false) $$, '42501', null, 'SP-05b nor add themselves to a group space');

select pg_temp.as_user('04');   -- Dan, worship director
insert into _s select 'crew', public.create_space('b9000000-0000-4000-8000-000000000001', 'Rehearsal Crew', 'Planning', '🎼');
select is((select count(*) from public.space_members where space_id = (select v from _s where k = 'crew') and role = 'moderator'), 1::bigint, 'SP-06 the creator becomes the moderator');
insert into _s select 'vocals', id from public.spaces where name = 'Vocals' and organisation_id = 'b9000000-0000-4000-8000-000000000001';
select is((select public.add_team_to_space((select v from _s where k = 'vocals'), 'e9000000-0000-4000-8000-000000000001')), 3, 'SP-07 adding Team T to Vocals adds its 3 active members');
select is((select public.add_team_to_space((select v from _s where k = 'vocals'), 'e9000000-0000-4000-8000-000000000001')), 0, 'SP-07b doing it again adds nobody');
select throws_ok($$ select public.add_team_to_space((select id from public.spaces where kind = 'public' and organisation_id = 'b9000000-0000-4000-8000-000000000001'), 'e9000000-0000-4000-8000-000000000001') $$, '42501', null, 'SP-08 the public space has no member list to add to');
select throws_ok($$ select public.add_team_to_space((select v from _s where k = 'vocals'), '99999999-0000-4000-8000-000000000099') $$, '42501', null, 'SP-09 a team that is not in this organisation is refused');

select pg_temp.as_user('08');   -- Grace, in Vocals
select is((select count(*) from public.my_spaces('b9000000-0000-4000-8000-000000000001') where name = 'Vocals'), 1::bigint, 'SP-11 a member of Team T sees Vocals');
select pg_temp.as_user('06');
select is((select count(*) from public.my_spaces('b9000000-0000-4000-8000-000000000001') where name = 'Vocals'), 0::bigint, 'SP-12 a person outside the team does not');

select pg_temp.as_user('08');
insert into _s select 'm1', public.send_message((select v from _s where k = 'vocals'), 'Alto warm-up at 6');
select pg_temp.as_user('06');
select throws_ok($$ select public.send_message((select v from _s where k = 'vocals'), 'let me in') $$, '42501', null, 'SP-14 a non-member cannot post in Vocals');
select is((select count(*) from public.messages), 0::bigint, 'SP-15 and cannot read its messages');
select pg_temp.as_user('10');   -- Ivan, in Vocals
select is((select count(*) from public.messages), 1::bigint, 'SP-16 a member reads the message');
select pg_temp.as_user('09');   -- Heidi, other organisation
select is((select count(*) from public.messages), 0::bigint, 'SP-17 another organisation reads nothing');
select is((select count(*) from public.spaces where organisation_id = 'b9000000-0000-4000-8000-000000000001'), 0::bigint, 'SP-17b and sees none of this organisation''s spaces');
select throws_ok($$ select public.my_spaces('b9000000-0000-4000-8000-000000000001') $$, '42501', null, 'SP-17c my_spaces for an organisation she does not belong to is refused');

select pg_temp.as_user('08');
select throws_ok($$ select public.send_message((select v from _s where k = 'vocals'), '   ') $$, '23514', null, 'SP-18 an empty message is refused');
select lives_ok($$ select public.edit_message((select v from _s where k = 'm1'), 'Alto warm-up at 6:15') $$, 'SP-19 the author edits their message');
select pg_temp.as_user('10');
select throws_ok($$ select public.edit_message((select v from _s where k = 'm1'), 'hijack') $$, '42501', null, 'SP-20 nobody else can edit it');
select throws_ok($$ select public.delete_message((select v from _s where k = 'm1')) $$, '42501', null, 'SP-21 a member who is not a moderator cannot delete it');
select throws_ok($$ insert into public.messages (organisation_id, space_id, sender_membership_id, body) values ('b9000000-0000-4000-8000-000000000001', (select v from _s where k = 'vocals'), 'c9000000-0000-4000-8000-000000000010', 'direct') $$, '42501', null, 'SP-24 messages cannot be written directly, only through the function');
select pg_temp.as_user('08');
select lives_ok($$ select public.delete_message((select v from _s where k = 'm1')) $$, 'SP-22 the author deletes it');
select is((select body || '|' || (deleted_at is not null)::text from public.messages where id = (select v from _s where k = 'm1')), '|true', 'SP-23 the words are cleared and it is marked deleted');
insert into _s select 'm2', public.send_message((select v from _s where k = 'vocals'), 'Bring pencils');

-- ---- pings
select is((select public.send_ping((select v from _s where k = 'vocals'), array['c9000000-0000-4000-8000-000000000010']::uuid[], 'Need you on stage', true)), 1, 'SP-25 a member pings another member of the space');
select throws_ok($$ select public.send_ping((select v from _s where k = 'vocals'), array['c9000000-0000-4000-8000-000000000006']::uuid[], 'x', true) $$, '42501', null, 'SP-26 a ping to someone who cannot read the space is refused');
select throws_ok($$ select public.send_ping((select v from _s where k = 'vocals'), array['c9000000-0000-4000-8000-000000000008']::uuid[], 'x', true) $$, '42501', null, 'SP-27 you cannot ping yourself');
select throws_ok($$ select public.send_ping((select v from _s where k = 'vocals'), array_fill('c9000000-0000-4000-8000-000000000010'::uuid, array[11]), 'x', true) $$, '23514', null, 'SP-28 more than 10 recipients is refused');
select is((select count(*) from public.pings), 1::bigint, 'SP-29 the sender sees the ping');
insert into _s select 'ping', id from public.pings;
select pg_temp.as_user('10');
select is((select count(*) from public.pings), 1::bigint, 'SP-29b the recipient sees it');
select pg_temp.as_user('06');
select is((select count(*) from public.pings), 0::bigint, 'SP-29c nobody else does');
select throws_ok($$ select public.answer_ping((select v from _s where k = 'ping'), 'on_it') $$, '42501', null, 'SP-30 only the recipient can answer');
select pg_temp.as_user('10');
select throws_ok($$ select public.answer_ping((select v from _s where k = 'ping'), 'bogus') $$, '42501', null, 'SP-30b an unknown answer is refused');
select lives_ok($$ select public.answer_ping((select v from _s where k = 'ping'), 'on_it') $$, 'SP-31 the recipient answers');
select pg_temp.as_user('08');
select is((select status || ':' || response from public.pings where id = (select v from _s where k = 'ping')), 'acknowledged:on_it', 'SP-32 the sender sees the answer');

-- ---- unread and reading state
select pg_temp.as_user('10');
select is((select unread from public.my_spaces('b9000000-0000-4000-8000-000000000001') where name = 'Vocals'), 1, 'SP-48 one unread message (the deleted one is not counted)');
select lives_ok($$ select public.mark_space_read((select v from _s where k = 'vocals')) $$, 'SP-49 marking the space read works');
select is((select unread from public.my_spaces('b9000000-0000-4000-8000-000000000001') where name = 'Vocals'), 0, 'SP-50 and clears the count');
select pg_temp.as_user('06');
select throws_ok($$ select public.mark_space_read((select v from _s where k = 'vocals')) $$, '42501', null, 'SP-51 a non-member cannot mark a space read');
select throws_ok($$ select * from public.space_people((select v from _s where k = 'vocals')) $$, '42501', null, 'SP-52 nor list who is in it');
select is((select count(*) from public.space_people((select id from public.spaces where kind = 'public' and organisation_id = 'b9000000-0000-4000-8000-000000000001'))), 7::bigint, 'SP-54 the public space lists all 7 active members');
select pg_temp.as_user('08');
select is((select count(*) from public.space_people((select v from _s where k = 'vocals'))), 3::bigint, 'SP-53 a member sees the 3 people in Vocals');

-- ---- realtime topic rule
select is((select private.can_read_topic('org:b9000000-0000-4000-8000-000000000001:space:' || (select v from _s where k = 'vocals'))), true, 'SP-55 a member may listen to the space topic');
select pg_temp.as_user('06');
select is((select private.can_read_topic('org:b9000000-0000-4000-8000-000000000001:space:' || (select v from _s where k = 'vocals'))), false, 'SP-56 a non-member may not');
select pg_temp.as_user('09');
select is((select private.can_read_topic('org:b9000000-0000-4000-8000-000000000001:space:' || (select v from _s where k = 'vocals'))), false, 'SP-57 and another organisation may not');
select pg_temp.as_user('06');
select is((select private.can_read_topic('org:b9000000-0000-4000-8000-000000000001:me:c9000000-0000-4000-8000-000000000008')), false, 'SP-57b nobody may listen to someone else''s personal topic');

-- ---- announcements
select throws_ok($$ select public.post_announcement('b9000000-0000-4000-8000-000000000001', null, 'Hello', 'Everyone', false, false, null) $$, '42501', null, 'SP-33 a plain member cannot post an organisation-wide announcement');
select pg_temp.as_user('04');
insert into _s select 'ann', public.post_announcement('b9000000-0000-4000-8000-000000000001', null, 'Choir night moved', 'See the schedule', true, false, null);
insert into _s select 'crewann', public.post_announcement('b9000000-0000-4000-8000-000000000001', (select v from _s where k = 'crew'), 'Crew call', 'Load in at 4', false, false, null);
select pg_temp.as_user('06');
select is((select count(*) from public.announcements where id = (select v from _s where k = 'ann')), 1::bigint, 'SP-35 every member sees an organisation-wide announcement');
select is((select count(*) from public.announcements where id = (select v from _s where k = 'crewann')), 0::bigint, 'SP-38 but not one posted to a space they are not in');
select pg_temp.as_user('09');
select is((select count(*) from public.announcements), 0::bigint, 'SP-36 another organisation sees none');
select pg_temp.as_user('08');
select throws_ok($$ select public.post_announcement('b9000000-0000-4000-8000-000000000001', (select v from _s where k = 'vocals'), 'x', 'y', false, false, null) $$, '42501', null, 'SP-37 a space member who is not a moderator or publisher cannot post');
select pg_temp.as_user('06');
select throws_ok($$ select public.archive_announcement((select v from _s where k = 'ann')) $$, '42501', null, 'SP-39 a plain member cannot archive it');
select throws_ok($$ update public.announcements set title = 'hacked' where id = (select v from _s where k = 'ann') $$, '42501', null, 'SP-39b announcements cannot be edited directly');
select pg_temp.as_user('04');
select lives_ok($$ select public.archive_announcement((select v from _s where k = 'ann')) $$, 'SP-40 the publisher archives it');
select pg_temp.as_user('06');
select is((select count(*) from public.announcements where id = (select v from _s where k = 'ann')), 0::bigint, 'SP-41 and it disappears for members');

-- ---- meetings
select pg_temp.as_user('08');
insert into _s select 'meet', public.start_meeting((select v from _s where k = 'vocals'), 'Sectional');
select pg_temp.as_user('06');
select throws_ok($$ select public.start_meeting((select v from _s where k = 'vocals'), 'Intrusion') $$, '42501', null, 'SP-43 a non-member cannot start a meeting in Vocals');
select is((select count(*) from public.meetings), 0::bigint, 'SP-44 nor see its meetings (the room code stays private)');
select pg_temp.as_user('10');
select throws_ok($$ select public.end_meeting((select v from _s where k = 'meet')) $$, '42501', null, 'SP-45 only the starter or a moderator ends it');
select pg_temp.as_user('08');
select lives_ok($$ select public.end_meeting((select v from _s where k = 'meet')) $$, 'SP-46 the starter ends it');
select is((select (ended_at is not null)::text from public.meetings where id = (select v from _s where k = 'meet')), 'true', 'SP-47 and it is marked ended');

-- ---- leaving, archiving
select pg_temp.as_user('06');
select throws_ok($$ select public.remove_space_member((select v from _s where k = 'vocals'), 'c9000000-0000-4000-8000-000000000008') $$, '42501', null, 'SP-58 a stranger cannot remove someone from a space');
select pg_temp.as_user('10');
select lives_ok($$ select public.remove_space_member((select v from _s where k = 'vocals'), 'c9000000-0000-4000-8000-000000000010') $$, 'SP-59 a member can leave');
select is((select count(*) from public.my_spaces('b9000000-0000-4000-8000-000000000001') where name = 'Vocals'), 0::bigint, 'SP-60 and then no longer sees Vocals');
select pg_temp.as_user('06');
select throws_ok($$ select public.archive_space((select v from _s where k = 'crew')) $$, '42501', null, 'SP-64 a plain member cannot archive a space');
select pg_temp.as_user('04');
select throws_ok($$ select public.archive_space((select id from public.spaces where kind = 'public' and organisation_id = 'b9000000-0000-4000-8000-000000000001')) $$, '42501', null, 'SP-66 the public space cannot be archived');
select lives_ok($$ select public.archive_space((select v from _s where k = 'crew')) $$, 'SP-65 a channel manager archives a group space');
select is((select count(*) from public.spaces where id = (select v from _s where k = 'crew')), 0::bigint, 'SP-67 and it is hidden');

select * from finish();
rollback;
