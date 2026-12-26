import { expect, test } from '@playwright/test'
import { directory as data, ratings } from './support/ratings'
import { groupDirectory } from '../src/home/groups.js'
import { examples, assembly, interfaces, work, foundations } from '../src/home/stack-groups.js'

test.use({ contextOptions: { reducedMotion: 'reduce' } })
type Tool = typeof data.components[number]
const groups: {
  components: { id: string, name: string, members: Tool[] }[]
  tools: Map<string, Tool>
  owner: Map<string, string>
  graph: Record<string, string[]>
  via: Map<string, { consumer: string, supplier: string, reason: string }>
} = groupDirectory(data)

test('each public tool appears once and every stack path and product example has an owner', () => {
  const ids = groups.components.map(g => g.id)
  const tools = data.components.map(c => c.id)
  expect(ids).toHaveLength(ratings.length)
  expect(data.groups).toHaveLength(48)
  for (const item of data.groups) {
    expect(item).not.toHaveProperty('boundary')
    expect(item).not.toHaveProperty('choice')
  }
  expect(tools).toHaveLength(76)
  expect([...groups.tools.keys()]).toEqual(tools)
  expect(groups.components.filter(g => !g.members.length).map(g => g.id)).toEqual(['aiur', 'verify', 'donate', 'updates'])
  expect(data.groups.find(g => g.category === 'run')?.capability).toEqual({
    id: 'aiur', icon: 'aiur', level: 4,
    skill: '/aiur-init', cli: 'aiur --help', interfaces: ['Skill', 'CLI']
  })
  expect(data.groups.find(g => g.name === 'Verify')?.capability).toEqual({
    id: 'verify', icon: 'shield-check', level: 4,
    skill: '/aiur-verify', cli: 'aiur verify show', interfaces: ['Skill', 'CLI', 'Dashboard']
  })
  expect(data.groups.find(g => g.name === 'Donate')?.capability).toEqual({
    id: 'donate', icon: 'user-group', level: 4,
    cli: 'node components/donate/donate.mjs next', interfaces: ['CLI']
  })
  expect(data.groups.find(g => g.name === 'Updates')?.capability).toEqual({
    id: 'updates', icon: 'arrow-path', level: 4,
    skill: '/aiur updates', cli: 'aiur updates check', interfaces: ['Skill', 'CLI']
  })
  expect(groups.components.filter(g => g.members.length > 1)).toHaveLength(23)
  expect(groups.components.flatMap(g => g.members.map(c => c.id)).sort()).toEqual(tools.sort())
  expect(new Set(groups.components.map(g => g.name)).size).toBe(ids.length)
  expect(assembly.ids).toEqual(['aiur'])
  const layers = [assembly, interfaces, ...work, ...foundations]
  expect(layers.flatMap(g => g.ids).sort()).toEqual([...ids].sort())
  expect(examples.map(([id]) => id).sort()).toEqual([...ids].sort())
  for (const [id, { peers, caption }] of examples) {
    expect(caption.length, id).toBeGreaterThan(0)
    expect(peers.length, id).toBeGreaterThan(0)
    expect(new Set(peers).size, id).toBe(peers.length)
    expect(peers, id).not.toContain(id)
    for (const peer of peers) expect(ids, id).toContain(peer)
  }

  const connections = data.productLinks
  expect(connections.length).toBeGreaterThan(groups.components.length)
  const actual = [...groups.via.values()].map(({ consumer, supplier, reason }) => [consumer, supplier, reason])
  expect(actual).toEqual(connections)
  expect(groups.graph.aiur).toEqual(['configuration', 'cli', 'executor-fallback'])
  expect(groups.graph.cli).toEqual(['group-runner', 'pr-evidence-check', 'merge-queue'])
  expect(groups.graph['group-runner']).toContain('group-providers')
  expect(groups.graph.dashboard).toContain('request')
  expect(groups.graph.updates).toEqual(['group-workflow', 'research-spike', 'request'])
  expect(groups.graph.donate).toEqual(['group-usage', 'spend-limits', 'group-runner'])
  expect(groups.graph['group-testing']).toEqual([])
  expect(groups.graph.verify).toEqual(['group-testing', 'dashboard'])
  for (const [a,b] of connections) {
    const from = groups.owner.get(a)!
    const to = groups.owner.get(b)!
    expect(from).not.toEqual(to)
    expect(groups.graph[from]).toContain(to)
  }
})

test('Aiur stays in the center while every other component keeps its ring and clockwise order across filters', async ({page}) => {
  await page.goto('/#components')
  const map = page.locator('#mapSvg')
  await expect(map.locator('.mapNode')).toHaveCount(ratings.length)
  const radii = await map.locator('.mapGuide:not(.mapBase)').evaluateAll(rows =>
    rows.map(row => Number(row.getAttribute('r'))))
  expect(radii).toHaveLength(5)
  for (let i = 1; i < radii.length; i++) expect(radii[i]).toBeGreaterThan(radii[i - 1])

  const order = data.categories.flatMap(category => ratings.filter(g => g.category === category.id)
    .sort((a,b) => a.level - b.level || a.name.localeCompare(b.name, 'en')))
  const ring = order.filter(g => g.id !== 'aiur')
  const center = map.locator('.mapHub')
  await expect(center).toHaveAttribute('href', '#component/aiur')
  const check = async (level: number, category = '') => {
    const matches = order.filter(g => (!level || level === g.level) && (!category || category === g.category))
    await expect(center).toHaveAttribute('transform', 'translate(0 0)')
    expect(await center.evaluate(node => node.classList.contains('near'))).toBe(matches.some(g => g.id === 'aiur'))
    const dots = await map.locator('.mapNode:not(.mapHub)').evaluateAll(nodes => nodes.map(node => {
      const { e, f } = (node as SVGGraphicsElement).transform.baseVal.getItem(0).matrix
      // Read the angle clockwise from twelve o'clock, independent of SVG insertion order.
      const angle = (Math.atan2(e, -f) + 2 * Math.PI) % (2 * Math.PI)
      return { id: node.getAttribute('data-id'), angle, radius: Math.round(Math.hypot(e, f)),
        active: node.classList.contains('near'), href: node.getAttribute('href') }
    }).sort((a,b) => a.angle - b.angle))
    expect(dots.map(({id, radius, href}) => ({id, radius, href}))).toEqual(
      ring.map(g => ({id: g.id, radius: radii[g.level - 1], href: '#component/' + g.id})))
    expect(dots.filter(dot => dot.active).map(dot => dot.id)).toEqual(matches.filter(g => g.id !== 'aiur').map(g => g.id))
    const stack = await page.locator('#stackMap [data-entry]:not([data-muted])').evaluateAll(items =>
      items.map(item => [item.getAttribute('data-entry'), Number(item.getAttribute('data-band'))]).sort())
    expect(stack).toEqual(matches.map(g => [g.id, g.level - 1]).sort())
    await expect(page.locator('#tally')).toHaveText(matches.length + (matches.length === 1 ? ' component' : ' components'))
  }
  await check(0)
  for (let level = 1; level <= radii.length; level++) {
    await page.locator(`.mapScale [data-filter-level="${level}"]`).click()
    await check(level)
  }
  await page.locator('#mapLegend [data-legend=extend]').click()
  await page.locator('.mapScale [data-filter-level="3"]').click()
  await check(3, 'extend')
  await expect(map.locator('.mapNode.near').first()).toHaveAttribute('data-id', 'mcp-server')
  await page.locator('.mapScale [data-filter-level="4"]').click()
  await check(4, 'extend')
  await expect(map.locator('.mapNode.near[data-id="updates"]')).toHaveCount(1)
})

test('Voice combines four tools on one card and preserves links to individual guides', async ({page}) => {
  await page.goto('/#components')
  await expect(page.locator('#results .mapChip')).toHaveCount(ratings.length)
  await page.locator('#results [data-entry="voice-conversation"]').click()
  const card = page.locator('#about')
  const features = card.locator('.unitFeatures li')
  const docs = card.locator('.unitDocs')
  const diagram = card.locator('.componentGraphic')
  await expect(card.locator('.unitIntro :is(a,button), .toolPicker')).toHaveCount(0)
  await expect(features).toHaveText([
    'Transcribe speech as you talk', 'Interrupt a two-way conversation', 'Choose a voice and save narration'
  ])
  await expect(card.locator('.levelName')).toHaveText('Code')
  await expect(card.locator('.levelName .lit')).toHaveCount(5)
  await expect(card.locator('.levelName')).toHaveAttribute('title', /Voice Conversation — Shared.*Speech Synthesis — Code/)
  await expect(diagram).toHaveCount(1)
  await expect(diagram.locator('.flowOutputs li')).toHaveText(['Transcript', 'Spoken reply', 'Audio file'])
  await expect(card.locator('.providerTag')).toHaveText(['ElevenLabs','OpenAI'])
  await expect(card.locator('.providerTag').first()).toHaveAttribute('title', /Scribe.*narration/)
  await expect(card.locator('.unitCommands')).toContainText('/aiur-voice talk')
  await expect(docs).toHaveAttribute('href', '/docs/?group=voice#component-detail')

  const content = await card.locator('.unitIntro').innerText()
  await page.evaluate(() => {location.hash = '#component/speech-synthesis'})
  await expect(docs).toHaveAttribute('href', '/docs/components/speech-synthesis')
  await expect(card.locator('.unitIntro')).toHaveText(content, {useInnerText:true})
  await expect(page.locator('#stackMap [data-entry][aria-expanded=true]')).toHaveAttribute('data-entry','voice-conversation')
  await page.goBack()
  await expect(docs).toHaveAttribute('href', '/docs/?group=voice#component-detail')

  await page.goto('/#component/group-scheduler')
  const edge = card.locator('a[href="#component/host-capacity"]')
  await expect(edge).toHaveText('Gateway')
  await edge.click()
  await expect(card.locator('#componentName')).toHaveText('Gateway')
  await expect(features).toHaveCount(3)
  await expect(docs).toHaveAttribute('href','/docs/components/host-capacity')
})

test('Skill only points to MCP Builder without putting MCP in a second ring', async ({page}) => {
  await page.goto('/?level=1#components')
  const stack = page.locator('#results')
  await expect(stack.locator('.mapChip:visible')).toHaveCount(ratings.length)
  await expect(stack.locator('.mapChip:not([data-muted])')).toHaveCount(0)
  await expect(page.locator('#tally')).toHaveText('0 components')
  const empty = stack.locator('.empty')
  await expect(empty).toBeVisible()
  await expect(empty.getByRole('link', {name: 'MCP Builder'})).toHaveAttribute('href', '/docs/components/mcp-builder')
  await empty.getByRole('button', {name: 'Clear filters'}).click()
  await expect(stack.locator('.mapChip:not([data-muted])')).toHaveCount(ratings.length)
  await expect(empty).toBeHidden()
})

test('MCP opens its group guide while a tool bookmark keeps its exact destination', async ({page}) => {
  await page.goto('/?level=3#components')
  const mcp = page.locator('#stackMap [data-entry=mcp-server]')
  await expect(mcp).not.toHaveAttribute('data-muted')
  await mcp.click()
  await expect(page).toHaveURL('/?level=3#component/mcp-server')
  const card = page.getByRole('article', { name: 'MCP', exact: true })
  await expect(card.locator('.levelName')).toHaveText('Shared')
  await expect(card.locator('.unitDocs')).toHaveAttribute('href', '/docs/?group=mcp#component-detail')
  await page.goto('/?level=3#component/mcp-builder')
  await expect(card.locator('.unitDocs')).toHaveAttribute('href', '/docs/components/mcp-builder')
  await expect(card.locator('.levelName')).toHaveText('Shared')
  await expect(page).toHaveURL('/?level=3#component/mcp-builder')
  await page.goto('/?category=extend&level=1#component/mcp-builder')
  await expect(page).toHaveURL('/?category=extend#component/mcp-builder')
  await expect(card.locator('.levelName')).toHaveText('Shared')
  await expect(card.locator('.unitDocs')).toHaveAttribute('href', '/docs/components/mcp-builder')
})

for (const width of [320,1440]) {
  test('grouped stack and cards fit at ' + width + 'px on both default and preview links', async ({page}) => {
    await page.setViewportSize({width,height:850})
    await page.goto('/#stack')
    await expect(page).toHaveURL(/#components$/)
    await expect(page.locator('#results #stackMap button.mapChip:visible')).toHaveCount(ratings.length)
    await page.locator('[data-stack-id=voice-conversation]').click()
    await expect(page.locator('#stackMap .peer:visible')).not.toHaveCount(0)
    await expect(page.locator('#componentName')).toHaveText('Voice')
    await expect(page.locator('#stackMap [data-entry]:visible')).toHaveCount(ratings.length)
    await page.locator('#close').click()
    await page.evaluate(() => document.fonts.ready)
    const names = Object.fromEntries(groups.components.map(g => [g.id, g.name]))
    const errors = await page.locator('#stackMap [data-stack-id]').evaluateAll((buttons, names) => {
      const errors = []
      // The first selection compacts the stack, so inspect all labels before opening a card.
      for (const b of buttons) {
        const el = b as HTMLButtonElement
        const id = el.dataset.stackId!
        if (el.dataset.entry !== id || el.getAttribute('aria-label') !== names[id]) errors.push(id + ' identity')
        if (el.scrollWidth > el.clientWidth + 1) errors.push(id + ' label')
      }
      for (const b of buttons) {
        const el = b as HTMLButtonElement
        const id = el.dataset.stackId!
        el.click()
        const finder = document.getElementById('finder')!
        if (finder.querySelector('#componentName')?.textContent !== names[id]) errors.push(id + ' card')
        const bounds = (key: string) => finder.querySelector(key)!.getBoundingClientRect()
        const access = bounds('.unitAccess')
        const above = Math.max(bounds('.unitIntro').bottom, bounds('.componentGraphic').bottom)
        if (access.top - above > 16 || bounds('.unitBottom').top - access.bottom > 16) {
          errors.push(id + ' empty space')
        }
        if (finder.hidden || finder.scrollWidth > finder.clientWidth + 1 ||
            document.documentElement.scrollWidth > innerWidth) errors.push(id)
      }
      return errors
    }, names)
    expect(errors).toEqual([])
    await page.goto('/?view=groups#component/speech-synthesis')
    await expect(page.locator('#results .mapChip')).toHaveCount(ratings.length)
    await expect(page.locator('[data-stack-id]')).toHaveCount(ratings.length)
    await expect(page.locator('#componentName')).toHaveText('Voice')
    await expect(page.locator('#about .toolPicker')).toHaveCount(0)
    await expect(page.locator('#about .unitDocs')).toHaveAttribute('href','/docs/components/speech-synthesis')
  })
}

test('a mobile category links to its component guide and back to the same card', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#components')
  await page.locator('#mapLegend [data-legend=run]').click()
  await page.getByRole('button', { name: 'Runner', exact: true }).click()
  await expect(page).toHaveURL(/\?category=run#component\/group-runner$/)
  const article = page.getByRole('article', { name: 'Runner' })
  await expect(article.locator('.levelName')).toHaveText('Code-led')
  await expect(article.locator('.levelName')).toHaveAttribute('title', /Agent Runner — Code.*Capability Routing — Skill-led/)
  await expect(article.locator('.levelName .lit')).toHaveCount(4)
  await article.getByRole('link', { name: /Read more/ }).click()
  await expect(page).toHaveURL('/docs/?group=runner#component-detail')
  await page.waitForLoadState('load')
  const main = page.locator('main')
  await expect(main.locator('#brief-title')).toHaveText('Runner')
  await expect(main.locator('#tool-group-runner')).toBeVisible()
  await main.getByRole('link', { name:'Agent Runner guide' }).click()
  await expect(page).toHaveURL('/docs/?component=group-runner#component-detail')
  await expect(main.getByRole('heading',{ name:'Agent Runner',exact:true })).toBeVisible()
  await expect(main.locator('.profile-value')).toHaveText('Run an agent and share its progress and results with the rest of your factory.')
  await expect(main.locator('[data-section=tickets-and-specs], a[href*="/issues/"], a[href*="/docs/research/"]')).toHaveCount(0)
  const cli = main.locator('.route-list').getByRole('link', {name:'aiur agent run', exact:true})
  await expect(cli).toBeVisible()
  await expect(cli).toHaveAttribute('href','/docs/components/cli#command-agent-run')
  const skills = main.locator('[data-section=skills] .reference-link').first()
  await expect(skills).toBeVisible()
  await expect(skills).toHaveAttribute('href', /^\/docs\/v1\/skills#.+/)
  await expect(main.locator('.build-links').getByRole('link', {name:'Models', exact:true})).toHaveAttribute('href','/docs/?group=models#component-detail')
  await page.goBack()
  await expect(main.locator('#brief-title')).toHaveText('Runner')
  await page.goBack()
  await expect(page).toHaveURL(/\?category=run#component\/group-runner$/)
  await expect(article).toBeInViewport()
})

test('compact cards align category and determinism with the title on desktop', async ({ page }) => {
  await page.goto('/#components')
  const items = page.locator('#stackMap [data-entry]')
  await expect(items).toHaveCount(data.groups.length)
  await page.evaluate(() => document.fonts.ready)
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 850 })
    const rows = await items.evaluateAll(tiles => tiles.map(tile => {
      if (tile.getAttribute('aria-expanded') !== 'true') (tile as HTMLButtonElement).click()
      const card = document.querySelector('#finder')!
      const box = (selector: string) => card.querySelector(selector)!.getBoundingClientRect()
      const title = box('#componentName')
      const family = box('.family')
      const level = box('.levelName')
      const middle = title.top + title.height / 2
      const pager = box('.cardSteps')
      const top = card.querySelector('.flowRecipient')?.getBoundingClientRect()
      return {
        id: tile.getAttribute('data-entry'),
        aligned: [family, level].every(tag => tag.top <= middle && tag.bottom >= middle),
        spaced: title.right < family.left && family.right < level.left && level.right < pager.left,
        clear: !top || top.bottom < pager.top || top.top > pager.bottom || top.right < pager.left,
        height: Math.round(card.getBoundingClientRect().height)
      }
    }))
    for (const { id, ...layout } of rows)
      expect(layout, width + 'px ' + id).toMatchObject({ aligned: true, spaced: true, clear: true })
    // Allow extra rows for dense interfaces. Ordinary cards should not move
    // the next section each time someone presses an arrow.
    const shortest = Math.min(...rows.map(row => row.height))
    expect(rows.filter(row => row.height > shortest + 2).length).toBeLessThanOrEqual(4)
    expect(Math.max(...rows.map(row => row.height)) - shortest).toBeLessThan(60)
  }
})
