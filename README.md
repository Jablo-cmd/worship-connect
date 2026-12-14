# WorshipSphere

**Worship & Choir Management Platform. Connect. Rehearse. Worship.**

One platform. Every voice. One purpose. A product of Auris Nexus Technologies.

WorshipSphere is a multi-tenant SaaS platform that runs a whole church from one place. Every department (music, finance, operations, media, pastoral care and more) gets its own space behind a single sign-in, on top of a shared member database. Worship and music tooling is the first department module built; others follow.

## Product promise

**One place to organise people, prepare music, coordinate services and manage worship ministry operations.**

## Product goals

- Centralise worship ministry operations and communication.
- Improve service planning, music preparation and scheduling.
- Give every member a personalised view of assignments and commitments.
- Coordinate worship, choir, band, audio, lighting, media and production teams.
- Help leaders identify operational issues before service day.
- Protect church data through tenant isolation and server-enforced permissions.

## Documentation

- [Product requirements](docs/PRODUCT_REQUIREMENTS.md)
- [Technical architecture](docs/TECHNICAL_ARCHITECTURE.md)
- [Domain model](docs/DOMAIN_MODEL.md)
- [Security and privacy](docs/SECURITY_AND_PRIVACY.md)
- [User workflows](docs/USER_WORKFLOWS.md)
- [Delivery roadmap](docs/ROADMAP.md)
- [Architecture decisions](docs/DECISIONS.md)

### Database specification (Phase 1 implemented; later phases proposed)

- [Database architecture](docs/DATABASE_ARCHITECTURE.md) — findings, principles, decisions, risks, requirement traceability
- [Database schema](docs/DATABASE_SCHEMA.md) — table inventory, columns, constraints, indexes, timestamps and deletion policy
- [RLS security specification](docs/RLS_SECURITY_SPECIFICATION.md) — privileges, helper functions, per-table policies, storage and realtime
- [Permissions matrix](docs/PERMISSIONS_MATRIX.md) — permission catalogue, system roles and role/permission matrix
- [Database migration plan](docs/DATABASE_MIGRATION_PLAN.md) — phased migrations, ordering and dependencies
- [Database testing strategy](docs/DATABASE_TESTING_STRATEGY.md) — automated tenant-isolation and security tests

## Database foundation (Phase 1) — development and testing

The Phase 1 database (identity, tenancy, roles, invitations, files registry, audit, platform schema) lives in
`supabase/migrations/` and is verified by an automated security suite. **Nothing here is production-deployed.**

```bash
npm ci
supabase start && supabase db reset        # local stack; applies migrations + synthetic seed (supabase/seed.sql)
supabase test db                           # pgTAP: catalogue + trigger tests (supabase/tests/database)
eval "$(supabase status -o env | sed 's/^/export /')"
SUPABASE_URL="$API_URL" SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" npm test   # API suite, real JWTs
npm run check:matrix                       # permission seed must match docs/PERMISSIONS_MATRIX.md
```

- Tests build two churches through the real API and need a clean tenant state. On a persistent dev database run
  `scripts/reset-test-data.sql` first (it refuses to run if any non-test user exists).
- `supabase/seed.sql` creates **synthetic** users and must never be run against production.
- The service-role key is used by test fixtures only (to play the file scanner). It must never appear in browser code,
  `NEXT_PUBLIC_*` variables or any committed file. See `.env.example`.
- Never edit an applied migration: add a new one. Permission/role seed changes: edit the matrix, run
  `python3 scripts/generate-permissions-seed.py`, and add a corrective migration for deployed databases.

## App, members and departments

```bash
npm ci
cp .env.example .env.local     # set NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY from `supabase status`
npm run dev                    # http://localhost:3000
```

- **Oracle number** — every member gets a 5-digit number per church (D-044). It identifies the member to leaders; it is not a password.
- **Departments** — after signing in, members see a tile for each department they belong to (Music, Finance, Operations ...). Departments and their type are created under *Structure*; people join through a team inside the department.
- **MFA** — anyone in a department must verify an authenticator-app code (D-046). It is enforced by the database. Turn on TOTP in the Auth dashboard for any real project (local config: `supabase/config.toml`). Ordinary members sign in with email and password only.
- **Home cells** — pastors, admins and owners see how many cells are active, which need attention, where they are and how the network is growing; cell leaders run their own cell; members see theirs (D-047).
- **Services and setlists** — worship directors plan the programme and pick songs (key, tempo and sections are copied from the library); pastors and directors publish; members see only the latest published version, with a plain-language list of what changed (D-049).
- **Rosters** — directors fill positions on a published service and send invitations; people reply from Home or My schedule (a missing reply never counts as a yes); double-booking and unavailable dates are flagged; team leaders fill only their own team's slots (D-053).
- **Rehearsals** — team leaders schedule rehearsals, invite the team and plan which songs to work on; people reply, see what to practise, and get practice tasks; leaders record attendance (excused is never counted as absent) and see a private summary (D-054).
- **Lyrics and the copyright step** — a church accepts a music-rights policy (recorded with its version), then switches lyrics storage on song by song once the rights basis is recorded. Lyrics appear in published services, rehearsals and printouts with their copyright notice, and switching storage off hides them everywhere at once (D-055). The policy wording is a draft that needs legal review.
- **Church network** — a head office (for example Fellowship Divine Ministries in Bedford View) links independent branch churches. Its pastors see each church's member count, home cells and a green "live" light when a leader has switched a service on. Linking needs both Owners' consent and exposes summaries only (D-048).
- **Tests** — the API suite needs the service-role key (the shared fixtures switch the MFA gate off for the two shared test churches; `department-mfa.test.ts` and `003_oracle_departments_mfa.test.sql` test the gate itself).

## Initial technology direction

Next.js, TypeScript, Supabase Auth, PostgreSQL, Row Level Security, Supabase Realtime, Supabase Storage, Tailwind CSS, shadcn/ui and Vercel. These are proposed choices and must be validated for compatibility, limits and cost before production.

## Project status

- **Stage:** Phase 1 (identity, tenancy, administration) built; Phases 2–3 started. **Not production-ready** (see `docs/DATABASE_MIGRATION_PLAN.md` §10.5).
- **Implemented:** database foundation and security suites; Next.js app with sign-in, workspaces, invitations, members, structure, roles, directory, teams, profile, personal dashboard, oracle numbers, department spaces with MFA for department members, home cells (leaders' meeting reports; the pastor's counts, map and growth view), services and setlists (plan, publish revisions, print) with rosters (positions, invitations, replies, conflict checks, availability), rehearsals (practice plans, RSVPs, attendance, practice tasks), a church network (head office sees every linked church's members, home cells and live light), and the song library core (metadata, rights, arrangements).
- **Not yet built:** invitation e-mail delivery, notifications, lyrics/chord storage, services and assignments, rehearsals, communication, production, reports.
- **Specification:** baseline plus the database specification; subject to validation

Documentation describes intended behaviour; it does not mean functionality or security controls have already been implemented.

## Development principles

1. Design for multi-tenancy from the beginning.
2. Enforce authorisation at server and database boundaries, never only in the UI.
3. Keep tenant data isolated.
4. Use migrations for database changes.
5. Test tenant isolation before onboarding real churches.
6. Build complete workflows rather than disconnected screens.
7. Keep the experience responsive and accessible.
8. Document significant architectural decisions.
9. Avoid unnecessary dependencies and scope changes.
10. Never commit secrets or real sensitive test data.

The product name is **WorshipSphere** (rebranded from "Fellowship Divine", decision D-060). Technical identifiers are deliberately unchanged: the GitHub repository `worship-connect`, the Vercel project `fellowship-divine`, the npm package name, the Supabase project, the custom domain and the `wc-*` storage names. Renaming any of them is a separate, optional step.
