import { expect, test, type Page } from '@playwright/test'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

const tile = (page: Page, id: string) => page.locator('[data-stack-id="' + id + '"]')
const all = (page: Page) => page.getByRole('button', { name: 'All 76 components in the stack' })

test('bookmarks for apps on hold return to the public directory without opening a card', async ({ page }) => {
  for (const id of ['phone-app', 'watch-app']) {
    await page.goto('/#component/' + id)
    await expect(page).toHaveURL(/#components$/)
    await expect(page.locator('#finder')).toBeHidden()
    await expect(page.locator('#results [data-entry="group-testing"]')).toBeVisible()
    await page.locator('#results [data-entry="group-testing"]').click()
    await expect(page.locator('#componentStrip [data-strip-id]')).toHaveCount(76)
    await expect(page.locator(`[data-entry="${id}"], [data-id="${id}"], [data-stack-id="${id}"],
      [data-strip-id="${id}"], a[href="#component/${id}"]`)).toHaveCount(0)
  }
})

test('the factory stack shows one example without changing the open component card', async ({ page }) => {
  await page.goto('/#component/request')
  await expect(page.locator('#components + #stack + #discover')).toBeVisible()
  await expect(page.locator('#stackMap button:visible')).toHaveCount(33)
  await expect(page.locator('#stackMap .stackLane h3')).toHaveText(['Understand', 'Plan', 'Build', 'Review', 'Ship'])
  const dashboard = tile(page, 'dashboard'), runner = tile(page, 'group-runner')
  await dashboard.hover()
  await expect(tile(page, 'request')).toHaveClass(/peer/)
  await expect(page.locator('#stackExample strong')).toHaveText('Dashboard')
  await runner.click()
  await expect(tile(page, 'cli')).toHaveClass(/peer/)
  await expect(tile(page, 'group-providers')).toHaveClass(/peer/)
  await expect(page.locator('.stackRail .lit:not([d=""])')).toHaveCount(3)
  await expect(page.getByRole('link', { name: 'Read about Agent Runner' })).toHaveAttribute('href', '/docs/components/group-runner')
  await dashboard.hover()
  await expect(page.locator('#stackExample strong')).toHaveText('Agent Runner')
  await page.getByRole('button', { name: 'Clear connection' }).click()
  await expect(runner).toBeFocused()
  await expect(page.locator('#stackMap .peer')).toHaveCount(0)
  await expect(page).toHaveURL(/#component\/request$/)
  await expect(page.locator('#componentName')).toHaveText('Request')
})

test('keyboard and pointer share the same trace and every component is reachable', async ({ page }) => {
  await page.goto('/#stack')
  await expect(page.locator('#stackTitle')).toBeInViewport()
  const first = tile(page, 'dashboard')
  await first.focus()
  await page.keyboard.press('ArrowRight')
  await expect(tile(page, 'cli')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(tile(page, 'cli')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(page.locator('#stackActions')).toBeHidden()
  await tile(page, 'group-runner').focus()
  await page.keyboard.press('ArrowDown')
  await expect(tile(page, 'group-workflow')).toBeFocused()
  await all(page).click()
  await expect(page.locator('#stackMap button:visible')).toHaveCount(76)
  await tile(page, 'artifact-bridge').click()
  await expect(page.locator('#stackActions a')).toHaveAttribute('href', '/docs/components/artifact-bridge')
  await page.locator('#stack [data-density="overview"]').click()
  await expect(page.locator('#stackActions')).toBeHidden()
  await expect(page.locator('#stackMap .source, #stackMap .peer')).toHaveCount(0)
  await expect(page.locator('#stackMap button[tabindex="0"]:visible')).toHaveCount(8)
})

for (const width of [320, 390, 826, 1440]) {
  test.describe('at ' + width + 'px', () => {
    test.use({ viewport: { width, height: 820 }, hasTouch: true, isMobile: width < 700 })
    test('the stack stays in bounds through touch selection and expansion', async ({ page }) => {
      await page.goto('/#stack')
      await expect(page.locator('#stackTitle')).toBeInViewport()
      await page.evaluate(() => document.fonts.ready)
      await tile(page, 'group-gateway').tap()
      await expect(tile(page, 'group-runner')).toHaveClass(/peer/)
      await expect(page.locator('#stackExample')).toBeInViewport()
      await all(page).tap()
      await expect(tile(page, 'group-gateway')).toHaveAttribute('aria-pressed', 'true')
      const results = await page.locator('#stack').evaluate(section => {
        const visible = [...section.querySelectorAll<HTMLElement>('[data-stack-id]:not([hidden])')]
        return {
          unique: new Set(visible.map(el => el.dataset.stackId)).size,
          split: visible.filter(el => {
            const name = el.querySelector('span')!.firstChild!
            return [...name.textContent!.matchAll(/[a-z]+/gi)].some(word => {
              const range = new Range()
              range.setStart(name, word.index!)
              range.setEnd(name, word.index! + word[0].length)
              return range.getClientRects().length > 1
            })
          }).map(el => el.dataset.stackId),
          clipped: visible.filter(el => el.scrollWidth > el.clientWidth + 1 ||
            el.scrollHeight > el.clientHeight + 1).map(el => el.dataset.stackId),
          overflow: section.scrollWidth > document.documentElement.clientWidth + 1
        }
      })
      expect(results).toEqual({ unique: 76, split: [], clipped: [], overflow: false })
      await tile(page, 'configuration-optimizer').tap()
      await expect(page.locator('#stackActions a')).toBeInViewport()
      await expect(page.locator('#stackMap .source')).toHaveCount(1)
    })
  })
}
