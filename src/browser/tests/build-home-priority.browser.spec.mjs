import { test, expect } from '@playwright/test'
import { dashboardCredentials } from './support/layout-worker.mjs'

test.use({ httpCredentials: dashboardCredentials, viewport: { width: 1440, height: 900 } })

const shot = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="teal"/></svg>')
const sets = names => ({ state: 'ok', sets: names.map(name => ({ name, kind: 'list', held: false, completed: 1, total: 2, tickets: [{ number: 41, state: 'ready' }], images: name === 'alpha' ? [{ url: shot, ticket: '41', alt: name + ' mock' }] : [] })) })

// The fixture has no build queue, so `queue-sets` and `queue-order` are answered here; the
// assertions are on what the page sends, which is what the server turns into `aiur queue order`.
async function open(page, writable = true) {
  page.on('pageerror', error => { throw error })
  await page.goto('/build-fixture/live?view=list&list=priority')
  await expect.poll(() => page.evaluate(async () => (await import('/build-home/state.js')).ctx.snap != null)).toBe(true)
  await page.evaluate(async ({ initial, writable }) => {
    const { ctx, fx } = await import('/build-home/state.js'), { P } = await import('/build-home/priority.js')
    window.orderCalls = []; window.opened = []
    fx.openById = id => window.opened.push(id)
    ctx.snap.writable = writable
    ctx.push = (event, payload) => {
      if (event === 'queue-sets') return Promise.resolve(initial)
      if (event === 'queue-order') { window.orderCalls.push(payload); return Promise.resolve({ v: 1, kind: 'queue-order', state: 'pending' }) }
      return Promise.resolve({})
    }
    P.at = null; fx.renderList()
  }, { initial: sets(['alpha', 'beta', 'gamma']), writable })
  // Wait for the stubbed read to land; a read the page started before the stub must not replace it.
  await expect.poll(() => page.evaluate(async () => {
    const { P } = await import('/build-home/priority.js')
    return P.state === 'ok' ? P.sets.map(set => set.name).join() : P.state
  })).toBe('alpha,beta,gamma')
  await expect(page.locator('.pr-row')).toHaveCount(3)
}
const result = (page, msg) => page.evaluate(detail => window.dispatchEvent(new CustomEvent('phx:build-queue-order', { detail })), { v: 1, kind: 'queue-order-result', ...msg })
const calls = page => page.evaluate(() => window.orderCalls)

test('Alt+ArrowUp moves the focused set one place and focus follows the stored order', async ({ page }) => {
  await open(page)
  await page.locator('.pr-row[data-set="beta"]').focus()
  await page.keyboard.press('Alt+ArrowUp')
  expect(await calls(page)).toEqual([{ name: 'beta', to: 0 }])
  await result(page, { name: 'beta', ok: true, sets: sets(['beta', 'alpha', 'gamma']) })
  expect(await page.locator('.pr-row').evaluateAll(rows => rows.map(row => row.dataset.set))).toEqual(['beta', 'alpha', 'gamma'])
  await expect(page.locator('.pr-row[data-set="beta"]')).toBeFocused()
  await expect(page.locator('.pr-live')).toHaveText('Moved beta to priority 1 of 3')
})

test('dragging a set onto another sends that set\'s rank position', async ({ page }) => {
  await open(page)
  await page.locator('.pr-row[data-set="alpha"]').dragTo(page.locator('.pr-row[data-set="gamma"]'))
  expect(await calls(page)).toEqual([{ name: 'alpha', to: 2 }])
})

test('move buttons work and a pending move blocks a second one', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Move gamma up' }).click()
  await expect(page.getByRole('button', { name: 'Move alpha down' })).toBeDisabled()
  expect(await calls(page)).toEqual([{ name: 'gamma', to: 1 }])
})

test('a read-only dashboard shows the order without move controls', async ({ page }) => {
  await open(page, false)
  await expect(page.locator('.pr-mv')).toHaveCount(0)
  await page.locator('.pr-row[data-set="beta"]').focus()
  await page.keyboard.press('Alt+ArrowUp')
  expect(await calls(page)).toEqual([])
})

test('a feature row shows its image, opens to its images and tickets, and a ticket opens its modal', async ({ page }) => {
  await open(page)
  await expect(page.locator('.pr-row[data-set="alpha"] .pr-thumb img')).toHaveAttribute('alt', 'alpha mock')
  await expect(page.locator('.pr-row[data-set="beta"] .pr-thumb')).toContainText('No mock yet')
  await page.locator('.pr-row[data-set="alpha"] .pr-nm').click()
  await expect(page.locator('.pr-row[data-set="alpha"]')).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.pr-detail[data-detail="alpha"] .pr-shot img')).toHaveCount(1)
  await page.locator('.pr-detail[data-detail="alpha"] .pr-tk[data-ticket="41"]').click()
  expect(await page.evaluate(() => window.opened)).toEqual(['41'])
  expect(await calls(page)).toEqual([])
  // Enter on the focused row closes it again; a move button never toggles it.
  await page.locator('.pr-row[data-set="alpha"]').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.pr-detail')).toHaveCount(0)
  await page.getByRole('button', { name: 'Move beta up' }).click()
  await expect(page.locator('.pr-detail')).toHaveCount(0)
})

test('bare /build opens the Priority feature list; ?view=graph and ?view=gantt still open their views', async ({ page }) => {
  page.on('pageerror', error => { throw error })
  await page.goto('/build-fixture/live')
  await page.goto('/build')
  await expect(page.getByRole('tab', { name: 'List' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: 'Priority' })).toHaveAttribute('aria-selected', 'true')
  expect(await page.evaluate(async () => { const { S } = await import('/build-home/state.js'); return [S.view, S.list] })).toEqual(['list', 'priority'])
  await expect(page).toHaveURL(/\/build$/)
  for (const [view, tab] of [['graph', 'Timeline'], ['gantt', 'Gantt']]) {
    await page.goto('/build?view=' + view)
    await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true')
    await expect(page).toHaveURL(new RegExp('\\?view=' + view + '$'))
  }
})
