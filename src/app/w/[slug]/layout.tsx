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
  const link = 'whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium text-white/75 hover:bg-white/10 hover:text-white'
  const sub = 'whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium text-brand-200 hover:bg-white/10 hover:text-white'
  return (
    <div className="min-h-screen">
      <header className="surface-midnight print:hidden text-white">
        <div className="mx-auto max-w-5xl px-4 pt-4 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-4">
              <Link href={several ? '/workspaces' : `/w/${slug}`} aria-label="WorshipSphere" className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold tracking-tight">
                <LogoMark size={26} tone="dark" /><span className="hidden sm:inline">Worship<span className="text-accent-400">Sphere</span></span>
              </Link>
              <span className="hidden h-5 w-px bg-white/20 sm:block" />
              <div className="min-w-0">
                <p className="truncate text-base font-semibold leading-tight sm:text-lg">{ws.name}</p>
                {several && <Link href="/workspaces" className="text-xs text-brand-200 hover:text-white">&larr; My groups</Link>}
              </div>
            </div>
            {me && <NotificationBell slug={slug} org={ws.organisation_id} me={me.id} initial={unread ?? 0} />}
          </div>
          <nav aria-label="Main menu" className="ws-scroll -mx-1 mt-3 flex gap-1 overflow-x-auto pb-2">
            <Link href={`/w/${slug}`} className={link}>Home</Link>
            <Link href={`/w/${slug}/spaces`} className={link}>Spaces</Link>
            <Link href={`/w/${slug}/songs`} className={link}>Songs</Link>
            <Link href={`/w/${slug}/services`} className={link}>Services</Link>
            <Link href={`/w/${slug}/rehearsals`} className={link}>Rehearsals</Link>
            <Link href={`/w/${slug}/performance`} className={link}>Performance</Link>
            <Link href={`/w/${slug}/register`} className={link}>Register</Link>
            <Link href={`/w/${slug}/schedule`} className={link}>When I serve</Link>
            <Link href={`/w/${slug}/me`} className={link}>My details</Link>
          </nav>
          {leader && (
            <nav aria-label="Leader menu" className="ws-scroll -mx-1 flex items-center gap-1 overflow-x-auto border-t border-white/10 py-1.5">
              <span className="px-2 text-[10px] font-semibold uppercase tracking-widest text-gold-400">Leaders</span>
              <Link href={`/w/${slug}/director`} className={sub}>Director</Link>
              <Link href={`/w/${slug}/directory`} className={sub}>Contact list</Link>
              <Link href={`/w/${slug}/teams`} className={sub}>Teams</Link>
              <Link href={`/w/${slug}/members`} className={sub}>People</Link>
              <Link href={`/w/${slug}/invitations`} className={sub}>Invite people</Link>
              <Link href={`/w/${slug}/structure`} className={sub}>Set-up</Link>
            </nav>
          )}
        </div>
        <div className="hairline-gold" />
      </header>
      {me && <PingListener slug={slug} org={ws.organisation_id} me={me.id} />}
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">{children}</main>
    </div>
  )
}
