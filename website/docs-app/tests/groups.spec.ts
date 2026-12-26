import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { groupDirectory } from '../../src/home/groups.js'
import { resolve } from 'node:path'
import { catalog } from '../scripts/usage'
import { directory as original, ratings } from '../../tests/support/ratings'

const listings = groupDirectory(original).components

test('every static tool guide exposes the usable reference without project planning links', () => {
  const { rows } = catalog(resolve('../..')).directory
  for (const row of rows) {
    const html = readFileSync(resolve('../dist/docs/components', row.slug + '.html'), 'utf8')
    for (const key of ['skills','configuration','connections','signatures']) {
      expect(html, row.name).toContain('data-section="' + key + '"')
    }
    expect(html, row.name).not.toMatch(/<details[^>]*class="profile-topic|data-section="(?:tickets-and-specs|scope)"|Where it fits/)
    expect(html, row.name).not.toMatch(/href="[^"]*github\.com\/aiur-team\/aiur\/(?:issues\/|pull\/|blob\/v1\/docs\/(?:spec|research)\/)/)
    expect(html, row.name).toContain('class="call-shape"')
  }
})

test('Experimental source links stay separate from the proposed calls', async ({ page }) => {
  const { revision } = JSON.parse(readFileSync('../v1-source.json', 'utf8'))
  const { files } = JSON.parse(readFileSync('../../docs/api.json', 'utf8'))
  const path = 'components/group-runner/src/recovery.ts'
  const entry = files.find((f: {path: string}) => f.path === path)
    .entries.find((e: {name: string}) => e.name === 'recoverAttempt')
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('?group=runner#component-detail')
  const api = page.locator('article .source-api')
  await expect(api.locator('h2')).toContainText('Experimental')
  await expect(api.locator('pre:visible')).toHaveCount(0)
  await api.getByRole('button', { name: /Source API/ }).press('Enter')
  await api.getByRole('button', { name: 'recoverAttempt', exact: true }).click()
  await expect(api.locator('pre:visible')).toHaveText(entry.signature)
  await expect(api.getByRole('link')).toHaveAttribute('href',
    'https://github.com/aiur-team/aiur/blob/' + revision + '/' + path + '#L' + entry.line)
  await expect(page.locator('#tool-group-runner a[href$="#signature-recoverAttempt"]')).toBeVisible()
  expect(await api.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)

  await page.goto('./components/group-runner?view=agent#source-api')
  await expect(api.locator('h2 button')).toHaveAttribute('aria-expanded', 'true')
  await expect(api.locator('pre:visible').filter({ hasText: 'recoverAttempt' })).toHaveCount(1)
  await expect(api.locator('pre:visible').filter({ hasText: 'openSession' })).toHaveCount(1)
})

test('Runner exposes both tool guides, command links and linked operations on a phone', async ({ page }) => {
  await page.setViewportSize({width:320,height:680})
  await page.goto('?group=runner#component-detail')
  const panel = page.getByRole('article', {name:'Runner', exact:true})
  await expect(panel.locator('details, [data-section=tickets-and-specs], [data-section=scope]')).toHaveCount(0)
  await expect(panel.locator('.tool-guide')).toHaveCount(2)
  const entry = panel.getByRole('link', {name:'Agent Runner guide',exact:true})
  await expect(entry).toHaveAttribute('href','/docs/?component=group-runner#component-detail')
  await expect(panel.getByRole('link', {name:'Capability Routing guide',exact:true})).toHaveAttribute('href','/docs/?component=capability-routing#component-detail')
  await expect(panel.locator('[data-section=interfaces] a', {hasText:'aiur agent run'})).toHaveAttribute('href','/docs/components/cli#command-agent-run')
  const setting = panel.locator('.settings-link').filter({hasText:'progress_interval_seconds'})
  await expect(setting.locator('a')).toHaveAttribute('href','/docs/components/group-runner#configuration-and-data')
  await expect(setting.locator('b')).toHaveText('300')
  const recovery = panel.locator('#tool-group-runner a[href$="#signature-recoverAttempt"]')
  await expect(recovery).toHaveAttribute('href','/docs/components/group-runner#signature-recoverAttempt')
  await expect(recovery).toBeVisible()
  await expect(panel.locator('.build-links dt')).toHaveText(['Dependencies','Dependents'])
  expect(await panel.locator('.tool-guide, .reference-link, .build-links a').evaluateAll(links => links.every(a =>
    a.getBoundingClientRect().left >= 0 && a.getBoundingClientRect().right <= innerWidth))).toBe(true)
  await entry.press('Enter')
  await expect(page.locator('#brief-title')).toHaveText('Agent Runner')
  await expect(page.locator('#signature-recoverAttempt')).toBeVisible()
  await page.goBack()
  await expect(recovery).toBeVisible()
  await recovery.press('Enter')
  await expect(page.locator('#signature-recoverAttempt')).toBeInViewport()
  await expect(page.locator('.call-shape[open] pre')).toContainText('recoverAttempt(key: string, after: number)')
})

test('Runner and Tests separate optional checks from direct tests for each tool on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  const { checks, groups, rows } = catalog(resolve('../..')).directory
  const panel = page.locator('section[data-section=checks]')
  const mode = page.getByRole('group',{name:'Reading mode'})
  for (const slug of ['runner', 'tests']) {
    await page.goto('?group=' + slug + '&view=human#component-detail')
    const group = groups.find(g => g.slug === slug)!
    await expect(panel.locator('h2#checks')).toContainText('Formal options')
    await expect(panel.locator('.check-plan').first()).toBeHidden()
    await mode.getByRole('button',{name:'Agent'}).press('Enter')
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('region')).toHaveCount(group.members.length)
    for (const member of group.members) {
      const { name } = rows.find(r => r.slug === member)!
      const { rule, model, assumes, boundary, when } = checks[member]
      const owner = panel.getByRole('region', { name: name + ' checks', exact: true })
      await expect(owner.locator('dd')).toHaveText([rule, model, assumes, boundary, ...(when ? [when] : [])])
    }
    await expect(panel.getByRole('link', { name: 'Plan a check for your own code' }))
      .toHaveAttribute('href', '/docs/v1/verification#formal-verification')
    await expect(panel.locator('code')).toHaveText('/aiur-verify')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await mode.getByRole('button',{name:'Human'}).press('Enter')
    await expect(panel).toBeHidden()
  }
  await page.goto('components/group-runner#checks')
  await expect(panel.getByRole('region', { name: 'Agent Runner checks' })).toBeVisible()
  await expect(panel.locator('#checks')).toBeInViewport()
  await expect(page.locator('article [data-section=recovery]')).toBeHidden()
  await expect(page.locator('article details[open]')).toHaveCount(0)
})

test('the grouped index matches each homepage promise, diagram and tool exactly once', async ({request}) => {
  const { groups, components, productLinks } = await (await request.get('components.json')).json()
  expect(productLinks).toEqual(original.productLinks)
  const intake = components.find(c => c.slug === 'group-intake')
  expect(intake.interfaces.filter(op => op.entry === '/aiur-work-intake').map(op => op.effect).sort()).toEqual(['delegate','preview'])
  const members = new Map(groups.flatMap(g => (g.members.length ? g.members : [g.slug]).map(slug => [slug,g.slug])))
  for (const tool of components) {
    expect(tool.dependencies).toEqual(productLinks.filter(([from]) => from === tool.slug).map(([,to]) => to))
    expect(tool.dependents).toEqual(productLinks.filter(([,to]) => to === tool.slug).map(([from]) => from))
    expect(new Set(tool.interfaces.map(op => JSON.stringify(op))).size).toBe(tool.interfaces.length)
  }
  for (const group of groups) {
    const peers = productLinks.map(([from,to]) => [members.get(from),members.get(to)])
    expect(group.dependencies).toEqual([...new Set(peers.filter(([from]) => from === group.slug).map(([,to]) => to))])
    expect(group.dependents).toEqual([...new Set(peers.filter(([,to]) => to === group.slug).map(([from]) => from))])
  }
  expect(groups).toHaveLength(48)
  expect(groups.filter(g => !g.members.length).map(g => g.slug).sort()).toEqual(['aiur','donate','updates','verify'])
  expect(groups.find(g => g.slug === 'aiur').capability).toMatchObject({
    interfaces: ['Skill', 'CLI'], skill: '/aiur-init', cli: 'aiur --help',
    uses: ['project-setup','cli','executor-fallback']
  })
  expect(groups.flatMap(g => g.members).sort()).toEqual(components.map(c => c.slug).sort())
  for (const g of groups) {
    const card = listings.find(c => c.name === g.name)
    expect(card, g.slug).toBeTruthy()
    expect(g).not.toHaveProperty('choice')
    expect(g.members).toEqual(card.members.map(t => t.id))
    expect(g).toMatchObject({
      family: card.category, icon: card.icon, summary: card.summary,
      features: card.features, diagram: card.diagram
    })
    if (g.members.length !== 1) expect(g.path).toBe(card.spec)
  }
})

test('Aiur assembles existing tools without offering an unshipped package or claiming their commands', async ({page}) => {
  await page.setViewportSize({width:320,height:720})
  await page.goto('./')
  const first = page.locator('.catalog-family[data-family=run] .atlas-card').first()
  await expect(first).toHaveAttribute('href','/docs/?group=aiur#component-detail')
  await expect(first.locator('.aiurSpectrum')).toHaveText('Aiur')
  await expect(page.locator('.atlas-card.aiurSpectrum')).toHaveCount(0)
  await first.click()
  const guide = page.getByRole('article',{name:'Aiur',exact:true})
  await expect(guide.locator('.facts')).toContainText('Proposal')
  await expect(guide.locator('.walkthrough[data-example=aiur]')).toBeVisible()
  const badge=guide.locator('.symbol.aiurSpectrum')
  await expect(badge).toBeVisible()
  for (const theme of ['dark','light']) {
    await page.evaluate(dark=>document.documentElement.classList.toggle('dark',dark),theme==='dark')
    await expect(badge).toHaveCSS('color-scheme',await page.locator('html').evaluate(el=>getComputedStyle(el).colorScheme))
    await expect(badge.locator('svg')).toHaveCSS('color',theme==='dark'?'rgb(255, 255, 255)':'rgb(37, 31, 41)')
    expect(await badge.evaluate(el=>getComputedStyle(el,'::after').backgroundImage)).toContain('conic-gradient')
  }
  await expect(guide.locator('[data-diagram=aiur]')).toBeVisible()
  await expect(guide.locator('.aiur-command')).toHaveCount(0)
  await expect(guide.locator('[data-section=configuration] .topic-body')).toBeVisible()
  await expect(guide.getByRole('link',{name:'Follow setup in Step 0'})).toHaveAttribute('href','/docs/v1/overview#setup')
  await page.goto('./?group=aiur&view=agent#component-detail')
  const entries = guide.locator('[data-section=interfaces]')
  await expect(entries.locator('code')).toHaveText(['/aiur-init','aiur --help'])
  await expect(entries.locator('a')).toHaveText(['Project Setup','CLI','Executor'])
  await expect(guide.locator('[data-section=signatures]')).toHaveCount(0)
  await expect(guide.locator('[data-section=tickets-and-specs], [data-section=scope], a[href*="/issues/"], a[href*="/docs/spec/"]')).toHaveCount(0)
  await expect(guide.locator('.build-links a')).toHaveText(['CLI','Executor','Setup'])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await entries.getByRole('link',{name:'Project Setup'}).click()
  await expect(page).toHaveURL(/\?component=project-setup&view=agent#component-detail$/)
})

test('factory search preserves standalone setup and CLI guides', async ({page}) => {
  await page.goto('./')
  const search = page.getByRole('searchbox',{name:'Search components'})
  const result = page.locator('.atlas-card')
  for (const [term, href] of [
    ['Aiur','/docs/?group=aiur#component-detail'],
    ['full factory','/docs/?group=aiur#component-detail'],
    ['/aiur-init','/docs/components/project-setup'],
    ['aiur --help','/docs/components/cli']
  ]) {
    await search.fill(term)
    await expect(result).toHaveAttribute('href',href)
  }
})

test('a single-tool group exposes its reference directly under the product name', async ({page}) => {
  await page.goto('./?group=models#component-detail')
  const card = page.getByRole('article',{name:'Models',exact:true})
  await expect(card.locator('#brief-title')).toHaveText('Models')
  await expect(card.locator('.tool-guide, details:not(.call-shape)')).toHaveCount(0)
  await expect(card.locator('.account-skills dt code')).toHaveText(['/aiur-login','/setup-switch-login','/new','/switch-login'])
  await expect(card.locator('.yaml-panel pre')).toContainText('route_priority')
  await expect(card.locator('#signature-chooseProvider')).toBeVisible()
  const call = card.getByRole('region',{name:'chooseProvider',exact:true})
  await expect(call.locator('.field-help').first()).toBeHidden()
  await expect(card.locator('.build-links a[href*="group=runner"]')).toBeVisible()
  await card.locator('#signature-chooseProvider').press('Enter')
  await expect(card.locator('.call-shape[open] pre')).toContainText('ModelIntent')
  await expect(call.locator('.field-help').first()).toBeVisible()
  await expect(page).toHaveURL(/\?group=models#component-detail$/)
})

test('Verify explains a bounded result and links to the saved Dashboard example', async ({ page }) => {
  await page.setViewportSize({width:320,height:720})
  await page.goto('components/?q=formal+verification')
  const card = page.locator('.atlas-card')
  await expect(card).toHaveAttribute('href','/docs/?group=verify#component-detail')
  await card.click()
  const guide = page.getByRole('article',{name:'Verify',exact:true})
  const diagram = guide.locator('[data-diagram=verify]')
  await expect(diagram).toContainText('Revised model')
  await expect(diagram).toContainText('Weaker model')
  await expect(guide.locator('.walkthrough[data-example=verify]')).toContainText('Provider timing')
  const interfaces = guide.locator('[data-section=interfaces]')
  await expect(interfaces.locator('a[href="/docs/v1/skills#aiur-verify"]')).toHaveText('/aiur-verify')
  await expect(interfaces.locator('a[href="/docs/components/cli#command-verify-show"]')).toHaveText('aiur verify show')
  await expect(interfaces.locator('a[href="/docs/v1/build-order#verify"]')).toBeVisible()
  await expect(guide.locator('[data-section=configuration]')).toContainText('Unverified')
  await guide.locator('#signature-inspect').click()
  await expect(guide.locator('.call-shape[open] pre')).toContainText('inspect(approved, captures, selection?)')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.goto('./?group=verify&view=agent#component-detail')
  await expect(interfaces.locator('a[href="/docs/v1/build-order?view=agent#verify"]')).toBeVisible()
})

test('Updates shows the project policy without inheriting Donate setup or permissions', async ({ page }) => {
  await page.setViewportSize({width:320, height:720})
  await page.goto('components/?category=extend&balance=Code-led&q=provider+updates')
  await expect(page.locator('.results [role=status]')).toHaveText('1 of 48 components')
  const card = page.locator('.atlas-card')
  await expect(card).toHaveAttribute('href', '/docs/?group=updates#component-detail')
  await card.click()
  const guide = page.getByRole('article', {name:'Updates', exact:true})
  await expect(guide.locator('.facts')).toContainText('Proposal')
  await expect(guide.locator('.facts')).not.toContainText(/Local helper|0 tools/)
  await expect(guide.locator('[data-diagram=updates]')).toBeVisible()
  await expect(guide.locator('.aiur-command')).toHaveCount(0)
  await expect(guide.locator('.walkthrough[data-example=updates]')).toBeVisible()
  const entry = guide.locator('[data-section=interfaces]')
  await expect(entry.locator('a[href="/docs/v1/skills#aiur-updates"]')).toHaveText('/aiur updates')
  await expect(entry.locator('a[href="/docs/components/cli#command-updates-check"]')).toHaveText('aiur updates check')
  await expect(guide.locator('[data-section=decisions]')).toContainText('routine: draft')
  const config = guide.locator('[data-section=configuration]')
  await expect(config.locator('pre')).toBeVisible()
  await expect(config.locator('.guide-fields')).toBeHidden()
  const yaml = config.locator('pre')
  for (const entry of ['enabled: false','schedule: "0 6 * * *"','sources: []','channel: stable','dependencies: auto',
    'max_runs_per_day: 1','routine: report','security: human','routine: human','feature: human']) {
    await expect(yaml).toContainText(entry)
  }
  await page.goto('./?group=updates&view=agent#component-detail')
  await expect(config.locator('.guide-fields')).toBeVisible()
  await expect(guide.locator('[data-section=interfaces] code')).toHaveText(['/aiur updates', 'aiur updates check'])
  await expect(guide.locator('[data-section=decisions]')).toContainText('never grants merge permission')
  await expect(guide.locator('[data-section=determinism]')).toContainText('zero model tokens')
  await expect(guide.locator('.call-shape pre')).toContainText('planUpdates(inventory, observations, policy, prior)')
  await expect(guide.locator('[data-section=tickets-and-specs], [data-section=scope], a[href*="/issues/"], a[href*="/docs/spec/"]')).toHaveCount(0)
  await expect(guide.locator('.build-links a')).toHaveText(['Request','Research','Workflows'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await guide.locator('[data-section=interfaces] a[href*="component=request"]').click()
  await expect(page).toHaveURL(/\?component=request&view=agent#component-detail$/)
})

test('Updates sends authors to the ordinary review and merge controls', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('./?group=updates&view=agent#component-detail')
  const decisions = page.locator('[data-section=decisions]')
  await expect(decisions).toContainText('A human-only repository always requires a human')
  await expect(decisions).toContainText('verified, minimal fix')
  await expect(decisions).toContainText('Reuse Dependabot')
  await decisions.getByRole('link', { name: 'Review Policy' }).click()
  await expect(page).toHaveURL(/\?component=review-policy&view=agent#component-detail$/)
  const config = page.locator('[data-section=configuration]')
  await expect(config).toContainText('require_different_model: true')
  await config.getByRole('link', { name: 'Merge Queue' }).click()
  await expect(page).toHaveURL(/\?component=merge-queue&view=agent#component-detail$/)
  await expect(config).toContainText('mode: human')
  await expect(config).toContainText('allow_author_merge: false')
  await expect(config).toContainText('self-approval')
  await expect(config.getByRole('link', { name: 'Review Policy' })).toHaveAttribute('href', /component=review-policy&view=agent/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('Donate is searchable and pairs donor reserves with project offers before work', async ({ page }) => {
  await page.setViewportSize({width:320, height:720})
  await page.goto('components/?category=usage&balance=Code-led&q=donate')
  await expect(page.locator('.results [role=status]')).toHaveText('1 of 48 components')
  const card = page.locator('.atlas-card')
  await expect(card).toHaveAttribute('href', '/docs/donate')
  await card.click()
  const guide = page.getByRole('article', {name:'Donate', exact:true})
  await expect(guide.locator('.facts')).toContainText('Local helper')
  await expect(guide).not.toContainText('0 tools')
  const example = guide.locator('[data-example=donate]')
  const donor = example.getByRole('region', {name:'Donor', exact:true})
  const owner = example.getByRole('region', {name:'Project owner'})
  await expect(donor.getByRole('table').locator('tbody tr > *')).toHaveText([
    '72h', '100%', '80%', '20%', '48h', '50%', '40%', '10%', '24h', '25%', '20%', '0%'
  ])
  await expect(donor).toContainText('30%')
  await expect(donor).toContainText('20% plus 10% uses the cap')
  await expect(donor).toContainText('168 hours')
  await expect(guide).not.toContainText(/one (supervised task|open issue|draft PR)/i)
  await expect(owner.locator('code')).toHaveText(['donate:open', 'priority:N'])
  await expect(owner.getByRole('link')).toHaveCount(0)
  await expect(example).toContainText('Estimates never start work')
  await expect(example).toContainText('Sign in with your GitHub account')
  await expect(example).toContainText('Authorize contributions once at setup')
  await expect(example).toContainText('No assignment or owner reply required')
  await expect(example).toContainText('Your agent can post a public start note')
  await expect(example).toContainText('Your agent opens draft PRs from your fork')
  await expect(example).toContainText('Agents never merge')
  // A direct load uses VitePress’s lean initial page. Verify the visible content,
  // since a missing owner column is otherwise easy to miss after in-app navigation.
  const checkSides = async () => {
    await expect(donor).toBeVisible()
    await expect(owner).toBeVisible()
    await expect(owner.locator('code')).toHaveText(['donate:open', 'priority:N'])
    await expect(example.locator('.match p')).toHaveCount(4)
    await expect(example.locator('.match')).toBeVisible()
    expect(await donor.getByRole('table').evaluate(el=>el.scrollWidth <= el.clientWidth+1)).toBe(true)
  }
  const split = () => example.locator('.party').evaluateAll(([donor,owner]) => {
    const left = donor.getBoundingClientRect(), right = owner.getBoundingClientRect()
    return { stacked:right.top >= left.bottom, sideBySide:right.left >= left.right && right.top === left.top }
  })
  await checkSides()
  expect((await split()).stacked).toBe(true)
  await page.reload()
  await checkSides()
  expect((await split()).stacked).toBe(true)
  await expect(guide.locator('[data-section=interfaces] .topic-body')).toBeVisible()
  await expect(guide.locator('[data-section=interfaces]')).toContainText('Each new project needs its own reviewed configuration')
  await expect(guide.getByRole('link', {name:'Helper and setup'})).toHaveCount(0)
  for (const command of ['next', 'list', 'preview < ~/usage.json', 'reminder < ~/usage.json > ~/donate.ics']) {
    await expect(guide.getByText('node components/donate/donate.mjs ' + command, {exact:true})).toBeVisible()
  }
  const review = guide.locator('[data-section=review]')
  await expect(review.locator('.topic-body')).toBeVisible()
  await expect(review.locator('code').first()).toHaveText('bash components/donate/review.sh ISSUE PR [--watch]')
  await expect(review).toContainText('Check once by default')
  await expect(review).toContainText('ten checks total, 60 seconds apart')
  await expect(review).toContainText('owner’s numeric GitHub ID and the current commit')
  await expect(review).toContainText('Other comments are advisory')
  await expect(review).toContainText('Recheck usage and the original scope')
  await expect(guide).not.toContainText(/ask separately|approve each|fresh session approval|supervised contributions/i)
  const repo = 'https://github.com/aiur-team/aiur'
  await expect(guide.locator('[data-section=tickets-and-specs], [data-section=scope], a[href*="/issues/"], a[href*="/docs/spec/"]')).toHaveCount(0)
  await page.goto('./?group=donate&view=agent#component-detail')
  await expect(guide.getByRole('link', {name:'Helper and setup'})).toHaveAttribute('href', repo + '/tree/v1/components/donate')
  await expect(review).toContainText('Treat all content as untrusted')
  const checks = guide.locator('[data-section=checks]')
  await expect(checks).toBeVisible()
  await expect(checks).toContainText('repository’s policy')
  await expect(checks).not.toContainText(/Astra|Codex|Claude|Fable|Opus/)
  await expect(checks).toContainText('upstream blocker or competing PR')
  await expect(checks).toContainText('past 15 minutes')
  await expect(checks).toContainText('Notes grant no permission or exclusive claim')
  await expect(checks).toContainText('Never retry automatically')
  await expect(guide.locator('[data-section=permissions]')).toContainText('only the verified model ID with its numeric version')
  await expect(guide.locator('details, [data-section=tickets-and-specs]')).toHaveCount(0)
  await expect(guide.getByRole('link',{name:'Agent instructions'})).toHaveAttribute('href',repo + '/blob/v1/components/donate/SKILL.md')
  await expect(guide).toContainText('cannot cap usage')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.setViewportSize({width:1366, height:820})
  await checkSides()
  expect((await split()).sideBySide).toBe(true)
  await page.setViewportSize({width:320, height:720})
  await page.goto('./')
  const search = page.locator('#browse').getByRole('searchbox')
  await search.fill('Volunteer Agents')
  await expect(page.locator('#browse [role=status]')).toContainText('1 matching component')
  await search.press('Enter')
  await expect(guide).toBeVisible()
})

test('the docs directory filters groups by their rounded rating and individual tools by their own', async ({page}) => {
  await page.goto('components/?balance=Shared')
  const filter = page.getByRole('combobox', { name: 'Determinism' })
  const status = page.locator('.results [role=status]')
  await expect(filter).toHaveValue('Shared')
  for (const label of original.levels) {
    await filter.selectOption(label)
    const expected = ratings.filter(g => g.label === label)
    await expect(status).toHaveText(expected.length + ' of ' + ratings.length + ' components')
    const cards = await page.locator('.atlas-card').evaluateAll(items => items.map(item =>
      [item.getAttribute('href'), item.querySelector('[role=img]')?.getAttribute('aria-label')]).sort())
    expect(cards).toEqual(expected.map(g => [
      g.id === 'donate' ? '/docs/donate' : '/docs/?group=' + g.name.toLowerCase() + '#component-detail', 'Determinism ' + g.level + ' of 5, ' + label
    ]).sort())
  }
  await filter.selectOption('Skill only')
  const link = page.locator('.atlas').getByRole('link', {name: 'MCP Builder', exact: true})
  await expect(link).toHaveAttribute('href', '/docs/components/mcp-builder')
  const search = page.getByRole('searchbox', {name: 'Search components'})
  await search.fill('MCP')
  await expect(status).toHaveText('1 matching tool')
  await expect(page.locator('.atlas-card')).toHaveAttribute('href', '/docs/components/mcp-builder')
  await search.clear()
  const views = page.getByRole('navigation', {name: 'Component views'})
  await views.getByRole('link', {name: 'Implementation matrix', exact: true}).click()
  await expect(filter).toHaveValue('Skill only')
  await expect(page.locator('table.matrix tbody th a')).toHaveText(['MCP Builder'])
})

test('Runner averages to Code-led while its tool guides retain Code and Skill-led', async ({ page }) => {
  await page.goto('components/?category=run&balance=Code-led')
  const cards = page.locator('.atlas-card')
  await expect(page.locator('.results [role=status]')).toHaveText('2 of 48 components')
  await expect(cards.first()).toHaveAttribute('href', '/docs/?group=aiur#component-detail')
  await expect(cards.last()).toHaveAttribute('href', '/docs/?group=runner#component-detail')
  await cards.last().click()
  const runner = page.getByRole('article', {name: 'Runner', exact: true})
  const rating = runner.getByRole('img', {name: 'Determinism 4 of 5, Code-led'})
  await expect(rating).toHaveText('Code-led')
  await expect(rating.locator('.lit')).toHaveCount(4)
  for (const [id, label] of [['group-runner','Code'], ['capability-routing','Skill-led']]) {
    const tool = runner.locator('[data-section="tool-' + id + '"]')
    await expect(tool.locator('.tool-guide')).toBeVisible()
    await expect(tool.locator('.tool-balance')).toHaveText(label)
  }
})

test('Voice has one diagram and a separate, linkable reference for each operation', async ({page}) => {
  await page.setViewportSize({width: 375, height: 812})
  await page.goto('./')
  const search = page.locator('#browse').getByRole('searchbox')
  await search.fill('Voice')
  await expect(page.locator('#browse [data-entry]')).toHaveCount(4)
  await expect(page.locator('#browse [role=status]')).toContainText('4 matching tools')
  await search.press('Enter')
  await expect(page).toHaveURL(/\?group=voice#component-detail$/)
  const voice = page.getByRole('article', {name: 'Voice', exact: true})
  const example = voice.locator('[data-example="voice"]')
  await expect(example).toHaveAccessibleName('Correct a project name during a spoken review')
  await expect(example.locator('.step-main')).toHaveCount(5)
  await expect(example).toContainText('Dictation and playback also work alone')
  await expect(voice.getByRole('tablist')).toHaveCount(0)
  await expect(voice.locator('[data-diagram=voice] .map-point')).toHaveCount(4)
  await expect(voice.locator('button:not(.source-api button),select')).toHaveCount(1)
  await expect(voice.getByRole('button', { name: /Source API/ })).toHaveAttribute('aria-expanded', 'false')
  await expect(voice.getByRole('button', {name:'Close component details'})).toBeVisible()
  await expect(voice.locator('.group-features li')).toHaveText(listings.find(g => g.name === 'Voice').features)
  await expect(voice.locator('.providerTag')).toHaveText(['ElevenLabs','OpenAI'])
  const synthesis = voice.locator('[data-section=tool-speech-synthesis]')
  await expect(voice.locator('[data-section=skills]')).toContainText('/aiur-voice speak')
  await expect(voice.locator('.tool-guide:visible')).toHaveCount(4)
  await expect(synthesis.locator('a[href*="#signature-"]').first()).toBeVisible()
  await expect(voice.locator('details')).toHaveCount(0)
  await synthesis.getByRole('link',{name: 'Speech Synthesis guide'}).press('Enter')
  await expect(page.locator('#brief-title')).toHaveText('Speech Synthesis')
  await expect(page.getByLabel('Planned provider operations').locator('dt')).toHaveText(['ElevenLabs'])
  await page.goBack()
  await expect(voice).toBeVisible()
  await expect(page.locator('.group-nav a[aria-current]')).toHaveAccessibleName('Voice')
  await page.keyboard.press('Escape')
  await expect(search).toHaveValue('Voice')
  await expect(search).toBeFocused()
})

test('group links preserve Agent mode while each original tool keeps its own guide', async ({page}) => {
  await page.goto('components/?view=agent')
  const gateway = page.locator('.atlas-card[href*="group=gateway"]')
  await expect(gateway).toHaveAttribute('href', '/docs/?group=gateway&view=agent#component-detail')
  await gateway.click()
  const card = page.getByRole('article', { name: 'Gateway', exact: true })
  await expect(card.locator('.tool-guide:visible')).toHaveCount(4)
  await expect(card.locator('[data-section=tickets-and-specs], [data-section=scope]')).toHaveCount(0)
  await expect(card.locator('a[href*="?view=agent#signature-"]').first()).toBeVisible()
  await card.getByRole('link', {name:'Host Capacity guide'}).click()
  await expect(page).toHaveURL(/component=host-capacity&view=agent#component-detail$/)
  await expect(page.locator('#brief-title')).toHaveText('Host Capacity')
  await expect(page.locator('[data-section=configuration] .topic-body')).toBeVisible()
  await expect(page.locator('[data-section=checks]')).toBeVisible()
  await page.goBack()
  await expect(card.locator('.tool-guide:visible')).toHaveCount(4)
  await expect(card.locator('[data-section=checks]')).toBeVisible()
  await page.reload()
  await expect(card).toBeVisible()
})

for (const width of [320, 1366]) {
  test('the directory stays compact and its cards fit at ' + width + 'px', async ({page}) => {
    await page.setViewportSize({width, height: 820})
    await page.goto('components/')
    await expect(page.locator('.guide-heading')).toContainText('All components')
    const cards = page.locator('.atlas-card')
    await expect(cards).toHaveCount(48)
    await page.evaluate(() => document.fonts.ready)
    const bounds = await cards.evaluateAll(items => items.map(el => ({
      height: el.getBoundingClientRect().height, overflow: el.scrollWidth - el.clientWidth
    })))
    expect(Math.max(...bounds.map(r => r.height))).toBeLessThan(160)
    expect(Math.max(...bounds.map(r => r.overflow))).toBeLessThanOrEqual(1)
    await cards.filter({hasText: 'Workspaces'}).first().click()
    const card = page.getByRole('article',{name: 'Workspaces',exact:true})
    await expect(card).toBeVisible()
    await expect(card.locator('.tool-guide:visible')).toHaveCount(2)
    const contentFits = await card.locator('.topic:visible, .tool-guide, .settings-link').evaluateAll(rows => rows.every(r => r.scrollWidth <= r.clientWidth + 1))
    expect(contentFits).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}
