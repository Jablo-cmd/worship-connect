import Link from 'next/link'
import { PageHero, HeroChip, IconTile, TINTS } from '@/components/page-hero'
import { ConnectArt } from '@/components/art'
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
      <PageHero tone="teal" icon="chat" title="Spaces" art={<ConnectArt className="w-full drop-shadow-2xl" />}
        text="One room for each group: chat, announcements, urgent pings and instant meetings. Everyone stays connected.">
        <HeroChip icon="users">{spaces.length} {spaces.length === 1 ? 'room' : 'rooms'}</HeroChip>
        {spaces.reduce((n, s) => n + s.unread, 0) > 0 && <HeroChip icon="bell">{spaces.reduce((n, s) => n + s.unread, 0)} new messages</HeroChip>}
      </PageHero>
      <ul className="grid gap-3 sm:grid-cols-2">
        {spaces.map((s, i) => (
          <li key={s.id}>
            <Link href={`/w/${slug}/spaces/${s.id}`} className="relative block h-full overflow-hidden rounded-xl bg-white p-4 pl-5 shadow ring-2 ring-transparent hover:ring-teal-200">
              <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 bg-gradient-to-b ${TINTS[(i + 2) % TINTS.length].grad}`} />
              <span className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-3 text-lg font-semibold text-indigo-700"><IconTile name={s.kind === 'public' ? 'users' : 'chat'} i={i + 2} size={40} />{s.name}</span>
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
