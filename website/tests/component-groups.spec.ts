import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { groupDirectory } from '../src/home/groups.js'
import { needs } from '../src/home/needs.js'
import { examples, interfaces, work, foundations } from '../src/home/stack-groups.js'

test.use({ contextOptions: { reducedMotion: 'reduce' } })
const data = JSON.parse(readFileSync('public/directory.json', 'utf8'))
const groups = groupDirectory(data)
const list = '/?view=groups#components'

test('each public tool appears once and every stack path and build input has an owner', () => {
  const ids = groups.components.map(g => g.id)
  const tools = data.components.map(c => c.id)
  expect(ids).toHaveLength(44)
  expect(groups.components.filter(g => g.members.length > 1)).toHaveLength(23)
  expect(groups.components.flatMap(g => g.members.map(c => c.id)).sort()).toEqual(tools.sort())
  expect(new Set(groups.components.map(g => g.name)).size).toBe(ids.length)
  const layers = [interfaces, ...work, ...foundations]
  const overview = layers.flatMap(g => g.first)
  expect(layers.flatMap(g => [...g.first, ...g.more]).sort()).toEqual([...ids].sort())
  expect(examples.map(([id]) => id).sort()).toEqual([...ids].sort())
  for (const [id, { peers, caption }] of examples) {
    expect(caption.length, id).toBeGreaterThan(0)
    expect(peers.length, id).toBeGreaterThan(0)
    expect(new Set(peers).size, id).toBe(peers.length)
    expect(peers, id).not.toContain(id)
    for (const peer of peers) expect(ids, id).toContain(peer)
    if (overview.includes(id)) expect(peers.some(p => overview.includes(p)), id).toBe(true)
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

test('a group keeps each tool’s own commands, providers, guide and Back history', async ({page}) => {
  await page.goto(list)
  await expect(page.locator('#results .mapChip')).toHaveCount(44)
  await expect(page.locator('#results [data-entry="voice-conversation"] span')).toBeVisible()
  await page.locator('#results [data-entry="voice-conversation"]').click()
  const card = page.locator('#about')
  const links = card.locator('.toolPicker a')
  await expect(links).toHaveText(['Voice Conversation','Speech Transcription','Speech Synthesis','Voice Adapters'])
  await expect(card.locator('.providerTag')).toHaveText(['ElevenLabs','OpenAI'])
  await links.nth(2).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/?view=groups#component/speech-synthesis')
  await expect(links.nth(2)).toBeFocused()
  await expect(card.locator('.providerTag')).toHaveText(['ElevenLabs'])
  await expect(card.locator('.unitCommands')).toContainText('/aiur-voice speak')
  await expect(card.locator('.unitDocs')).toHaveAttribute('href','/docs/components/speech-synthesis')
  await expect(page.locator('[data-strip-id][aria-pressed=true]')).toHaveAttribute('data-strip-id','voice-conversation')
  await page.goBack()
  await expect(links.first()).toHaveAttribute('aria-current','true')
  await page.goto('/?view=groups#component/group-scheduler')
  const edge = card.locator('a[href="#component/host-capacity"]')
  await expect(edge).toHaveText('Gateway')
  await edge.click()
  await expect(card.locator('.toolPicker [aria-current]')).toHaveText('Host Capacity')
  await expect(card.locator('.unitDocs')).toHaveAttribute('href','/docs/components/host-capacity')
  await page.goto('/?view=groups&level=1#components')
  await expect(page.locator('#results .mapChip')).toHaveCount(1)
  await page.locator('#results .mapChip').click()
  await expect(card.locator('.toolPicker [aria-current]')).toHaveText('MCP Builder')
  await expect(page).toHaveURL('/?view=groups&level=1#component/mcp-builder')
})

for (const width of [320,1440]) {
  test('grouped stack and cards fit at ' + width + 'px and keep the original catalog available', async ({page}) => {
    await page.setViewportSize({width,height:850})
    await page.goto('/?view=groups#stack')
    await expect(page.locator('#stackMap button:visible')).toHaveCount(28)
    await page.locator('[data-density=all]').click()
    await expect(page.locator('#stackMap button:visible')).toHaveCount(44)
    await page.locator('[data-stack-id=voice-conversation]').click()
    await expect(page.locator('#stackMap .peer:visible')).not.toHaveCount(0)
    await page.locator('#stackActions a').click()
    await expect(page.locator('#componentName')).toHaveText('Voice')
    await expect(page.locator('#componentStrip [data-strip-id]')).toHaveCount(44)
    await page.locator('#close').click()
    await page.evaluate(() => document.fonts.ready)
    const errors = await page.locator('#results [data-entry]').evaluateAll(buttons => {
      const errors = []
      for (const b of buttons) {
        const el = b as HTMLButtonElement
        if (el.scrollWidth > el.clientWidth + 1) errors.push(el.dataset.entry + ' label')
        el.click()
        const finder = document.getElementById('finder')!
        if (finder.hidden || finder.scrollWidth > finder.clientWidth + 1 ||
            document.documentElement.scrollWidth > innerWidth) errors.push(el.dataset.entry)
      }
      return errors
    })
    expect(errors).toEqual([])
    await page.locator('.groupCount a').click()
    await expect(page).toHaveURL('/#components')
    await expect(page.locator('#results .mapChip')).toHaveCount(76)
    await expect(page.locator('[data-stack-id]')).toHaveCount(76)
  })
}
