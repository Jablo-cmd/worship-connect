/** The music-rights policy a church accepts before it may store lyrics. VERSION must equal private.music_rights_policy_version() in the database:
 *  change both together, and everyone responsible for rights is asked to accept again.
 *  NOTE: this wording is a working draft. It needs review by someone qualified in copyright law in the countries where churches use it (D-040). */
export const POLICY_VERSION = 'v1'
export const POLICY_TITLE = 'Music rights: your church\'s responsibility'
export const POLICY_POINTS = [
  'Fellowship Divine does not check, grant or verify any copyright licence or permission. It records what your church tells it.',
  'You may store the lyrics of a song here only if your church has the right to do so: the song is your own work, it is in the public domain, your church holds a licence that covers storing and displaying the words (for example from CCLI or another licensing body, within its terms), or the rights holder has given written permission.',
  'A licence does not automatically cover every use. Check what yours allows (for example printing, projecting, or showing words to members on their own devices) before you switch storage on.',
  'Switch storage on one song at a time, only after you have recorded the rights basis and, for a licence or permission, its reference.',
  'Members see the lyrics only while storage is on for that song. The copyright notice you record is shown with the words everywhere they appear.',
  'If a rights holder asks you to remove a song, or your licence ends, switch storage off and remove the stored lyrics. Switching it off hides them from members straight away.',
  'Your acceptance is recorded with your name, the date and this version of the policy.',
] as const

export const BASIS_NEEDS_REFERENCE = ['licensed_ccli', 'licensed_other', 'permission_granted']

/** Why lyrics cannot be switched on yet (the database enforces the same rules). Empty = ready. */
export function storageBlockers(basis: string, licenceReference: string | null, accepted: boolean): string[] {
  const out: string[] = []
  if (!accepted) out.push('Accept the music-rights policy above.')
  if (basis === 'unknown') out.push('Record the rights basis for this song (above), then save.')
  else if (BASIS_NEEDS_REFERENCE.includes(basis) && !(licenceReference ?? '').trim()) out.push('Add the licence or permission reference (above), then save.')
  return out
}

export function rightsError(e: { message: string; code?: string }): string {
  if (e.message.includes('policy_not_accepted')) return 'Accept the current music-rights policy first.'
  if (e.message.includes('rights_basis_required')) return 'Record the rights basis for this song first.'
  if (e.message.includes('licence_reference_required')) return 'Add the licence or permission reference first.'
  if (e.message.includes('storage_not_allowed')) return 'Lyrics storage is not switched on for this song.'
  if (e.message.includes('too_long')) return 'Each section\'s lyrics can be up to 4000 characters.'
  if (e.code === '42501') return 'You do not have permission to do that.'
  if (e.code === '23514') return 'Check the text length (1 to 4000 characters per section).'
  return 'Something went wrong. Please try again.'
}

export type LyricRow = {
  item_position: number; song_id: string; song_title: string; section_position: number; label: string | null; section_type: string; repeat_count: number; body: string
  copyright_holder: string | null; copyright_year: number | null; publisher: string | null; licence_reference: string | null; attribution_text: string | null
}
export type MyRights = { policy_version: string; accepted: boolean; can_manage_rights: boolean; can_manage_music: boolean }

/** The copyright notice shown with lyrics: whatever the church recorded, joined in a fixed order. */
export function notice(r: Pick<LyricRow, 'copyright_holder' | 'copyright_year' | 'publisher' | 'licence_reference' | 'attribution_text'>): string {
  const parts = [
    r.copyright_holder ? `© ${[r.copyright_year, r.copyright_holder].filter(Boolean).join(' ')}` : r.copyright_year ? `© ${r.copyright_year}` : '',
    r.publisher ? `Published by ${r.publisher}` : '', r.licence_reference ? `Licence: ${r.licence_reference}` : '', r.attribution_text ?? '',
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : 'Used under the church\'s own rights record.'
}
