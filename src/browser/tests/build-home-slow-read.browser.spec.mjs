import { test, expect } from '@playwright/test'

// #8247: a first build read slower than its cap must not leave the page on "Daemon status unknown"
// or a terminal "timeline unavailable" while the daemon answers.
const NOW = 1791408000000
test.use({ timezoneId: 'America/Los_Angeles' })
test.beforeEach(async ({ page }) => {
  await page.route('**/slow-read-harness', route => route.fulfill({ contentType: 'text/html', body: '<link rel="stylesheet" href="/build-home/home.css"><main id="build-root"><div id="bd-offline"></div><div id="tk-backdrop"><div id="tk-modal"><header id="tk-head"></header><div id="tk-body"></div></div></div></main>' }))
  await page.goto('/slow-read-harness')
  await page.clock.install({ time: NOW - 1000 })
  await page.clock.pauseAt(NOW)
  await page.evaluate(async () => {
    const state = await import('/build-home/state.js')
    const hook = await import('/build-home/hook.js')
    state.resetState({})
    const root = document.querySelector('#build-root')
    for (const id of ['bd-usage', 'bd-fh', 'bd-tools-l', 'bd-filters', 'bd-tools', 'bd-vp', 'bd-sb', 'bd-tree', 'bd-status']) {
      const el = document.createElement('div'); el.id = id; root.append(el)
    }
    document.querySelector('#bd-sb').innerHTML = '<i></i>'
    window.pushes = []
    window.h = hook.createBuildHomeHook()
    Object.assign(h, { el: root, handleEvent: () => {}, pushEvent: event => new Promise(resolve => pushes.push({ event, resolve })) })
    window.ctx = state.ctx; window.fx = state.fx
  })
})
const hint = daemon => ({ daemon, now: NOW })

test('the footer follows refreshed daemon hints until the first snapshot lands', async ({ page }) => {
  await page.evaluate(hint => { h.el.dataset.daemon = JSON.stringify(hint); h.mounted() }, hint(null))
  await expect(page.locator('#bd-status .bd-daemon')).toHaveText('Daemon status unknown')
  // The LiveView re-renders data-daemon from the index's daemon tick; updated() must repaint the footer.
  await page.evaluate(hint => { h.el.dataset.daemon = JSON.stringify(hint); h.updated() },
    hint({ state: 'live', heartbeat_at: NOW - 5000, observed_at: NOW - 2000 }))
  await expect(page.locator('#bd-status .bd-daemon')).toHaveText('Daemon live · <1m ago')
  await expect(page.locator('#bd-status .bd-daemon')).not.toHaveClass(/off/)
  await page.evaluate(() => h.destroyed())
})

test('a timed-out first read stays loading and retries with backoff', async ({ page }) => {
  await page.evaluate(() => { h.mounted(); fx.renderLoading() })
  expect(await page.evaluate(() => pushes.length)).toBe(1)
  await page.evaluate(() => { pushes[0].resolve({ v: 1, kind: 'error', reason: 'timeout' }) })
  await expect(page.locator('.bd-loading')).toHaveText('Loading build timeline · slow, retrying…')
  await expect(page.locator('.bd-loading .bd-spin')).toHaveCount(1)
  await page.clock.runFor(2_099)
  expect(await page.evaluate(() => pushes.length)).toBe(1)
  await page.clock.runFor(1)
  expect(await page.evaluate(() => pushes.map(p => p.event))).toEqual(['build-resync', 'build-resync'])
  // A second timeout doubles the wait.
  await page.evaluate(() => { pushes[1].resolve({ v: 1, kind: 'error', reason: 'timeout' }) })
  await page.clock.runFor(4_199)
  expect(await page.evaluate(() => pushes.length)).toBe(2)
  await page.clock.runFor(1)
  expect(await page.evaluate(() => pushes.length)).toBe(3)
  await page.evaluate(() => h.destroyed())
})

test('a server-side snapshot timeout also retries instead of stopping', async ({ page }) => {
  await page.evaluate(() => { h.mounted(); fx.renderLoading(); pushes[0].resolve({ v: 1, kind: 'error', reason: 'throttled' }) })
  await page.clock.runFor(2_100)
  await page.evaluate(() => { pushes[1].resolve({ v: 1, kind: 'error', reason: 'busy' }) })
  await page.evaluate(() => { Object.assign(h.el.dataset, { buildState: 'unavailable', buildReason: 'timeout' }); h.updated() })
  await expect(page.locator('.bd-loading')).toHaveText('Loading build timeline · slow, retrying…')
  const before = await page.evaluate(() => pushes.length)
  await page.clock.runFor(8_400)
  expect(await page.evaluate(() => pushes.length)).toBe(before + 1)
  await page.evaluate(() => h.destroyed())
})
