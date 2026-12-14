import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { AddChurchForm, NewLinkForm } from './forms'

type Church = { organisation_id: string; name: string; slug: string; created_at: string; has_owner: boolean; claim_email: string | null; claim_expires_at: string | null }

/** Platform administrators only. Everyone else is sent away; the database refuses the calls anyway. */
export default async function PlatformPage() {
  const supabase = await createClient()
  const { data: isAdmin } = await supabase.rpc('is_platform_admin')
  if (!isAdmin) redirect('/workspaces')
  const { data, error } = await supabase.rpc('platform_list_churches')
  if (error) redirect('/workspaces')                        // support-level staff can sign in but cannot add churches
  const churches = (data ?? []) as Church[]
  const zones = (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone')
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-indigo-700">All churches</h1>
        <Link href="/workspaces" className="text-sm text-indigo-700">&larr; Back</Link>
      </header>
      <AddChurchForm zones={zones} defaultZone="Africa/Johannesburg" />
      <section className="space-y-2">
        <h2 className="font-semibold">Organisations on WorshipSphere ({churches.length})</h2>
        <ul className="space-y-2">
          {churches.map((c) => (
            <li key={c.organisation_id} className="space-y-2 rounded-xl bg-white p-4 shadow">
              <p className="font-medium">{c.name} <span className="text-sm text-slate-500">· added {new Date(c.created_at).toLocaleDateString()}</span></p>
              {c.has_owner
                ? <p className="text-sm text-emerald-700">Has an owner{c.claim_email ? ` (${c.claim_email})` : ''}</p>
                : <>
                    <p className="text-sm text-amber-700">Waiting for {c.claim_email ?? 'an owner'} to open their link{c.claim_expires_at ? ` (expires ${new Date(c.claim_expires_at).toLocaleDateString()})` : ' (link expired or replaced)'}.</p>
                    <NewLinkForm org={c.organisation_id} church={c.name} email={c.claim_email ?? ''} />
                  </>}
            </li>
          ))}
          {!churches.length && <li className="text-slate-600">No churches yet. Add the first one above.</li>}
        </ul>
      </section>
    </main>
  )
}
