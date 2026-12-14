'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/browser'
import { unreadBadge } from '@/lib/notifications'

/** The unread count in the header. Realtime says "something new arrived" on my private topic; the number itself is always counted by the
 *  database (row-level security: only my own notifications are counted). A 30-second poll and a refresh on tab focus cover a dropped connection. */
export function NotificationBell({ slug, org, me, initial }: { slug: string; org: string; me: string; initial: number }) {
  const supabase = useMemo(() => createClient(), [])
  const [count, setCount] = useState(initial)

  const load = useCallback(async () => {
    const { count: c } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('organisation_id', org).is('read_at', null)
    if (typeof c === 'number') setCount(c)
  }, [supabase, org])

  useEffect(() => {
    let ch: ReturnType<typeof supabase.channel> | undefined
    let dead = false
    ;(async () => {
      await supabase.realtime.setAuth()
      if (dead) return
      ch = supabase.channel(`org:${org}:me:${me}`, { config: { private: true } }).on('broadcast', { event: 'notification' }, () => load()).subscribe()
    })()
    const poll = setInterval(load, 30000)
    const onFocus = () => load()
    const onRead = () => load()
    window.addEventListener('focus', onFocus); window.addEventListener('wc:notifications-changed', onRead)
    return () => { dead = true; clearInterval(poll); window.removeEventListener('focus', onFocus); window.removeEventListener('wc:notifications-changed', onRead); if (ch) supabase.removeChannel(ch) }
  }, [supabase, org, me, load])

  const badge = unreadBadge(count)
  return (
    <Link href={`/w/${slug}/notifications`} className="relative inline-flex items-center rounded px-2 py-1 text-sm text-slate-700 hover:bg-slate-100"
      aria-label={count > 0 ? `Notifications, ${count} unread` : 'Notifications'}>
      <span aria-hidden>🔔</span>
      {badge && <span data-testid="unread-badge" className="ml-1 min-w-5 rounded-full bg-accent-600 px-1.5 text-center text-xs font-semibold text-white">{badge}</span>}
    </Link>
  )
}
