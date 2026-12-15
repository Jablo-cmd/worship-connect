import Link from 'next/link'
import { PageHero, HeroLink, HeroChip } from '@/components/page-hero'
import { getWorkspace } from '@/lib/workspace'

type TeamRec = { id: string; name: string; category: string; department_id: string | null; ministry_id: string | null; campus_id: string | null }

export default async function TeamsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const [teams, deps, tms] = await Promise.all([
    supabase.from('teams').select('id,name,category,department_id,ministry_id,campus_id').eq('organisation_id', org).is('archived_at', null).order('name'),
    supabase.from('departments').select('id,name').eq('organisation_id', org),
    supabase.from('team_memberships').select('team_id').eq('organisation_id', org).eq('status', 'active'),
  ])
  const depName = new Map(((deps.data ?? []) as { id: string; name: string }[]).map((d) => [d.id, d.name]))
  const counts = new Map<string, number>()
  for (const r of (tms.data ?? []) as { team_id: string }[]) counts.set(r.team_id, (counts.get(r.team_id) ?? 0) + 1)
  const list = (teams.data ?? []) as TeamRec[]
  return (
    <section className="space-y-3">
      <PageHero compact tone="amber" icon="star" title={<>Teams ({list.length})</>} text="Choir, band, tech and every other team." />
      <ul className="space-y-2">
        {list.map((t) => (
          <li key={t.id}>
            <Link href={`/w/${slug}/teams/${t.id}`} className="flex items-center justify-between rounded-xl bg-white p-4 shadow hover:bg-slate-50">
              <span><span className="font-medium text-indigo-700">{t.name}</span>
                <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{t.category}</span>
                {t.department_id && <span className="ml-2 text-xs text-slate-500">in {depName.get(t.department_id)}</span>}</span>
              <span className="text-sm text-slate-500">{counts.get(t.id) ?? 0} active</span>
            </Link>
          </li>
        ))}
        {!list.length && <li className="text-slate-600">No teams yet. Create them on the Structure tab.</li>}
      </ul>
    </section>
  )
}
