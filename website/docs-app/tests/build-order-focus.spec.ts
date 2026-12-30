import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

const { plan, saved } = JSON.parse(readFileSync('../public/build/snapshot.json', 'utf8'))
const total = plan.tickets.length

const screens = [
  { width: 720, height: 465, mode: 'list' },
  { width: 640, height: 360, mode: 'build' },
  { width: 640, height: 270, mode: 'list' },
]

for (const { width, height, mode } of screens) {
  test(`Ticket details and return focus stay visible in a short embedded ${mode} at ${width}×${height}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(Date.parse(saved.checked) + 60_000))
    await page.setViewportSize({ width, height })
    await page.route('https://api.github.com/**', route => route.abort())
    await page.goto('./v1/build-order#' + mode)
    const frame = page.frameLocator('.build-example iframe')
    const rows = frame.locator(mode === 'list' ? '.ticket-line' : '.tile')
    await frame.locator('#warn').waitFor({ state: 'visible' })
    await expect(rows).toHaveCount(total)
    const last = rows.last()
    await last.scrollIntoViewIfNeeded()
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const before = await page.evaluate(() => scrollY)
    await last.click()
    const close = frame.getByRole('button', { name: 'Close ticket' })
    await expect(close).toBeFocused()
    await expect(close).toBeInViewport({ ratio: .98 })
    await expect(frame.locator('#detail-title')).toBeInViewport({ ratio: .9 })
    const box = await close.boundingBox()
    expect(box).not.toBeNull()
    const hit = await page.locator('.build-example iframe').evaluate((board, rect) => {
      return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === board
    }, box!)
    expect(hit).toBe(true)
    if (mode === 'list') await close.click()
    else await page.keyboard.press('Escape')
    await expect(last).toBeFocused()
    await expect(last).toBeInViewport({ ratio: .8 })
    await expect(rows).toHaveCount(total)
    expect(await page.evaluate(() => scrollY)).toBe(before)
  })
}
