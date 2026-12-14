// Phase 0/1 browser workflow on the real Next.js build: a director schedules rehearsals (team + whole organisation) and a member
// sees invitations, the unread badge, the inbox, mark-read, changes needing reconfirmation, and cancelled rehearsals. Local stand-in stack only.
import { chromium, BASE, ORG, psql, check, login, keyInBrowserAssets, finish } from './common.mjs'
const TEAM = 'f2000000-0000-4000-8000-000000000001', EMPTY = 'f2000000-0000-4000-8000-000000000002'
psql(`insert into public.teams (id, organisation_id, name, category) values ('${TEAM}','${ORG}','Vocals','vocal'),('${EMPTY}','${ORG}','Sound','sound')`)
psql(`insert into public.team_memberships (organisation_id, team_id, membership_id) values ('${ORG}','${TEAM}','f1000000-0000-4000-8000-000000000006'),('${ORG}','${TEAM}','f1000000-0000-4000-8000-000000000007')`)
const browser = await chromium.launch()
const felix = await login(browser, 'felix'), erin = await login(browser, 'erin'), alice = await login(browser, 'alice')
const when = (days) => { const d = new Date(Date.now() + days * 86400000); d.setUTCHours(18, 0, 0, 0); return d.toISOString().slice(0, 16) }
const erinBadge = async () => { await erin.goto(`${BASE}/w/testband`); await erin.waitForLoadState('networkidle'); const b = erin.getByTestId('unread-badge'); return (await b.count()) ? Number((await b.first().innerText()).replace(/\D/g, '') || 0) : 0 }
async function schedule(page, title, { teams = [], everyone = false, invite = true, where = 'Church hall' } = {}) {
  await page.goto(`${BASE}/w/testband/rehearsals`); await page.waitForLoadState('networkidle')
  await page.getByText('Schedule a rehearsal').click(); await page.getByLabel('Title').fill(title); await page.getByLabel(/Starts/).fill(when(3)); await page.getByLabel('Where').fill(where)
  if (everyone) { await page.getByTestId('aud-everyone').check(); await page.getByTestId('aud-confirm').check() }
  for (const t of teams) await page.getByTestId(`aud-team-${t}`).check()
  if (!invite) await page.getByTestId('invite-later').check()
  await page.waitForTimeout(900)
  await page.getByRole('button', { name: 'Create rehearsal' }).click(); await page.waitForTimeout(2500)
}
check('member starts with no unread notifications', (await erinBadge()) === 0)

// 1. Selected-team rehearsal; the picker shows the head-count before anything is sent
await felix.goto(`${BASE}/w/testband/rehearsals`); await felix.waitForLoadState('networkidle')
await felix.getByText('Schedule a rehearsal').click(); await felix.getByTestId('aud-team-Vocals').check(); await felix.waitForTimeout(900)
check('picker previews the head-count for the chosen team (2 people)', /2\s+people/.test(await felix.getByTestId('audience-preview').innerText()), await felix.getByTestId('audience-preview').innerText())
await schedule(felix, 'Team practice', { teams: ['Vocals'] })
check('team rehearsal: Erin (team member) invited', psql(`select count(*) from rehearsal_participants p join rehearsals r on r.id=p.rehearsal_id where r.title='Team practice' and p.membership_id='f1000000-0000-4000-8000-000000000006'`) === '1')
check('team rehearsal: Alice (not in team) not invited', psql(`select count(*) from rehearsal_participants p join rehearsals r on r.id=p.rehearsal_id where r.title='Team practice' and p.membership_id='f1000000-0000-4000-8000-000000000001'`) === '0')

// 2. Whole-organisation rehearsal needs an explicit confirmation
await felix.goto(`${BASE}/w/testband/rehearsals`); await felix.getByText('Schedule a rehearsal').click()
await felix.getByTestId('aud-everyone').check(); await felix.waitForTimeout(900)
check('choosing everyone shows a required confirmation', (await felix.getByTestId('aud-confirm').count()) === 1)
check('preview says 3 people for everyone', /3\s+people/.test(await felix.getByTestId('audience-preview').innerText()))
await schedule(felix, 'Everyone practice', { everyone: true })
const orgInv = psql(`select count(*) from rehearsal_participants p join rehearsals r on r.id=p.rehearsal_id where r.title='Everyone practice'`)
check('whole-organisation rehearsal invites every active member (3 here: Alice, Erin, Felix)', orgInv === '3', orgInv)
check('whole-organisation invitations do not leak to the other organisation', psql(`select count(*) from rehearsal_participants p join rehearsals r on r.id=p.rehearsal_id where r.title='Everyone practice' and p.organisation_id <> '${ORG}'`) === '0')

// 3. Not-invited rehearsal creates no invitations
await schedule(felix, 'Draft practice', { teams: ['Vocals'], invite: false })
check('"save without inviting" invites nobody', psql(`select count(*) from rehearsal_participants p join rehearsals r on r.id=p.rehearsal_id where r.title='Draft practice'`) === '0')

// 4. Member side: badge, inbox, mark read
const n = await erinBadge()
check('member sees an unread badge for the two invitations', n === 2, n)
await erin.goto(`${BASE}/w/testband/notifications`); await erin.waitForLoadState('networkidle')
const body = await erin.locator('body').innerText()
check('inbox lists both invitations', body.includes('Team practice') && body.includes('Everyone practice') && !body.includes('Draft practice'))
check('director (actor) got no notification for own scheduling', psql(`select count(*) from notifications where recipient_membership_id='f1000000-0000-4000-8000-000000000007'`) === '0')
await erin.getByRole('button', { name: 'Mark read' }).first().click(); await erin.waitForTimeout(1500)
check('mark one read lowers the unread count to 1', psql(`select count(*) from notifications where recipient_membership_id='f1000000-0000-4000-8000-000000000006' and read_at is null`) === '1')
await erin.screenshot({ path: '/var/tmp/inbox.png' })

// 5. RSVP then a time change -> reconfirm cue + notification
const rid = psql(`select id from rehearsals where title='Team practice'`)
await erin.goto(`${BASE}/w/testband/rehearsals/${rid}`); await erin.waitForLoadState('networkidle')
await erin.getByRole('button', { name: 'I will be there' }).first().click(); await erin.waitForTimeout(1500)
psql(`select set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-4000-8000-000000000007","role":"authenticated"}',false)`)
await felix.goto(`${BASE}/w/testband/rehearsals/${rid}`); await felix.waitForLoadState('networkidle')
await felix.getByText('Edit details').click(); const startsInput = felix.locator('input[name=starts_local]'); if (await startsInput.count()) { await startsInput.first().fill(when(4)); await felix.getByRole('button', { name: /Save/ }).first().click(); await felix.waitForTimeout(2500) }
const changed = psql(`select count(*) from notifications where recipient_membership_id='f1000000-0000-4000-8000-000000000006' and rehearsal_id='${rid}' and kind in ('rehearsal_time_changed','rehearsal_changed')`)
check('editing the time notifies the member', changed === '1', changed)
await erin.goto(`${BASE}/w/testband/rehearsals/${rid}`); await erin.waitForLoadState('networkidle')
check('detail page asks the member to confirm again', (await erin.getByTestId('reconfirm').count()) > 0)
await erin.goto(`${BASE}/w/testband`); await erin.waitForLoadState('networkidle')
check('dashboard shows "Changed — confirm again"', (await erin.locator('body').innerText()).includes('confirm again'))

// 6. Cancel -> member sees it as Cancelled on the dashboard, and gets a notification
felix.on('dialog', (d) => d.accept())
await felix.goto(`${BASE}/w/testband/rehearsals/${rid}`); await felix.waitForLoadState('networkidle')
await felix.getByPlaceholder(/Reason/).fill('Hall closed'); await felix.getByRole('button', { name: 'Cancel rehearsal' }).click(); await felix.waitForTimeout(2500)
await erin.goto(`${BASE}/w/testband`); await erin.waitForLoadState('networkidle')
const dash = await erin.locator('body').innerText()
check('cancelled rehearsal stays visible on the member dashboard with a Cancelled badge', dash.includes('Team practice') && dash.includes('Cancelled'))
check('cancellation notification created', psql(`select count(*) from notifications where recipient_membership_id='f1000000-0000-4000-8000-000000000006' and rehearsal_id='${rid}' and kind='rehearsal_cancelled'`) === '1')
await erin.goto(`${BASE}/w/testband/notifications`); await erin.getByRole('button', { name: /Mark all as read/ }).click(); await erin.waitForTimeout(1500)
check('mark all read clears the unread count', psql(`select count(*) from notifications where recipient_membership_id='f1000000-0000-4000-8000-000000000006' and read_at is null`) === '0')
check('badge disappears after mark all read', (await erinBadge()) === 0)

// 7. Isolation: Alice cannot see Erin's notifications; other org sees nothing
const aliceBody = await (async () => { await alice.goto(`${BASE}/w/testband/notifications`); await alice.waitForLoadState('networkidle'); return alice.locator('body').innerText() })()
check("Alice's inbox does not show Erin's cancellation", !aliceBody.includes('Hall closed'))
const heidi = await login(browser, 'heidi'); await heidi.goto(`${BASE}/w/otherband/notifications`); await heidi.waitForLoadState('networkidle')
check("other organisation's inbox is empty of this org's rehearsals", !(await heidi.locator('body').innerText()).includes('Team practice'))
check('the service-role key is in no browser asset', keyInBrowserAssets() === false)
await browser.close(); process.exit(finish())
