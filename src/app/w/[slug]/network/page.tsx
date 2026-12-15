import { getWorkspace } from '@/lib/workspace'
import { CHURCH_FEATURES } from '@/lib/features'
import { notFound } from 'next/navigation'
import { span, type BranchInvite, type NetCell, type NetInfo, type NetRow } from '@/lib/network'
import { AutoRefresh } from '@/components/auto-refresh'
import { CellMap, type MapCell } from '../cells/cell-map'
import { CreateNetworkForm, InviteBranchForm, JoinNetworkForm, LeaveNetworkButton, RemoveBranchButton, RevokeButton } from './network-forms'

const card = 'rounded-xl bg-white p-4 shadow'

/** A church's light. Green and pulsing = a leader has marked a service or event live right now; grey = not live. */
function Light({ on }: { on: boolean }) {
  return (
    <span className="relative inline-flex h-3 w-3 shrink-0" aria-hidden="true">
      {on && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />}
      <span className={`relative inline-flex h-3 w-3 rounded-full ${on ? 'bg-green-600' : 'bg-slate-300'}`} />
    </span>
  )
}

export default async function NetworkPage({ params }: { params: Promise<{ slug: string }> }) {
  if (!CHURCH_FEATURES) notFound()
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const net = ((await supabase.rpc('my_network', { p_org: org })).data as NetInfo[] | null)?.[0]
  if (!net) return <p className={card}>Could not load the network.</p>

  // ---- not in a network
  if (!net.my_role) {
    return (
      <section className="space-y-4">
        <h1 className="text-xl font-semibold">Network</h1>
        <p className="text-sm text-slate-600">A ministry network links several churches under one head office, for example a headquarters and its branches. This church is not part of one.</p>
        {net.can_manage
          ? <><CreateNetworkForm slug={slug} churchName={ws.name} /><JoinNetworkForm slug={slug} /></>
          : <p className={`${card} text-sm text-slate-600`}>Only the church Owner can create or join a network.</p>}
      </section>
    )
  }

  // ---- a branch
  if (net.my_role === 'branch') {
    return (
      <section className="space-y-4">
        <h1 className="text-xl font-semibold">Network</h1>
        <div className={`${card} space-y-2`}>
          <p>{ws.name} is a branch of <strong>{net.group_name}</strong>. Head office: <strong>{net.hq_name}</strong>.</p>
          <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
            <p className="font-medium">The head office can see:</p>
            <ul className="ml-5 list-disc"><li>This church&apos;s name and number of active members</li><li>Home cells: names, areas, status, approximate location, headcount, last meeting</li><li>Whether this church is live</li></ul>
            <p className="mt-2 font-medium">It cannot see member names or contact details, messages, files, songs or any other data in this church.</p>
          </div>
          {net.can_manage ? <LeaveNetworkButton slug={slug} headOffice={false} /> : <p className="text-xs text-slate-500">Only the church Owner can leave the network.</p>}
        </div>
      </section>
    )
  }

  // ---- the head office
  const [ov, cellsRes, invRes] = await Promise.all([
    net.can_view ? supabase.rpc('network_overview', { p_org: org }) : Promise.resolve({ data: [] as NetRow[] }),
    net.can_view ? supabase.rpc('network_cells', { p_org: org }) : Promise.resolve({ data: [] as NetCell[] }),
    net.can_manage ? supabase.from('branch_invitations').select('id,label,status,expires_at,accepted_organisation_id,created_at').eq('organisation_id', org).eq('status', 'pending').order('created_at', { ascending: false }) : Promise.resolve({ data: [] }),
  ])
  const rows = (ov.data ?? []) as NetRow[]
  const cells = ((cellsRes.data ?? []) as NetCell[]).map((c): MapCell => ({ name: c.name, area: c.area, status: c.status, approx_lat: c.approx_lat === null ? null : Number(c.approx_lat),
    approx_lng: c.approx_lng === null ? null : Number(c.approx_lng), member_count: c.member_count, last_met_on: c.last_met_on, needs_attention: c.needs_attention, church: c.church_name }))
  const pending = ((invRes.data ?? []) as BranchInvite[]).filter((i) => new Date(i.expires_at) > new Date())
  const online = rows.filter((r) => r.is_live).length
  const totalMembers = rows.reduce((n, r) => n + r.members, 0)
  const totalActive = rows.reduce((n, r) => n + r.cells_active, 0), totalAttention = rows.reduce((n, r) => n + r.cells_needing_attention, 0)

  return (
    <div className="space-y-5">
      <AutoRefresh seconds={30} />
      <div>
        <h1 className="text-xl font-semibold">{net.group_name}</h1>
        <p className="text-sm text-slate-600">Head office: {ws.name} · {net.branch_count} {net.branch_count === 1 ? 'branch' : 'branches'}. Updates every 30 seconds.</p>
      </div>

      {net.can_view && (
        <>
          <section aria-label="Network summary" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className={card}><p className="flex items-center gap-2 text-3xl font-bold text-green-700"><Light on={online > 0} />{online}<span className="text-lg font-normal text-slate-500">/ {rows.length}</span></p><p className="text-sm text-slate-600">churches live now</p></div>
            <div className={card}><p className="text-3xl font-bold">{totalMembers}</p><p className="text-sm text-slate-600">members across the network</p></div>
            <div className={card}><p className="text-3xl font-bold text-indigo-700">{totalActive}</p><p className="text-sm text-slate-600">active home cells</p></div>
            <div className={card}><p className={`text-3xl font-bold ${totalAttention ? 'text-amber-600' : ''}`}>{totalAttention}</p><p className="text-sm text-slate-600">cells needing attention</p></div>
          </section>

          <section aria-labelledby="h-churches" className="space-y-2">
            <h2 id="h-churches" className="font-semibold">Churches</h2>
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={r.organisation_id} className={`${card} flex flex-wrap items-center justify-between gap-3`}>
                  <div className="flex items-start gap-3">
                    <span className="mt-1.5"><Light on={r.is_live} /></span>
                    <div>
                      <p className="font-medium">{r.church_name}{r.is_headquarters && <span className="ml-2 rounded bg-indigo-50 px-2 py-0.5 text-xs font-normal text-indigo-800">head office</span>}
                        {r.church_status !== 'active' && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs font-normal text-amber-800">{r.church_status}</span>}</p>
                      <p className={`text-sm ${r.is_live ? 'font-medium text-green-700' : 'text-slate-500'}`}>
                        {r.is_live ? `Online${r.live_title ? ` · ${r.live_title}` : ''}${r.live_since ? ` · live for ${span(r.live_since)}` : ''}` : r.last_live_at ? `Offline · last live ${span(r.last_live_at)} ago` : 'Offline'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-slate-700">
                    <span><strong>{r.members}</strong> {r.members === 1 ? 'member' : 'members'}</span>
                    <span><strong>{r.cells_active}</strong> active {r.cells_active === 1 ? 'cell' : 'cells'}{r.cells_needing_attention > 0 && <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">{r.cells_needing_attention} need attention</span>}</span>
                    {net.can_manage && !r.is_headquarters && <RemoveBranchButton slug={slug} branchId={r.organisation_id} name={r.church_name} />}
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="h-nmap" className={`${card} space-y-2`}>
            <h2 id="h-nmap" className="font-semibold">Home cells across the network</h2>
            <CellMap cells={cells} />
          </section>

          <section aria-labelledby="h-nlist" className="space-y-2">
            <h2 id="h-nlist" className="font-semibold">All open cells ({cells.length})</h2>
            {!cells.length && <p className={`${card} text-sm text-slate-600`}>No home cells yet.</p>}
            <ul className="space-y-1">
              {cells.map((c, i) => (
                <li key={i} className={`${card} py-2 text-sm`}>
                  <span className="font-medium">{c.name}</span> <span className="text-slate-500">· {c.church}{c.area ? ` · ${c.area}` : ''}</span>
                  <span className={`ml-2 rounded px-2 py-0.5 text-xs ${c.status === 'active' ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-slate-600'}`}>{c.status}</span>
                  {c.needs_attention && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">needs attention</span>}
                  <span className="block text-slate-600">{c.member_count} {c.member_count === 1 ? 'member' : 'members'} · {c.last_met_on ? `last met ${c.last_met_on}` : 'no meeting reported yet'}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {net.can_manage && (
        <section aria-labelledby="h-manage" className="space-y-3">
          <h2 id="h-manage" className="font-semibold">Manage the network</h2>
          <InviteBranchForm slug={slug} />
          {pending.length > 0 && (
            <div className={`${card} space-y-1`}>
              <h3 className="text-sm font-medium">Unused codes</h3>
              <ul className="divide-y divide-slate-100 text-sm">
                {pending.map((i) => <li key={i.id} className="flex items-center justify-between py-2"><span>{i.label} <span className="text-slate-500">· expires in {span(new Date().toISOString(), new Date(i.expires_at))}</span></span><RevokeButton slug={slug} id={i.id} /></li>)}
              </ul>
            </div>
          )}
          {net.branch_count === 0 && <LeaveNetworkButton slug={slug} headOffice />}
        </section>
      )}
    </div>
  )
}
