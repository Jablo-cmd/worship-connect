import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export type Workspace = { organisation_id: string; name: string; slug: string; my_status: string }

/** Resolves the caller's ACTIVE workspace by slug. Visibility is enforced by the database, not by this lookup. */
export async function getWorkspace(slug: string) {
  const supabase = await createClient()
  const { data } = await supabase.rpc('my_workspaces')
  const ws = ((data ?? []) as Workspace[]).find((w) => w.slug === slug && w.my_status === 'active')
  if (!ws) notFound()
  return { supabase, ws }
}

/** Maps the database's generic errors to messages that do not reveal why access was denied. */
export function friendlyError(error: { message: string; code?: string }): string {
  if (error.code === '42501') return 'You do not have permission to do that.'
  if (error.message.includes('already_member')) return 'That person is already a member.'
  if (error.code === '23505') return 'That already exists (for example a duplicate name or an identical role).'
  if (error.code === '23503' || error.code === '23514') return 'That parent is not valid for this item.'
  if (error.message.includes('throttled')) return 'Please wait a minute before resending.'
  if (error.message.includes('last_owner') || error.message.toLowerCase().includes('last owner')) return 'A workspace must keep at least one owner.'
  return 'Something went wrong. Please try again.'
}
