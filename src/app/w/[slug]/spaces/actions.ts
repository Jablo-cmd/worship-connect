'use server'
import { revalidatePath } from 'next/cache'
import { spaceError } from '@/lib/spaces'
import { getWorkspace } from '@/lib/workspace'

export type SResult = { error?: string; ok?: boolean; id?: string; count?: number }
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const touch = (slug: string, space?: string) => { revalidatePath(`/w/${slug}/spaces`); revalidatePath(`/w/${slug}`); if (space) revalidatePath(`/w/${slug}/spaces/${space}`) }

export async function createSpace(slug: string, _prev: SResult | undefined, form: FormData): Promise<SResult> {
  const name = text(form, 'name'); if (!name) return { error: 'Give the group a name, for example Strings.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { data, error } = await supabase.rpc('create_space', { p_org: ws.organisation_id, p_name: name, p_description: text(form, 'description') || null, p_icon: text(form, 'icon') || null })
  if (error) return { error: spaceError(error) }
  touch(slug); return { ok: true, id: data as string }
}

export async function archiveSpace(slug: string, space: string): Promise<SResult> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('archive_space', { p_space: space })
  if (error) return { error: spaceError(error) }
  touch(slug, space); return { ok: true }
}

export async function setSpaceMember(slug: string, space: string, _prev: SResult | undefined, form: FormData): Promise<SResult> {
  const member = text(form, 'membership'); if (!member) return { error: 'Choose a person.' }
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('add_space_member', { p_space: space, p_membership: member, p_title: text(form, 'title') || null, p_moderator: form.get('moderator') === 'yes' })
  if (error) return { error: spaceError(error) }
  touch(slug, space); return { ok: true }
}

export async function removeSpaceMember(slug: string, space: string, membership: string): Promise<SResult> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('remove_space_member', { p_space: space, p_membership: membership })
  if (error) return { error: spaceError(error) }
  touch(slug, space); return { ok: true }
}

export async function addTeam(slug: string, space: string, _prev: SResult | undefined, form: FormData): Promise<SResult> {
  const team = text(form, 'team'); if (!team) return { error: 'Choose a team.' }
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.rpc('add_team_to_space', { p_space: space, p_team: team })
  if (error) return { error: spaceError(error) }
  touch(slug, space); return { ok: true, count: data as number }
}

export async function postAnnouncement(slug: string, space: string | null, _prev: SResult | undefined, form: FormData): Promise<SResult> {
  const title = text(form, 'title'), body = text(form, 'body')
  if (!title || !body) return { error: 'Enter a heading and the message.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.rpc('post_announcement', {
    p_org: ws.organisation_id, p_space: space, p_title: title, p_body: body, p_important: form.get('important') === 'yes', p_pinned: form.get('pinned') === 'yes', p_expires_at: null,
  })
  if (error) return { error: spaceError(error) }
  touch(slug, space ?? undefined); return { ok: true }
}

export async function archiveAnnouncement(slug: string, id: string, space: string | null): Promise<SResult> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('archive_announcement', { p_announcement: id })
  if (error) return { error: spaceError(error) }
  touch(slug, space ?? undefined); return { ok: true }
}
