import { expect, test } from '@playwright/test'

// Headless Chromium otherwise hides the classic scrollbar that shifts the header.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

test('Gateway keeps both reading modes and the menu in view on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('./?group=gateway#component-detail')
  await expect(page.locator('[data-diagram=gateway]')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  for (const [width, zoom] of [[360, 1], [640, 2], [390, 1]]) {
    await page.setViewportSize({ width, height: 780 })
    await page.evaluate(z => { document.documentElement.style.zoom = String(z) }, zoom)
    const nav = page.locator('.VPNavBar')
    await expect(nav.getByRole('button', { name: 'Human' })).toBeVisible()
    await expect(nav.getByRole('button', { name: 'Agent', exact: true })).toBeVisible()
    await expect(nav.locator('.VPNavBarHamburger')).toBeVisible()
    const overflow = await nav.evaluate(el => {
      const end = el.getBoundingClientRect().right
      const controls = el.querySelectorAll('.reading-mode button, .VPNavBarHamburger')
      return Math.max(...Array.from(controls, c => c.getBoundingClientRect().right - end))
    })
    expect(overflow, `nav width ${width} at ${zoom}x`).toBeLessThanOrEqual(1)
  }
})

test('pages without the reading switch keep the full width of the legacy navigation', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('guide/quick-start')
  await expect(page.locator('.VPNav')).toBeVisible()
  await expect(page.locator('.reading-mode')).toHaveCount(0)
  await expect(page.locator('html')).toHaveCSS('scrollbar-gutter', 'auto')
})

test('the guide navigation stays in place when Agent mode adds a scrollbar', async ({ page }) => {
  const width = 1536
  await page.setViewportSize({ width, height: 600 })
  await page.goto('components/group-runner')
  await page.locator('.group-nav').waitFor()
  const checks = page.locator('section[data-section=checks]')
  await expect(page.locator('#signatures')).toBeVisible()
  await expect(checks).toBeHidden()
  await page.evaluate(() => document.fonts.ready)
  // Fit just the Human view, regardless of the installed fonts.
  const height = await page.evaluate(() => document.documentElement.scrollHeight + 2)
  await page.setViewportSize({ width, height })
  const mode = page.getByRole('group', { name: 'Reading mode' })
  const overflows = () => page.evaluate(() => document.documentElement.scrollHeight > innerHeight)
  const positions = () => page.locator('.VPNavBarTitle, .reading-mode, .group-nav')
    .evaluateAll(items => items.map(el => el.getBoundingClientRect().left))
  await expect.poll(overflows).toBe(false)
  const initial = await positions()
  await mode.getByRole('button', { name: 'Agent' }).click()
  await expect(checks).toBeVisible()
  await expect(page.locator('.runner-diagrams')).toBeVisible()
  await expect.poll(overflows).toBe(true)
  expect(await positions()).toEqual(initial)
  await mode.getByRole('button', { name: 'Human' }).click()
  await expect(checks).toBeHidden()
  await expect(page.locator('.runner-diagrams')).toBeHidden()
  await expect.poll(overflows).toBe(false)
  expect(await positions()).toEqual(initial)
})

test('account skills and provider operations use the available width without losing their order', async ({page}) => {
  await page.setViewportSize({width:1440, height:960})
  await page.goto('./?group=models#component-detail')
  const grid = page.locator('.reference-grid')
  const skills = grid.locator('.account-skills dt')
  const operations = grid.getByLabel('Planned provider operations').locator('dt')
  await expect(skills).toHaveCount(4)
  await expect(operations).toHaveCount(6)
  await page.evaluate(() => document.fonts.ready)
  const layout = await grid.evaluate(el => {
    const box = (selector: string) => el.querySelector(selector)!.getBoundingClientRect()
    const areas = ['#proposed-skill', '#interfaces', '#configuration-and-data'].map(box)
    return {
      headings: areas.map(a => Math.round(a.top)),
      separate: areas[0].right <= areas[1].left && areas[1].right <= areas[2].left,
      below: box('.build-links').top >= box('.yaml-panel').bottom
    }
  })
  expect(new Set(layout.headings).size).toBe(1)
  expect(layout.separate && layout.below).toBe(true)
  for (const width of [1440, 1060, 768, 390, 320]) {
    await page.setViewportSize({width, height:900})
    const cols = await operations.evaluateAll(nodes => new Set(nodes.map(n => n.getBoundingClientRect().left)).size)
    if (width >= 390) expect(cols, String(width)).toBeGreaterThan(1)
    expect(await grid.evaluate(el => el.scrollWidth <= el.clientWidth + 1), String(width)).toBe(true)
    await expect(skills.last()).toBeVisible()
    await expect(operations.last()).toBeVisible()
  }
})

test('contribution settings and update decisions pair on desktop and keep their reading order on phones', async ({ page }) => {
  const cases = [
    {path:'donate', pairs:[['permissions', 'interfaces'], ['checks', 'review'], ['recovery', 'determinism']]},
    {path:'./?group=updates#component-detail', pairs:[['change types', 'repository rules']]}
  ]
  for (const {path, pairs} of cases) {
    await page.setViewportSize({width:1440, height:920})
    await page.goto(path)
    const card = page.locator('.group-brief')
    const blocks = (first: string, second: string) => path === 'donate'
      ? card.locator(`[data-section="${first}"], [data-section="${second}"]`)
      : card.locator('[data-section=decisions] dl')
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({width, height:920})
      for (const [first,second] of pairs) {
        const fields = blocks(first,second)
        await expect(fields).toHaveCount(2)
        const arrangement = await fields.evaluateAll(([a,b]) => {
          const left=a.getBoundingClientRect(), right=b.getBoundingClientRect()
          if ([a,b].some(n => n.scrollWidth > n.clientWidth+1)) return 'overflow'
          if (left.right <= right.left && Math.abs(left.top-right.top) < 1) return 'paired'
          if (left.bottom <= right.top) return 'stacked'
          return 'overlap'
        })
        expect(arrangement, `${first} and ${second} at ${width}px`).toBe(width===1440 ? 'paired' : 'stacked')
      }
      expect(await card.evaluate(n => n.scrollWidth <= n.clientWidth+1)).toBe(true)
    }
  }
})
