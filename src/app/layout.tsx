import './globals.css'
import type { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Fellowship Divine',
  description: 'The all-inclusive church management system: members, departments, worship, finance and operations in one place.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  )
}
