import { CHURCH_FEATURES } from '@/lib/features'
import { SPACES, SPACE_LABEL, getWorkspace } from '@/lib/workspace'
import { PageHero } from '@/components/page-hero'
import { StructureSection, type Item, type ParentOpt } from './section'

type Rec = { id: string; name: string; campus_id?: string | null; ministry_id?: string | null; department_id?: string | null; category?: string | null; space?: string; code?: string | null }
const CATEGORIES = ['band','vocal','choir','orchestra','sound','lighting','media','projection','livestream','stage','hospitality','prayer','administration','other']

export default async function StructurePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { supabase, ws } = await getWorkspace(slug)
  const org = ws.organisation_id
  const get = async (t: string, cols: string) =>
    ((await supabase.from(t).select(cols).eq('organisation_id', org).is('archived_at', null).order('name')).data ?? []) as unknown as Rec[]
  const [campuses, ministries, departments, teams] = await Promise.all([
    get('campuses', 'id,name'), get('ministries', 'id,name,campus_id'), get('departments', 'id,name,category,space,code,ministry_id,campus_id'), get('teams', 'id,name,category,department_id,ministry_id,campus_id'),
  ])
  const nameOf = new Map([...campuses, ...ministries, ...departments].map((r) => [r.id, r.name]))
  const label = (r: Rec) => { const id = r.department_id ?? r.ministry_id ?? r.campus_id; return id ? nameOf.get(id) : undefined }
  const items = (rs: Rec[], withCat = false): Item[] => rs.map((r) => ({ id: r.id, name: r.name, parentLabel: label(r), category: withCat ? r.category : undefined, space: r.space ? (SPACE_LABEL[r.space] ?? r.space) : undefined, code: r.code }))
  const opt = (letter: string, group: string, rs: Rec[]): ParentOpt[] => rs.map((r) => ({ value: `${letter}:${r.id}`, label: r.name, group }))
  return (
    <div className="space-y-4">
      <PageHero compact tone="amber" icon="gear" title="Set-up" text="Create the teams and departments for your music ministry." />
      {CHURCH_FEATURES && <StructureSection slug={slug} kind="campuses" title="Campuses" noun="campus" items={items(campuses)} />}
      {CHURCH_FEATURES && <StructureSection slug={slug} kind="ministries" title="Ministries" noun="ministry" items={items(ministries)} parents={opt('c', 'Campuses', campuses)} />}
      <StructureSection slug={slug} kind="departments" title="Departments" noun="department" items={items(departments, true)} categories={CATEGORIES}
        spaces={SPACES.filter((v) => CHURCH_FEATURES || v === 'music').map((v) => ({ value: v, label: SPACE_LABEL[v] }))}
        parents={CHURCH_FEATURES ? [...opt('m', 'Ministries', ministries), ...opt('c', 'Campuses', campuses)] : []} />
      <StructureSection slug={slug} kind="teams" title="Teams" noun="team" items={items(teams, true)} categories={CATEGORIES}
        parents={[...opt('d', 'Departments', departments.filter((d) => CHURCH_FEATURES || d.space === 'music')), ...(CHURCH_FEATURES ? [...opt('m', 'Ministries', ministries), ...opt('c', 'Campuses', campuses)] : [])]} />
    </div>
  )
}
