import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getMyMembership, getWorkspace } from '@/lib/workspace'
import { meetingLabel, ROLE_LABEL, type Access } from '@/lib/cells'
import { AddMemberForm, EditCellForm, ReportForm, RosterRow, type CellInfo } from './cell-forms'

type Cell = CellInfo & { parent_cell_id: string | null; approx_lat: number | null; created_at: string }
type Row = { id: string; membership_id: string; role: string }
type Meeting = { id: string; met_on: string; attendance: number; visitors: number; notes: string | null }

export default async function CellPage({ params }: { params: Promise<{ slug: string; cellId: string }> }) {
  const { slug, cellId } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [cellRes, rosterRes, meetingsRes, accRes, me, peopleRes, numbersRes] = await Promise.all([
    supabase.from('home_cells').select('id,name,area,status,meeting_day,meeting_time,notes,parent_cell_id,approx_lat,created_at').eq('id', cellId).maybeSingle(),
    supabase.from('home_cell_members').select('id,membership_id,role').eq('cell_id', cellId).eq('status', 'active'),
    supabase.from('home_cell_meetings').select('id,met_on,attendance,visitors,notes').eq('cell_id', cellId).order('met_on', { ascending: false }).limit(30),
    supabase.rpc('my_cell_access', { p_org: org }),
    getMyMembership(supabase, org),
    supabase.from('memberships').select('id,display_name').eq('organisation_id', org).eq('status', 'active').order('display_name'),
    supabase.from('member_numbers').select('membership_id,oracle_number').eq('organisation_id', org),
  ])
  const cell = cellRes.data as Cell | null
  if (!cell) notFound()
  const access = (accRes.data as Access[] | null)?.[0] ?? { can_view: false, can_manage: false, my_cell_id: null }
  const roster = (rosterRes.data ?? []) as Row[]
  const names = new Map(((peopleRes.data ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]))
  const oracle = new Map(((numbersRes.data ?? []) as { membership_id: string; oracle_number: string }[]).map((n) => [n.membership_id, n.oracle_number]))
  const myRow = roster.find((r) => r.membership_id === me?.id)
  const canLead = access.can_manage || (!!myRow && (myRow.role === 'leader' || myRow.role === 'assistant'))
  const inCell = new Set(roster.map((r) => r.membership_id))
  const candidates = ((peopleRes.data ?? []) as { id: string; display_name: string }[]).filter((p) => !inCell.has(p.id)).map((p) => ({ id: p.id, name: p.display_name }))
  const meetings = (meetingsRes.data ?? []) as Meeting[]
  const today = new Date().toISOString().slice(0, 10)
  const order = ['leader', 'assistant', 'host', 'member']
  const sorted = [...roster].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role) || (names.get(a.membership_id) ?? '').localeCompare(names.get(b.membership_id) ?? ''))

  return (
    <div className="space-y-4">
      <div>
        {access.can_view ? <Link href={`/w/${slug}/cells`} className="text-sm text-indigo-700">&larr; All home cells</Link> : <Link href={`/w/${slug}`} className="text-sm text-indigo-700">&larr; Home</Link>}
        <h1 className="text-xl font-semibold">{cell.name}
          <span className={`ml-2 rounded px-2 py-0.5 text-xs font-normal ${cell.status === 'active' ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-slate-600'}`}>{cell.status}</span></h1>
        <p className="text-sm text-slate-600">{cell.area ? `${cell.area} · ` : ''}{meetingLabel(cell.meeting_day, cell.meeting_time)}</p>
        {cell.notes && <p className="mt-1 text-sm text-slate-700">{cell.notes}</p>}
      </div>

      {canLead && <EditCellForm slug={slug} cell={cell} />}

      <section aria-labelledby="h-roster" className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h2 id="h-roster" className="font-semibold">People ({roster.length})</h2>
        {!roster.length && <p className="text-sm text-slate-600">Nobody has been added yet.</p>}
        <ul className="divide-y divide-slate-100">
          {sorted.map((r) => (
            <RosterRow key={r.id} slug={slug} cellId={cellId} rowId={r.id} name={names.get(r.membership_id) ?? 'Member'} role={r.role} oracle={oracle.get(r.membership_id)}
              canManage={access.can_manage} canLead={canLead} isMe={r.membership_id === me?.id} />
          ))}
        </ul>
        {!access.can_manage && roster.some((r) => r.role !== 'member') && <p className="text-xs text-slate-500">{Object.values(ROLE_LABEL).slice(0, 3).join(', ')} are shown beside names.</p>}
        {canLead && cell.status !== 'closed' && <AddMemberForm slug={slug} cellId={cellId} people={candidates} canManage={access.can_manage} />}
      </section>

      <section aria-labelledby="h-reports" className="space-y-3 rounded-xl bg-white p-4 shadow">
        <h2 id="h-reports" className="font-semibold">Meeting reports</h2>
        {canLead && cell.status !== 'closed' && <ReportForm slug={slug} cellId={cellId} today={today} />}
        {!meetings.length && <p className="text-sm text-slate-600">No reports yet. A cell that does not report for 30 days is flagged to the pastor.</p>}
        <ul className="divide-y divide-slate-100">
          {meetings.map((m) => (
            <li key={m.id} className="py-2 text-sm">
              <span className="font-medium">{m.met_on}</span>
              <span className="ml-2 text-slate-600">{m.attendance} came{m.visitors ? `, ${m.visitors} ${m.visitors === 1 ? 'visitor' : 'visitors'}` : ''}</span>
              {m.notes && <p className="mt-0.5 text-slate-700">{m.notes}</p>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
