-- SVC-*: services and setlists (M-056): working copy vs published revision, copying (not referencing) the catalogue, immutable
-- revisions with a plain-language change list, cancel/restore/complete, duplicate, campus scoping, tenant isolation.
-- Requires the synthetic seed users: alice 01 (owner), carol 03 (pastor), dan 04 (worship director), erin 06 (member), felix 07 (campus admin), heidi 09 (other church).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ------------------------------------------------------------------ fixtures (as the migration owner)
insert into public.organisations (id, name, slug, timezone) values
  ('b6000000-0000-4000-8000-000000000001', 'Services One', 'services-one-t6', 'Africa/Johannesburg'),
  ('b6000000-0000-4000-8000-000000000002', 'Services Two', 'services-two-t6', 'UTC');
insert into public.organisation_settings (organisation_id) values ('b6000000-0000-4000-8000-000000000001'), ('b6000000-0000-4000-8000-000000000002');
insert into public.campuses (id, organisation_id, name) values
  ('d6000000-0000-4000-8000-00000000000a', 'b6000000-0000-4000-8000-000000000001', 'Campus A'),
  ('d6000000-0000-4000-8000-00000000000b', 'b6000000-0000-4000-8000-000000000001', 'Campus B');
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('c6000000-0000-4000-8000-000000000001', 'b6000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice Owner'),
  ('c6000000-0000-4000-8000-000000000003', 'b6000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000003', 'Carol Pastor'),
  ('c6000000-0000-4000-8000-000000000004', 'b6000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'Dan Director'),
  ('c6000000-0000-4000-8000-000000000006', 'b6000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'Erin Member'),
  ('c6000000-0000-4000-8000-000000000007', 'b6000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000007', 'Felix CampusA Admin'),
  ('c6000000-0000-4000-8000-000000000009', 'b6000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000009', 'Heidi Other');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on
    (r.system_key = 'owner' and m.display_name = 'Alice Owner') or (r.system_key = 'pastor' and m.display_name = 'Carol Pastor')
    or (r.system_key = 'worship_director' and m.display_name = 'Dan Director') or (r.system_key = 'owner' and m.display_name = 'Heidi Other');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id, scope_type, campus_id)
  select m.organisation_id, m.id, r.id, 'campus', 'd6000000-0000-4000-8000-00000000000a' from public.memberships m join public.roles r on r.system_key = 'admin' where m.display_name = 'Felix CampusA Admin';
-- library: "Amazing Grace" with a default arrangement (key G, 4 sections), "Old Song" archived, one song in the other church
insert into public.songs (id, organisation_id, title, original_artist, default_key, default_bpm, default_time_signature, status, archived_at) values
  ('51000000-0000-4000-8000-000000000001', 'b6000000-0000-4000-8000-000000000001', 'Amazing Grace', 'John Newton', 'G', 72, '3/4', 'active', null),
  ('51000000-0000-4000-8000-000000000002', 'b6000000-0000-4000-8000-000000000001', 'Old Song', null, 'C', 80, '4/4', 'archived', now()),
  ('51000000-0000-4000-8000-000000000003', 'b6000000-0000-4000-8000-000000000001', 'Great Are You Lord', 'All Sons', 'D', 68, '4/4', 'active', null),
  ('51000000-0000-4000-8000-000000000009', 'b6000000-0000-4000-8000-000000000002', 'Other Church Song', null, 'A', 90, '4/4', 'active', null);
insert into public.song_arrangements (id, organisation_id, song_id, name, key, bpm, status, is_default, duration_seconds) values
  ('52000000-0000-4000-8000-000000000001', 'b6000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', 'Standard', 'A', 70, 'approved', true, 300),
  ('52000000-0000-4000-8000-000000000002', 'b6000000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000003', 'Draft version', 'D', 68, 'draft', false, null);
insert into public.arrangement_sections (organisation_id, arrangement_id, position, section_type, label, repeat_count) values
  ('b6000000-0000-4000-8000-000000000001', '52000000-0000-4000-8000-000000000001', 1, 'intro', 'Intro', 1),
  ('b6000000-0000-4000-8000-000000000001', '52000000-0000-4000-8000-000000000001', 2, 'verse', 'Verse 1', 1),
  ('b6000000-0000-4000-8000-000000000001', '52000000-0000-4000-8000-000000000001', 3, 'chorus', 'Chorus', 2),
  ('b6000000-0000-4000-8000-000000000001', '52000000-0000-4000-8000-000000000001', 4, 'outro', 'Outro', 1);
create temp table _s (k text, v uuid);
grant all on _s to authenticated;

-- ------------------------------------------------------------------ creating (services.create)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select is((select (can_view, can_view_drafts, can_create, can_edit, can_publish)::text from public.my_service_access('b6000000-0000-4000-8000-000000000001')), '(t,f,f,f,f)', 'SVC-00 a member may view published services and nothing else');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);   -- Carol
select is((select (can_view_drafts, can_create, can_edit, can_publish)::text from public.my_service_access('b6000000-0000-4000-8000-000000000001')), '(t,f,f,t)', 'SVC-00b a pastor reads drafts and publishes, but does not create or edit');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin, plain member
select throws_ok($$ insert into public.services (organisation_id, title, starts_at, ends_at) values ('b6000000-0000-4000-8000-000000000001', 'Sneaky', now() + interval '1 day', now() + interval '1 day 2 hours') $$, '42501', null, 'SVC-01 a plain member cannot create a service');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);   -- Carol, pastor (view drafts + publish, not create/edit)
select throws_ok($$ insert into public.services (organisation_id, title, starts_at, ends_at) values ('b6000000-0000-4000-8000-000000000001', 'Sneaky', now() + interval '1 day', now() + interval '1 day 2 hours') $$, '42501', null, 'SVC-02 a pastor cannot create one either (services.create is the director''s)');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan, worship director
insert into public.services (organisation_id, title, description, starts_at, ends_at)
  values ('b6000000-0000-4000-8000-000000000001', 'Sunday Service', 'Morning worship', date_trunc('day', now()) + interval '7 days 8 hours', date_trunc('day', now()) + interval '7 days 10 hours');
insert into _s select 'svc', id from public.services where title = 'Sunday Service';
select is((select (status, timezone, created_by_membership_id = 'c6000000-0000-4000-8000-000000000004')::text from public.services where title = 'Sunday Service'),
          '(draft,Africa/Johannesburg,t)', 'SVC-03 a director creates a draft; the church time zone and the author are stamped by the server');
select throws_ok($$ insert into public.services (organisation_id, title, starts_at, ends_at) values ('b6000000-0000-4000-8000-000000000001', 'Backwards', now() + interval '2 days', now() + interval '1 day') $$, '23514', null, 'SVC-04 a service must end after it starts');
select throws_ok($$ update public.services set status = 'published' where title = 'Sunday Service' $$, '42501', null, 'SVC-05 status can never be changed directly, only through publish/cancel/complete');

-- ------------------------------------------------------------------ building the setlist
select lives_ok($$ select public.add_programme_item((select v from _s where k = 'svc'), 'prayer', 'Opening prayer', 'Pastor leads') $$, 'SVC-10 add a programme item');
insert into _s select 'song1', public.add_song_to_service((select v from _s where k = 'svc'), '51000000-0000-4000-8000-000000000001');
select is((select (performance_key, bpm, time_signature, arrangement_id is not null)::text from public.service_songs where programme_item_id = (select v from _s where k = 'song1')),
          '(A,70,3/4,t)', 'SVC-11 a song takes the default arrangement''s key and tempo (A, 70) and the song''s time signature');
select is((select count(*) from public.service_song_sections where service_song_id = (select id from public.service_songs where programme_item_id = (select v from _s where k = 'song1'))), 4::bigint, 'SVC-12 the arrangement''s four sections are COPIED into the service');
select throws_ok($$ select public.add_song_to_service((select v from _s where k = 'svc'), '51000000-0000-4000-8000-000000000002') $$, '42501', null, 'SVC-13 an archived song cannot be added');
select throws_ok($$ select public.add_song_to_service((select v from _s where k = 'svc'), '51000000-0000-4000-8000-000000000009') $$, '42501', null, 'SVC-14 nor another church''s song');
select lives_ok($$ select public.add_programme_item((select v from _s where k = 'svc'), 'offering', 'Offering') $$, 'SVC-15 add an offering');
select is((select string_agg(title, ' > ' order by position) from public.service_programme_items where service_id = (select v from _s where k = 'svc')), 'Opening prayer > Amazing Grace > Offering', 'SVC-16 items keep their order');
select lives_ok($$ select public.move_programme_item((select v from _s where k = 'song1'), -1) $$, 'SVC-17 move the song up');
select is((select string_agg(title, ' > ' order by position) from public.service_programme_items where service_id = (select v from _s where k = 'svc')), 'Amazing Grace > Opening prayer > Offering', 'SVC-18 ...and the order changes');
select lives_ok($$ select public.move_programme_item((select v from _s where k = 'song1'), -1) $$, 'SVC-19 moving the first item up is a harmless no-op');
select lives_ok($$ update public.service_songs set performance_key = 'G', lead_membership_id = 'c6000000-0000-4000-8000-000000000004' where programme_item_id = (select v from _s where k = 'song1') $$, 'SVC-20 this service plays it in G, led by Dan');
select is((select default_key from public.songs where id = '51000000-0000-4000-8000-000000000001'), 'G', 'SVC-21 the library song itself is untouched');

-- the working copy is invisible to members and unusable by non-editors
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select is((select count(*) from public.services) + (select count(*) from public.service_programme_items) + (select count(*) from public.service_songs) + (select count(*) from public.service_revisions), 0::bigint, 'SVC-22 a draft is invisible to members, with all its items');
select throws_ok($$ select public.add_programme_item((select v from _s where k = 'svc'), 'prayer', 'Hax') $$, '42501', null, 'SVC-23 and they cannot edit it');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);   -- Carol, pastor
select is((select count(*) from public.services), 1::bigint, 'SVC-24 a pastor (services.view_drafts) can read the working copy');
select throws_ok($$ select public.add_programme_item((select v from _s where k = 'svc'), 'prayer', 'Hax') $$, '42501', null, 'SVC-25 but cannot edit it (services.edit)');

-- ------------------------------------------------------------------ publishing
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select throws_ok($$ select public.publish_service((select v from _s where k = 'svc')) $$, '42501', null, 'SVC-30 a member cannot publish');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);   -- Carol, pastor (services.publish)
select is((select public.publish_service((select v from _s where k = 'svc'), 'First publication')), 1, 'SVC-31 a pastor publishes revision 1');
select is((select (status, last_published_revision, has_unpublished_changes)::text from public.services where title = 'Sunday Service'), '(published,1,f)', 'SVC-32 the service is published with nothing pending');
select throws_ok($$ select public.publish_service((select v from _s where k = 'svc')) $$, '23514', null, 'SVC-33 republishing with no changes is refused');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select is((select count(*) from public.service_revisions), 1::bigint, 'SVC-34 members now see exactly one revision of it');
select is((select snapshot -> 'items' -> 0 -> 'song' ->> 'key' from public.service_revisions where title = 'Sunday Service'), 'G', 'SVC-35 ...showing G, the key the director chose');
select is((select jsonb_array_length(snapshot -> 'items' -> 0 -> 'song' -> 'sections') from public.service_revisions where title = 'Sunday Service'), 4, 'SVC-36 ...with the song''s sections');
select is((select count(*) from public.services) + (select count(*) from public.service_programme_items), 0::bigint, 'SVC-37 members still cannot read the working-copy tables of a published service');

-- the catalogue changing later does not rewrite a published plan
reset role;
update public.songs set title = 'Amazing Grace (renamed)', default_key = 'E' where id = '51000000-0000-4000-8000-000000000001';
update public.arrangement_sections set label = 'CHANGED' where arrangement_id = '52000000-0000-4000-8000-000000000001' and position = 2;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);
select is((select snapshot -> 'items' -> 0 -> 'song' ->> 'song_title' from public.service_revisions where title = 'Sunday Service'), 'Amazing Grace', 'SVC-38 renaming the song later does not change the published plan');
select is((select snapshot -> 'items' -> 0 -> 'song' -> 'sections' -> 1 ->> 'label' from public.service_revisions where title = 'Sunday Service'), 'Verse 1', 'SVC-39 nor does editing the arrangement');

-- ------------------------------------------------------------------ editing after publication, then republishing
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
select is((select count(*) from public.service_song_sections where label = 'CHANGED'), 0::bigint, 'SVC-40 the director''s copy of the sections is also untouched by catalogue edits');
update public.service_songs set performance_key = 'F' where programme_item_id = (select v from _s where k = 'song1');
select is((select has_unpublished_changes from public.services where title = 'Sunday Service'), true, 'SVC-41 editing a published service marks unpublished changes');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select is((select snapshot -> 'items' -> 0 -> 'song' ->> 'key' from public.service_revisions where title = 'Sunday Service'), 'G', 'SVC-42 members still see G: an unfinished edit never reaches them');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan (worship director holds services.publish)
select lives_ok($$ select public.add_programme_item((select v from _s where k = 'svc'), 'sermon', 'Sermon') $$, 'SVC-43 add a sermon');
update public.services set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour' where title = 'Sunday Service';
select is((select public.publish_service((select v from _s where k = 'svc'), 'Moved an hour later, key changed')), 2, 'SVC-44 republish creates revision 2');
select is((select (kind, is_material)::text from public.service_revisions where service_id = (select v from _s where k = 'svc') and revision_number = 2), '(amended,t)', 'SVC-45 it is an amendment and counts as material');
select is((select string_agg(value #>> '{}', ' | ' order by ordinality) from public.service_revisions r, jsonb_array_elements(r.change_summary) with ordinality
           where r.service_id = (select v from _s where k = 'svc') and r.revision_number = 2 and value #>> '{}' like 'Time changed%'), (select 'Time changed from ' || to_char((starts_at - interval '1 hour') at time zone 'Africa/Johannesburg', 'Dy DD Mon HH24:MI') || ' to ' || to_char(starts_at at time zone 'Africa/Johannesburg', 'Dy DD Mon HH24:MI') from public.services where title = 'Sunday Service'),
          'SVC-46 the change list says when the time moved, in the church''s own time zone');
select is((select count(*) from public.service_revisions r, jsonb_array_elements(r.change_summary) v where r.service_id = (select v from _s where k = 'svc') and r.revision_number = 2 and v #>> '{}' in ('Added: Sermon', 'Amazing Grace: key G to F')), 2::bigint, 'SVC-47 ...and names the added sermon and the key change');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select is((select (count(*), max(revision_number))::text from public.service_revisions where title = 'Sunday Service'), '(1,2)', 'SVC-48 members see only the newest revision');
select throws_ok($$ select public.cancel_service((select v from _s where k = 'svc')) $$, '42501', null, 'SVC-49 members cannot cancel');
reset role;
select throws_ok($$ update public.service_revisions set summary = 'edited' $$, '42501', null, 'SVC-50 a revision can never be edited, even by the database owner');
select throws_ok($$ delete from public.service_revisions $$, '42501', null, 'SVC-51 or deleted');

-- ------------------------------------------------------------------ duplicate
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
insert into _s select 'copy', public.duplicate_service((select v from _s where k = 'svc'), (select starts_at + interval '7 days' from public.services where title = 'Sunday Service'), 'Next Sunday');
select is((select (status, last_published_revision, (select count(*) from public.service_programme_items i where i.service_id = s.id), (select count(*) from public.service_song_sections x where x.service_id = s.id))::text
           from public.services s where s.id = (select v from _s where k = 'copy')), '(draft,0,4,4)', 'SVC-60 a copy is a draft with the same four items and the song''s four sections');
select is((select performance_key from public.service_songs where service_id = (select v from _s where k = 'copy')), 'F', 'SVC-61 ...keeping the service''s key (F)');
select is((select (ends_at - starts_at)::text from public.services where id = (select v from _s where k = 'copy')), (select (ends_at - starts_at)::text from public.services where title = 'Sunday Service'), 'SVC-62 ...and the same length');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select throws_ok($$ select public.duplicate_service((select v from _s where k = 'svc'), now() + interval '30 days') $$, '42501', null, 'SVC-63 a member cannot copy a service');

-- ------------------------------------------------------------------ deleting
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
delete from public.services where title = 'Sunday Service';
select is((select count(*) from public.services where title = 'Sunday Service'), 1::bigint, 'SVC-70 a service with published history cannot be deleted');
delete from public.services where title = 'Next Sunday';
select is((select count(*) from public.services where title = 'Next Sunday'), 0::bigint, 'SVC-71 a never-published draft can be deleted, with its items');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}', true);   -- Alice
select throws_ok($$ delete from public.songs where id = '51000000-0000-4000-8000-000000000001' $$, '23503', null, 'SVC-72 a song that is used in a service cannot be deleted from the library');

-- ------------------------------------------------------------------ cancel, restore, complete
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
select lives_ok($$ select public.cancel_service((select v from _s where k = 'svc'), 'Venue flooded') $$, 'SVC-80 cancel a published service');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select is((select (kind, revision_number, summary)::text from public.service_revisions where title = 'Sunday Service'), '(cancelled,3,"Venue flooded")', 'SVC-81 members see the cancellation with its reason as the newest revision');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
select throws_ok($$ select public.add_programme_item((select v from _s where k = 'svc'), 'prayer', 'Late') $$, '42501', null, 'SVC-82 a cancelled service cannot be edited');
select throws_ok($$ select public.complete_service((select v from _s where k = 'svc')) $$, '23514', null, 'SVC-83 nor completed');
select lives_ok($$ select public.restore_service((select v from _s where k = 'svc')) $$, 'SVC-84 it can be restored to a draft');
select is((select (status, has_unpublished_changes)::text from public.services where title = 'Sunday Service'), '(draft,t)', 'SVC-85 ...needing republication');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select is((select kind from public.service_revisions where title = 'Sunday Service'), 'cancelled', 'SVC-86 members still see it as cancelled until it is republished');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan
select is((select public.publish_service((select v from _s where k = 'svc'), 'Back on')), 4, 'SVC-87 republishing makes it live again');
select lives_ok($$ select public.complete_service((select v from _s where k = 'svc')) $$, 'SVC-88 afterwards it can be marked completed');
select throws_ok($$ select public.add_programme_item((select v from _s where k = 'svc'), 'prayer', 'After') $$, '42501', null, 'SVC-89 and is then frozen');

-- ------------------------------------------------------------------ campus scoping
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix, admin of Campus A only
select lives_ok($$ insert into public.services (organisation_id, campus_id, title, starts_at, ends_at) values ('b6000000-0000-4000-8000-000000000001', 'd6000000-0000-4000-8000-00000000000a', 'Campus A Service', now() + interval '20 days', now() + interval '20 days 2 hours') $$, 'SVC-90 a campus admin creates a service for their campus');
select throws_ok($$ insert into public.services (organisation_id, campus_id, title, starts_at, ends_at) values ('b6000000-0000-4000-8000-000000000001', 'd6000000-0000-4000-8000-00000000000b', 'Campus B Service', now() + interval '20 days', now() + interval '20 days 2 hours') $$, '42501', null, 'SVC-91 but not for another campus');
select throws_ok($$ insert into public.services (organisation_id, title, starts_at, ends_at) values ('b6000000-0000-4000-8000-000000000001', 'Church-wide', now() + interval '20 days', now() + interval '20 days 2 hours') $$, '42501', null, 'SVC-92 nor a church-wide one');
select is((select string_agg(title, ',') from public.services), 'Campus A Service', 'SVC-93 they see only their campus''s working copies, not the church-wide ones');

-- ------------------------------------------------------------------ another church
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000009","role":"authenticated","aal":"aal1"}', true);   -- Heidi, other church owner
select is((select count(*) from public.services) + (select count(*) from public.service_revisions) + (select count(*) from public.service_programme_items), 0::bigint, 'SVC-95 another church sees none of it');
select throws_ok($$ select public.publish_service((select v from _s where k = 'svc')) $$, '42501', null, 'SVC-96 cannot publish');
select throws_ok($$ select public.add_song_to_service((select v from _s where k = 'svc'), '51000000-0000-4000-8000-000000000009') $$, '42501', null, 'SVC-97 or add songs');
select throws_ok($$ select public.duplicate_service((select v from _s where k = 'svc'), now() + interval '30 days') $$, '42501', null, 'SVC-98 or copy a service');
reset role;
select is((select count(*) >= 5 from public.audit_events where action like 'service.%'), true, 'SVC-99 publishing, cancelling, restoring and completing are in the audit log');

select * from finish();
rollback;
