-- M-054: permissions added after the baseline (church network and live status). GENERATED from docs/PERMISSIONS_MATRIX.md section 11 by
-- scripts/generate-permissions-seed.py and verified by `npm run check:matrix`. Do not edit by hand.
set lock_timeout = '10s';
set statement_timeout = '60s';

insert into public.permissions (key, description, category, allowed_scopes, is_sensitive) values
  ('network.view', '**Headquarters only.** See summary information for every church linked under this headquarters: member counts, home-cell counts, cell names, areas, status and approximate locations, and each church''s live status. Never member names, contact details, messages, files or finances.', 'network', '{organisation}', true),
  ('network.manage', 'Create a church network (making this church the headquarters), invite churches to join it, remove a branch, accept an invitation to join a network as a branch, and leave a network. Linking gives the headquarters the visibility described under `network.view`, so only the Owner holds it.', 'network', '{organisation}', true),
  ('live.manage', 'Switch this church''s "service live" status on or off. It also expires by itself after the chosen number of hours.', 'network', '{organisation}', false);

insert into public.role_permissions (role_id, permission_key)
select r.id, v.permission_key from (values
  ('owner', 'network.view'),
  ('owner', 'network.manage'),
  ('owner', 'live.manage'),
  ('admin', 'network.view'),
  ('admin', 'live.manage'),
  ('pastor', 'network.view'),
  ('pastor', 'live.manage'),
  ('worship_director', 'live.manage')
) as v (system_key, permission_key) join public.roles r on r.system_key = v.system_key;
