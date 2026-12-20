import { test, expect } from '@playwright/test'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { assemble } from '../scripts/audit'
import { route } from '../../src/home/stations.js'
import { harnessChecks } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/examples.mts'

const root = resolve('../..')
const { directory } = assemble(root)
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

test('review order covers the 78 guides in order of first implementation ticket', () => {
  const rows = [...directory.rows].sort((a,b) => a.reviewRank - b.reviewRank)
  expect(rows.map(r => r.reviewRank)).toEqual(Array.from({length:78},(_,i) => i+1))
  expect(rows.slice(-2).map(r => r.id)).toEqual(['BO-70','BO-71'])
  expect(rows.slice(0,8).map(r => r.id)).toEqual(['BO-01','BO-40','BO-41','BO-42','BO-15','BO-50','BO-02','BO-48'])
  for (const [index,row] of rows.entries()) {
    const nav = pageHtml('components/' + row.slug).match(/<nav class="review-order"[\s\S]*?<\/nav>/)?.[0] || ''
    expect(nav.match(/<option /g),row.id).toHaveLength(78)
    for (const peer of [rows[index-1],rows[index+1]].filter(Boolean)) {
      expect(nav,row.id).toContain('href="/docs/components/'+peer.slug+'"')
    }
  }
})

test('filed names and the old voice skill find the reviewed guides at their existing URLs', async ({ page }) => {
  await page.goto('components/')
  const search = page.getByLabel('Search components')
  const card = page.locator('.atlas-card')
  for (const [slug, name, ...aliases] of [
    ['main-branch-health', 'Branch Health', 'Main Branch Health'],
    ['pr-evidence-check', 'PR Check', 'PR Evidence Check'],
    ['repository-mirror', 'Repo Events', 'Repository Events', 'Repository Mirror'],
    ['build-activity-board', 'Build UI', 'Build Activity Board'],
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
  await page.locator('.reading-mode').getByText('Agent',{exact:true}).click()
  await expect(page.locator('main #proposed-skill + p code').first()).toHaveText('/aiur-voice adapters')
  await expect(page.locator('main #voice-routes')).toBeVisible()
  await expect(page.locator('main a[href$="VOICE.md#what-v0-implemented"]')).toBeVisible()
  await expect(page.locator('main a[href="/docs/guide/executor-voice#voice-prototype"]')).toBeVisible()
})

test('trust checks stay on the tickets that can verify them', () => {
  const checks = Object.entries(harnessChecks)
  for (const row of directory.rows) {
    const html = pageHtml('components/' + row.slug)
    const matches = checks.filter(([ticket]) => ticket.startsWith('V1-' + row.id.slice(3) + '-'))
    const links = html.match(/\/integration\/HARNESS\.md"/g) || []
    expect(links.length,row.id).toEqual(matches.length)
    for (const [ticket,check] of matches) {
      const block = html.split('<summary>' + ticket + ' ')[1]?.split('</details>')[0] || ''
      expect(block,ticket).toContain(check)
    }
  }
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

test('CLI, Dashboard and Fleet View point to the same read-only gateway example', () => {
  const anchor = 'one-machine-two-projects'
  for (const slug of ['cli', 'dashboard', 'fleet-view']) {
    expect(pageHtml('components/' + slug)).toContain('href="/docs/components/group-gateway#' + anchor + '"')
  }
  const html = pageHtml('components/group-gateway')
  const example = html.split('id="' + anchor + '"')[1]?.split('<h2')[0] || ''
  expect(example).toContain('proposed commands are read-only')
  for (const command of ['aiur gateway inspect', 'gateway.inspect', 'aiur fleet show', 'fleet.show']) {
    expect(example).toContain('<code>' + command + '</code>')
  }
  for (const owner of ['project-runtime', 'host-capacity', 'fleet-view', 'cli', 'dashboard']) {
    expect(example).toContain('href="/docs/components/' + owner + '"')
  }
  expect(example).toContain('Offline before sending')
  expect(example).toContain('Lost reply after sending')
  expect(html).toContain('href="/docs/reference/cli-gateways"')
})

test('review begins with delegating one task and can jump to a later guide', async ({page}) => {
  await page.setViewportSize({width: 390,height:844})
  await page.goto('./')
  await page.locator('#plan').click()
  await expect(page).toHaveURL(/\?component=group-runner#component-detail$/)
  await expect(page.locator('#brief-title')).toHaveText('Agent Runner')
  await page.locator('.reading-mode').getByText('Agent',{exact:true}).click()
  await expect(page).toHaveURL(/component=group-runner&view=agent#component-detail$/)
  const nav = page.getByRole('navigation',{name:'Component review order'})
  await expect(nav.locator('select')).toHaveValue('BO-01')
  for (const img of await page.locator('.runner-diagrams img').all()) {
    await img.scrollIntoViewIfNeeded()
    await img.evaluate(async el => { await (el as HTMLImageElement).decode() })
  }
  await nav.getByRole('link',{name:'Next component, Build Order'}).click()
  await expect(page.locator('#brief-title')).toHaveText('Build Order')
  await nav.locator('select').selectOption('BO-48')
  await expect(page.locator('#brief-title')).toHaveText('Dashboard')
  await expect(nav.locator('select')).toHaveValue('BO-48')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('the guide restores a search after an inline review', async ({page}) => {
  await page.goto('./')
  const catalog = page.locator('#browse')
  const search = catalog.getByRole('searchbox')
  const list = catalog.locator('a[data-entry]')
  await expect(list).toHaveCount(0)
  await expect(page.locator('.group-nav a')).toHaveCount(78)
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

test('category cards open the mobile sidebar and the architecture links stay in the guide', async ({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.goto('./')
  await page.locator('.choices [data-family=run]').click()
  const menu = page.locator('.VPSidebar.open')
  const runner = menu.getByRole('link',{name:'Agent Runner',exact:true})
  await expect(runner).toBeInViewport()
  await runner.click()
  await expect(menu).toHaveCount(0)
  const diagram = page.locator('.runner-diagrams.compact')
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
  await expect(page.locator('.brief-single .architecture')).toBeVisible()
  await expect(page.locator('.brief-single details.profile-topic[open]')).toHaveCount(0)
  await page.locator('.brief-single [data-section=interfaces] summary').click()
  await expect(page.locator('.brief-single [data-section=interfaces]')).toContainText('Proposed CLI')
  await expect(page.locator('.brief-single [data-section=interfaces]')).not.toContainText(/MCP|HTTP/)
  await human.press('ArrowRight')
  await expect(agent).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.agent-reference #evidence')).toBeVisible()
  await expect(page).toHaveURL(/view=agent/)
  await page.reload()
  await expect(page.locator('#interfaces')).toBeVisible()
  await human.click()
  await page.goto('components/request#evidence')
  await expect(page.locator('#evidence')).toBeInViewport()
  await expect(human).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('details.profile-topic[open]')).toHaveCount(1)
  await expect(page).toHaveURL(/components\/request#evidence$/)
  for (const row of directory.rows) {
    const html = pageHtml('components/'+row.slug)
    expect(html.includes('class="agent-reference"'),row.id).toBeTruthy()
    expect(html.includes('id="evidence"'),row.id).toBeTruthy()
  }
})

test('a receipt shows what changed, what is proven and whether to retry', async ({page}) => {
  await page.goto('./?component=group-runner#component-detail')
  const detail = page.locator('#component-detail')
  await detail.locator('summary').filter({ hasText: 'Example receipt' }).click()
  const receipt = detail.locator('.receipt')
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
  const graph = detail.locator('.guide-relations')
  await expect(nav.locator('a[aria-current]')).toHaveText('Agent Runner')
  await detail.locator('summary').filter({hasText:'Runtime connections'}).click()
  await expect(graph.locator('[data-view="runtime"] a')).toHaveCount(10)
  await graph.getByRole('button',{name:'Build dependencies'}).click()
  await expect(graph.locator('[data-group="inputs"] a')).toHaveCount(0)
  await expect(graph.locator('[data-group="consumers"] a')).toHaveCount(5)
  await graph.getByRole('button',{name:'At runtime'}).click()
  await page.locator('#overview').evaluate(el=>el.setAttribute('data-retained','yes'))
  await graph.locator('[data-relation="BO-41"]').click()
  await expect(page.locator('#brief-title')).toHaveText('Skill Manager')
  await expect(nav.locator('a[aria-current]')).toHaveText('Skill Manager')
  await page.goBack()
  await expect(page.locator('#brief-title')).toHaveText('Agent Runner')
  await nav.locator('[data-family="plan"] button').click()
  await nav.getByRole('link',{name:'Host Capacity',exact:true}).click()
  await expect(page.locator('#brief-title')).toHaveText('Host Capacity')
  await expect(nav.locator('a[aria-current]')).toHaveText('Host Capacity')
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
  await expect(sidebar.locator('a svg')).toHaveCount(78)
  await expect(map.locator('.phases,.icons')).toHaveCount(0)
  const cards = map.locator('.choices button')
  for (const [index,step] of route.entries()) {
    const { family:id,category } = directory.rows.find(r => r.slug === step.owner)!
    const rows = directory.rows.filter(r => r.family === id)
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
    expect(paths.sort()).toEqual(rows.map(r => '/docs/?component=' + r.slug + '#component-detail').sort())
  }
  await map.locator('button[data-family="run"]').click()
  await page.reload()
  await expect(sidebar.getByRole('link',{name:'Agent Runner',exact:true})).toBeVisible()
  await expect(map.locator('button[data-family="run"]')).toHaveAttribute('aria-pressed','true')
  await map.locator('.all-link').click()
  await expect(page.locator('.family')).toHaveCount(1)
  await expect(page.locator('.family h2')).toContainText('Orchestrate')
  const area = directory.areas[0]
  await page.goto('components/?category='+encodeURIComponent(area))
  await expect(page.locator('.atlas-card')).toHaveCount(directory.rows.filter(r => r.area === area).length)
  await page.goto('./#the-label-lifecycle')
  await expect(page).toHaveURL(/\/docs\/v0\/#the-label-lifecycle$/)
  await expect(page.locator('#the-label-lifecycle')).toBeInViewport()
  await page.locator('.VPNavBarMenu').getByText('V1 docs', { exact:true }).click()
  await expect(page.locator('#overview')).toHaveText('Component guide')
})
