import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { signOut } from './actions'
import { CreateWorkspaceForm } from './create-form'

export default async function WorkspacesPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const { data: workspaces } = await supabase.rpc('my_workspaces')
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-indigo-700">Your workspaces</h1>
        <form action={signOut}><button className="text-sm text-slate-600 underline">Sign out {user?.email}</button></form>
      </header>
      <ul className="space-y-2">
        {(workspaces ?? []).map((w: { organisation_id: string; name: string; slug: string; my_status: string }) => (
          <li key={w.organisation_id} className="rounded-xl bg-white p-4 shadow">
            {w.my_status === 'active'
              ? <Link href={`/w/${w.slug}`} className="font-medium text-indigo-700">{w.name}</Link>
              : <span className="text-slate-500">{w.name} (suspended)</span>}
          </li>
        ))}
        {!workspaces?.length && <li className="text-slate-600">You are not in a workspace yet. Create one or accept an invitation.</li>}
      </ul>
      <CreateWorkspaceForm />
    </main>
  )
}
