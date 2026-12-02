import Link from 'next/link'
import { getWorkspace } from '@/lib/workspace'
import { CATEGORY_LABEL, type Position } from '@/lib/roster'
import type { Access } from '@/lib/services'
import { PositionForms, ArchiveButton } from './forms'

/** The church's list of things a person can do in a service (Lead vocal, Keys, Sound engineer ...). Everyone can read it; managers edit it. */
export default async function PositionsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const [pos, acc] = await Promise.all([
    supabase.from('positions').select('id,name,category,archived_at').eq('organisation_id', ws.organisation_id).is('archived_at', null).order('name'),
    supabase.rpc('my_service_access', { p_org: ws.organisation_id }),
  ])
  const can = ((acc.data ?? []) as Access[])[0]?.can_manage_positions
  const list = (pos.data ?? []) as Position[]
  const groups = Object.keys(CATEGORY_LABEL).map((c) => [c, list.filter((p) => p.category === c)] as const).filter(([, v]) => v.length)
  return (
    <div className="space-y-4">
      <div><Link href={`/w/${slug}/services`} className="text-sm text-indigo-700">&larr; Services</Link><h1 className="text-xl font-semibold">Positions</h1>
        <p className="text-sm text-slate-600">What people do in a service. You pick from this list when you build a roster.</p></div>
      {can && <PositionForms slug={slug} empty={list.length === 0} />}
      {!list.length && <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">No positions yet.{can ? ' Load the standard list above, or add your own.' : ''}</p>}
      {groups.map(([c, items]) => (
        <section key={c} className="space-y-1 rounded-xl bg-white p-4 shadow">
          <h2 className="font-semibold">{CATEGORY_LABEL[c]}</h2>
          <ul className="divide-y divide-slate-100 text-sm">{items.map((p) => <li key={p.id} className="flex items-center justify-between py-2"><span>{p.name}</span>{can && <ArchiveButton slug={slug} id={p.id} />}</li>)}</ul>
        </section>
      ))}
    </div>
  )
}
