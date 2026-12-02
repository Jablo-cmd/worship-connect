import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export default async function WorkspaceHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const supabase = await createClient()
  const { data: workspaces } = await supabase.rpc('my_workspaces')
  const ws = (workspaces ?? []).find((w: { slug: string; my_status: string }) => w.slug === slug && w.my_status === 'active')
  if (!ws) notFound()
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6">
      <Link href="/workspaces" className="text-sm text-indigo-700">&larr; All workspaces</Link>
      <h1 className="text-2xl font-bold">{ws.name}</h1>
      <p className="text-slate-600">Dashboard coming in Phase 2: teams, members, availability and assignments.</p>
    </main>
  )
}
