# WorshipSphere release plan (PREPARED; NOTHING EXECUTED)

Target: https://worshipconnect.aurisnexus.co.za. Candidate: branch `claude/worshipsphere-rebrand`, commit `6af64c63905f4007bcdfec003637620d679426d0` (parent `e158bd2`, currently live on production).

## Domain and DNS
- Vercel project `fellowship-divine` (`prj_XQFAsIfewssKJnrg1MYXlsq8Xmhl`), team auris-nexus. Apex `aurisnexus.co.za` uses external nameservers `ns1.host-ww.net` / `ns2.host-ww.net`, so DNS is edited at that host.
- The hostname is not attached to any project or alias in this team (checked). Other teams cannot be checked until it is added.
- Record: `CNAME worshipconnect -> a88435e49a9c9375.vercel-dns-017.com.` (fallback `cname.vercel-dns.com.`). No A record, no TXT expected.
- Existing `fellowshipdivine.aurisnexus.co.za` is reported "misconfigured" by Vercel; confirm it before relying on it.
- Keep every existing Vercel URL; add the new domain with no redirect.

## Supabase Auth (production, dashboard only; not changed)
- URL Configuration > Redirect URLs: add `https://worshipconnect.aurisnexus.co.za/**`, keep existing entries.
- Site URL: stays on the current domain until the new one is verified; then decide whether to move it. It affects `{{ .SiteURL }}` and fallback redirects.
- Email templates: `supabase/email-templates/*.html` (prepared, not applied). Sender name needs custom SMTP.
- App code is host-agnostic (sign-up `emailRedirectTo`, claim and invite links use the current origin); no recovery/OAuth flows exist; no CORS config; cookies are host-only.
- Side effect: a new origin means new sessions and empty offline storage (IndexedDB, wc-live-v1 cache, installed PWA).

## Sequence (each step needs approval; nothing below has been done)
0. Pre-flight: confirm no conflicting `worshipconnect` DNS record; confirm the live site and sign-in work today.
1. Supabase dashboard: add the redirect URL (additive, harmless, easy to remove).
2. Vercel: add the domain to the project (no redirect). Vercel shows "invalid configuration" until DNS exists.
3. DNS host: add the CNAME. Wait for Vercel to show verified plus certificate issued.
4. Verify on the new domain with the CURRENT production build: HTTPS, /login, sign-in, sign-up confirmation link.
5. Deploy the rebrand: create a production deployment from commit 6af64c6 (a preview build of that commit, then promote; same method as for e158bd2). No merge to main is needed for this; merging is a separate decision.
6. Verify production: tracks page shows the paused notice, manifest and icons load signed-out, sign-in works, cron route still 503 not_configured, no new env vars.
7. Optionally apply the prepared email templates and (separately) move Site URL.
8. Optional later code change: set `metadataBase` to the new domain, then redeploy.

## Rollback
- Code: promote the previous production deployment `dpl_BynHy4WxLPnh32xWoA9SNAthnWXR` (e158bd2). Older fallback: `dpl_HQrynwXK1aWqjW31anf1Kgs6CDiC` (b0c52b7). Promotion is instant and needs no rebuild.
- Domain: remove the domain from the Vercel project and delete the CNAME; existing URLs are unaffected.
- Supabase: remove the added redirect URL; restore the previous Site URL and templates (copy the current ones from the dashboard BEFORE changing them).
- Database/storage: untouched by this plan. M-065 stays unapplied; TRACK_UPLOADS_ENABLED stays unset.

## Guardrails
No repo, Vercel project, Supabase project, database or env var renames. No env vars added. M-065 and uploads untouched.
