import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { groupDirectory } from '../../src/home/groups.js'

const original = JSON.parse(readFileSync('../public/directory.json', 'utf8'))
const listings = groupDirectory(original).components

test('the grouped index matches each homepage promise, diagram and tool exactly once', async ({request}) => {
  const { groups, components } = await (await request.get('components.json')).json()
  expect(groups).toHaveLength(44)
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
    if (g.members.length > 1) expect(g.path).toBe(card.spec)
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
  await expect(voice.locator('.guide-art [role=img]')).toHaveCount(1)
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
  await expect(card.locator('details[open]')).toHaveCount(4)
  await card.getByRole('link', {name:'Host Capacity guide'}).click()
  await expect(page).toHaveURL(/component=host-capacity&view=agent#component-detail$/)
  await expect(page.locator('#brief-title')).toHaveText('Host Capacity')
  await expect(page.locator('details[data-section=configuration]')).toHaveAttribute('open','')
  await page.goBack()
  await expect(card.locator('details[open]')).toHaveCount(4)
  await page.reload()
  await expect(card).toBeVisible()
})

for (const width of [320, 1366]) {
  test('the directory stays compact and its cards fit at ' + width + 'px', async ({page}) => {
    await page.setViewportSize({width, height: 820})
    await page.goto('components/')
    await expect(page.locator('.kicker a')).toHaveCSS('text-decoration-line', 'underline')
    const cards = page.locator('.atlas-card')
    await expect(cards).toHaveCount(44)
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
