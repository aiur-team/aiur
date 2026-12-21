import { test, expect } from '@playwright/test'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { readInputs, research, validate, type Inputs } from '../scripts/audit'
import { userGuides } from '../scripts/usage'
import { loadChecks, loadExamples } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/examples.mts'

const root = resolve('../..')
const { components, directory } = userGuides(root)
const implementation = resolve(root, research, 'implementation')
const dist = resolve('../dist/docs')
const file = (path: string) => readFileSync(resolve(dist, path), 'utf8')

test('rejects corrupt evidence, mappings, dependencies and estimates', () => {
  const invalid: Array<(i: Inputs) => void> = [
    i => { i.findings.pop() },
    i => { i.tickets[0].epic = 'unknown' },
    i => { i.epics[0].key = i.epics[1].key },
    i => { i.findings[0].id = i.findings[1].id },
    i => { i.findings.find(f => f.id === 'BO-70')!.evidence = [] },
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

const plain = (s: string) => s.replace(/<[^>]*>/g, '').replaceAll('&quot;', '"').replaceAll('&#39;', "'")
  .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')

test('the graph publishes only connections between visible guides and keeps the filed evidence intact', () => {
  const { tickets } = readInputs(root)
  const deferred = ['BO-70', 'BO-71']
  expect(tickets).toHaveLength(78)
  expect(tickets.flatMap(t => t.depends_on)).toHaveLength(125)
  const visible = tickets.filter(t => !deferred.includes(t.id))
  const { rows } = directory
  expect(rows.map(r => r.id)).toEqual(visible.map(t => t.id))
  expect(rows.flatMap(r => r.dependencies)).toHaveLength(122)
  for (const row of rows) {
    const inputs = visible.find(t => t.id === row.id)!.depends_on
    expect(row.dependencies, row.name).toEqual(inputs.filter(id => !deferred.includes(id)))
  }
})

test('workspace retention keeps the V0 example separate from the V1 proposal', async ({ page }) => {
  await page.goto('concepts/workspaces#find-missed-workspaces')
  await expect(page.locator('main #find-missed-workspaces')).toBeVisible()
  const current = page.locator('main pre').filter({ hasText: 'low_disk_percent' })
  await expect(current).toContainText('mode: dry_run')
  await expect(current).not.toContainText('trash_bytes')
  await expect(page.locator('main')).toContainText('younger entries')
  await page.getByRole('link', { name: 'V1 retention proposal' }).click()
  await expect(page).toHaveURL(/components\/workspace-manager#workspace-retention$/)
  const proposal = page.locator('main pre[aria-label="Example configuration"]')
  await expect(proposal).toBeVisible()
  await expect(proposal).toContainText('mode: report')
  await expect(proposal).toContainText('idle_hours: 24')
  await expect(proposal).toContainText('trash_bytes')
  await expect(proposal).not.toContainText('low_disk_percent')
})

test('each public record has one static page, card, matrix row and search entry', () => {
  expect(file('index.html')).toContain('id="overview"')
  const index = JSON.parse(file('components.json'))
  const cards = file('components/index.html').match(/<a class="atlas-card"[^>]*>[\s\S]*?<\/a>/g) ?? []
  const matrix = file('components/matrix.html')
  const rows = matrix.match(/<tr><th scope="row">[\s\S]*?<\/tr>/g) ?? []
  const search = file('assets/chunks/' + readdirSync(resolve(dist, 'assets/chunks'))
    .find(name => name.startsWith('@localSearchIndexroot.')))
  expect(index.scope).toContain('V1 proposals')
  expect(index.components).toEqual(JSON.parse(JSON.stringify(components)))
  for (const list of [components, cards, rows]) expect(list).toHaveLength(76)
  expect(components.flatMap(c => c.capabilities)).toHaveLength(112)
  for (const slug of ['phone-app', 'watch-app']) {
    expect(existsSync(resolve(dist, 'components', slug + '.html'))).toBe(false)
    expect(search.includes('/docs/components/' + slug)).toBe(false)
  }
  for (const group of ['current', 'ready', 'effort'] as const) {
    for (const [label, n] of Object.entries(directory.totals[group])) expect(matrix).toContain(label + ' <b>' + n + '</b>')
  }
  for (const g of components) {
    const r = directory.rows.find(row => row.slug === g.slug)!
    const href = 'href="' + g.path + '"'
    const card = cards.find(c => c.includes(href))!
    const row = rows.find(c => c.startsWith('<tr><th scope="row"><a ' + href))!
    for (const value of [r.name, r.goal, 'V0 ' + r.current, 'V1 ' + r.ready, 'Effort ' + r.effort])
      expect(plain(card), r.slug).toContain(value)
    expect([...row.matchAll(/data-state="([^"]+)"/g)].map(m => m[1]), r.slug)
      .toEqual([r.current, r.ready, r.effort, r.full, r.confidence, r.approach])
    const anchors = ['', '#determinism', '#proposed-skill', '#configuration-and-data', '#recovery']
    if (g.commands.length || g.channels.length || g.library.length) anchors.push('#interfaces')
    for (const hash of anchors) expect(search.includes('"' + g.path + hash + '"'), g.slug + hash).toBe(true)
    expect(plain(file('components/' + r.slug + '.html').split('</title>')[0])).toContain(r.name + ' | Aiur Docs')
  }
})

test('public guides omit development tickets, research links and private context', () => {
  const paths = ['index.html', 'components.json', ...['components', 'v1'].flatMap(dir =>
    readdirSync(resolve(dist, dir)).filter(f => f.endsWith('.html')).map(f => dir + '/' + f))]
  for (const path of paths) {
    const html = file(path)
    expect(html.match(/\b(?:phone|watch)[ -]app\b/i)?.[0], path).toBeUndefined()
    const bad = html.match(/chatgpt\.com\/c\/|chatgpt\.site|khala\.aiur\.team\/join\/|<iframe|My review|aiur-library-1|href="[^"]*\/docs\/research\/|node docs\/v1\.mts|github\.com\/aiur-team\/aiur\/(?:issues|pull)\/\d+|\b(?:BO|V1)-\d+\b/)
    expect(bad?.[0], path).toBeUndefined()
    expect(plain(html).match(/#\d{3,}\b/)?.[0], path).toBeUndefined()
  }
})

test('each filed verification plan and workflow example stays with its component in the repository', () => {
  const { tickets } = loadExamples(implementation)
  const { methods, workflows, handoffs } = loadChecks(implementation, tickets)
  const sections = new Map<string,string>()
  for (const row of readInputs(root).tickets) {
    const source = readFileSync(resolve(implementation, 'components', row.id + '.md'), 'utf8')
    const owned = tickets.filter(t => t.component === row.id)
    expect(owned.some(t => methods.some(m => m.ticket === t.id)), row.id).toBe(true)
    for (const t of owned) {
      const section = source.split('### ' + t.id + '\n')[1]?.split('### ')[0] ?? ''
      expect(section, t.id).toContain('https://github.com/aiur-team/aiur/issues/' + t.tracker + ')')
      sections.set(t.id, section)
    }
  }
  expect(sections.size).toBe(tickets.length)
  for (const m of methods) expect(sections.get(m.ticket), m.ticket).toContain(m.rule)
  for (const e of [...workflows, ...handoffs]) expect(sections.get(e.ticket), e.ticket).toContain(e.check)
})

test('provider guides separate execution, chat and brokered models', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('components/')
  const filter = page.getByLabel('Search components')
  for (const name of ['Muse Spark', 'Facebook', 'Kimi', 'DeepSeek', 'OpenRouter', 'Antigravity', 'Neon']) {
    await filter.fill(name)
    await expect(page.locator('.atlas-card').filter({ hasText: 'Agent Runner' })).toHaveCount(1)
  }
  await expect(page.locator('.atlas-card').filter({ hasText: 'Model Registry' })).toHaveCount(1)
  await page.goto('v1/architecture#provider-ownership')
  await page.locator('main').getByRole('link', { name: 'Compare provider routes' }).click()
  await expect(page.locator('#select-neon-explicitly')).toHaveCount(1)
  await expect(page.locator('main')).toContainText('openrouter:google/gemini-4-neon')
  await expect(page.locator('main')).toContainText('Claude and Khala')
  await expect(page.locator('main')).toContainText('Gemini voice')
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  expect(await fits()).toBe(true)
  await page.locator('main').getByRole('link', { name: 'Claude App Server', exact: true }).click()
  await expect(page.locator('main')).toContainText('aiur-claude --version')
  await expect(page.locator('main')).toContainText('After server loss')
  expect(await fits()).toBe(true)
  await page.setViewportSize({ width: 1366, height: 900 })
  await page.goto('components/?q=Claude%20Cloud')
  for (const title of ['Shared Chat', 'Message Delivery']) {
    await expect(page.locator('.atlas-card').filter({ hasText: title })).toHaveCount(1)
  }
  await page.locator('.atlas-card').filter({ hasText: 'Message Delivery' }).click()
  await expect(page.locator('#brief-title')).toHaveText('Message Delivery')
  expect(await fits()).toBe(true)
  const backends = file('v0/index.html').split('id="backends"')[1]?.split('<h2')[0] ?? ''
  for (const route of ['codex', 'claude', 'claude-repl', 'muse', 'kimi', 'deepseek', 'openrouter']) {
    expect(backends).toContain('<code>' + route + '</code>')
  }
  expect(backends).not.toContain('requires explicit')
})

test('Khala separates channel audiences, listener attention and hosted delivery', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('components/group-chat?view=agent')
  const main = page.locator('main')
  await expect(main.locator('[data-section="recovery"]')).toContainText('Review the current audience')
  await page.goto('v1/khala#channels-as-a-subcomponent')
  await expect(page.locator('#channels-as-a-subcomponent')).toBeInViewport()
  await expect(main.locator('#one-listener-contract')).toHaveCount(1)
  await expect(main).toContainText('Hosted private rooms use end-to-end encryption')
  await expect(main).toContainText('Saying “approved” in chat leaves that decision open')
  await expect(page.locator('#hosting-and-encryption')).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await main.getByRole('link', { name: 'Khala works today' }).click()
  await expect(main).toContainText('No automatic delivery or wake')
  await page.setViewportSize({ width: 1366, height: 900 })
  await main.getByRole('link', { name: 'How Khala fits into Aiur V1' }).click()
  await expect(main.locator('h1')).toHaveText('Khala and Aiur')
  await expect(page.locator('#VPSidebarNav').getByText('Khala and Aiur')).toHaveCount(0)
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
      if (!/\.(json|svg)$/.test(target)) target += '.html'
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
  await expect(page.locator('.family')).toHaveCount(6)
  await page.goto('components/?method=Compare+Gas+City+%26+Beads')
  await expect(page.getByLabel('Research method')).toHaveCount(0)
  await expect(page.locator('.atlas-card')).toHaveCount(6)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await page.getByLabel('Uses input from', { exact: true }).selectOption('request')
  await expect(page.locator('.atlas-card')).toHaveCount(3)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await page.getByLabel('Search components').fill('provider-adapters')
  await expect(page.locator('.atlas-card')).toHaveCount(1)
  await page.getByRole('navigation', { name: 'Component views' }).getByText('Implementation matrix').click()
  await expect(page.locator('.matrix tbody tr')).toHaveCount(1)
  await page.reload()
  await expect(page.locator('.matrix tbody tr')).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await page.getByRole('button', { name: /Inputs from/ }).click()
  await page.getByRole('button', { name: /Inputs from/ }).click()
  await expect(page.locator('.matrix tbody tr').first()).toContainText('Component Tests')
  await page.goto('components/graph?focus=BO-15')
  await expect(page.locator('.focus-node')).toContainText('Request')
  await page.getByRole('button', { name: 'Shared Contracts', exact: true }).first().click()
  await expect(page).toHaveURL(/focus=shared-contracts/)
  await page.locator('.focus-node a').click()
  await expect(page.locator('h1')).toContainText('Shared Contracts')
})

test('follow a relevant skill without loading an unrelated sibling', async ({ page }) => {
  await page.goto('components/merge-queue?view=agent#proposed-skill')
  const related = page.locator('main .related')
  const link = (name: string) => related.getByRole('link', { name, exact: true })
  await link('/aiur-pr-review ci').click()
  await expect(page).toHaveURL(/ci-diagnosis\?view=agent$/)
  await expect(link('/aiur-pr-review queue')).toHaveCount(0)
  await link('/aiur-pr-review evidence').click()
  await expect(page).toHaveURL(/pr-evidence-check\?view=agent$/)
  await expect(related.getByText('/aiur-pr-review fidelity', { exact: true })).toBeVisible()
  await expect(link('/aiur-pr-review fidelity')).toHaveCount(0)
})

test('shared skill routes remain separate from integration inputs', async ({ page }) => {
  await page.goto('components/graph?focus=BO-11')
  const graph = page.locator('.flow-grid')
  const routes = page.getByRole('region', { name: 'Related skill routes' })
  await expect(graph).toContainText('Inputs from (3)')
  await expect(graph).toContainText('PR Check')
  await expect(graph).not.toContainText('CI Diagnosis')
  await expect(routes).toContainText('/aiur-pr-review')
  await expect(routes.getByRole('button')).toHaveCount(4)
  await routes.getByRole('button', { name: /CI Diagnosis/ }).click()
  await expect(page).toHaveURL(/focus=ci-diagnosis/)
  await expect(graph).toContainText('GitHub Access')
  await expect(graph).not.toContainText('Merge Queue')
  await expect(routes).toContainText('Merge Queue')
  await page.getByRole('combobox', { name: 'Focus' }).selectOption('request')
  await expect(routes).toHaveCount(0)
})

test('search indexes dynamic pages, proposed routes and the pinned comparison', async ({ page }) => {
  await page.goto('components/request#proposed-skill')
  await expect(page.locator('#proposed-skill')).toBeInViewport()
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
  await page.locator('#localsearch-input').fill('aiur workflow plan')
  await expect(page.locator('#localsearch-list a[href*="/components/group-workflow#interfaces"]').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto('v1/benchmark')
  await expect(page.locator('main')).toContainText('No performance trial has run')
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

test('guides explain every feature, role, interface, permission and recovery in the public index', () => {
  for (const g of components) {
    const html = file('components/' + g.slug + '.html').split('<article id="component-detail"')[1].split('</article>')[0]
    const topic = (key: string) => html.split('data-section="' + key + '"')[1]?.split('</details>')[0] ?? ''
    const check = (body: string, values: string[]) => {
      const text = plain(body)
      expect(values.filter(v => !v || !text.includes(v)), g.slug).toEqual([])
    }
    for (const anchor of ['features','determinism','capabilities','proposed-skill','interfaces',
      'configuration-and-data','connections','recovery','failure-and-recovery','who-decides']) {
      expect(html.includes('id="' + anchor + '"'), g.slug + '#' + anchor).toBe(true)
    }
    const d = g.determinism
    expect(html).toContain('aria-label="Determinism ' + d.level + ' of 5, ' + d.balance + '"')
    check(html, [g.summary, g.category, 'V1' + g.ready, 'V1 proposal'])
    expect(g.features).toHaveLength(3)
    for (const [i, feature] of g.features.entries()) check(topic('feature-' + i), feature)
    const { input, center, work, signal, recipient, outputs } = g.diagram
    const diagram = html.split('class="guide-art"')[1].split('class="agent-preface"')[0]
    const description = diagram.match(/role="img" aria-label="([^"]+)"/)?.[1] ?? ''
    const labels = [center, ...[input, work, signal, recipient, ...outputs].flatMap(x => x ? [x[1]] : [])]
    check(diagram, labels)
    check(description, labels)
    const split = topic('determinism')
    for (const [role, actions] of Object.entries({ 'Agent judgment': d.judgment, Code: d.code })) {
      const list = split.split('<h3>' + role + '</h3>')[1]?.split('</ul>')[0]
      expect(list !== undefined, g.slug + ' ' + role).toBe(actions.length > 0)
      if (list) expect([...list.matchAll(/<li>(.*?)<\/li>/g)].map(m => plain(m[1])), g.slug).toEqual(actions)
    }
    check(split, [d.why])
    check(topic('capabilities'), [...g.example, g.detail, ...g.capabilities.flatMap(c =>
      g.capabilities.length > 1 ? [c.name, c.action, c.detail] : [c.detail])])
    const skills = topic('skills')
    check(skills, [g.skill, g.task, ...g.related.flatMap(r => [r.cue, r.name, r.task])])
    for (const item of g.optionalSkills ?? []) check(skills, [item.name, item.task])
    for (const r of g.related) {
      const dest = r.slug ? '/components/' + r.slug : r.topic
      const target = dest ? '<a href="/docs' + dest + '">' : ''
      expect(skills, g.slug).toContain('<dt>' + target + '<code>' + r.name + '</code>')
    }
    const interfaces = topic('interfaces')
    check(interfaces, [...g.commands, ...g.channels, ...g.library, ...g.interfaces.map(p => p.entry), g.dashboard, ...g.ownership])
    for (const { name, grant, bindings } of g.operations) {
      const binding = interfaces.split('<h3><code>' + name + '</code></h3>')[1]?.split('</dl>')[0] ?? ''
      const { cli, ...routes } = bindings
      expect(g.commands).toContain(cli)
      check(binding, [grant, ...Object.values(routes)])
    }
    const config = topic('configuration')
    check(config, [g.guidance.preference, g.guidance.boundary, g.data, g.metric])
    if (g.config) {
      check(config, [g.config.file, ...g.config.entries.map(([, , help]) => help)])
      expect(plain(config.split('<pre aria-label="Example configuration">')[1].split('</pre>')[0]), g.slug).toBe(g.config.yaml)
    } else if (!g.localSettings) expect(config).toContain('No saved settings.')
    if (g.localSettings) check(config, ['Only on this machine.', g.localSettings])
    const links = topic('connections').split('class="build-links"')[1]
    const slugs = [...links.matchAll(/href="\/docs\/components\/([^"]+)"/g)].map(m => m[1])
    expect(slugs.sort(), g.slug).toEqual([...g.dependencies, ...g.dependents].sort())
    check(topic('recovery'), g.recovery)
  }
  const runner = file('components/group-runner.html')
  const graph = JSON.parse(readFileSync('../diagrams/group-runner/group-runner.architecture.json', 'utf8'))
  for (const { id } of graph.components) expect(runner).toContain('data-node-id="' + id + '"')
  for (const { from, to } of graph.connections)
    expect(runner).toContain('data-edge-from="' + from + '" data-edge-to="' + to + '"')
})

test('the handoff separates archived views from proposed ticket decisions', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('v1/roadmap#reuse-without-rebuilding')
  const main = page.locator('main')
  await main.getByRole('link', { name: 'Dashboard', exact: true }).click()
  await expect(page).toHaveURL(/components\/dashboard$/)
  await expect(main.locator('#brief-title')).toHaveText('Dashboard')
  await page.goto('components/group-tickets?view=agent')
  await expect(main).toContainText('remaining blocker still prevents a new start')
  const contract = readFileSync(resolve(implementation, 'components/BO-09.md'), 'utf8')
  for (const field of ['pauses:Cause[]', 'blockers:Cause[]', 'eligible:boolean|null']) expect(contract).toContain(field)
  await page.goto('components/ticket-details?view=agent')
  await expect(main.locator('[data-section="recovery"]')).toContainText('original ticket link')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('planned providers follow the operation and stay readable at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 810 })
  for (const [slug, names] of [
    ['group-runner', ['Claude Code', 'Codex', 'Meta Muse', 'Kimi', 'DeepSeek', 'OpenRouter']],
    ['speech-synthesis', ['ElevenLabs']],
    ['voice-conversation', ['ElevenLabs', 'OpenAI']],
    ['conversation-widget', []]
  ] as const) {
    await page.goto('components/' + slug)
    const list = page.locator('main .providerList')
    await expect(list).toHaveCount(names.length ? 1 : 0)
    if (!names.length) continue
    await expect(list.locator('dt')).toContainText('Planned')
    await expect(list.locator('.providerTag')).toHaveText([...names])
    await expect(list.locator('svg path[d]')).toHaveCount(names.length)
    await page.locator('main details[data-section="interfaces"] summary').first().click()
    const uses = page.getByLabel('Planned provider operations')
    await expect(uses.locator('dt')).toHaveText([...names])
    if (slug === 'voice-conversation') await expect(uses).toContainText('Realtime')
    await expect(uses).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  }
})

test('Request shows who answers, what waits and how to recover a lost reply', async ({ page }) => {
  for (const width of [390, 1400]) {
    await page.setViewportSize({ width, height: 840 })
    await page.goto('components/request')
    const main = page.locator('main')
    await expect(main.locator('.profile-value')).toHaveText('An agent opens a Request, and you answer with a Command.')
    const diagram = main.locator('.guide-art').getByRole('img')
    await expect(diagram).toHaveAccessibleName(/Agent asks.*You.*Command/)
    await expect(diagram).not.toHaveAccessibleName(/Executor/)
    const step = main.locator('details[data-section="feature-1"]')
    await expect(step.locator('p')).toBeHidden()
    await step.locator('summary').press('Enter')
    await expect(step.locator('p')).toContainText('Only a step that depends on an answer has to pause')
    await main.locator('summary#recovery').press('Space')
    await expect(main.getByText(/Check your original submission receipt/)).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
})

test('a role preview explains its limits without starting work', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('v1/roadmap#start-the-pilot')
  const main = page.locator('main')
  await main.getByRole('link', { name: 'Agent Runner', exact: true }).click()
  await expect(page).toHaveURL(/components\/group-runner$/)
  await page.locator('.reading-mode').getByText('Agent', { exact: true }).click()
  await expect(main.locator('[data-section="interfaces"]').getByText(/It grants no permissions/)).toBeVisible()
  await expect(main.locator('[data-section="recovery"]')).toContainText('Look up the original run by key')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('a waiting build keeps the active session visible in the V1 plan', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('v1/architecture#when-a-build-waits')
  const main = page.locator('main')
  await expect(main.locator('#when-a-build-waits')).toBeInViewport()
  await expect(main.locator('blockquote').filter({ hasText: 'The build is waiting' })).toContainText('Your session is active')
  await expect(main).toContainText('synchronous client might have to wait')
  await main.getByRole('link', { name: 'Host Capacity', exact: true }).click()
  await main.locator('summary#capabilities').click()
  await expect(main.getByText(/With 2 GiB left, the test waits while a 256 MiB scan can fit/)).toBeVisible()
  await page.goto('components/group-scheduler?view=agent')
  await expect(main.getByText(/Neither job starts during the preview/)).toBeVisible()
  await expect(main.locator('.build-links a[href*="/host-capacity"]')).toHaveText('Host Capacity')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('ticket impact has one proposed owner across the board and scheduler', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const impact = readFileSync(resolve(implementation, 'integration/IMPACT.md'), 'utf8')
  expect(impact).toContain('ticketImpact(snapshot)')
  await page.goto('v1/architecture#one-ticket-impact-calculation')
  const main = page.locator('main')
  await expect(main).toContainText('the fix frees just one')
  await main.getByRole('link', { name: 'Build Order', exact: true }).click()
  await expect(page).toHaveURL(/components\/group-build-order$/)
  await page.goto('components/build-activity-board?view=agent')
  await expect(main.locator('.build-links a[href*="/group-build-order"]')).toHaveText('Build Order')
  await page.goto('components/group-scheduler?view=agent')
  await expect(main.locator('.build-links a[href*="/group-queue"]')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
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
  await expect(main).toContainText('a game that refuses every transfer')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await main.getByRole('link', { name: 'formal verification', exact: true }).click()
  await expect(main.locator('#formal-verification')).toBeInViewport()
})

test('workflow recovery distinguishes a confirmed failure from an unknown outcome', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('components/group-workflow#recovery')
  const main = page.locator('main')
  await expect(main.getByText(/Wait for a confirmed failure before spending a retry/)).toBeVisible()
  await page.goto('v1/verification#choose-a-workflow-tool')
  await expect(main.locator('#choose-a-workflow-tool')).toBeInViewport()
  const receipts = main.getByRole('table', { name: 'Outcomes after a worker restart' })
  await expect(receipts).toContainText('Accepted writes')
  await page.setViewportSize({ width: 320, height: 650 })
  await expect(receipts.getByRole('row')).toHaveCount(5)
  await expect(receipts.getByRole('row').filter({ hasText: 'Unknown' })).toHaveCount(2)
  expect(await receipts.evaluate(t => t.scrollWidth <= t.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('an impact sound can wait on combat without repeating the clip', async ({page}) => {
  await page.setViewportSize({width: 360, height: 780})
  await page.goto('v1/roadmap')
  await page.locator('main').getByRole('link', {name:'walk through parallel work'}).click()
  await expect(page.locator('#when-parallel-work-meets')).toBeInViewport()
  const view = page.getByRole('region', {name:'Example of parallel work'})
  await expect(view).toContainText('Use the existing hit detector')
  for (const [stage, result] of [['Waiting','Wiring is blocked'],['PR ready','resume wiring once'],['Landed','silence on a miss']]) {
    const button = view.getByRole('button', {name:stage, exact:true})
    await button.press('Enter')
    await expect(button).toHaveAttribute('aria-pressed','true')
    await expect(view).toContainText(result)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})
