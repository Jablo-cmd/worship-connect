import './globals.css'
import type { Metadata, Viewport } from 'next'

const DESCRIPTION = 'WorshipSphere is the worship & choir management platform for churches, choirs, worship teams and music ministries. Connect. Rehearse. Worship.'

export const metadata: Metadata = {
  title: 'WorshipSphere',
  description: DESCRIPTION,
  applicationName: 'WorshipSphere',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [{ url: '/favicon.ico', sizes: 'any' }, { url: '/brand/icon-32.png', sizes: '32x32', type: 'image/png' }, { url: '/brand/icon.svg', type: 'image/svg+xml' }],
    apple: [{ url: '/brand/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  openGraph: {
    type: 'website', siteName: 'WorshipSphere', title: 'WorshipSphere: Worship & Choir Management Platform', description: 'Connect. Rehearse. Worship. One platform. Every voice. One purpose.',
    images: [{ url: '/brand/og.png', width: 1200, height: 630, alt: 'WorshipSphere: Connect. Rehearse. Worship.' }],
  },
  twitter: { card: 'summary_large_image', title: 'WorshipSphere', description: 'Worship & Choir Management Platform. Connect. Rehearse. Worship.', images: ['/brand/og.png'] },
}

export const viewport: Viewport = { themeColor: '#0b2745' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  )
}
