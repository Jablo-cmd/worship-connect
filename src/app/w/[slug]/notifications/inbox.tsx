'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { markAllRead, markRead } from './actions'
import { kindOf, notificationHref, type NotificationRow } from '@/lib/notifications'
import { timeAgo } from '@/lib/spaces'

export function Inbox({ slug, rows }: { slug: string; rows: NotificationRow[] }) {
  const router = useRouter()
  const [pending, start] = useTransition(); const [err, setErr] = useState<string | null>(null)
  const unread = rows.filter((r) => !r.read_at).length
  const changed = () => { window.dispatchEvent(new Event('wc:notifications-changed')); router.refresh() }
  const open = (r: NotificationRow) => start(async () => {
    if (!r.read_at) { const x = await markRead(slug, r.id); if (x.error) { setErr(x.error); return } window.dispatchEvent(new Event('wc:notifications-changed')) }
    router.push(notificationHref(slug, r))
  })
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-slate-600" role="status">{unread > 0 ? `${unread} unread` : 'You are all caught up.'}</p>
        {unread > 0 && <button disabled={pending} onClick={() => start(async () => { const x = await markAllRead(slug); if (x.error) setErr(x.error); else changed() })}
          className="rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-50">Mark all as read</button>}
      </div>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {rows.length === 0 && <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">No notifications yet. You will see new rehearsals, changes and cancellations here.</p>}
      <ul className="space-y-2">
        {rows.map((r) => {
          const k = kindOf(r.kind)
          return (
            <li key={r.id} data-unread={r.read_at ? 'false' : 'true'} className={`rounded-xl border p-3 shadow-sm ${r.read_at ? 'border-slate-200 bg-white' : 'border-accent-300 bg-accent-50'}`}>
              <div className="flex items-start justify-between gap-2">
                <button onClick={() => open(r)} disabled={pending} className="min-w-0 flex-1 text-left">
                  <span className="block text-xs font-medium uppercase tracking-wide text-slate-500"><span aria-hidden>{k.icon}</span> {k.label} · {timeAgo(r.created_at)}</span>
                  <span className={`block ${r.read_at ? 'font-medium' : 'font-semibold'}`}>{r.title}</span>
                  {r.body && <span className="block text-sm text-slate-700">{r.body}</span>}
                </button>
                {!r.read_at && <button disabled={pending} onClick={() => start(async () => { const x = await markRead(slug, r.id); if (x.error) setErr(x.error); else changed() })}
                  className="shrink-0 rounded border border-slate-300 px-2 py-1 text-xs hover:bg-white disabled:opacity-50">Mark read</button>}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
