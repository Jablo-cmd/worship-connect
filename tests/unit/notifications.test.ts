import { describe, expect, it } from 'vitest'
import { kindOf, notificationHref, notificationError, unreadBadge, NOTIFICATION_KIND } from '@/lib/notifications'

describe('notification helpers', () => {
  it('shows no badge for zero, the number up to 99, then 99+', () => {
    expect([unreadBadge(0), unreadBadge(-3), unreadBadge(1), unreadBadge(99), unreadBadge(100), unreadBadge(2500)]).toEqual(['', '', '1', '99', '99+', '99+'])
  })
  it('opens a rehearsal notice on the rehearsal, anything else on the home page', () => {
    expect(notificationHref('choir', { rehearsal_id: 'r1', announcement_id: null })).toBe('/w/choir/rehearsals/r1')
    expect(notificationHref('choir', { rehearsal_id: null, announcement_id: 'a1' })).toBe('/w/choir')
  })
  it('has a label for every kind the database can write, and a safe fallback', () => {
    const dbKinds = ['rehearsal_invited', 'rehearsal_series', 'rehearsal_time_changed', 'rehearsal_venue_changed', 'rehearsal_changed', 'rehearsal_cancelled', 'rehearsal_restored', 'rehearsal_removed', 'rehearsal_reminder', 'rehearsal_nudge', 'announcement']
    for (const k of dbKinds) expect(NOTIFICATION_KIND[k]).toBeDefined()
    expect(Object.keys(NOTIFICATION_KIND).sort()).toEqual([...dbKinds].sort())
    expect(kindOf('something_new').label).toBe('Notification')
  })
  it('does not leak database wording in errors', () => {
    expect(notificationError({ message: 'forbidden', code: '42501' })).toBe('That notification is not available.')
    expect(notificationError({ message: 'boom: relation "x" does not exist' })).toBe('Something went wrong. Please try again.')
  })
})
