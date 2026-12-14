'use client'
import { useKeepInput } from '@/lib/use-keep-input'
import { useActionState } from 'react'
import { saveProfile } from './actions'

export type Profile = { display_name: string; craft: string; home_campus_id: string | null; phone: string; contact_email: string; preferred_method: string }
const input = 'mt-1 w-full rounded border border-slate-300 px-3 py-2'

export function ProfileForm({ slug, profile, campuses }: { slug: string; profile: Profile; campuses: { id: string; name: string }[] }) {
  const [state, action] = useActionState(saveProfile.bind(null, slug), undefined)
  const { onSubmit, pending } = useKeepInput(action)
  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded-xl bg-white p-4 shadow">
      <label className="block text-sm">Display name
        <input name="display_name" required maxLength={100} defaultValue={profile.display_name} className={input} /></label>
      <label className="block text-sm">What you sing or play
        <input name="craft" maxLength={120} defaultValue={profile.craft} placeholder="e.g. Background Vocal / Lead Singer, Alto  ·  Bass Guitar  ·  FOH Engineer" className={input} />
        <span className="text-xs text-slate-500">Shown next to your name so everyone knows your part.</span></label>
      {campuses.length > 0 && (
        <label className="block text-sm">Home campus
          <select name="home_campus" defaultValue={profile.home_campus_id ?? ''} className={input}>
            <option value="">(none)</option>{campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
      )}
      <fieldset className="space-y-3 border-t border-slate-100 pt-3">
        <legend className="text-sm font-medium">Contact details <span className="font-normal text-slate-500">(only leaders who may contact you can see these)</span></legend>
        <label className="block text-sm">Phone<input name="phone" type="tel" maxLength={40} defaultValue={profile.phone} className={input} /></label>
        <label className="block text-sm">Contact email<input name="contact_email" type="email" defaultValue={profile.contact_email} className={input} /></label>
        <label className="block text-sm">Preferred contact method
          <select name="preferred_method" defaultValue={profile.preferred_method} className={input}>
            <option value="">(no preference)</option><option value="in_app">In the app</option><option value="email">Email</option><option value="phone">Phone</option><option value="whatsapp">WhatsApp</option>
          </select></label>
      </fieldset>
      {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="text-sm text-emerald-700">Saved.</p>}
      <button disabled={pending} className="rounded bg-indigo-600 px-4 py-2 font-medium text-white disabled:opacity-60">Save</button>
    </form>
  )
}
