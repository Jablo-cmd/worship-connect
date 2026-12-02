-- CELL-*: home cells (M-052, M-053): who sees what, leader powers, reports, privacy rounding, the pastor's summary and trend.
-- Direct SQL with simulated JWTs. Sessions use aal1 on purpose: belonging to a cell must never trigger the department MFA gate.
-- Requires the synthetic seed users: alice 01, carol 03, dan 04, erin 06, felix 07, grace 08, heidi 09.
begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ------------------------------------------------------------------ fixtures (as the migration owner)
insert into public.organisations (id, name, slug, timezone) values
  ('b4000000-0000-4000-8000-000000000001', 'Cells One', 'cells-one-t4', 'UTC'),
  ('b4000000-0000-4000-8000-000000000002', 'Cells Two', 'cells-two-t4', 'UTC');
insert into public.organisation_settings (organisation_id) values ('b4000000-0000-4000-8000-000000000001'), ('b4000000-0000-4000-8000-000000000002');
insert into public.memberships (id, organisation_id, user_id, display_name) values
  ('c4000000-0000-4000-8000-000000000001', 'b4000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Alice Owner'),
  ('c4000000-0000-4000-8000-000000000003', 'b4000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000003', 'Carol Pastor'),
  ('c4000000-0000-4000-8000-000000000004', 'b4000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000004', 'Dan Leader'),
  ('c4000000-0000-4000-8000-000000000006', 'b4000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000006', 'Erin Member'),
  ('c4000000-0000-4000-8000-000000000007', 'b4000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000007', 'Felix Outsider'),
  ('c4000000-0000-4000-8000-000000000008', 'b4000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000008', 'Grace Leader B'),
  ('c4000000-0000-4000-8000-000000000009', 'b4000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000009', 'Heidi Other');
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on r.system_key = 'owner'  where m.display_name = 'Alice Owner';
insert into public.membership_role_assignments (organisation_id, membership_id, role_id)
  select m.organisation_id, m.id, r.id from public.memberships m join public.roles r on r.system_key = 'pastor' where m.display_name = 'Carol Pastor';
-- A active/recent, B active but silent for 60 days, C inactive, D closed, E a new cell multiplied out of A
insert into public.home_cells (id, organisation_id, name, area, status, parent_cell_id, created_at) values
  ('f4000000-0000-4000-8000-00000000000a', 'b4000000-0000-4000-8000-000000000001', 'Cell A', 'Northside', 'active',   null, now() - interval '200 days'),
  ('f4000000-0000-4000-8000-00000000000b', 'b4000000-0000-4000-8000-000000000001', 'Cell B', 'Eastside',  'active',   null, now() - interval '100 days'),
  ('f4000000-0000-4000-8000-00000000000c', 'b4000000-0000-4000-8000-000000000001', 'Cell C', 'Southside', 'inactive', null, now() - interval '30 days'),
  ('f4000000-0000-4000-8000-00000000000d', 'b4000000-0000-4000-8000-000000000001', 'Cell D', 'Westside',  'closed',   null, now() - interval '400 days'),
  ('f4000000-0000-4000-8000-00000000000e', 'b4000000-0000-4000-8000-000000000001', 'Cell E', 'Northside', 'active',   'f4000000-0000-4000-8000-00000000000a', now() - interval '5 days');
insert into public.home_cell_members (organisation_id, cell_id, membership_id, role) values
  ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000a', 'c4000000-0000-4000-8000-000000000004', 'leader'),
  ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000a', 'c4000000-0000-4000-8000-000000000006', 'member'),
  ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000b', 'c4000000-0000-4000-8000-000000000008', 'leader');
insert into public.home_cell_meetings (organisation_id, cell_id, met_on, attendance, visitors) values
  ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000a', current_date - 3, 12, 2),
  ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000a', current_date - 10, 10, 1),
  ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000b', current_date - 60, 8, 0);

select is((select closed_at is not null from public.home_cells where name = 'Cell D'), true, 'CELL-00 a cell created closed gets its closed_at stamped');

-- ------------------------------------------------------------------ the pastor's view
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);   -- Carol, pastor
select is((select count(*) from public.home_cells), 5::bigint, 'CELL-01 a pastor sees every cell');
select is((select count(*) from public.home_cell_overview('b4000000-0000-4000-8000-000000000001')), 5::bigint, 'CELL-02 overview lists every cell');
select is((select needs_attention from public.home_cell_overview('b4000000-0000-4000-8000-000000000001') where name = 'Cell B'), true, 'CELL-03 an active cell with no report for 60 days needs attention');
select is((select needs_attention from public.home_cell_overview('b4000000-0000-4000-8000-000000000001') where name = 'Cell E'), false, 'CELL-04 a brand-new cell gets a grace period');
select is((select needs_attention from public.home_cell_overview('b4000000-0000-4000-8000-000000000001') where name = 'Cell C'), false, 'CELL-05 an inactive cell is not flagged (it is already known to be inactive)');
select is((select leaders from public.home_cell_overview('b4000000-0000-4000-8000-000000000001') where name = 'Cell A'), 'Dan Leader', 'CELL-06 overview names the leader');
select is((select last_met_on from public.home_cell_overview('b4000000-0000-4000-8000-000000000001') where name = 'Cell A'), current_date - 3, 'CELL-07 overview shows the last meeting');
select is((select (total_cells, active_cells, inactive_cells, closed_cells, needs_attention, reporting_ok)::text from public.home_cell_summary('b4000000-0000-4000-8000-000000000001')),
          '(5,3,1,1,1,2)', 'CELL-08 summary: 5 cells, 3 active, 1 inactive, 1 closed, 1 needs attention, 2 reporting');
select is((select (members_in_cells, started_90d, multiplied_12m, meetings_30d, avg_attendance_30d, visitors_30d)::text from public.home_cell_summary('b4000000-0000-4000-8000-000000000001')),
          '(3,2,1,2,11.0,3)', 'CELL-09 summary: 3 people in cells, 2 started and 1 multiplied recently, 2 meetings averaging 11, 3 visitors');
select is((select needs_attention from public.home_cell_summary('b4000000-0000-4000-8000-000000000001', 90)), 0, 'CELL-10 a longer window forgives a 60-day gap');
select is((select count(*) from public.home_cell_trend('b4000000-0000-4000-8000-000000000001')), 12::bigint, 'CELL-11 the trend has twelve monthly rows');
select is((select min(month) from public.home_cell_trend('b4000000-0000-4000-8000-000000000001')), (date_trunc('month', current_date) - interval '11 months')::date, 'CELL-12 ...ending with the current month');
select is((select (sum(cells_started), sum(multiplications), sum(meetings), sum(attendance), sum(visitors))::text from public.home_cell_trend('b4000000-0000-4000-8000-000000000001')),
          '(4,1,3,30,3)', 'CELL-13 trend totals: 4 cells started in the window (Cell D is older), 1 multiplication, 3 reports, 30 attended, 3 visitors');
select is((select cells_total from public.home_cell_trend('b4000000-0000-4000-8000-000000000001') order by month desc limit 1), 4, 'CELL-14 the latest month counts the four cells that are not closed');

select is((select (can_view, can_manage)::text from public.my_cell_access('b4000000-0000-4000-8000-000000000001')), '(t,t)', 'CELL-14b a pastor can view and manage');

-- privacy: coordinates are rounded by the column type itself
insert into public.home_cells (organisation_id, name, area, approx_lat, approx_lng) values ('b4000000-0000-4000-8000-000000000001', 'Cell F', 'Hilltop', -26.204567, 28.045678);
select is((select (approx_lat, approx_lng)::text from public.home_cells where name = 'Cell F'), '(-26.20,28.05)', 'CELL-15 locations are stored to two decimals only (about 1 km)');
select throws_ok($$ insert into public.home_cells (organisation_id, name, approx_lat) values ('b4000000-0000-4000-8000-000000000001', 'Half', 10.0) $$, '23514', null, 'CELL-16 a location needs both coordinates');
update public.home_cells set status = 'closed' where name = 'Cell F';
select is((select closed_at is not null from public.home_cells where name = 'Cell F'), true, 'CELL-17 closing a cell stamps closed_at');
update public.home_cells set status = 'active' where name = 'Cell F';
select is((select closed_at is null from public.home_cells where name = 'Cell F'), true, 'CELL-18 reopening clears it');
select throws_ok($$ insert into public.home_cell_members (organisation_id, cell_id, membership_id, role) values ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000b', 'c4000000-0000-4000-8000-000000000006', 'member') $$,
                 '23505', null, 'CELL-19 a person can be in only one active cell');
select lives_ok($$ insert into public.home_cell_members (organisation_id, cell_id, membership_id, role) values ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000c', 'c4000000-0000-4000-8000-000000000007', 'leader') $$,
                'CELL-20 a pastor can appoint a leader');
select throws_ok($$ insert into public.home_cell_members (organisation_id, cell_id, membership_id) values ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000d', 'c4000000-0000-4000-8000-000000000001') $$,
                 '23514', null, 'CELL-21 nobody can be added to a closed cell');
select throws_ok($$ delete from public.home_cell_members $$, '42501', null, 'CELL-22 rosters are never deleted, only marked as left');

-- ------------------------------------------------------------------ a cell leader
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);   -- Dan, leader of Cell A
select is((select string_agg(name, ',' order by name) from public.home_cells), 'Cell A', 'CELL-30 a leader sees only their own cell');
select is((select count(*) from public.home_cell_members), 2::bigint, 'CELL-31 ...and its roster');
select throws_ok($$ select * from public.home_cell_overview('b4000000-0000-4000-8000-000000000001') $$, '42501', null, 'CELL-32 ...but not the church-wide overview');
select throws_ok($$ select * from public.home_cell_summary('b4000000-0000-4000-8000-000000000001') $$, '42501', null, 'CELL-33 ...nor the summary');
select is((select (can_view, can_manage, my_cell_id is not null)::text from public.my_cell_access('b4000000-0000-4000-8000-000000000001')), '(f,f,t)', 'CELL-33b my_cell_access tells a leader: no church-wide view, but they have a cell');
select lives_ok($$ insert into public.home_cell_meetings (organisation_id, cell_id, met_on, attendance, visitors, notes) values ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000a', current_date, 14, 3, 'Good night') $$, 'CELL-34 a leader files a meeting report');
select is((select reported_by_membership_id from public.home_cell_meetings where met_on = current_date and cell_id = 'f4000000-0000-4000-8000-00000000000a'), 'c4000000-0000-4000-8000-000000000004'::uuid, 'CELL-35 the reporter is stamped by the server');
select throws_ok($$ insert into public.home_cell_meetings (organisation_id, cell_id, met_on, attendance) values ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000a', current_date, 1) $$, '23505', null, 'CELL-36 one report per cell per day');
select throws_ok($$ insert into public.home_cell_meetings (organisation_id, cell_id, met_on, attendance) values ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000a', current_date + 7, 1) $$, '23514', null, 'CELL-37 a report cannot be for the future');
select throws_ok($$ insert into public.home_cell_meetings (organisation_id, cell_id, met_on, attendance) values ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000b', current_date - 1, 1) $$, '42501', null, 'CELL-38 a leader cannot report for another cell');
select lives_ok($$ insert into public.home_cell_members (organisation_id, cell_id, membership_id, role) values ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000a', 'c4000000-0000-4000-8000-000000000001', 'member') $$, 'CELL-39 a leader adds a member');
select throws_ok($$ insert into public.home_cell_members (organisation_id, cell_id, membership_id, role) values ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000a', 'c4000000-0000-4000-8000-000000000003', 'leader') $$, '42501', null, 'CELL-40 a leader cannot appoint another leader');
select throws_ok($$ update public.home_cell_members set role = 'leader' where membership_id = 'c4000000-0000-4000-8000-000000000006' $$, '42501', null, 'CELL-41 ...or promote a member');
select throws_ok($$ insert into public.home_cell_members (organisation_id, cell_id, membership_id) values ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000b', 'c4000000-0000-4000-8000-000000000003') $$, '42501', null, 'CELL-42 a leader cannot add people to another cell');
select throws_ok($$ insert into public.home_cells (organisation_id, name) values ('b4000000-0000-4000-8000-000000000001', 'Rogue') $$, '42501', null, 'CELL-43 a leader cannot create cells');
select lives_ok($$ update public.home_cells set meeting_day = 3, meeting_time = '19:00' where id = 'f4000000-0000-4000-8000-00000000000a' $$, 'CELL-44 a leader edits their own cell');

-- ------------------------------------------------------------------ an ordinary cell member and an outsider
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000006","role":"authenticated","aal":"aal1"}', true);   -- Erin, member of Cell A
select is((select string_agg(name, ',' order by name) from public.home_cells), 'Cell A', 'CELL-50 a member sees their own cell');
select throws_ok($$ insert into public.home_cell_meetings (organisation_id, cell_id, met_on, attendance) values ('b4000000-0000-4000-8000-000000000001', 'f4000000-0000-4000-8000-00000000000a', current_date - 2, 5) $$, '42501', null, 'CELL-51 a plain member cannot file reports');
select throws_ok($$ update public.home_cell_members set role = 'leader' where membership_id = 'c4000000-0000-4000-8000-000000000006' $$, '42501', null, 'CELL-52 a plain member cannot promote themselves');
select is((select count(*) from public.organisations), 1::bigint, 'CELL-53 cell membership never triggers the department MFA gate: an aal1 session still sees the church');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated","aal":"aal1"}', true);   -- Felix, appointed leader of Cell C by the pastor in CELL-20
select is((select string_agg(name, ',' order by name) from public.home_cells), 'Cell C', 'CELL-54 a person sees exactly the cell they belong to (Felix was appointed leader of Cell C)');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000008","role":"authenticated","aal":"aal1"}', true);   -- Grace, leader of Cell B
select lives_ok($$ update public.home_cells set notes = 'hax' where id = 'f4000000-0000-4000-8000-00000000000a' $$, 'CELL-55 a leader editing another cell is a silent no-op (RLS filters the row)');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000009","role":"authenticated","aal":"aal1"}', true);   -- Heidi, other church
select is((select count(*) from public.home_cells), 0::bigint, 'CELL-56 another church sees none of it');
select throws_ok($$ select * from public.home_cell_overview('b4000000-0000-4000-8000-000000000001') $$, '42501', null, 'CELL-57 ...and cannot read its overview');
reset role;
select is((select notes from public.home_cells where id = 'f4000000-0000-4000-8000-00000000000a'), null, 'CELL-58 the cross-cell edit changed nothing');

select * from finish();
rollback;
