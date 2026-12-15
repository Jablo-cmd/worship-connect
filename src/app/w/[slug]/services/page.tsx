import Link from 'next/link'
import { PageHero } from '@/components/page-hero'
import { MusicArt } from '@/components/art'
import { getWorkspace } from '@/lib/workspace'
import { fmtWhen } from '@/lib/tz'
import { statusBadge, type Access, type RevisionRow, type ServiceRow } from '@/lib/services'
import { NewServiceForm } from './new-service-form'
import { MusicTabs } from '@/components/music-tabs'

/** Services. Planners (services.view_drafts) see the working copies with their status; everyone else sees what has been published. */
export default async function ServicesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [accRes, tzRes] = await Promise.all([supabase.rpc('my_service_access', { p_org: org }), supabase.from('organisations').select('timezone').eq('id', org).single()])
  const access = ((accRes.data ?? []) as Access[])[0] ?? { can_view: false, can_view_drafts: false, can_create: false, can_edit: false, can_publish: false, can_delete: false, can_assign: false, can_manage_positions: false }
  const tz = (tzRes.data as { timezone: string } | null)?.timezone ?? 'UTC'
  const now = new Date()

  type Row = { id: string; title: string; starts_at: string; badges: { text: string; cls: string }[]; note?: string }
  let rows: Row[] = []
  if (access.can_view_drafts) {
    const { data } = await supabase.from('services').select('id,title,description,starts_at,ends_at,timezone,status,last_published_revision,has_unpublished_changes,cancel_reason,campus_id').eq('organisation_id', org).order('starts_at')
    rows = ((data ?? []) as ServiceRow[]).map((s) => ({ id: s.id, title: s.title, starts_at: s.starts_at, badges: statusBadge(s), note: s.cancel_reason ?? undefined }))
  } else {
    const { data } = await supabase.from('service_revisions').select('service_id,revision_number,kind,summary,is_material,change_summary,title,starts_at,created_at').eq('organisation_id', org).order('starts_at')
    rows = ((data ?? []) as RevisionRow[]).map((r) => ({
      id: r.service_id, title: r.title, starts_at: r.starts_at,
      badges: r.kind === 'cancelled' ? [{ text: 'Cancelled', cls: 'bg-red-100 text-red-800' }] : r.kind === 'amended' && r.is_material ? [{ text: `Updated (revision ${r.revision_number})`, cls: 'bg-amber-100 text-amber-800' }] : [],
      note: r.kind === 'cancelled' ? r.summary ?? undefined : undefined,
    }))
  }
  const upcoming = rows.filter((r) => new Date(r.starts_at) >= new Date(now.getTime() - 3 * 3600000))
  const past = rows.filter((r) => !upcoming.includes(r)).reverse()
  const recent = access.can_create && access.can_view_drafts ? [...rows].reverse().slice(0, 15).map((r) => ({ id: r.id, title: r.title, when: fmtWhen(r.starts_at, tz) })) : []

  const list = (xs: Row[]) => (
    <ul className="space-y-2">
      {xs.map((r) => (
        <li key={r.id}>
          <Link href={`/w/${slug}/services/${r.id}`} className="block rounded-xl bg-white p-3 shadow hover:bg-slate-50">
            <span className="font-medium text-indigo-700">{r.title}</span>
            <span className="ml-2 text-sm text-slate-600">{fmtWhen(r.starts_at, tz)}</span>
            {r.badges.map((b) => <span key={b.text} className={`ml-2 rounded px-2 py-0.5 text-xs ${b.cls}`}>{b.text}</span>)}
            {r.note && <span className="mt-1 block text-sm text-slate-600">{r.note}</span>}
          </Link>
        </li>
      ))}
    </ul>
  )

  return (
    <div className="space-y-4">
      <PageHero tone="violet" icon="book" title="Services" art={<MusicArt className="w-full drop-shadow-2xl" />} text="Plan each service: who serves, which songs, and in what order." />
      {access.can_create && <NewServiceForm slug={slug} recent={recent} />}
      <section aria-labelledby="h-up" className="space-y-2">
        <h2 id="h-up" className="font-semibold">Coming up</h2>
        {upcoming.length ? list(upcoming) : <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">{access.can_view_drafts ? 'No services planned yet. Press “Plan a new service” above.' : 'No services have been published yet.'}</p>}
      </section>
      {past.length > 0 && (
        <section aria-labelledby="h-past" className="space-y-2">
          <h2 id="h-past" className="font-semibold text-slate-600">Past</h2>
          {list(past.slice(0, 30))}
        </section>
      )}
    </div>
  )
}
