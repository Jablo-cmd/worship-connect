'use server'
import { revalidatePath } from 'next/cache'
import { friendlyError, getMyMembership, getWorkspace } from '@/lib/workspace'

export type MeResult = { error?: string; ok?: boolean }
const METHODS = ['in_app', 'email', 'phone', 'whatsapp']

export async function saveProfile(slug: string, _prev: MeResult | undefined, form: FormData): Promise<MeResult> {
  const text = (k: string) => String(form.get(k) ?? '').trim()
  const name = text('display_name')
  if (!name || name.length > 100) return { error: 'Enter a name up to 100 characters.' }
  const method = text('preferred_method')
  const { supabase, ws } = await getWorkspace(slug)
  const me = await getMyMembership(supabase, ws.organisation_id)
  if (!me) return { error: 'You do not have permission to do that.' }
  const upd = await supabase.from('memberships').update({ display_name: name, craft: text('craft').slice(0, 120) || null, home_campus_id: text('home_campus') || null }).eq('id', me.id).select('id')
  if (upd.error) return { error: friendlyError(upd.error) }
  const { error } = await supabase.from('membership_contacts').upsert({
    membership_id: me.id, organisation_id: ws.organisation_id, phone: text('phone') || null,
    contact_email: text('contact_email') || null, preferred_method: METHODS.includes(method) ? method : null,
  }, { onConflict: 'membership_id' })
  if (error) return { error: error.code === '23514' ? 'Check the phone and email formats.' : friendlyError(error) }
  revalidatePath(`/w/${slug}`, 'layout')
  return { ok: true }
}
