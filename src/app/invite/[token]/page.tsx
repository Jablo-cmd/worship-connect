import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

async function accept(formData: FormData) {
  'use server'
  const token = String(formData.get('token'))
  const supabase = await createClient()
  const { error } = await supabase.rpc('accept_invitation', { p_token: token })
  redirect(error ? `/invite/${encodeURIComponent(token)}?failed=1` : '/workspaces')
}

export default async function InvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ failed?: string }> }) {
  const { token } = await params
  const { failed } = await searchParams
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`)
  const { data } = await supabase.rpc('get_invitation_preview', { p_token: token })
  const preview = Array.isArray(data) ? data[0] : data
  return (
    <main className="mx-auto max-w-md space-y-4 p-6">
      <h1 className="text-xl font-semibold">Workspace invitation</h1>
      {!preview ? <p>This invitation is invalid or has expired.</p> : (
        <form action={accept} className="space-y-3 rounded-xl bg-white p-4 shadow">
          <p>You have been invited to join <strong>{preview.organisation_name ?? 'a workspace'}</strong>.</p>
          {failed && <p role="alert" className="text-sm text-red-700">Could not accept this invitation. It may be for a different email address.</p>}
          <input type="hidden" name="token" value={token} />
          <button className="rounded bg-indigo-600 px-4 py-2 font-medium text-white">Accept invitation</button>
        </form>
      )}
    </main>
  )
}
