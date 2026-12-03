'use server'
import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'

export type AddState = { error?: string; link?: string; church?: string; email?: string; expires?: string }

const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

async function claimLink(token: string) {
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}/claim/${token}`
}

export async function addChurch(_prev: AddState | undefined, form: FormData): Promise<AddState> {
  const name = String(form.get('name') ?? '').trim()
  const email = String(form.get('email') ?? '').trim().toLowerCase()
  const tz = String(form.get('timezone') ?? 'UTC')
  if (!name) return { error: 'Type the church’s name.' }
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: 'Type the owner’s email address, for example pastor@church.org.' }
  const base = slugify(name).padEnd(3, 'x') || 'church'
  const supabase = await createClient()
  for (let attempt = 0; attempt < 4; attempt++) {
    const slug = attempt === 0 ? base : `${base.slice(0, 35)}-${Math.random().toString(36).slice(2, 6)}`
    const { data, error } = await supabase.rpc('platform_create_church', { p_name: name, p_slug: slug, p_timezone: tz, p_owner_email: email })
    if (!error) {
      const r = (data as { token: string; expires_at: string }[])[0]
      revalidatePath('/platform')
      return { link: await claimLink(r.token), church: name, email, expires: r.expires_at }
    }
    if (error.code === '42501') return { error: 'Only platform administrators can add a church.' }
    if (error.code !== '23505') return { error: 'The church could not be added. Check the details and try again.' }
  }
  return { error: 'A church with a very similar name already exists. Add a word to the name and try again.' }
}

export async function newOwnerLink(_prev: AddState | undefined, form: FormData): Promise<AddState> {
  const org = String(form.get('org') ?? '')
  const email = String(form.get('email') ?? '').trim().toLowerCase()
  const church = String(form.get('church') ?? '')
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: 'Type the owner’s email address.' }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('platform_reissue_claim', { p_org: org, p_owner_email: email })
  if (error) return { error: error.message.includes('already_has_owner') ? 'This church already has an owner.' : 'Could not make a new link.' }
  const r = (data as { token: string; expires_at: string }[])[0]
  revalidatePath('/platform')
  return { link: await claimLink(r.token), church, email, expires: r.expires_at }
}
