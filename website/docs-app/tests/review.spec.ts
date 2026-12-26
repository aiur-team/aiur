import { test, expect } from '@playwright/test'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { readInputs, research } from '../scripts/audit'
import { catalog } from '../scripts/usage'
import { harnessChecks, loadChecks, loadExamples } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/examples.mts'

const root = resolve('../..')
const { directory } = catalog(root)
const pageHtml = (file: string) => readFileSync(resolve('../dist/docs', file + '.html'), 'utf8')

test('published pages and component data avoid middle dot separators', () => {
  const dir = resolve('../dist/docs')
  const output = readdirSync(dir, { recursive: true })
  expect(output.filter(file => /^(test-results|playwright-report)(\/|$)/.test(file))).toEqual([])
  const files = output.filter(file =>
    (/\.(html|css)$/.test(file) || file === 'components.json'))
  expect(files).toContain('components/group-runner.html')
  const encoded = /&(?:middot|centerdot|#0*183|#x0*b7);|\\(?:u0*b7|xB7|0{0,4}b7)(?![\da-f])/i
  expect(files.filter(file => {
    const source = readFileSync(resolve(dir,file), 'utf8')
    return source.includes(String.fromCodePoint(183)) || encoded.test(source)
  })).toEqual([])
})

test('every guide has its own check plan and only relevant guides propose the formal skill', () => {
  const base = resolve(root, research, 'implementation')
  const { tickets } = loadExamples(base)
  const { methods } = loadChecks(base, tickets)
  const owners = new Map(tickets.map(t => [t.id, t.component]))
  const { components } = JSON.parse(readFileSync(resolve('../dist/docs/components.json'), 'utf8'))
  for (const row of directory.rows) {
    const choice = methods.find(m => owners.get(m.ticket) === row.id)!
    const { rule, model, assumes, boundary, method, when } = choice
    const published = components.find((g: { slug: string }) => g.slug === row.slug)
    expect(published.checks, row.slug).toEqual({ rule, model, assumes, boundary, method, ...(when && { when }) })
    const html = pageHtml('components/' + row.slug)
    const checks = html.split('data-section="checks"')[1].split('data-section="recovery"')[0]
    expect(checks.includes('Optional ' + (method === 'TLC' ? 'TLA+ with TLC' : method)), row.slug).toBe(!!when)
    expect(checks.includes('/aiur-component-test formal'), row.slug).toBe(!!when)
    const link = 'href="/docs/v1/verification#formal-verification"'
    expect(checks.split(link).length - 1, row.slug).toBe(choice.when ? 1 : 0)
    if (choice.when) expect(html, row.slug).toContain(choice.when)
  }
})

test('a formal report cannot mask an untested save or failing package', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('components/group-testing#checks')
  const main = page.locator('main')
  const check = main.locator('[data-section=checks] .project-check')
  await expect(check.locator('code')).toHaveText('/aiur-component-test formal')
  await check.getByRole('link', { name: 'Plan a check for your own code' }).click()
  await expect(page).toHaveURL(/\/v1\/verification#formal-verification$/)
  const picker = main.getByRole('group', { name: 'Sample release report' })
  const result = picker.locator('.finding:visible')
  const results = result.locator('dd')
  for (const [label, rule, build, save, next] of [
    ['Small range', 'Unverified', 'Passed', 'Passed', 'Check the full range'],
    ['Broken build', 'Passed', 'Failed', 'Unverified', 'Fix the packaged code'],
    ['No reload', 'Passed', 'Passed', 'Unverified', 'Reopen the save'],
    ['All match', 'Passed', 'Passed', 'Passed', 'All three requirements met']
  ]) {
    const choice = picker.getByRole('radio', { name: label })
    await choice.press('Space')
    await expect(choice).toBeChecked()
    await expect(picker.getByRole('radio', { checked: true })).toHaveCount(1)
    await expect(results).toHaveText([rule, build, save])
    await expect(result).toContainText(next)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})

test('the report selected during loading survives startup', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/assets/app.*.js', async route => {
    await held
    await route.continue()
  })
  const choice = page.getByRole('radio', { name: 'Broken build' })
  try {
    await page.goto('v1/verification#formal-verification', { waitUntil: 'commit' })
    await choice.check()
    await expect(choice).toBeChecked()
  } finally {
    release()
  }
  // Releasing the request starts the download. Keep the initial choice above
  // the load barrier, then check that the separate graph became interactive.
  await page.waitForLoadState('load')
  const example = page.getByRole('button', { name: 'Stale display' })
  await expect.poll(async () => {
    await example.click()
    return example.getAttribute('aria-pressed')
  }).toBe('true')
  await expect(choice).toBeChecked()
  await expect(page.locator('.finding:visible dd')).toHaveText(['Passed', 'Failed', 'Unverified'])
})

test.describe('static verification guide', () => {
  test.use({ javaScriptEnabled: false })
  test('readers can compare reports before scripts load', async ({ page }) => {
    await page.goto('v1/verification#formal-verification')
    const card = page.getByRole('group', { name: 'Sample release report' })
    await card.getByRole('radio', { name: 'Small range' }).press('ArrowRight')
    await expect(card.getByRole('radio', { name: 'Broken build' })).toBeChecked()
    await expect(card.locator('.finding:visible dd')).toHaveText(['Passed', 'Failed', 'Unverified'])
  })
})

test('each guide follows review order with TUI last and the launcher independent', () => {
  const rows = [...directory.rows].sort((a,b) => a.reviewRank - b.reviewRank)
  expect(rows.map(r => r.reviewRank)).toEqual(Array.from({length:76},(_,i) => i+1))
  expect(rows.slice(-3).map(r => r.id)).toEqual(['BO-61','BO-62','BO-52'])
  expect(rows.find(r => r.id === 'BO-65')!.reviewRank).toBeLessThan(rows.length - 3)
  expect(rows.slice(0,10).map(r => r.id)).toEqual(['BO-01','BO-31','BO-33','BO-40','BO-41','BO-42','BO-15','BO-50','BO-02','BO-48'])
  for (const [index,row] of rows.entries()) {
    const nav = pageHtml('components/' + row.slug).match(/<nav class="review-order"[\s\S]*?<\/nav>/)?.[0] || ''
    const slugs = Array.from(nav.matchAll(/<option value="([^"]+)"/g), m => m[1])
    expect(slugs,row.id).toEqual(rows.map(peer => peer.slug))
    expect(nav,row.id).not.toContain('of ' + rows.length)
    for (const peer of [rows[index-1],rows[index+1]].filter(Boolean)) {
      expect(nav,row.id).toContain('href="/docs/components/'+peer.slug+'"')
    }
  }
})

test('component names and skill aliases find the correct guide', async ({ page }) => {
  await page.goto('components/')
  const search = page.getByLabel('Search components')
  const card = page.locator('.atlas-card')
  for (const [slug, name, ...aliases] of [
    ['group-providers', 'Model Registry', 'Provider Selection', 'Login Profiles', 'login-profiles', 'model-registry'],
    ['main-branch-health', 'Branch Health', 'Main Branch Health'],
    ['pr-evidence-check', 'PR Check', 'PR Evidence Check'],
    ['repository-mirror', 'Repo Events', 'Repository Events', 'Repository Mirror'],
    ['build-activity-board', 'Build UI', 'Build Activity Board'],
    ['conversation-widget', 'Chat', 'Conversation Widget'],
    ['group-chat', 'Shared Chat'],
    ['group-testing', 'Component Tests', 'formal verification', '/aiur-component-test formal'],
    ['elevenlabs-adapter', 'Voice Adapters', 'ElevenLabs Adapter', '/aiur-voice adapters', '/aiur-voice elevenlabs']
  ]) {
    for (const term of [name, ...aliases]) {
      await search.fill(term)
      await expect(card, term).toHaveCount(1)
      await expect(card.locator('h3'), term).toHaveText(name)
      await expect(card).toHaveAttribute('href', '/docs/components/' + slug)
    }
    expect(pageHtml('components/' + slug)).toContain('<title>' + name + ' | Aiur Docs')
  }
  await card.click()
  const skill = page.locator('[data-section="skills"] .topic-body > .reference-link').first()
  await expect(skill).toBeVisible()
  await expect(skill).toHaveText('/aiur-voice adapters')
  await expect(skill).toHaveAttribute('href', /^\/docs\/v1\/skills#.+/)
  await page.goto('components/elevenlabs-adapter#voice-routes')
  const example = page.locator('[data-section="capabilities"] .guide-example')
  await expect(example).toBeVisible()
  await expect(example.locator('dd').last()).toContainText('before sending any text')
})

test('the implementation files retain each trust check under its original ticket', () => {
  const implementation = resolve(root, research, 'implementation')
  const found: Record<string,string> = {}
  for (const row of readInputs(root).tickets) {
    const source = readFileSync(resolve(implementation, 'components', row.id + '.md'), 'utf8')
    for (const ticket of source.split(/^### /m).slice(1)) {
      const id = ticket.split('\n',1)[0]
      const check = ticket.match(/\[Trust boundary\]\(\.\.\/integration\/HARNESS\.md\)\s+\S+\s+(.+)/)
      if (!check) continue
      expect(id).toMatch(new RegExp('^V1-' + row.id.slice(3) + '-'))
      expect(found[id]).toBeUndefined()
      found[id] = check[1]
    }
  }
  expect(found).toEqual(harnessChecks)
})

test('reader links open the repository, formatted file or package page', () => {
  const pages = ['v1/benchmark','v1/aiur-claude', ...directory.rows.map(r=>'components/'+r.slug)]
  for (const file of pages) {
    const targets = Array.from(pageHtml(file).matchAll(/<a\b[^>]*? href="([^"]+)"/g),m=>m[1])
    const machine = /https:\/\/(?:api\.github\.com|raw\.githubusercontent\.com|registry\.npmjs\.org)\//
    expect(targets.filter(url=>machine.test(url)),file).toEqual([])
  }
  expect(pageHtml('v1/benchmark')).toContain('href="https://github.com/paperclipai/paperclip"')
})

test('the old machine example leads to inspection and a read-only fleet view', async ({page}) => {
  await page.goto('components/group-gateway#one-machine-two-projects')
  const example = page.locator('.guide-example')
  await expect(example).toBeVisible()
  await expect(example.locator('dd')).toContainText([
    'A workstation can run two workers. A cloud service accepts jobs without reporting free slots.',
    'A pending cloud job keeps its permit until its status is known.'
  ])
  await page.getByRole('group',{name:'Reading mode'}).getByRole('button',{name:'Agent'}).click()
  const routes = page.locator('[data-section="interfaces"]')
  await expect(routes.getByRole('link',{name:'aiur gateway inspect',exact:true})).toHaveAttribute('href','/docs/components/cli?view=agent#command-gateway-inspect')
  const inspect = routes.locator('.agent-notes .guide-fields > div').filter({hasText:'gateway.inspect'})
  await expect(inspect.locator('dd')).toHaveText('Read with aiur gateway inspect')
  await expect(page.locator('[data-section="recovery"]')).toContainText('Keep the permit and check the original job')
  await page.locator('.build-links').getByRole('link',{name:'Fleet',exact:true}).click()
  await expect(page).toHaveURL(/\?group=fleet&view=agent#component-detail$/)
  await expect(page.locator('#brief-title')).toHaveText('Fleet')
  await expect(routes.getByRole('link',{name:'aiur fleet show',exact:true})).toHaveAttribute('href','/docs/components/cli?view=agent#command-fleet-show')
  await expect(routes.locator('.agent-notes dd').filter({hasText:'aiur fleet show'})).toHaveText('Read with aiur fleet show')
  await expect(example.locator('dd').last()).toContainText('last checked in')
})

test('review begins with delegating one task and can jump to a later guide', async ({page}) => {
  await page.setViewportSize({width: 390,height:844})
  await page.goto('./')
  await page.locator('#plan').click()
  await expect(page).toHaveURL(/\?component=group-runner#component-detail$/)
  await expect(page.locator('#brief-title')).toHaveText('Agent Runner')
  await page.locator('.reading-mode').getByText('Agent',{exact:true}).click()
  await expect(page).toHaveURL(/component=group-runner&view=agent#component-detail$/)
  const nav = page.getByRole('navigation',{name:'Component guides'})
  const jump = nav.getByRole('combobox',{name:'Jump to a component'})
  await expect(jump).toHaveValue('group-runner')
  await expect(page.locator('.runner-diagrams .network')).toBeVisible()
  for (const next of ['Run Telemetry','Analytics','Build Order']) {
    await nav.getByRole('link',{name:'Next component, ' + next}).click()
    await expect(page.locator('#brief-title')).toHaveText(next)
  }
  await jump.selectOption('dashboard')
  await expect(page.locator('#brief-title')).toHaveText('Dashboard')
  await expect(jump).toHaveValue('dashboard')
  await expect(page).toHaveURL(/component=dashboard&view=agent#component-detail$/)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('the guide restores a search after an inline review', async ({page}) => {
  await page.goto('./')
  const catalog = page.locator('#browse')
  const search = catalog.getByRole('searchbox')
  const list = catalog.locator('a[data-entry]')
  await expect(list).toHaveCount(0)
  await expect(page.locator('.group-nav section a')).toHaveCount(47)
  await page.locator('#overview').evaluate(el => el.setAttribute('data-retained','yes'))
  await search.fill('Host Capacity')
  await expect(list).toHaveCount(1)
  await list.click()
  await expect(page.locator('#brief-title')).toHaveText('Host Capacity')
  await page.getByRole('button',{name:'Close component details'}).click()
  await expect(search).toHaveValue('Host Capacity')
  await expect(list).toBeFocused()
  await expect(page.locator('#overview')).toHaveAttribute('data-retained','yes')
})

test('sidebar categories follow the spectrum and open their own groups', async ({page}) => {
  await page.goto('./')
  const sidebar = page.locator('.group-nav')
  const buttons = sidebar.getByRole('button')
  await expect(buttons).toHaveText(['Plan', 'Orchestrate', 'Ship', 'Measure', 'Message', 'Integrate'])
  for (const [index, family] of directory.families.entries()) {
    const button = buttons.nth(index)
    await expect(button).toHaveAttribute('aria-controls', 'links-' + family.id)
    await button.click()
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    const links = sidebar.locator('section').getByRole('link')
    const groups = directory.groups.filter(g => g.family === family.id)
    await expect(links).toHaveCount(groups.length)
    const paths = await links.evaluateAll(list => list.map(a => a.getAttribute('href')))
    expect(paths.sort()).toEqual(groups.map(g => g.path).sort())
  }
})

test('the mobile sidebar and architecture links keep the other components in place', async ({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.goto('./')
  // The HTML menu button appears before the async guide sidebar can handle it.
  await expect(page.locator('.VPSidebar a[aria-current="page"]').filter({hasText:/^\s*All\s*$/})).toHaveCount(1)
  await page.locator('.VPLocalNav .menu').click()
  const menu = page.locator('.VPSidebar.open')
  await menu.getByRole('button', {name:'Orchestrate'}).click()
  const runner = menu.getByRole('link',{name:'Runner',exact:true})
  await expect(runner).toBeInViewport()
  await runner.click()
  await expect(menu).toHaveCount(0)
  await expect(page.locator('#brief-title')).toHaveText('Runner')
  await page.getByRole('link',{name:'Agent Runner guide'}).click()
  await expect(page.locator('#brief-title')).toHaveText('Agent Runner')
  const diagram = page.locator('.runner-diagrams.compact')
  await expect(diagram).toBeHidden()
  await expect(page.locator('[data-section=connections] .build-links')).toBeVisible()
  await page.getByRole('group',{name:'Reading mode'}).getByRole('button',{name:'Agent'}).click()
  await expect(diagram).toBeVisible()
  await expect(diagram.locator('[data-node-id="client"]')).toContainText('Person, agent or app')
  await expect(diagram.locator('.lane')).toHaveCount(8)
  await expect(diagram.locator('.edge[data-edge-from][data-edge-to]')).toHaveCount(9)
  await expect(diagram.getByText(/Open full size/)).toHaveCount(0)
  const skills = diagram.getByRole('link',{name:'Skill Manager',exact:true})
  await skills.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#brief-title')).toHaveText('Skill Manager')
  await expect(page).toHaveURL(/component=group-skills&view=agent#component-detail$/)
  await expect(page.locator('.catalog-family')).toHaveCount(6)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('Human is the compact default and Agent exposes a reference included in the HTML', async ({page})=>{
  await page.goto('components/group-runner')
  const view = page.getByRole('group',{name:'Reading mode'})
  const human = view.getByRole('button',{name:'Human'})
  const agent = view.getByRole('button',{name:'Agent'})
  await expect(human).toHaveAttribute('aria-pressed','true')
  const flow = page.locator('.brief-single [data-example="runner"]')
  await expect(flow).toBeVisible()
  await expect(flow.locator('.step-main')).toHaveCount(3)
  await expect(flow).toContainText('Use the original task key')
  await expect(page.locator('.brief-single .architecture')).toBeHidden()
  await expect(page.locator('.brief-single .extra-detail:visible')).toHaveCount(0)
  const interfaces = page.locator('.brief-single [data-section=interfaces]')
  await expect(interfaces.locator('h2')).toBeVisible()
  await expect(interfaces.locator('.route-list dt')).toHaveText('CLI')
  await expect(interfaces.getByRole('link',{name:'aiur agent run',exact:true})).toHaveAttribute('href','/docs/components/cli#command-agent-run')
  const proposed = interfaces.getByRole('link', {name:'aiur agent progress',exact:true})
  await expect(proposed).toBeHidden()
  await expect(interfaces.locator('.agent-notes')).toBeHidden()
  await human.press('ArrowRight')
  await expect(agent).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.brief-single .extra-detail:visible')).toHaveCount(4)
  await expect(page.locator('.brief-single .architecture')).toBeVisible()
  await expect(interfaces.locator('.agent-notes')).toBeVisible()
  await expect(interfaces.locator('.agent-notes')).toContainText('It grants no permissions')
  await expect(proposed).toBeVisible()
  await expect(proposed).toHaveAttribute('href', '/docs/components/cli?view=agent#command-agent-progress')
  await expect(page.locator('.agent-reference .agent-preface')).toContainText('V1 proposal')
  await expect(page).toHaveURL(/view=agent/)
  await page.reload()
  await expect(interfaces.locator('.agent-notes')).toBeVisible()
  await human.click()
  await page.goto('components/request#recovery')
  await expect(page.locator('h2#recovery')).toBeInViewport()
  await expect(page.locator('[data-section=recovery] .topic-body')).toBeVisible()
  await expect(human).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.extra-detail:visible')).toHaveCount(1)
  await expect(page).toHaveURL(/components\/request#recovery$/)
  for (const row of directory.rows) {
    const html = pageHtml('components/'+row.slug)
    expect(html,row.id).toMatch(/class="(?=[^"]*\bagent-reference\b)(?=[^"]*\bhuman\b)/)
    expect(html.includes('id="recovery"'),row.id).toBeTruthy()
  }
})

test('a receipt shows what changed, what is proven and whether to retry', async ({page}) => {
  await page.goto('./?component=group-runner&view=agent#component-detail')
  const receipt = page.getByRole('region',{name:'Example run receipt'})
  await expect(receipt).toBeVisible()
  await expect(receipt.locator('b')).toHaveText('Verified')
  await receipt.getByRole('button',{name:'Test changed'}).click()
  await expect(receipt.locator('b')).toHaveText('Rejected')
  await expect(receipt).toContainText('original failure is still unverified')
  await receipt.getByRole('button',{name:'No result'}).click()
  await expect(receipt.locator('b')).toHaveText('Uncertain')
  await expect(receipt).toContainText('Do not launch a second worker')
  await expect(receipt).toBeInViewport()
})

test('product connections open groups while the Runner diagram links to individual tools',async ({page})=>{
  await page.setViewportSize({width:1360,height:900})
  await page.goto('./?component=group-runner#component-detail')
  const detail = page.locator('#component-detail')
  const nav = page.locator('.group-nav')
  const graph = detail.locator('.runner-diagrams')
  await expect(nav.locator('a[aria-current]')).toHaveAccessibleName('Runner')
  const links = detail.locator('.build-links')
  await expect(links.locator('dt')).toHaveText(['Dependencies','Dependents'])
  const skills = links.getByRole('link',{name:'Skills',exact:true})
  await expect(skills).toHaveAttribute('href','/docs/?group=skills#component-detail')
  await expect(skills).toHaveAttribute('title',/\S/)
  await page.locator('#overview').evaluate(el=>el.setAttribute('data-retained','yes'))
  await skills.click()
  await expect(page.locator('#brief-title')).toHaveText('Skills')
  await page.goBack()
  await expect(page.locator('#brief-title')).toHaveText('Agent Runner')
  await page.getByRole('group',{name:'Reading mode'}).getByRole('button',{name:'Agent'}).click()
  await expect(graph.getByRole('link')).toHaveCount(2)
  await expect(graph.getByRole('link',{name:'Skill Manager'})).toHaveAttribute('href','/docs/?component=group-skills&view=agent#component-detail')
  await graph.getByRole('link',{name:'Skill Manager'}).click()
  await expect(page.locator('#brief-title')).toHaveText('Skill Manager')
  await expect(nav.locator('a[aria-current]')).toHaveAccessibleName('Skills')
  await page.goBack()
  await expect(page.locator('#brief-title')).toHaveText('Agent Runner')
  await nav.getByRole('link',{name:'Gateway',exact:true}).click()
  await expect(page.locator('#tool-group-gateway')).toBeVisible()
  await expect(page.locator('#tool-host-capacity')).toBeVisible()
  await page.getByRole('link',{name:'Host Capacity guide'}).click()
  await expect(page.locator('#brief-title')).toHaveText('Host Capacity')
  await expect(nav.locator('a[aria-current]')).toHaveAccessibleName('Gateway')
  await expect(page.locator('#overview')).toHaveAttribute('data-retained','yes')
  await page.reload()
  await expect(page.locator('#brief-title')).toHaveText('Host Capacity')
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
  await expect(page.locator('#subscriptions')).toBeVisible()
  await expect(page.locator('main')).toContainText('No developer API key required')
  await expect(page.locator('main')).toContainText('unattended work waits')
  await page.locator('main').getByRole('link',{name:'Message routes',exact:true}).click()
  await expect(page.locator('#reach-an-agent')).toBeInViewport()
  await expect(page.locator('main')).toContainText('cannot reply to a local sender')
  await expect(page.locator('main')).toContainText('Chat can stay muted')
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
  const backends = pageHtml('v0/index').split('id="backends"')[1]?.split('<h2')[0] ?? ''
  for (const route of ['codex', 'claude', 'claude-repl', 'muse', 'kimi', 'deepseek', 'openrouter']) {
    expect(backends).toContain('<code>' + route + '</code>')
  }
  expect(backends).not.toContain('requires explicit')
})

test('planned providers follow the operation and stay readable at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 810 })
  for (const [slug, names] of [
    ['group-runner', ['Claude Code', 'Codex', 'Meta Muse', 'Kimi', 'DeepSeek', 'OpenRouter']],
    ['speech-synthesis', ['ElevenLabs']],
    ['elevenlabs-adapter', ['ElevenLabs', 'OpenAI']],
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
    await expect(page.locator('main h2#interfaces')).toBeVisible()
    const uses = page.getByLabel('Planned provider operations')
    await expect(uses.locator('dt')).toHaveText([...names])
    if (slug === 'voice-conversation') await expect(uses).toContainText('Realtime')
    await expect(uses).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  }
})
