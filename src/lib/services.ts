import type { createClient } from '@/lib/supabase/server'

type Supa = Awaited<ReturnType<typeof createClient>>

export const ITEM_TYPES = ['prayer', 'scripture', 'announcement', 'offering', 'sermon', 'communion', 'video', 'transition', 'other'] as const
export const ITEM_LABEL: Record<string, string> = {
  song: 'Song', prayer: 'Prayer', scripture: 'Scripture', announcement: 'Announcements', offering: 'Offering', sermon: 'Sermon',
  communion: 'Communion', video: 'Video', transition: 'Transition', other: 'Other',
}
export const SECTION_LABEL: Record<string, string> = {
  intro: 'Intro', verse: 'Verse', pre_chorus: 'Pre-chorus', chorus: 'Chorus', bridge: 'Bridge', instrumental: 'Instrumental', interlude: 'Interlude',
  vamp: 'Vamp', tag: 'Tag', turnaround: 'Turnaround', outro: 'Outro', ending: 'Ending', other: 'Other',
}

export type PlanSection = { section_type: string; label: string | null; repeat_count: number; notes: string | null }
export type PlanSong = {
  song_id: string; song_title: string; artist: string | null; arrangement_name: string | null; key: string | null; bpm: number | null
  time_signature: string | null; capo: number | null; notes: string | null; lead_name: string | null; sections: PlanSection[]
}
export type PlanItem = {
  id: string; position: number; item_type: string; title: string; instructions: string | null; planned_duration_seconds: number | null
  scripture_reference: string | null; leader_name: string | null; song: PlanSong | null
}
/** The same shape a published revision's snapshot has, so one component renders both. */
export type Plan = { title: string; description: string | null; starts_at: string; ends_at: string; timezone: string; status: string; items: PlanItem[] }

export type ServiceRow = {
  id: string; title: string; description: string | null; starts_at: string; ends_at: string; timezone: string; status: string
  last_published_revision: number; has_unpublished_changes: boolean; cancel_reason: string | null; campus_id: string | null
}
export type RevisionRow = {
  id: string; service_id: string; revision_number: number; kind: string; summary: string | null; is_material: boolean
  change_summary: string[]; title: string; starts_at: string; created_at: string
}
export type Access = { can_view: boolean; can_view_drafts: boolean; can_create: boolean; can_edit: boolean; can_publish: boolean; can_delete: boolean; can_assign: boolean; can_manage_positions: boolean }

export type EditItem = {
  id: string; position: number; item_type: string; title: string; instructions: string | null; planned_duration_seconds: number | null
  leader_membership_id: string | null; scripture_reference: string | null
}
export type EditSong = {
  id: string; programme_item_id: string; song_id: string; arrangement_id: string | null; performance_key: string | null; bpm: number | null
  time_signature: string | null; capo: number | null; lead_membership_id: string | null; notes: string | null
}
export type EditSection = { id: string; service_song_id: string; position: number; section_type: string; label: string | null; repeat_count: number; notes: string | null }

/** The working copy, as the people who edit it see it. Row-level security decides whether any of this returns. */
export async function loadWorking(supabase: Supa, org: string, serviceId: string) {
  const [items, songs, sections, people, library] = await Promise.all([
    supabase.from('service_programme_items').select('id,position,item_type,title,instructions,planned_duration_seconds,leader_membership_id,scripture_reference').eq('service_id', serviceId).order('position'),
    supabase.from('service_songs').select('id,programme_item_id,song_id,arrangement_id,performance_key,bpm,time_signature,capo,lead_membership_id,notes').eq('service_id', serviceId),
    supabase.from('service_song_sections').select('id,service_song_id,position,section_type,label,repeat_count,notes').eq('service_id', serviceId).order('position'),
    supabase.from('memberships').select('id,display_name').eq('organisation_id', org).eq('status', 'active').order('display_name'),
    supabase.from('songs').select('id,title,original_artist,default_key').eq('organisation_id', org).neq('status', 'archived').order('title').limit(500),
  ])
  return {
    items: (items.data ?? []) as EditItem[], songs: (songs.data ?? []) as EditSong[], sections: (sections.data ?? []) as EditSection[],
    people: (people.data ?? []) as { id: string; display_name: string }[], library: (library.data ?? []) as { id: string; title: string; original_artist: string | null; default_key: string | null }[],
  }
}

export const minutes = (secs: number | null) => (secs === null ? null : Math.round(secs / 60))
export function totalMinutes(items: { planned_duration_seconds: number | null }[]): number {
  return Math.round(items.reduce((n, i) => n + (i.planned_duration_seconds ?? 0), 0) / 60)
}

export function statusBadge(s: Pick<ServiceRow, 'status' | 'has_unpublished_changes' | 'last_published_revision'>): { text: string; cls: string }[] {
  const out: { text: string; cls: string }[] = []
  if (s.status === 'draft') out.push({ text: s.last_published_revision > 0 ? 'Draft (restored)' : 'Draft', cls: 'bg-slate-100 text-slate-700' })
  if (s.status === 'published') out.push({ text: 'Published', cls: 'bg-green-100 text-green-800' })
  if (s.status === 'completed') out.push({ text: 'Completed', cls: 'bg-slate-200 text-slate-700' })
  if (s.status === 'cancelled') out.push({ text: 'Cancelled', cls: 'bg-red-100 text-red-800' })
  if (s.has_unpublished_changes) out.push({ text: 'Unpublished changes', cls: 'bg-amber-100 text-amber-800' })
  return out
}

export function serviceError(e: { message: string; code?: string }): string {
  if (e.message.includes('nothing_to_publish')) return 'Nothing has changed since the last publication.'
  if (e.message.includes('invalid_state')) return 'That is not possible in the service\'s current state.'
  if (e.code === '42501') return 'You do not have permission to do that (or the service is cancelled or completed, so it is locked).'
  if (e.code === '23503') return 'That is still in use elsewhere.'
  if (e.code === '23514') return 'Check the values: the service must end after it starts; keys look like G, F# or Am; tempo is 20 to 400; time signature like 4/4.'
  return 'Something went wrong. Please try again.'
}
