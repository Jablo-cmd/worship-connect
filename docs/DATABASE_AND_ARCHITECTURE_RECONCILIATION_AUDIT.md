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
