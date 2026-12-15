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
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on
    (r.system_key = 'owner' and m.display_name in ('Alice Owner', 'Heidi Other')) or (r.system_key = 'pastor' and m.display_name = 'Carol Pastor')
    or (r.system_key = 'worship_director' and m.display_name = 'Dan Director');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id, scope_type, team_id)
  select m.organisation_id, m.id, r.id, 'team', 'ec000000-0000-4000-8000-000000000002' from public.memberships m join public.roles r on r.system_key = 'choir_leader' where m.display_name = 'Dan Director';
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

-- AT-*: audience targeting, voice-part / instrument profiles, team-membership synchronisation, spaces that follow teams (M-068).
-- Org: 7 active members. 01 Alice owner, 03 Carol pastor, 04 Dan worship director, 06 Erin, 07 Felix (leads Team T), 08 Grace, 10 Ivan. 09 Heidi is another organisation.
-- Team T = Felix, Grace, Ivan. Team U = Erin, Ivan (Ivan is in BOTH, to prove nobody is invited twice).
insert into public.team_memberships (organisation_id, team_id, membership_id) values ('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000002', 'cc000000-0000-4000-8000-000000000006'), ('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000002', 'cc000000-0000-4000-8000-000000000010');
create function pg_temp.cnt(rid uuid) returns bigint language sql as $$ select count(*) from public.rehearsal_participants where rehearsal_id = rid $$;
create function pg_temp.has(rid uuid, mid uuid) returns bigint language sql as $$ select count(*) from public.rehearsal_participants where rehearsal_id = rid and membership_id = mid $$;
create function pg_temp.sid(k text) returns uuid language sql as $$ select v from _s where k = $1 $$;
grant execute on function pg_temp.cnt(uuid), pg_temp.has(uuid, uuid), pg_temp.sid(text) to authenticated;

-- ------------------------------------------------------------------ profiles
set local role authenticated;
select pg_temp.as_user('08');   -- Grace
select lives_ok($$ select public.set_my_profile('bc000000-0000-4000-8000-000000000001', array['soprano','alto'], 'soprano', array['Piano','Acoustic guitar'], 'Piano') $$, 'AT-01 a member sets her own voice parts and instruments');
select is((select string_agg(voice_part || case when is_primary then '*' else '' end, ',' order by voice_part) from public.member_voice_parts where membership_id = 'cc000000-0000-4000-8000-000000000008'), 'alto,soprano*', 'AT-01b with one primary voice part');
select is((select string_agg(instrument || case when is_primary then '*' else '' end, ',' order by instrument) from public.member_instruments where membership_id = 'cc000000-0000-4000-8000-000000000008'), 'Acoustic guitar,Piano*', 'AT-01c and one primary instrument');
select throws_ok($$ select public.set_my_profile('bc000000-0000-4000-8000-000000000001', array['yodeller'], null, '{}', null) $$, '22023', null, 'AT-02 an unknown voice part is refused');
select throws_ok($$ select public.set_my_profile('bc000000-0000-4000-8000-000000000001', array['soprano'], 'bass', '{}', null) $$, '22023', null, 'AT-03 the primary must be one of the chosen parts');
select lives_ok($$ select public.set_my_profile('bc000000-0000-4000-8000-000000000001', array['soprano','alto'], 'soprano', array['Piano','piano','PIANO'], 'piano') $$, 'AT-04 the same instrument typed three ways is stored once');
select is((select count(*) from public.member_instruments where membership_id = 'cc000000-0000-4000-8000-000000000008'), 1::bigint, 'AT-04b (and the old guitar entry is gone)');
select throws_ok($$ select public.set_member_profile('cc000000-0000-4000-8000-000000000006', array['tenor'], 'tenor', '{}', null) $$, '42501', null, 'AT-05 a member cannot edit another member''s profile');
select throws_ok($$ insert into public.member_voice_parts (organisation_id, membership_id, voice_part) values ('bc000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000008', 'bass') $$, '42501', null, 'AT-08 and cannot write the tables directly');
select pg_temp.as_user('01');   -- Alice, owner
select lives_ok($$ select public.set_member_profile('cc000000-0000-4000-8000-000000000006', array['tenor'], 'tenor', array['Drums'], 'Drums') $$, 'AT-06 an owner (members.manage) can set a member''s profile');
select pg_temp.as_user('09');   -- Heidi, other organisation
select is((select count(*) from public.member_voice_parts), 0::bigint, 'AT-07 another organisation sees no voice parts');
select throws_ok($$ select public.set_member_profile('cc000000-0000-4000-8000-000000000006', array['bass'], null, '{}', null) $$, '42501', null, 'AT-07b and cannot edit anyone here');

-- ------------------------------------------------------------------ creating with an audience
select pg_temp.as_user('04');   -- Dan, worship director (organisation level)
insert into _s select 'two', rehearsal_id from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'Choir + Band', now() + interval '3 days', now() + interval '3 days 2 hours', 'Hall', null, null,
  '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000001"},{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000002"}]'::jsonb);

insert into _s select 'sop', rehearsal_id from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'Sopranos', now() + interval '6 days', now() + interval '6 days 2 hours', null, null, null, '[{"kind":"voice_part","voice_part":"soprano","team_id":"ec000000-0000-4000-8000-000000000001"}]'::jsonb);
insert into _s select 'sopU', rehearsal_id from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'Sopranos in U', now() + interval '6 days', now() + interval '6 days 2 hours', null, null, null, '[{"kind":"voice_part","voice_part":"soprano","team_id":"ec000000-0000-4000-8000-000000000002"}]'::jsonb);
insert into _s select 'piano', rehearsal_id from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'Pianists', now() + interval '6 days', now() + interval '6 days 2 hours', null, null, null, '[{"kind":"instrument","instrument":"PIANO","team_id":"ec000000-0000-4000-8000-000000000001"}]'::jsonb);
insert into _s select 'who', rehearsal_id from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000001', null, 'Named', now() + interval '6 days', now() + interval '6 days 2 hours', null, null, null, '[{"kind":"member","membership_id":"cc000000-0000-4000-8000-000000000006"}]'::jsonb);
reset role;
select is(pg_temp.cnt(pg_temp.sid('two')), 4::bigint, 'AT-10 two teams: the union (Felix, Grace, Ivan, Erin), counted once each');
select is(pg_temp.has(pg_temp.sid('two'), 'cc000000-0000-4000-8000-000000000010'), 1::bigint, 'AT-10b Ivan (in both teams) has exactly one invitation');
select is((select count(*) from public.notifications where rehearsal_id = pg_temp.sid('two') and recipient_membership_id = 'cc000000-0000-4000-8000-000000000010'), 1::bigint, 'AT-10c and exactly one notification');
select is((select team_id from public.rehearsals where id = pg_temp.sid('two')), 'ec000000-0000-4000-8000-000000000001'::uuid, 'AT-10d the owning team is the first one named');
select is((select count(*) from public.rehearsal_audiences where rehearsal_id = pg_temp.sid('two')), 2::bigint, 'AT-17 the audience is stored (auditable)');
select is((select count(*) from public.audit_events where action = 'rehearsal.audience_set' and resource_id = pg_temp.sid('two')), 1::bigint, 'AT-17b with an audit event');
select is(pg_temp.cnt(pg_temp.sid('sop')), 1::bigint, 'AT-12 sopranos of Team T: only the soprano (Grace)');
select is(pg_temp.cnt(pg_temp.sid('sopU')), 0::bigint, 'AT-13 sopranos inside Team U: Grace is not in U, so nobody');
select is(pg_temp.cnt(pg_temp.sid('piano')), 1::bigint, 'AT-14 an instrument matches whatever the case');
select is(pg_temp.cnt(pg_temp.sid('who')), 1::bigint, 'AT-16 a named person');
set local role authenticated; select pg_temp.as_user('04');
select throws_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000001', null, 'Cross', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[{"kind":"member","membership_id":"cc000000-0000-4000-8000-000000000009"}]'::jsonb) $$, '23503', null, 'AT-15 a person from another organisation cannot be named');
select throws_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, gen_random_uuid(), 'Atomic', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000001"}]'::jsonb) $$, '23503', null, 'AT-22 a bad service reference fails the whole call');
select is((select count(*) from public.rehearsals where title in ('Cross', 'Atomic')), 0::bigint, 'AT-22b and leaves no half-made rehearsal behind');
select throws_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000001', null, 'x', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[{"kind":"nonsense"}]'::jsonb) $$, '22023', null, 'AT-19 an unknown audience kind is refused');
select throws_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'x', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '{"kind":"organisation"}'::jsonb) $$, '22023', null, 'AT-19b an audience that is not a list is refused');
select throws_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'x', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, (select jsonb_agg(jsonb_build_object('kind','team','team_id','ec000000-0000-4000-8000-000000000001')) from generate_series(1,51))) $$, '22023', null, 'AT-19c more than 50 audience rows is refused');

select throws_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'x', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[{"kind":"organisation"},{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000001"}]'::jsonb) $$, '42501', null, 'AT-11 nobody plans an organisation-wide rehearsal any more, not even a worship director who leads a team');

-- ------------------------------------------------------------------ who may target whom
select pg_temp.as_user('07');   -- Felix leads Team T only
select lives_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'T only', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000001"}]'::jsonb) $$, 'AT-18 a team leader can invite their own team');
select throws_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'x', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000002"}]'::jsonb) $$, '42501', null, 'AT-18b but not another team');
select throws_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'x', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000001"},{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000002"}]'::jsonb) $$, '42501', null, 'AT-18c nor both teams when they lead only one');
select throws_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'x', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[{"kind":"organisation"}]'::jsonb) $$, '42501', null, 'AT-18d nor the whole organisation');
select throws_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'x', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[{"kind":"voice_part","voice_part":"soprano"}]'::jsonb) $$, '42501', null, 'AT-18e nor every soprano in the organisation');
select lives_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'T sopranos', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[{"kind":"voice_part","voice_part":"soprano","team_id":"ec000000-0000-4000-8000-000000000001"}]'::jsonb) $$, 'AT-18f but the sopranos of their own team are fine');
select pg_temp.as_user('06');   -- Erin, plain member
select throws_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'x', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[]'::jsonb) $$, '42501', null, 'AT-20 a plain member cannot schedule');
select is((select count(*) from public.rehearsal_audiences), 0::bigint, 'AT-39 a plain member cannot read who a rehearsal was aimed at');
select pg_temp.as_user('09');   -- Heidi
select throws_ok($$ select * from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'x', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[]'::jsonb) $$, '42501', null, 'AT-21 another organisation cannot schedule here');
select is((select count(*) from public.rehearsal_audiences), 0::bigint, 'AT-39c another organisation sees no audiences');
select pg_temp.as_user('04');
select cmp_ok((select count(*) from public.rehearsal_audiences), '>', 0::bigint, 'AT-39b but the director can');

-- ------------------------------------------------------------------ synchronisation
insert into _s select 'syncU', rehearsal_id from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'Team U night', now() + interval '2 days', now() + interval '2 days 2 hours', null, null, null, '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000002"}]'::jsonb);
select public.add_rehearsal_participants(pg_temp.sid('syncU'), array['cc000000-0000-4000-8000-000000000003']::uuid[], false);   -- Carol invited by hand
reset role;
select is(pg_temp.cnt(pg_temp.sid('syncU')), 3::bigint, 'AT-30a Team U night: Erin, Ivan (audience) and Carol (by hand)');
insert into public.team_memberships (organisation_id, team_id, membership_id) values ('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000002', 'cc000000-0000-4000-8000-000000000008');
select is((select added_via from public.rehearsal_participants where rehearsal_id = pg_temp.sid('syncU') and membership_id = 'cc000000-0000-4000-8000-000000000008'), 'audience', 'AT-30 someone who joins the team later is invited');
select is((select count(*) from public.notifications where rehearsal_id = pg_temp.sid('syncU') and recipient_membership_id = 'cc000000-0000-4000-8000-000000000008' and kind = 'rehearsal_invited'), 1::bigint, 'AT-30b and told once');
update public.team_memberships set status = 'inactive' where team_id = 'ec000000-0000-4000-8000-000000000002' and membership_id = 'cc000000-0000-4000-8000-000000000010';
select is(pg_temp.has(pg_temp.sid('syncU'), 'cc000000-0000-4000-8000-000000000010'), 0::bigint, 'AT-31 someone who leaves the team is taken off its future rehearsals');
select is((select count(*) from public.notifications where rehearsal_id = pg_temp.sid('syncU') and recipient_membership_id = 'cc000000-0000-4000-8000-000000000010' and kind = 'rehearsal_removed'), 1::bigint, 'AT-31b and told');
select is(pg_temp.has(pg_temp.sid('syncU'), 'cc000000-0000-4000-8000-000000000010') + pg_temp.has(pg_temp.sid('two'), 'cc000000-0000-4000-8000-000000000010'), 1::bigint, 'AT-31c but stays on the rehearsal that also names his other team (T)');
update public.team_memberships set status = 'inactive' where team_id = 'ec000000-0000-4000-8000-000000000002' and membership_id = 'cc000000-0000-4000-8000-000000000006';
select is(pg_temp.has(pg_temp.sid('syncU'), 'cc000000-0000-4000-8000-000000000003'), 1::bigint, 'AT-32 a person invited by hand is never removed by synchronisation');
select is(pg_temp.has(pg_temp.sid('syncU'), 'cc000000-0000-4000-8000-000000000006'), 0::bigint, 'AT-32b while the team leaver (Erin) is');
update public.team_memberships set status = 'active' where team_id = 'ec000000-0000-4000-8000-000000000002' and membership_id = 'cc000000-0000-4000-8000-000000000006';
select is(pg_temp.has(pg_temp.sid('syncU'), 'cc000000-0000-4000-8000-000000000006'), 1::bigint, 'AT-32c and coming back brings her back');
-- someone with attendance is never removed
set local role authenticated; select pg_temp.as_user('04');
insert into _s select 'soon', rehearsal_id from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'Starting soon', now() + interval '20 minutes', now() + interval '2 hours', null, null, null, '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000002"}]'::jsonb);
select public.record_attendance(pg_temp.sid('soon'), 'cc000000-0000-4000-8000-000000000006', 'present');
reset role;
update public.team_memberships set status = 'inactive' where team_id = 'ec000000-0000-4000-8000-000000000002' and membership_id = 'cc000000-0000-4000-8000-000000000006';
select is(pg_temp.has(pg_temp.sid('soon'), 'cc000000-0000-4000-8000-000000000006'), 1::bigint, 'AT-33 someone with a recorded attendance stays on the rehearsal');
update public.team_memberships set status = 'active' where team_id = 'ec000000-0000-4000-8000-000000000002' and membership_id = 'cc000000-0000-4000-8000-000000000006';
-- finished rehearsals are history
insert into public.rehearsals (organisation_id, team_id, title, starts_at, ends_at) values ('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000002', 'Last week', now() - interval '8 days', now() - interval '8 days' + interval '2 hours');
insert into public.rehearsal_audiences (organisation_id, rehearsal_id, kind, team_id) select 'bc000000-0000-4000-8000-000000000001', id, 'team', 'ec000000-0000-4000-8000-000000000002' from public.rehearsals where title = 'Last week';
insert into public.team_memberships (organisation_id, team_id, membership_id) values ('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000002', 'cc000000-0000-4000-8000-000000000001');
select is((select count(*) from public.rehearsal_participants p join public.rehearsals r on r.id = p.rehearsal_id where r.title = 'Last week'), 0::bigint, 'AT-34 a rehearsal that has finished is never changed by a later team change');
delete from public.team_memberships where team_id = 'ec000000-0000-4000-8000-000000000002' and membership_id = 'cc000000-0000-4000-8000-000000000001';
-- suspension
update public.memberships set status = 'suspended' where id = 'cc000000-0000-4000-8000-000000000008';
select is(pg_temp.has(pg_temp.sid('syncU'), 'cc000000-0000-4000-8000-000000000008'), 0::bigint, 'AT-35 a suspended member is taken off audience rehearsals');
update public.memberships set status = 'active' where id = 'cc000000-0000-4000-8000-000000000008';
select is(pg_temp.has(pg_temp.sid('syncU'), 'cc000000-0000-4000-8000-000000000008'), 1::bigint, 'AT-35b and returns when reinstated');
-- profile changes
set local role authenticated; select pg_temp.as_user('04');
insert into _s select 'tenors', rehearsal_id from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', null, null, 'Tenors', now() + interval '4 days', now() + interval '4 days 2 hours', null, null, null, '[{"kind":"voice_part","voice_part":"tenor","team_id":"ec000000-0000-4000-8000-000000000002"}]'::jsonb);
reset role;
select is(pg_temp.has(pg_temp.sid('tenors'), 'cc000000-0000-4000-8000-000000000006'), 1::bigint, 'AT-36a Erin is a tenor, so she is on the tenors rehearsal');
set local role authenticated; select pg_temp.as_user('06');
select public.set_my_profile('bc000000-0000-4000-8000-000000000001', array['alto'], 'alto', '{}', null);
reset role;
select is(pg_temp.has(pg_temp.sid('tenors'), 'cc000000-0000-4000-8000-000000000006'), 0::bigint, 'AT-36 changing voice part moves her off it');
-- changing the audience
set local role authenticated; select pg_temp.as_user('04');
select lives_ok($$ select public.set_rehearsal_audience(pg_temp.sid('syncU'), '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000001"}]'::jsonb) $$, 'AT-37 the audience can be changed');
reset role;
select is((pg_temp.has(pg_temp.sid('syncU'), 'cc000000-0000-4000-8000-000000000007') + pg_temp.has(pg_temp.sid('syncU'), 'cc000000-0000-4000-8000-000000000003')), 2::bigint, 'AT-37b Team T people are in, and the hand-invited Carol stays');
select is(pg_temp.has(pg_temp.sid('syncU'), 'cc000000-0000-4000-8000-000000000006'), 0::bigint, 'AT-37c Team U-only people are out');
set local role authenticated; select pg_temp.as_user('06');
select throws_ok($$ select public.set_rehearsal_audience(pg_temp.sid('syncU'), '[]'::jsonb) $$, '42501', null, 'AT-38 a member cannot change who is invited');
select pg_temp.as_user('07');
select throws_ok($$ select public.set_rehearsal_audience(pg_temp.sid('syncU'), '[{"kind":"organisation"}]'::jsonb) $$, '42501', null, 'AT-38b a team leader cannot widen it to everyone');

-- ------------------------------------------------------------------ spaces follow linked teams
select pg_temp.as_user('01');
insert into _s select 'space', public.create_space('bc000000-0000-4000-8000-000000000001', 'Team T crew', null, null);
select is(public.add_team_to_space(pg_temp.sid('space'), 'ec000000-0000-4000-8000-000000000001'), 3::integer, 'AT-50 linking Team T adds its 3 members to the space');
reset role;
select is((select count(*) from public.space_members where space_id = pg_temp.sid('space') and source_team_id = 'ec000000-0000-4000-8000-000000000001'), 3::bigint, 'AT-50b recorded as coming from the team');
update public.team_memberships set status = 'inactive' where team_id = 'ec000000-0000-4000-8000-000000000001' and membership_id = 'cc000000-0000-4000-8000-000000000008';
select is((select count(*) from public.space_members where space_id = pg_temp.sid('space') and membership_id = 'cc000000-0000-4000-8000-000000000008'), 0::bigint, 'AT-51 leaving the team removes the member from its space');
select is((select count(*) from public.space_members where space_id = pg_temp.sid('space') and role = 'moderator'), 1::bigint, 'AT-51b the space''s own moderator is untouched');
insert into public.team_memberships (organisation_id, team_id, membership_id) values ('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000006');
select is((select count(*) from public.space_members where space_id = pg_temp.sid('space') and membership_id = 'cc000000-0000-4000-8000-000000000006'), 1::bigint, 'AT-55 joining the team adds the member to its space');
update public.team_memberships set status = 'active' where team_id = 'ec000000-0000-4000-8000-000000000001' and membership_id = 'cc000000-0000-4000-8000-000000000008';
set local role authenticated; select pg_temp.as_user('01');
select public.add_team_to_space(pg_temp.sid('space'), 'ec000000-0000-4000-8000-000000000002');
reset role;
update public.team_memberships set status = 'inactive' where team_id = 'ec000000-0000-4000-8000-000000000001' and membership_id = 'cc000000-0000-4000-8000-000000000010';
select is((select count(*) from public.space_members where space_id = pg_temp.sid('space') and membership_id = 'cc000000-0000-4000-8000-000000000010'), 0::bigint, 'AT-52 Ivan left T but U is linked and he was inactive in U: out');
update public.team_memberships set status = 'active' where team_id = 'ec000000-0000-4000-8000-000000000002' and membership_id = 'cc000000-0000-4000-8000-000000000010';
select is((select count(*) from public.space_members where space_id = pg_temp.sid('space') and membership_id = 'cc000000-0000-4000-8000-000000000010'), 1::bigint, 'AT-52b and rejoining a linked team restores it');
insert into public.space_members (space_id, organisation_id, membership_id) values (pg_temp.sid('space'), 'bc000000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000003');
set local role authenticated; select pg_temp.as_user('01');
select public.remove_team_from_space(pg_temp.sid('space'), 'ec000000-0000-4000-8000-000000000002');
reset role;
select is((select count(*) from public.space_members where space_id = pg_temp.sid('space') and membership_id = 'cc000000-0000-4000-8000-000000000003'), 1::bigint, 'AT-53 a member added by hand is not removed by team sync');
select is((select count(*) from public.space_teams where space_id = pg_temp.sid('space')), 1::bigint, 'AT-54 unlinking a team removes only that link');
set local role authenticated; select pg_temp.as_user('06');
select throws_ok($$ select public.add_team_to_space(pg_temp.sid('space'), 'ec000000-0000-4000-8000-000000000001') $$, '42501', null, 'AT-56 a plain member cannot link a team');
select pg_temp.as_user('01');
select throws_ok($$ select public.add_team_to_space(pg_temp.sid('space'), 'ec000000-0000-4000-8000-0000000000ff') $$, '42501', null, 'AT-56b nor a team from nowhere');

-- ------------------------------------------------------------------ previewing who a choice would reach (nothing is saved or sent)
select pg_temp.as_user('04');
select throws_ok($$ select * from public.preview_audience('bc000000-0000-4000-8000-000000000001', null, '[{"kind":"organisation"}]'::jsonb) $$, '42501', null, 'AT-60 "everyone" cannot be previewed: nobody plans an organisation-wide rehearsal');
select is((select invited from public.preview_audience('bc000000-0000-4000-8000-000000000001', null, '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000001"},{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000002"}]'::jsonb)), 4, 'AT-60b and that two overlapping teams mean 4, not 5');
select is((select sample from public.preview_audience('bc000000-0000-4000-8000-000000000001', null, '[{"kind":"voice_part","voice_part":"soprano","team_id":"ec000000-0000-4000-8000-000000000001"}]'::jsonb)), array['Grace Singer'], 'AT-60c with a few names');
select is((select invited from public.preview_audience('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000001', '[]'::jsonb)), 0, 'AT-60d and 0 when nobody is chosen');
select pg_temp.as_user('07');
select throws_ok($$ select * from public.preview_audience('bc000000-0000-4000-8000-000000000001', null, '[{"kind":"organisation"}]'::jsonb) $$, '42501', null, 'AT-61 a team leader cannot even preview an audience they could not send to');
select pg_temp.as_user('06');
select throws_ok($$ select * from public.preview_audience('bc000000-0000-4000-8000-000000000001', null, '[]'::jsonb) $$, '42501', null, 'AT-61b nor can a plain member');
select pg_temp.as_user('09');
select throws_ok($$ select * from public.preview_audience('bc000000-0000-4000-8000-000000000001', null, '[]'::jsonb) $$, '42501', null, 'AT-61c nor another organisation');
reset role;
select is((select count(*) from public.rehearsals where organisation_id = 'bc000000-0000-4000-8000-000000000001' and title = 'preview'), 0::bigint, 'AT-62 previewing creates nothing');


-- ------------------------------------------------------------------ hardening checks added after deliberate-sabotage runs (scripts/local-stack/mutate.sh)
reset role;
-- the sync function itself (not only its triggers) never touches a finished rehearsal
insert into public.team_memberships (organisation_id, team_id, membership_id) values ('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000002', 'cc000000-0000-4000-8000-000000000001');
alter table public.team_memberships disable trigger team_memberships_sync;
select private.sync_rehearsal_audience(id) from public.rehearsals where title = 'Last week';
alter table public.team_memberships enable trigger team_memberships_sync;
select is((select count(*) from public.rehearsal_participants p join public.rehearsals r on r.id = p.rehearsal_id where r.title = 'Last week'), 0::bigint, 'AT-70 a direct sync of a finished rehearsal changes nothing (history is kept)');
delete from public.team_memberships where team_id = 'ec000000-0000-4000-8000-000000000002' and membership_id = 'cc000000-0000-4000-8000-000000000001';
-- a team leader editing the audience of their OWN team's rehearsal cannot widen it beyond their authority
set local role authenticated; select pg_temp.as_user('07');
insert into _s select 'tlead', rehearsal_id from public.create_rehearsal_targeted('bc000000-0000-4000-8000-000000000001', 'ec000000-0000-4000-8000-000000000001', null, 'Leader practice', now() + interval '3 days', now() + interval '3 days 2 hours', null, null, null, '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000001"}]'::jsonb);
select throws_ok($$ select public.set_rehearsal_audience(pg_temp.sid('tlead'), '[{"kind":"organisation"}]'::jsonb) $$, '42501', null, 'AT-74 a team leader cannot widen their team rehearsal to the whole organisation');
select throws_ok($$ select public.set_rehearsal_audience(pg_temp.sid('tlead'), '[{"kind":"voice_part","voice_part":"alto"}]'::jsonb) $$, '42501', null, 'AT-74b nor to a voice part across the whole organisation');
select throws_ok($$ select public.set_rehearsal_audience(pg_temp.sid('tlead'), '[{"kind":"team","team_id":"ec000000-0000-4000-8000-000000000002"}]'::jsonb) $$, '42501', null, 'AT-74c nor to a team they do not lead');
select lives_ok($$ select public.set_rehearsal_audience(pg_temp.sid('tlead'), '[{"kind":"voice_part","voice_part":"alto","team_id":"ec000000-0000-4000-8000-000000000001"}]'::jsonb) $$, 'AT-74d but may narrow it to a part of their own team');
reset role;
-- who can read which link rows
set local role authenticated; select pg_temp.as_user('09');
select is((select count(*) from public.space_teams), 0::bigint, 'AT-71 another organisation reads no space/team links');
select is((select count(*) from public.rehearsal_audiences), 0::bigint, 'AT-71b nor any audience definitions');
select is((select count(*) from public.member_voice_parts), 0::bigint, 'AT-71c nor any voice parts');
reset role;
-- privileges are exactly as designed: read-only tables, no anonymous or private-function access (a wrong GRANT must fail even if RLS would still hold)
select is(has_table_privilege('authenticated', 'public.rehearsal_audiences', 'insert,update,delete'), false, 'AT-72 clients cannot write audience definitions');
select is(has_table_privilege('authenticated', 'public.member_voice_parts', 'insert,update,delete'), false, 'AT-72b nor voice parts');
select is(has_table_privilege('authenticated', 'public.member_instruments', 'insert,update,delete'), false, 'AT-72c nor instruments');
select is(has_table_privilege('authenticated', 'public.space_teams', 'insert,update,delete'), false, 'AT-72d nor space/team links');
select is(has_table_privilege('anon', 'public.rehearsal_audiences', 'select,insert,update,delete'), false, 'AT-72e anonymous users have no access to audiences');
select is(has_table_privilege('anon', 'public.member_voice_parts', 'select,insert,update,delete'), false, 'AT-72f nor to voice parts');
select is(has_function_privilege('anon', 'public.set_my_profile(uuid,text[],text,text[],text)', 'execute'), false, 'AT-73 anonymous users cannot call set_my_profile');
select is(has_function_privilege('anon', 'public.create_rehearsal_targeted(uuid,uuid,uuid,text,timestamptz,timestamptz,text,text,text,jsonb)', 'execute'), false, 'AT-73b nor create_rehearsal_targeted');
select is(has_function_privilege('authenticated', 'private.resolve_members(uuid,jsonb)', 'execute'), false, 'AT-73c signed-in users cannot call the private audience resolver directly');
select is(has_function_privilege('authenticated', 'private.sync_rehearsal_audience(uuid)', 'execute'), false, 'AT-73d nor force a sync');
select is(has_function_privilege('authenticated', 'private.check_audiences(uuid,uuid,jsonb)', 'execute'), false, 'AT-73e nor the audience permission check');

select * from finish();
rollback;
