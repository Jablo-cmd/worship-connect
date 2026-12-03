'use client'
import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/browser'
import { SupportContact } from '@/components/support-contact'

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
      if (error) setMsg('Sign-in failed. Check your email and password.')
      else {
        // A person who already has an authenticator app is asked for the code now, as part of signing in.
        const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
        router.replace(aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2' ? `/mfa?next=${encodeURIComponent(dest)}` : dest)
        router.refresh()
      }
    } else {
      const { error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}${dest}` } })
      setMsg(error ? error.message : 'Check your email to confirm your address, then sign in.')
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-xl bg-white p-6 shadow">
      <h1 className="text-xl font-semibold">{mode === 'signin' ? 'Sign in' : 'Create your account'}</h1>
      <label className="block text-sm">Email
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email"
          className="mt-1 w-full rounded border border-slate-300 px-3 py-2" /></label>
      <label className="block text-sm">Password
        <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} className="mt-1 w-full rounded border border-slate-300 px-3 py-2" /></label>
      {msg && <p role="status" className="text-sm text-slate-600">{msg}</p>}
      <button disabled={busy} className="w-full rounded bg-indigo-600 py-2 font-medium text-white disabled:opacity-60">
        {mode === 'signin' ? 'Sign in' : 'Sign up'}</button>
      <button type="button" onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')} className="w-full text-sm text-indigo-700">
        {mode === 'signin' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
    </form>
  )
}

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <p className="text-2xl font-bold text-indigo-700">Fellowship Divine</p>
      <Suspense><LoginForm /></Suspense>
      <SupportContact />
    </main>
  )
}
