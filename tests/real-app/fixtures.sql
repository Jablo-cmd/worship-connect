-- Local-only fixtures for the real-application run (synthetic seed users from supabase/seed.sql). Never run against production.
insert into public.organisations (id, name, slug, timezone) values
  ('f0000000-0000-4000-8000-000000000001', 'Test Band', 'testband', 'UTC'), ('f0000000-0000-4000-8000-000000000002', 'Other Band', 'otherband', 'UTC');
insert into public.organisation_settings (organisation_id) values ('f0000000-0000-4000-8000-000000000001'), ('f0000000-0000-4000-8000-000000000002');
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('f1000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice Owner'),
  ('f1000000-0000-4000-8000-000000000006', 'f0000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'Erin Member'),
  ('f1000000-0000-4000-8000-000000000007', 'f0000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000007', 'Felix Band'),
  ('f1000000-0000-4000-8000-000000000009', 'f0000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000009', 'Heidi Other');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on
    (r.system_key = 'owner' and m.display_name in ('Alice Owner', 'Heidi Other')) or (r.system_key = 'band_director' and m.display_name = 'Felix Band');
