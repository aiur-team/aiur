import { test, expect } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import AxeBuilder from '@axe-core/playwright'
import { expectSpanAuditClean } from './support/build-home-span-audit.mjs'
import { dashboardCredentials } from './support/layout-worker.mjs'
import { openFixture, assertNoDocumentOverflow, assertControlsRemainReachable } from './support/browser-helpers.mjs'
import { exposeBuildHomeModules, buildHomeModulesReady } from './support/build-home-modules.mjs'

test.beforeEach(async ({ page }) => {
  await exposeBuildHomeModules(page)
  await page.route(/\/build-home\/tools\.js$/, route => route.fulfill({
    path: fileURLToPath(new URL('../../priv/static/build-home/tools.js', import.meta.url)), contentType: 'text/javascript'
  }))
  await openFixture(page)
  await page.evaluate(async () => {
    const state = await import('/build-home/state.js')
    const { createBuildHomeHook } = await import('/build-home/hook.js')
    document.body.innerHTML = '<main id="build-root" class="bd-root">' + ['bd-usage', 'bd-offline', 'bd-fh', 'bd-tools-l', 'bd-filters', 'bd-tools', 'bd-vp', 'bd-sb', 'bd-tree', 'bd-status'].map(id => `<div id="${id}">${id === 'bd-sb' ? '<i></i>' : ''}</div>`).join('') + '<div id="tk-backdrop"><div id="tk-modal"><header id="tk-head"></header><div id="tk-body"></div></div></div></main>'
    window.events = {}; window.pushes = []; window.board = []; window.m = state
    window.hook = createBuildHomeHook()
    Object.assign(hook, { el: document.querySelector('#build-root'), handleEvent: (name, fn) => events[name] = fn,
      pushEvent: (name, params) => { pushes.push({ name, params }); return name === 'build-resync' ? new Promise(() => {}) : Promise.resolve() } })
    hook.mounted()
    for (const name of ['viewport', 'relayout', 'update', 'jumpNow']) state.fx[name] = (...args) => board.push([name, ...args])
  })
})
test('mounted loading toolbar reports unknown and early switch preserves unavailable board', async ({ page }) => {
  await expect(page.getByRole('tab')).toHaveCount(5)
  await expect(page.locator('.bd-daemon')).toHaveText('Daemon status unknown')
  await expect(page.locator('.bd-daemon')).toHaveClass('bd-daemon off')
  await page.evaluate(() => document.querySelector('#bd-vp').textContent = 'Build timeline unavailable')
  await page.getByRole('tab', { name: 'Gantt' }).click()
  await expect(page.locator('#bd-vp')).toHaveText('Build timeline unavailable')
  expect(await page.evaluate(() => ({ view: m.S.view, board, params: pushes.filter(p => p.name === 'build:url').map(p => p.params) }))).toEqual({ view: 'gantt', board: [], params: [{ view: 'gantt' }] })
  await expect(page.locator('.bd-leg')).toHaveText(['Cleared', 'Pending', 'Planned estimate'])
  await expect(page.locator('.bd-exl, #bd-ex, #build-root select')).toHaveCount(0)
})
test('selected view is inert and switches invoke board in order and omit list legend', async ({ page }) => {
  await page.evaluate(() => { m.S.loading = false; window.original = document.querySelector('.bd-seg') })
  await page.getByRole('tab', { name: 'Timeline' }).click()
  expect(await page.evaluate(() => ({ same: original === document.querySelector('.bd-seg'), count: pushes.filter(p => p.name === 'build:url').length }))).toEqual({ same: true, count: 0 })
  await page.getByRole('tab', { name: 'Gantt' }).click()
  expect(await page.evaluate(() => board)).toEqual([['viewport'], ['relayout'], ['jumpNow', true]])
  await page.getByRole('tab', { name: 'List', exact: true }).click()
  await expect(page.locator('.bd-key')).toHaveCount(0)
  await expect(page.locator('#bd-tools > *')).toHaveCount(1)
  await expect(page.locator('#bd-nowbtn')).toHaveText('Live')
})
test('manual keyboard wraps, activates and preserves focus through cached and rewritten controls', async ({ page }) => {
  const tab = name => page.getByRole('tab', { name, exact: true })
  await tab('Timeline').focus()
  await page.keyboard.press('ArrowLeft'); await expect(tab('Build order')).toBeFocused()
  await page.keyboard.press('Home'); await expect(tab('Timeline')).toBeFocused()
  await page.keyboard.press('End'); await expect(tab('Build order')).toBeFocused()
  expect(await page.evaluate(() => m.S.view)).toBe('graph')
  // Activate List rather than the document view: this page has no projection to read.
  await page.keyboard.press('Home'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter'); await expect(tab('List')).toBeFocused()
  await expect(tab('List')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Home'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight')
  await page.evaluate(() => { window.focused = document.activeElement; m.fx.renderTools() })
  expect(await page.evaluate(() => document.activeElement === focused)).toBe(true)
  await page.evaluate(() => { m.S.span = 7; m.fx.renderTools() })
  await expect(tab('Gantt')).toBeFocused()
  await page.keyboard.press('Space'); await expect(tab('Gantt')).toHaveAttribute('aria-selected', 'true')
})
test('daemon status follows snapshot and socket changes and escapes helper text', async ({ page }) => {
  for (const state of ['live', 'offline', 'stale', 'unknown']) {
    await page.evaluate(state => { m.ctx.snap = { daemon: { state } }; m.fx.renderTools() }, state)
    await expect(page.locator('.bd-daemon')).toHaveText(state === 'unknown' ? 'Daemon up · unread' : `Daemon ${state}`)
    expect(await page.locator('.bd-daemon').evaluate(el => el.classList.contains('off'))).toBe(!['live', 'unknown'].includes(state))
  }
  await page.evaluate(() => { m.ctx.snap = { daemon: { state: 'live' } }; m.fx.renderTools(); hook.disconnected() })
  await expect(page.locator('.bd-daemon')).toHaveText('Daemon unreachable')
  await page.evaluate(() => hook.reconnected())
  await expect(page.locator('.bd-daemon')).toHaveText('Daemon live')
  await page.evaluate(() => { m.fx.daemonView = () => ({ dotOff: true, dotText: '<img src=x>' }); m.fx.renderStatus() })
  await expect(page.locator('.bd-daemon')).toHaveText('<img src=x>')
  await expect(page.locator('.bd-daemon img')).toHaveCount(0)
})
test('a live daemon lights the logo dot instead of the footer label (#8771)', async ({ page }) => {
  await page.evaluate(() => document.body.insertAdjacentHTML('afterbegin', '<span id="ax-daemon-dot" hidden></span>'))
  const dot = page.locator('#ax-daemon-dot')
  await page.evaluate(() => { m.ctx.snap = { daemon: { state: 'live' } }; m.fx.renderTools() })
  await expect(dot).toHaveJSProperty('hidden', false)
  await expect(dot).toHaveAttribute('title', 'Daemon live')
  await expect(page.locator('#bd-status .bd-daemon')).toHaveCount(0)
  await page.evaluate(() => {
    m.ctx.snap = { daemon: { state: 'live' }, sources: { history: { state: 'stale', observed_at: null, reason: 'catch_up_held' } } }
    m.fx.renderTools()
  })
  await expect(page.locator('#bd-status .bd-daemon')).toHaveText('history held')
  await expect(page.locator('#bd-status .bd-daemon i')).toHaveCount(0)
  await page.evaluate(() => { m.ctx.snap = { daemon: { state: 'offline' } }; m.fx.renderTools() })
  await expect(dot).toHaveJSProperty('hidden', true)
  await expect(page.locator('#bd-status .bd-daemon.off')).toHaveText('Daemon offline')
  // An open socket with an unread snapshot is up but not live: no dot, footer label kept.
  await page.evaluate(() => { m.ctx.snap = { daemon: { state: 'unknown' } }; m.fx.renderTools() })
  await expect(dot).toHaveJSProperty('hidden', true)
  await expect(page.locator('#bd-status .bd-daemon')).toHaveText('Daemon up · unread')
})
test('a dropped socket puts the logo dot out and restores the unreachable label (#8771)', async ({ page }) => {
  await page.evaluate(() => document.body.insertAdjacentHTML('afterbegin', '<span id="ax-daemon-dot" hidden></span>'))
  const dot = page.locator('#ax-daemon-dot')
  await page.evaluate(() => { m.ctx.snap = { daemon: { state: 'live' } }; m.fx.renderTools() })
  await expect(dot).toHaveJSProperty('hidden', false)
  await page.evaluate(() => hook.disconnected())
  await expect(page.locator('#bd-status .bd-daemon.off')).toHaveText('Daemon unreachable')
  await expect(dot).toHaveJSProperty('hidden', true)
  await page.evaluate(() => hook.reconnected())
  await expect(dot).toHaveJSProperty('hidden', false)
  await expect(page.locator('#bd-status .bd-daemon')).toHaveCount(0)
})
test('loaded view activation keeps keyboard focus on its toolbar tab', async ({ page }) => {
  await page.evaluate(() => { m.S.loading = false })
  await page.getByRole('tab', { name: 'List', exact: true }).focus()
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => m.S.view)).toBe('list')
  await expect(page.getByRole('tab', { name: 'List', exact: true })).toBeFocused()
})

test('server URL change rebuilds viewport and jumps without URL echo', async ({ page }) => {
  for (const view of ['gantt', 'graph']) {
    await page.evaluate(view => { m.S.loading = false; board.length = 0; events['build:url']({ state: { view } }) }, view)
    expect(await page.evaluate(() => ({ board, count: pushes.filter(p => p.name === 'build:url').length }))).toEqual({ board: [['viewport'], ['relayout'], ['update'], ['jumpNow', true]], count: 0 })
  }
})
test('span HTML invalidates cache, list omits span controls, lifecycle releases listeners', async ({ page }) => {
  await page.evaluate(() => { window.wired = 0; window.span = '<button data-span="7">Week</button>'; m.fx.spanToolsHTML = () => span; m.fx.wireSpanTools = () => wired++; m.fx.renderTools(); m.fx.renderTools() })
  expect(await page.evaluate(() => wired)).toBe(1)
  await page.evaluate(() => { span = '<button data-span="7" disabled>Week</button>'; m.fx.renderTools() })
  await expect(page.locator('[data-span]')).toBeDisabled()
  expect(await page.evaluate(() => wired)).toBe(2)
  await page.getByRole('tab', { name: 'List', exact: true }).click()
  await expect(page.locator('[data-span]')).toHaveCount(0)
  await page.evaluate(() => { hook.destroyed(); pushes.length = 0 })
  await page.getByRole('tab', { name: 'Gantt' }).click()
  expect(await page.evaluate(() => pushes)).toEqual([])
  await page.evaluate(() => hook.mounted())
  await page.getByRole('tab', { name: 'Gantt' }).click()
  expect(await page.evaluate(() => pushes.filter(p => p.name === 'build:url').length)).toBe(1)
})
test('tabs and status have complete accessible roles in every view', async ({ page }) => {
  for (const name of ['Timeline', 'Gantt', 'List']) {
    await page.getByRole('tab', { name, exact: true }).click()
    expectSpanAuditClean(await new AxeBuilder({ page }).include('#bd-tools-l').include('#bd-tools').include('#bd-status').analyze())
  }
})

test('phone footer shows the whole held note and keeps the status dot', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.context().setHTTPCredentials(dashboardCredentials)
  await page.goto('/build-fixture/live')
  await buildHomeModulesReady(page)
  await expect(page.locator('#build-root')).toHaveAttribute('data-build-generation', /\d+/)
  // Longest production source name and two-digit ages: the widest label the footer can get (#4770).
  await page.evaluate(() => {
    const { ctx, fx } = window.bh.state; const { nowMs } = window.bh.clock
    ctx.snap = { ...ctx.snap, daemon: { state: 'unknown', heartbeat_at: nowMs() - 59 * 60_000 },
      sources: { ...ctx.snap.sources, open_tickets: { state: 'stale', observed_at: nowMs() - 47 * 3_600_000, reason: 'catch_up_held' } } }
    fx.renderStatus()
  })
  const footer = page.locator('.bd-daemon')
  await expect(footer).toHaveText('Daemon up · unread, last good 59m · open_tickets held 47h')
  await expect(footer).toHaveAttribute('title', /open_tickets held by GitHub, read 47 h ago/)
  expect(await footer.evaluate(el => ({ fits: el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth,
    dot: el.querySelector('i').getBoundingClientRect().width }))).toEqual({ fits: true, dot: 7 })
})

test('live navigation away from Build puts the logo dot out (#8771)', async ({ page }) => {
  await page.context().setHTTPCredentials(dashboardCredentials)
  await page.goto('/build-fixture/live')
  await buildHomeModulesReady(page)
  await expect(page.locator('#build-root')).toHaveAttribute('data-build-generation', /\d+/)
  await page.evaluate(() => {
    const { ctx, fx } = window.bh.state
    ctx.snap = { ...ctx.snap, daemon: { state: 'live' } }; fx.renderStatus()
  })
  await expect(page.locator('#ax-daemon-dot')).toBeVisible()
  await page.evaluate(() => { window.sameDocument = true })
  await page.locator('.sidenav-nav a[href="/analytics"]').first().click()
  await expect(page).toHaveURL(/\/analytics$/)
  await expect(page.locator('#build-root')).toHaveCount(0)
  // Same document: a live navigation. Regression guard: the join patch re-renders the dot hidden today, and this
  // fails if `JS.ignore_attributes` ever starts carrying the Build page's `hidden=false` across the patch.
  expect(await page.evaluate(() => window.sameDocument)).toBe(true)
  await expect(page.locator('#ax-daemon-dot')).toBeHidden()
})

// Moved from the removed toolbar design-parity spec (#6061).
async function expectSpanTargets(page) {
  const sizes = await page.locator('[data-span], [data-z]').evaluateAll(nodes => nodes.map(el => { const r = el.getBoundingClientRect(); return [r.width, r.height] }))
  expect(sizes.length).toBeGreaterThan(0)
  for (const [w, h] of sizes) { expect(w).toBeGreaterThanOrEqual(30); expect(h).toBeGreaterThanOrEqual(28) }
}
test('toolbar wraps the filters below 1181px and reduced motion stops the live pulse', async ({ page }) => {
  await page.context().setHTTPCredentials(dashboardCredentials)
  await page.goto('/build-fixture/live')
  await buildHomeModulesReady(page)
  await expect(page.locator('#build-root')).toHaveAttribute('data-build-generation', /\d+/)
  await expect(page.locator('#bd-tools-l .bd-seg.vw')).toHaveCount(1)
  await expectSpanTargets(page)
  for (const width of [1181, 1180, 721, 720]) {
    await page.setViewportSize({ width, height: 900 })
    const boxes = await page.evaluate(() => ['bd-filters', 'bd-tools-l', 'bd-tools'].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, width: r.width } }))
    if (width > 1180) { expect(boxes[0].top).toBeGreaterThanOrEqual(boxes[1].top); expect(boxes[0].top).toBeLessThanOrEqual(boxes[1].bottom) }
    else { expect(boxes[0].top).toBeGreaterThanOrEqual(boxes[1].bottom); expect(boxes[0].width).toBeGreaterThan(boxes[1].width) }
  }
  await expect(page.locator('.bd-live i')).toHaveCSS('animation-name', 'bdPulse')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.bd-live i')).toHaveCSS('animation-name', 'none')
  expect(parseFloat(await page.locator('.bd-live').evaluate(el => getComputedStyle(el).transitionDuration))).toBeLessThanOrEqual(0.00001)
})

test('phone toolbar switches view by tap without page overflow', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, httpCredentials: dashboardCredentials, viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
  try {
    const page = await context.newPage()
    await page.goto('/build-fixture/live')
    await expect(page.locator('#build-root')).toHaveAttribute('data-build-generation', /\d+/)
    await page.tap('[data-v="gantt"]')
    await expect(page.locator('[data-v="gantt"]')).toHaveAttribute('aria-selected', 'true')
    await assertNoDocumentOverflow(page)
    await assertControlsRemainReachable(page)
    await page.tap('[data-v="graph"]')
    await expectSpanTargets(page)
  } finally { await context.close() }
})

test('real LiveView URL history and server diff retain selected view and focused tab', async ({ page }) => {
  await openFixture(page)
  await page.context().setHTTPCredentials(dashboardCredentials)
  await page.goto('/build-fixture/live')
  await buildHomeModulesReady(page)
  await expect(page.locator('#build-root')).toHaveAttribute('data-build-generation', /\d+/)
  await page.evaluate(() => {
    const { ctx } = window.bh.state; const push = ctx.push
    window.urlCalls = 0; ctx.push = (name, params) => { if (name === 'build:url') urlCalls++; return push(name, params) }
  })
  await page.getByRole('tab', { name: 'Gantt' }).click()
  await expect(page).toHaveURL(/\?view=gantt$/)
  // Toolbar URL writes deliberately replace the current entry (BuildLive.patch_url).
  await page.getByRole('tab', { name: 'Timeline' }).click()
  await expect(page).toHaveURL(/\/build$/)
  await page.evaluate(() => {
    const link = document.createElement('a'); link.href = '/build?view=gantt'; link.textContent = 'History Gantt'
    link.setAttribute('data-phx-link', 'patch'); link.setAttribute('data-phx-link-state', 'push'); document.body.prepend(link)
  })
  await page.getByRole('link', { name: 'History Gantt' }).click()
  await expect(page.getByRole('tab', { name: 'Gantt' })).toHaveAttribute('aria-selected', 'true')
  await page.goBack()
  await expect(page.getByRole('tab', { name: 'Timeline' })).toHaveAttribute('aria-selected', 'true')
  expect(await page.evaluate(() => urlCalls)).toBe(2)
  await page.getByRole('tab', { name: 'Timeline' }).focus()
  await page.keyboard.press('ArrowRight')
  const generation = await page.locator('#build-root').getAttribute('data-build-generation')
  await page.evaluate(() => window.savedFocus = document.activeElement)
  await page.request.get('/build-control/diff')
  await expect(page.locator('#build-root')).not.toHaveAttribute('data-build-generation', generation)
  expect(await page.evaluate(() => document.activeElement === savedFocus)).toBe(true)
  // The fixture's HTTP diff has an empty set; exercise the chrome redraw path too.
  await page.evaluate(() => {
    const { ctx } = window.bh.state
    const { receive } = window.bh.hook
    receive({ v: 1, kind: 'diff', epoch: ctx.proto.epoch, generation: ctx.proto.generation + 1,
      now: ctx.snap.now, set: { daemon: ctx.snap.daemon }, upsert: [], remove: [] })
  })
  expect(await page.evaluate(() => document.activeElement === savedFocus)).toBe(true)
})

test('default daemon helper remains unknown before offline module registration', async ({ browser }) => {
  const page = await browser.newPage({ baseURL: test.info().project.use.baseURL })
  try {
    await openFixture(page)
    await page.route('**/tools-default', route => route.fulfill({ contentType: 'text/html', body: '<main id="build-root"><div id="bd-status"></div></main>' }))
    await page.goto('/tools-default')
    // Imports only state and tools on purpose: window.bh would also register offline.js.
    await page.evaluate(async () => {
      const { ctx, resetState } = await import('/build-home/state.js')
      const { renderStatus } = await import('/build-home/tools.js')
      resetState(); ctx.root = document.querySelector('#build-root'); renderStatus()
    })
    await expect(page.locator('.bd-daemon')).toHaveText('Daemon status unknown')
    await expect(page.locator('.bd-daemon')).toHaveClass('bd-daemon off')
  } finally { await page.close() }
})

// Kanban is opt-in (view=kanban); its own toolbar picks columns and card size.
test('kanban toolbar shows To do and In progress by default and keeps one column', async ({ page }) => {
  await expect(page.getByRole('tab', { name: 'Timeline' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: 'Kanban' }).click()
  await expect(page.getByRole('tab', { name: 'Kanban' })).toHaveAttribute('aria-selected', 'true')
  const col = name => page.locator('[data-kcol]', { hasText: name })
  await expect(page.locator('[data-kcol][aria-pressed="true"]')).toHaveText(['To do', 'In progress'])
  await expect(page.locator('[data-span]')).toHaveCount(0)
  await page.evaluate(() => { m.S.loading = false; window.drawn = 0; m.fx.renderKanban = () => drawn++ })
  await col('Done').click()
  await expect(col('Done')).toHaveAttribute('aria-pressed', 'true')
  await col('Done').click(); await col('To do').click(); await col('In progress').click()
  await expect(col('In progress')).toHaveAttribute('aria-pressed', 'true')
  expect(await page.evaluate(() => ({ cols: m.S.kCols, drawn }))).toEqual({ cols: { nq: false, plan: false, now: true, hist: false }, drawn: 3 })
  await page.locator('[data-ksize="full"]').click()
  await expect(page.locator('[data-ksize="full"]')).toHaveAttribute('aria-pressed', 'true')
  expect(await page.evaluate(() => m.S.kSize)).toBe('full')
})
