'use client'
import { useEffect, useMemo, useState } from 'react'
import { buildAudiences, EMPTY_PICK, VOICE_LABEL, VOICE_PARTS, type AudienceRow, type Pick } from '@/lib/audience'
import { previewAudience } from './actions'

type Opt = { id: string; name: string }
const box = 'rounded-lg border border-slate-200 p-3 space-y-2'
const chip = 'flex items-center gap-2 text-sm'

/**
 * "Who is this rehearsal for?" One rehearsal, any mix of: everyone, teams, parts of teams (voice parts / instruments), named people.
 * It shows how many people the choice reaches BEFORE anything is saved or sent, and asks for an explicit confirmation before notifying everyone.
 * It writes hidden form fields (audiences, owner_team, confirm_all) so it works inside a normal form, and reports the rows to a parent if asked.
 */
export function AudiencePicker({ slug, teams, people, instruments, canOrg, initial = EMPTY_PICK, onRows }: {
  slug: string; teams: Opt[]; people: Opt[]; instruments: string[]; canOrg: boolean; initial?: Pick; onRows?: (rows: AudienceRow[], everyone: boolean, confirmed: boolean) => void
}) {
  const [pick, setPick] = useState<Pick>(initial)
  const [instText, setInstText] = useState(initial.instruments.join(', '))
  const [find, setFind] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [preview, setPreview] = useState<{ invited?: number; sample?: string[]; error?: string } | null>(null)
  const rows = useMemo(() => buildAudiences(pick), [pick])
  const owner = pick.everyone ? null : pick.teams[0] ?? null
  const key = JSON.stringify(rows)
  useEffect(() => { onRows?.(rows, pick.everyone, confirmed) }, [key, pick.everyone, confirmed]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!rows.length) { setPreview({ invited: 0, sample: [] }); return }
    let live = true
    const t = setTimeout(async () => { const r = await previewAudience(slug, owner, rows); if (live) setPreview(r) }, 250)
    return () => { live = false; clearTimeout(t) }
  }, [key, owner, slug]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (k: 'teams' | 'voiceParts' | 'people', v: string) => setPick((p) => ({ ...p, [k]: p[k].includes(v) ? p[k].filter((x) => x !== v) : [...p[k], v] }))
  const shown = people.filter((p) => !find || p.name.toLowerCase().includes(find.toLowerCase())).slice(0, 60)
  return (
    <fieldset className="space-y-3" data-testid="audience-picker">
      <legend className="text-sm font-medium">Who is this rehearsal for?</legend>
      <input type="hidden" name="audiences" value={key} />
      <input type="hidden" name="owner_team" value={owner ?? ''} />
      {canOrg && (
        <label className={chip}><input type="checkbox" data-testid="aud-everyone" checked={pick.everyone} onChange={(e) => { setPick((p) => ({ ...p, everyone: e.target.checked })); setConfirmed(false) }} /> Everyone in the organisation</label>
      )}
      <div className={`${box} ${pick.everyone ? 'opacity-50' : ''}`}>
        <p className="text-xs font-medium text-slate-600">Teams (choose one or more)</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {teams.length === 0 && <p className="text-sm text-slate-500">No teams yet. Add a team under Teams first.</p>}
          {teams.map((t) => <label key={t.id} className={chip}><input type="checkbox" disabled={pick.everyone} checked={pick.teams.includes(t.id)} onChange={() => toggle('teams', t.id)} data-testid={`aud-team-${t.name}`} /> {t.name}</label>)}
        </div>
        <p className="pt-1 text-xs font-medium text-slate-600">Only these voice parts or instruments (optional; inside the chosen teams)</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {VOICE_PARTS.map((v) => <label key={v} className={chip}><input type="checkbox" disabled={pick.everyone} checked={pick.voiceParts.includes(v)} onChange={() => toggle('voiceParts', v)} data-testid={`aud-voice-${v}`} /> {VOICE_LABEL[v]}</label>)}
        </div>
        <label className="block text-sm">Instruments (separate with commas)
          <input list="aud-inst" disabled={pick.everyone} value={instText} onChange={(e) => { setInstText(e.target.value); setPick((p) => ({ ...p, instruments: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })) }} placeholder="e.g. Drums, Piano" className="mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          <datalist id="aud-inst">{instruments.map((i) => <option key={i} value={i} />)}</datalist>
        </label>
      </div>
      <details className={box}>
        <summary className="cursor-pointer text-sm font-medium">Add specific people{pick.people.length ? ` (${pick.people.length})` : ''}</summary>
        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search by name" aria-label="Search people" className="mt-2 block w-full rounded border border-slate-300 px-3 py-2 text-sm" />
        <div className="mt-2 max-h-40 space-y-1 overflow-y-auto">{shown.map((p) => <label key={p.id} className={chip}><input type="checkbox" checked={pick.people.includes(p.id)} onChange={() => toggle('people', p.id)} /> {p.name}</label>)}</div>
      </details>
      <p role="status" aria-live="polite" data-testid="audience-preview" className="rounded bg-indigo-50 p-2 text-sm text-indigo-900">
        {preview?.error ? preview.error : preview == null ? 'Working out who this reaches…' : preview.invited === 0 ? 'Nobody is selected yet.' :
          <><strong>{preview.invited}</strong> {preview.invited === 1 ? 'person' : 'people'} will be invited{preview.sample?.length ? <> (for example {preview.sample.slice(0, 3).join(', ')}{(preview.invited ?? 0) > 3 ? '…' : ''})</> : null}.</>}
      </p>
      {pick.everyone && (
        <label className={`${chip} font-medium text-amber-900`}><input type="checkbox" name="confirm_all" value="yes" required checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} data-testid="aud-confirm" /> I understand everyone in the organisation will be notified.</label>
      )}
    </fieldset>
  )
}
