import { CHURCH_FEATURES } from '@/lib/features'
import { getMyMembership, getMyOracle, getWorkspace } from '@/lib/workspace'
import { PageHero, HeroLink, HeroChip } from '@/components/page-hero'
import { ProfileForm } from './profile-form'
import { MusicProfileForm } from './music-form'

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
  const [vpRes, inRes] = me ? await Promise.all([
    supabase.from('member_voice_parts').select('voice_part,is_primary').eq('membership_id', me.id),
    supabase.from('member_instruments').select('instrument,is_primary').eq('membership_id', me.id),
  ]) : [{ data: [] }, { data: [] }]
  const vps = (vpRes.data ?? []) as { voice_part: string; is_primary: boolean }[]
  const ins = (inRes.data ?? []) as { instrument: string; is_primary: boolean }[]
  const c = (contact.data ?? {}) as { phone?: string | null; contact_email?: string | null; preferred_method?: string | null }
  return (
    <section className="space-y-4">
      <PageHero compact tone="sky" icon="user" title="My profile" text="What you do, and your contact details." />
      {oracle && <p className="text-sm text-slate-600">Your member number in {ws.name}: <span className="font-mono text-base font-semibold text-slate-900">{oracle}</span>. The letters at the front show your department. Quote it when a leader asks for your number. It is not a password.</p>}
      <p className="text-sm text-slate-600">Your name and contact details in <strong>{ws.name}</strong>. You are on {(teams.data ?? []).length} active {(teams.data ?? []).length === 1 ? 'team' : 'teams'}.</p>
      <ProfileForm slug={slug} campuses={CHURCH_FEATURES ? (campuses.data ?? []) as { id: string; name: string }[] : []}
        profile={{ display_name: me?.display_name ?? '', craft: me?.craft ?? '', home_campus_id: me?.home_campus_id ?? null, phone: c.phone ?? '', contact_email: c.contact_email ?? '', preferred_method: c.preferred_method ?? '' }} />
      <MusicProfileForm slug={slug} craft={me?.craft ?? ''} voice={vps.map((v) => v.voice_part)} primaryVoice={vps.find((v) => v.is_primary)?.voice_part ?? ''} instruments={ins.map((i) => i.instrument)} primaryInstrument={ins.find((i) => i.is_primary)?.instrument ?? ''} />
    </section>
  )
}
