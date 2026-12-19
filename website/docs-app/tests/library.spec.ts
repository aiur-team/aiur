import { test, expect } from '@playwright/test'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { assemble, readInputs, research, validate, type Inputs } from '../scripts/audit'
import { loadChecks, loadExamples, methodLabels } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/examples.mts'
import { loadOptions } from '../../../docs/research/2026-12-17-reuse-options/reuse.mts'

const root = resolve('../..')
const { entries, directory } = assemble(root)
const dist = resolve('../dist/docs')
const file = (path: string) => readFileSync(resolve(dist, path), 'utf8')

test('rejects corrupt evidence, mappings, dependencies and estimates', () => {
  const invalid: Array<(i: Inputs) => void> = [
    i => { i.findings.pop() },
    i => { i.findings[0].id = i.findings[1].id },
    i => { i.tickets[0].members[0] = 'unknown' },
    i => { i.tickets.find(t => t.depends_on.length)!.depends_on[0] = 'BO-77' },
    i => { i.findings[0].current = 'Nearly' },
    i => { i.findings[0].ready = 'Built' },
    i => { i.findings[0].effort = 'C4' },
    i => { i.findings[0].estimate = '' },
    i => { i.findings[0].days = [5, 1] },
    i => { i.findings[0].evidence[0] = 'README.md#L999999' },
    i => { i.findings[0].evidence = ['README.md'] },
    i => { i.findings[0].current = 'Built'; i.findings[0].evidence = ['README.md', 'NOTICE', 'LICENSE'] }
  ]
  for (const corrupt of invalid) {
    const inputs = readInputs(root)
    corrupt(inputs)
    expect(() => validate(root, inputs), String(corrupt)).toThrow()
  }
})

test('workspace retention keeps the V0 example separate from the V1 proposal', async ({ page }) => {
  await page.goto('components/workspace-manager#workspace-retention')
  await expect(page.locator('main #workspace-retention')).toBeVisible()
  const proposal = page.locator('main pre').filter({ hasText: 'trash_bytes' })
  await expect(proposal).toContainText('mode: report')
  await expect(proposal).toContainText('idle_hours: 24')
  await page.getByRole('link', { name: 'What V0 does today' }).click()
  await expect(page.locator('main #find-missed-workspaces')).toBeVisible()
  const current = page.locator('main pre').filter({ hasText: 'low_disk_percent' })
  await expect(current).toContainText('mode: dry_run')
  await expect(current).not.toContainText('trash_bytes')
  await expect(page.locator('main')).toContainText('younger entries')
  await page.getByRole('link', { name: 'V1 retention proposal' }).click()
  await expect(page).toHaveURL(/components\/workspace-manager#workspace-retention$/)
})

test('each public record has one static page, card, matrix row and search entry', () => {
  expect(file('index.html')).toContain('id="overview"')
  const index = JSON.parse(file('components.json'))
  const cards = file('components/index.html')
  const matrix = file('components/matrix.html')
  const search = file('assets/chunks/' + readdirSync(resolve(dist, 'assets/chunks'))
    .find(name => name.startsWith('@localSearchIndexroot.')))
  const options = new Map(loadOptions(root).map(o => [o.id, o.tools]))
  expect(index.components).toHaveLength(78)
  expect(index.totals).toEqual(directory.totals)
  expect(cards.match(/class="atlas-card"/g)).toHaveLength(78)
  expect(matrix.match(/scope="row"/g)).toHaveLength(78)
  for (const { summary: r, finding, capabilities, ticket } of entries) {
    const path = '/docs/components/' + r.slug
    const html = file('components/' + r.slug + '.html')
    expect(index.components.find((c: {id: string}) => c.id === r.id)).toMatchObject({ ...r, path })
    for (const page of [cards, matrix]) expect(page.includes('href="' + path + '"')).toBe(true)
    expect(search.includes('"' + path + '"'), path).toBe(true)
    expect(html.includes('<title>' + r.name.replaceAll('&', '&amp;') + ' | Aiur Docs')).toBe(true)
    expect(html).not.toMatch(/chatgpt\.com\/c\/|chatgpt\.site|<iframe|My review|aiur-library-1/)
    for (const field of ['using-it-today', 'standalone-v1-proposal', 'proposed-skill', 'integration-graph',
      'project-guidance', 'failure-and-recovery', 'what-remains', 'evidence', 'research-priorities']) {
      expect(html.includes('id="' + field + '"'), path + '#' + field).toBe(true)
    }
    const review = html.split('id="reuse-options"')[1]?.split('<h2')[0] ?? ''
    const tools = options.get(r.id)!
    expect(review.match(/<strong>Also considered<\/strong>/g)?.length, path).toBe(tools.length - 1)
    for (const tool of tools) {
      expect(review.includes('href="' + tool.url.replaceAll('&', '&amp;') + '"'), path + ' missing ' + tool.name).toBe(true)
    }
    for (const expected of ['Open for review', 'Aiur package wrapper', '<code>' + ticket.component + '</code>',
      'Dependency impact', 'Direct · ', 'Reuse · ', 'Candidate terms', 'Also considered', 'Research suggestion · ']) {
      expect(review.includes(expected), path + ' missing ' + expected).toBe(true)
    }
    for (const op of ticket.operations ?? []) {
      for (const value of [op.id, op.grant, op.bindings.http, op.bindings.client]) expect(html).toContain(value)
    }
    for (const c of capabilities) expect(html.includes('<code>' + c.id + '</code>'), c.id).toBe(true)
    for (const evidence of finding.evidence) expect(html.includes('/' + evidence + '"'), evidence).toBe(true)
    for (const status of [r.current, r.ready, r.effort, r.confidence]) {
      expect(html.includes('data-state="' + status + '"'), path + ' ' + status).toBe(true)
    }
  }
})

test('every verification plan and workflow example reaches its own component', () => {
  const location = resolve(root, research, 'implementation')
  const { tickets } = loadExamples(location)
  const { methods, workflows } = loadChecks(location, tickets)
  const specified = new Set<string>()
  for (const { summary: row } of entries) {
    const html = file('components/' + row.slug + '.html')
    const ids = tickets.filter(t => t.component === row.id).map(t => t.id)
    const method = methods.find(m => ids.includes(m.ticket))!
    const plan = html.split('id="verification-plan"')[1]?.split('<h2')[0] ?? ''
    expect(plan, row.id).toContain('Proposed for ' + method.ticket)
    expect(plan, row.id).toContain(methodLabels[method.method])
    expect(plan, row.id).toContain('href="/docs/v1/verification#')
    const cases = workflows.filter(w => ids.includes(w.ticket))
    expect(html.match(/<strong>Workflow example<\/strong>/g)?.length ?? 0, row.id).toBe(cases.length)
    for (const item of cases) {
      const detail = html.split('<summary>' + item.ticket)[1]?.split('</details>')[0] ?? ''
      expect(detail, item.ticket).toContain(item.check.split(' ').slice(0, 4).join(' '))
      specified.add(item.ticket)
    }
  }
  expect(specified.size).toBe(workflows.length)
})

test('provider guides separate execution, chat and brokered models', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('components/')
  const filter = page.getByLabel('Search components')
  for (const name of ['Muse Spark', 'Facebook', 'Kimi', 'DeepSeek', 'OpenRouter', 'Antigravity', 'Neon']) {
    await filter.fill(name)
    await expect(page.locator('.atlas-card').filter({ hasText: 'Agent Runner' })).toHaveCount(1)
  }
  await expect(page.locator('.atlas-card').filter({ hasText: 'Provider Selection' })).toHaveCount(1)
  await page.locator('.atlas-card').filter({ hasText: 'Agent Runner' }).click()
  await expect(page.locator('#provider-boundary')).toHaveCount(1)
  await page.locator('main').getByRole('link', { name: 'Google Neon via OpenRouter' }).click()
  await expect(page.locator('#select-neon-explicitly')).toBeInViewport()
  await expect(page.locator('main')).toContainText('openrouter:google/gemini-4-neon')
  await expect(page.locator('main')).toContainText('Claude Cloud or web')
  await expect(page.locator('main')).toContainText('seven coding backends across six families')
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  expect(await fits()).toBe(true)
  await page.locator('main').getByRole('link', { name: 'Claude App Server', exact: true }).click()
  await expect(page.locator('main')).toContainText('packages/aiur-claude')
  await expect(page.locator('main')).toContainText('thread map')
  expect(await fits()).toBe(true)
  await page.setViewportSize({ width: 1366, height: 900 })
  await page.goto('components/?q=Claude%20Cloud')
  for (const title of ['Shared Chat', 'Message Delivery']) {
    await expect(page.locator('.atlas-card').filter({ hasText: title })).toHaveCount(1)
  }
  await page.locator('.atlas-intro').getByText('Claude App Server (companion)').click()
  await expect(page.locator('h1')).toHaveText('Claude App Server')
  expect(await fits()).toBe(true)
  const backends = file('v0/index.html').split('id="backends"')[1]?.split('<h2')[0] ?? ''
  for (const route of ['codex', 'claude', 'claude-repl', 'muse', 'kimi', 'deepseek', 'openrouter']) {
    expect(backends).toContain('<code>' + route + '</code>')
  }
  expect(backends).not.toContain('requires explicit')
})

test('Khala separates channel audiences, listener attention and hosted delivery', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('components/group-chat')
  const main = page.locator('main')
  await main.getByRole('link', { name: 'Khala consumer check' }).click()
  await expect(page.locator('#channels-as-a-subcomponent')).toBeInViewport()
  await expect(main).toContainText('A fixed group')
  await expect(main).toContainText('1,024 shared scheduler cases')
  await expect(page.locator('#hosting-and-encryption')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await main.getByRole('link', { name: 'Use Khala today' }).click()
  await expect(main).toContainText('No automatic delivery or wake')
  await page.setViewportSize({ width: 1366, height: 900 })
  await main.getByRole('link', { name: 'How Khala fits into Aiur V1' }).click()
  await expect(page.locator('#VPSidebarNav').getByText('Khala and Aiur')).toBeVisible()
  await expect(page.locator('#upgrade-sequence')).toHaveCount(1)
})

test('all new static links and fragment targets exist', () => {
  const seen = new Set<string>()
  const paths = ['index.html', ...['components', 'v1', 'v0', 'khala'].flatMap(dir =>
    readdirSync(resolve(dist, dir)).filter(f => f.endsWith('.html')).map(f => dir + '/' + f))]
  const missing = new Set<string>()
  for (const path of paths) {
    const html = file(path)
    const base = new URL(path.replace(/(index)?\.html$/, ''), 'https://aiur.team/docs/')
    for (const [, href] of html.matchAll(/<a\b[^>]*? href="([^"]+)"/g)) {
      if (!href.startsWith('/docs/') && !href.startsWith('#')) continue
      const url = new URL(href, base)
      if (seen.has(url.href)) continue
      seen.add(url.href)
      let target = url.pathname.slice(6)
      if (!target || target.endsWith('/')) target += 'index'
      if (!target.endsWith('.json')) target += '.html'
      const anchor = decodeURIComponent(url.hash.slice(1))
      if (!existsSync(resolve(dist, target)) || (anchor && !file(target).includes('id="' + anchor + '"'))) {
        missing.add(path + ' → ' + href)
      }
    }
  }
  expect([...missing]).toEqual([])
})

test('directory remembers filters, matrix sorts and graph follows links', async ({ page }) => {
  await page.goto('components/')
  await expect(page.locator('.family')).toHaveCount(14)
  await page.getByRole('button', { name: /Filters/ }).click()
  await page.getByLabel('Research method').selectOption({ label: 'Compare Gas City & Beads' })
  await expect(page.locator('.atlas-card')).toHaveCount(6)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await page.getByLabel('Test input', { exact: true }).selectOption('BO-15')
  await expect(page.locator('.atlas-card')).toHaveCount(3)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await page.getByLabel('Search components').fill('provider-adapters')
  await expect(page.locator('.atlas-card')).toHaveCount(1)
  await page.getByRole('navigation', { name: 'Component views' }).getByText('Implementation matrix').click()
  await expect(page.locator('.matrix tbody tr')).toHaveCount(1)
  await page.reload()
  await expect(page.locator('.matrix tbody tr')).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await page.getByRole('button', { name: /Test inputs/ }).click()
  await page.getByRole('button', { name: /Test inputs/ }).click()
  await expect(page.locator('.matrix tbody tr').first()).toContainText('Component Tests')
  await page.goto('components/graph?focus=BO-15')
  await expect(page.locator('.focus-node')).toContainText('Request')
  await page.getByRole('button', { name: 'Shared Contracts', exact: true }).first().click()
  await expect(page).toHaveURL(/focus=BO-04/)
  await page.locator('.focus-node a').click()
  await expect(page.locator('h1')).toContainText('Shared Contracts')
})

test('follow a relevant skill without loading an unrelated sibling', async ({ page }) => {
  await page.goto('components/merge-queue#proposed-skill')
  const link = (name: string) => page.getByRole('link', {name, exact: true}).first()
  await expect(link('/aiur-pr-review ci')).toBeVisible()
  const rule = await link('Shared rule revision').getAttribute('href')
  expect(rule).toMatch(/skills.md#rule-revision$/)
  await link('/aiur-pr-review ci').click()
  await expect(page).toHaveURL(/ci-diagnosis#proposed-skill$/)
  await expect(link('Shared rule revision')).toHaveAttribute('href', rule!)
  await expect(link('/aiur-pr-review queue')).toHaveCount(0)
  await link('/aiur-pr-review evidence').click()
  await expect(page).toHaveURL(/pr-evidence-check#proposed-skill$/)
  await expect(link('Shared rule revision')).toHaveAttribute('href', rule!)
  await expect(link('/aiur-pr-review fidelity')).toHaveAttribute('href', /SKILLS.md#aiur-pr-review-fidelity$/)
})

test('shared skill routes remain separate from integration inputs', async ({ page }) => {
  await page.goto('components/graph?focus=BO-11')
  const graph = page.locator('.flow-grid')
  const routes = page.getByRole('region', { name: 'Related skill routes' })
  await expect(graph).toContainText('Test inputs · 3')
  await expect(graph).toContainText('PR Evidence Check')
  await expect(graph).not.toContainText('CI Diagnosis')
  await expect(routes).toContainText('/aiur-pr-review')
  await expect(routes.getByRole('button')).toHaveCount(4)
  await routes.getByRole('button', { name: /CI Diagnosis/ }).click()
  await expect(page).toHaveURL(/focus=BO-34/)
  await expect(graph).toContainText('GitHub Access')
  await expect(graph).not.toContainText('Merge Queue')
  await expect(routes).toContainText('Merge Queue')
  await page.getByRole('combobox', { name: 'Focus' }).selectOption('BO-15')
  await expect(routes).toHaveCount(0)
})

test('search indexes dynamic pages, proposed routes and the pinned comparison', async ({ page }) => {
  await page.goto('components/request#evidence')
  await expect(page.locator('#evidence')).toBeInViewport()
  await page.reload()
  await expect(page.locator('main')).toContainText('/aiur-request')
  // VitePress lazily fetches the index on the first search. Include its
  // transfer in the navigation budget before timing the local lookup.
  const index = page.waitForResponse(r => r.url().includes('@localSearchIndexroot.'))
  await page.locator('.DocSearch-Button').click()
  await page.locator('#localsearch-input').fill('provider-adapters')
  const response = await index
  expect(response.ok()).toBe(true)
  await response.finished()
  await expect(page.locator('#localsearch-list a[href*="/components/group-runner"]').first()).toBeVisible()
  await page.locator('#localsearch-input').fill('V1-19-B')
  await expect(page.locator('#localsearch-list a[href*="/components/group-workflow#verification-plan"]').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto('v1/benchmark')
  await expect(page.locator('.peers td a')).toHaveCount(52)
  await page.locator('.peers select').selectOption('symphony')
  await expect(page.locator('.peers td a')).toHaveCount(26)
})

test('phone layout, reduced motion and keyboard access', async ({ browser }) => {
  const page = await browser.newPage({ isMobile: true, viewport: { width: 360, height: 780 },
    deviceScaleFactor: 3, reducedMotion: 'reduce' })
  await page.addInitScript(() => localStorage.setItem('aiur-theme', 'light'))
  for (const path of ['components/', 'components/matrix', 'components/graph', 'components/request',
    'v1/architecture', 'v1/decisions', 'v1/roadmap', 'v1/benchmark']) {
    await page.goto(path)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path).toBe(true)
  }
  await page.goto('components/')
  await page.getByLabel('Search components').fill('BO-15')
  await expect(page.locator('.atlas-card')).toHaveCount(1)
  await page.locator('.atlas-card').focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/components\/request$/)
  await page.close()
})

test('V1 is home and the complete V0 guide keeps legacy bookmarks', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('h1')).toHaveText('Component guide')
  await expect(page.locator('.topics a')).toHaveCount(directory.categories.length)
  await page.getByRole('button', { name: 'Verify with PR Evidence Check' }).click()
  await expect(page.locator('.station-detail a')).toHaveAttribute('href', '/docs/components/pr-evidence-check')
  const name = directory.categories.find(c => c.includes('&'))!
  await page.locator('.topics a').filter({ hasText: name }).first().click()
  await expect(page.locator('.family')).toHaveCount(1)
  await expect(page.locator('.family h2')).toContainText(name)
  await page.goto('./#the-label-lifecycle')
  await expect(page).toHaveURL(/\/docs\/v0\/#the-label-lifecycle$/)
  await expect(page.locator('#the-label-lifecycle')).toBeInViewport()
  await page.locator('.VPNavBarMenu').getByText('V1 docs', { exact:true }).click()
  await expect(page.locator('#overview')).toHaveText('Component guide')
})

test('guides join the reviewed plan to illustrated examples', () => {
  const illustrated = new Set([15,36,39,47,48,51,52,56,58,59,60,70,71,75,76])
  for (const { summary: s, profile } of entries) {
    const html = file('components/' + s.slug + '.html')
    expect(html.includes('class="profile-value"'), s.id).toBe(true)
    expect(html.includes('class="interface-art"'), s.id).toBe(illustrated.has(Number(s.id.slice(3))))
    expect(html.match(/class="lifeline"/g), s.id).toHaveLength(3)
    expect(html.match(/class="payload"/g), s.id).toHaveLength(4)
    for (const field of ['who-decides','capabilities','interfaces','configuration-and-data','analytics','factory-comparisons']) {
      expect(html.includes('id="' + field + '"'), s.id + ' ' + field).toBe(true)
    }
    expect(html.includes('Determinism · ' + profile.level + '/5 · ' + s.balance), s.id).toBe(true)
    for (const p of profile.peers) expect(html.includes(p.url), p.url).toBe(true)
  }
})

test('sequence messages connect their participants at both screen sizes', async ({ page }) => {
  for (const width of [390, 1400]) {
    await page.setViewportSize({ width, height: 840 })
    await page.goto('components/group-runner')
    const check = await page.locator('.sequence').evaluate(node => {
      const rects = (s:string) => Array.from(node.querySelectorAll(s), e => e.getBoundingClientRect())
      const centers = rects('.lifeline').map(r => r.x + r.width/2)
      return rects('li').map((r, i) => {
        const lane = i===1 || i===2 ? 1 : 0
        return Math.abs(r.left-centers[lane]) < 2 && Math.abs(r.right-centers[lane+1]) < 2
      })
    })
    expect(check).toEqual([true, true, true, true])
  }
})

test('reuse comparison opens the cost of replacing a specific prototype', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('v1/roadmap#reuse-options')
  const comparisons = page.getByRole('region', { name: 'Compare reuse options' })
  const rows = comparisons.getByRole('listitem')
  await expect(rows).toHaveCount(directory.rows.length)
  const role = comparisons.getByLabel('Bash scope')
  await role.selectOption('Primary')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('TUI')
  await expect(rows.last()).toContainText('Session Launcher')
  await role.selectOption('Operation')
  await expect(rows).toHaveCount(10)
  await role.selectOption('Existing')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Experiment Statistics')
  await role.selectOption('None')
  await expect(rows).toHaveCount(65)
  await comparisons.getByRole('button', { name: 'Reset comparison' }).click()
  await comparisons.getByRole('searchbox').fill('bash')
  await expect(rows).toHaveCount(13)
  await comparisons.getByRole('searchbox').clear()
  await comparisons.getByLabel('First approach').selectOption('Bridge')
  await expect(rows).toHaveCount(8)
  await comparisons.getByLabel('Order by').selectOption('reuse')
  await expect(rows.last()).toContainText('Host Actions')
  const input = comparisons.getByRole('searchbox')
  await input.fill('no-such-dependency')
  await expect(rows).toHaveCount(0)
  await comparisons.getByRole('button', { name: 'Reset comparison' }).click()
  await expect(rows).toHaveCount(directory.rows.length)
  const agents = ['Agent Runner', 'Voice Conversation', 'Executor']
  for (const [tool, owners] of [
    ['DBOS', ['Workflow Engine']], ['LangGraph', ['Workflow Engine']],
    ['Vercel AI SDK', ['Agent Runner', 'Usage Ledger']],
    ['OpenAI Agents SDK', agents], ['@openai/agents', agents]
  ] as const) {
    await input.fill(tool)
    await expect(rows).toHaveCount(owners.length)
    for (const owner of owners) {
      const item = rows.filter({ has: page.getByRole('link', { name: owner, exact: true }) })
      await expect(item).toContainText(tool)
    }
  }
  await input.fill('graphology')
  await expect(rows).toHaveCount(1)
  await rows.getByRole('link', { name: 'Build Order' }).click()
  await expect(page).toHaveURL(/#reuse-options$/)
  await expect(page.locator('h2#reuse-options')).toBeVisible()
  const main = page.locator('main')
  await expect(main.getByText('Open for review', { exact: true })).toBeVisible()
  await expect(main.getByText(/^Direct · [0-9.]+–[0-9.]+ days$/)).toBeVisible()
  await expect(main.getByText(/^Reuse · [0-9.]+–[0-9.]+ days$/)).toBeVisible()
  await expect(main.getByRole('link', { name: 'Aiur package wrapper' })).toHaveAttribute('href', /architecture#interfaces$/)
  await expect(main.getByText('Later removal', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('agent handoff opens the reservation example without starting work', async ({page}) => {
  await page.setViewportSize({width: 360, height: 780})
  await page.goto('v1/roadmap#start-the-pilot')
  const main = page.locator('main')
  await expect(main.getByRole('link', {name: 'one-page agent handoff'})).toHaveAttribute('href', /\/V1\.md$/)
  await main.getByRole('link', {name: 'one reservation'}).click()
  await expect(page).toHaveURL(/components\/group-runner#ticket-examples$/)
  const example = main.locator('details').filter({hasText: 'V1-01-A'})
  await example.locator('summary').press('Enter')
  await expect(example.getByText(/Keep deadline 500/)).toBeVisible()
  await expect(example.getByRole('link', {name: 'Issue #9061'})).toHaveAttribute('href', /\/issues\/9061$/)
  await expect(example.locator('code')).toHaveText('node docs/v1.mts 9061')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('a waiting build keeps the active session visible in the V1 plan', async ({ page }) => {
  await page.goto('components/host-capacity')
  const grants = page.locator('main details').filter({ hasText: 'V1-28-C' })
  await grants.locator('summary').click()
  await expect(grants).toContainText('without consuming another session')
  await page.setViewportSize({width: 390, height: 844})
  await page.getByRole('link', { name: 'When a build waits and other work can continue' }).click()
  await expect(page.locator('main #when-a-build-waits')).toBeInViewport()
  await expect(page.locator('main blockquote').filter({ hasText: 'Build waiting' })).toContainText('Your session is active')
  await expect(page.locator('main')).toContainText('synchronous client might have to wait')
  await expect(page.locator('main')).toContainText('saving a project effort weight leaves dispatch priority unchanged')
  const split = page.locator('main table').filter({ hasText: 'Threads granted' })
  await expect(split.locator('tbody tr').first().locator('td')).toHaveText(['Shared prerequisite', '4', '4'])
  await expect(split.locator('tbody tr').last().locator('td')).toHaveText(['Independent feature', '4', '2'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.goto('components/group-scheduler')
  await expect(page.locator('main')).toContainText('V0 uses strict priority for new project starts')
  const challenge = page.locator('main details').filter({ hasText: 'V1-30-D' })
  await challenge.locator('summary').click()
  await expect(challenge).toContainText('Withdraw the host grant before dispatch')
  await expect(challenge).toContainText('verify the chosen test still gets the only grant')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('ticket impact has one proposed owner across the board and scheduler', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const component of ['build-activity-board', 'group-scheduler', 'group-build-order']) {
    await page.goto('components/' + component + '#ticket-examples')
    const link = page.getByRole('link', { name: 'Ticket impact proposal' })
    await expect(link).toHaveAttribute('href', /architecture#one-ticket-impact-calculation$/)
    if (component === 'group-build-order') {
      await expect(page.locator('main')).toContainText('Own the proposed pure TypeScript function ticketImpact(snapshot)')
      await link.click()
      await expect(page.locator('main #one-ticket-impact-calculation')).toBeInViewport()
      await expect(page.locator('main')).toContainText('Replaying the earlier snapshot still returns one')
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})

test('a reader can follow a bounded repair through the verification graph', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('v1/architecture')
  const main = page.locator('main')
  await main.getByRole('link', { name: 'loops, graphs and verification' }).click()
  await expect(page).toHaveURL(/\/v1\/verification$/)
  const graph = main.getByRole('group', { name: 'Example check result' })
  const status = main.getByRole('status')
  await expect(status).toContainText('Repair the rule')
  const stale = graph.getByRole('button', { name: 'Stale display' })
  await stale.press('Enter')
  await expect(stale).toHaveAttribute('aria-pressed', 'true')
  await expect(status).toContainText('Repair the display')
  await graph.getByRole('button', { name: 'Both pass' }).press('Space')
  await expect(stale).toHaveAttribute('aria-pressed', 'false')
  await expect(status).toContainText('Check the combined build')
  await expect(main).toContainText('4,051 inputs')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await main.getByRole('link', { name: 'experiments', exact: true }).click()
  await expect(main.locator('#formal-verification')).toBeInViewport()
})

test('workflow restart advice opens from the operation that owns the repair', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844})
  await page.goto('components/group-workflow#verification-plan')
  const main = page.locator('main')
  await expect(main.getByRole('heading', { name: 'Verification plan' })).toBeInViewport()
  const resume = main.locator('details').filter({hasText: 'V1-19-B'})
  await resume.locator('summary').press('Enter')
  await expect(resume).toContainText('Stop automatic returns')
  await main.getByRole('link', { name: 'Where a workflow tool helps' }).click()
  await expect(main.locator('#choose-a-workflow-tool')).toBeInViewport()
  const receipts = main.getByRole('table')
  await expect(receipts).toContainText('Accepted writes')
  await page.setViewportSize({width: 320, height: 650})
  await expect(receipts.getByRole('row')).toHaveCount(5)
  expect(await receipts.evaluate(t => t.scrollWidth <= t.clientWidth)).toBe(true)
  await expect(main.getByRole('link', { name: 'Tool comparison and licenses' })).toHaveAttribute('href', /WORKFLOW-TOOLS.md$/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
