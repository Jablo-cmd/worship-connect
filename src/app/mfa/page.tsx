import { MfaForm } from './mfa-form'
import { SupportContact } from '@/components/support-contact'

export default async function MfaPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams
  const dest = next && next.startsWith('/') && !next.startsWith('//') ? next : '/workspaces'
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <p className="text-2xl font-bold text-indigo-700">Fellowship Divine</p>
      <MfaForm next={dest} />
      <SupportContact />
    </main>
  )
}
