import type { SupabaseClient } from '@supabase/supabase-js'
import { CHURCH_FEATURES } from '@/lib/features'

export type ScopeType = 'organisation' | 'campus' | 'ministry' | 'department' | 'team'
export type ScopeOpt = { value: string; type: Exclude<ScopeType, 'organisation'>; label: string }

const TABLES = [['campus', 'campuses'], ['ministry', 'ministries'], ['department', 'departments'], ['team', 'teams']] as const
export const SCOPE_TYPES: ScopeType[] = ['organisation', 'campus', 'ministry', 'department', 'team']

/** Loads the active structure items usable as role scopes, as "<type>:<uuid>" options. */
export async function loadScopes(supabase: SupabaseClient, org: string): Promise<ScopeOpt[]> {
  const wanted = TABLES.filter(([type]) => CHURCH_FEATURES || (type !== 'campus' && type !== 'ministry'))
  const lists = await Promise.all(wanted.map(async ([type, table]) => {
    const { data } = await supabase.from(table).select('id,name').eq('organisation_id', org).is('archived_at', null).order('name')
    return ((data ?? []) as { id: string; name: string }[]).map((r) => ({ value: `${type}:${r.id}`, type, label: r.name }))
  }))
  return lists.flat()
}

/** Parses "organisation" or "<type>:<uuid>" from a form/picker. Returns null if malformed; the database still enforces access. */
export function parseScope(v: string): { type: ScopeType; id: string | null } | null {
  if (v === 'organisation') return { type: 'organisation', id: null }
  const [type, id] = v.split(':')
  if (!id || !SCOPE_TYPES.includes(type as ScopeType) || type === 'organisation') return null
  return { type: type as ScopeType, id }
}
