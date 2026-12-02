import Link from 'next/link'
import { getWorkspace } from '@/lib/workspace'

export default async function WorkspaceLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const net = ((await supabase.rpc('my_network', { p_org: ws.organisation_id })).data as { my_role: string | null; can_manage: boolean }[] | null)?.[0]
  const link = 'rounded px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100'
  return (
    <div className="mx-auto max-w-3xl p-6">
      <header className="mb-6 print:hidden flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/workspaces" className="text-sm text-indigo-700">&larr; All workspaces</Link>
          <p className="text-2xl font-bold">{ws.name}</p>
        </div>
        <nav aria-label="Workspace" className="flex flex-wrap gap-1">
          <Link href={`/w/${slug}`} className={link}>Home</Link>
          <Link href={`/w/${slug}/services`} className={link}>Services</Link>
          <Link href={`/w/${slug}/rehearsals`} className={link}>Rehearsals</Link>
          <Link href={`/w/${slug}/schedule`} className={link}>My schedule</Link>
          <Link href={`/w/${slug}/directory`} className={link}>Directory</Link>
          <Link href={`/w/${slug}/teams`} className={link}>Teams</Link>
          <Link href={`/w/${slug}/cells`} className={link}>Home cells</Link>
          {(net?.my_role || net?.can_manage) && <Link href={`/w/${slug}/network`} className={link}>Network</Link>}
          <Link href={`/w/${slug}/me`} className={link}>My profile</Link>
          <Link href={`/w/${slug}/members`} className={link}>Members</Link>
          <Link href={`/w/${slug}/structure`} className={link}>Structure</Link>
          <Link href={`/w/${slug}/invitations`} className={link}>Invitations</Link>
        </nav>
      </header>
      {children}
    </div>
  )
}
