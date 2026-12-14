import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getMyMembership, getWorkspace } from '@/lib/workspace'
import { holdsOrgPerm } from '@/lib/can'
import { timeAgo, type Announcement, type ChatMessage, type Meeting, type Person } from '@/lib/spaces'
import { AnnouncementForm, ArchiveAnnouncement, ManageSpace } from '../forms'
import { SpaceRoom } from './room'
import { AutoRefresh } from '@/components/auto-refresh'

/** One space: announcements, then chat, pings and meetings. Everything shown is whatever row-level security lets this member read. */
export default async function SpacePage({ params }: { params: Promise<{ slug: string; spaceId: string }> }) {
  const { slug, spaceId } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const me = await getMyMembership(supabase, org)
  if (!me) notFound()
  const { data: space } = await supabase.from('spaces').select('id,kind,name,description,icon').eq('id', spaceId).eq('organisation_id', org).maybeSingle()
  if (!space) notFound()
  const s = space as { id: string; kind: 'public' | 'group'; name: string; description: string | null; icon: string | null }

  const meetingsSince = new Date(new Date().getTime() - 12 * 3600000).toISOString()   // computed here, not inside the query list
  const [people, msgs, meets, ann, mgr, annPerm, teams, allMembers] = await Promise.all([
    supabase.rpc('space_people', { p_space: spaceId }),
    supabase.from('messages').select('id,sender_membership_id,body,created_at,edited_at,deleted_at').eq('space_id', spaceId).order('created_at', { ascending: false }).limit(150),
    supabase.from('meetings').select('id,title,room_code,started_by_membership_id,started_at,ended_at').eq('space_id', spaceId).is('ended_at', null).gt('started_at', meetingsSince).order('started_at', { ascending: false }),
    supabase.from('announcements').select('id,space_id,title,body,important,pinned,author_membership_id,created_at,expires_at').eq('space_id', spaceId).order('created_at', { ascending: false }).limit(20),
    holdsOrgPerm(supabase, org, me.id, 'channels.manage'),
    holdsOrgPerm(supabase, org, me.id, 'announcements.publish'),
    supabase.from('teams').select('id,name').eq('organisation_id', org).is('archived_at', null).order('name'),
    supabase.from('memberships').select('id,display_name').eq('organisation_id', org).eq('status', 'active').order('display_name'),
  ])
  const ppl = (people.data ?? []) as Person[]
  const myRole = ppl.find((x) => x.membership_id === me.id)?.role
  const isMod = myRole === 'moderator'
  const canRun = s.kind === 'group' && (mgr || isMod)
  const now = new Date().toISOString()
  const announcements = ((ann.data ?? []) as Announcement[]).filter((a) => !a.expires_at || a.expires_at > now)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at))
  const nameOf = new Map(((allMembers.data ?? []) as { id: string; display_name: string }[]).map((m) => [m.id, m.display_name]))
  const candidates = ((allMembers.data ?? []) as { id: string; display_name: string }[]).map((m) => ({ id: m.id, name: m.display_name }))

  return (
    <section className="space-y-4">
      <AutoRefresh />
      <div>
        <Link href={`/w/${slug}/spaces`} className="text-sm text-indigo-700">&larr; All spaces</Link>
        <h1 className="text-xl font-semibold"><span aria-hidden className="mr-2">{s.icon ?? '💬'}</span>{s.name}</h1>
        {s.description && <p className="text-sm text-slate-600">{s.description}</p>}
        <p className="text-xs text-slate-500">{s.kind === 'public' ? 'Everyone in the organisation can see this space.' : `Only the ${ppl.length} ${ppl.length === 1 ? 'member' : 'members'} of this group can see it.`}</p>
      </div>

      {announcements.length > 0 && (
        <ul className="space-y-2" aria-label="Announcements">
          {announcements.map((a) => (
            <li key={a.id} className={`rounded-xl border p-3 text-sm shadow-sm ${a.important ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'}`}>
              <p className="font-semibold">{a.pinned && '📌 '}{a.important && '❗ '}{a.title}</p>
              <p className="mt-1 whitespace-pre-wrap">{a.body}</p>
              <p className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                {a.author_membership_id ? (nameOf.get(a.author_membership_id) ?? 'Leader') : 'Leader'} · {timeAgo(a.created_at)}
                {(a.author_membership_id === me.id || annPerm || isMod) && <ArchiveAnnouncement slug={slug} id={a.id} space={spaceId} />}
              </p>
            </li>
          ))}
        </ul>
      )}
      {(annPerm || isMod) && <AnnouncementForm slug={slug} space={spaceId} label="Post an announcement to this space" />}

      <SpaceRoom org={org} space={spaceId} spaceName={s.name} me={me.id} myName={me.display_name} people={ppl}
        canModerate={s.kind === 'public' ? annPerm : isMod}
        initialMessages={((msgs.data ?? []) as ChatMessage[]).reverse()} initialMeetings={(meets.data ?? []) as Meeting[]} />

      {canRun && (
        <ManageSpace slug={slug} space={spaceId}
          people={ppl.map((x) => ({ id: x.membership_id, name: x.display_name, title: x.title, moderator: x.role === 'moderator' }))}
          candidates={candidates}
          teams={(teams.data ?? []) as { id: string; name: string }[]} canArchive={mgr} />
      )}
    </section>
  )
}
