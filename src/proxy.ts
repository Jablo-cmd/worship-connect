import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

// /api/cron/ is called by Vercel Cron with no session cookie. Those routes authenticate themselves with `Authorization: Bearer $CRON_SECRET` and answer 401/503 otherwise.
const PUBLIC = ['/login', '/invite', '/reset-password', '/api/cron/']

/** Refreshes the session cookie and gates everything except public routes. Real authorisation stays in RLS/RPCs. */
export async function proxy(req: NextRequest) {
  let res = NextResponse.next({ request: req })
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value))
        res = NextResponse.next({ request: req })
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options))
      },
    },
  })
  const { data: { user } } = await supabase.auth.getUser()
  const path = req.nextUrl.pathname
  if (!user && !PUBLIC.some((p) => path.startsWith(p))) {
    const url = req.nextUrl.clone(); url.pathname = '/login'; url.searchParams.set('next', path)
    return NextResponse.redirect(url)
  }
  return res
}

// Static, non-secret brand files (icons, manifest, social image) must load on the sign-in page, so they skip the sign-in gate. Nothing else does.
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|brand/).*)'] }
