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

/** Voice parts and instruments: what the director uses to invite "the altos" or "the drummers". Saved through set_my_profile (M-068). */
export async function saveMusicProfile(slug: string, _prev: MeResult | undefined, form: FormData): Promise<MeResult> {
  const voice = form.getAll('voice').map(String).filter(Boolean)
  const primaryVoice = String(form.get('primary_voice') ?? '') || null
  const instruments = [...new Set(String(form.get('instruments') ?? '').split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 12)
  if (instruments.some((i) => i.length > 60)) return { error: 'Each instrument name can be up to 60 characters.' }
  const primaryInst = String(form.get('primary_instrument') ?? '').trim() || null
  if (primaryVoice && !voice.includes(primaryVoice)) return { error: 'Your main voice part must be one of the parts you ticked.' }
  if (primaryInst && !instruments.some((i) => i.toLowerCase() === primaryInst.toLowerCase())) return { error: 'Your main instrument must be one of the instruments you listed.' }
  const { supabase, ws } = await getWorkspace(slug)
  const { error } = await supabase.rpc('set_my_profile', { p_org: ws.organisation_id, p_voice_parts: voice, p_primary_voice: primaryVoice, p_instruments: instruments, p_primary_instrument: primaryInst })
  if (error) return { error: error.code === 'PGRST202' ? 'This is not available yet. Please try again later.' : friendlyError(error) }
  revalidatePath(`/w/${slug}`, 'layout')
  return { ok: true }
}
