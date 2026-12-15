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

-- constraints (as the owner)
select throws_ok($$ insert into public.notifications (organisation_id, recipient_membership_id, kind, title, dedupe_key) values ('bc000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000008', 'bogus', 'x', 'k1') $$, '23514', null, 'NT-00 an unknown kind is refused');
insert into public.notifications (organisation_id, recipient_membership_id, kind, title, dedupe_key) values ('bc000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000008', 'announcement', 'seed row', 'seed-1');
select throws_ok($$ insert into public.notifications (organisation_id, recipient_membership_id, kind, title, dedupe_key) values ('bc000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000008', 'announcement', 'again', 'seed-1') $$, '23505', null, 'NT-00b the same event cannot be stored twice for one person');
delete from public.notifications where dedupe_key = 'seed-1';

set local role authenticated;
select pg_temp.as_user('04');
insert into _s select 'org', rehearsal_id from public.create_rehearsal('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000003', null, 'Choir night', now() + interval '4 days', now() + interval '4 days 2 hours', 'Main hall', null, null, 'team');

reset role;
select is((select count(*) from public.notifications where rehearsal_id = (select v from _s where k = 'org') and kind = 'rehearsal_invited'), 6::bigint, 'NT-01 inviting 7 people notifies the 6 others');
select is((select count(*) from public.notifications where recipient_membership_id = 'cc000000-0000-4000-8000-000000000004'), 0::bigint, 'NT-02 the person who did it is not notified of their own action');
set local role authenticated;
select pg_temp.as_user('08');   -- Grace
select is((select count(*) from public.notifications), 1::bigint, 'NT-03 Grace sees exactly one notification: her own');
select is((select title || '|' || (body like '%Main hall%')::text from public.notifications), 'New rehearsal: Choir night|true', 'NT-03b with the title and the place');
select is((select count(*) from public.notifications where recipient_membership_id <> 'cc000000-0000-4000-8000-000000000008'), 0::bigint, 'NT-04 and none that belong to anyone else');
select pg_temp.as_user('09');   -- Heidi, other organisation
select is((select count(*) from public.notifications), 0::bigint, 'NT-05 another organisation sees none');
select pg_temp.as_user('08');
select throws_ok($$ insert into public.notifications (organisation_id, recipient_membership_id, kind, title, dedupe_key) values ('bc000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000008', 'announcement', 'forged', 'f1') $$, '42501', null, 'NT-06 a client cannot write a notification');
select throws_ok($$ update public.notifications set read_at = now() $$, '42501', null, 'NT-06b cannot edit one directly (only through mark_*_read)');
select throws_ok($$ delete from public.notifications $$, '42501', null, 'NT-06c and cannot delete one');
select pg_temp.as_user('04');
select is((select public.add_rehearsal_participants((select v from _s where k = 'org'), null, true)), 0, 'NT-07 inviting everyone again adds nobody');
reset role;
select is((select count(*) from public.notifications where rehearsal_id = (select v from _s where k = 'org')), 6::bigint, 'NT-07b so there are still exactly 6 notifications (no duplicates)');

-- ---- removal and re-adding
set local role authenticated;
select pg_temp.as_user('04');
select lives_ok($$ delete from public.rehearsal_participants where rehearsal_id = (select v from _s where k = 'org') and membership_id = 'cc000000-0000-4000-8000-000000000010' $$, 'NT-08 (setup) the director removes Ivan');
select pg_temp.as_user('10');
select is((select title from public.notifications where kind = 'rehearsal_removed'), 'Removed from rehearsal: Choir night', 'NT-08b Ivan is told he was removed');
select pg_temp.as_user('04');
select is((select public.add_rehearsal_participants((select v from _s where k = 'org'), array['cc000000-0000-4000-8000-000000000010']::uuid[], false)), 1, 'NT-09 (setup) and adds him back');
select pg_temp.as_user('10');
select is((select count(*) from public.notifications where kind = 'rehearsal_invited'), 2::bigint, 'NT-10 re-adding is a new event: a second invitation, but only one');

-- ---- answers, then a time change
select pg_temp.as_user('08');
select lives_ok($$ select public.rsvp_rehearsal((select id from public.rehearsal_participants where rehearsal_id = (select v from _s where k = 'org') and membership_id = 'cc000000-0000-4000-8000-000000000008'), 'accepted') $$, 'NT-11 (setup) Grace accepts');
select pg_temp.as_user('10');
select lives_ok($$ select public.rsvp_rehearsal((select id from public.rehearsal_participants where rehearsal_id = (select v from _s where k = 'org') and membership_id = 'cc000000-0000-4000-8000-000000000010'), 'tentative') $$, 'NT-11b (setup) Ivan says maybe');
select pg_temp.as_user('06');
select lives_ok($$ select public.rsvp_rehearsal((select id from public.rehearsal_participants where rehearsal_id = (select v from _s where k = 'org') and membership_id = 'cc000000-0000-4000-8000-000000000006'), 'declined') $$, 'NT-11c (setup) Erin declines');

select pg_temp.as_user('04');
insert into _c select 'before_time', count(*) from public.notifications;     -- Dan sees none; use the owner below
reset role;
insert into _c select 'all_before_time', count(*) from public.notifications where rehearsal_id = (select v from _s where k = 'org');
set local role authenticated;
select pg_temp.as_user('04');
update public.rehearsals set starts_at = starts_at + interval '2 hours', ends_at = ends_at + interval '2 hours' where id = (select v from _s where k = 'org');
reset role;
select is((select count(*) from public.notifications where kind = 'rehearsal_time_changed'), 6::bigint, 'NT-12 a time change notifies the 6 other participants, whatever they answered');
select is((select count(*) from public.notifications where kind = 'rehearsal_time_changed' and recipient_membership_id = 'cc000000-0000-4000-8000-000000000004'), 0::bigint, 'NT-12b but not the director who made it');
select is((select string_agg(m.display_name, ',' order by m.display_name) from public.notifications n join public.memberships m on m.id = n.recipient_membership_id
           where n.kind = 'rehearsal_time_changed' and n.body like '%Please confirm%'), 'Grace Singer,Ivan Singer', 'NT-13 only people who had accepted or said maybe are asked to confirm again');
select is((select string_agg(m.display_name, ',' order by m.display_name) from public.rehearsal_participants p join public.memberships m on m.id = p.membership_id where p.needs_reconfirmation), 'Grace Singer,Ivan Singer', 'NT-14 and exactly they are flagged as needing a fresh answer');
select is((select response_status from public.rehearsal_participants where membership_id = 'cc000000-0000-4000-8000-000000000008' and rehearsal_id = (select v from _s where k = 'org')), 'accepted', 'NT-15 Grace''s earlier answer is kept until she answers again');
select is((select response_status || ':' || needs_reconfirmation::text from public.rehearsal_participants where membership_id = 'cc000000-0000-4000-8000-000000000006' and rehearsal_id = (select v from _s where k = 'org')), 'declined:false', 'NT-16 someone who said "can''t come" is told but not asked again');
select is((select body like 'Now %(was %' from public.notifications where kind = 'rehearsal_time_changed' and recipient_membership_id = 'cc000000-0000-4000-8000-000000000006'), true, 'NT-17 the message says the new time and the old one');
set local role authenticated;
select pg_temp.as_user('08');
select is((select needs_reconfirmation from public.my_rehearsals('bc000000-0000-4000-8000-000000000001') where title = 'Choir night'), true, 'NT-18 Grace''s own list says she needs to confirm');
select lives_ok($$ select public.rsvp_rehearsal((select id from public.rehearsal_participants where rehearsal_id = (select v from _s where k = 'org') and membership_id = 'cc000000-0000-4000-8000-000000000008'), 'accepted') $$, 'NT-19 she confirms');
select is((select needs_reconfirmation from public.my_rehearsals('bc000000-0000-4000-8000-000000000001') where title = 'Choir night'), false, 'NT-19b and the flag clears');

-- ---- venue only, both, and changes that must stay silent
select pg_temp.as_user('04');
update public.rehearsals set location_text = 'Hall B' where id = (select v from _s where k = 'org');
reset role;
select is((select count(*) from public.notifications where kind = 'rehearsal_venue_changed' and body like '%Venue: Hall B.%'), 6::bigint, 'NT-20 a venue change notifies the 6, with the new venue');
insert into _c select 'silent', count(*) from public.notifications;
set local role authenticated;
select pg_temp.as_user('04');
update public.rehearsals set agenda = 'New agenda', objectives = 'New aim', title = 'Choir night (renamed)' where id = (select v from _s where k = 'org');
reset role;
select is((select count(*) from public.notifications), (select n from _c where k = 'silent'), 'NT-21 changing only the agenda, aim or title notifies nobody');
set local role authenticated;
select pg_temp.as_user('04');
update public.rehearsals set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour', location_text = 'Hall C' where id = (select v from _s where k = 'org');
reset role;
select is((select count(*) from public.notifications where kind = 'rehearsal_changed'), 6::bigint, 'NT-22 time and venue together make ONE notification per person');
select is((select max(c) from (select count(*) c from public.notifications where kind = 'rehearsal_changed' group by recipient_membership_id) x), 1::bigint, 'NT-22b never two for one person');

-- ---- cancel and restore
set local role authenticated;
select pg_temp.as_user('04');
select lives_ok($$ select public.cancel_rehearsal((select v from _s where k = 'org'), 'Hall flooded') $$, 'NT-30 (setup) the director cancels');
reset role;
select is((select count(*) from public.notifications where kind = 'rehearsal_cancelled' and body like '%Hall flooded%'), 6::bigint, 'NT-31 everyone else is told, with the reason');
set local role authenticated;
select pg_temp.as_user('06');
select is((select count(*) from public.notifications where kind = 'rehearsal_cancelled'), 1::bigint, 'NT-32 and Erin sees hers');
select pg_temp.as_user('08');
select throws_ok($$ select public.rsvp_rehearsal((select id from public.rehearsal_participants where rehearsal_id = (select v from _s where k = 'org') and membership_id = 'cc000000-0000-4000-8000-000000000008'), 'accepted') $$, '23514', null, 'NT-33 nobody can answer a cancelled rehearsal');
select is((select status from public.my_rehearsals('bc000000-0000-4000-8000-000000000001') where title = 'Choir night (renamed)'), 'cancelled', 'NT-34 it stays in Grace''s list, marked cancelled (so the dashboard can show it)');
select pg_temp.as_user('04');
select lives_ok($$ select public.restore_rehearsal((select v from _s where k = 'org')) $$, 'NT-35 (setup) the director restores it');
reset role;
select is((select count(*) from public.notifications where kind = 'rehearsal_restored' and body like '%Please confirm again.'), 6::bigint, 'NT-36 everyone is told it is back on');
select is((select string_agg(m.display_name, ',' order by m.display_name) from public.rehearsal_participants p join public.memberships m on m.id = p.membership_id where p.needs_reconfirmation), 'Grace Singer,Ivan Singer', 'NT-37 and those who had accepted or said maybe are asked again');

-- ---- a team rehearsal reaches only that team; a repeat sends one summary
set local role authenticated;
select pg_temp.as_user('07');
insert into _s select 'team', rehearsal_id from public.create_rehearsal('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000001', null, 'Team T practice', now() + interval '5 days', now() + interval '5 days 2 hours', 'Room 2', null, null, 'team');
select pg_temp.as_user('06');
select is((select count(*) from public.notifications n where n.rehearsal_id = (select v from _s where k = 'team')), 0::bigint, 'NT-40 a plain member hears nothing about a rehearsal for a team they are not on');
select pg_temp.as_user('08');
select is((select count(*) from public.notifications n where n.rehearsal_id = (select v from _s where k = 'team')), 1::bigint, 'NT-41 a team member is invited');
select pg_temp.as_user('07');
select is((select count(*) from public.notifications where rehearsal_id = (select v from _s where k = 'team')), 0::bigint, 'NT-42 the leader who created it is not notified of it');
select is((select public.repeat_rehearsal((select v from _s where k = 'team'), 3)), 3, 'NT-43 (setup) the leader repeats it for 3 weeks');
reset role;
select is((select count(*) from public.notifications n join public.rehearsals r on r.id = n.rehearsal_id where n.kind = 'rehearsal_invited' and r.title = 'Team T practice' and r.id <> (select v from _s where k = 'team')), 0::bigint, 'NT-44 the copies do not send one invitation each');
select is((select count(*) from public.notifications where kind = 'rehearsal_series' and recipient_membership_id = 'cc000000-0000-4000-8000-000000000008'), 1::bigint, 'NT-45 Grace gets ONE summary for the 3 weeks');
select is((select count(*) from public.notifications where kind = 'rehearsal_series' and recipient_membership_id = 'cc000000-0000-4000-8000-000000000007'), 0::bigint, 'NT-45b the leader gets none');
select is((select count(*) from public.rehearsal_participants p join public.rehearsals r on r.id = p.rehearsal_id where r.title = 'Team T practice'), 12::bigint, 'NT-46 while the 3 copies really have their 3 participants each (4 rehearsals x 3)');

-- ---- announcements
set local role authenticated;
select pg_temp.as_user('04');
insert into _s select 'plain', public.post_announcement('bc000000-0000-4000-8000-000000000001', null, 'Plain notice', 'Nothing urgent', false, false, null);
insert into _s select 'imp', public.post_announcement('bc000000-0000-4000-8000-000000000001', null, 'Rehearsal moved', 'Thursday is now Friday', true, false, null);
reset role;
select is((select count(*) from public.notifications where announcement_id = (select v from _s where k = 'plain')), 0::bigint, 'NT-50 an ordinary announcement sends no notification');
select is((select count(*) from public.notifications where announcement_id = (select v from _s where k = 'imp')), 6::bigint, 'NT-51 an important organisation-wide announcement notifies the 6 other members');
set local role authenticated;
select pg_temp.as_user('04');
insert into _s select 'vocals', id from public.spaces where name = 'Vocals' and organisation_id = 'bc000000-0000-4000-8000-000000000001';
select is((select public.add_team_to_space((select v from _s where k = 'vocals'), 'ec000000-0000-4000-8000-000000000001')), 3, 'NT-52 (setup) Team T joins Vocals');
insert into _s select 'impv', public.post_announcement('bc000000-0000-4000-8000-000000000001', (select v from _s where k = 'vocals'), 'Alto call', 'Bring pencils', true, false, null);
reset role;
select is((select string_agg(m.display_name, ',' order by m.display_name) from public.notifications n join public.memberships m on m.id = n.recipient_membership_id where n.announcement_id = (select v from _s where k = 'impv')),
          'Felix TeamLeader,Grace Singer,Ivan Singer', 'NT-53 an important space announcement reaches that space''s members only');
select is((select count(*) from public.notifications where recipient_membership_id = 'cc000000-0000-4000-8000-000000000009'), 0::bigint, 'NT-54 nothing was ever written for the other organisation');

-- ---- reading state
set local role authenticated;
select pg_temp.as_user('08');
insert into _c select 'g_unread', count(*) from public.notifications where read_at is null;
insert into _s select 'gn', id from public.notifications order by created_at desc limit 1;
select cmp_ok((select n from _c where k = 'g_unread'), '>', 1::bigint, 'NT-60 Grace has several unread notifications');
select lives_ok($$ select public.mark_notification_read((select v from _s where k = 'gn')) $$, 'NT-61 she marks one read');
select is((select count(*) from public.notifications where read_at is null), (select n - 1 from _c where k = 'g_unread'), 'NT-62 the unread count drops by exactly one');
select lives_ok($$ select public.mark_notification_read((select v from _s where k = 'gn')) $$, 'NT-63 marking it again is harmless');
select pg_temp.as_user('06');
select throws_ok($$ select public.mark_notification_read((select v from _s where k = 'gn')) $$, '42501', null, 'NT-64 nobody can mark someone else''s notification');
select throws_ok($$ select public.mark_notification_read('99999999-0000-4000-8000-000000000099') $$, '42501', null, 'NT-65 nor one that does not exist (no way to probe)');
insert into _c select 'e_unread', count(*) from public.notifications where read_at is null;
select pg_temp.as_user('08');
select is((select public.mark_all_notifications_read('bc000000-0000-4000-8000-000000000001')), (select (n - 1)::int from _c where k = 'g_unread'), 'NT-66 mark all read returns how many it changed');
select is((select count(*) from public.notifications where read_at is null), 0::bigint, 'NT-67 and nothing is unread');
select is((select public.mark_all_notifications_read('bc000000-0000-4000-8000-000000000001')), 0, 'NT-68 doing it again changes nothing');
select pg_temp.as_user('06');
select is((select count(*) from public.notifications where read_at is null), (select n from _c where k = 'e_unread'), 'NT-69 Erin''s unread notifications were not touched by Grace');
select pg_temp.as_user('09');
select throws_ok($$ select public.mark_all_notifications_read('bc000000-0000-4000-8000-000000000001') $$, '42501', null, 'NT-70 another organisation cannot mark anything here');
select pg_temp.as_user('04');
select throws_ok($$ select public.mark_all_notifications_read('bc000000-0000-4000-8000-000000000002') $$, '42501', null, 'NT-71 nor can a member reach into another organisation');


-- privileges: notifications are written by triggers only; signed-in users can read their own rows and change nothing but read state
select is(has_table_privilege('authenticated', 'public.notifications', 'insert,delete'), false, 'NOT-90 clients cannot insert or delete notifications');
select is(has_table_privilege('anon', 'public.notifications', 'select,insert,update,delete'), false, 'NOT-90b anonymous users have no access to notifications');
select is(has_function_privilege('authenticated', 'private.notify(uuid,uuid,text,text,text,uuid,uuid,text)', 'execute'), false, 'NOT-90c clients cannot call the notify function');

select * from finish();
rollback;
