// Who is a rehearsal for? The picker (UI) and the database (rehearsal_audiences, M-068) share this JSON shape.
export const VOICE_PARTS = ['lead', 'soprano', 'alto', 'tenor', 'bass', 'harmony', 'other'] as const
export type VoicePart = (typeof VOICE_PARTS)[number]
export const VOICE_LABEL: Record<string, string> = { lead: 'Lead', soprano: 'Soprano', alto: 'Alto', tenor: 'Tenor', bass: 'Bass', harmony: 'Harmony', other: 'Other' }

export type AudienceRow =
  | { kind: 'organisation' }
  | { kind: 'team'; team_id: string }
  | { kind: 'voice_part'; voice_part: string; team_id?: string }
  | { kind: 'instrument'; instrument: string; team_id?: string }
  | { kind: 'member'; membership_id: string }

/** What the person ticked in the picker. */
export type Pick = { everyone: boolean; teams: string[]; voiceParts: string[]; instruments: string[]; people: string[] }
export const EMPTY_PICK: Pick = { everyone: false, teams: [], voiceParts: [], instruments: [], people: [] }

const uniq = <T,>(xs: T[]) => [...new Set(xs)]
const clean = (xs: string[]) => uniq(xs.map((x) => x.trim()).filter(Boolean))

/**
 * Turns the picker into audience rows.
 *  - "Everyone" means the whole organisation (other choices add nothing, except named people which are harmless duplicates and are dropped).
 *  - Teams alone = those teams.
 *  - Parts (voice parts / instruments) NARROW the chosen teams: "Choir + Soprano" = the sopranos of the Choir. With no team chosen they mean that
 *    part across the whole organisation, which only organisation-level managers may do (the database enforces it).
 *  - Named people are always added on top.
 */
export function buildAudiences(p: Pick): AudienceRow[] {
  const people = clean(p.people), teams = clean(p.teams), vps = clean(p.voiceParts).filter((v) => (VOICE_PARTS as readonly string[]).includes(v)), ins = clean(p.instruments)
  if (p.everyone) return [{ kind: 'organisation' }]
  const rows: AudienceRow[] = []
  if (vps.length || ins.length) {
    if (teams.length) for (const t of teams) { for (const v of vps) rows.push({ kind: 'voice_part', voice_part: v, team_id: t }); for (const i of ins) rows.push({ kind: 'instrument', instrument: i, team_id: t }) }
    else { for (const v of vps) rows.push({ kind: 'voice_part', voice_part: v }); for (const i of ins) rows.push({ kind: 'instrument', instrument: i }) }
  } else for (const t of teams) rows.push({ kind: 'team', team_id: t })
  for (const m of people) rows.push({ kind: 'member', membership_id: m })
  return rows
}

/** The reverse, for editing an existing rehearsal's audience. */
export function pickFromRows(rows: { kind: string; team_id?: string | null; voice_part?: string | null; instrument?: string | null; membership_id?: string | null }[]): Pick {
  const p: Pick = { everyone: false, teams: [], voiceParts: [], instruments: [], people: [] }
  for (const r of rows) {
    if (r.kind === 'organisation') p.everyone = true
    else if (r.kind === 'team' && r.team_id) p.teams.push(r.team_id)
    else if (r.kind === 'voice_part' && r.voice_part) { p.voiceParts.push(r.voice_part); if (r.team_id) p.teams.push(r.team_id) }
    else if (r.kind === 'instrument' && r.instrument) { p.instruments.push(r.instrument); if (r.team_id) p.teams.push(r.team_id) }
    else if (r.kind === 'member' && r.membership_id) p.people.push(r.membership_id)
  }
  return { everyone: p.everyone, teams: uniq(p.teams), voiceParts: uniq(p.voiceParts), instruments: uniq(p.instruments), people: uniq(p.people) }
}

/** One line a person can read: "Choir sopranos, plus 2 people". */
export function describeAudience(rows: AudienceRow[], teamName: (id: string) => string, personName: (id: string) => string): string {
  if (!rows.length) return 'Nobody is invited yet'
  const parts: string[] = []
  const people = rows.filter((r) => r.kind === 'member')
  if (rows.some((r) => r.kind === 'organisation')) parts.push('Everyone in the organisation')
  for (const r of rows) {
    if (r.kind === 'team') parts.push(teamName(r.team_id))
    else if (r.kind === 'voice_part') parts.push(`${r.team_id ? teamName(r.team_id) + ' ' : ''}${(VOICE_LABEL[r.voice_part] ?? r.voice_part).toLowerCase()}s`)
    else if (r.kind === 'instrument') parts.push(`${r.team_id ? teamName(r.team_id) + ' ' : ''}${r.instrument.toLowerCase()} players`)
  }
  if (people.length) parts.push(people.length <= 2 ? people.map((r) => personName((r as { membership_id: string }).membership_id)).join(' and ') : `${people.length} named people`)
  return parts.join(', ')
}

export function parseAudiences(json: string): AudienceRow[] | null {
  try {
    const v = JSON.parse(json)
    if (!Array.isArray(v) || v.length > 50) return null
    return v as AudienceRow[]
  } catch { return null }
}
