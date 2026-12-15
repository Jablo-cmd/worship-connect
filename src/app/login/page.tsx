'use client'
import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/browser'
import { SupportContact } from '@/components/support-contact'
import { BrandLockup } from '@/components/brand/logo'
import { VOICE_LABEL, VOICE_PARTS } from '@/lib/audience'

const field = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5'
const DOES = [['sing', 'I sing'], ['play', 'I play an instrument'], ['tech', 'I do sound, media or tech'], ['lead', 'I lead a choir or band']] as const

function LoginForm() {
  const router = useRouter()
  const params = useSearchParams()
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Questions asked once, at sign-up: they fill the profile in every group this person joins.
  const [fullName, setFullName] = useState('')
  const [does, setDoes] = useState<string[]>([])
  const [voice, setVoice] = useState<string[]>([])
  const [primaryVoice, setPrimaryVoice] = useState('')
  const [instruments, setInstruments] = useState('')
  const [primaryInstrument, setPrimaryInstrument] = useState('')
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const next = params.get('next')
  const dest = next && next.startsWith('/') && !next.startsWith('//') ? next : '/workspaces'

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null)
    const supabase = createClient()
    if (mode === 'reset') {
      // The same answer whether or not the address has an account, so nobody can use this box to find out who is registered.
      await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${location.origin}/reset-password` })
      setMsg('If that address has an account, we have sent a link to it. Open the e-mail on this same device and press the link to choose a new password.')
      setBusy(false); return
    }
    if (mode === 'signin') {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setMsg('That email and password do not match. Please try again.')
      else {
        // A person who already has an authenticator app is asked for the code now, as part of signing in.
        const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
        router.replace(aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2' ? `/mfa?next=${encodeURIComponent(dest)}` : dest)
        router.refresh()
      }
    } else {
      const name = fullName.trim()
      const singing = does.includes('sing'), playing = does.includes('play')
      const inst = [...new Set(instruments.split(',').map((x) => x.trim()).filter(Boolean))].slice(0, 12)
      if (!name) { setMsg('Please type your name.'); setBusy(false); return }
      if (!does.length) { setMsg('Tell us what you do: tick at least one.'); setBusy(false); return }
      if (singing && !voice.length) { setMsg('Tick your voice part (or “Other”).'); setBusy(false); return }
      if (playing && !inst.length) { setMsg('Type the instrument(s) you play.'); setBusy(false); return }
      if (inst.some((x) => x.length > 60)) { setMsg('Each instrument name can be up to 60 characters.'); setBusy(false); return }
      const craft = [...(singing ? voice.map((v) => VOICE_LABEL[v as keyof typeof VOICE_LABEL] ?? v) : []), ...(playing ? inst : []),
        ...(does.includes('tech') ? ['Sound / media'] : []), ...(does.includes('lead') ? ['Leader'] : [])].join(' · ').slice(0, 120)
      const signup = { craft, voice_parts: singing ? voice : [], primary_voice: singing && voice.length > 1 && primaryVoice ? primaryVoice : (singing && voice.length === 1 ? voice[0] : null),
        instruments: playing ? inst : [], primary_instrument: playing && inst.length > 1 && primaryInstrument ? primaryInstrument : (playing && inst.length === 1 ? inst[0] : null), does }
      const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}${dest}`, data: { display_name: name.slice(0, 100), signup } } })
      if (error) setMsg(error.message.toLowerCase().includes('password') ? 'Choose a longer, harder-to-guess password (at least 8 characters).' : 'We could not create your account. Check your email address and try again.')
      else if (data.session) { router.replace(dest); router.refresh() }
      else setMsg('We sent you an email. Open it and press the link to confirm your address, then come back and sign in.')
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-8 shadow">
      <h1 className="text-2xl font-bold">{mode === 'signin' ? 'Sign in' : mode === 'reset' ? 'Reset your password' : 'Create your account'}</h1>
      {mode === 'reset' && <p className="text-sm text-slate-600">Type the e-mail address you signed up with. We will send you a link to choose a new password.</p>}
      {mode === 'signup' && <p className="text-sm text-slate-600">Make an account first. Then your group sends you an invitation link to join them.</p>}
      {mode === 'signup' && (
        <div className="space-y-3 rounded-xl bg-slate-50 p-3" data-testid="signup-questions">
          <label className="block text-sm font-medium">Your name
            <input required maxLength={100} value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" data-testid="su-name" className={field} /></label>
          <fieldset><legend className="text-sm font-medium">What do you do? <span className="font-normal text-slate-500">(tick all that apply)</span></legend>
            <div className="mt-1 space-y-1">{DOES.map(([k, label]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={does.includes(k)} onChange={() => toggle(does, setDoes, k)} data-testid={`su-does-${k}`} /> {label}</label>)}</div>
          </fieldset>
          {does.includes('sing') && (
            <fieldset><legend className="text-sm font-medium">Your voice part(s)</legend>
              <div className="mt-1 flex flex-wrap gap-3">{VOICE_PARTS.map((v) => <label key={v} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={voice.includes(v)} onChange={() => toggle(voice, setVoice, v)} data-testid={`su-voice-${v}`} /> {VOICE_LABEL[v]}</label>)}</div>
              {voice.length > 1 && <label className="mt-2 block text-sm">Main voice part
                <select value={primaryVoice} onChange={(e) => setPrimaryVoice(e.target.value)} className={field}><option value="">(choose)</option>{voice.map((v) => <option key={v} value={v}>{VOICE_LABEL[v as keyof typeof VOICE_LABEL]}</option>)}</select></label>}
            </fieldset>
          )}
          {does.includes('play') && (
            <div><label className="block text-sm font-medium">Instrument(s) you play <span className="font-normal text-slate-500">(separate with commas)</span>
              <input value={instruments} onChange={(e) => setInstruments(e.target.value)} maxLength={400} placeholder="e.g. Piano, Drums" data-testid="su-instruments" className={field} /></label>
              {instruments.split(',').filter((x) => x.trim()).length > 1 && <label className="mt-2 block text-sm">Main instrument
                <input value={primaryInstrument} onChange={(e) => setPrimaryInstrument(e.target.value)} maxLength={60} placeholder="One of the above" className={field} /></label>}
            </div>
          )}
          <p className="text-xs text-slate-500">This is your profile. It is filled in for you in every group you join, so you never have to type it again.</p>
        </div>
      )}
      <label className="block text-sm">Email
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
      {mode !== 'reset' && (
        <label className="block text-sm">Password{mode === 'signup' && ' (at least 8 characters)'}
        <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
      )}
      {msg && <p role="status" className="text-sm text-slate-600">{msg}</p>}
      <button disabled={busy} className="w-full rounded-lg bg-indigo-600 py-2.5 font-medium text-white disabled:opacity-60">
        {mode === 'signin' ? 'Sign in' : mode === 'reset' ? 'Send me a reset link' : 'Create my account'}</button>
      {mode === 'signin' && <button type="button" onClick={() => { setMode('reset'); setMsg(null) }} data-testid="forgot-password" className="w-full text-sm text-indigo-700">Forgot your password?</button>}
      {mode === 'reset' && <button type="button" onClick={() => { setMode('signin'); setMsg(null) }} className="w-full text-sm text-indigo-700">Back to sign in</button>}
      {mode !== 'reset' && <button type="button" onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')} className="w-full text-sm text-indigo-700">
        {mode === 'signin' ? 'I do not have an account yet' : 'I already have an account'}</button>}
    </form>
  )
}

export default function LoginPage() {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="surface-midnight relative hidden flex-col justify-between p-12 text-white lg:flex">
        <BrandLockup size="md" tone="dark" />
        <div className="max-w-md space-y-5">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-gold-400">Rehearsal management</p>
          <h2 className="text-4xl font-bold leading-tight tracking-tight text-white">Every voice. Every rehearsal. One platform.</h2>
          <p className="text-brand-200">Schedule rehearsals for the right people, track replies and attendance, and keep your choir or worship team in tune, without chasing messages.</p>
          <ul className="space-y-2 text-sm text-brand-100">
            <li className="flex gap-2"><span className="text-accent-400">&#9654;</span> Invite whole teams, voice parts or individuals in seconds</li>
            <li className="flex gap-2"><span className="text-accent-400">&#9654;</span> Live replies, reminders and a director dashboard</li>
            <li className="flex gap-2"><span className="text-accent-400">&#9654;</span> Private to your organisation, always</li>
          </ul>
        </div>
        <p className="text-xs text-brand-300">A product of Auris Nexus Technologies</p>
      </section>
      <section className="flex flex-col items-center justify-center gap-6 p-6">
        <div className="space-y-1 text-center lg:hidden">
          <BrandLockup size="lg" tagline />
        </div>
        <Suspense><LoginForm /></Suspense>
        <SupportContact />
        <p className="text-xs text-slate-400 lg:hidden">A product of Auris Nexus Technologies</p>
      </section>
    </main>
  )
}
