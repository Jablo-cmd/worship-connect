/** In-app notifications. The rows are written by database triggers; this file only describes and links them. */
export type NotificationRow = {
  id: string; kind: string; title: string; body: string | null; rehearsal_id: string | null; announcement_id: string | null; created_at: string; read_at: string | null
}

export const NOTIFICATION_KIND: Record<string, { icon: string; label: string }> = {
  rehearsal_invited: { icon: '🎶', label: 'Invitation' },
  rehearsal_series: { icon: '🔁', label: 'Weekly rehearsals' },
  rehearsal_time_changed: { icon: '🕒', label: 'Time changed' },
  rehearsal_venue_changed: { icon: '📍', label: 'Venue changed' },
  rehearsal_changed: { icon: '✏️', label: 'Rehearsal changed' },
  rehearsal_cancelled: { icon: '🚫', label: 'Cancelled' },
  rehearsal_restored: { icon: '✅', label: 'Back on' },
  rehearsal_removed: { icon: '➖', label: 'Removed' },
  rehearsal_reminder: { icon: '⏰', label: 'Reminder' },
  rehearsal_nudge: { icon: '🙋', label: 'Please reply' },
  announcement: { icon: '📣', label: 'Announcement' },
}

export function kindOf(kind: string) { return NOTIFICATION_KIND[kind] ?? { icon: '🔔', label: 'Notification' } }

/** Where opening a notification goes. Rehearsal notices open the rehearsal; announcements open the home page, where they are shown. */
export function notificationHref(slug: string, n: Pick<NotificationRow, 'rehearsal_id' | 'announcement_id'>): string {
  if (n.rehearsal_id) return `/w/${slug}/rehearsals/${n.rehearsal_id}`
  return `/w/${slug}`
}

/** The badge text: nothing at 0, the number up to 99, then "99+". */
export function unreadBadge(count: number): string { return count <= 0 ? '' : count > 99 ? '99+' : String(count) }

export function notificationError(e: { message: string; code?: string }): string {
  if (e.code === '42501' || e.message.includes('forbidden')) return 'That notification is not available.'
  return 'Something went wrong. Please try again.'
}
