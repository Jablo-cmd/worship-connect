'use client'
import { purgeOfflineData } from '@/lib/offline-session'
import { signOut } from '@/app/workspaces/actions'

/** Sign out, always in the header. Also removes this browser's offline track copies so the next person on a shared device cannot reach them. */
export function HeaderSignOut() {
  return (
    <form action={signOut} onSubmit={() => { void purgeOfflineData() }}>
      <button data-testid="sign-out" className="rounded-lg bg-white/10 px-3 py-2 text-xs font-medium text-white ring-1 ring-white/20 transition hover:bg-white/20">Sign out</button>
    </form>
  )
}
