import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

const snapshot = JSON.parse(readFileSync('public/build/snapshot.json', 'utf8'))
const ids: string[] = snapshot.plan.tickets.map(({ n }: {n:number}) => String(n)).sort()

test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }))

for (const width of [1360, 390]) {
  test('public Dashboard replays an open Sandbox ticket without account data at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const outside: string[] = []
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.hostname === '127.0.0.1') return route.continue()
      outside.push(url.hostname)
      return route.abort()
    })
    // Replay a sample during its run even after the real issue closes.
    await page.route('**/build/snapshot.json', route => {
      const sample = structuredClone(snapshot)
      const task = sample.saved.issues.find(({ n }: {n:number}) => n === 9112)
      task.closed = task.complete = false
      delete task.closedAt
      return route.fulfill({ json:sample })
    })
    await page.goto('/#dashboard')
    await expect(page).toHaveURL(/\/docs\/v1\/build-order#dashboard$/)
    const section = page.locator('.build-example')
    await expect(section.locator('a[href="/dashboard/"]')).toBeVisible()
    await section.locator('iframe[src="/dashboard/"]').scrollIntoViewIfNeeded()
    const board = section.frameLocator('iframe[src="/dashboard/"]')
    await expect(board.locator('.aiur-shell')).toBeVisible()
    await expect(board.locator('body')).toContainText(/Sample/i)
    await expect(board.getByRole('tab', { name: 'Kanban', exact: true })).toBeVisible()
    const count = board.locator('#history')
    await expect(count).toBeInViewport()
    await expect(count).toHaveAccessibleName(width < 600
      ? /View all 285 tickets · \d+\/285/
      : /View all 285 tickets · V1 · \d+ of 285 tickets complete/)
    await expect(count).toHaveAttribute('href', '/docs/v1/build-order#list')
    await expect(count).toHaveAttribute('target','_top')
    await expect(count.locator('.compact')).toHaveText(/^\d+\/285$/)
    const dashboard = board.locator('.aiur-build')
    // The embedded example follows the docs reader's theme without remounting.
    const initialY = await page.evaluate(() => scrollY)
    for (const mode of ['light', 'dark']) {
      await page.evaluate(value => document.documentElement.classList.toggle('dark',value === 'dark'),mode)
      await expect(dashboard).toHaveAttribute('data-theme', mode)
      expect(await page.evaluate(() => scrollY)).toBe(initialY)
    }
    const meters = board.locator('.ax-usage')
    const api = meters.locator('.ax-uc.api')
    const models = meters.locator('.ax-uc.mdl')
    if (width < 600) {
      await expect(api.locator('.ax-ln').first()).toBeHidden()
      await api.locator('.ax-uh').click()
      await models.locator('.ax-uh').click()
    }
    for (const [i, percent] of [72.7, 57.8, 42, 66, 83, 14].entries()) {
      const reading = meters.locator('.ax-ln').nth(i)
      await expect(reading).toBeVisible()
      await expect(reading).toHaveAttribute('title', new RegExp(percent + '% left.*resets in'))
      expect(await reading.locator('.ax-bar i').evaluate(node => parseFloat(node.style.width))).toBeCloseTo(percent)
    }
    await expect(api.locator('.ax-ln').last()).toHaveAttribute('title', /GraphQL/)
    if (width < 600) {
      await api.locator('.ax-uh').click()
      await models.locator('.ax-uh').click()
    }
    const workers = board.locator('.bd-workers .bd-card')
    await expect(workers.first()).toBeVisible()
    await expect(board.locator('.bd-vp').first()).toBeInViewport()
    const fixture = workers.filter({ hasText: '#9112' })
    await expect(fixture).toBeVisible()
    await expect(fixture).toContainText('46%')
    await board.locator('#public-header summary').click()
    await board.getByRole('button', { name: 'Next progress event' }).click()
    await expect(fixture).toContainText('65%')
    await fixture.click()
    const facts = board.locator('.public-facts')
    await expect(facts).toBeVisible()
    const map = board.locator('.bdm .cv-map')
    await expect(map.locator('.mm-b')).toHaveCount(7)
    await expect(map.locator('.k-activity')).toHaveCount(1)
    await expect(map.locator('.k-op')).toHaveCount(3)
    await expect(map.locator('.k-say')).toHaveCount(3)
    if (width < 600) await expect(map).toBeHidden()
    else await expect(map).toBeVisible()
    const publicState = await facts.textContent()
    await expect(board.locator('.public-notice')).toContainText('65%')
    const message = board.getByPlaceholder('Try a sample reply…')
    await message.fill('Which parts of the workspace can I reuse?')
    const send = board.getByRole('button', { name: 'Send', exact: true })
    await expect(send).toBeInViewport({ ratio: 0.98 })
    await send.click()
    await expect(board.getByRole('region', { name: 'Agent transcript' })).toContainText('Which parts of the workspace can I reuse?')
    await expect(board.locator('.public-notice')).toContainText('65%')
    expect(await facts.textContent()).toEqual(publicState)
    await page.keyboard.press('Escape')
    await expect(facts).toHaveCount(0)
    expect(await board.locator('body').evaluate(el => el.scrollWidth <= window.innerWidth)).toBe(true)
    expect(outside).toEqual([])

    await page.unroute('**/build/snapshot.json')
    await count.click()
    await expect(page).toHaveURL(/\/docs\/v1\/build-order#list$/)
    const plan = page.frameLocator('.build-example iframe')
    const rows = plan.locator('.ticket-line')
    await expect(rows).toHaveCount(ids.length)
    await rows.last().click()
    await expect(plan.getByRole('link', { name: 'GitHub issue' })).toHaveAttribute('href',
      'https://github.com/aiur-team/aiur/issues/' + snapshot.plan.tickets.at(-1).n)
    await plan.getByRole('button', { name: 'Close ticket' }).click()
  })

  test('public Dashboard returns to every ticket from a filtered plan at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.route('https://api.github.com/**', route => route.abort())
    await page.goto('/docs/v1/build-order#list?q=9064')
    const plan = page.frameLocator('.build-example iframe')
    const rows = plan.locator('.ticket-line')
    await expect(rows).toHaveCount(1)
    await page.locator('.dashboard-header a[href="#dashboard"]').click()
    const all = page.getByRole('link', { name: 'All tickets', exact: true })
    await expect(all).toHaveAttribute('href', '#list')
    await all.click()
    await expect(page).toHaveURL(/#list$/)
    await expect(rows).toHaveCount(ids.length)

    await plan.locator('#query').fill('#9184')
    await plan.locator('#status').selectOption('done')
    const reset = plan.getByRole('button', { name: 'All tickets', exact: true })
    await expect(reset).toHaveAttribute('aria-pressed', 'false')
    await reset.click()
    await expect(reset).toHaveAttribute('aria-pressed', 'true')
    await expect(plan.locator('#status')).toHaveValue('')
    await expect(plan.locator('#query')).toHaveValue('')
    await expect(rows).toHaveCount(ids.length)
    await expect(page).toHaveURL(/#list$/)
  })
}

for (const problem of ['another revision', 'a shorter plan', 'an invalid timestamp']) {
  test('public Dashboard refuses ' + problem, async ({ page }) => {
    await page.route('**/build/snapshot.json', async route => {
      const response = await route.fetch()
      const data = await response.json()
      if (problem === 'another revision') data.plan.sha = '1234567890'.repeat(4)
      if (problem === 'a shorter plan') {
        const ticket = data.plan.tickets.pop()
        data.saved.issues = data.saved.issues.filter((issue: { n: number }) => issue.n !== ticket.n)
      }
      if (problem === 'an invalid timestamp') data.saved.checked = '2026-11-31T09:00:00Z'
      await route.fulfill({ response, json: data })
    })
    await page.goto('/dashboard/')
    await expect(page.locator('#status')).toContainText('unavailable')
    await expect(page.locator('.aiur-build')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Explore the Build Order' })).toBeVisible()
  })
}

for (const width of [1280, 360]) {
  test('public Dashboard can read the rewrite in all five views at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.goto('/dashboard/')
    const content = page.locator('.bd-vp').first()
    await expect(content.locator('.lr[data-id]')).toHaveCount(ids.length)
    const closed = new Set(snapshot.saved.issues.filter((t: {complete:boolean}) => t.complete).map((t: {n:number}) => String(t.n)))
    const active = await page.locator('.bd-workers .bd-card').evaluateAll(cards => cards.map(card => card.getAttribute('data-id')))
    expect(active.filter(id => !id || closed.has(id))).toEqual([])
    for (const [name, evidence] of [
      ['Build order', /Aiur V1 rewrite/],
      ['Timeline', /Execution|History/i],
      ['Gantt', /Execution|History/i],
      ['Kanban', /#\d{4}/],
      ['List', /#\d{4}/],
    ] as const) {
      const tab = page.getByRole('tab', { name, exact: true })
      await tab.click()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      await expect(content).toContainText(evidence)
      if (name === 'Build order' || name === 'List') {
        const tickets = content.locator('[data-id]')
        await expect.poll(() => tickets.evaluateAll(nodes => [...new Set(nodes.map(n => n.getAttribute('data-id')))].sort())).toEqual(ids)
      }
      expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
    }
  })
}

test('public Dashboard shows which readings are simulated and closes the menu on focus exit', async ({ page }) => {
  let release!: () => void
  const waitForRelease = new Promise<void>(resolve => { release = resolve })
  const pending = page.waitForRequest('**/build/snapshot.json')
  await page.route('**/build/snapshot.json', async route => {
    await waitForRelease
    await route.continue()
  })
  await page.goto('/dashboard/')
  const summary = page.locator('#public-header summary')
  const event = page.getByRole('button', { name: 'Next progress event' })
  await pending
  await expect(summary).toBeHidden()
  release()
  await expect(summary).toBeVisible()
  await summary.press('Enter')
  await expect(summary).toBeFocused()
  await expect(event).toBeVisible()
  await expect(page.locator('#public-header')).toContainText('progress and usage are simulated')
  await page.keyboard.press('Tab')
  await expect(event).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Compare V0 and V1' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(event).toBeHidden()
  await summary.press('Enter')
  await page.keyboard.press('Escape')
  await expect(summary).toBeFocused()
  await expect(event).toBeHidden()
})

test('public Dashboard links the interactive build from docs to the V0 reference', async ({ page }) => {
  await page.goto('/docs/v1/build-order.html#dashboard')
  const preview = page.frameLocator('iframe[title="Aiur Dashboard with the V1 rewrite"]')
  const count = preview.locator('#history .compact')
  await expect(count).toHaveText(/^\d+\/285$/)
  const tickets = await count.textContent()
  await page.getByRole('link', { name: 'Compare V0 and V1' }).click()
  const comparison = page.getByRole('region', { name: 'V0 and V1 compared' })
  await comparison.getByRole('button', { name: 'V1 dashboard' }).click()
  const build = comparison.frameLocator('iframe')
  await expect(build.locator('#history .compact')).toHaveText(tickets!)
  await expect(build.getByRole('tab', { name: 'Timeline', exact: true })).toHaveAttribute('aria-selected', 'true')
  const kanban = build.getByRole('tab', { name: 'Kanban', exact: true })
  await kanban.click()
  await comparison.getByRole('button', { name: 'V0 reference' }).click()
  await expect(comparison.getByRole('img', { name: /V0 Build/ })).toBeVisible()
  await comparison.getByRole('button', { name: 'V1 dashboard' }).click()
  await expect(kanban).toHaveAttribute('aria-selected', 'true')
})

test('public Dashboard keeps an open ticket and its tab across rotation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 932 })
  await page.goto('/dashboard/')
  const first = page.locator('.bd-vp .lr[data-id]').first()
  const worker = page.locator('.bd-workers .bd-card').filter({ hasText: '#9064' })
  await expect(first).toBeVisible()
  const ticket = await worker.count() ? worker : first
  await ticket.click()
  const dialog = page.getByRole('dialog')
  const timeline = dialog.getByRole('tab', { name: 'Timeline' })
  await expect(dialog.locator('.public-facts')).toBeVisible()
  const status = await dialog.locator('.public-facts').textContent()
  await timeline.click()
  await expect(timeline).toHaveAttribute('aria-selected', 'true')
  const before = await dialog.elementHandle()
  expect(before).toBeTruthy()
  await page.setViewportSize({ width: 932, height: 390 })
  await expect.poll(() => before!.evaluate(node => node.isConnected)).toBe(false)
  await expect(timeline).toHaveAttribute('aria-selected', 'true')
  expect(await dialog.locator('.public-facts').textContent()).toBe(status)
  await page.keyboard.press('Escape')
  await ticket.click()
  await expect(dialog.getByRole('tab', { name: 'Conversation' })).toHaveAttribute('aria-selected', 'true')
})
