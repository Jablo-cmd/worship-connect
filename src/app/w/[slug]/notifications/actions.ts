'use server'
import { revalidatePath } from 'next/cache'
import { getWorkspace } from '@/lib/workspace'
import { notificationError } from '@/lib/notifications'

export type NResult = { error?: string; ok?: boolean; count?: number }

/** Marks one of MY notifications read. The database refuses anyone else's. */
export async function markRead(slug: string, id: string): Promise<NResult> {
  const { supabase } = await getWorkspace(slug)
  const { error } = await supabase.rpc('mark_notification_read', { p_notification: id })
  if (error) return { error: notificationError(error) }
  revalidatePath(`/w/${slug}/notifications`)
  return { ok: true }
}

export async function markAllRead(slug: string): Promise<NResult> {
  const { supabase, ws } = await getWorkspace(slug)
  const { data, error } = await supabase.rpc('mark_all_notifications_read', { p_org: ws.organisation_id })
  if (error) return { error: notificationError(error) }
  revalidatePath(`/w/${slug}/notifications`)
  return { ok: true, count: typeof data === 'number' ? data : undefined }
}
