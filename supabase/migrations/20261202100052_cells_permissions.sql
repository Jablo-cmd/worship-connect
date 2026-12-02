-- M-052: permissions added after the baseline (home cells). GENERATED from docs/PERMISSIONS_MATRIX.md section 11 by
-- scripts/generate-permissions-seed.py and verified by `npm run check:matrix`. Do not edit by hand.
set lock_timeout = '10s';
set statement_timeout = '60s';

insert into public.permissions (key, description, category, allowed_scopes, is_sensitive) values
  ('cells.view', 'See every home cell in the church: status, area, approximate location, leader, member counts, meeting reports, summary numbers, map and growth trend. Members of a cell always see their own cell without this permission.', 'home_cells', '{organisation}', true),
  ('cells.manage', 'Create home cells, edit any cell, appoint leaders, add or remove members and file or correct meeting reports for any cell. A cell''s own leader and assistant can edit that cell, add members (not leaders) and file its meeting reports without this permission.', 'home_cells', '{organisation}', false);

insert into public.role_permissions (role_id, permission_key)
select r.id, v.permission_key from (values
  ('owner', 'cells.view'),
  ('owner', 'cells.manage'),
  ('admin', 'cells.view'),
  ('admin', 'cells.manage'),
  ('pastor', 'cells.view'),
  ('pastor', 'cells.manage')
) as v (system_key, permission_key) join public.roles r on r.system_key = v.system_key;
