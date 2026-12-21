import { expect, test, type Page } from '@playwright/test'
import { readMore } from './support/groups'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

async function settled(page: Page, id: string, tool = id) {
  const current = page.locator('#componentStrip button[aria-pressed=true]')
  await expect(current).toHaveCount(1)
  await expect(current).toHaveAttribute('data-strip-id', id)
  await expect(page.locator('.mapNode[aria-current=true]')).toHaveAttribute('data-id', id)
  await expect(page.locator('#stackMap .mapChip[aria-expanded=true]')).toHaveAttribute('data-entry', id)
  await expect(page.locator('#about .unitDocs')).toHaveAttribute('href', readMore(tool))
  await expect(page.locator('.outgoing')).toHaveCount(0)
  await expect(page.locator('#componentName')).toHaveCount(1)
  await expect(current).toBeInViewport({ ratio: 0.99 })
  await expect.poll(() => current.evaluate(button => {
    const icon = button.getBoundingClientRect()
    const bar = document.getElementById('componentStrip')!.getBoundingClientRect()
    const marker = document.querySelector('.stripTrack > span')!.getBoundingClientRect()
    return Math.abs(marker.left - icon.left) <= 1 && Math.abs(marker.right - icon.right) <= 1 &&
      icon.left >= Math.max(0, bar.left) - 1 && icon.right <= Math.min(innerWidth, bar.right) + 1 &&
      document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth
  })).toBe(true)
}

async function openStrip(page: Page, first: string) {
  const strip = page.locator('#componentStrip')
  const entries = page.locator('#results .mapChip:not([data-muted])')
  const icons = strip.locator('button[data-strip-id]')
  await expect(entries.first()).toBeVisible()
  await expect(strip).toBeHidden()
  const ids = await page.locator('#mapNodes .mapNode.near').evaluateAll(nodes => nodes.map(el => el.getAttribute('data-id')!))
  const matches = await entries.evaluateAll(nodes => nodes.map(el => el.getAttribute('data-entry')!))
  expect(matches.sort()).toEqual([...ids].sort())
  expect(ids).toContain(first)
  await entries.and(page.locator(`[data-entry="${first}"]`)).click()
  await expect(strip).toBeVisible()
  await expect(icons).toHaveCount(ids.length)
  expect(await icons.evaluateAll(nodes => nodes.map(el => el.getAttribute('data-strip-id')))).toEqual(ids)
  expect(await strip.evaluate(el => {
    const box = el.getBoundingClientRect()
    return box.top >= document.querySelector('#stackMap')!.getBoundingClientRect().bottom - 1 &&
      box.bottom <= document.querySelector('#finder')!.getBoundingClientRect().top + 1
  })).toBe(true)

  const current = strip.locator('button[aria-pressed=true]')
  async function selected(id: string) {
    await settled(page, id)
    await expect(page.locator('.stepCount')).toHaveText((ids.indexOf(id) + 1) + ' / ' + ids.length)
  }
  await selected(first)
  return { strip, ids, current, selected }
}

test('component strip follows grouped directory order from Artifacts to Skills', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#components')
  const { strip, current, selected } = await openStrip(page, 'artifact-bridge')
  await expect(current).toHaveAccessibleName('Artifacts')
  await page.getByRole('button', { name: 'Next component' }).click()
  await selected('group-discovery')
  await expect(page.locator('#componentName')).toHaveText('Skills')
  await strip.getByRole('button', { name: 'Artifacts', exact: true }).click()
  await selected('artifact-bridge')
  await page.keyboard.press('ArrowRight')
  await selected('group-discovery')
  await expect(current).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await selected('artifact-bridge')
  await page.keyboard.press('Escape')
  await expect(strip).toBeHidden()
  await expect(page.locator('#results [data-entry="artifact-bridge"]')).toBeFocused()
})

test('component strip wraps within a category and keeps the selected icon in view at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/?category=extend#components')
  const { strip, ids, selected } = await openStrip(page, 'artifact-bridge')
  expect(ids[0]).toBe('artifact-bridge')
  expect(await strip.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  const next = page.getByRole('button', { name: 'Next component' })
  await page.getByRole('button', { name: 'Previous component' }).click()
  await selected(ids.at(-1)!)
  await next.click()
  await selected(ids[0])
  await next.click()
  await selected('group-discovery')
  await expect(page).toHaveURL('/?category=extend#component/group-discovery')
  await page.getByRole('button', { name: 'Close component' }).click()
  await expect(strip).toBeHidden()
  await expect(page.locator('#results [data-entry="group-discovery"]')).toBeFocused()
  await expect(page).toHaveURL('/?category=extend#components')
})

test('a slide started while enabling motion survives the preference change', async ({ page }) => {
  // Register before the app to deliver the input in the same turn as the
  // change. A late preference listener must not finish a brand new slide.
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
  await page.goto('/#component/artifact-bridge')
  await settled(page, 'artifact-bridge')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(page.locator('#componentName')).not.toHaveText('Artifacts')
  const state = await page.locator('#componentStrip').evaluate(async strip => {
    await new Promise(requestAnimationFrame)
    const x = (selector: string) => strip.querySelector(selector)!.getBoundingClientRect().left
    const from = x('[data-strip-id="artifact-bridge"]')
    const to = x('[aria-pressed=true]')
    return {
      progress: Number(getComputedStyle(document.getElementById('about')!).opacity),
      position: (x('.stripTrack > span') - from) / (to - from)
    }
  })
  expect(state.progress).toBeGreaterThan(0)
  expect(state.progress).toBeLessThan(1)
  expect(state.position).toBeCloseTo(state.progress, 3)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.outgoing')).toHaveCount(0)
})

test('card and strip share the same progress through a reversal and a distant dependency', async ({ page }) => {
  await page.goto('/#component/artifact-bridge')
  await settled(page, 'artifact-bridge')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const samples = await page.locator('#cardDeck').evaluate(async deck => {
    const get = (selector: string) => deck.querySelector<HTMLElement>(selector)!
    const strip = get('#componentStrip'), track = get('.stripTrack')
    const marker = () => get('.stripTrack > span').getBoundingClientRect().left - track.getBoundingClientRect().left
    const results = []
    for (const [selector, times] of [
      ['[data-step="1"]', [0, 100]],
      ['[data-strip-id="artifact-bridge"]', [0, 180, 400]],
      ['#about a[href="#component/capability-routing"]', [0, 100, 250, 400]]
    ] as const) {
      const x = marker(), left = strip.scrollLeft
      // Links go through hashchange. Catch the new card before its first paint.
      await new Promise<void>(resolve => {
        const observer = new MutationObserver(() => { observer.disconnect(); resolve() })
        observer.observe(get('#about'), { childList: true })
        const control = get(selector)
        control.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
        control.click()
      })
      const target = get('[data-strip-id][aria-pressed=true]')
      const center = target.offsetLeft + (target.offsetWidth - strip.clientWidth) / 2
      const end = Math.max(0, Math.min(strip.scrollWidth - strip.clientWidth, center))
      const parts = ['#about', '.outgoing', '.cardWindow'].map(get)
      const animations = parts.map(el => el.getAnimations()[0])
      // Seek the real effects so these checks do not depend on the worker's frame rate.
      for (const animation of animations) animation.pause()
      for (const ms of times) {
        for (const animation of animations) animation.currentTime = ms
        await new Promise(requestAnimationFrame)
        const progress = Number(getComputedStyle(parts[0]).opacity)
        results.push({
          markerError: Math.abs(marker() - (x + (target.offsetLeft - x) * progress)),
          scrollError: Math.abs(strip.scrollLeft - (left + (end - left) * progress)),
          fade: progress + Number(getComputedStyle(parts[1]).opacity)
        })
      }
    }
    return results
  })
  for (const sample of samples) {
    expect(sample.markerError).toBeLessThan(1)
    expect(sample.scrollError).toBeLessThan(1)
    expect(sample.fade).toBeCloseTo(1, 3)
  }
})

// Observe in the browser so a slow test worker can't miss a short slide.
// A centered marker can stay still on screen while traversing the strip.
async function watchDependency(page: Page) {
  return page.evaluateHandle(() => {
    const deck = document.getElementById('cardDeck')!
    const state = { card: false, marker: false, duplicate: false }
    let start: number | undefined
    function sample() {
      state.duplicate ||= document.querySelectorAll('#componentName').length > 1
      state.card ||= !!deck.querySelector('.outgoing')?.getAnimations().length
      const button = deck.querySelector('[data-strip-id="group-runner"][aria-pressed=true]')
      const marker = deck.querySelector('.stripTrack > span')
      if (!button || !marker) return
      const offset = marker.getBoundingClientRect().left - marker.parentElement!.getBoundingClientRect().left
      start ??= offset
      state.marker ||= Math.abs(offset - start) > 1
    }
    const observer = new MutationObserver(sample)
    observer.observe(deck, { childList: true, subtree: true, attributes: true })
    let frame = requestAnimationFrame(function tick() {
      sample()
      frame = requestAnimationFrame(tick)
    })
    return () => {
      sample()
      observer.disconnect()
      cancelAnimationFrame(frame)
      return state
    }
  })
}

for (const [width, filter, slide] of [
  [1440, '', true], [320, '?category=extend', true], [320, '?category=extend', false]
] as const) {
  test(`component strip follows a distant dependency and Back at ${width}px with ${slide ? 'normal' : 'reduced'} motion`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.emulateMedia({ reducedMotion: slide ? 'no-preference' : 'reduce' })
    const initial = '/' + filter + '#component/artifact-bridge'
    await page.goto(initial)
    await settled(page, 'artifact-bridge')
    const buttons = page.locator('#componentStrip [data-strip-id]')
    const original = await buttons.evaluateAll(nodes => nodes.map(el => el.getAttribute('data-strip-id')))
    if (filter) expect(original).not.toContain('group-runner')

    const motion = await watchDependency(page)
    await page.locator('#about [data-direction="out"] a[href="#component/capability-routing"]').click()
    await expect(page).toHaveURL('/#component/capability-routing')
    await settled(page, 'group-runner', 'capability-routing')
    await expect(page.locator('#componentName')).toHaveText('Runner')
    expect(await motion.evaluate(finish => finish())).toEqual({ card: slide, marker: slide, duplicate: false })
    await motion.dispose()

    await page.goBack()
    await expect(page).toHaveURL(initial)
    await settled(page, 'artifact-bridge')
    expect(await buttons.evaluateAll(nodes => nodes.map(el => el.getAttribute('data-strip-id')))).toEqual(original)
  })
}
