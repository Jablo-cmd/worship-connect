# Deployment runbook (Vercel + Supabase)

Production: Vercel team `auris-nexus`, Supabase project `worship-connect-prod`. Custom domain: `fellowshipdivine.aurisnexus.co.za`.
Support / sender address: `fellowshipdivine@aurisnexus.co.za`.

## Environment variables (Vercel, Production + Preview)
| Name | Value | Secret? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | the project URL | no |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the publishable (anon) key | no (browser-visible by design; RLS protects data) |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | `fellowshipdivine@aurisnexus.co.za` | no |

Never put the service-role key in Vercel for this app. It is for test fixtures only.

## Database
Apply `supabase/migrations/*` in filename order (production has them all through `20261203100059`). Check `list_migrations` before and after.

## Supabase Auth settings (dashboard, cannot be set from code)
1. **URL configuration**: Site URL = the live address; add redirect URLs for the Vercel address and `https://fellowshipdivine.aurisnexus.co.za/**`.
2. **MFA**: enable TOTP (enrol and verify). Department members are required to use it (D-044).
3. **Email**: turn on "Confirm email". Under SMTP settings use your own SMTP with sender `fellowshipdivine@aurisnexus.co.za` (the built-in sender is rate limited and for testing only). Enter the SMTP password in the dashboard, never in the repo.
4. **Passwords**: minimum length 8 or more, enable leaked-password protection.

## DNS for the custom domain
Add the record Vercel shows for `fellowshipdivine.aurisnexus.co.za` (normally `CNAME fellowshipdivine -> cname.vercel-dns.com`) at the DNS host for `aurisnexus.co.za`. Verify with `vercel domains inspect`.

## Before real churches use it
Automated backups and a tested restore, an independent security review, rate limiting on sign-in, and legal review of the music-rights policy wording (`src/lib/rights.ts`).
