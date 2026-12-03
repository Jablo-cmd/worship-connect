-- DEV / TEST ONLY. Wipes all tenant data (keeps permissions, system roles and the synthetic seed users) so the
-- security suite can run against a persistent development database. NEVER run in production.
-- Refuses to run unless every auth user is a synthetic @wc-test.example one.
-- (Explicit ordered deletes, NOT truncate ... cascade: cascading from organisations would also wipe the system roles.)
do $$
begin
  if exists (select 1 from auth.users where email not like '%@wc-test.example') then
    raise exception 'refusing to reset: non-test users exist in this database';
  end if;
end $$;

alter table public.membership_status_events disable trigger membership_status_events_block;
alter table public.policy_acceptances       disable trigger policy_acceptances_block;
alter table platform.organisation_status_log disable trigger organisation_status_log_block;
alter table public.member_numbers           disable trigger member_numbers_immutable;
alter table public.service_revisions        disable trigger service_revisions_immutable;

delete from platform.church_claims;
delete from platform.support_access_grants;
delete from platform.admins;
delete from platform.takedown_requests;
delete from platform.organisation_status_log;
delete from public.task_assignees;
delete from public.tasks;
delete from public.attendance_records;
delete from public.rehearsal_notes;
delete from public.rehearsal_participants;
delete from public.rehearsal_songs;
delete from public.rehearsals;
delete from public.service_assignment_private;
delete from public.service_assignments;
delete from public.member_unavailability;
delete from public.service_revisions;
delete from public.service_song_sections;
delete from public.service_songs;
delete from public.service_programme_items;
delete from public.services;
delete from public.positions;
delete from public.church_live_status;
delete from public.branch_invitations;
delete from public.home_cell_meetings;
delete from public.home_cell_members;
delete from public.home_cells;
delete from public.arrangement_section_lyrics;
delete from public.arrangement_sections;
delete from public.song_arrangements;
delete from public.song_tags;
delete from public.tags;
delete from public.song_rights;
delete from public.songs;
delete from public.invitation_teams;
delete from public.invitation_tokens;
delete from public.invitations;
delete from public.membership_role_assignments;
delete from public.team_memberships;
delete from public.membership_status_events;
delete from public.membership_contacts;
delete from public.policy_acceptances;
delete from public.role_permissions where role_id in (select id from public.roles where organisation_id is not null);
delete from public.roles where organisation_id is not null;
delete from public.teams;
delete from public.departments;
delete from public.ministries;
delete from public.locations;
delete from public.member_numbers;
delete from public.memberships;
delete from public.campuses;
delete from public.organisation_settings;
delete from public.files;
update public.organisations set group_id = null, group_role = null;
delete from public.church_groups;
delete from public.organisations;
truncate table public.audit_events;          -- TRUNCATE fires no row triggers; partitions follow the parent
delete from storage.objects where bucket_id = 'org-files';

alter table public.membership_status_events enable trigger membership_status_events_block;
alter table public.policy_acceptances       enable trigger policy_acceptances_block;
alter table platform.organisation_status_log enable trigger organisation_status_log_block;
alter table public.member_numbers           enable trigger member_numbers_immutable;
alter table public.service_revisions        enable trigger service_revisions_immutable;
