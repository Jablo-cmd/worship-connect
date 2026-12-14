import Link from 'next/link'
import { getMyMembership, getWorkspace } from '@/lib/workspace'
import { holdsOrgPerm } from '@/lib/can'
import { timeAgo, type SpaceRow } from '@/lib/spaces'
import { NewSpaceForm } from './forms'

/** All the rooms I am in. The public space is for everyone; group spaces (Vocals, Band, Engineers...) are for their members only. */
export default async function SpacesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const me = await getMyMembership(supabase, org)
  const [{ data }, canCreate] = await Promise.all([
    supabase.rpc('my_spaces', { p_org: org }),
    me ? holdsOrgPerm(supabase, org, me.id, 'channels.manage') : false,
  ])
  const spaces = (data ?? []) as SpaceRow[]
  return (
    <section className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Spaces</h1>
        <p className="text-sm text-slate-600">Each space is a room for one group: chat, announcements, urgent pings and instant meetings. Every group can run its own meeting at the same time.</p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2">
        {spaces.map((s) => (
          <li key={s.id}>
            <Link href={`/w/${slug}/spaces/${s.id}`} className="block h-full rounded-xl bg-white p-4 shadow hover:bg-slate-50">
              <span className="flex items-center justify-between gap-2">
                <span className="text-lg font-semibold text-indigo-700"><span aria-hidden className="mr-2">{s.icon ?? '💬'}</span>{s.name}</span>
                {s.unread > 0 && <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-xs font-medium text-white" aria-label={`${s.unread} unread`}>{s.unread}</span>}
              </span>
              {s.description && <span className="mt-1 block text-sm text-slate-600">{s.description}</span>}
              <span className="mt-2 block text-xs text-slate-500">
                {s.kind === 'public' ? 'Everyone' : `${s.member_count} ${s.member_count === 1 ? 'member' : 'members'}`}
                {s.last_message_at && <> · last message {timeAgo(s.last_message_at)}</>}
                {s.open_meetings > 0 && <span className="ml-2 rounded bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800">{s.open_meetings} meeting{s.open_meetings > 1 ? 's' : ''} live</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {spaces.length === 0 && <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow">You are not in any space yet. A leader will add you to your group.</p>}
      {canCreate && <NewSpaceForm slug={slug} />}
    </section>
  )
}
