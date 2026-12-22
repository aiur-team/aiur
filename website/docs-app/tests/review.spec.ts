import { test, expect } from '@playwright/test'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { readInputs, research } from '../scripts/audit'
import { catalog } from '../scripts/usage'
import { route } from '../../src/home/stations.js'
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
    const checks = html.split('data-section="checks"')[1].split('</details>')[0]
    expect(checks.includes('Optional ' + (method === 'TLC' ? 'TLA+ with TLC' : method)), row.slug).toBe(!!when)
    expect(checks.includes('/aiur-component-test formal'), row.slug).toBe(!!when)
    const link = 'href="/docs/v1/verification#formal-verification"><code>/aiur-component-test formal</code>'
    expect(html.split(link).length - 1, row.slug).toBe(choice.when ? 1 : 0)
    if (choice.when) expect(html, row.slug).toContain(choice.when)
  }
})

test('a formal report cannot mask an untested save or failing package', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('components/group-testing#proposed-skill')
  const main = page.locator('main')
  await main.getByRole('link', { name: '/aiur-component-test formal' }).click()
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
  // The separate graph reacts only once the page has started.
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
  expect(rows.slice(0,8).map(r => r.id)).toEqual(['BO-01','BO-40','BO-41','BO-42','BO-15','BO-50','BO-02','BO-48'])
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
  await page.locator('summary#proposed-skill').click()
  await expect(page.locator('[data-section="skills"] dt code').first()).toHaveText('/aiur-voice adapters')
  await page.goto('components/elevenlabs-adapter#voice-routes')
  const example = page.locator('[data-section="capabilities"][open] .guide-example')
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
  await expect(example.locator('dd').last()).toContainText('too little memory')
  await page.getByRole('group',{name:'Reading mode'}).getByRole('button',{name:'Agent'}).click()
  const routes = page.locator('[data-section="interfaces"]')
  await expect(routes.locator('.route-list code')).toHaveText('aiur gateway inspect')
  const inspect = routes.locator('.agent-notes .guide-fields > div').filter({hasText:'gateway.inspect'})
  await expect(inspect.locator('dd')).toHaveText('Read with aiur gateway inspect')
  await expect(page.locator('[data-section="recovery"]')).toContainText('receipt at the original machine')
  await page.locator('.build-links').getByRole('link',{name:'Fleet View'}).click()
  await expect(page).toHaveURL(/components\/fleet-view\?view=agent$/)
  await expect(routes.locator('.route-list code')).toHaveText('aiur fleet show')
  await expect(routes.locator('.agent-notes dd')).toHaveText('Read with aiur fleet show')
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
  await nav.getByRole('link',{name:'Next component, Build Order'}).click()
  await expect(page.locator('#brief-title')).toHaveText('Build Order')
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
  await expect(page.locator('.group-nav a')).toHaveCount(45)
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
    const links = sidebar.getByRole('link')
    const groups = directory.groups.filter(g => g.family === family.id)
    await expect(links).toHaveCount(groups.length)
    const paths = await links.evaluateAll(list => list.map(a => a.getAttribute('href')))
    expect(paths.sort()).toEqual(groups.map(g => g.path).sort())
  }
})

test('category cards open the mobile sidebar and the architecture links stay in the guide', async ({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.goto('./')
  await page.locator('.choices [data-family=run]').click()
  const menu = page.locator('.VPSidebar.open')
  const runner = menu.getByRole('link',{name:'Runner',exact:true})
  await expect(runner).toBeInViewport()
  await runner.click()
  await expect(menu).toHaveCount(0)
  await expect(page.locator('#brief-title')).toHaveText('Runner')
  await page.locator('summary#tool-group-runner').click()
  await page.getByRole('link',{name:'Agent Runner guide'}).click()
  const diagram = page.locator('.runner-diagrams.compact')
  await expect(diagram).toBeHidden()
  await page.locator('summary#connections').click()
  await expect(diagram).toBeVisible()
  await expect(diagram.locator('[data-node-id="client"]')).toContainText('Person, agent or app')
  await expect(diagram.locator('.lane')).toHaveCount(8)
  await expect(diagram.locator('.edge[data-edge-from][data-edge-to]')).toHaveCount(9)
  await expect(diagram.getByText(/Open full size/)).toHaveCount(0)
  const skills = diagram.getByRole('link',{name:'Skill Manager',exact:true})
  await skills.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#brief-title')).toHaveText('Skill Manager')
  await expect(page).toHaveURL(/component=group-skills#component-detail$/)
  await expect(page.locator('.choices')).toBeHidden()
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
  await expect(flow).toContainText('Use the original key')
  await expect(page.locator('.brief-single .architecture')).toBeHidden()
  await expect(page.locator('.brief-single details.profile-topic[open]')).toHaveCount(0)
  const interfaces = page.locator('.brief-single [data-section=interfaces]')
  await interfaces.locator('summary').click()
  await expect(interfaces.locator('.route-list dt')).toHaveText('CLI')
  await expect(interfaces.locator('.route-list code')).toHaveText('aiur agent run')
  await expect(interfaces.locator('.agent-notes')).toBeHidden()
  await human.press('ArrowRight')
  await expect(agent).toHaveAttribute('aria-pressed','true')
  await expect(interfaces.locator('.agent-notes')).toBeVisible()
  await expect(interfaces.locator('.agent-notes')).toContainText('It grants no permissions')
  await expect(page.locator('.agent-reference .agent-preface')).toContainText('V1 proposal')
  await expect(page).toHaveURL(/view=agent/)
  await page.reload()
  await expect(interfaces.locator('.agent-notes')).toBeVisible()
  await human.click()
  await page.goto('components/request#recovery')
  await expect(page.locator('summary#recovery')).toBeInViewport()
  await expect(page.locator('[data-section=recovery] .topic-body')).toBeVisible()
  await expect(human).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('details.profile-topic[open]')).toHaveCount(1)
  await expect(page).toHaveURL(/components\/request#recovery$/)
  for (const row of directory.rows) {
    const html = pageHtml('components/'+row.slug)
    expect(html.includes('class="agent-reference"'),row.id).toBeTruthy()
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

test('runtime handoffs and build inputs stay distinct while navigating the guide',async ({page})=>{
  await page.setViewportSize({width:1360,height:900})
  await page.goto('./?component=group-runner#component-detail')
  const detail = page.locator('#component-detail')
  const nav = page.locator('.group-nav')
  const graph = detail.locator('.runner-diagrams')
  await expect(nav.locator('a[aria-current]')).toHaveAccessibleName('Runner')
  await detail.locator('summary#connections').click()
  await expect(graph.getByRole('link')).toHaveCount(2)
  const links = detail.locator('.build-links')
  await expect(links.locator('dt')).toHaveText('Dependents')
  await expect(links.getByRole('link')).toHaveCount(5)
  await expect(links.getByRole('link',{name:'Skill Manager'})).toHaveCount(0)
  await page.locator('#overview').evaluate(el=>el.setAttribute('data-retained','yes'))
  await graph.getByRole('link',{name:'Skill Manager'}).click()
  await expect(page.locator('#brief-title')).toHaveText('Skill Manager')
  await expect(nav.locator('a[aria-current]')).toHaveAccessibleName('Skills')
  await page.goBack()
  await expect(page.locator('#brief-title')).toHaveText('Agent Runner')
  await nav.getByRole('link',{name:'Gateway',exact:true}).click()
  await page.locator('summary#tool-group-gateway').waitFor()
  await page.locator('summary#tool-host-capacity').click()
  await page.getByRole('link',{name:'Host Capacity guide'}).click()
  await expect(page.locator('#brief-title')).toHaveText('Host Capacity')
  await expect(nav.locator('a[aria-current]')).toHaveAccessibleName('Gateway')
  await expect(page.locator('#overview')).toHaveAttribute('data-retained','yes')
  await page.reload()
  await expect(page.locator('#brief-title')).toHaveText('Host Capacity')
})

test('V1 is home and the complete V0 guide keeps legacy bookmarks', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('h1')).toHaveText('Component guide')
  const map = page.locator('.guide-map')
  await expect(map.locator('.choices [data-family]')).toHaveCount(6)
  const sidebar = page.locator('.group-nav')
  await expect(sidebar.locator('a svg')).toHaveCount(45)
  await expect(map.locator('.phases,.icons')).toHaveCount(0)
  const cards = map.locator('.choices button')
  for (const [index,step] of route.entries()) {
    const { family:id,category } = directory.rows.find(r => r.slug === step.owner)!
    const rows = directory.groups.filter(r => r.family === id)
    const button = cards.nth(index)
    await expect(button).toHaveAttribute('data-family',id)
    await expect(button).toContainText(category)
    await expect(button).toContainText(step.action)
    await button.click()
    await expect(sidebar.locator('#links-'+id)).toBeVisible()
    await expect(sidebar.locator('button[aria-expanded=true]')).toHaveText(category)
    const shown = sidebar.locator('a:visible')
    await expect(shown).toHaveCount(rows.length)
    const paths = await shown.evaluateAll(list => list.map(a => a.getAttribute('href')))
    expect(paths.sort()).toEqual(rows.map(r => r.path).sort())
  }
  await map.locator('button[data-family="run"]').click()
  await page.reload()
  await expect(sidebar.getByRole('link',{name:'Runner',exact:true})).toBeVisible()
  await expect(map.locator('button[data-family="run"]')).toHaveAttribute('aria-pressed','true')
  await map.locator('.all-link').click()
  await expect(page.locator('.catalog-family')).toHaveCount(1)
  await expect(page.locator('.catalog-family h2')).toContainText('Orchestrate')
  const area = directory.areas[0]
  await page.goto('components/?category='+encodeURIComponent(area))
  await expect(page.locator('.atlas-card')).toHaveCount(directory.rows.filter(r => r.area === area).length)
  await page.goto('./#the-label-lifecycle')
  await expect(page).toHaveURL(/\/docs\/v0\/#the-label-lifecycle$/)
  await expect(page.locator('#the-label-lifecycle')).toBeInViewport()
  await page.locator('.VPNavBarMenu').getByText('V1 docs', { exact:true }).click()
  await expect(page.locator('#overview')).toHaveText('Component guide')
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
