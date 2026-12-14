'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/browser'
import { PING_REPLIES, timeAgo, type PingRow } from '@/lib/spaces'

type Item = PingRow & { from_name: string; space_name: string | null }

/** Shows pings addressed to me, on every page, until I answer. Realtime says "a ping arrived"; the list itself is always read from the
 *  database (row-level security: I only ever see pings sent to or by me). A 15-second poll covers a dropped connection. */
export function PingListener({ slug, org, me }: { slug: string; org: string; me: string }) {
  const supabase = useMemo(() => createClient(), [])
  const [items, setItems] = useState<Item[]>([])
  const seen = useRef(new Set<string>())
  const first = useRef(true)

  const alert = useCallback((urgent: boolean) => {
    try { navigator.vibrate?.(urgent ? [300, 120, 300, 120, 300] : [150]) } catch { /* not supported */ }
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const ctx = new Ctx(), o = ctx.createOscillator(), g = ctx.createGain()
      o.type = 'square'; o.frequency.value = urgent ? 880 : 660; g.gain.value = 0.08; o.connect(g); g.connect(ctx.destination)
      o.start(); o.stop(ctx.currentTime + (urgent ? 0.5 : 0.2)); setTimeout(() => ctx.close(), 800)
    } catch { /* browsers block sound until the person has touched the page */ }
  }, [])

  const load = useCallback(async () => {
    const since = new Date(Date.now() - 6 * 3600000).toISOString()
    const { data } = await supabase.from('pings').select('id,space_id,from_membership_id,to_membership_id,message,urgent,status,response,created_at,acknowledged_at')
      .eq('to_membership_id', me).eq('status', 'sent').gt('created_at', since).order('created_at', { ascending: false }).limit(10)
    const rows = (data ?? []) as PingRow[]
    const ids = [...new Set(rows.map((r) => r.from_membership_id))]
    const sp = [...new Set(rows.map((r) => r.space_id).filter((x): x is string => !!x))]
    const [m, s] = await Promise.all([
      ids.length ? supabase.from('memberships').select('id,display_name').in('id', ids) : Promise.resolve({ data: [] }),
      sp.length ? supabase.from('spaces').select('id,name').in('id', sp) : Promise.resolve({ data: [] }),
    ])
    const nm = new Map(((m.data ?? []) as { id: string; display_name: string }[]).map((x) => [x.id, x.display_name]))
    const sn = new Map(((s.data ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name]))
    const next = rows.map((r) => ({ ...r, from_name: nm.get(r.from_membership_id) ?? 'Someone', space_name: r.space_id ? sn.get(r.space_id) ?? null : null }))
    const fresh = next.filter((r) => !seen.current.has(r.id))
    next.forEach((r) => seen.current.add(r.id))
    if (fresh.length && !first.current) alert(fresh.some((r) => r.urgent))
    first.current = false
    setItems(next)
  }, [supabase, me, alert])

  useEffect(() => {
    const first0 = setTimeout(load, 0)
    let ch: ReturnType<typeof supabase.channel> | undefined
    let dead = false
    ;(async () => {
      await supabase.realtime.setAuth()
      if (dead) return
      ch = supabase.channel(`org:${org}:me:${me}`, { config: { private: true } })
        .on('broadcast', { event: 'ping' }, () => load())
        .on('broadcast', { event: 'ping_answer' }, () => window.dispatchEvent(new Event('wc:ping-answer')))
        .subscribe()
    })()
    const poll = setInterval(load, 15000)
    return () => { dead = true; clearTimeout(first0); clearInterval(poll); if (ch) supabase.removeChannel(ch) }
  }, [supabase, org, me, load])

  async function answer(id: string, response: string) {
    setItems((x) => x.filter((i) => i.id !== id))
    await supabase.rpc('answer_ping', { p_ping: id, p_response: response })
  }

  if (!items.length) return null
  return (
    <div className="fixed inset-x-0 top-0 z-50 mx-auto max-w-xl space-y-2 p-3" role="alertdialog" aria-live="assertive" aria-label="Incoming pings">
      {items.map((p) => (
        <div key={p.id} className={`rounded-xl border-2 p-4 shadow-2xl ${p.urgent ? 'animate-pulse border-red-600 bg-red-50' : 'border-indigo-500 bg-white'}`}>
          <p className="text-xs font-semibold uppercase tracking-wide text-red-700">{p.urgent ? 'Urgent ping' : 'Ping'}{p.space_name && <span className="ml-2 font-normal normal-case text-slate-600">in {p.space_name}</span>}</p>
          <p className="mt-1 text-lg font-bold">{p.from_name}</p>
          <p className="text-base">{p.message ?? 'Needs you now.'}</p>
          <p className="text-xs text-slate-500">{timeAgo(p.created_at)}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {PING_REPLIES.map((r) => <button key={r.key} onClick={() => answer(p.id, r.key)} className={`rounded px-4 py-2 text-sm font-semibold ${r.cls}`}>{r.label}</button>)}
            {p.space_id && <Link href={`/w/${slug}/spaces/${p.space_id}`} className="rounded border border-slate-400 px-4 py-2 text-sm">Open space</Link>}
          </div>
        </div>
      ))}
    </div>
  )
}
