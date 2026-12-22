import { expect, test, type Page } from '@playwright/test'
import { ratings } from './support/ratings'

async function directory(page: Page) {
  await page.goto('/#components')
  await page.locator('html.ready').waitFor()
  await page.evaluate(() => document.fonts.ready)
}

// Seek every Web Animation together. Sampling only the moving glyph misses
// a frame that has already collapsed or a button still at its destination.
function transition(page: Page, trigger: string) {
  return page.evaluate(async selector => {
    const stack = document.getElementById('stackMap')!
    const items = [...stack.querySelectorAll('button')]
    const ship = stack.querySelector('.stackLane:last-child')!
    const name = ship.querySelector('.stackName')!
    const entry = stack.querySelector('.stackEntry .stackName')!
    const overflow = (a: DOMRect, b: DOMRect) =>
      Math.max(0, b.left - a.left, a.right - b.right, b.top - a.top, a.bottom - b.bottom)
    const height = () => ship.getBoundingClientRect().height
    const before = height()
    document.querySelector<HTMLElement>(selector)!.click()
    const motion = document.getElementById('mapBody')!.getAnimations({ subtree: true })
      .filter(a => !('animationName' in a) && !('transitionProperty' in a))
    const frames = []
    for (const t of [0, .08, .15, .25, .4, .55, .7, .82, .93, .99]) {
      for (const a of motion) {
        a.pause()
        a.currentTime = Number(a.effect!.getTiming().duration) * t
      }
      let excess = 0
      for (const button of items) {
        const box = button.getBoundingClientRect()
        const icon = button.querySelector('svg')!.getBoundingClientRect()
        // The whole-factory entry moves relative to the stack, outside any toolbar.
        const group = (button.closest('[role=toolbar]') ?? stack).getBoundingClientRect()
        excess = Math.max(excess, overflow(icon, box), overflow(icon, group), Math.abs(icon.width - icon.height))
      }
      const entryVisible = entry.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      frames.push({ t, excess, entryVisible, height: height(), opacity: name.clientWidth ? +getComputedStyle(name).opacity : 0 })
    }
    for (const a of motion) a.finish()
    await new Promise(requestAnimationFrame)
    return { before, after: height(), frames, buttons: items.length }
  }, trigger)
}

for (const width of [1440, 1024, 390, 320]) {
  test.describe('stack at ' + width, () => {
    test.use({ viewport: { width, height: 850 }, isMobile: width < 600, hasTouch: width < 600 })
    test('Merge and Analytics stay inside Ship throughout opening and closing', async ({ page }) => {
      await directory(page)
      for (const trigger of ['[data-stack-id=merge-queue]', '#close', '[data-stack-id=group-delivery]', '#close']) {
        const { before, after, frames, buttons } = await transition(page, trigger)
        expect(buttons).toBe(ratings.length)
        expect(Math.max(...frames.map(f => f.excess)), trigger).toBeLessThan(1)
        expect(Math.abs(frames[0].height - before)).toBeLessThan(1)
        expect(Math.abs(frames.at(-1)!.height - after)).toBeLessThan(1)
        expect(frames.filter(f => !f.entryVisible), 'Aiur stays named during ' + trigger).toEqual([])
        expect(frames.some(f => f.opacity > 0 && f.opacity < 1)).toBe(true)
      }
    })
  })
}

test('reversing the stack preserves the current frame and reduced motion ends it', async ({ page }) => {
  await directory(page)
  const tile = page.locator('[data-stack-id=group-delivery]')
  await tile.focus()
  const movement = await page.evaluate(() => {
    const tile = document.querySelector<HTMLButtonElement>('[data-stack-id=group-delivery]')!
    tile.click()
    const stack = document.getElementById('stackMap')!
    for (const a of stack.getAnimations({ subtree: true })) {
      if ('animationName' in a || 'transitionProperty' in a) continue
      a.pause()
      a.currentTime = Number(a.effect!.getTiming().duration) * .36
    }
    const rects = () => [tile.closest('.stackLane')!, tile, tile.querySelector('svg')!].flatMap(el => {
      const r = el.getBoundingClientRect()
      return [r.x, r.y + scrollY, r.width, r.height]
    })
    const before = rects()
    document.getElementById('close')!.click()
    return Math.max(...rects().map((v, index) => Math.abs(v - before[index])))
  })
  expect(movement).toBeLessThan(1)
  await expect(tile).toBeFocused()
  await page.keyboard.press('Enter')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('#close')).toBeFocused()
  await expect(page.locator('#componentName')).toHaveText('Analytics')
  await expect(page.locator('.stackName:visible')).toHaveText(['Aiur'])
  await page.keyboard.press('Escape')
  await expect(tile).toBeFocused()
  await expect(page.locator('.stackName:visible')).toHaveCount(ratings.length)
  await expect(page.locator('#cardDeck')).toBeHidden()
})

test('switching from Merge to Analytics during opening keeps the stack moving once', async ({ page }) => {
  await directory(page)
  const state = await page.evaluate(() => {
    const merge = document.querySelector<HTMLButtonElement>('[data-stack-id=merge-queue]')!
    const analytics = document.querySelector<HTMLButtonElement>('[data-stack-id=group-delivery]')!
    merge.click()
    const glyph = analytics.querySelector('svg')!
    const motion = glyph.getAnimations()[0]
    motion.pause()
    motion.currentTime = Number(motion.effect!.getTiming().duration) * .4
    analytics.click()
    return {
      unchanged: glyph.getAnimations()[0] === motion,
      selected: document.querySelectorAll('#stackMap [aria-expanded=true]').length,
      names: document.querySelectorAll('#componentName').length
    }
  })
  expect(state).toEqual({ unchanged: true, selected: 1, names: 1 })
  await expect(page.locator('#componentName')).toHaveText('Analytics')
  await expect(page.locator('#stackMap .on')).toHaveAttribute('data-stack-id', 'group-delivery')
})
