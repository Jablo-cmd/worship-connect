import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getDisplayNumbers, getMyMembership, getWorkspace } from '@/lib/workspace'
import { fmtWhen, toLocalInput } from '@/lib/tz'
import { loadWorking, statusBadge, totalMinutes, type Access, type Plan, type RevisionRow, type ServiceRow } from '@/lib/services'
import { PlanView } from '../plan-view'
import { LyricsView } from '@/components/lyrics-view'
import type { LyricRow } from '@/lib/rights'
import { AddItemForms, HeaderForm, ItemEditor, PublishPanel } from '../editor'
import { AddSlotForm, InviteBar, ReplyButtons, SlotRow } from '../roster'
import { STATUS, type Assignment, type Position, type RosterRow } from '@/lib/roster'

async function loadRoster(supabase: Awaited<ReturnType<typeof getWorkspace>>['supabase'], org: string, serviceId: string) {
  const [pos, asg, teams, people, priv] = await Promise.all([
    supabase.from('positions').select('id,name,category,archived_at').eq('organisation_id', org).order('name'),
    supabase.from('service_assignments').select('id,service_id,position_id,slot_number,team_id,membership_id,vocal_part,call_time,instructions,response_status,invited_at,responded_at,responded_by_membership_id,conflict_acknowledged_at').eq('service_id', serviceId),
    supabase.from('teams').select('id,name').eq('organisation_id', org).is('archived_at', null).order('name'),
    supabase.from('memberships').select('id,display_name').eq('organisation_id', org).eq('status', 'active').order('display_name'),
    supabase.from('service_assignment_private').select('assignment_id,decline_reason'),
  ])
  return {
    positions: (pos.data ?? []) as Position[], assignments: (asg.data ?? []) as Assignment[], teams: (teams.data ?? []) as { id: string; name: string }[],
    people: (people.data ?? []) as { id: string; display_name: string }[], reasons: new Map(((priv.data ?? []) as { assignment_id: string; decline_reason: string | null }[]).map((r) => [r.assignment_id, r.decline_reason ?? ''])),
  }
}

export default async function ServicePage({ params }: { params: Promise<{ slug: string; serviceId: string }> }) {
  const { slug, serviceId } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [svcRes, accRes] = await Promise.all([
    supabase.from('services').select('id,title,description,starts_at,ends_at,timezone,status,last_published_revision,has_unpublished_changes,cancel_reason,campus_id').eq('id', serviceId).maybeSingle(),
    supabase.rpc('my_service_access', { p_org: org }),
  ])
  const access = ((accRes.data ?? []) as Access[])[0] ?? { can_view: false, can_view_drafts: false, can_create: false, can_edit: false, can_publish: false, can_delete: false, can_assign: false, can_manage_positions: false }
  const svc = svcRes.data as ServiceRow | null

  // ---- planners: the working copy
  if (svc) {
    const { data: revData } = await supabase.from('service_revisions').select('id,service_id,revision_number,kind,summary,is_material,change_summary,title,starts_at,created_at').eq('service_id', serviceId).order('revision_number', { ascending: false })
    const revisions = (revData ?? []) as RevisionRow[]
    const w = await loadWorking(supabase, org, serviceId)
    const roster = await loadRoster(supabase, org, serviceId)
    const [musRes, numbers] = await Promise.all([supabase.from('service_song_musicians').select('id,service_song_id,membership_id,position_id').eq('service_id', serviceId), getDisplayNumbers(supabase, org)])
    const posNames = new Map(roster.positions.map((p) => [p.id, p.name]))
    const musicOf = (songId: string) => ((musRes.data ?? []) as { id: string; service_song_id: string; membership_id: string; position_id: string }[]).filter((m) => m.service_song_id === songId)
      .map((m) => ({ id: m.id, membership_id: m.membership_id, position_id: m.position_id, name: roster.people.find((p) => p.id === m.membership_id)?.display_name ?? 'Member', number: numbers.get(m.membership_id)?.display_number, instrument: posNames.get(m.position_id) ?? 'Instrument' }))
    const lyricRows = ((await supabase.rpc('service_lyrics', { p_service: serviceId })).data ?? []) as LyricRow[]
    const linkedReh = ((await supabase.from('rehearsals').select('id,title,starts_at,timezone,status').eq('service_id', serviceId).order('starts_at')).data ?? []) as { id: string; title: string; starts_at: string; timezone: string; status: string }[]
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
          <p className="mt-1 text-sm"><Link href={`/w/${slug}/services/${serviceId}/print`} className="text-indigo-700 underline">Printable plan</Link>{' · '}<Link href={`/w/${slug}/services/${serviceId}/print?lyrics=1`} className="text-indigo-700 underline">Printable plan with lyrics</Link></p>
        </div>

        <PublishPanel slug={slug} id={serviceId} status={svc.status} revision={svc.last_published_revision} pending={svc.has_unpublished_changes} canPublish={access.can_publish} canDelete={access.can_delete} reason={svc.cancel_reason} />

        {canEdit && <HeaderForm slug={slug} id={serviceId} title={svc.title} description={svc.description ?? ''} startsLocal={toLocalInput(svc.starts_at, svc.timezone)} hours={hours} />}
        {!canEdit && !access.can_edit && <p className="text-sm text-slate-600">You can read this working copy. Only people who may edit services can change it.</p>}

        <section aria-labelledby="h-set" className="space-y-2">
          <h2 id="h-set" className="font-semibold">Order of the service ({w.items.length})</h2>
          {!w.items.length && <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">Nothing in the programme yet.</p>}
          <ol className="space-y-2">
            {w.items.map((it, i) => {
              const song = songByItem.get(it.id)
              return <ItemEditor key={it.id} slug={slug} id={serviceId} item={it} song={song} sections={song ? w.sections.filter((s) => s.service_song_id === song.id) : []}
                songTitle={song ? libTitle.get(song.song_id) : undefined} leaderName={it.leader_membership_id ? names.get(it.leader_membership_id) : undefined}
                people={w.people} canEdit={canEdit} index={i} count={w.items.length}
                musicians={song ? musicOf(song.id) : []} positions={roster.positions.filter((p) => !p.archived_at).map((p) => ({ id: p.id, name: p.name }))} />
            })}
          </ol>
        </section>

        {canEdit && <AddItemForms slug={slug} id={serviceId} library={w.library} />}

        {(() => {
          const filled = roster.assignments.filter((x) => x.membership_id), confirmed = filled.filter((x) => x.response_status === 'accepted' && x.invited_at)
          const waiting = filled.filter((x) => x.response_status === 'pending' && x.invited_at), declined = filled.filter((x) => x.response_status === 'declined')
          const unfilled = roster.assignments.length - filled.length, uninvited = filled.filter((x) => !x.invited_at).length
          const posName = new Map(roster.positions.map((p) => [p.id, p.name])), personName = new Map(roster.people.map((p) => [p.id, p.display_name])), teamName = new Map(roster.teams.map((t) => [t.id, t.name]))
          const ordered = [...roster.assignments].sort((x, y) => (posName.get(x.position_id) ?? '').localeCompare(posName.get(y.position_id) ?? '') || x.slot_number - y.slot_number)
          const locked = !(svc.status === 'draft' || svc.status === 'published')
          return (
            <section aria-labelledby="h-roster" className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="h-roster" className="font-semibold">Who is serving ({filled.length} of {roster.assignments.length} slots filled)</h2>
                <Link href={`/w/${slug}/services/positions`} className="text-sm text-indigo-700 underline">Positions</Link>
              </div>
              {roster.assignments.length > 0 && (
                <p className="text-sm text-slate-700">
                  <span className="text-green-800">{confirmed.length} confirmed</span> · <span className="text-amber-800">{waiting.length} awaiting reply</span> · <span className="text-red-800">{declined.length} declined</span> · <span className={unfilled ? 'font-medium text-red-700' : ''}>{unfilled} unfilled</span>
                </p>
              )}
              <InviteBar slug={slug} serviceId={serviceId} uninvited={uninvited} published={svc.status === 'published'} />
              {!roster.assignments.length && <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">No slots yet. Add the positions you need, then put people in them.{!roster.positions.length ? ' Load the standard positions first.' : ''}</p>}
              <ul className="space-y-2">
                {ordered.map((x) => <SlotRow key={x.id} slug={slug} serviceId={serviceId} a={x} position={posName.get(x.position_id) ?? 'Position'} person={x.membership_id ? personName.get(x.membership_id) : undefined}
                  people={roster.people} teamName={x.team_id ? teamName.get(x.team_id) : undefined} reason={roster.reasons.get(x.id) || undefined} canAssign={access.can_assign} locked={locked} />)}
              </ul>
              {access.can_assign && !locked && roster.positions.some((p) => !p.archived_at) && <AddSlotForm slug={slug} serviceId={serviceId} positions={roster.positions.filter((p) => !p.archived_at)} people={roster.people} teams={roster.teams} />}
            </section>
          )
        })()}

        {lyricRows.length > 0 && <details className="rounded-xl bg-white p-4 shadow"><summary className="cursor-pointer font-semibold">Lyrics for this plan ({new Set(lyricRows.map((l) => l.song_id)).size} {new Set(lyricRows.map((l) => l.song_id)).size === 1 ? 'song' : 'songs'})</summary><div className="mt-3"><LyricsView rows={lyricRows} heading="" /></div></details>}

        {linkedReh.length > 0 && (
          <section aria-labelledby="h-linked" className="space-y-1 rounded-xl bg-white p-4 shadow">
            <h2 id="h-linked" className="font-semibold">Rehearsals for this service</h2>
            <ul className="text-sm">{linkedReh.map((x) => <li key={x.id}><Link href={`/w/${slug}/rehearsals/${x.id}`} className="font-medium text-indigo-700">{x.title}</Link><span className="ml-2 text-slate-600">{fmtWhen(x.starts_at, x.timezone)}</span>{x.status === 'cancelled' && <span className="ml-2 rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">Cancelled</span>}</li>)}</ul>
          </section>
        )}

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
  const svc_published = rev.kind !== 'cancelled'
  return (
    <div className="space-y-4">
      <div>
        <Link href={`/w/${slug}/services`} className="text-sm text-indigo-700">&larr; All services</Link>
        <p className="mt-1 text-sm"><Link href={`/w/${slug}/services/${serviceId}/print`} className="text-indigo-700 underline">Printable plan</Link>{' · '}<Link href={`/w/${slug}/services/${serviceId}/print?lyrics=1`} className="text-indigo-700 underline">Printable plan with lyrics</Link></p>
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
      {await memberRoster()}
      {await memberLyrics()}
    </div>
  )

  async function memberLyrics() {
    const rows = ((await supabase.rpc('service_lyrics', { p_service: serviceId })).data ?? []) as LyricRow[]
    return rows.length ? <details className="rounded-xl bg-white p-4 shadow"><summary className="cursor-pointer font-semibold">Lyrics</summary><div className="mt-3"><LyricsView rows={rows} heading="" /></div></details> : null
  }

  async function memberRoster() {
    const me = await getMyMembership(supabase, org)
    const [r, rosterRes] = await Promise.all([loadRoster(supabase, org, serviceId), supabase.rpc('service_roster', { p_service: serviceId })])
    const mine = r.assignments.filter((x) => x.membership_id === me?.id)
    const managed = r.assignments.filter((x) => x.membership_id !== me?.id)     // visible only to people who may assign them (e.g. a team leader)
    const posName = new Map(r.positions.map((p) => [p.id, p.name])), personName = new Map(r.people.map((p) => [p.id, p.display_name])), teamName = new Map(r.teams.map((t) => [t.id, t.name]))
    const serving = (rosterRes.data ?? []) as RosterRow[]
    return (
      <>
        {mine.map((x) => (
          <section key={x.id} aria-label="Your request" className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
            <h2 className="font-semibold">You are asked to serve: {posName.get(x.position_id)}{x.vocal_part ? ` (${x.vocal_part})` : ''}</h2>
            <p className="text-sm">Status: <span className={`rounded px-2 py-0.5 text-xs ${STATUS[x.response_status].cls}`}>{STATUS[x.response_status].text}</span></p>
            {x.instructions && <p className="text-sm text-slate-700">{x.instructions}</p>}
            {svc_published && <ReplyButtons slug={slug} serviceId={serviceId} assignmentId={x.id} status={x.response_status} />}
          </section>
        ))}
        {managed.length > 0 && (
          <section aria-labelledby="h-team" className="space-y-2">
            <h2 id="h-team" className="font-semibold">Your team&apos;s slots</h2>
            <ul className="space-y-2">{managed.map((x) => <SlotRow key={x.id} slug={slug} serviceId={serviceId} a={x} position={posName.get(x.position_id) ?? 'Position'} person={x.membership_id ? personName.get(x.membership_id) : undefined}
              people={r.people} teamName={x.team_id ? teamName.get(x.team_id) : undefined} reason={r.reasons.get(x.id) || undefined} canAssign locked={false} />)}</ul>
            <InviteBar slug={slug} serviceId={serviceId} uninvited={managed.filter((x) => x.membership_id && !x.invited_at).length} published />
          </section>
        )}
        {serving.length > 0 && (
          <section aria-labelledby="h-serving" className="space-y-2 rounded-xl bg-white p-4 shadow">
            <h2 id="h-serving" className="font-semibold">Who is serving</h2>
            <ul className="divide-y divide-slate-100 text-sm">
              {serving.map((x, i) => <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-1.5"><span><span className="font-medium">{x.position_name}{x.slot_number > 1 ? ` ${x.slot_number}` : ''}</span>{x.vocal_part ? ` (${x.vocal_part})` : ''}: {x.person_name}</span>
                <span className={`rounded px-2 py-0.5 text-xs ${STATUS[x.response_status].cls}`}>{STATUS[x.response_status].text}</span></li>)}
            </ul>
          </section>
        )}
      </>
    )
  }
}
