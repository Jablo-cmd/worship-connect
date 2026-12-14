-- PT-*: performance tracks (M-064) and their hardening (M-065): who may register, verify and finish an upload, how storage is guarded,
-- and that no direct call can skip the server's content check.
-- Seed users: alice 01 (owner), dan 04 (worship director), erin 06 (member), felix 07 (band director), grace 08 (member), heidi 09 (owner of another org).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

insert into public.organisations (id, name, slug, timezone) values
  ('b9000000-0000-4000-8000-000000000001', 'Tracks One', 'tracks-one-t10', 'UTC'), ('b9000000-0000-4000-8000-000000000002', 'Tracks Two', 'tracks-two-t10', 'UTC');
insert into public.organisation_settings (organisation_id) values ('b9000000-0000-4000-8000-000000000001'), ('b9000000-0000-4000-8000-000000000002');
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('c9000000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice Owner'),
  ('c9000000-0000-4000-8000-000000000004', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'Dan Director'),
  ('c9000000-0000-4000-8000-000000000006', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'Erin Member'),
  ('c9000000-0000-4000-8000-000000000007', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000007', 'Felix Band'),
  ('c9000000-0000-4000-8000-000000000008', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000008', 'Grace Member'),
  ('c9000000-0000-4000-8000-000000000009', 'b9000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000009', 'Heidi Other');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on
    (r.system_key = 'owner' and m.display_name in ('Alice Owner', 'Heidi Other')) or (r.system_key = 'worship_director' and m.display_name = 'Dan Director')
    or (r.system_key = 'band_director' and m.display_name = 'Felix Band');   -- every membership already gets the member role
create temp table _t (k text, v text);
grant all on _t to authenticated, service_role;
-- Fake "storage service": the storage API (not the client) writes an object's size and type. Used only to simulate what an upload leaves behind.
create function pg_temp.land(p_path text, p_size bigint, p_mime text) returns void language sql as
  $$ insert into storage.objects (bucket_id, name, metadata) values ('performance-tracks', p_path, jsonb_build_object('size', p_size, 'mimetype', p_mime)) on conflict (bucket_id, name) do update set metadata = excluded.metadata $$;

-- ------------------------------------------------------------------ registration
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin, member
select throws_ok($$ select * from public.register_track('b9000000-0000-4000-8000-000000000001', 'a.wav', 'audio/wav', 1000, 'Nope', p_rights_confirmed => true) $$, '42501', null, 'PT-01 a plain member cannot register a track');
select is((select public.my_track_access('b9000000-0000-4000-8000-000000000001')), false, 'PT-01b a plain member has no track-management access');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix, band director
select is((select public.my_track_access('b9000000-0000-4000-8000-000000000001')), true, 'PT-01c a band director has track-management access');
select throws_ok($$ select * from public.register_track('b9000000-0000-4000-8000-000000000001', 'a.wav', 'audio/wav', 1000, 'No rights') $$, '23514', null, 'PT-02 registering needs the rights confirmation');
select throws_ok($$ select * from public.register_track('b9000000-0000-4000-8000-000000000001', 'a.m4a', 'audio/mp4', 1000, 'M4A', p_rights_confirmed => true) $$, '23514', null, 'PT-03 formats outside version 1 are refused (M-065)');
select throws_ok($$ select * from public.register_track('b9000000-0000-4000-8000-000000000001', 'a.wav', 'audio/wav', 52428801, 'Huge', p_rights_confirmed => true) $$, '23514', null, 'PT-03b files over 50 MB are refused');
insert into _t select 'a', track_id::text from public.register_track('b9000000-0000-4000-8000-000000000001', 'Song One.wav', 'audio/wav', 1000, 'Song One', p_rights_confirmed => true);
insert into _t select 'b', track_id::text from public.register_track('b9000000-0000-4000-8000-000000000001', 'Song Two.mp3', 'audio/mpeg', 2000, 'Song Two', p_rights_confirmed => true);
insert into _t select 'c', track_id::text from public.register_track('b9000000-0000-4000-8000-000000000001', 'Song Three.wav', 'audio/wav', 3000, 'Song Three', p_rights_confirmed => true);
select is((select count(*) from _t), 3::bigint, 'PT-04 a band director registers tracks');
select is((select status from public.tracks where id = (select v from _t where k='a')::uuid), 'uploading', 'PT-04b a new track is "uploading", not playable');

-- ------------------------------------------------------------------ direct writes are impossible
select throws_ok($$ update public.tracks set status = 'ready' where status = 'uploading' $$, '42501', null, 'PT-05 clients cannot mark a track ready by writing the table');
select throws_ok($$ update public.tracks set content_verified_at = now() where status = 'uploading' $$, '42501', null, 'PT-05b clients cannot mark a track verified by writing the table');
select throws_ok($$ insert into public.tracks (organisation_id, title, storage_path, mime_type, size_bytes, rights_confirmed_at) values ('b9000000-0000-4000-8000-000000000001', 'x', 'b9000000-0000-4000-8000-000000000001/x/y', 'audio/wav', 5, now()) $$, '42501', null, 'PT-05c clients cannot insert tracks directly');
select throws_ok($$ select public.mark_track_verified((select v from _t where k='a')::uuid, 'wav') $$, '42501', null, 'PT-06 a signed-in user (even the uploader) cannot mark their own upload verified');

-- ------------------------------------------------------------------ storage guard
reset role; select set_config('request.jwt.claims', '', true);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('performance-tracks', %L) $$, (select storage_path from public.tracks where id = (select v from _t where k='a')::uuid)), '42501', null, 'PT-07 a member cannot upload to a path issued to someone else');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('performance-tracks', 'b9000000-0000-4000-8000-000000000001/unregistered/file.wav') $$, '42501', null, 'PT-07b nobody can upload to a path the database never issued');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000009","role":"authenticated","aal":"aal1"}', true);   -- Heidi, other org
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('performance-tracks', %L) $$, (select storage_path from public.tracks where id = (select v from _t where k='a')::uuid)), '42501', null, 'PT-07c another organisation cannot upload to it either');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix
select lives_ok(format($$ insert into storage.objects (bucket_id, name) values ('performance-tracks', %L) $$, (select storage_path from public.tracks where id = (select v from _t where k='a')::uuid)), 'PT-08 the uploader can upload to the path issued to them');
select lives_ok(format($$ insert into storage.objects (bucket_id, name) values ('performance-tracks', %L) $$, (select storage_path from public.tracks where id = (select v from _t where k='b')::uuid)), 'PT-08b ... and to their second path');
reset role;
select pg_temp.land((select storage_path from public.tracks where id = (select v from _t where k='a')::uuid), 1000, 'audio/wav');
select pg_temp.land((select storage_path from public.tracks where id = (select v from _t where k='b')::uuid), 2000, 'audio/mpeg');

-- ------------------------------------------------------------------ finish_track: every direct-call route
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix, the uploader
select throws_ok($$ select public.finish_track((select v from _t where k='a')::uuid) $$, '23514', null, 'PT-09 the uploader cannot finish an upload the server has not verified');
select is((select status from public.tracks where id = (select v from _t where k='a')::uuid), 'uploading', 'PT-09b ... and the track stays unplayable');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}', true);   -- Alice, owner (manages tracks, but is not the uploader)
select throws_ok($$ select public.finish_track((select v from _t where k='a')::uuid) $$, '42501', null, 'PT-10 another manager cannot finish someone else''s upload');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin
select throws_ok($$ select public.finish_track((select v from _t where k='a')::uuid) $$, '42501', null, 'PT-10b a member cannot finish an upload');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000009","role":"authenticated","aal":"aal1"}', true);   -- Heidi, other organisation
select throws_ok($$ select public.finish_track((select v from _t where k='a')::uuid) $$, '42501', null, 'PT-10c a manager of another organisation cannot finish it');
select throws_ok($$ select public.finish_track(gen_random_uuid()) $$, '42501', null, 'PT-10d an unknown upload gives the same generic refusal');
reset role; set local role anon;
select throws_ok($$ select public.finish_track((select v from _t where k='a')::uuid) $$, '42501', null, 'PT-10e a signed-out caller cannot finish an upload');
select throws_ok($$ select public.mark_track_verified((select v from _t where k='a')::uuid, 'wav') $$, '42501', null, 'PT-10f a signed-out caller cannot mark anything verified');
reset role;

-- the server's check (service role) records the verification
set local role service_role;
select lives_ok($$ select public.mark_track_verified((select v from _t where k='a')::uuid, 'wav') $$, 'PT-11 the service role can record a verification');
select lives_ok($$ select public.mark_track_verified((select v from _t where k='b')::uuid, 'mp3') $$, 'PT-11b ... for a second track');
select lives_ok($$ select public.mark_track_verified((select v from _t where k='c')::uuid, 'wav') $$, 'PT-11c ... and a third');
select throws_ok($$ select public.mark_track_verified((select v from _t where k='a')::uuid, 'ogg') $$, '23514', null, 'PT-11d only mp3 and wav can be recorded');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix
select throws_ok($$ select public.finish_track((select v from _t where k='c')::uuid) $$, '23514', null, 'PT-12 verified but no stored object: refused');
reset role;
select pg_temp.land((select storage_path from public.tracks where id = (select v from _t where k='a')::uuid), 999, 'audio/wav');
set local role authenticated; select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.finish_track((select v from _t where k='a')::uuid) $$, '23514', null, 'PT-13 a stored object whose size differs from the registered size is refused');
reset role;
select pg_temp.land((select storage_path from public.tracks where id = (select v from _t where k='a')::uuid), 1000, 'text/html');
set local role authenticated; select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.finish_track((select v from _t where k='a')::uuid) $$, '23514', null, 'PT-14 a stored object with a different type from the registered type is refused');
reset role;
select pg_temp.land((select storage_path from public.tracks where id = (select v from _t where k='a')::uuid), 1000, 'audio/x-wav');
-- demote the uploader: a former manager can no longer finish
update public.membership_role_assignments set revoked_at = now() where membership_id = 'c9000000-0000-4000-8000-000000000007';
set local role authenticated; select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.finish_track((select v from _t where k='a')::uuid) $$, '42501', null, 'PT-15 an uploader who has since lost the right cannot finish');
reset role;
update public.membership_role_assignments set revoked_at = null where membership_id = 'c9000000-0000-4000-8000-000000000007';

set local role authenticated; select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.finish_track((select v from _t where k='a')::uuid) $$, 'PT-16 verified + matching object + still authorised: the uploader can finish (x-wav counts as wav)');
select is((select status from public.tracks where id = (select v from _t where k='a')::uuid), 'ready', 'PT-16b the track is now ready');
select throws_ok($$ select public.finish_track((select v from _t where k='a')::uuid) $$, '42501', null, 'PT-16c finishing twice is refused');
select lives_ok($$ select public.finish_track((select v from _t where k='b')::uuid) $$, 'PT-16d a verified mp3 finishes too');

-- ------------------------------------------------------------------ who can read, and tampering afterwards
select throws_ok(format($$ insert into storage.objects (bucket_id, name) values ('performance-tracks', %L) $$, (select storage_path from public.tracks where id = (select v from _t where k='a')::uuid)), '42501', null, 'PT-17 the issued path cannot be written again once the track is ready');
delete from storage.objects where bucket_id = 'performance-tracks';
update storage.objects set name = name || 'x' where bucket_id = 'performance-tracks';
reset role;
select is((select count(*) from storage.objects where bucket_id = 'performance-tracks' and name !~ 'x$'), 2::bigint, 'PT-17b no client can delete or rename (replace) a stored object: both files are still there, unchanged');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin, plain member
select is((select count(*) from public.tracks), 2::bigint, 'PT-18 a member sees only ready tracks (not the uploading one)');
select is((select count(*) from storage.objects where bucket_id = 'performance-tracks'), 2::bigint, 'PT-18b a member can read the ready tracks'' files');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000009","role":"authenticated","aal":"aal1"}', true);   -- Heidi
select is((select count(*) from public.tracks), 0::bigint, 'PT-19 another organisation sees no tracks');
select is((select count(*) from storage.objects where bucket_id = 'performance-tracks'), 0::bigint, 'PT-19b ... and no files');
select throws_ok($$ select public.archive_track((select v from _t where k='a')::uuid) $$, '42501', null, 'PT-19c ... and cannot archive them');

-- ------------------------------------------------------------------ removal queue is server-only
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix
select lives_ok($$ select public.archive_track((select v from _t where k='b')::uuid) $$, 'PT-20 a manager can remove a track');
select throws_ok($$ select count(*) from public.track_file_cleanup $$, '42501', null, 'PT-20b clients cannot read the clean-up queue');
select throws_ok($$ select * from public.claim_track_cleanup(5) $$, '42501', null, 'PT-20c clients cannot claim clean-up work');
select throws_ok($$ select public.complete_track_cleanup(gen_random_uuid()) $$, '42501', null, 'PT-20d clients cannot mark clean-up done');
reset role;
select is((select count(*) from public.track_file_cleanup where reason = 'archived' and due_at > now() + interval '6 days'), 1::bigint, 'PT-21 the removed track''s file is queued with a 7-day grace period');
set local role service_role;
select is((select count(*) from public.claim_track_cleanup(10)), 0::bigint, 'PT-21b nothing is handed out before the grace period ends');
reset role;
update public.track_file_cleanup set due_at = now() - interval '1 minute';
set local role service_role;
select is((select count(*) from public.claim_track_cleanup(10)), 1::bigint, 'PT-22 after the grace period the server job receives it');
select is((select count(*) from public.claim_track_cleanup(10)), 0::bigint, 'PT-22b ... exactly once while the claim is held');
reset role;

select * from finish();
rollback;
