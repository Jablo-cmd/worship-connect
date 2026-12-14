# Copy improvement plan: making WorshipSphere less church-specific

Status: PLAN ONLY. No copy has been changed by this plan. Scope is wording; no database, route or identifier changes.

## Findings
About 135 occurrences of "church", 25 "churches", 27 "ministry" and 15 "ministries", 10 "pastor" in `src/` (user-visible text plus identifiers).
Concentrated in: platform admin, workspace picker, claim and invite pages, services (publishing), songs (rights), network, cells, rehearsals.

## Principle
The product noun becomes **group** for the organisation, with "church, choir or worship team" used in marketing-style intros only.
The app already says "My groups" in the workspace header, so "group" is established. Keep worship and choir vocabulary (rehearsal, service, setlist, band, vocals).

## Proposed wording (user-facing only)
| Where | Now | Proposed |
|---|---|---|
| workspaces/page | Your churches / Churches | Your groups / All groups |
| workspaces/page | Ask your church for an invitation | Ask your group for an invitation |
| workspaces/page | not part of a church yet … Give your church this exact email | not part of a group yet … Give your group leader this exact email |
| workspaces/page | Add a church / manage all churches | Add a group / manage all groups |
| platform | All churches, Add a church, Church name, church's owner, Where is the church? | All groups, Add a group, Group name, the group's owner, Where is the group based? |
| platform actions | pastor@church.org placeholder, "Type the church's name" | owner@example.org, "Type the group's name" |
| claim page | Become the owner of your church | Become the owner of your group |
| invite page | Ask your church…; fallback "a church" | Ask your group…; fallback "a group" |
| role-scope-picker | Whole church | Whole group |
| services editor | Share with the church; The church sees this plan | Share with the group; Everyone in the group sees this plan |
| songs rights | Written by our own church; Why our church may use this song; church music rules | Written by our own group; Why our group may use this song; music rights rules |
| rehearsals forms | Starts (church time); e.g. Church hall | Starts (local time); e.g. Rehearsal room |
| teams roster | Everyone in the church is already on this team | Everyone in the group is already on this team |
| members | Remove X from this church? | Remove X from this group? |
| roster-actions | not a member of this church | not a member of this group |
| cells | pastor, home cell, prayer needs | Leave as is (cells are a church-ministry feature); change "pastor" to "leader" |
| network | ministry network, head office, branch church | group network, head office, branch group (feature stays; wording only) |
| live-card | sees this church as offline | sees this group as offline |

## Do not change
- Rights policy text structure and POLICY_VERSION (`v1`): a wording change is a legal-review decision (D-040); changing the version forces everyone to re-accept.
  Brand name was already updated; the "your church's responsibility" title should change only together with a reviewed version bump.
- Database names (`claim_church`, `platform_list_churches`, `church_*` columns, `create_church_group`), route paths, test data. These are technical identifiers.
- Documentation example "Fellowship Divine Ministries" (an example customer).

## Needs a decision
1. "Group" vs "organisation" as the main noun (group is the existing UI choice).
2. Whether cells and the church network features should be hidden for non-church groups (a feature-flag change, out of scope here).
3. Rights policy: reviewed neutral wording plus a version bump.

## Effort and risk
Roughly 20 files, text only, no schema change. Risk: tests that assert strings (real-app flows, browser harness) must be updated in the same change and re-run.
