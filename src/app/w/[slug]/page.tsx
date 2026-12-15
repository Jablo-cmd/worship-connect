import Link from 'next/link'
import { PageHero, HeroChip, IconTile, TINTS } from '@/components/page-hero'
import { WelcomeArt } from '@/components/art'
import { CHURCH_FEATURES } from '@/lib/features'
import { SPACE_LABEL, getMyMembership, getMyOracle, getWorkspace, isLeader } from '@/lib/workspace'
import { loadScopes } from '@/lib/scopes'
import { holdsOrgPerm } from '@/lib/can'
import { AnnouncementForm } from './spaces/forms'
import { MyAttendanceCard } from '@/components/attendance-bits'
import type { ScoreRow } from '@/lib/attendance'
import { fmtWhen } from '@/lib/tz'
import { STATUS, type ScheduleRow } from '@/lib/roster'
import type { MyRehearsal, MyTask } from '@/lib/rehearsals'
import type { Announcement, SpaceRow } from '@/lib/spaces'
import { timeAgo } from '@/lib/spaces'

type TM = { team_id: string; membership_id: string }
type Dept = { department_id: string; name: string; space: string; description: string | null; is_member: boolean }
type Team = { id: string; name: string; category: string; department_id: string | null }

const card = 'space-y-2 rounded-xl bg-white p-4 shadow'

/** Personal dashboard. Everything is read through RLS as the signed-in member, so each person sees only what they are allowed to:
 *  teammates follow the church's directory setting, and "needs attention" appears only for people who can see those rows. */
export default async function WorkspaceHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const me = await getMyMembership(supabase, org)
  const myId = me?.id ?? ''
  const nowIso = new Date().toISOString()
  const sinceIso = new Date(new Date().getTime() - 90 * 86400000).toISOString().slice(0, 10)
  const [spacesRes, annRes, deptRes, mine, contact, myAssigns, roles, scopes, pendingInv, suspended, teamsRes, deps,
    revRes, tzRes, scheduleRes, rehearsalsRes, accessRes, tasksRes, attRes, canAnnounce, oracle, memberRes, leader] = await Promise.all([
    supabase.rpc('my_spaces', { p_org: org }),
    supabase.from('announcements').select('id,space_id,title,body,important,pinned,author_membership_id,created_at,expires_at').eq('organisation_id', org).order('created_at', { ascending: false }).limit(12),
    supabase.rpc('my_departments', { p_org: org }),
    supabase.from('team_memberships').select('team_id,membership_id').eq('organisation_id', org).eq('membership_id', myId).eq('status', 'active'),
    supabase.from('membership_contacts').select('phone,contact_email').eq('membership_id', myId).maybeSingle(),
    supabase.from('membership_role_assignments').select('role_id,scope_type,campus_id,ministry_id,department_id,team_id,expires_at').eq('organisation_id', org).eq('membership_id', myId).is('revoked_at', null),
    supabase.from('roles').select('id,name').or(`organisation_id.is.null,organisation_id.eq.${org}`),
    loadScopes(supabase, org),
    supabase.from('invitations').select('id', { count: 'exact', head: true }).eq('organisation_id', org).eq('status', 'pending').gt('expires_at', nowIso),
    supabase.from('memberships').select('id', { count: 'exact', head: true }).eq('organisation_id', org).eq('status', 'suspended'),
    supabase.from('teams').select('id,name,category,department_id').eq('organisation_id', org).is('archived_at', null),
    supabase.from('departments').select('id,name').eq('organisation_id', org),
    supabase.from('service_revisions').select('service_id,revision_number,kind,is_material,title,starts_at').eq('organisation_id', org).gte('starts_at', new Date(new Date().getTime() - 3 * 3600000).toISOString()).order('starts_at').limit(40),
    supabase.from('organisations').select('timezone').eq('id', org).single(),
    supabase.rpc('my_schedule', { p_org: org }),
    supabase.rpc('my_rehearsals', { p_org: org }),
    supabase.rpc('my_rehearsal_access', { p_org: org }),
    supabase.rpc('my_tasks', { p_org: org }),
    supabase.rpc('my_attendance', { p_org: org, p_since: sinceIso }),
    myId ? holdsOrgPerm(supabase, org, myId, 'announcements.publish') : Promise.resolve(false),
    myId ? getMyOracle(supabase, myId, org) : Promise.resolve(null),
    supabase.from('memberships').select('id,display_name').eq('organisation_id', org).eq('status', 'active'),
    me ? isLeader(supabase, org, me.id) : Promise.resolve(false),
  ])
  const tz = (tzRes.data as { timezone: string } | null)?.timezone ?? 'UTC'
  const latest = new Map<string, { service_id: string; revision_number: number; kind: string; is_material: boolean; title: string; starts_at: string }>()
  for (const r of (revRes.data ?? []) as { service_id: string; revision_number: number; kind: string; is_material: boolean; title: string; starts_at: string }[]) {
    const cur = latest.get(r.service_id); if (!cur || r.revision_number > cur.revision_number) latest.set(r.service_id, r)
  }
  const upcoming = [...latest.values()].sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 3)
  const mySchedule = ((scheduleRes.data ?? []) as ScheduleRow[]).filter((r) => r.service_status !== 'cancelled')
  const myRehearsals = ((rehearsalsRes.data ?? []) as MyRehearsal[])
  const dirAcc = ((accessRes.data ?? []) as { can_manage_org: boolean; manageable_teams: string[] }[])[0]
  const isDirector = !!dirAcc && (dirAcc.can_manage_org || dirAcc.manageable_teams.length > 0)
  const myTasks = ((tasksRes.data ?? []) as MyTask[])
  const waitingReply = mySchedule.filter((r) => r.response_status === 'pending').length + myRehearsals.filter((r) => r.status === 'scheduled' && (r.response_status === 'pending' || r.needs_reconfirmation)).length
  const myAtt = (attRes.data ?? []) as ScoreRow[]
  const depts = ((deptRes.data ?? []) as Dept[]).filter((d) => CHURCH_FEATURES || d.space === 'music')
  const myTeamIds = ((mine.data ?? []) as TM[]).map((r) => r.team_id)
  const mates = myTeamIds.length
    ? (await supabase.from('team_memberships').select('team_id,membership_id').eq('organisation_id', org).eq('status', 'active').in('team_id', myTeamIds)).data as TM[] | null
    : []
  const memberRows = (memberRes.data ?? []) as { id: string; display_name: string }[]
  const names = new Map(memberRows.map((m) => [m.id, m.display_name]))
  const teamById = new Map(((teamsRes.data ?? []) as Team[]).map((t) => [t.id, t]))
  const depName = new Map(((deps.data ?? []) as { id: string; name: string }[]).map((d) => [d.id, d.name]))
  const roleName = new Map(((roles.data ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]))
  const scopeLabel = new Map(scopes.map((s) => [s.value, s.label]))

  const c = contact.data as { phone: string | null; contact_email: string | null } | null
  const needsContact = !c || (!c.phone && !c.contact_email)
  const myRoles = ((myAssigns.data ?? []) as { role_id: string; scope_type: string; campus_id: string | null; ministry_id: string | null; department_id: string | null; team_id: string | null; expires_at: string | null }[])
    .filter((a) => !a.expires_at || a.expires_at > nowIso)
    .map((a) => {
      const sid = a.campus_id ?? a.ministry_id ?? a.department_id ?? a.team_id
      return { name: roleName.get(a.role_id) ?? 'Role', scope: a.scope_type === 'organisation' ? null : (scopeLabel.get(`${a.scope_type}:${sid}`) ?? a.scope_type) }
    })
  const spaces = (spacesRes.data ?? []) as SpaceRow[]
  const spaceName = new Map(spaces.map((x) => [x.id, x.name]))
  const nowIso2 = new Date().toISOString()
  const importantNow = ((annRes.data ?? []) as Announcement[]).filter((a) => !a.expires_at || a.expires_at > nowIso2)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at)).slice(0, 4)
  const pending = pendingInv.count ?? 0, susp = suspended.count ?? 0
  const attention = [
    pending > 0 && { href: `/w/${slug}/invitations`, text: `${pending} pending ${pending === 1 ? 'invitation' : 'invitations'}` },
    susp > 0 && { href: `/w/${slug}/members`, text: `${susp} suspended ${susp === 1 ? 'member' : 'members'}` },
  ].filter(Boolean) as { href: string; text: string }[]

  type Tile = { href: string; icon: string; label: string; hint: string; tint: number }
  const launcher: Tile[] = [
    { href: 'rehearsals', icon: 'mic', label: 'Rehearsals', hint: 'Practice times and replies', tint: 0 },
    { href: 'songs', icon: 'note', label: 'Songs', hint: 'Words, keys and parts', tint: 1 },
    { href: 'services', icon: 'book', label: 'Services', hint: 'Plan each Sunday', tint: 1 },
    { href: 'performance', icon: 'stage', label: 'Performance', hint: 'Go live with tracks', tint: 1 },
    { href: 'spaces', icon: 'chat', label: 'Spaces', hint: 'Chat with your groups', tint: 2 },
    { href: 'register', icon: 'clipboard', label: 'Attendance', hint: 'Who came, who was late', tint: 0 },
    { href: 'schedule', icon: 'calendar', label: 'When I serve', hint: 'My turns on the rota', tint: 4 },
    { href: 'me', icon: 'user', label: 'My details', hint: 'Voice, instruments, contact', tint: 4 },
    ...(leader ? [
      { href: 'director', icon: 'chart', label: 'Director', hint: 'Replies and what needs you', tint: 0 },
      { href: 'members', icon: 'users', label: 'People', hint: 'Everyone in the group', tint: 3 },
      { href: 'teams', icon: 'star', label: 'Teams', hint: 'Choir, band, tech…', tint: 3 },
      { href: 'directory', icon: 'id', label: 'Contact list', hint: 'Phones and emails', tint: 3 },
      { href: 'invitations', icon: 'mail', label: 'Invite people', hint: 'Bring someone in', tint: 3 },
      { href: 'structure', icon: 'gear', label: 'Set-up', hint: 'Teams and roles', tint: 3 },
      { href: 'performance/tracks', icon: 'music', label: 'Track library', hint: 'Backing tracks and clicks', tint: 1 },
      { href: 'services/positions', icon: 'stage', label: 'Positions', hint: 'Roles in a service', tint: 1 },
    ] : []),
  ]
  return (
    <div className="space-y-4">
      <nav aria-label="Everything you can open" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {launcher.map((t) => (
          <Link key={t.href} href={`/w/${slug}/${t.href}`} className="group relative flex min-h-[10rem] flex-col items-start justify-between overflow-hidden rounded-2xl bg-white p-4 shadow">
            <span aria-hidden className={`absolute -right-8 -top-8 h-28 w-28 rounded-full bg-gradient-to-br ${TINTS[t.tint].grad} opacity-15 transition-transform duration-300 group-hover:scale-150`} />
            <IconTile name={t.icon} i={t.tint} size={64} />
            <span className="relative"><span className="block text-lg font-extrabold text-slate-900">{t.label}</span><span className="block text-sm text-slate-500">{t.hint}</span></span>
          </Link>
        ))}
      </nav>

      <PageHero tone="navy" icon="home" title={<>Welcome, {me?.display_name ?? 'friend'}</>} art={<WelcomeArt className="w-full drop-shadow-2xl" />}
        text={<>{myRoles[0]?.name ? `${myRoles[0].name} · ` : ''}{ws.name}. Pick any tile above to get started.</>}>
        {waitingReply > 0 && <HeroChip icon="alert">{waitingReply} {waitingReply === 1 ? 'reply' : 'replies'} waiting for you</HeroChip>}
        {oracle && <HeroChip icon="id">Member no. <span className="font-mono">{oracle}</span></HeroChip>}
      </PageHero>

      {importantNow.length > 0 && (
        <section aria-labelledby="h-ann" className="space-y-2">
          <h2 id="h-ann" className="font-semibold">Announcements</h2>
          <ul className="space-y-2">
            {importantNow.map((a) => (
              <li key={a.id} className={`rounded-xl border p-3 text-sm shadow-sm ${a.important ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'}`}>
                <p className="font-semibold">{a.pinned && '📌 '}{a.important && '❗ '}{a.title}{a.space_id && spaceName.get(a.space_id) && <span className="ml-2 text-xs font-normal text-slate-500">in {spaceName.get(a.space_id)}</span>}</p>
                <p className="mt-1 whitespace-pre-wrap">{a.body}</p>
                <p className="mt-1 text-xs text-slate-500">{timeAgo(a.created_at)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canAnnounce && <AnnouncementForm slug={slug} space={null} label="Post an announcement to everyone" />}

      <section aria-labelledby="h-spaces" className="space-y-2">
        <h2 id="h-spaces" className="font-semibold">Your spaces</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {spaces.map((sp) => (
            <li key={sp.id}>
              <Link href={`/w/${slug}/spaces/${sp.id}`} className="flex items-center gap-3 rounded-xl bg-white p-3 shadow">
                <IconTile name="chat" i={2} size={36} /><span className="font-semibold text-indigo-700">{sp.name}</span>
                {sp.unread > 0 && <span className="ml-2 rounded-full bg-indigo-600 px-2 py-0.5 text-xs text-white">{sp.unread} new</span>}
                {sp.open_meetings > 0 && <span className="ml-2 rounded bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">meeting live</span>}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {isDirector && <Link href={`/w/${slug}/director`} data-testid="home-director" className="block rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm"><strong>Director dashboard</strong> — replies, attendance and what needs your attention &rarr;</Link>}

      {myAtt[0] && myAtt[0].rehearsals > 0 && <MyAttendanceCard row={myAtt[0]} days={90} />}

      <section aria-labelledby="h-depts" className="space-y-2">
        <h2 id="h-depts" className="font-semibold">Departments</h2>
        {depts.length === 0
          ? <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">You are not in a department yet. When a leader adds you to a department team, its tile appears here.</p>
          : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {depts.map((d) => (
                <li key={d.department_id}>
                  <Link href={`/w/${slug}/d/${d.department_id}`} className="block h-full rounded-xl bg-white p-4 shadow hover:bg-slate-50">
                    <span className="text-lg font-semibold text-indigo-700">{d.name}</span>
                    <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{SPACE_LABEL[d.space] ?? d.space}</span>
                    {d.description && <span className="mt-1 block text-sm text-slate-600">{d.description}</span>}
                    {!d.is_member && <span className="mt-1 block text-xs text-slate-500">You can open this because you manage the set-up.</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
      </section>

      {needsContact && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
          <span>Add your phone or email so your leaders can reach you.</span>
          <Link href={`/w/${slug}/me`} className="font-medium text-indigo-700">Finish your profile</Link>
        </div>
      )}

      <section aria-labelledby="h-teams" className={card}>
        <h2 id="h-teams" className="font-semibold">Your teams</h2>
        {myTeamIds.length === 0 && <p className="text-sm text-slate-600">You are not on a team yet. A leader can add you from the team page.</p>}
        <ul className="space-y-2">
          {myTeamIds.map((id) => teamById.get(id)).filter((t): t is Team => !!t).map((t) => {
            const others = (mates ?? []).filter((m) => m.team_id === t.id && m.membership_id !== myId).map((m) => names.get(m.membership_id)).filter(Boolean) as string[]
            return (
              <li key={t.id}>
                <Link href={`/w/${slug}/teams/${t.id}`} className="block rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                  <span className="font-medium text-indigo-700">{t.name}</span>
                  <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{t.category}</span>
                  {t.department_id && <span className="ml-2 text-xs text-slate-500">in {depName.get(t.department_id)}</span>}
                  <span className="mt-1 block text-sm text-slate-600">
                    {others.length ? `With ${others.slice(0, 4).join(', ')}${others.length > 4 ? ` and ${others.length - 4} more` : ''}` : 'No teammates listed'}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </section>

      <section aria-labelledby="h-roles" className={card}>
        <h2 id="h-roles" className="font-semibold">Your roles</h2>
        {myRoles.length ? (
          <ul className="flex flex-wrap gap-2">
            {myRoles.map((r, i) => <li key={i} className="rounded-full bg-indigo-50 px-3 py-1 text-xs text-indigo-800">{r.name}{r.scope && <span className="text-indigo-600"> · {r.scope}</span>}</li>)}
          </ul>
        ) : <p className="text-sm text-slate-600">No roles yet.</p>}
      </section>

      {attention.length > 0 && (
        <section aria-labelledby="h-attn" className={card}>
          <h2 id="h-attn" className="font-semibold">Needs your attention</h2>
          <ul className="space-y-1 text-sm">{attention.map((a) => <li key={a.href}><Link href={a.href} className="text-indigo-700 underline">{a.text}</Link></li>)}</ul>
        </section>
      )}

      {(myRehearsals.length > 0 || myTasks.length > 0) && (
        <section aria-labelledby="h-reh" className={card}>
          <h2 id="h-reh" className="font-semibold">Rehearsals and practice</h2>
          {myRehearsals.slice(0, 2).map((r) => (
            <Link key={r.participant_id} href={`/w/${slug}/rehearsals/${r.rehearsal_id}`} className="block rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
              <span className="font-medium text-indigo-700">{r.title}</span><span className="ml-2 text-sm text-slate-600">{fmtWhen(r.starts_at, r.timezone)}</span>
              {r.status === 'cancelled'
                ? <span className="ml-2 rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">Cancelled</span>
                : <><span className={`ml-2 rounded px-2 py-0.5 text-xs ${STATUS[r.response_status].cls}`}>{STATUS[r.response_status].text}</span>{r.needs_reconfirmation && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-900">Changed — confirm again</span>}</>}
              {r.song_count > 0 && <span className="mt-1 block text-sm text-slate-600">{r.song_count} {r.song_count === 1 ? 'song' : 'songs'} to rehearse</span>}
            </Link>
          ))}
          {myTasks.length > 0 && <Link href={`/w/${slug}/schedule`} className="block rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><strong>{myTasks.length}</strong> {myTasks.length === 1 ? 'practice task' : 'practice tasks'} to do: {myTasks.slice(0, 2).map((t) => t.title).join(', ')}{myTasks.length > 2 ? '…' : ''}</Link>}
        </section>
      )}

      {mySchedule.length > 0 && (
        <section aria-labelledby="h-sched" className={card}>
          <h2 id="h-sched" className="font-semibold">Where I am serving</h2>
          {waitingReply > 0 && <p role="status" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900"><strong>{waitingReply}</strong> {waitingReply === 1 ? 'request is' : 'requests are'} waiting for your reply.</p>}
          <ul className="space-y-2">
            {mySchedule.slice(0, 3).map((r) => (
              <li key={r.assignment_id}><Link href={`/w/${slug}/schedule`} className="block rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                <span className="font-medium text-indigo-700">{r.service_title}</span><span className="ml-2 text-sm text-slate-600">{fmtWhen(r.starts_at, r.timezone)}</span>
                <span className="mt-1 block text-sm text-slate-700">{r.position_name} <span className={`ml-1 rounded px-2 py-0.5 text-xs ${STATUS[r.response_status].cls}`}>{STATUS[r.response_status].text}</span></span></Link></li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="h-up" className={card}>
        <h2 id="h-up" className="font-semibold">Upcoming</h2>
        {upcoming.length === 0
          ? <p className="text-sm text-slate-600">No services have been published yet. Assignments and rehearsals will appear here once they are available.</p>
          : (
            <ul className="space-y-2">
              {upcoming.map((u) => (
                <li key={u.service_id}>
                  <Link href={`/w/${slug}/services/${u.service_id}`} className="block rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
                    <span className="font-medium text-indigo-700">{u.title}</span>
                    <span className="ml-2 text-sm text-slate-600">{fmtWhen(u.starts_at, tz)}</span>
                    {u.kind === 'cancelled' && <span className="ml-2 rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">Cancelled</span>}
                    {u.kind === 'amended' && u.is_material && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Updated</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        <Link href={`/w/${slug}/services`} className="text-sm text-indigo-700 underline">All services</Link>
      </section>
    </div>
  )
}
