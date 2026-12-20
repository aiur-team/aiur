import { expect, test } from '@playwright/test'

// Headless Chromium otherwise hides the classic scrollbar that shifts the header.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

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
  await page.goto('./')
  await page.locator('.group-nav').waitFor()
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
  await expect.poll(overflows).toBe(true)
  expect(await positions()).toEqual(initial)
  await mode.getByRole('button', { name: 'Human' }).click()
  await expect.poll(overflows).toBe(false)
  expect(await positions()).toEqual(initial)
})
