'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/browser'
import { BrandLockup } from '@/components/brand/logo'

/** The page the "reset your password" e-mail opens. The browser client exchanges the link's code for a short session on load; then the person chooses a new password. */
export default function ResetPassword() {
  const router = useRouter()
  const [state, setState] = useState<'checking' | 'ready' | 'invalid'>('checking')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const supabase = createClient()
    let done = false
    const ok = () => { if (!done) { done = true; setState('ready') } }
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => { if (session && (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) ok() })
    // The code in the link is exchanged asynchronously; give it a few seconds before saying the link is no good.
    const t = setTimeout(async () => { const { data } = await supabase.auth.getSession(); if (data.session) ok(); else if (!done) { done = true; setState('invalid') } }, 4000)
    return () => { sub.subscription.unsubscribe(); clearTimeout(t) }
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg(null)
    if (pw.length < 8) { setMsg('Choose a password of at least 8 characters.'); return }
    if (pw !== pw2) { setMsg('The two passwords are not the same.'); return }
    setBusy(true)
    const { error } = await createClient().auth.updateUser({ password: pw })
    setBusy(false)
    if (error) { setMsg(error.message.toLowerCase().includes('password') ? 'Choose a longer, harder-to-guess password.' : 'We could not change your password. Ask for a new link and try again.'); return }
    router.replace('/workspaces'); router.refresh()
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-6">
      <BrandLockup size="lg" tagline />
      <div className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-8 shadow">
        <h1 className="text-2xl font-bold">Choose a new password</h1>
        {state === 'checking' && <p className="text-sm text-slate-600" role="status">Checking your link&hellip;</p>}
        {state === 'invalid' && (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-red-700">This link is not valid any more. It may have expired or been used already, or it was opened on a different device from the one you asked on.</p>
            <Link href="/login" className="block w-full rounded-lg bg-indigo-600 py-2.5 text-center font-medium text-white">Ask for a new link</Link>
          </div>
        )}
        {state === 'ready' && (
          <form onSubmit={submit} className="space-y-4">
            <label className="block text-sm">New password (at least 8 characters)
              <input type="password" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" data-testid="rp-new" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
            <label className="block text-sm">Type it again
              <input type="password" required minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" data-testid="rp-again" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5" /></label>
            {msg && <p role="alert" className="text-sm text-red-700">{msg}</p>}
            <button disabled={busy} className="w-full rounded-lg bg-indigo-600 py-2.5 font-medium text-white disabled:opacity-60">Save new password</button>
          </form>
        )}
      </div>
    </main>
  )
}
