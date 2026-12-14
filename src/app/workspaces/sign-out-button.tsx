'use client'
import { purgeOfflineData } from '@/lib/offline-session'
import { signOut } from './actions'

/** Signing out also removes this browser's offline track copies, so the next person on a shared device cannot reach them. */
export function SignOutButton({ email }: { email: string | undefined }) {
  return (
    <form action={signOut} onSubmit={() => { void purgeOfflineData() }}>
      <button className="text-sm text-slate-600 underline">Sign out ({email})</button>
    </form>
  )
}
