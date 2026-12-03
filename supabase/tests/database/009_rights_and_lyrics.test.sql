-- LYR-*: the copyright acceptance step and lyrics (M-059): policy acceptance, per-song storage gate, hide-on-off, takedown, attribution,
-- and reading lyrics in services (published structure) and rehearsals. Requires the synthetic seed users: alice 01 (owner), carol 03 (pastor),
-- dan 04 (worship director), erin 06 (member), felix 07 (member, not invited), grace 08 (member in a rehearsal), heidi 09 (other church owner).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ------------------------------------------------------------------ fixtures (as the migration owner)
insert into public.organisations (id, name, slug, timezone) values
  ('b9000000-0000-4000-8000-000000000001', 'Lyrics One', 'lyrics-one-t9', 'Africa/Johannesburg'),
  ('b9000000-0000-4000-8000-000000000002', 'Lyrics Two', 'lyrics-two-t9', 'UTC');
insert into public.organisation_settings (organisation_id) values ('b9000000-0000-4000-8000-000000000001'), ('b9000000-0000-4000-8000-000000000002');
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('c9000000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice Owner'),
  ('c9000000-0000-4000-8000-000000000003', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000003', 'Carol Pastor'),
  ('c9000000-0000-4000-8000-000000000004', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'Dan Director'),
  ('c9000000-0000-4000-8000-000000000006', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'Erin Member'),
  ('c9000000-0000-4000-8000-000000000007', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000007', 'Felix Outsider'),
  ('c9000000-0000-4000-8000-000000000008', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000008', 'Grace Singer'),
  ('c9000000-0000-4000-8000-000000000009', 'b9000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000009', 'Heidi Other');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on
    (r.system_key = 'owner' and m.display_name in ('Alice Owner', 'Heidi Other')) or (r.system_key = 'pastor' and m.display_name = 'Carol Pastor')
    or (r.system_key = 'worship_director' and m.display_name = 'Dan Director');
insert into public.songs (id, organisation_id, title, default_key) values ('59000000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000001', 'Amazing Grace', 'G');
insert into public.song_arrangements (id, organisation_id, song_id, name, status, is_default) values
  ('5a000000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000001', '59000000-0000-4000-8000-000000000001', 'Standard', 'approved', true),
  ('5a000000-0000-4000-8000-000000000002', 'b9000000-0000-4000-8000-000000000001', '59000000-0000-4000-8000-000000000001', 'Work in progress', 'draft', false);
insert into public.arrangement_sections (id, organisation_id, arrangement_id, position, section_type, label) values
  ('5b000000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000001', '5a000000-0000-4000-8000-000000000001', 1, 'intro', 'Intro'),
  ('5b000000-0000-4000-8000-000000000002', 'b9000000-0000-4000-8000-000000000001', '5a000000-0000-4000-8000-000000000001', 2, 'verse', 'Verse 1'),
  ('5b000000-0000-4000-8000-000000000003', 'b9000000-0000-4000-8000-000000000001', '5a000000-0000-4000-8000-000000000001', 3, 'chorus', 'Chorus'),
  ('5b000000-0000-4000-8000-000000000004', 'b9000000-0000-4000-8000-000000000001', '5a000000-0000-4000-8000-000000000002', 1, 'verse', 'Draft verse');
create temp table _s (k text, v uuid);
grant all on _s to authenticated;

-- ------------------------------------------------------------------ the acceptance step
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan, worship director (rights manager)
select is((select (policy_version, accepted, can_manage_rights, can_manage_music)::text from public.my_music_rights('b9000000-0000-4000-8000-000000000001')), '(v1,f,t,t)', 'LYR-01 a rights manager starts with the policy not yet accepted');
select throws_ok($$ select public.set_song_storage('59000000-0000-4000-8000-000000000001', true) $$, '42501', null, 'LYR-02 storage cannot be switched on before the policy is accepted');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin, member
select throws_ok($$ select public.accept_music_rights_policy('b9000000-0000-4000-8000-000000000001') $$, '42501', null, 'LYR-03 only a rights manager accepts on the church''s behalf');
select throws_ok($$ select public.set_song_storage('59000000-0000-4000-8000-000000000001', true) $$, '42501', null, 'LYR-04 and a member cannot switch storage');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}', true);   -- Alice records an acceptance of an OLD version
insert into public.policy_acceptances (organisation_id, membership_id, policy_key, policy_version) values ('b9000000-0000-4000-8000-000000000001', 'c9000000-0000-4000-8000-000000000001', 'music_rights', 'v0');
select throws_ok($$ select public.set_song_storage('59000000-0000-4000-8000-000000000001', true) $$, '42501', null, 'LYR-05 accepting an older version of the policy does not count');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
select lives_ok($$ select public.accept_music_rights_policy('b9000000-0000-4000-8000-000000000001') $$, 'LYR-06 Dan accepts the current policy');
select is((select accepted from public.my_music_rights('b9000000-0000-4000-8000-000000000001')), true, 'LYR-07 and it is recorded against him');
select throws_ok($$ select public.set_song_storage('59000000-0000-4000-8000-000000000001', true) $$, '23514', null, 'LYR-08 a rights basis must be recorded first');
update public.song_rights set rights_basis = 'licensed_ccli' where song_id = '59000000-0000-4000-8000-000000000001';
select throws_ok($$ select public.set_song_storage('59000000-0000-4000-8000-000000000001', true) $$, '23514', null, 'LYR-09 a licence needs its reference number');
update public.song_rights set licence_reference = 'CCLI 1234567', copyright_holder = 'John Newton', copyright_year = 1779 where song_id = '59000000-0000-4000-8000-000000000001';
select lives_ok($$ select public.set_song_storage('59000000-0000-4000-8000-000000000001', true) $$, 'LYR-10 with acceptance, basis and reference, lyrics storage switches on');
select is((select (allow_lyrics_storage, allow_chart_storage, reviewed_by_membership_id = 'c9000000-0000-4000-8000-000000000004')::text from public.song_rights where song_id = '59000000-0000-4000-8000-000000000001'), '(t,f,t)', 'LYR-11 only lyrics is on, and the reviewer is stamped');
select throws_ok($$ update public.song_rights set allow_lyrics_storage = false where song_id = '59000000-0000-4000-8000-000000000001' $$, '42501', null, 'LYR-12 the flag itself can never be edited directly');

-- ------------------------------------------------------------------ writing lyrics
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select throws_ok($$ select public.save_section_lyrics('5b000000-0000-4000-8000-000000000002', 'Amazing grace, how sweet the sound') $$, '42501', null, 'LYR-20 a member cannot write lyrics');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
select lives_ok($$ select public.save_section_lyrics('5b000000-0000-4000-8000-000000000002', 'Amazing grace, how sweet the sound') $$, 'LYR-21 a director writes the verse');
select lives_ok($$ select public.save_section_lyrics('5b000000-0000-4000-8000-000000000003', 'My chains are gone') $$, 'LYR-22 and the chorus');
select throws_ok($$ select public.save_section_lyrics('5b000000-0000-4000-8000-000000000003', repeat('x', 4001)) $$, '23514', null, 'LYR-23 a section''s lyrics are limited to 4000 characters');
select is((select version from public.song_arrangements where id = '5a000000-0000-4000-8000-000000000001'), 6, 'LYR-24 editing lyrics bumps the arrangement version (1, plus 3 section inserts, plus 2 saves)');
reset role;
insert into public.arrangement_section_lyrics (section_id, organisation_id, body) values ('5b000000-0000-4000-8000-000000000004', 'b9000000-0000-4000-8000-000000000001', 'Draft words');   -- a draft arrangement's lyrics
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select is((select count(*) from public.arrangement_section_lyrics), 2::bigint, 'LYR-25 a member reads the two approved lyrics, not the draft arrangement''s');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);   -- Carol, pastor (music.view)
select is((select count(*) from public.arrangement_section_lyrics), 2::bigint, 'LYR-26 so does a pastor');
select throws_ok($$ select public.purge_song_lyrics('59000000-0000-4000-8000-000000000001') $$, '42501', null, 'LYR-27 who cannot purge them');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000009","role":"authenticated","aal":"aal1"}', true);   -- Heidi
select is((select count(*) from public.arrangement_section_lyrics), 0::bigint, 'LYR-28 another church reads none');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
select is((select count(*) from public.arrangement_section_lyrics), 3::bigint, 'LYR-29 a rights manager also sees the draft''s');

-- ------------------------------------------------------------------ services: the published structure, live lyrics, attribution
insert into public.services (organisation_id, title, starts_at, ends_at) values ('b9000000-0000-4000-8000-000000000001', 'Sunday', now() + interval '7 days', now() + interval '7 days 2 hours');
insert into _s select 'svc', id from public.services where title = 'Sunday';
select public.add_song_to_service((select v from _s where k = 'svc'), '59000000-0000-4000-8000-000000000001');
select is((select count(*) from public.service_song_sections where service_id = (select v from _s where k = 'svc') and source_section_id is not null), 3::bigint, 'LYR-30 a song added to a service remembers which arrangement section each part came from');
select is((select count(*) from public.service_lyrics((select v from _s where k = 'svc'))), 2::bigint, 'LYR-31 a planner reads the lyrics of the working copy (2 sections have words)');
select is((select (copyright_holder, copyright_year, licence_reference)::text from public.service_lyrics((select v from _s where k = 'svc')) limit 1), '("John Newton",1779,"CCLI 1234567")', 'LYR-32 every row carries its attribution');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select throws_ok($$ select * from public.service_lyrics((select v from _s where k = 'svc')) $$, '42501', null, 'LYR-33 members cannot read lyrics of an unpublished service');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
select is((select public.publish_service((select v from _s where k = 'svc'))), 1, 'LYR-34 publish');
select is((select jsonb_array_length(snapshot -> 'items' -> 0 -> 'song' -> 'sections') from public.service_revisions where service_id = (select v from _s where k = 'svc')), 3, 'LYR-35 the snapshot carries the source of each section but never the words');
select is((select count(*) from public.service_revisions where service_id = (select v from _s where k = 'svc') and snapshot::text like '%sweet the sound%'), 0::bigint, 'LYR-36 (the lyrics text is not in any snapshot, so a takedown reaches every view)');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select is((select string_agg(label, ' > ' order by section_position) from public.service_lyrics((select v from _s where k = 'svc'))), 'Verse 1 > Chorus', 'LYR-37 members read the published plan''s lyrics, in its order');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan removes the chorus from the working copy only
delete from public.service_song_sections where service_id = (select v from _s where k = 'svc') and section_type = 'chorus';
select is((select count(*) from public.service_lyrics((select v from _s where k = 'svc'))), 1::bigint, 'LYR-38 the planner now sees one section');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.service_lyrics((select v from _s where k = 'svc'))), 2::bigint, 'LYR-39 members still see the published two until the plan is republished');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);
select is((select public.publish_service((select v from _s where k = 'svc'), 'Dropped the chorus')), 2, 'LYR-40 republish');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.service_lyrics((select v from _s where k = 'svc'))), 1::bigint, 'LYR-41 and now members see one');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000009","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select * from public.service_lyrics((select v from _s where k = 'svc')) $$, '42501', null, 'LYR-42 another church cannot read them');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);
insert into _s select 'copy', public.duplicate_service((select v from _s where k = 'svc'), now() + interval '14 days');
select is((select count(*) from public.service_song_sections where service_id = (select v from _s where k = 'copy') and source_section_id is not null), 2::bigint, 'LYR-43 a copied service keeps the link to the arrangement sections');

-- ------------------------------------------------------------------ rehearsals
reset role;
insert into public.rehearsals (id, organisation_id, title, starts_at, ends_at) values ('d9000000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000001', 'Practice', now() + interval '2 days', now() + interval '2 days 2 hours');
insert into public.rehearsal_participants (organisation_id, rehearsal_id, membership_id) values ('b9000000-0000-4000-8000-000000000001', 'd9000000-0000-4000-8000-000000000001', 'c9000000-0000-4000-8000-000000000008');
insert into public.rehearsal_songs (organisation_id, rehearsal_id, position, song_id) values ('b9000000-0000-4000-8000-000000000001', 'd9000000-0000-4000-8000-000000000001', 1, '59000000-0000-4000-8000-000000000001');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000008","role":"authenticated","aal":"aal1"}', true);   -- Grace, invited
select is((select string_agg(label, ' > ' order by section_position) from public.rehearsal_lyrics('d9000000-0000-4000-8000-000000000001')), 'Verse 1 > Chorus', 'LYR-50 a participant reads the lyrics of the songs in the practice plan (default arrangement)');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix, not invited
select throws_ok($$ select * from public.rehearsal_lyrics('d9000000-0000-4000-8000-000000000001') $$, '42501', null, 'LYR-51 someone who was not invited cannot');

-- ------------------------------------------------------------------ switching off, losing the basis, takedown
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
select lives_ok($$ select public.set_song_storage('59000000-0000-4000-8000-000000000001', false) $$, 'LYR-60 switch lyrics storage off');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select is((select count(*) from public.arrangement_section_lyrics) + (select count(*) from public.service_lyrics((select v from _s where k = 'svc'))), 0::bigint, 'LYR-61 members see no lyrics anywhere, published services included');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000008","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.rehearsal_lyrics('d9000000-0000-4000-8000-000000000001')), 0::bigint, 'LYR-62 nor in rehearsals');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.service_lyrics((select v from _s where k = 'svc'))), 0::bigint, 'LYR-63 not even the planner (the gate is the flag, not the role)');
select is((select count(*) from public.arrangement_section_lyrics), 3::bigint, 'LYR-64 the rights manager can still see what is stored, to review or remove it');
select throws_ok($$ select public.save_section_lyrics('5b000000-0000-4000-8000-000000000002', 'New words') $$, '42501', null, 'LYR-65 and nothing new can be written while it is off');
select lives_ok($$ select public.set_song_storage('59000000-0000-4000-8000-000000000001', true) $$, 'LYR-66 switch it on again');
update public.song_rights set rights_basis = 'unknown' where song_id = '59000000-0000-4000-8000-000000000001';
select is((select allow_lyrics_storage from public.song_rights where song_id = '59000000-0000-4000-8000-000000000001'), false, 'LYR-67 removing the rights basis switches storage off by itself');
update public.song_rights set rights_basis = 'licensed_ccli' where song_id = '59000000-0000-4000-8000-000000000001';
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select throws_ok($$ select public.purge_song_lyrics('59000000-0000-4000-8000-000000000001') $$, '42501', null, 'LYR-68 a member cannot run a takedown');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);
select is((select public.purge_song_lyrics('59000000-0000-4000-8000-000000000001')), 3, 'LYR-69 a rights manager purges every stored lyric of the song (3 sections)');
select is((select count(*) from public.arrangement_section_lyrics), 0::bigint, 'LYR-70 and they are gone');
reset role;
select is((select count(*) >= 4 from public.audit_events where action in ('music.rights_policy_accepted', 'music.storage_changed', 'music.lyrics_purged')), true, 'LYR-71 acceptance, storage changes and the purge are in the audit log (never the words)');
select is((select count(*) from public.audit_events where changes::text like '%sweet the sound%'), 0::bigint, 'LYR-72 no audit event contains lyrics text');

select * from finish();
rollback;
