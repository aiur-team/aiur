import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { dashboardCredentials } from './support/layout-worker.mjs'
import { openFixture } from './support/browser-helpers.mjs'
import { exposeBuildHomeModules, buildHomeModulesReady } from './support/build-home-modules.mjs'
test.beforeEach(({ page }) => exposeBuildHomeModules(page))
const NOW = 1791408000000
const block = () => JSON.parse(readFileSync(new URL('../../test/fixtures/build_home/usage/partial.json', import.meta.url)))

// #8807: two read logins and one unread, as the server sends them.
function accounts() {
  const u = block(), claude = u.providers[0]
  const own = { reset_at: NOW + 3600000, seen: [NOW - 42000, NOW - 7200000, null], states: ['fresh', 'stale', 'unavailable'] }
  claude.accounts = ['default', 'second', 'unread']
  claude.session = { ...own, acc: [90, 70, null], win: '5h' }
  claude.weekly = { ...own, acc: [71, 12, null], win: '7d' }
  return u
}
async function open(page, width, height) {
  await page.setViewportSize({ width, height })
  await openFixture(page)
  await page.context().setHTTPCredentials(dashboardCredentials)
  await page.clock.install({ time: NOW - 1000 })
  await page.clock.pauseAt(NOW)
  await page.goto('/build-fixture/live')
  await buildHomeModulesReady(page)
  await expect(page.locator('#build-root')).toHaveAttribute('data-build-generation', /\d+/)
  await page.evaluate(({ now, data }) => {
    const usage = window.bh.usage, state = window.bh.state
    window.bh.clock.setNow(now)
    state.ctx.snap.usage = data; usage.renderUsage()
  }, { now: NOW, data: accounts() })
}
const captions = ['default · 5h · fresh · 42s ago', 'second · 5h · stale · 2h 00m ago', 'default · 7d · fresh · 42s ago',
  'second · 7d · stale · 2h 00m ago', 'unread · unavailable · age unknown']
const values = ['90% left', '70% left', '71% left', '12% left', 'unknown']

for (const [width, height] of [[1440, 900], [390, 844]]) test(`one bar per account with its own percent and age at ${width}x${height}`, async ({ page }) => {
  await open(page, width, height)
  const row = page.locator('.mdl .ax-r2')
  await expect(row.locator('.ax-worst')).toHaveText('worst 12% left')
  await expect(row.locator('.ax-acc')).toHaveText(captions)
  await expect(row.locator('.ax-pc')).toHaveText(values)
  for (const caption of await row.locator('.ax-acc').all()) await expect(caption).toBeVisible()
  // Only the login whose reading is old is dimmed.
  await expect(row.locator('.ax-ln.stale .ax-acc')).toHaveText([captions[1], captions[3]])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  if (width < 961) return
  const nav = page.locator('#bd-usage-nav [data-type="mdl"]')
  await expect(nav.locator('.ax-nhd')).toHaveText('Claude×3Claudeworst 12% left', { useInnerText: false })
  await expect(nav.locator('.ax-acc')).toHaveText(captions)
  await expect(nav.locator('.ax-np')).toHaveText(values)
})
