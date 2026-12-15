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
    <Link href={`/w/${slug}/notifications`} className="relative inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2.5 py-1.5 text-sm text-white/90 hover:bg-white/15"
      aria-label={count > 0 ? `Notifications, ${count} unread` : 'Notifications'}>
      <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6" /><path d="M10 19a2 2 0 0 0 4 0" /></svg>
      {badge && <span data-testid="unread-badge" className="min-w-5 rounded-full bg-accent-500 px-1.5 text-center text-xs font-bold text-brand-950">{badge}</span>}
    </Link>
  )
}
