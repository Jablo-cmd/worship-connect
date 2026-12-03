import Link from 'next/link'
import { getMyMembership, getWorkspace, isLeader } from '@/lib/workspace'

export default async function WorkspaceLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const me = await getMyMembership(supabase, ws.organisation_id)
  const leader = me ? await isLeader(supabase, ws.organisation_id, me.id) : false
  const [{ data: isAdmin }, { data: all }] = await Promise.all([supabase.rpc('is_platform_admin'), supabase.rpc('my_workspaces')])
  const net = leader ? ((await supabase.rpc('my_network', { p_org: ws.organisation_id })).data as { my_role: string | null; can_manage: boolean }[] | null)?.[0] : undefined
  const several = isAdmin || ((all ?? []) as { my_status: string }[]).filter((w) => w.my_status === 'active').length > 1
  const link = 'rounded px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100'
  return (
    <div className="mx-auto max-w-3xl p-6">
      <header className="mb-6 print:hidden flex flex-wrap items-center justify-between gap-3">
        <div>
          {several && <Link href="/workspaces" className="text-sm text-indigo-700">&larr; My churches</Link>}
          <p className="text-2xl font-bold">{ws.name}</p>
        </div>
        <nav aria-label="Church menu" className="flex flex-wrap gap-1">
          <Link href={`/w/${slug}`} className={link}>Home</Link>
          <Link href={`/w/${slug}/songs`} className={link}>Songs</Link>
          <Link href={`/w/${slug}/services`} className={link}>Services</Link>
          <Link href={`/w/${slug}/rehearsals`} className={link}>Rehearsals</Link>
          <Link href={`/w/${slug}/schedule`} className={link}>When I serve</Link>
          <Link href={`/w/${slug}/cells`} className={link}>{leader ? 'Home cells' : 'My home cell'}</Link>
          <Link href={`/w/${slug}/me`} className={link}>My details</Link>
          {leader && <>
            <Link href={`/w/${slug}/directory`} className={link}>Contact list</Link>
            <Link href={`/w/${slug}/teams`} className={link}>Teams</Link>
            <Link href={`/w/${slug}/members`} className={link}>People</Link>
            <Link href={`/w/${slug}/invitations`} className={link}>Invite people</Link>
            <Link href={`/w/${slug}/structure`} className={link}>Church set-up</Link>
            {(net?.my_role || net?.can_manage) && <Link href={`/w/${slug}/network`} className={link}>Church network</Link>}
          </>}
        </nav>
      </header>
      {children}
    </div>
  )
}
