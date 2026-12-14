import Link from 'next/link'
import { getMyMembership, getWorkspace, isLeader } from '@/lib/workspace'
import { PingListener } from '@/components/ping-listener'
import { LogoMark } from '@/components/brand/logo'
import { NotificationBell } from '@/components/notification-bell'

export default async function WorkspaceLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const me = await getMyMembership(supabase, ws.organisation_id)
  const leader = me ? await isLeader(supabase, ws.organisation_id, me.id) : false
  const [{ data: isAdmin }, { data: all }] = await Promise.all([supabase.rpc('is_platform_admin'), supabase.rpc('my_workspaces')])
  const several = isAdmin || ((all ?? []) as { my_status: string }[]).filter((w) => w.my_status === 'active').length > 1
  const { count: unread } = me ? await supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('organisation_id', ws.organisation_id).is('read_at', null) : { count: 0 }
  const link = 'rounded px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100'
  return (
    <div className="mx-auto max-w-3xl p-6">
      <header className="mb-6 print:hidden flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <Link href={several ? '/workspaces' : `/w/${slug}`} aria-label="WorshipSphere" className="mb-1 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-800">
            <LogoMark size={20} /><span>Worship<span className="text-accent-700">Sphere</span></span>
          </Link>
            {me && <NotificationBell slug={slug} org={ws.organisation_id} me={me.id} initial={unread ?? 0} />}
          </div>
          {several && <Link href="/workspaces" className="text-sm text-indigo-700">&larr; My groups</Link>}
          <p className="text-2xl font-bold">{ws.name}</p>
        </div>
        <nav aria-label="Main menu" className="flex flex-wrap gap-1">
          <Link href={`/w/${slug}`} className={link}>Home</Link>
          <Link href={`/w/${slug}/spaces`} className={link}>Spaces</Link>
          <Link href={`/w/${slug}/songs`} className={link}>Songs</Link>
          <Link href={`/w/${slug}/services`} className={link}>Services</Link>
          <Link href={`/w/${slug}/rehearsals`} className={link}>Rehearsals</Link>
          <Link href={`/w/${slug}/performance`} className={link}>Performance</Link>
          <Link href={`/w/${slug}/register`} className={link}>Register</Link>
          <Link href={`/w/${slug}/schedule`} className={link}>When I serve</Link>
          <Link href={`/w/${slug}/me`} className={link}>My details</Link>
          {leader && <>
            <Link href={`/w/${slug}/director`} className={link}>Director</Link>
            <Link href={`/w/${slug}/directory`} className={link}>Contact list</Link>
            <Link href={`/w/${slug}/teams`} className={link}>Teams</Link>
            <Link href={`/w/${slug}/members`} className={link}>People</Link>
            <Link href={`/w/${slug}/invitations`} className={link}>Invite people</Link>
            <Link href={`/w/${slug}/structure`} className={link}>Set-up</Link>
          </>}
        </nav>
      </header>
      {me && <PingListener slug={slug} org={ws.organisation_id} me={me.id} />}
      {children}
    </div>
  )
}
