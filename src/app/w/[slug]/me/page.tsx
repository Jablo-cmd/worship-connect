import { getMyMembership, getMyOracle, getWorkspace } from '@/lib/workspace'
import { ProfileForm } from './profile-form'

export default async function MyProfile({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const me = await getMyMembership(supabase, org)
  const oracle = me ? await getMyOracle(supabase, me.id, ws.organisation_id) : null
  const [contact, campuses, teams] = await Promise.all([
    supabase.from('membership_contacts').select('phone,contact_email,preferred_method').eq('membership_id', me?.id ?? '').maybeSingle(),
    supabase.from('campuses').select('id,name').eq('organisation_id', org).is('archived_at', null).order('name'),
    supabase.from('team_memberships').select('team_id,status').eq('membership_id', me?.id ?? '').eq('status', 'active'),
  ])
  const c = (contact.data ?? {}) as { phone?: string | null; contact_email?: string | null; preferred_method?: string | null }
  return (
    <section className="space-y-4">
      <h1 className="text-xl font-semibold">My profile</h1>
      {oracle && <p className="text-sm text-slate-600">Your member number in {ws.name}: <span className="font-mono text-base font-semibold text-slate-900">{oracle}</span>. The letters at the front show your department. Quote it when a leader asks for your number. It is not a password.</p>}
      <p className="text-sm text-slate-600">Your name and contact details in <strong>{ws.name}</strong>. You are on {(teams.data ?? []).length} active {(teams.data ?? []).length === 1 ? 'team' : 'teams'}.</p>
      <ProfileForm slug={slug} campuses={(campuses.data ?? []) as { id: string; name: string }[]}
        profile={{ display_name: me?.display_name ?? '', craft: me?.craft ?? '', home_campus_id: me?.home_campus_id ?? null, phone: c.phone ?? '', contact_email: c.contact_email ?? '', preferred_method: c.preferred_method ?? '' }} />
    </section>
  )
}
