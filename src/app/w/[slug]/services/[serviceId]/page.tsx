import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getWorkspace } from '@/lib/workspace'
import { fmtWhen, toLocalInput } from '@/lib/tz'
import { loadWorking, statusBadge, totalMinutes, type Access, type Plan, type RevisionRow, type ServiceRow } from '@/lib/services'
import { PlanView } from '../plan-view'
import { AddItemForms, HeaderForm, ItemEditor, PublishPanel } from '../editor'

export default async function ServicePage({ params }: { params: Promise<{ slug: string; serviceId: string }> }) {
  const { slug, serviceId } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [svcRes, accRes] = await Promise.all([
    supabase.from('services').select('id,title,description,starts_at,ends_at,timezone,status,last_published_revision,has_unpublished_changes,cancel_reason,campus_id').eq('id', serviceId).maybeSingle(),
    supabase.rpc('my_service_access', { p_org: org }),
  ])
  const access = ((accRes.data ?? []) as Access[])[0] ?? { can_view: false, can_view_drafts: false, can_create: false, can_edit: false, can_publish: false, can_delete: false }
  const svc = svcRes.data as ServiceRow | null

  // ---- planners: the working copy
  if (svc) {
    const { data: revData } = await supabase.from('service_revisions').select('id,service_id,revision_number,kind,summary,is_material,change_summary,title,starts_at,created_at').eq('service_id', serviceId).order('revision_number', { ascending: false })
    const revisions = (revData ?? []) as RevisionRow[]
    const w = await loadWorking(supabase, org, serviceId)
    const songByItem = new Map(w.songs.map((s) => [s.programme_item_id, s]))
    const libTitle = new Map(w.library.map((s) => [s.id, s.title]))
    const names = new Map(w.people.map((p) => [p.id, p.display_name]))
    const canEdit = access.can_edit && (svc.status === 'draft' || svc.status === 'published')
    const hours = Math.round(((new Date(svc.ends_at).getTime() - new Date(svc.starts_at).getTime()) / 3600000) * 100) / 100
    const badges = statusBadge(svc)
    const mins = totalMinutes(w.items)
    return (
      <div className="space-y-4">
        <div>
          <Link href={`/w/${slug}/services`} className="text-sm text-indigo-700">&larr; All services</Link>
          <h1 className="text-xl font-semibold">{svc.title}{badges.map((b) => <span key={b.text} className={`ml-2 rounded px-2 py-0.5 text-xs font-normal ${b.cls}`}>{b.text}</span>)}</h1>
          <p className="text-sm text-slate-600">{fmtWhen(svc.starts_at, svc.timezone)} · {hours} h{mins > 0 ? ` · planned items about ${mins} min` : ''}</p>
          <p className="mt-1 text-sm"><Link href={`/w/${slug}/services/${serviceId}/print`} className="text-indigo-700 underline">Printable plan</Link></p>
        </div>

        <PublishPanel slug={slug} id={serviceId} status={svc.status} revision={svc.last_published_revision} pending={svc.has_unpublished_changes} canPublish={access.can_publish} canDelete={access.can_delete} reason={svc.cancel_reason} />

        {canEdit && <HeaderForm slug={slug} id={serviceId} title={svc.title} description={svc.description ?? ''} startsLocal={toLocalInput(svc.starts_at, svc.timezone)} hours={hours} />}
        {!canEdit && !access.can_edit && <p className="text-sm text-slate-600">You can read this working copy. Only people who may edit services can change it.</p>}

        <section aria-labelledby="h-set" className="space-y-2">
          <h2 id="h-set" className="font-semibold">Programme and setlist ({w.items.length})</h2>
          {!w.items.length && <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">Nothing in the programme yet.</p>}
          <ol className="space-y-2">
            {w.items.map((it, i) => {
              const song = songByItem.get(it.id)
              return <ItemEditor key={it.id} slug={slug} id={serviceId} item={it} song={song} sections={song ? w.sections.filter((s) => s.service_song_id === song.id) : []}
                songTitle={song ? libTitle.get(song.song_id) : undefined} leaderName={it.leader_membership_id ? names.get(it.leader_membership_id) : undefined}
                people={w.people} canEdit={canEdit} index={i} count={w.items.length} />
            })}
          </ol>
        </section>

        {canEdit && <AddItemForms slug={slug} id={serviceId} library={w.library} />}

        <section aria-labelledby="h-rev" className="space-y-2 rounded-xl bg-white p-4 shadow">
          <h2 id="h-rev" className="font-semibold">Published revisions</h2>
          {!revisions.length && <p className="text-sm text-slate-600">Not published yet.</p>}
          <ul className="divide-y divide-slate-100 text-sm">
            {revisions.map((r) => (
              <li key={r.id} className="py-2">
                <span className="font-medium">Revision {r.revision_number}</span> <span className="text-slate-500">· {r.kind} · {fmtWhen(r.created_at, svc.timezone)}</span>
                {r.is_material && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">significant</span>}
                {r.summary && <p className="text-slate-700">{r.summary}</p>}
                {r.change_summary.length > 0 && <ul className="ml-4 list-disc text-slate-600">{r.change_summary.map((c, i) => <li key={i}>{c}</li>)}</ul>}
              </li>
            ))}
          </ul>
        </section>
      </div>
    )
  }

  // ---- everyone else: the latest published revision
  const { data } = await supabase.from('service_revisions').select('id,service_id,revision_number,kind,summary,is_material,change_summary,title,starts_at,created_at,snapshot').eq('service_id', serviceId).order('revision_number', { ascending: false }).limit(1)
  const rev = ((data ?? []) as (RevisionRow & { snapshot: Plan })[])[0]
  if (!rev) notFound()
  const plan = rev.snapshot
  return (
    <div className="space-y-4">
      <div>
        <Link href={`/w/${slug}/services`} className="text-sm text-indigo-700">&larr; All services</Link>
        <p className="mt-1 text-sm"><Link href={`/w/${slug}/services/${serviceId}/print`} className="text-indigo-700 underline">Printable plan</Link></p>
      </div>
      {rev.kind === 'cancelled' && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900"><strong>This service is cancelled.</strong>{rev.summary ? ` ${rev.summary}` : ''}</p>}
      {rev.kind === 'amended' && rev.is_material && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="font-medium">Updated ({fmtWhen(rev.created_at, plan.timezone)})</p>
          {rev.summary && <p>{rev.summary}</p>}
          {rev.change_summary.length > 0 && <ul className="ml-4 list-disc">{rev.change_summary.map((c, i) => <li key={i}>{c}</li>)}</ul>}
        </div>
      )}
      <PlanView plan={plan} />
    </div>
  )
}
