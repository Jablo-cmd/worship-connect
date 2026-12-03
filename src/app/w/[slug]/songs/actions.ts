'use server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { friendlyError, getWorkspace } from '@/lib/workspace'
import { rightsError } from '@/lib/rights'

export type Result = { error?: string; ok?: boolean; id?: string }
type DbErr = { message: string; code?: string }
const DENIED = 'You do not have permission to do that.'

const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const nz = (v: string) => (v === '' ? null : v)
const KEY = /^[A-G](#|b)?m?$/, TIME = /^[1-9][0-9]?\/(1|2|4|8|16)$/

/** Music-specific messages for check-constraint failures; everything else falls through to the shared mapper. */
function songError(e: DbErr): string {
  if (e.code === '23514') return 'Check the key (for example G or Am), tempo (20 to 400), time signature (for example 4/4) and lengths.'
  if (e.code === '23505') return 'That already exists on this song.'
  return friendlyError(e)
}

function songPayload(f: FormData): { row?: Record<string, unknown>; error?: string } {
  const title = text(f, 'title'); if (!title) return { error: 'Enter a title.' }
  const key = text(f, 'default_key'), ts = text(f, 'default_time_signature'), bpmRaw = text(f, 'default_bpm')
  if (!key) return { error: 'Every song needs its key, for example G or Am.' }
  if (!KEY.test(key)) return { error: 'Key must look like G, F#, Bb or Am.' }
  if (!ts) return { error: 'Every song needs its beat pattern, for example 4/4 or 6/8.' }
  if (!TIME.test(ts)) return { error: 'Beat pattern must look like 4/4 or 6/8.' }
  const bpm = bpmRaw ? Number(bpmRaw) : null
  if (bpm !== null && (!Number.isInteger(bpm) || bpm < 20 || bpm > 400)) return { error: 'Tempo must be a whole number from 20 to 400.' }
  const status = text(f, 'status')
  return { row: { title, subtitle: nz(text(f, 'subtitle')), original_artist: nz(text(f, 'original_artist')), default_key: nz(key), default_bpm: bpm,
    default_time_signature: nz(ts), language: text(f, 'language') || 'en', ccli_song_number: nz(text(f, 'ccli_song_number')), description: nz(text(f, 'description')),
    ...(status === 'draft' || status === 'active' ? { status } : {}) } }
}

export async function createSong(slug: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const { row, error: ve } = songPayload(form); if (!row) return { error: ve }
  const { supabase, ws } = await getWorkspace(slug)
  const { data, error } = await supabase.from('songs').insert({ organisation_id: ws.organisation_id, ...row }).select('id').single()
  if (error) return { error: songError(error) }
  revalidatePath(`/w/${slug}/songs`)
  return { ok: true, id: data.id }
}

export async function updateSong(slug: string, songId: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const { row, error: ve } = songPayload(form); if (!row) return { error: ve }
  const supabase = await createClient()
  const { data, error } = await supabase.from('songs').update(row).eq('id', songId).select('id')
  if (error) return { error: songError(error) }
  if (!data?.length) return { error: DENIED }
  revalidatePath(`/w/${slug}/songs`, 'layout'); return { ok: true }
}

/** Archiving hides a song but keeps its history; restoring returns it to active. */
export async function setSongArchived(slug: string, songId: string, archived: boolean): Promise<Result> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('songs').update(archived ? { status: 'archived', archived_at: new Date().toISOString() } : { status: 'active', archived_at: null }).eq('id', songId).select('id')
  if (error) return { error: songError(error) }
  if (!data?.length) return { error: DENIED }
  revalidatePath(`/w/${slug}/songs`, 'layout'); return { ok: true }
}

export async function addTag(slug: string, songId: string, name: string): Promise<Result> {
  const n = name.trim(); if (!n) return { error: 'Enter a tag.' }
  if (n.length > 60) return { error: 'Tags can be up to 60 characters.' }
  const { supabase, ws } = await getWorkspace(slug); const org = ws.organisation_id
  const esc = n.replace(/[\\%_]/g, (c) => `\\${c}`)
  let tagId = ((await supabase.from('tags').select('id').eq('organisation_id', org).eq('kind', 'custom').ilike('name', esc).maybeSingle()).data as { id: string } | null)?.id
  if (!tagId) {
    const ins = await supabase.from('tags').insert({ organisation_id: org, name: n }).select('id').single()
    if (ins.error) return { error: songError(ins.error) }
    tagId = ins.data.id
  }
  const { error } = await supabase.from('song_tags').insert({ organisation_id: org, song_id: songId, tag_id: tagId })
  if (error && error.code !== '23505') return { error: songError(error) }
  revalidatePath(`/w/${slug}/songs`, 'layout'); return { ok: true }
}

export async function removeTag(slug: string, songId: string, tagId: string): Promise<Result> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('song_tags').delete().eq('song_id', songId).eq('tag_id', tagId).select('tag_id')
  if (error) return { error: songError(error) }
  if (!data?.length) return { error: DENIED }
  revalidatePath(`/w/${slug}/songs`, 'layout'); return { ok: true }
}

const BASES = ['unknown', 'original_work', 'public_domain', 'licensed_ccli', 'licensed_other', 'permission_granted']
export async function updateRights(slug: string, songId: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const basis = text(form, 'rights_basis'); if (!BASES.includes(basis)) return { error: 'Choose a rights basis.' }
  const yearRaw = text(form, 'copyright_year'); const year = yearRaw ? Number(yearRaw) : null
  if (year !== null && (!Number.isInteger(year) || year < 1000 || year > 2200)) return { error: 'Enter a valid year.' }
  const supabase = await createClient()
  const { data, error } = await supabase.from('song_rights').update({ rights_basis: basis, copyright_holder: nz(text(form, 'copyright_holder')), copyright_year: year,
    publisher: nz(text(form, 'publisher')), licence_reference: nz(text(form, 'licence_reference')), attribution_text: nz(text(form, 'attribution_text')), restrictions: nz(text(form, 'restrictions')) })
    .eq('song_id', songId).select('song_id')
  if (error) return { error: songError(error) }
  if (!data?.length) return { error: DENIED }
  revalidatePath(`/w/${slug}/songs`, 'layout'); return { ok: true }
}

export async function createArrangement(slug: string, songId: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const name = text(form, 'name'); if (!name) return { error: 'Enter a name.' }
  const key = text(form, 'key'), ts = text(form, 'time_signature'), bpmRaw = text(form, 'bpm')
  if (key && !KEY.test(key)) return { error: 'Key must look like G, F#, Bb or Am.' }
  if (ts && !TIME.test(ts)) return { error: 'Time signature must look like 4/4 or 6/8.' }
  const bpm = bpmRaw ? Number(bpmRaw) : null
  if (bpm !== null && (!Number.isInteger(bpm) || bpm < 20 || bpm > 400)) return { error: 'Tempo must be a whole number from 20 to 400.' }
  const { supabase, ws } = await getWorkspace(slug)
  const existing = await supabase.from('song_arrangements').select('id', { count: 'exact', head: true }).eq('song_id', songId).neq('status', 'archived').eq('is_default', true)
  const { error } = await supabase.from('song_arrangements').insert({ organisation_id: ws.organisation_id, song_id: songId, name, key: nz(key), bpm, time_signature: nz(ts), is_default: (existing.count ?? 0) === 0 })
  if (error) return { error: songError(error) }
  revalidatePath(`/w/${slug}/songs`, 'layout'); return { ok: true }
}

export async function setArrangementStatus(slug: string, arrId: string, status: 'draft' | 'approved' | 'archived'): Promise<Result> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('song_arrangements').update(status === 'archived' ? { status, is_default: false } : { status }).eq('id', arrId).select('id')
  if (error) return { error: songError(error) }
  if (!data?.length) return { error: DENIED }
  revalidatePath(`/w/${slug}/songs`, 'layout'); return { ok: true }
}

export async function makeDefaultArrangement(slug: string, songId: string, arrId: string): Promise<Result> {
  const supabase = await createClient()
  const off = await supabase.from('song_arrangements').update({ is_default: false }).eq('song_id', songId).eq('is_default', true).select('id')   // clear first: one default per song
  if (off.error) return { error: songError(off.error) }
  const { data, error } = await supabase.from('song_arrangements').update({ is_default: true }).eq('id', arrId).select('id')
  if (error) return { error: songError(error) }
  if (!data?.length) return { error: DENIED }
  revalidatePath(`/w/${slug}/songs`, 'layout'); return { ok: true }
}

export async function deleteArrangement(slug: string, arrId: string): Promise<Result> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('song_arrangements').delete().eq('id', arrId).select('id')
  if (error) return { error: songError(error) }
  if (!data?.length) return { error: DENIED }
  revalidatePath(`/w/${slug}/songs`, 'layout'); return { ok: true }
}

const SECTION_TYPES = ['intro','verse','pre_chorus','chorus','bridge','instrumental','interlude','vamp','tag','turnaround','outro','ending','other']
export async function addSection(slug: string, arrId: string, type: string, label: string, repeat: number): Promise<Result> {
  if (!SECTION_TYPES.includes(type)) return { error: 'Choose a section type.' }
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > 32) return { error: 'Repeat must be 1 to 32.' }
  const { supabase, ws } = await getWorkspace(slug)
  const last = await supabase.from('arrangement_sections').select('position').eq('arrangement_id', arrId).order('position', { ascending: false }).limit(1).maybeSingle()
  const { error } = await supabase.from('arrangement_sections').insert({ organisation_id: ws.organisation_id, arrangement_id: arrId, position: ((last.data as { position: number } | null)?.position ?? 0) + 1,
    section_type: type, label: nz(label.trim()), repeat_count: repeat })
  if (error) return { error: songError(error) }
  revalidatePath(`/w/${slug}/songs`, 'layout'); return { ok: true }
}

export async function moveSection(slug: string, sectionId: string, delta: -1 | 1): Promise<Result> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('move_arrangement_section', { p_section: sectionId, p_delta: delta })
  if (error) return { error: songError(error) }
  revalidatePath(`/w/${slug}/songs`, 'layout'); return { ok: true }
}

export async function removeSection(slug: string, sectionId: string): Promise<Result> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('arrangement_sections').delete().eq('id', sectionId).select('id')
  if (error) return { error: songError(error) }
  if (!data?.length) return { error: DENIED }
  revalidatePath(`/w/${slug}/songs`, 'layout'); return { ok: true }
}

// ------------------------------------------------------------------ the copyright step and lyrics (M-059, D-055)
const touchSong = (slug: string) => revalidatePath(`/w/${slug}/songs`, 'layout')

export async function acceptRightsPolicy(slug: string): Promise<Result> {
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.rpc('accept_music_rights_policy', { p_org: ws.organisation_id })
  if (error) return { error: rightsError(error) }
  touchSong(slug); return { ok: true }
}

export async function setLyricsStorage(slug: string, songId: string, on: boolean): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('set_song_storage', { p_song: songId, p_lyrics: on })
  if (error) return { error: rightsError(error) }
  touchSong(slug); revalidatePath(`/w/${slug}/services`, 'layout'); revalidatePath(`/w/${slug}/rehearsals`, 'layout'); return { ok: true }
}

export async function saveSectionLyrics(slug: string, sectionId: string, body: string): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('save_section_lyrics', { p_section: sectionId, p_body: body })
  if (error) return { error: rightsError(error) }
  touchSong(slug); revalidatePath(`/w/${slug}/services`, 'layout'); revalidatePath(`/w/${slug}/rehearsals`, 'layout'); return { ok: true }
}

/** Fills sections in order from pasted text (used by "paste all lyrics"). */
export async function saveManyLyrics(slug: string, items: { sectionId: string; body: string }[]): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  for (const it of items) {
    const { error } = await supabase.rpc('save_section_lyrics', { p_section: it.sectionId, p_body: it.body })
    if (error) return { error: rightsError(error) }
  }
  touchSong(slug); revalidatePath(`/w/${slug}/services`, 'layout'); revalidatePath(`/w/${slug}/rehearsals`, 'layout'); return { ok: true }
}

export async function purgeLyrics(slug: string, songId: string): Promise<Result & { count?: number }> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.rpc('purge_song_lyrics', { p_song: songId })
  if (error) return { error: rightsError(error) }
  touchSong(slug); revalidatePath(`/w/${slug}/services`, 'layout'); revalidatePath(`/w/${slug}/rehearsals`, 'layout'); return { ok: true, count: data as number }
}
