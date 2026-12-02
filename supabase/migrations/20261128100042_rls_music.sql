-- M-042: grants, RLS policies and audit for the music library (RLS_SECURITY_SPECIFICATION.md section 6.7 / 7.2).
-- songs hard-delete is limited to music.delete; the "never used in a service" guard is added with services (M-043).
set lock_timeout = '10s';
set statement_timeout = '60s';

-- ------------------------------------------------------------------ grants (minimum; RLS narrows further)
grant select on public.songs, public.tags, public.song_tags, public.song_rights, public.song_arrangements, public.arrangement_sections to authenticated;
grant insert (organisation_id, title, subtitle, original_artist, default_key, default_bpm, default_time_signature, language, ccli_song_number, description, status, archived_at)
  on public.songs to authenticated;
grant update (title, subtitle, original_artist, default_key, default_bpm, default_time_signature, language, ccli_song_number, description, status, archived_at)
  on public.songs to authenticated;
grant delete on public.songs to authenticated;
grant insert (organisation_id, name, kind), update (name, kind) on public.tags to authenticated;
grant delete on public.tags to authenticated;
grant insert (organisation_id, song_id, tag_id) on public.song_tags to authenticated;
grant delete on public.song_tags to authenticated;
-- rights: clients edit the descriptive record only. The allow_*_storage gates are NOT client-writable yet (they need the policy-acceptance flow).
grant update (rights_basis, copyright_holder, copyright_year, publisher, licence_reference, attribution_text, restrictions) on public.song_rights to authenticated;
grant insert (organisation_id, song_id, name, key, bpm, time_signature, capo, duration_seconds, description, status, is_default), update (name, key, bpm, time_signature, capo, duration_seconds, description, status, is_default)
  on public.song_arrangements to authenticated;
grant delete on public.song_arrangements to authenticated;
grant insert (organisation_id, arrangement_id, position, section_type, label, repeat_count, notes), update (section_type, label, repeat_count, notes)
  on public.arrangement_sections to authenticated;
grant delete on public.arrangement_sections to authenticated;

-- ------------------------------------------------------------------ policies
create policy songs_select on public.songs for select to authenticated
  using (organisation_id = any ((select private.my_org_array())::uuid[]) and private.has_perm(organisation_id, 'music.view'));
create policy songs_insert on public.songs for insert to authenticated with check (private.has_perm(organisation_id, 'music.manage'));
create policy songs_update on public.songs for update to authenticated
  using (private.has_perm(organisation_id, 'music.manage')) with check (private.has_perm(organisation_id, 'music.manage'));
create policy songs_delete on public.songs for delete to authenticated using (private.has_perm(organisation_id, 'music.delete'));

create policy tags_select on public.tags for select to authenticated using (private.has_perm(organisation_id, 'music.view'));
create policy tags_insert on public.tags for insert to authenticated with check (private.has_perm(organisation_id, 'music.manage'));
create policy tags_update on public.tags for update to authenticated
  using (private.has_perm(organisation_id, 'music.manage')) with check (private.has_perm(organisation_id, 'music.manage'));
create policy tags_delete on public.tags for delete to authenticated using (private.has_perm(organisation_id, 'music.manage'));

create policy song_tags_select on public.song_tags for select to authenticated using (private.has_perm(organisation_id, 'music.view'));
create policy song_tags_insert on public.song_tags for insert to authenticated with check (private.has_perm(organisation_id, 'music.manage'));
create policy song_tags_delete on public.song_tags for delete to authenticated using (private.has_perm(organisation_id, 'music.manage'));

create policy song_rights_select on public.song_rights for select to authenticated using (private.has_perm(organisation_id, 'music.view'));
create policy song_rights_update on public.song_rights for update to authenticated
  using (private.has_perm(organisation_id, 'music.rights.manage')) with check (private.has_perm(organisation_id, 'music.rights.manage'));

-- Drafts are visible to managers only.
create policy song_arrangements_select on public.song_arrangements for select to authenticated
  using (private.has_perm(organisation_id, 'music.view') and (status <> 'draft' or private.has_perm(organisation_id, 'music.manage')));
create policy song_arrangements_insert on public.song_arrangements for insert to authenticated with check (private.has_perm(organisation_id, 'music.manage'));
create policy song_arrangements_update on public.song_arrangements for update to authenticated
  using (private.has_perm(organisation_id, 'music.manage')) with check (private.has_perm(organisation_id, 'music.manage'));
create policy song_arrangements_delete on public.song_arrangements for delete to authenticated using (private.has_perm(organisation_id, 'music.manage'));

create policy arrangement_sections_select on public.arrangement_sections for select to authenticated
  using (private.has_perm(organisation_id, 'music.view')
         and (private.has_perm(organisation_id, 'music.manage')
              or exists (select 1 from public.song_arrangements a where a.id = arrangement_id and a.status <> 'draft')));
create policy arrangement_sections_insert on public.arrangement_sections for insert to authenticated with check (private.has_perm(organisation_id, 'music.manage'));
create policy arrangement_sections_update on public.arrangement_sections for update to authenticated
  using (private.has_perm(organisation_id, 'music.manage')) with check (private.has_perm(organisation_id, 'music.manage'));
create policy arrangement_sections_delete on public.arrangement_sections for delete to authenticated using (private.has_perm(organisation_id, 'music.manage'));

-- ------------------------------------------------------------------ audit (allow-listed, non-sensitive columns only)
create trigger songs_audit       after insert or update on public.songs       for each row execute function private.audit_row_change('title','status','archived_at');
create trigger song_rights_audit after update on public.song_rights           for each row execute function private.audit_row_change('rights_basis','copyright_holder','licence_reference','restrictions');
