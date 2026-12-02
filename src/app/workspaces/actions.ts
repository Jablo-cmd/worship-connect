'use server'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}

const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

export async function createWorkspace(_prev: { error?: string } | undefined, form: FormData): Promise<{ error?: string }> {
  const name = String(form.get('name') ?? '').trim()
  const timezone = String(form.get('timezone') ?? 'UTC')
  if (!name) return { error: 'Enter a church name.' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('create_organisation', {
    p_name: name, p_slug: slugify(String(form.get('slug') || name)), p_timezone: timezone,
  })
  if (error) {
    if (error.message.includes('email_not_verified')) return { error: 'Confirm your email address first.' }
    if (error.message.includes('quota_exceeded')) return { error: 'You have reached the workspace limit.' }
    if (error.code === '23505') return { error: 'That web address is taken. Try another.' }
    return { error: 'Could not create the workspace.' }
  }
  redirect('/workspaces')
}
