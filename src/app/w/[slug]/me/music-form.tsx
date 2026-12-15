'use client'
import { useActionState } from 'react'
import { VOICE_LABEL, VOICE_PARTS } from '@/lib/audience'
import { saveMusicProfile } from './actions'

const input = 'mt-1 block w-full rounded border border-slate-300 px-3 py-2 text-sm'

export function MusicProfileForm({ slug, voice, primaryVoice, instruments, primaryInstrument, craft }: { slug: string; voice: string[]; primaryVoice: string; instruments: string[]; primaryInstrument: string; craft: string }) {
  const [state, action, pending] = useActionState(saveMusicProfile.bind(null, slug), undefined)
  // Answered once, when the account was created. After that this is a read-only summary: nothing here is meant to be fixed later.
  if (voice.length > 0 || instruments.length > 0) {
    return (
      <section className="space-y-2 rounded-xl bg-white p-4 shadow" data-testid="music-summary">
        <h2 className="font-semibold">What you do</h2>
        {craft && <p className="text-sm text-slate-800">{craft}</p>}
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {voice.length > 0 && <div><dt className="text-slate-500">Voice part(s)</dt><dd className="font-medium">{voice.map((v) => (VOICE_LABEL[v] ?? v) + (v === primaryVoice ? ' (main)' : '')).join(', ')}</dd></div>}
          {instruments.length > 0 && <div><dt className="text-slate-500">Instrument(s)</dt><dd className="font-medium">{instruments.map((i) => i + (i.toLowerCase() === primaryInstrument.toLowerCase() ? ' (main)' : '')).join(', ')}</dd></div>}
        </dl>
        <p className="text-xs text-slate-500">You gave these when you created your account. Your leaders use them to invite the right people.</p>
      </section>
    )
  }
  return (
    <form action={action} className="space-y-3 rounded-xl bg-white p-4 shadow" data-testid="music-form">
      <h2 className="font-semibold">Tell us what you do</h2>
      <p className="text-sm text-slate-600">Your account was made before we asked at sign-up, so please answer once here. Your leaders use this to invite the right people, for example only the altos or only the drummers.</p>
      <fieldset><legend className="text-sm font-medium">Voice part(s)</legend>
        <div className="mt-1 flex flex-wrap gap-3">{VOICE_PARTS.map((v) => <label key={v} className="flex items-center gap-1 text-sm"><input type="checkbox" name="voice" value={v} defaultChecked={voice.includes(v)} data-testid={`voice-${v}`} /> {VOICE_LABEL[v]}</label>)}</div>
      </fieldset>
      <label className="block text-sm">Main voice part
        <select name="primary_voice" defaultValue={primaryVoice} className={input}><option value="">(none)</option>{VOICE_PARTS.map((v) => <option key={v} value={v}>{VOICE_LABEL[v]}</option>)}</select></label>
      <label className="block text-sm">Instruments (separate with commas)
        <input name="instruments" defaultValue={instruments.join(', ')} maxLength={400} placeholder="e.g. Piano, Drums" data-testid="instruments" className={input} /></label>
      <label className="block text-sm">Main instrument
        <input name="primary_instrument" defaultValue={primaryInstrument} maxLength={60} className={input} /></label>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-green-700">Saved.</p>}
      <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">Save</button>
    </form>
  )
}
