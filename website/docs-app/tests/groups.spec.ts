import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { groupDirectory } from '../../src/home/groups.js'
import { resolve } from 'node:path'
import { research } from '../scripts/audit'
import { catalog } from '../scripts/usage'
import { directory as original, ratings } from '../../tests/support/ratings'

const listings = groupDirectory(original).components

test('each tool publishes only its current spec and filed tickets in build order', async () => {
  const root = resolve('../..')
  const path = research + '/implementation'
  const load = (name: string) => JSON.parse(readFileSync(resolve(root, path, name + '.json'), 'utf8'))
  const graph: { id: string, tracker: number, component: string }[] = load('graph').tickets
  const order = load('launch/order').flatMap((block: { tickets: string[] }) => block.tickets)
  const base = 'https://github.com/aiur-team/aiur'
  const seen: number[] = []
  const { rows } = catalog(root).directory
  for (const row of rows) {
    const html = readFileSync(resolve('../dist/docs/components', row.slug + '.html'), 'utf8')
    const links = html.match(/<details [^>]*data-section="tickets-and-specs"[^>]*>[\s\S]*?<\/details>/g) ?? []
    expect(links, row.name).toHaveLength(1)
    const issues = graph.filter(t => t.component === row.id)
      .sort((a,b) => order.indexOf(a.id) - order.indexOf(b.id)).map(t => t.tracker)
    expect([...links[0].matchAll(/href="([^"]+)"/g)].map(m => m[1]), row.name).toEqual([
      base + '/blob/v1/' + path + '/components/' + row.id + '.md',
      ...issues.map(n => base + '/issues/' + n)
    ])
    expect([...links[0].matchAll(/>#(\d+)</g)].map(m => Number(m[1])), row.name).toEqual(issues)
    seen.push(...issues)
  }
  expect(seen).toHaveLength(279)
  expect(new Set(seen).size).toBe(279)
})

test('Runner groups seven readable tickets under the two specs on a phone', async ({ page }) => {
  await page.setViewportSize({width: 320, height: 680})
  await page.goto('?group=runner#component-detail')
  const panel = page.locator('details[data-section=tickets-and-specs]')
  await expect(panel.locator('summary')).toContainText('7 tickets on GitHub')
  await expect(panel.getByRole('link')).toHaveCount(0)
  await panel.locator('summary').press('Enter')
  const runner = panel.getByRole('region', {name:'Agent Runner'})
  const routing = panel.getByRole('region', {name:'Capability Routing'})
  await expect(runner.getByRole('link')).toHaveCount(5)
  await expect(routing.getByRole('link')).toHaveCount(4)
  await expect(runner.getByRole('link',{ name:'Agent Runner specification' })).toHaveAttribute('href', /\/blob\/v1\/.+\/BO-01\.md$/)
  await expect(routing.getByRole('link',{ name:/#9136.*dropped receipt/ })).toHaveAttribute('href', /\/issues\/9136$/)
  expect(await panel.locator('a').evaluateAll(links => links.every(a =>
    a.target === '_blank' && a.getBoundingClientRect().right <= innerWidth))).toBe(true)
  await page.goto('components/group-runner#tickets-and-specs')
  await expect(panel.getByRole('link')).toHaveCount(5)
  await expect(panel.getByRole('link',{name:/#9061.*attempt/})).toBeVisible()
})

test('Runner and Tests separate optional checks from direct tests for each tool on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  const { checks, groups, rows } = catalog(resolve('../..')).directory
  const panel = page.locator('details[data-section=checks]')
  for (const slug of ['runner', 'tests']) {
    await page.goto('?group=' + slug + '#component-detail')
    const group = groups.find(g => g.slug === slug)!
    await expect(panel.locator('summary')).toContainText('Formal options')
    await expect(panel.locator('.check-plan').first()).toBeHidden()
    await panel.locator('summary').press('Enter')
    await expect(panel.getByRole('region')).toHaveCount(group.members.length)
    for (const member of group.members) {
      const { name } = rows.find(r => r.slug === member)!
      const { rule, model, assumes, boundary, when } = checks[member]
      const owner = panel.getByRole('region', { name: name + ' checks', exact: true })
      await expect(owner.locator('dd')).toHaveText([rule, model, assumes, boundary, ...(when ? [when] : [])])
    }
    await expect(panel.getByRole('link', { name: 'Plan a check for your own code' }))
      .toHaveAttribute('href', '/docs/v1/verification#formal-verification')
    await expect(panel.locator('code')).toHaveText('/aiur-component-test formal')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  }
  await page.goto('components/group-runner#checks')
  await expect(panel.getByRole('region', { name: 'Agent Runner checks' })).toBeVisible()
  await expect(page.locator('.profile-topic[open]')).toHaveCount(1)
})

test('the grouped index matches each homepage promise, diagram and tool exactly once', async ({request}) => {
  const { groups, components } = await (await request.get('components.json')).json()
  expect(groups).toHaveLength(45)
  expect(groups.filter(g => !g.members.length).map(g => g.slug)).toEqual(['donate'])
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

test('Donate is searchable without a tool row and links one supervised contribution to its spec', async ({ page }) => {
  await page.setViewportSize({width:320, height:720})
  await page.goto('components/?category=usage&balance=Code-led&q=donate')
  await expect(page.locator('.results [role=status]')).toHaveText('1 of 45 groups')
  const card = page.locator('.atlas-card')
  await expect(card).toHaveAttribute('href', '/docs/?group=donate#component-detail')
  await card.click()
  const guide = page.getByRole('article', {name:'Donate', exact:true})
  await expect(guide.locator('.facts')).toContainText('Local helper')
  await expect(guide).not.toContainText('0 tools')
  await expect(guide.locator('.walkthrough [data-step]')).toHaveCount(4)
  await expect(guide.getByRole('link', {name:/Donate prompt/})).toHaveAttribute('href', '/donate/')
  await guide.locator('[data-section=interfaces] summary').click()
  await expect(guide.getByText('node components/donate/donate.mjs list', {exact:true})).toBeVisible()
  const repo = 'https://github.com/aiur-team/aiur'
  await expect(guide.getByRole('link', {name:'Helper and setup'})).toHaveAttribute('href', repo + '/tree/v1/components/donate')
  await guide.locator('[data-section=tickets-and-specs] summary').click()
  await expect(guide.getByRole('link', {name:'Donate specification'}))
    .toHaveAttribute('href', repo + '/blob/v1/docs/spec/volunteer-agents.md#first-release')
  for (const id of [9400,9061]) await expect(guide.locator('a[href="'+repo+'/issues/'+id+'"]')).toBeVisible()
  await page.goto('./?group=donate&view=agent#component-detail')
  await expect(guide.locator('details[open]')).toHaveCount(5)
  await expect(guide).toContainText('cannot cap usage')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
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
    await expect(status).toHaveText(expected.length + ' of ' + ratings.length + ' groups')
    const cards = await page.locator('.atlas-card').evaluateAll(items => items.map(item =>
      [item.getAttribute('href'), item.querySelector('[role=img]')?.getAttribute('aria-label')]).sort())
    expect(cards).toEqual(expected.map(g => [
      '/docs/?group=' + g.name.toLowerCase() + '#component-detail', 'Determinism ' + g.level + ' of 5, ' + label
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
  await expect(page.locator('.results [role=status]')).toHaveText('1 of 45 groups')
  await expect(cards).toHaveAttribute('href', '/docs/?group=runner#component-detail')
  await cards.click()
  const runner = page.getByRole('article', {name: 'Runner', exact: true})
  const rating = runner.getByRole('img', {name: 'Determinism 4 of 5, Code-led'})
  await expect(rating).toHaveText('Code-led')
  await expect(rating.locator('.lit')).toHaveCount(4)
  for (const [id, label] of [['group-runner','Code'], ['capability-routing','Skill-led']]) {
    const tool = runner.locator('[data-section="tool-' + id + '"]')
    await tool.locator('summary').click()
    await expect(tool.locator('.tool-fields dd').first()).toHaveText(label)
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
  await expect(voice.locator('button,select,[role=tablist]')).toHaveCount(1)
  await expect(voice.getByRole('button', {name:'Close component details'})).toBeVisible()
  await expect(voice.locator('.group-features li')).toHaveText(listings.find(g => g.name === 'Voice').features)
  await expect(voice.locator('.providerTag')).toHaveText(['ElevenLabs','OpenAI'])
  const synthesis = voice.locator('[data-section=tool-speech-synthesis]')
  await synthesis.locator('summary').press('Enter')
  await expect(synthesis.locator('code').first()).toHaveText('/aiur-voice speak')
  await expect(synthesis.getByLabel('Planned provider operations').locator('dt')).toHaveText(['ElevenLabs'])
  await expect(voice.locator('details[open]')).toHaveCount(1)
  await synthesis.getByRole('link',{name: 'Speech Synthesis guide'}).click()
  await expect(page.locator('#brief-title')).toHaveText('Speech Synthesis')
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
  await expect(card.locator('details[data-section^=tool-][open]')).toHaveCount(4)
  await expect(card.locator('[data-section=tickets-and-specs]')).toHaveAttribute('open','')
  await card.getByRole('link', {name:'Host Capacity guide'}).click()
  await expect(page).toHaveURL(/component=host-capacity&view=agent#component-detail$/)
  await expect(page.locator('#brief-title')).toHaveText('Host Capacity')
  await expect(page.locator('details[data-section=configuration]')).toHaveAttribute('open','')
  await page.goBack()
  await expect(card.locator('details[data-section^=tool-][open]')).toHaveCount(4)
  await expect(card.locator('[data-section=tickets-and-specs]')).toHaveAttribute('open','')
  await page.reload()
  await expect(card).toBeVisible()
})

for (const width of [320, 1366]) {
  test('the directory stays compact and its cards fit at ' + width + 'px', async ({page}) => {
    await page.setViewportSize({width, height: 820})
    await page.goto('components/')
    await expect(page.locator('.kicker a')).toHaveCSS('text-decoration-line', 'underline')
    const cards = page.locator('.atlas-card')
    await expect(cards).toHaveCount(45)
    await page.evaluate(() => document.fonts.ready)
    const bounds = await cards.evaluateAll(items => items.map(el => ({
      height: el.getBoundingClientRect().height, overflow: el.scrollWidth - el.clientWidth
    })))
    expect(Math.max(...bounds.map(r => r.height))).toBeLessThan(160)
    expect(Math.max(...bounds.map(r => r.overflow))).toBeLessThanOrEqual(1)
    await cards.filter({hasText: 'Workspaces'}).first().click()
    const card = page.getByRole('article',{name: 'Workspaces',exact:true})
    await expect(card).toBeVisible()
    const contentFits = await card.locator('summary').evaluateAll(rows => rows.every(r => r.scrollWidth <= r.clientWidth + 1))
    expect(contentFits).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}
