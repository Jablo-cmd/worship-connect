# Fellowship Divine — Database and Architecture Reconciliation Audit

**Audit date:** 2026-12-02  
**Repository:** `Jablo-cmd/worship-connect`  
**Scope:** Repository migration inventory and targeted review of global identity, church tenancy, memberships, RLS foundations and current feature migrations.  
**Status:** Initial static repository audit; not a live-database inspection or production security certification.

## 1. Executive findings

The repository contains **35 SQL migration files** under `supabase/migrations/`. The database planning documents still describe a state in which no migrations exist. That statement is now stale and must not be used to infer the deployed or repository schema.

The existing implementation already has a meaningful global identity and multi-church foundation. Fellowship Divine should extend it rather than introduce a parallel identity system.

No database migration or application feature was changed as part of this audit.

## 2. Existing foundations confirmed in migration source

| Area | Evidence in repository | Audit interpretation |
|---|---|---|
| Global identity | `20261127100010_profiles.sql` | `public.profiles.id` is the auth user UUID; one profile per authenticated user. Profile creation is tied to auth-user creation. |
| Church tenants | `20261127100011_organisations.sql` | Each church/organisation has its own tenant record and settings. |
| Church membership | `20261127100014_memberships.sql` | Membership links a profile/user to an organisation; unique organisation/user pair; status is tenant-specific. |
| Church-specific presentation | `memberships.display_name`, `avatar_file_id` | A church can retain a local display name/avatar reference without duplicating the global account. |
| Tenant authorisation | `20261127100017_authz_helpers.sql` | Helpers resolve active organisation memberships and tenant/scope permissions. |
| Profile privacy | `20261127100019_rls_phase1.sql` | Profile select/update policies are self-only in the inspected migration. |
| Tenant data protection | `20261127100019_rls_phase1.sql` and later RLS migrations | Organisation and membership access is based on active tenant membership and scoped permissions. Each table/policy still requires individual verification. |
| Platform staff separation | `20261127100022_platform_schema.sql` | Platform schema tables are RLS-enabled, forced and revoked from ordinary client roles in the inspected migration. |
| Existing ministry/community-adjacent features | migrations `20261202100050` through `20261202100055` | Oracle numbers, department spaces/MFA, home cells and church networks are already represented in migration history. These are not equivalent to open global communities. |
| Worship/service operations | `20261202100056_services_and_setlists.sql` | Service planning and setlist data are already part of the schema migration history. |

## 3. Approved architecture decisions mapped to current schema

### D-050 — Single global identity

**Existing fit:** Strong foundation. The auth identity and global profile are already one-to-one. Church memberships are separate organisation-scoped records.

**Design direction:** Preserve `auth.users` and `public.profiles` as the canonical identity/profile. Continue using separate church memberships for tenant-specific membership status, display name, roles and operational information. Do not create per-church login identities or duplicate global profiles.

**Follow-up verification:** Inspect application signup, account linking, profile update, invitation acceptance and workspace-switching flows to ensure they consistently use the same auth user UUID. Verify the unique membership constraints and profile RLS against a live local test database.

### D-051 — Open community discovery

**Existing fit:** No global community domain was identified in the inspected migration inventory. Home cells and church networks are church/organisation-oriented constructs and must not be repurposed as global open communities without a separate domain and permission review.

**Design direction:** Add distinct global community and community-membership concepts in a later, separately reviewed migration. Public communities should be discoverable and immediately joinable. Joining a community must not create a church membership or grant access to church workspace data. Public discovery must expose only explicitly public metadata/content. Private/unlisted spaces remain explicit exceptions.

**Required controls before launch:** community-scoped roles, moderation/report/block actions, abuse controls, visibility rules, audit trail and RLS tests.

### D-052 — Denomination-neutral positioning

**Existing fit:** The inspected organisation migration has country and timezone metadata but does not establish a full public church discovery profile or tradition/affiliation model.

**Design direction:** Treat tradition/denomination/affiliation as optional self-described metadata on a separately published public church profile (or equivalent reviewed extension). Do not use it as an authorisation rule, platform endorsement or hidden ranking signal.

## 4. Important documentation drift

The following documents contain statements that conflict with the current migration directory:

- `DATABASE_MIGRATION_PLAN.md` says no migration exists and that no migration should be created until approval.
- `DATABASE_SCHEMA.md` says no migration exists and nothing in the schema is implemented.

These are no longer accurate as descriptions of repository state. They remain useful as proposed target specifications, but must be clearly labelled as historical/proposed specifications pending a table-by-table reconciliation against the actual migration files.

The migration directory currently contains 35 files, including the foundational identity/tenant/RLS migrations and later music, home-cell, church-network and service/setlist migrations.

## 5. What this audit does not establish

This static source review does **not** prove:

- that all 35 migrations have successfully applied to any Supabase project;
- that production and repository migration histories are in sync;
- that every table has complete, correct RLS and grants;
- that policies behave correctly under authenticated, anonymous, suspended and cross-tenant test sessions;
- that the frontend uses every database capability correctly;
- that the current app is production-ready.

A live schema and migration-history comparison, full policy inventory, automated database tests and application-flow review are still required.

## 6. Next audit tasks

1. Compare all migration files against `DATABASE_SCHEMA.md` and build a table/object inventory: implemented, partially implemented, planned-only, obsolete or undocumented.
2. Inventory every table's RLS enabled/forced state, grants, policies, triggers and RPC entry points.
3. Inspect the current Supabase migration history and schema in a non-production/local environment; do not assume repository files equal deployed state.
4. Inspect application code paths for global profile, church membership, invitations and workspace switching.
5. Build a threat-oriented test matrix for global identity, church tenant isolation and the future community boundary.
6. Only after those checks, write a minimal additive migration proposal for public church profiles and global communities.

## 7. Change control

No SQL migration, live database, RLS policy, authentication flow or application screen was modified by this audit. Any future schema change must be additive where possible, include rollback/recovery planning, tests, and a review of existing data and deployed migration state.


## 8. Deeper security and application review (2026-12-02)

### 8.1 Test inventory and CI evidence

The repository contains six pgTAP database test files under `supabase/tests/database/`:

- `001_catalogue.test.sql`
- `002_functions_and_triggers.test.sql`
- `003_oracle_departments_mfa.test.sql`
- `004_home_cells.test.sql`
- `005_church_network.test.sql`
- `006_services.test.sql`

There is also a Vitest integration-test suite under `tests/integration/` with shared setup in `tests/global-setup.ts`. The database workflow is designed to start a local Supabase stack, reset it from migrations and synthetic seed data, lint the database, run pgTAP and run API tests using real JWTs.

**Verified CI evidence:** database workflow run [#13](https://github.com/Jablo-cmd/worship-connect/actions/runs/46953688162) completed successfully on commit `02719d2`. Its recorded steps include local Supabase startup, migration reset, database lint, pgTAP and the API security suite. This is meaningful automated evidence for the schema at that commit, but it is not a live production database inspection or a guarantee of correctness outside the tested cases.

On the latest documentation-only commit `e191c8f`, the app CI workflow completed successfully. The database workflow run [#16](https://github.com/Jablo-cmd/worship-connect/actions/runs/46954149896) failed at `supabase/setup-cli@v1`; Supabase startup, migration reset, lint and tests were skipped. The failure occurred before the database tests and is not evidence that a migration or test assertion failed. The most recent full database test success remains run #13. The CI status should be rechecked on a subsequent push/re-run.

### 8.2 Database security controls confirmed in source

- `profiles` is keyed by `auth.users.id`; signup creates one profile for the auth identity. The inspected RLS policy restricts profile reads and updates to the profile owner.
- `memberships` is a separate organisation-scoped relationship. It has a unique organisation/user pair, a status lifecycle, and a partial index for active memberships.
- The inspected Phase-1 policies limit organisation data to active organisation membership and permission checks. The membership table deliberately exposes a user's own membership row so the user can see their status.
- Tenant relationships use composite foreign keys in the inspected foundation, reducing cross-organisation parent-reference attacks.
- The church-network implementation deliberately keeps churches as separate tenants. Its `church_groups` table has RLS enabled/forced and no client policy/grant; cross-church visibility is through narrow functions that return summaries rather than raw member data.
- The church-network tests cover consent from both church owners, single-use hashed invitation codes, branch departure and the restricted summary surface.
- The service tests cover role-specific draft/publish access, tenant separation, copied song arrangement data, publication revisions and service status transitions.
- Supabase Data API configuration exposes `public` and `graphql_public`, not the `private` or `platform` schemas. The server client uses the anon key and relies on authenticated sessions plus database-side authorisation.

These are source-level confirmations plus CI evidence, not an independent penetration test. The catalogue test itself includes checks for RLS enabled/forced, policy coverage, client grants, SECURITY DEFINER search paths, composite tenant FKs, indexes and security-invoker views.

### 8.3 Current application experience

The inspected app route structure is currently workspace-first:

- `/` redirects to `/workspaces`.
- `/workspaces` lists the current user's church workspaces and offers church workspace creation.
- `/w/[slug]` is the church workspace experience, with routes for cells, departments, directory, invitations, members, network and services.
- The shared workspace resolver calls `my_workspaces()` and only resolves an active workspace. The database remains the security boundary; the route guard is not treated as authorisation.

No global believer home, open community discovery/joining, public church directory/profile route, global event discovery or global community membership flow was identified in the inspected app route tree. The existing application is therefore a church-operations product foundation, not yet the dual-audience global fellowship experience described in the approved architecture.

### 8.4 Gaps and risks to address before global launch

| Priority | Finding | Required response |
|---|---|---|
| Blocker for global fellowship | No distinct global community domain or open join flow identified in current migrations. | Design a separate community and community-membership model with immediate join semantics for public communities and independent community roles/moderation. |
| Blocker for church discovery | Existing organisation records are tenant records; no reviewed public church-profile publication surface was identified. | Add explicit public-profile projection/fields with per-field publication controls. Do not relax private organisation RLS or make the full organisation row public. |
| Blocker for believer experience | Root and navigation route to church workspaces; no believer-first home/discover routes found in the inspected route tree. | Add a global signed-in shell and believer home without changing workspace access boundaries. |
| High | Current profile table is private/self-only, as it should be for a personal profile. | Do not make `profiles` generally readable to implement discovery. Use explicit public profile data or safe views/RPCs. |
| High | Church networks and global communities are different concepts. Existing `church_groups` is a consent-based head-office/branch relationship, not a social/community feature. | Preserve church network semantics and do not repurpose `church_groups` for open communities. |
| High | Prayer, pastoral and sensitive member data need a strict privacy model. | Keep sensitive content private by default; implement explicit audience, consent, retention, reporting and moderation controls before adding user-generated content. |
| Medium | The `proxy.ts` public-route check uses path-prefix matching for `/login` and `/invite`. | Consider exact route/segment matching as route families grow. This is a route-hardening recommendation, not a demonstrated data-access bypass; database/RPC authorisation remains the security boundary. |
| Operational | The latest database workflow run failed during Supabase CLI setup before tests ran. | Re-run the database workflow and verify all steps before relying on the latest commit's database gate. |

### 8.5 Proposed additive schema direction (not implemented)

The next schema proposal should keep the existing identity and church tenancy tables intact and add only new bounded domains:

1. **Public church profile** — one-to-one with an organisation; explicit publication status and approved public fields (name, public slug/URL, description, country/region/city, language, tradition/affiliation self-description, public contact/website, logo/cover). Private contact fields and internal settings remain on existing tenant tables.
2. **Church follow** — user-to-organisation relationship, independent from church membership and community membership.
3. **Global community** — global owner/creator identity, public/private/unlisted visibility, metadata, moderation state and clear community scope. Do not attach every community to an organisation.
4. **Community membership** — user-to-community relationship with member/moderator/owner roles, status, join/leave history and moderation state. Joining must not create a church membership.
5. **Moderation/report/block records** — scoped to community/platform, with auditable actions and abuse controls.
6. **Global event and registration** — only after ownership, audience, privacy, capacity, cancellation and discovery rules are specified; event registration remains separate from church membership and community membership.

All proposed tables require RLS enabled and forced at creation, explicit grants, positive and negative tests, cross-tenant boundary tests, and explicit rules for public vs authenticated access. Public search should use safe published projections, not bypass tenant RLS.

### 8.6 Immediate next engineering sequence

1. Re-run the current database workflow and capture successful results for the current migration commit.
2. Complete a generated object inventory from the full migration set and compare it against `DATABASE_SCHEMA.md` (the previous audit counted migration files, not every SQL object/table).
3. Review every later migration's policies and grants, including cells, church networks, services and department MFA, rather than extrapolating from Phase-1 RLS.
4. Review the full Vitest API test suite and confirm each test area has positive and negative cases.
5. Write a short design specification for public church profiles and global communities; then prepare an additive migration and RLS test plan for review.

No application code, database migration, live database or deployed policy was modified during this deeper review.
