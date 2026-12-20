import { expect, test } from '@playwright/test'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

test('a category keeps faint outgoing links until one component is inspected', async ({ page }) => {
  await page.goto('/#components')
  const legend = page.locator('#mapLegend [data-legend=ship]')
  await expect(legend).toBeVisible()
  const visible = () => page.locator('#mapLinks path').evaluateAll(paths => paths.flatMap(path => {
    const { opacity, stroke, strokeWidth } = getComputedStyle(path)
    if (opacity === '0') return []
    return [{ from: path.getAttribute('data-from'), to: path.getAttribute('data-to'), opacity, stroke, strokeWidth }]
  }))
  const all = await visible()
  await legend.click()
  const sources = await page.locator('#results .mapChip').evaluateAll(chips => chips.map(c => c.getAttribute('data-entry')))
  const outgoing = all.filter(p => sources.includes(p.from))
  expect(outgoing.some(p => !sources.includes(p.to))).toBe(true)
  expect(await visible()).toEqual(outgoing)
  await expect(page.locator('#mapFlow linearGradient')).toHaveCount(0)

  const target = page.locator('[data-entry=pr-evidence-check]')
  await target.hover()
  const inspected = await visible()
  expect(inspected.some(p => p.from === 'pr-evidence-check')).toBe(true)
  expect(inspected.some(p => p.to === 'pr-evidence-check')).toBe(true)
  expect(inspected.every(p => p.opacity === '1' && p.stroke.includes('url('))).toBe(true)
  await target.click()
  await page.mouse.move(0, 0)
  expect(await visible()).toEqual(inspected)
  await page.keyboard.press('Escape')
  expect(await visible()).toEqual(outgoing)
  await legend.click()
  expect(await visible()).toEqual(all)
})

for (const theme of ['light', 'dark']) {
  test(`only the selected component has a solid category tile in ${theme} mode`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('aiur-theme', 'light'))
    await page.goto('/#components')
    const groups = page.locator('#results .mapGroup')
    await expect(groups).toHaveCount(6)
    // The light theme's foreground colors are the deeper shades of each family.
    const shades = await groups.locator('h3').evaluateAll(headings => headings.map(h => getComputedStyle(h).color))
    if (theme === 'dark') await page.locator('#themeToggle').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)

    const selected = await groups.evaluateAll(rows => rows.map(row => {
      const chip = row.querySelector('button')!
      chip.focus({ preventScroll: true })
      chip.click()
      const tile = document.querySelector('#finder .unitIcon')!
      const style = getComputedStyle(tile)
      const result = {
        color: style.backgroundColor, border: style.borderWidth,
        stroke: getComputedStyle(tile.querySelector('svg')!).stroke,
        sameIcon: tile.querySelector('path')!.getAttribute('d') === chip.querySelector('path')!.getAttribute('d'),
        count: document.querySelectorAll('.mapChip[aria-expanded=true]').length
      }
      document.querySelector<HTMLButtonElement>('#close')!.click()
      return { ...result, restored: document.activeElement === chip }
    }))
    const white = 'rgb(255, 255, 255)'
    expect(selected).toEqual(shades.map(color => ({
      color, border: '0px', stroke: white, sameIcon: true, count: 1, restored: true
    })))
    await expect(page.locator('.guideLink')).toBeVisible()
  })
}

test('keyboard selection stays distinct from dependencies and previews until dismissed', async ({ page }) => {
  await page.goto('/#components')
  const dot = page.locator('.mapNode[data-id=group-runner]')
  const chip = page.locator('.mapChip[data-entry=group-runner]')
  await dot.focus()
  await expect(chip).toBeVisible()
  const related = page.locator('.mapChip.related').first()
  await expect(related.locator('svg')).not.toHaveCSS('stroke', 'rgb(255, 255, 255)')
  await page.keyboard.press('Enter')
  expect(await page.locator('#mapStage').evaluate(el => el.getAnimations().length)).toBe(0)
  const tip = await page.locator('#mapTip').boundingBox()
  const card = await page.locator('#finder').boundingBox()
  expect(tip!.x+tip!.width).toBeLessThan(card!.x)
  await page.keyboard.press('ArrowRight')
  await expect(dot).toHaveAttribute('aria-current', 'true')
  await expect(chip).toBeHidden()
  await expect(page.locator('.mapChip.related')).toHaveCount(5)
  await page.locator('.mapNode.linked circle').first().hover()
  await expect(page.locator('#componentName')).toHaveText('Agent Runner')
  await expect(page.locator('#finder .unitIcon svg')).toHaveCSS('stroke', 'rgb(255, 255, 255)')
  const radius = (selector: string) => page.locator(selector).first().evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('r')))
  expect(await radius('.mapNode[aria-current] circle')).toBeGreaterThan(await radius('.mapNode.linked circle'))
  await page.keyboard.press('Escape')
  await expect(page.locator('.mapNode[aria-current], .mapChip[aria-expanded=true]')).toHaveCount(0)
  await expect(dot).toBeFocused()
  await expect(chip).toBeVisible()
  await expect(chip.locator('svg')).not.toHaveCSS('stroke', 'rgb(255, 255, 255)')
  expect(await page.locator('#mapStage').evaluate(el => el.getAnimations().length)).toBe(0)
})

test('the map eases between list and card in both directions and respects the motion switch', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/#components')
  await page.locator('html.ready').waitFor()
  await page.evaluate(() => document.fonts.ready)
  // Scrub the actual transition so the check does not depend on the test machine's frame rate.
  const sample = (trigger:string) => page.evaluate(selector => {
    const map = document.querySelector('#mapStage')!
    const before = map.getBoundingClientRect().width
    document.querySelector<HTMLElement>(selector)!.click()
    const animations = map.getAnimations()
    for (const animation of animations) {
      animation.pause()
      animation.currentTime = Number(animation.effect!.getTiming().duration) / 2
    }
    const middle = map.getBoundingClientRect().width
    for (const animation of animations) animation.finish()
    return { before, middle, after: map.getBoundingClientRect().width, count: animations.length }
  },trigger)
  const open = await sample('[data-entry=group-runner]')
  expect(open.before).toBeGreaterThan(open.middle)
  expect(open.middle).toBeGreaterThan(open.after)
  const close = await sample('#close')
  expect(close.before).toBeLessThan(close.middle)
  expect(close.middle).toBeLessThan(close.after)
  expect(close.after).toBeCloseTo(open.before)
  await page.locator('#motion').check()
  expect((await sample('[data-entry=group-runner]')).count).toBe(0)
  expect((await sample('#close')).count).toBe(0)
})
