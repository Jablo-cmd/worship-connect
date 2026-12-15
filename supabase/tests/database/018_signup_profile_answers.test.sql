-- SU-*: the answers given at sign-up fill the profile when a membership is created (M-071).
-- Uses seed users 01 (good answers), 03 (answers with a bad voice part and a bad shape), 04 (no answers), 06 (answers, joins two groups).
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

update auth.users set raw_user_meta_data = jsonb_build_object('display_name', 'Alice', 'signup', jsonb_build_object(
  'craft', 'Alto · Piano · Drums', 'voice_parts', jsonb_build_array('alto', 'tenor'), 'primary_voice', 'alto',
  'instruments', jsonb_build_array('Piano', 'drums', 'PIANO'), 'primary_instrument', 'piano')) where id = 'aaaaaaaa-0000-4000-8000-000000000001';
update auth.users set raw_user_meta_data = jsonb_build_object('signup', jsonb_build_object('craft', 'Singer', 'voice_parts', jsonb_build_array('alto', 'wizard'), 'instruments', 'not-a-list')) where id = 'aaaaaaaa-0000-4000-8000-000000000003';
update auth.users set raw_user_meta_data = '{}'::jsonb where id = 'aaaaaaaa-0000-4000-8000-000000000004';
update auth.users set raw_user_meta_data = jsonb_build_object('signup', jsonb_build_object('craft', 'Bass Guitar', 'instruments', jsonb_build_array('Bass guitar'), 'primary_instrument', 'Cello')) where id = 'aaaaaaaa-0000-4000-8000-000000000006';

insert into public.organisations (id, name, slug, timezone) values
  ('b9000000-0000-4000-8000-000000000001', 'Signup One', 'signup-one-t18', 'UTC'), ('b9000000-0000-4000-8000-000000000002', 'Signup Two', 'signup-two-t18', 'UTC');
insert into public.organisation_settings (organisation_id) values ('b9000000-0000-4000-8000-000000000001'), ('b9000000-0000-4000-8000-000000000002');
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('c9000000-0000-4000-8000-000000000001', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice'),
  ('c9000000-0000-4000-8000-000000000003', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000003', 'Carol'),
  ('c9000000-0000-4000-8000-000000000004', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'Dan'),
  ('c9000000-0000-4000-8000-000000000006', 'b9000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'Erin');

select is((select craft from public.memberships where id = 'c9000000-0000-4000-8000-000000000001'), 'Alto · Piano · Drums', 'SU-01 the line shown beside the name is filled in');
select is((select string_agg(voice_part || case when is_primary then '*' else '' end, ',' order by voice_part) from public.member_voice_parts where membership_id = 'c9000000-0000-4000-8000-000000000001'), 'alto*,tenor', 'SU-02 voice parts and the main one are saved');
select is((select string_agg(lower(instrument) || case when is_primary then '*' else '' end, ',' order by lower(instrument)) from public.member_instruments where membership_id = 'c9000000-0000-4000-8000-000000000001'), 'drums,piano*', 'SU-03 instruments are saved once each (any case), with the main one');
select is((select count(*) from public.member_voice_parts where membership_id = 'c9000000-0000-4000-8000-000000000003') + (select count(*) from public.member_instruments where membership_id = 'c9000000-0000-4000-8000-000000000003'), 0::bigint, 'SU-04 bad answers save nothing, and the membership was still created');
select is((select count(*) from public.memberships where id = 'c9000000-0000-4000-8000-000000000003'), 1::bigint, 'SU-05 a bad answer never stops someone joining');
select is((select craft from public.memberships where id = 'c9000000-0000-4000-8000-000000000004'), null, 'SU-06 no answers: the profile is simply left empty');
select is((select string_agg(instrument || case when is_primary then '*' else '' end, ',') from public.member_instruments where membership_id = 'c9000000-0000-4000-8000-000000000006'), 'Bass guitar', 'SU-07 a main instrument that is not on the list is ignored');
-- a second group: the same answers follow the person
insert into public.memberships (id, organisation_id, user_id, display_name) values ('c9000000-0000-4000-8000-000000000011', 'b9000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice');
select is((select craft from public.memberships where id = 'c9000000-0000-4000-8000-000000000011'), 'Alto · Piano · Drums', 'SU-08 joining a second group fills that profile too');
select is((select count(*) from public.member_instruments where membership_id = 'c9000000-0000-4000-8000-000000000011'), 2::bigint, 'SU-09 including instruments');
select is(has_function_privilege('authenticated', 'private.apply_signup_answers()', 'execute'), false, 'SU-10 clients cannot call the copier directly');

select * from finish();
rollback;
