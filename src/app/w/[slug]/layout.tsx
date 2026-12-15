import Link from 'next/link'
import { getMyMembership, getWorkspace, isLeader } from '@/lib/workspace'
import { PingListener } from '@/components/ping-listener'
import { LogoMark } from '@/components/brand/logo'
import { NotificationBell } from '@/components/notification-bell'
import { AppNav } from '@/components/app-nav'

export default async function WorkspaceLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const me = await getMyMembership(supabase, ws.organisation_id)
  // one round of parallel calls instead of five in a row
  const [leader, { data: isAdmin }, { data: all }, unread] = await Promise.all([
    me ? isLeader(supabase, ws.organisation_id, me.id) : Promise.resolve(false),
    supabase.rpc('is_platform_admin'),
    supabase.rpc('my_workspaces'),
    me ? supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('organisation_id', ws.organisation_id).is('read_at', null).then((r) => r.count ?? 0) : Promise.resolve(0),
  ])
  const several = isAdmin || ((all ?? []) as { my_status: string }[]).filter((w) => w.my_status === 'active').length > 1
  return (
    <div className="min-h-screen">
      <header className="surface-midnight print:hidden text-white">
        <div className="mx-auto max-w-6xl px-4 pt-4 sm:px-6">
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
            {me && <NotificationBell slug={slug} org={ws.organisation_id} me={me.id} initial={unread} />}
          </div>
          <AppNav slug={slug} leader={leader} />
        </div>
        <div className="hairline-gold" />
      </header>
      {me && <PingListener slug={slug} org={ws.organisation_id} me={me.id} />}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">{children}</main>
    </div>
  )
}
