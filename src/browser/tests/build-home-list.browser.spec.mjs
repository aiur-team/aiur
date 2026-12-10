import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { dashboardCredentials } from './support/layout-worker.mjs'

// list-edges.json: generated from live by slicing now[:3], hist[-5:], clearing deps,
// setting nullable/closure/skew/XSS cases and unavailable queue/open_tickets sources.
test.use({ httpCredentials: dashboardCredentials, timezoneId: 'America/Los_Angeles', viewport: { width: 1440, height: 900 } })
let errors
let liveViewConsoleEvents
let b4ConsoleStart
let b4CdpErrors
async function open(page, dataset = 'live') {
  await page.goto('/build-fixture/' + dataset + '?view=list&list=tickets')
  await expect(page.locator('.bd-list')).toHaveCount(1)
}
test.beforeEach(async ({ page }) => {
  errors = []; liveViewConsoleEvents = []; b4ConsoleStart = 0; b4CdpErrors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    const text = message.text()
    if (/LiveView|LiveSocket|consecutive reloads|reloadWithJitter/i.test(text)) {
      liveViewConsoleEvents.push({ type: 'console', text })
    }
  })
  await open(page)
})
test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.title.startsWith('B4 ') && testInfo.status !== testInfo.expectedStatus) {
    const browserEvents = await page.evaluate(() => ({
      liveViewEvents: window.__aiurB4Lifecycle || null,
      release: window.__aiurB4Release || null,
      mainViewAtFailure: {
        destroyed: window.liveSocket?.main?.isDestroyed?.(),
        joinCount: window.liveSocket?.main?.joinCount,
        joinAttempts: window.liveSocket?.main?.joinAttempts
      }
    }))
      .catch(error => ({ unavailable: error.message }))
    await testInfo.attach('b4-lifecycle-diagnostics', {
      body: JSON.stringify({
        browserEvents,
        cdpErrors: b4CdpErrors,
        liveViewConsoleEvents: liveViewConsoleEvents.slice(b4ConsoleStart)
      }, null, 2),
      contentType: 'application/json'
    })
  }
  await page.request.get('/build-control/earlier')
  expect(errors).toEqual([])
})
const rows = page => page.locator('.lr[data-id]')

test('B1 list registration renders sections and counts in design order', async ({ page }) => {
  expect(await page.locator('.lh b').allTextContents()).toEqual(['Live', 'Planned', 'Not queued', 'History'])
  const result = await page.evaluate(async () => {
    const { ctx } = await import('/build-home/state.js')
    return { layout: ctx.L, content: ctx.content, expected: Object.fromEntries(['now', 'plan', 'nq', 'hist'].map(sec => [sec, ctx.D[sec].length])),
      hist: ctx.D.hist.filter(t => t.end >= 0).sort((a, b) => b.end - a.end).map(t => t.id) }
  })
  expect(result.layout).toBeNull(); expect(result.content).toBeNull()
  for (const sec of ['now', 'plan', 'nq', 'hist']) await expect(page.locator('.lr.' + sec)).toHaveCount(result.expected[sec])
  expect(await page.locator('.lr.hist').evaluateAll(els => els.map(el => el.dataset.id))).toEqual(result.hist)
})
test('List shows selection is keyboard accessible, persisted, and scoped to List view', async ({ page }) => {
  const tabs = page.getByRole('tablist', { name: 'List shows' })
  await expect(tabs).toBeVisible()
  await expect(tabs.getByRole('tab', { name: 'Tickets' })).toHaveAttribute('aria-selected', 'true')
  await tabs.getByRole('tab', { name: 'Tickets' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(tabs.getByRole('tab', { name: 'Features' })).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  // Priority is the default list, so the link omits it.
  await expect(page).not.toHaveURL(/list=/)
  await expect(tabs.getByRole('tab', { name: 'Priority' })).toHaveAttribute('aria-selected', 'true')
  await tabs.getByRole('tab', { name: 'Priority' }).focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/list=lanes/)
  await expect(page.locator('.epic-list')).toHaveCount(1)
  expect(await page.locator('.ep-row').evaluateAll(rows => rows.map(row => row.dataset.lane))).toEqual(['bugs', 'infra', 'docs', 'design'])
  await expect(tabs.getByRole('tab', { name: 'Lanes' })).toHaveAttribute('aria-selected', 'true')
  await page.reload()
  const restored = page.getByRole('tablist', { name: 'List shows' })
  await expect(restored.getByRole('tab', { name: 'Lanes' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: 'Timeline' }).click()
  await expect(page.getByRole('tablist', { name: 'List shows' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'List' }).click()
  await expect(page.getByRole('tablist', { name: 'List shows' }).getByRole('tab', { name: 'Lanes' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: 'Tickets' }).click()
  await expect(page).toHaveURL(/list=tickets/)
  await expect(page.locator('.bd-list')).toHaveCount(1)
})
test('Lanes sort unknown last, expose overlap and unmatched count, and filter on Enter', async ({ page }) => {
  await page.getByRole('tab', { name: 'Lanes' }).click()
  await page.evaluate(async () => {
    const { ctx, fx } = await import('/build-home/state.js')
    for (const key of ['design', 'docs']) Object.assign(ctx.snap.lane_progress[key], { closed: 1, open: 0, total: 1 })
    fx.renderList()
  })
  expect(await page.locator('.ep-row').evaluateAll(rows => rows.map(row => row.dataset.lane))).toEqual(['bugs', 'infra', 'design', 'docs'])
  await page.evaluate(async () => {
    const { ctx, fx } = await import('/build-home/state.js')
    ctx.snap.lane_progress.design = { ...ctx.snap.lane_progress.design, closed: null, open: null, total: null, reason: 'history incomplete' }
    fx.renderList()
  })
  expect(await page.locator('.ep-row').evaluateAll(rows => rows.map(row => row.dataset.lane))).toEqual(['bugs', 'infra', 'docs', 'design'])
  await expect(page.locator('.ep-row[data-lane="design"] .ep-count')).toContainText('—')
  await expect(page.locator('.ep-row[data-lane="design"] .ep-count')).toContainText('history incomplete')
  await expect(page.locator('.epic-list .lr-cap')).toContainText('A ticket can count under more than one lane')
  await expect(page.locator('.epic-list .lr-cap')).toContainText('3 tickets match no lane')
  await page.locator('.ep-row[data-lane="infra"]').focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/list=tickets.*lane=infra/)
  await expect(page.getByRole('tab', { name: 'Tickets' })).toHaveAttribute('aria-selected', 'true')
})
test('Lanes tab renders one row per configured lane with its count', async ({ page }) => {
  await page.getByRole('tab', { name: 'Lanes' }).click()
  const configured = await page.evaluate(async () => {
    const { ctx } = await import('/build-home/state.js')
    return Object.entries(ctx.D.lanes).filter(([key, lane]) => key !== 'unsorted' && !lane.feature).map(([key, lane]) => [key, lane.label])
  })
  expect(configured.length).toBeGreaterThan(0)
  const rows = await page.locator('.ep-row').evaluateAll(nodes => nodes.map(node => [node.dataset.lane, node.querySelector('.ep-name b').textContent, node.querySelector('.ep-count').textContent]))
  expect(rows.map(row => row.slice(0, 2))).toHaveLength(configured.length)
  expect(rows.map(row => row[0]).sort()).toEqual(configured.map(([key]) => key).sort())
  expect(rows.map(row => row[1]).sort()).toEqual(configured.map(([, label]) => label).sort())
  expect(rows.every(row => row[2].length > 0)).toBe(true)
})
test('Lane naming leaves no Epic in the tab bar or the lane column guide', async ({ page }) => {
  const tabs = page.getByRole('tablist', { name: 'List shows' })
  expect((await tabs.innerText()).replace(/\s+/g, ' ').trim()).toBe('Tickets Features Lanes Priority')
  expect(await tabs.innerText()).not.toMatch(/epic/i)
  // The lane column guide only renders in the board views, so switch to Timeline.
  await page.getByRole('tab', { name: 'Timeline' }).click()
  await expect(page.locator('#bd-lanes .bd-lane-g')).toHaveText('Order')
  const guide = await page.evaluate(async () => {
    const { S } = await import('/build-home/state.js')
    const cols = await import('/build-home/columns.js')
    S.flow = true; cols.applyCols(cols.visibleCols(), true)
    return document.querySelector('#bd-lanes .bd-lane-g').textContent
  })
  expect(guide).toBe('Colour = lane')
})
test('Lanes phone rows fit and pass axe', async ({ page }) => {
  await page.getByRole('tab', { name: 'Lanes' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  const widths = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: innerWidth }))
  expect(widths.page).toBeLessThanOrEqual(widths.viewport)
  // The Done column collapses; name, bar and remaining stay on one row inside it.
  const placement = await page.locator('.ep-row').first().evaluate(row => {
    const box = el => el.getBoundingClientRect(), r = box(row)
    return { done: getComputedStyle(row.querySelector('.ep-count')).display, inside: ['.ep-name', '.ep-meter', '.ep-left'].every(s => { const b = box(row.querySelector(s)); return b.left >= r.left && b.right <= r.right + 0.5 && b.top >= r.top && b.bottom <= r.bottom + 0.5 }) }
  })
  expect(placement).toEqual({ done: 'none', inside: true })
  const results = await new AxeBuilder({ page }).analyze()
  expect(results.violations).toEqual([])
})
// Each tab is read from the live DOM: the card, its frame, its header row and the first data row.
async function listCard(page, list) {
  await page.getByRole('tab', { name: list }).click()
  if (list === 'Features') {
    await page.evaluate(async () => {
      const { ctx, fx } = await import('/build-home/state.js')
      ctx.D.feature_progress = { ...ctx.D.feature_progress, bars: [{ key: 'pag', label: 'Pagination', merged: 3, total: 4 }, { key: 'x', label: 'X', merged: 2, total: 2 }] }
      fx.renderList()
    })
  }
  return page.evaluate(() => {
    const vp = document.querySelector('#bd-vp'), card = vp.firstElementChild, rows = [...card.querySelectorAll(':scope > .lr:not(.lr-h)')]
    const style = el => getComputedStyle(el), frame = style(vp.parentElement)
    return {
      card: [card.classList[0], card.getAttribute('role')],
      viewport: [style(vp).backgroundImage, style(vp).boxShadow],
      frame: [frame.backgroundImage, frame.borderRadius, frame.padding],
      cardBackground: style(card).backgroundImage,
      header: card.querySelector(':scope > .lr.lr-h')?.querySelectorAll('[role="columnheader"]').length ?? 0,
      // Live ticket rows keep their state tint; no row may carry the dotted or checkered pattern.
      rowBackgrounds: [...new Set(rows.filter(row => !row.classList.contains('now')).map(row => style(row).backgroundImage))],
      patterned: rows.some(row => /radial-gradient|repeating/.test(style(row).backgroundImage)),
      rowHeight: rows[0].getBoundingClientRect().height,
      divider: [style(rows[0]).borderBottomStyle, style(rows[0]).borderBottomWidth],
      barRadii: [...card.querySelectorAll('.fp-bar, .fp-bar i')].map(el => parseFloat(style(el).borderTopLeftRadius)),
      overflow: document.documentElement.scrollWidth - innerWidth
    }
  })
}
for (const theme of ['dark', 'light']) test(`Tickets, Features and Lanes share one plain table card in ${theme} theme`, async ({ page }) => {
  await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
  const tickets = await listCard(page, 'Tickets')
  for (const list of ['Features', 'Lanes']) {
    const tab = await listCard(page, list)
    expect(tab.card).toEqual(['bd-list', 'table'])
    expect(tab.viewport).toEqual(['none', 'none'])
    expect(tab.frame).toEqual(tickets.frame)
    expect(tab.cardBackground).toBe('none')
    expect(tab.header).toBe(4)
    expect(tab.rowBackgrounds).toEqual(['none'])
    expect(tab.patterned).toBe(false)
    expect(Math.abs(tab.rowHeight - tickets.rowHeight)).toBeLessThanOrEqual(1)
    expect(tab.divider).toEqual(tickets.divider)
    expect(tab.barRadii.length).toBeGreaterThan(0)
    expect(tab.barRadii.every(radius => radius > 0)).toBe(true)
  }
  expect(tickets.card).toEqual(['bd-list', 'table'])
  expect(tickets.viewport).toEqual(['none', 'none'])
  expect(tickets.patterned).toBe(false)
  await page.setViewportSize({ width: 390, height: 844 })
  for (const list of ['Tickets', 'Features', 'Lanes']) {
    const tab = await listCard(page, list)
    expect(tab.overflow).toBeLessThanOrEqual(0)
    expect(tab.viewport).toEqual(['none', 'none'])
  }
  expect((await new AxeBuilder({ page }).include('#bd-vp').analyze()).violations).toEqual([])
  await page.screenshot({ path: test.info().outputPath(`list-lanes-390-${theme}.png`) })
})
test('Lanes with no configured rows show the configuration empty state', async ({ page }) => {
  await page.getByRole('tab', { name: 'Lanes' }).click()
  await page.evaluate(async () => {
    const { ctx, fx } = await import('/build-home/state.js')
    ctx.D.lanes = { unsorted: ctx.D.lanes.unsorted }
    fx.renderList()
  })
  await expect(page.locator('.ep-row')).toHaveCount(0)
  await expect(page.locator('.bd-ep-empty')).toContainText('build_order.lanes')
  await expect(page.locator('.bd-ep-empty a')).toHaveAttribute('href', /configuration-build-order#lanes/)
})
test('Lanes with no matching tickets show the configuration empty state', async ({ page }) => {
  await page.getByRole('tab', { name: 'Lanes' }).click()
  await page.evaluate(async () => {
    const { ctx, fx } = await import('/build-home/state.js')
    for (const value of Object.values(ctx.snap.lane_progress)) Object.assign(value, { closed: 0, open: 0, total: 0, reason: null })
    fx.renderList()
  })
  await expect(page.locator('.ep-row')).toHaveCount(0)
  await expect(page.locator('.bd-ep-empty')).toContainText('No lanes configured')
})
test('List shows label stays beside options on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const label = page.locator('.bd-list-label')
  const options = page.locator('.bd-list-shows')
  await expect(label).toBeVisible()
  await expect(options).toBeVisible()
  const layout = await page.evaluate(() => {
    const labelRect = document.querySelector('.bd-list-label').getBoundingClientRect()
    const optionsRect = document.querySelector('.bd-list-shows').getBoundingClientRect()
    return { labelBottom: labelRect.bottom, optionsTop: optionsRect.top, viewportWidth: innerWidth, pageWidth: document.documentElement.scrollWidth }
  })
  expect(layout.labelBottom).toBeGreaterThan(layout.optionsTop)
  expect(layout.pageWidth).toBeLessThanOrEqual(layout.viewportWidth)
})
test('B2 delegated Enter opens once across renders and remounts', async ({ page }) => {
  for (let mount = 0; mount < 2; mount++) {
    if (mount) {
      await page.evaluate(() => window.liveSocket.main.pushLinkPatch(new Event('click'), '/commands', null))
      await expect(page.locator('#build-root')).toHaveCount(0)
      await page.evaluate(() => window.liveSocket.main.pushLinkPatch(new Event('click'), '/build?view=list&list=tickets', null))
      await expect(page.locator('.bd-list')).toHaveCount(1)
      expect(await page.evaluate(() => window.listSentinel)).toBe(true)
    } else await page.evaluate(() => { window.listSentinel = true })
    await page.evaluate(async () => {
      const { fx } = await import('/build-home/state.js'); window.opened = []; fx.openModal = t => opened.push(t.id)
      fx.relayout(); fx.relayout()
    })
    await rows(page).first().focus(); await page.keyboard.press('Enter')
    expect(await page.evaluate(() => opened)).toEqual([await rows(page).first().getAttribute('data-id')])
    await expect(rows(page).first()).toHaveCSS('outline-width', '2px')
    await rows(page).first().click()
    expect(await page.evaluate(() => opened.length)).toBe(2)
  }
})
test('Enter opens the real ticket modal and Escape restores the list row', async ({ page }) => {
  const row = rows(page).first(), id = await row.getAttribute('data-id')
  const title = await row.locator('.c-tt').textContent()
  await page.evaluate(async () => {
    const { ctx } = await import('/build-home/state.js'), push = ctx.push
    window.keyboardOpens = []
    ctx.push = (event, params) => {
      if (event === 'open-ticket') window.keyboardOpens.push(params)
      return push(event, params)
    }
  })
  await row.focus(); await page.keyboard.press('Enter')
  await expect(page.locator('#tk-backdrop')).toHaveClass(/\bshow\b/)
  await expect(page.locator('#bm-title')).toContainText(title)
  await expect(page.locator('#bm-title')).toBeFocused()
  await expect(page).toHaveURL(new RegExp('ticket=' + id))
  expect(await page.evaluate(() => window.keyboardOpens)).toEqual([{ id, loaded: true, lifecycle: true }])
  await page.keyboard.press('Escape')
  await expect(page.locator('#tk-backdrop')).not.toHaveClass(/\bshow\b/)
  await expect(page).not.toHaveURL(/ticket=/)
  await expect(row).toBeFocused()
})
test('B3 real live diff preserves focus and position; removal and empty filters move focus safely', async ({ page }) => {
  const row = rows(page).nth(4), id = await row.getAttribute('data-id')
  await row.focus(); const before = await row.boundingBox()
  const target = await rows(page).nth(1).getAttribute('data-id')
  await page.request.get('/build-control/diff?op=title&id=' + target)
  await expect(rows(page).nth(1)).toContainText('updated')
  await expect(page.locator('.lr[data-id="' + id + '"]')).toBeFocused()
  expect(Math.abs((await row.boundingBox()).y - before.y)).toBeLessThanOrEqual(1)
  const fallback = await page.evaluate(async id => {
    const { ctx, fx } = await import('/build-home/state.js')
    const all = [...ctx.vp.querySelectorAll('.lr[data-id]')], index = all.findIndex(el => el.dataset.id === id), next = all[index + 1].dataset.id
    ctx.D.now = ctx.D.now.filter(t => t.id !== id); ctx.D.plan = ctx.D.plan.filter(t => t.id !== id); ctx.D.nq = ctx.D.nq.filter(t => t.id !== id); ctx.D.hist = ctx.D.hist.filter(t => t.id !== id)
    fx.relayout(); return { next, focused: document.activeElement.dataset.id }
  }, id)
  expect(fallback.focused).toBe(fallback.next)
  await page.evaluate(async () => { const { S, fx } = await import('/build-home/state.js'); S.f.lane = ['none']; fx.relayout() })
  await expect(page.locator('.bd-list')).toBeFocused()
})
test('B4 server paging disables duplicate clicks and permits an explicit retry', async ({ page }) => {
  await page.evaluate(() => {
    const mainView = () => {
      const main = window.liveSocket?.main
      return {
        joinCount: main?.joinCount,
        joinAttempts: main?.joinAttempts,
        destroyed: main?.isDestroyed?.()
      }
    }
    const record = (type, detail = {}) => {
      const event = { type, ...mainView(), release: window.__aiurB4Release || null, ...detail }
      window.__aiurB4Lifecycle.push(event)
      console.info(`AIUR_B4_DIAG ${JSON.stringify(event)}`)
    }
    window.__aiurB4Record = record
    const liveSocket = window.liveSocket
    const previousLogger = liveSocket?.viewLogger
    window.__aiurB4Lifecycle = []
    record('initial')
    if (liveSocket) liveSocket.viewLogger = (view, kind, message, obj) => {
      if (kind === 'join' || kind === 'error') record('liveview-log', { kind, message, detail: obj, viewId: view?.id })
      previousLogger?.(view, kind, message, obj)
    }
    window.liveSocket?.getSocket()?.onClose(event => record('socket-close', {
      code: event?.code,
      reason: event?.reason,
      wasClean: event?.wasClean
    }))
  })
  b4ConsoleStart = liveViewConsoleEvents.length
  await page.request.get('/build-control/earlier?fail=1')
  const more = page.locator('#lr-more')
  await more.click()
  await expect(page.locator('#build-root')).toHaveAttribute('data-bd-paging', 'error')
  await expect(page.locator('.lh[data-sec=hist] em')).toContainText('earlier days could not load')
  await page.request.get('/build-control/earlier')
  const count = await page.locator('.lr.hist').count()
  await more.focus()
  const scroll = await page.locator('#bd-vp').evaluate(vp => vp.scrollTop)
  await page.evaluate(async () => {
    const { ctx } = await import('/build-home/state.js'); const push = ctx.push; window.calls = 0
    ctx.push = (event, params) => {
      if (event !== 'load-earlier') return push(event, params)
      calls++
      window.__aiurB4Release = {
        state: 'held',
        viewAtHold: {
          destroyed: window.liveSocket?.main?.isDestroyed?.(),
          joinCount: window.liveSocket?.main?.joinCount
        }
      }
      return new Promise((resolve, reject) => {
        window.releasePage = () => {
          const release = window.__aiurB4Release
          release.state = 'sent'
          release.viewAtSend = {
            destroyed: window.liveSocket?.main?.isDestroyed?.(),
            joinCount: window.liveSocket?.main?.joinCount
          }
          window.__aiurB4Record('push-sent')
          const pending = push(event, params)
          return pending.then(reply => {
            release.state = 'resolved'
            window.__aiurB4Record('push-resolved')
            resolve(reply)
          }, error => {
            release.state = 'rejected'
            release.error = String(error)
            window.__aiurB4Record('push-rejected')
            reject(error)
            throw error
          })
        }
      })
    }
    const b = document.querySelector('#lr-more'); b.click(); b.click()
  })
  await expect(more).toBeDisabled(); await expect(more).toHaveAttribute('aria-busy', 'true')
  await page.evaluate(async () => { const { fx } = await import('/build-home/state.js'); fx.renderList() })
  await expect(more).toBeDisabled(); await expect(more).toHaveAttribute('aria-busy', 'true')
  const cdp = await page.context().newCDPSession(page)
  try {
    const evaluation = await cdp.send('Runtime.evaluate', {
      expression: 'window.releasePage()',
      awaitPromise: true,
      returnByValue: true
    })
    if (evaluation.exceptionDetails) {
      b4CdpErrors.push({
        kind: 'javascript-exception',
        method: 'Runtime.evaluate',
        expression: 'window.releasePage()',
        exceptionDetails: evaluation.exceptionDetails
      })
      throw new Error(evaluation.exceptionDetails.exception?.description || evaluation.exceptionDetails.text)
    }
  } catch (error) {
    if (!b4CdpErrors.length) {
      b4CdpErrors.push({
        kind: 'protocol-error',
        method: 'Runtime.evaluate',
        expression: 'window.releasePage()',
        error: { name: error.name, message: error.message, code: error.code, data: error.data }
      })
    }
    throw error
  } finally {
    await cdp.detach().catch(error => {
      b4CdpErrors.push({ kind: 'session-detach-error', error: error.message })
    })
  }
  expect(await page.evaluate(() => window.__aiurB4Release.state)).toBe('resolved')
  await expect(page.locator('#build-root')).toHaveAttribute('data-bd-paging', 'idle')
  await expect(more).toBeEnabled()
  await expect(more).toBeFocused()
  expect(await page.locator('#bd-vp').evaluate(vp => vp.scrollTop)).toBeCloseTo(scroll, 0)
  expect(await page.evaluate(() => calls)).toBe(1)
  expect(await page.locator('.lr.hist').count()).toBeGreaterThan(count)
})
test('B5 unavailable sections name cause and age; healthy empty queue stays hidden', async ({ page }) => {
  await open(page, 'list-edges')
  await expect(page.locator('.lh[data-sec=plan] em')).toHaveText('unavailable · timed out · read 6 min ago (14:14)')
  await expect(page.locator('.lh[data-sec=nq]')).toHaveAttribute('data-st', 'unavailable')
  await expect(page.locator('.lh[data-sec=hist] em')).toContainText('stale, read 6 min ago (14:14)')
  const emptyQueue = await page.evaluate(async () => {
    const { ctx, fx } = await import('/build-home/state.js')
    ctx.snap.sections.plan = []
    ctx.snap.sources.queue = { state: 'ok', observed_at: Date.now(), reason: null }
    ctx.D.plan = []
    ctx.D.sources = ctx.snap.sources
    fx.renderList()
    return { state: ctx.snap.sources.queue.state, plan: ctx.D.plan.length, rows: document.querySelectorAll('.lr[data-sec=plan]').length,
      header: document.querySelector('.lh[data-sec=plan]')?.outerHTML }
  })
  expect(emptyQueue).toMatchObject({ state: 'ok', plan: 0, rows: 0 })
  expect(emptyQueue.header).toBeUndefined()
})
test('B6 table accessibility and forced-colour focus; B7 hostile title stays text', async ({ page }) => {
  for (const dataset of ['live', 'list-edges']) {
    await open(page, dataset)
    const a11y = await new AxeBuilder({ page }).include('#bd-vp').analyze()
    expect(a11y.violations).toEqual([])
  }
  expect(await page.evaluate(() => window.__xss)).toBeUndefined()
  await expect(page.locator('.c-tt').filter({ hasText: '<img src=x' })).toHaveCount(1)
  await page.emulateMedia({ forcedColors: 'active' }); await rows(page).first().focus()
  await expect(rows(page).first()).toHaveCSS('outline-style', 'solid')
  for (const text of await page.locator('.lst').allTextContents()) expect(text.length).toBeGreaterThan(0)
})

test('history button focus survives live rerenders and falls back when exhausted', async ({ page }) => {
  const more = page.locator('#lr-more'); await more.focus()
  await page.evaluate(async () => { const { fx } = await import('/build-home/state.js'); fx.renderList() })
  await expect(more).toBeFocused()
  await page.evaluate(async () => {
    const { H } = await import('/build-home/history.js'), { fx } = await import('/build-home/state.js')
    H.more = false; fx.renderList()
  })
  await expect(rows(page).last()).toBeFocused()
})

test('narrow widths drop the lane column, then the agent column', async ({ page }) => {
  const hidden = () => Promise.all(['.c-ep', '.c-ag'].map(column =>
    page.locator('.lr-h ' + column).evaluate(el => getComputedStyle(el).display === 'none')
  ))
  expect(await hidden()).toEqual([false, false])
  await page.setViewportSize({ width: 1024, height: 768 })
  await expect.poll(hidden).toEqual([true, false])
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(hidden).toEqual([true, true])
})
