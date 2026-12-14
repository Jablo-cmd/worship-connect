// Core-delivery browser workflow (real Next.js build, local stand-in stack): member profile (voice part), director dashboard (empty, permission-denied,
// populated, alerts), part-targeted rehearsal with a head-count preview, RSVP with note + running late, non-responder reminders, audience editing with
// sync, attendance recording + correction history, mobile overflow. Not real Supabase Auth/Realtime.
import { chromium, BASE, ORG, psql, check, login, keyInBrowserAssets, finish } from './common.mjs'
const TEAM = 'f2000000-0000-4000-8000-000000000001', EMPTY = 'f2000000-0000-4000-8000-000000000002'
const ERIN = 'f1000000-0000-4000-8000-000000000006', ALICE = 'f1000000-0000-4000-8000-000000000001'
psql(`insert into public.teams (id, organisation_id, name, category) values ('${TEAM}','${ORG}','Vocals','vocal'),('${EMPTY}','${ORG}','Sound','sound')`)
psql(`insert into public.team_memberships (organisation_id, team_id, membership_id) values ('${ORG}','${TEAM}','${ERIN}'),('${ORG}','${TEAM}','f1000000-0000-4000-8000-000000000007')`)
const browser = await chromium.launch()
const felix = await login(browser, 'felix'), erin = await login(browser, 'erin'), alice = await login(browser, 'alice')
const when = (days) => { const d = new Date(Date.now() + days * 86400000); d.setUTCHours(18, 0, 0, 0); return d.toISOString().slice(0, 16) }
const text = async (p) => p.locator('body').innerText()
const go = async (p, path) => { await p.goto(`${BASE}/w/testband${path}`); await p.waitForLoadState('networkidle') }

// 1. Director dashboard: empty state, then a plain member is refused
await go(felix, '/director')
check('director dashboard opens for a director', (await felix.getByTestId('director-dashboard').count()) === 1)
check('empty state tells the director what to do', (await felix.getByTestId('dir-empty').count()) === 1)
check('quick action to schedule a rehearsal is present', (await felix.getByTestId('dir-schedule').count()) === 1)
await go(erin, '/director')
check('a member sees a permission message, not director data', (await erin.getByTestId('director-denied').count()) === 1 && (await erin.getByTestId('director-dashboard').count()) === 0)
await go(erin, '')
check('member home has no director shortcut', (await erin.getByTestId('home-director').count()) === 0)
await go(felix, '')
check('director home links to the dashboard', (await felix.getByTestId('home-director').count()) === 1)

// 2. Member sets voice part + instrument
await go(erin, '/me')
await erin.getByTestId('voice-alto').check(); await erin.getByLabel('Main voice part').selectOption('alto'); await erin.getByTestId('instruments').fill('Piano'); await erin.getByLabel('Main instrument').fill('Piano')
await erin.getByTestId('music-form').getByRole('button', { name: 'Save' }).click(); await erin.waitForTimeout(1500)
check('voice part saved', psql(`select count(*) from member_voice_parts where membership_id='${ERIN}' and voice_part='alto' and is_primary`) === '1')
check('instrument saved', psql(`select count(*) from member_instruments where membership_id='${ERIN}' and lower(instrument)='piano' and is_primary`) === '1')

// 3. Part-targeted rehearsal: Alto of Vocals = Erin only
await go(felix, '/rehearsals')
await felix.getByText('Schedule a rehearsal').click(); await felix.getByLabel('Title').fill('Alto call'); await felix.getByLabel(/Starts/).fill(when(2)); await felix.getByLabel('Where').fill('Room 2')
await felix.getByTestId('aud-team-Vocals').check(); await felix.getByTestId('aud-voice-alto').check(); await felix.waitForTimeout(900)
check('preview shows exactly 1 person for Vocals + Alto', /1\s+person/.test(await felix.getByTestId('audience-preview').innerText()), await felix.getByTestId('audience-preview').innerText())
await felix.getByRole('button', { name: 'Create rehearsal' }).click(); await felix.waitForTimeout(2500)
const rid = psql(`select id from rehearsals where title='Alto call'`)
check('only the alto is invited', psql(`select string_agg(membership_id::text, ',') from rehearsal_participants where rehearsal_id='${rid}'`) === ERIN)
psql(`update rehearsals set starts_at = now() + interval '5 hours', ends_at = now() + interval '7 hours' where id='${rid}'`) // inside the 24h window so the running-late alert applies
const heidi = await login(browser, 'heidi'); await heidi.goto(`${BASE}/w/testband/rehearsals/${rid}`); await heidi.waitForLoadState('networkidle')
check('a person from another organisation cannot open the rehearsal', !(await text(heidi)).includes('Alto call'))

// 4. Member replies with a short note and running-late minutes
await go(erin, `/rehearsals/${rid}`)
await erin.getByTestId('rsvp-note').fill('Work until 7'); await erin.getByTestId('rsvp-late').fill('15'); await erin.getByRole('button', { name: 'I will be there' }).click(); await erin.waitForTimeout(1800)
check('reply, note and running-late saved', psql(`select response_status||'|'||response_note||'|'||running_late_minutes from rehearsal_participants where rehearsal_id='${rid}' and membership_id='${ERIN}'`) === 'accepted|Work until 7|15')

// 5. Director dashboard now populated with counts and alerts
await go(felix, '/director')
const dash = await text(felix)
check('dashboard lists the rehearsal with counts', dash.includes('Alto call') && /1 invited/.test(dash) && /1 accepted/.test(dash))
check('upcoming counter is 1', (await felix.getByTestId('dir-upcoming').innerText()) === '1')
check('running-late alert is shown', (await felix.getByTestId('dir-alerts').innerText()).includes('Running late'))
await felix.screenshot({ path: '/var/tmp/director.png', fullPage: true })

// 6. Whole-org rehearsal; non-responders get a reminder
await go(felix, '/rehearsals')
await felix.getByText('Schedule a rehearsal').click(); await felix.getByLabel('Title').fill('Wider call'); await felix.getByLabel(/Starts/).fill(when(3))
await felix.getByTestId('aud-everyone').check(); await felix.getByTestId('aud-confirm').check(); await felix.waitForTimeout(900)
await felix.getByRole('button', { name: 'Create rehearsal' }).click(); await felix.waitForTimeout(2500)
const wid = psql(`select id from rehearsals where title='Wider call'`)
await go(felix, `/rehearsals/${wid}`)
check('non-responder list is shown to the director', (await felix.getByTestId('non-responders').count()) === 1)
await felix.getByTestId('nudge-all').click(); await felix.waitForTimeout(1800)
check('reminders were sent to non-responders (not to the director)', Number(psql(`select count(*) from notifications where rehearsal_id='${wid}' and kind='rehearsal_nudge' and recipient_membership_id='${ALICE}'`)) === 1
  && psql(`select count(*) from notifications where rehearsal_id='${wid}' and kind='rehearsal_nudge' and recipient_membership_id='f1000000-0000-4000-8000-000000000007'`) === '0')

// 7. Audience editing: narrowing to an empty team removes audience-added people, keeps history rules
await felix.getByTestId('audience-editor').locator('summary').first().click()
await felix.getByTestId('audience-editor').getByTestId('aud-everyone').uncheck(); await felix.getByTestId('audience-editor').getByTestId('aud-team-Sound').check(); await felix.waitForTimeout(900)
await felix.getByTestId('audience-save').click(); await felix.waitForTimeout(2200)
check('narrowing the audience removed the people it had added', psql(`select count(*) from rehearsal_participants where rehearsal_id='${wid}'`) === '0', psql(`select count(*) from rehearsal_participants where rehearsal_id='${wid}'`))
check('audience change is audited', Number(psql(`select count(*) from audit_events where action='rehearsal.audience_set' and resource_id='${wid}'`)) >= 2)

// 8. Attendance record + correction history (make the rehearsal "now")
psql(`update rehearsals set starts_at = now() - interval '20 minutes', ends_at = now() + interval '90 minutes' where id='${rid}'`)
await go(felix, `/rehearsals/${rid}`)
const sel = felix.locator('select[aria-label^="Attendance of"]').first()
await sel.selectOption('present'); await felix.waitForTimeout(1500); await sel.selectOption('absent'); await felix.waitForTimeout(1500)
check('attendance recorded', psql(`select status from attendance_records where rehearsal_id='${rid}' and membership_id='${ERIN}'`) === 'absent')
await go(felix, `/rehearsals/${rid}`)
await felix.getByTestId('corrections').locator('summary').click()
check('correction history shows Present → Absent', /Present\s*→\s*Absent/.test(await felix.getByTestId('corrections').innerText()), await felix.getByTestId('corrections').innerText())
await go(erin, `/rehearsals/${rid}`)
check('member sees own attendance only, no director panels', (await text(erin)).includes('Your attendance') && (await erin.getByTestId('non-responders').count()) === 0 && (await erin.getByTestId('audience-editor').count()) === 0)

// 9. Mobile: no horizontal overflow on the dashboard or the detail page
const ctx = await browser.newContext({ viewport: { width: 375, height: 800 } }); const m = await ctx.newPage()
await m.goto(`${BASE}/login`); await m.getByLabel('Email').fill('felix@wc-test.example'); await m.getByLabel('Password').fill('Wc-Test-Password-1!'); await m.getByRole('button', { name: 'Sign in' }).click(); await m.waitForURL((u) => !u.pathname.startsWith('/login'))
for (const path of ['/director', `/rehearsals/${rid}`, '/rehearsals']) { await go(m, path); check(`mobile 375px: no horizontal overflow on ${path.replace(rid, ':id')}`, await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)) }
await m.screenshot({ path: '/var/tmp/director-mobile.png', fullPage: true })

check('the service-role key is in no browser asset', keyInBrowserAssets() === false)
await browser.close(); process.exit(finish())
