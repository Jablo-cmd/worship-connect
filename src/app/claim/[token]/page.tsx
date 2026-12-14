import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { BrandLockup } from '@/components/brand/logo'

async function claim(formData: FormData) {
  'use server'
  const token = String(formData.get('token'))
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('claim_church', { p_token: token })
  if (error || !data) redirect(`/claim/${encodeURIComponent(token)}?failed=1`)
  const { data: ws } = await supabase.rpc('my_workspaces')
  const mine = ((ws ?? []) as { organisation_id: string; slug: string }[]).find((w) => w.organisation_id === data)
  redirect(mine ? `/w/${mine.slug}` : '/workspaces')
}

export default async function ClaimPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ failed?: string }> }) {
  const { token } = await params
  const { failed } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(`/claim/${token}`)}`)
  return (
    <main className="mx-auto max-w-md space-y-4 p-6">
      <div className="text-center"><BrandLockup size="md" /></div>
      <form action={claim} className="space-y-3 rounded-xl bg-white p-6 shadow">
        <h1 className="text-xl font-semibold">Become the owner of your church</h1>
        <p className="text-slate-600">You are signed in as <strong>{user.email}</strong>. Press the button to take charge of your church on WorshipSphere. This link works only once, so use the same account you will sign in with from now on.</p>
        {failed && <p role="alert" className="text-sm text-red-700">This link is not valid any more. It may have been used already or it may have expired. Ask the platform administrator for a new one.</p>}
        <input type="hidden" name="token" value={token} />
        <button className="w-full rounded bg-indigo-600 px-4 py-2 font-medium text-white">Yes, make me the owner</button>
      </form>
    </main>
  )
}
