import { expect, test, type Page } from '@playwright/test'
import { readMore } from './support/groups'
import { ratings } from './support/ratings'
import { expectStackPosition, stackOrder } from './support/stack'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

const tile = (page: Page, id: string) => page.locator(`#stackMap [data-entry="${id}"]`)
const next = (page: Page) => page.getByRole('button', { name: 'Next component' })
const previous = (page: Page) => page.getByRole('button', { name: 'Previous component' })

async function settled(page: Page, id: string, tool = id) {
  await expectStackPosition(page, id)
  await expect(page.locator('#stackMap [aria-expanded=true]')).toHaveAttribute('data-entry', id)
  await expect(page.locator('.mapNode[aria-current=true]')).toHaveAttribute('data-id', id)
  await expect(page.locator('#about .unitDocs')).toHaveAttribute('href', readMore(tool))
  await expect(page.locator('.outgoing')).toHaveCount(0)
  await expect(page.locator('#componentName')).toHaveCount(1)
}

test('card arrows follow all stack positions and wrap without a second icon row', async ({ page }) => {
  await page.goto('/#components')
  const order = await stackOrder(page)
  expect(order).toHaveLength(ratings.length)
  expect(order.slice(0, 2)).toEqual(['aiur', 'dashboard'])
  await tile(page, order[0]).click()
  await previous(page).click()
  await settled(page, order.at(-1)!)
  // Use the visible stack's order before selection as the independent reference.
  const observed = await next(page).evaluate((button: HTMLButtonElement, length) => Array.from({ length }, () => {
    button.click()
    return document.querySelector('#stackMap [aria-expanded=true]')?.getAttribute('data-entry')
  }), order.length)
  expect(observed).toEqual(order)
  await next(page).click()
  await settled(page, order[0])
  await expect(page.locator('#componentStrip, [data-strip-id], #cardDeck [role=toolbar]')).toHaveCount(0)
})

test('Sandbox leads to Artifacts, then Review, with keyboard and button navigation', async ({ page }) => {
  await page.goto('/#components')
  await tile(page, 'agent-sandbox').click()
  await next(page).click()
  await expect(page.locator('#componentName')).toHaveText('Artifacts')
  await settled(page, 'artifact-bridge')
  await previous(page).click()
  await settled(page, 'agent-sandbox')
  await previous(page).press('ArrowRight')
  await settled(page, 'artifact-bridge')
  await page.keyboard.press('ArrowRight')
  await settled(page, 'pr-evidence-check')
  await page.keyboard.press('ArrowLeft')
  await settled(page, 'artifact-bridge')
  await expect(previous(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(tile(page, 'artifact-bridge')).toBeFocused()
})

for (const level of ['', '&level=5']) {
  test('a phone pages through unmuted stack entries with ' + (level ? 'both filters' : 'a category'), async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 780 })
    const filter = '/?category=run' + level
    await page.goto(filter + '#components')
    const order = await stackOrder(page)
    const expected = ratings.filter(g => g.category === 'run' && (!level || g.level === 5))
    expect([...order].sort()).toEqual(expected.map(g => g.id).sort())
    const route = order.slice(0, order.indexOf('event-journal') + 1)
    expect(route).toEqual([...(level ? [] : ['aiur', 'group-runner']), 'workspace-manager', 'agent-sandbox', 'event-journal'])
    await tile(page, 'agent-sandbox').click()
    await next(page).click()
    await settled(page, 'event-journal')
    await expect(page).toHaveURL(filter + '#component/event-journal')
    for (const id of route.slice(0, -1).reverse()) {
      await previous(page).click()
      await settled(page, id)
      await expect(page).toHaveURL(filter + '#component/' + id)
    }
    await previous(page).click()
    await settled(page, order.at(-1)!)
    expect(await stackOrder(page)).toEqual(order)
    await next(page).click()
    await settled(page, order[0])
    await page.getByRole('button', { name: 'Close component' }).click()
    await expect(page).toHaveURL(filter + '#components')
    await expect(tile(page, order[0])).toBeFocused()
  })
}

test('Code-led Orchestrate follows stack order between Runner and the center entry', async ({ page }) => {
  await page.goto('/?category=run&level=4#component/capability-routing')
  const order = await stackOrder(page)
  expect(order).toEqual(['aiur', 'group-runner'])
  await settled(page, order[1], 'capability-routing')
  await next(page).click()
  await settled(page, order[0])
  await expect(page).toHaveURL('/?category=run&level=4#component/aiur')
  await next(page).click()
  await settled(page, order[1])
})

test('history updates the pager when only the filters on a tool bookmark change', async ({ page }) => {
  const single = '/?category=connect&level=4#component/attention-inbox'
  const wider = '/?level=4#component/attention-inbox'
  await page.goto(single)
  const docs = page.locator('#about .unitDocs')
  await expect(docs).toHaveAttribute('href', '/docs/components/attention-inbox')
  expect(await stackOrder(page)).toEqual(['request'])
  await expect(page.locator('.cardSteps')).toBeHidden()
  // Two history entries can refer to the same tool, so no hashchange will fire.
  await page.evaluate(url => history.pushState(null, '', url), wider)
  await page.goBack()
  await page.goForward()
  await expect(page).toHaveURL(wider)
  await expect(page.locator('.cardSteps')).toBeVisible()
  await settled(page, 'request', 'attention-inbox')
  await page.goBack()
  await expect(page).toHaveURL(single)
  await expect(page.locator('.cardSteps')).toBeHidden()
  await expect(docs).toHaveAttribute('href', '/docs/components/attention-inbox')
})

test('a slide started while enabling motion keeps the new stack selection', async ({ page }) => {
  // Register before the app to trigger a slide in the same turn as the change.
  await page.addInitScript(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    motion.addEventListener('change', () => {
      if (motion.matches) return
      document.querySelector<HTMLButtonElement>('[data-step="1"]')!.click()
      for (const selector of ['#about', '.outgoing', '.cardWindow']) {
        const animation = document.querySelector(selector)!.getAnimations()[0]
        animation.pause()
        animation.currentTime = 100
      }
    })
  })
  await page.goto('/#component/agent-sandbox')
  await expect(page.locator('#componentName')).toHaveText('Sandbox')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(page.locator('#componentName')).toHaveText('Artifacts')
  await expect(tile(page, 'artifact-bridge')).toHaveAttribute('aria-expanded', 'true')
  const [enter, exit] = await page.evaluate(() =>
    ['#about', '.outgoing'].map(selector => Number(getComputedStyle(document.querySelector(selector)!).opacity)))
  expect(enter).toBeGreaterThan(0)
  expect(enter).toBeLessThan(1)
  expect(enter + exit).toBeCloseTo(1, 3)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await settled(page, 'artifact-bridge')
})

for (const [width, filter, slide] of [
  [1440, '', true], [320, '?category=extend', true], [320, '?category=extend', false]
] as const) {
  test(`stack and card follow a dependency and Back at ${width}px with ${slide ? 'normal' : 'reduced'} motion`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.emulateMedia({ reducedMotion: slide ? 'no-preference' : 'reduce' })
    const initial = '/' + filter + '#component/artifact-bridge'
    await page.goto(initial)
    await settled(page, 'artifact-bridge')
    const original = await stackOrder(page)
    if (filter) expect(original).not.toContain('group-runner')

    // Observe the real change in the browser, even if CI misses every slide frame.
    const motion = await page.evaluateHandle(() => {
      const deck = document.getElementById('cardDeck')!
      const state = { card: false, duplicate: false }
      const observer = new MutationObserver(() => {
        state.duplicate ||= document.querySelectorAll('#componentName').length > 1
        state.card ||= !!deck.querySelector('.outgoing')?.getAnimations().length
      })
      observer.observe(deck, { childList: true, subtree: true })
      return () => { observer.disconnect(); return state }
    })
    await page.locator('#about [data-direction="out"] a[href="#component/capability-routing"]').click()
    await expect(page).toHaveURL('/#component/capability-routing')
    await settled(page, 'group-runner', 'capability-routing')
    expect(await motion.evaluate(finish => finish())).toEqual({ card: slide, duplicate: false })
    await motion.dispose()
    await page.goBack()
    await expect(page).toHaveURL(initial)
    await settled(page, 'artifact-bridge')
    expect(await stackOrder(page)).toEqual(original)
  })
}
