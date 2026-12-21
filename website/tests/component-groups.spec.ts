import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { groupDirectory } from '../src/home/groups.js'
import { needs } from '../src/home/needs.js'
import { examples, interfaces, work, foundations } from '../src/home/stack-groups.js'

test.use({ contextOptions: { reducedMotion: 'reduce' } })
const data: typeof import('../public/directory.json') = JSON.parse(readFileSync('public/directory.json', 'utf8'))
type Tool = typeof data.components[number]
const groups: {
  components: { id: string, name: string, members: Tool[] }[]
  owner: Map<string, string>
  graph: Record<string, string[]>
  via: Map<string, [Tool, Tool][]>
} = groupDirectory(data)

test('each public tool appears once and every stack path and build input has an owner', () => {
  const ids = groups.components.map(g => g.id)
  const tools = data.components.map(c => c.id)
  expect(ids).toHaveLength(44)
  expect(data.groups).toHaveLength(44)
  for (const item of data.groups) {
    expect(item).not.toHaveProperty('boundary')
    expect(item).not.toHaveProperty('choice')
  }
  expect(groups.components.filter(g => g.members.length > 1)).toHaveLength(23)
  expect(groups.components.flatMap(g => g.members.map(c => c.id)).sort()).toEqual(tools.sort())
  expect(new Set(groups.components.map(g => g.name)).size).toBe(ids.length)
  const layers = [interfaces, ...work, ...foundations]
  expect(layers.flatMap(g => g.ids).sort()).toEqual([...ids].sort())
  expect(examples.map(([id]) => id).sort()).toEqual([...ids].sort())
  for (const [id, { peers, caption }] of examples) {
    expect(caption.length, id).toBeGreaterThan(0)
    expect(peers.length, id).toBeGreaterThan(0)
    expect(new Set(peers).size, id).toBe(peers.length)
    expect(peers, id).not.toContain(id)
    for (const peer of peers) expect(ids, id).toContain(peer)
  }

  const cross = Object.entries(needs).flatMap(([from, targets]) => from === 'group-testing' ? [] :
    targets.filter(to => groups.owner.get(from) !== groups.owner.get(to)).map(to => from + '/' + to))
  const edges = [...groups.via.values()].flatMap(paths => paths.map(([a,b]) => a.id + '/' + b.id))
  expect(edges.sort()).toEqual(cross.sort())
  expect(groups.graph.cli).toEqual(['shared-contracts'])
  const done = new Set<string>()
  function visit(id: string, path: string[]) {
    if (done.has(id)) return
    if (path.includes(id)) throw new Error('Cycle ' + [...path,id].join(' -> '))
    for (const next of groups.graph[id]) visit(next,[...path,id])
    done.add(id)
  }
  for (const id of ids) visit(id,[])
})

test('Voice combines four tools on one card and preserves links to individual guides', async ({page}) => {
  await page.goto('/#components')
  await expect(page.locator('#results .mapChip')).toHaveCount(44)
  await page.locator('#results [data-entry="voice-conversation"]').click()
  const card = page.locator('#about')
  const features = card.locator('.unitFeatures li')
  const docs = card.locator('.unitDocs')
  const diagram = card.locator('.componentGraphic')
  await expect(card.locator('.unitIntro :is(a,button), .toolPicker')).toHaveCount(0)
  await expect(features).toHaveText([
    'Transcribe speech as you talk', 'Interrupt a two-way conversation', 'Choose a voice and save narration'
  ])
  await expect(card.locator('.levelName')).toHaveText('Shared + Code')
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
  await page.goto('/?level=1#components')
  await expect(page.locator('#results .mapChip:visible')).toHaveCount(44)
  await expect(page.locator('#tally')).toHaveText(/^1\b/)
  const match = page.locator('#results .mapChip:not([data-muted])')
  await expect(match).toHaveCount(1)
  await expect(match).toHaveAccessibleName('MCP')
  await match.click()
  await expect(card.locator('#componentName')).toHaveText('MCP')
  await expect(card.locator('.levelName')).toHaveText('Skill only + Code')
  await expect(features).toHaveCount(3)
  await expect(page).toHaveURL('/?level=1#component/mcp-builder')
})

for (const width of [320,1440]) {
  test('grouped stack and cards fit at ' + width + 'px on both default and preview links', async ({page}) => {
    await page.setViewportSize({width,height:850})
    await page.goto('/#stack')
    await expect(page).toHaveURL(/#components$/)
    await expect(page.locator('#results #stackMap button.mapChip:visible')).toHaveCount(44)
    await page.locator('[data-stack-id=voice-conversation]').click()
    await expect(page.locator('#stackMap .peer:visible')).not.toHaveCount(0)
    await expect(page.locator('#componentName')).toHaveText('Voice')
    await expect(page.locator('#stackMap [data-entry]:visible')).toHaveCount(44)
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
    await expect(page.locator('#results .mapChip')).toHaveCount(44)
    await expect(page.locator('[data-stack-id]')).toHaveCount(44)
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
  await article.getByRole('link', { name: /Read more/ }).click()
  await expect(page).toHaveURL('/docs/?group=runner#component-detail')
  await page.waitForLoadState('load')
  const main = page.locator('main')
  await expect(main.locator('#brief-title')).toHaveText('Runner')
  await main.locator('summary#tool-group-runner').click()
  await main.getByRole('link', { name:'Agent Runner guide' }).click()
  await expect(page).toHaveURL('/docs/?component=group-runner#component-detail')
  await expect(main.getByRole('heading',{ name:'Agent Runner',exact:true })).toBeVisible()
  await expect(main.locator('.profile-value')).toHaveText('Run an agent and share its progress and results with the rest of your factory.')
  const tickets = main.locator('[data-section=tickets-and-specs]')
  const links = main.locator('a[href*="/issues/"],a[href*="/docs/research/"]')
  await expect(links).toHaveCount(5)
  await expect(links.first()).toBeHidden()
  await tickets.locator('summary').click()
  await expect(tickets.getByRole('link', { name: 'Agent Runner specification' })).toHaveAttribute('href', /\/blob\/v1\/.+\/BO-01\.md$/)
  await expect(tickets.locator('li a')).toHaveText([/^#9061/, /^#9062/, /^#9063/, /^#9064/])
  await tickets.locator('summary').click()
  await expect(links.last()).toBeHidden()
  await main.locator('[data-section="interfaces"] > summary').click()
  await expect(main.locator('.route-list code')).toHaveText('aiur agent run')
  await page.goBack()
  await expect(main.locator('#brief-title')).toHaveText('Runner')
  await page.goBack()
  await expect(page).toHaveURL(/\?category=run#component\/group-runner$/)
  await expect(article).toBeInViewport()
})
