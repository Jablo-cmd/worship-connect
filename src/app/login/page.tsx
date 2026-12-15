'use client'
import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/browser'
import { SupportContact } from '@/components/support-contact'
import { BrandLockup } from '@/components/brand/logo'

function LoginForm() {
  const router = useRouter()
  const params = useSearchParams()
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const next = params.get('next')
  const dest = next && next.startsWith('/') && !next.startsWith('//') ? next : '/workspaces'

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null)
    const supabase = createClient()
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
      const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}${dest}` } })
      if (error) setMsg(error.message.toLowerCase().includes('password') ? 'Choose a longer, harder-to-guess password (at least 8 characters).' : 'We could not create your account. Check your email address and try again.')
      else if (data.session) { router.replace(dest); router.refresh() }
      else setMsg('We sent you an email. Open it and press the link to confirm your address, then come back and sign in.')
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-8 shadow">
      <h1 className="text-2xl font-bold">{mode === 'signin' ? 'Sign in' : 'Create your account'}</h1>
      {mode === 'signup' && <p className="text-sm text-slate-600">Make an account first. Then your church sends you an invitation link to join them.</p>}
      <label className="block text-sm">Email
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
      <label className="block text-sm">Password{mode === 'signup' && ' (at least 8 characters)'}
        <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
      {msg && <p role="status" className="text-sm text-slate-600">{msg}</p>}
      <button disabled={busy} className="w-full rounded-lg bg-indigo-600 py-2.5 font-medium text-white disabled:opacity-60">
        {mode === 'signin' ? 'Sign in' : 'Create my account'}</button>
      <button type="button" onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')} className="w-full text-sm text-indigo-700">
        {mode === 'signin' ? 'I do not have an account yet' : 'I already have an account'}</button>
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
