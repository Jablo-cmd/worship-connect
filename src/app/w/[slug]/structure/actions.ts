'use server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { SPACES, friendlyError, getWorkspace } from '@/lib/workspace'

export type Kind = 'campuses' | 'ministries' | 'departments' | 'teams'
export type StructResult = { error?: string; ok?: boolean }

const CATEGORIES = ['band','vocal','choir','orchestra','sound','lighting','media','projection','livestream','stage','hospitality','prayer','administration','other']
// Allowed parent kinds per level, mapped to the column that stores them. Ancestors are derived by the database.
const PARENTS: Record<Kind, Record<string, string>> = {
  campuses: {},
  ministries: { c: 'campus_id' },
  departments: { m: 'ministry_id', c: 'campus_id' },
  teams: { d: 'department_id', m: 'ministry_id', c: 'campus_id' },
}

export async function addNode(slug: string, kind: Kind, _prev: StructResult | undefined, form: FormData): Promise<StructResult> {
  const name = String(form.get('name') ?? '').trim()
  if (!name) return { error: 'Enter a name.' }
  const row: Record<string, unknown> = { name }
  const parent = String(form.get('parent') ?? '')            // "<kind letter>:<uuid>" or empty
  if (parent) {
    const [letter, id] = parent.split(':')
    const col = PARENTS[kind][letter]
    if (!col || !id) return { error: 'That parent is not valid for this item.' }
    row[col] = id
  }
  if (kind === 'departments' || kind === 'teams') {
    const cat = String(form.get('category') ?? '')
    if (cat && CATEGORIES.includes(cat)) row.category = cat
  }
  if (kind === 'departments') {
    const space = String(form.get('space') ?? 'general')
    if (!(SPACES as readonly string[]).includes(space)) return { error: 'Choose a department type.' }
    row.space = space
    const code = String(form.get('code') ?? '').trim().toUpperCase()
    if (code) { if (!/^[A-Z]{1,3}$/.test(code)) return { error: 'The letters for member numbers must be 1 to 3 letters, for example US.' }; row.code = code }
  }
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.from(kind).insert({ organisation_id: ws.organisation_id, ...row })
  if (error) return { error: friendlyError(error) }
  revalidatePath(`/w/${slug}/structure`)
  return { ok: true }
}

/** Nothing is ever deleted: archiving hides an item while keeping history. */
export async function archiveNode(slug: string, kind: Kind, id: string): Promise<StructResult> {
  const supabase = await createClient()
  const { data, error } = await supabase.from(kind).update({ archived_at: new Date().toISOString() }).eq('id', id).select('id')
  if (error) return { error: friendlyError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that.' }   // RLS filtered the row out
  revalidatePath(`/w/${slug}/structure`)
  return { ok: true }
}
