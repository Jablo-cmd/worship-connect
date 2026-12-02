import './globals.css'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Worship Connect',
  description: 'One place to organise people, prepare music, coordinate services and manage worship ministry operations.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  )
}
