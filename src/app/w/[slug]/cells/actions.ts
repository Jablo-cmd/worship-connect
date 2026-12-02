'use server'
import { revalidatePath } from 'next/cache'
import { cellError } from '@/lib/cells'
import { getWorkspace } from '@/lib/workspace'

export type Result = { error?: string; ok?: boolean; id?: string }
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
const nz = (v: string) => (v === '' ? null : v)
const num = (v: string) => (v === '' ? null : Number(v))

function cellFields(f: FormData): { row?: Record<string, unknown>; error?: string } {
  const name = text(f, 'name'); if (!name) return { error: 'Enter a name for the home cell.' }
  const day = num(text(f, 'meeting_day')), time = text(f, 'meeting_time')
  if (day !== null && (!Number.isInteger(day) || day < 0 || day > 6)) return { error: 'Choose a meeting day from the list.' }
  const lat = num(text(f, 'approx_lat')), lng = num(text(f, 'approx_lng'))
  if ((lat === null) !== (lng === null)) return { error: 'Pick a location on the map, or leave it empty.' }
  if (lat !== null && (Number.isNaN(lat) || Number.isNaN(lng!) || Math.abs(lat) > 90 || Math.abs(lng!) > 180)) return { error: 'That location is not valid.' }
  return { row: { name, area: nz(text(f, 'area')), meeting_day: day, meeting_time: nz(time), approx_lat: lat, approx_lng: lng, notes: nz(text(f, 'notes')) } }
}

export async function createCell(slug: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const { row, error } = cellFields(form); if (!row) return { error }
  const { supabase, ws } = await getWorkspace(slug)
  const parent = text(form, 'parent_cell_id')
  const { data, error: e } = await supabase.from('home_cells').insert({ organisation_id: ws.organisation_id, parent_cell_id: nz(parent), ...row }).select('id').single()
  if (e) return { error: cellError(e) }
  revalidatePath(`/w/${slug}/cells`)
  return { ok: true, id: (data as { id: string }).id }
}

export async function updateCell(slug: string, cellId: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const { row, error } = cellFields(form); if (!row) return { error }
  const status = text(form, 'status'); if (!['active', 'inactive', 'closed'].includes(status)) return { error: 'Choose a status.' }
  // The edit form has no location picker: leave the stored location alone instead of clearing it.
  if (!form.has('approx_lat')) { delete row.approx_lat; delete row.approx_lng }
  const { supabase } = await getWorkspace(slug)
  const { data, error: e } = await supabase.from('home_cells').update({ ...row, status }).eq('id', cellId).select('id')
  if (e) return { error: cellError(e) }
  if (!data?.length) return { error: 'You do not have permission to do that.' }
  revalidatePath(`/w/${slug}/cells`); revalidatePath(`/w/${slug}/cells/${cellId}`)
  return { ok: true }
}

export async function addCellMember(slug: string, cellId: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const membership = text(form, 'membership_id'); if (!membership) return { error: 'Choose a person.' }
  const role = text(form, 'role') || 'member'; if (!['leader', 'assistant', 'host', 'member'].includes(role)) return { error: 'Choose a role.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.from('home_cell_members').insert({ organisation_id: ws.organisation_id, cell_id: cellId, membership_id: membership, role })
  if (error) return { error: cellError(error) }
  revalidatePath(`/w/${slug}/cells/${cellId}`)
  return { ok: true }
}

/** Marks a person as having left (rosters are never deleted, so the history stays). */
export async function leaveCell(slug: string, cellId: string, rowId: string): Promise<Result> {
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.from('home_cell_members').update({ status: 'left' }).eq('id', rowId).select('id')
  if (error) return { error: cellError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that.' }
  revalidatePath(`/w/${slug}/cells/${cellId}`); revalidatePath(`/w/${slug}/cells`)
  return { ok: true }
}

export async function setCellRole(slug: string, cellId: string, rowId: string, role: string): Promise<Result> {
  if (!['leader', 'assistant', 'host', 'member'].includes(role)) return { error: 'Choose a role.' }
  const { supabase } = await getWorkspace(slug)
  const { data, error } = await supabase.from('home_cell_members').update({ role }).eq('id', rowId).select('id')
  if (error) return { error: cellError(error) }
  if (!data?.length) return { error: 'You do not have permission to do that.' }
  revalidatePath(`/w/${slug}/cells/${cellId}`)
  return { ok: true }
}

export async function addReport(slug: string, cellId: string, _prev: Result | undefined, form: FormData): Promise<Result> {
  const met = text(form, 'met_on'); if (!/^\d{4}-\d{2}-\d{2}$/.test(met)) return { error: 'Choose the date the cell met.' }
  const att = Number(text(form, 'attendance')), vis = Number(text(form, 'visitors') || '0')
  if (!Number.isInteger(att) || att < 0 || att > 500) return { error: 'Attendance must be a whole number from 0 to 500.' }
  if (!Number.isInteger(vis) || vis < 0 || vis > 500) return { error: 'Visitors must be a whole number from 0 to 500.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.from('home_cell_meetings').insert({ organisation_id: ws.organisation_id, cell_id: cellId, met_on: met, attendance: att, visitors: vis, notes: nz(text(form, 'notes')) })
  if (error) return { error: cellError(error) }
  revalidatePath(`/w/${slug}/cells/${cellId}`); revalidatePath(`/w/${slug}/cells`)
  return { ok: true }
}
