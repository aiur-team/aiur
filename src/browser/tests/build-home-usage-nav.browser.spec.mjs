import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { dashboardCredentials } from './support/layout-worker.mjs'
import { openFixture } from './support/browser-helpers.mjs'
import { exposeBuildHomeModules, buildHomeModulesReady } from './support/build-home-modules.mjs'
test.beforeEach(({ page }) => exposeBuildHomeModules(page))
const fixture = name => JSON.parse(readFileSync(new URL(`../../test/fixtures/build_home/usage/${name}.json`, import.meta.url)))
const NOW = 1791408000000

// #7763: the sidebar copy renders the header cards' projection in compact form.
async function open(page, width, height, block = fixture('n7')) {
  await page.setViewportSize({ width, height })
  await openFixture(page)
  await page.context().setHTTPCredentials(dashboardCredentials)
  await page.clock.install({ time: NOW - 1000 })
  await page.clock.pauseAt(NOW)
  await page.goto('/build-fixture/live')
  await buildHomeModulesReady(page)
  await expect(page.locator('#build-root')).toHaveAttribute('data-build-generation', /\d+/)
  await page.evaluate(({ now, block }) => {
    const usage = window.bh.usage, state = window.bh.state
    window.bh.clock.setNow(now)
    state.ctx.snap.usage = block; usage.renderUsage()
  }, { now: NOW, block })
}
const values = (page, sel, value) => page.locator(sel).evaluateAll((lines, value) =>
  Object.fromEntries(lines.map(l => [l.dataset.k, value === 'header'
    ? (l.querySelector('.ax-pc').textContent || l.querySelector('.ax-usd')?.textContent || '')
    : l.querySelector('.ax-np').textContent])), value)

test('desktop sidebar shows compact APIS and MODELS with the header values', async ({ page }) => {
  await open(page, 1440, 900)
  const nav = page.locator('#bd-usage-nav')
  await expect(nav).toBeVisible()
  await expect(nav.locator('.ax-nh')).toHaveText(['APIS', 'MODELS'])
  const header = await values(page, '.ax-usage .ax-ln', 'header')
  const side = await values(page, '#bd-usage-nav .ax-nl', 'side')
  expect(Object.keys(header).length).toBeGreaterThan(2)
  expect(Object.values(header).some(v => v.endsWith('% left'))).toBe(true)
  expect(side).toEqual(header)
  // Pinned to the bottom of the rail, below the last nav item; login lines can make it scroll (#8807).
  const [last, block, rail] = await Promise.all([
    page.locator('#ax-nav .snav').last().boundingBox(), page.locator('.aiur-shell__meters').boundingBox(), page.locator('.aiur-shell__rail').boundingBox()])
  expect(block.y).toBeGreaterThanOrEqual(last.y + last.height)
  expect(Math.abs(block.y + block.height - (rail.y + rail.height))).toBeLessThan(12)
  expect(block.width).toBeLessThanOrEqual(190)
})

test('nav items stay fully visible on a short desktop window; the meters scroll', async ({ page }) => {
  await open(page, 1440, 700)
  await expect(page.locator('#bd-usage-nav .ax-nl').first()).toBeAttached()
  const items = await page.locator('#ax-nav .snav').evaluateAll(els => els.map(e => e.getBoundingClientRect().bottom))
  expect(items.length).toBeGreaterThan(0)
  for (const bottom of items) expect(bottom).toBeLessThanOrEqual(700)
  const meters = await page.locator('.aiur-shell__meters').evaluate(m => [m.getBoundingClientRect().bottom, getComputedStyle(m).overflowY])
  expect(meters[0]).toBeLessThanOrEqual(700)
  expect(meters[1]).toBe('auto')
})

// #7774's fixed full-width Executor footer spans the nav; the meters must end above it.
for (const height of [900, 700]) test(`meters stay above the Executor footer at 1440x${height}`, async ({ page }) => {
  await open(page, 1440, height)
  await expect(page.locator('#executor-footer')).toBeVisible()
  await expect(page.locator('#bd-usage-nav .ax-nl').first()).toBeAttached()
  const [meters, footer] = await Promise.all([page.locator('.aiur-shell__meters').boundingBox(), page.locator('#executor-footer').boundingBox()])
  expect(meters.y + meters.height).toBeLessThanOrEqual(footer.y)
})

test('phone width does not render the sidebar copy', async ({ page }) => {
  await open(page, 390, 844)
  await expect(page.locator('.ax-usage')).toBeVisible()
  await expect(page.locator('#bd-usage-nav')).toBeHidden()
})

// #8772: the bar takes the percentage column's width, the value sits under it, and API rows carry real logos.
test('desktop sidebar bars span the line, values sit below, and API logos load', async ({ page }) => {
  await open(page, 1440, 900, fixture('nav8772'))
  const nav = page.locator('#bd-usage-nav')
  await expect(nav.locator('.ax-nl').first()).toBeAttached()
  if (process.env.AIUR_BROWSER_SCREENSHOTS) await page.locator('.aiur-shell__rail').screenshot({ path: test.info().outputPath('nav-meters.png') })
  const lines = await nav.locator('.ax-nl').evaluateAll(els => els.map(l => {
    const box = e => e.getBoundingClientRect(), bar = box(l.querySelector('.ax-bar')), np = l.querySelector('.ax-np')
    return { line: box(l).width, bar: bar.width, barBottom: bar.bottom, value: np.textContent, valueMid: (box(np).top + box(np).bottom) / 2 }
  }))
  expect(lines.length).toBeGreaterThan(3)
  for (const l of lines) {
    expect(l.bar).toBeGreaterThanOrEqual(l.line - 24)
    if (l.value) expect(l.valueMid).toBeGreaterThan(l.barBottom)
  }
  // An unread login stays visibly unknown rather than a zero-width "0% left" bar.
  expect(lines.map(l => l.value)).toContain('unknown')
  expect(lines.map(l => l.value)).not.toContain('0% left')
  for (const logo of ['openrouter', 'openai', 'netlify']) {
    const img = nav.locator(`img[src="/build-home/logos/${logo}-logo.svg"]`)
    await expect(img).toHaveCount(1)
    await expect.poll(() => img.evaluate(i => i.complete && i.naturalWidth)).toBeGreaterThan(0)
  }
})
