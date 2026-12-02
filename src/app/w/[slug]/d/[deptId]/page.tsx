import Link from 'next/link'
import { notFound } from 'next/navigation'
import { SPACE_LABEL, getWorkspace } from '@/lib/workspace'

type Roster = { membership_id: string; display_name: string; team_names: string[] }

/** One department's own space. The same page serves every department; `space` decides which tools it offers.
 *  Access is the database's decision: department members and structure managers get rows, everyone else gets nothing. */
export default async function DepartmentSpace({ params }: { params: Promise<{ slug: string; deptId: string }> }) {
  const { slug, deptId } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const [{ data: tiles }, roster] = await Promise.all([
    supabase.rpc('my_departments', { p_org: ws.organisation_id }),
    supabase.rpc('department_roster', { p_dept: deptId }),
  ])
  const dept = ((tiles ?? []) as { department_id: string; name: string; space: string; description: string | null }[]).find((d) => d.department_id === deptId)
  if (!dept || roster.error) notFound()
  const people = (roster.data ?? []) as Roster[]
  const { data: teams } = await supabase.from('teams').select('id,name').eq('organisation_id', ws.organisation_id).eq('department_id', deptId).is('archived_at', null).order('name')

  return (
    <div className="space-y-4">
      <div>
        <Link href={`/w/${slug}`} className="text-sm text-indigo-700">&larr; All departments</Link>
        <h1 className="text-xl font-semibold">{dept.name} <span className="ml-1 rounded bg-slate-100 px-2 py-0.5 text-xs font-normal text-slate-600">{SPACE_LABEL[dept.space] ?? dept.space}</span></h1>
        {dept.description && <p className="text-sm text-slate-600">{dept.description}</p>}
      </div>

      {dept.space === 'music' ? (
        <section aria-labelledby="h-tools" className="space-y-2 rounded-xl bg-white p-4 shadow">
          <h2 id="h-tools" className="font-semibold">Tools</h2>
          <ul className="space-y-1 text-sm">
            <li><Link href={`/w/${slug}/services`} className="font-medium text-indigo-700">Services and setlists</Link><span className="text-slate-600"> — plan the programme, pick songs and keys, publish to members</span></li>
            <li><Link href={`/w/${slug}/rehearsals`} className="font-medium text-indigo-700">Rehearsals</Link><span className="text-slate-600"> — practice plans, who is coming, attendance and practice tasks</span></li>
            <li><Link href={`/w/${slug}/songs`} className="font-medium text-indigo-700">Song library</Link><span className="text-slate-600"> — songs, keys, arrangements and copyright records</span></li>
          </ul>
        </section>
      ) : (
        <section aria-labelledby="h-tools" className="space-y-1 rounded-xl border border-dashed border-slate-300 bg-white p-4">
          <h2 id="h-tools" className="font-semibold">Tools</h2>
          <p className="text-sm text-slate-600">{dept.name} has no tools yet. This space already has its own people and its own sign-in protection; features for {(SPACE_LABEL[dept.space] ?? 'this department').toLowerCase()} will be added here later.</p>
        </section>
      )}

      <section aria-labelledby="h-teams" className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h2 id="h-teams" className="font-semibold">Teams</h2>
        {!(teams ?? []).length && <p className="text-sm text-slate-600">No teams yet. Add a team under this department in Structure, then add people to it.</p>}
        <ul className="flex flex-wrap gap-2">
          {((teams ?? []) as { id: string; name: string }[]).map((t) => (
            <li key={t.id}><Link href={`/w/${slug}/teams/${t.id}`} className="rounded-full bg-indigo-50 px-3 py-1 text-sm text-indigo-800">{t.name}</Link></li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="h-people" className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h2 id="h-people" className="font-semibold">People ({people.length})</h2>
        {!people.length && <p className="text-sm text-slate-600">Nobody has been added yet.</p>}
        <ul className="divide-y divide-slate-100">
          {people.map((p) => (
            <li key={p.membership_id} className="py-2 text-sm">
              <span className="font-medium">{p.display_name}</span>
              {p.team_names.length > 0 && <span className="ml-2 text-slate-500">{p.team_names.join(', ')}</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
