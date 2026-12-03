import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { SupportContact } from '@/components/support-contact'
import { signOut } from './actions'

type WS = { organisation_id: string; name: string; slug: string; my_status: string; mfa_required: boolean; mfa_satisfied: boolean }

/** Where people land after signing in. Ordinary people belong to one church and go straight to its home page.
 *  Nobody creates churches here: platform administrators add them (/platform) and people join by invitation. */
export default async function WorkspacesPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const [{ data }, { data: isAdmin }] = await Promise.all([supabase.rpc('my_workspaces'), supabase.rpc('is_platform_admin')])
  const churches = (data ?? []) as WS[]
  const active = churches.filter((w) => w.my_status === 'active')
  if (!isAdmin && active.length === 1) redirect(`/w/${active[0].slug}`)

  const signOutBtn = <form action={signOut}><button className="text-sm text-slate-600 underline">Sign out ({user?.email})</button></form>

  if (!churches.length && !isAdmin) return (
    <main className="mx-auto max-w-md space-y-4 p-6 text-center">
      <p className="text-2xl font-bold text-indigo-700">Fellowship Divine</p>
      <div className="space-y-2 rounded-xl bg-white p-6 shadow">
        <h1 className="text-xl font-semibold">Ask your church for an invitation</h1>
        <p className="text-slate-600">You are signed in, but you are not part of a church yet. Ask a leader at your church to send you an invitation, then open the link they give you.</p>
        <p className="text-sm text-slate-500">Your sign-in email: <strong>{user?.email}</strong>. Give your church this exact email address.</p>
      </div>
      {signOutBtn}
      <SupportContact />
    </main>
  )

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-indigo-700">{isAdmin ? 'Churches' : 'Your churches'}</h1>
        {signOutBtn}
      </header>
      {isAdmin && (
        <Link href="/platform" className="block rounded-xl bg-indigo-600 p-4 text-center font-medium text-white shadow">Add a church / manage all churches</Link>
      )}
      <ul className="space-y-2">
        {churches.map((w) => (
          <li key={w.organisation_id} className="rounded-xl bg-white p-4 shadow">
            {w.my_status === 'active'
              ? <><Link href={`/w/${w.slug}`} className="font-medium text-indigo-700">{w.name}</Link>
                  {w.mfa_required && !w.mfa_satisfied && <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Extra sign-in check needed</span>}</>
              : <span className="text-slate-500">{w.name} (your access is paused)</span>}
          </li>
        ))}
        {!churches.length && <li className="text-slate-600">You have not opened a church yet. Use “Add a church” above to start one.</li>}
      </ul>
    </main>
  )
}
