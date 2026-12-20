import { expect, test } from '@playwright/test'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

test('determinism picker shares the circle filter, category and URL', async ({ page }) => {
  await page.goto('/?category=ship&level=5#components')
  const picker = page.getByRole('combobox', { name: 'Determinism' })
  const scale = page.locator('.mapScale button')
  const query = page.getByRole('searchbox')
  const ship = page.locator('#mapLegend [data-legend=ship]')
  await expect(picker).toHaveValue('5')
  await expect(picker.locator('option')).toHaveText(['All levels', ...await scale.allTextContents()])
  await expect(scale.last()).toHaveAttribute('aria-pressed', 'true')
  await query.fill('merge queue')
  const queue = page.getByRole('button', { name: 'Merge Queue', exact: true })
  await expect(queue).toBeVisible()
  await picker.selectOption({ label: 'Shared' })
  await expect(queue).toBeHidden()
  await expect(scale.nth(2)).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/category=ship&level=3#components$/)
  await picker.selectOption({ label: 'All levels' })
  await expect(page).toHaveURL(/\?category=ship#components$/)
  await expect(ship).toHaveAttribute('aria-pressed', 'true')
  await expect(query).toHaveValue('merge queue')
  await expect(queue).toBeVisible()
  await expect(page.locator('.mapScale [aria-pressed=true]')).toHaveCount(0)
  await query.clear()
  await scale.first().click()
  await expect(picker).toHaveValue('1')
  await ship.click()
  await expect(picker).toHaveValue('1')
  await expect(page).toHaveURL(/\?level=1#components$/)
  await page.reload()
  await expect(picker).toHaveValue('1')
  await scale.first().click()
  await expect(picker).toHaveValue('0')
  await expect(page.locator('.mapChip')).toHaveCount(78)
})

test.describe('small catalog controls', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 780 } })
  test('determinism icon clears only the active level with touch or keyboard', async ({ page }) => {
    await page.goto('/?category=ship#components')
    const picker = page.getByRole('combobox', { name: 'Determinism' })
    const clear = page.getByRole('button', { name: 'Clear determinism filter' })
    const icon = page.locator('.levelPicker [data-glyph=adjustments-horizontal]')
    const search = page.getByRole('searchbox')
    await search.fill('merge queue')
    await expect(clear).toBeHidden()
    await expect(icon).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const origin = await picker.boundingBox()
    await picker.selectOption({ label: 'Shared' })
    await expect(icon).toBeHidden()
    expect((await picker.boundingBox())!.width).toBe(origin!.width)
    await clear.tap()
    await expect(icon).toBeVisible()
    await expect(picker).toHaveValue('0')
    await expect(page.getByRole('button', { name: 'Merge Queue', exact: true })).toBeVisible()
    await page.locator('[data-filter-level="5"]').tap()
    await picker.press('Tab')
    await expect(clear).toBeFocused()
    await clear.press('Enter')
    await expect(picker).toBeFocused()
    await expect(picker).toHaveValue('0')
    await expect(search).toHaveValue('merge queue')
    await expect(page).toHaveURL(/\?category=ship#components$/)
    await expect(page.locator('.mapScale [aria-pressed=true]')).toHaveCount(0)
  })
})

test('determinism controls fit beside search and keep keyboard focus visible', async ({ page }) => {
  await page.goto('/#components')
  const picker = page.getByRole('combobox', { name: 'Determinism' })
  const key = page.getByRole('button', { name: 'Shared', exact: true })
  await expect(key).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  for (const width of [320, 390, 820, 1080, 1440]) {
    await page.setViewportSize({ width, height: 840 })
    const field = (await page.locator('#openSearch').boundingBox())!
    const filter = (await picker.boundingBox())!
    expect(field.x + field.width).toBeLessThan(filter.x)
    expect(Math.abs(field.y + field.height / 2 - filter.y - filter.height / 2)).toBeLessThan(1)
    expect(filter.x + filter.width).toBeLessThanOrEqual(width)
  }
  await page.getByRole('searchbox').press('Tab')
  await expect(picker).toBeFocused()
  await expect(picker).toHaveCSS('outline-style', 'solid')
  await key.hover()
  await expect(key).toHaveCSS('text-decoration-line', 'none')
  await key.press('Space')
  await expect(key).toBeFocused()
  await expect(key).toHaveCSS('outline-style', 'solid')
  await expect(key).toHaveCSS('text-decoration-line', 'none')
  await expect(picker).toHaveValue('3')
})

test('the overview suggests one starting point per category until a visitor explores', async ({ page }) => {
  await page.goto('/#components')
  const starters = page.locator('.mapChip[data-starter]')
  const glow = () => page.locator('.mapChip').evaluateAll(nodes => nodes.filter(node =>
    getComputedStyle(node, '::before').boxShadow !== 'none').map(node => node.getAttribute('aria-label')))
  const names = ['Build Order', 'Agent Runner', 'Release Manager', 'Analytics', 'Shared Chat', 'Dashboard']
  await expect(page.locator('.mapGroup:has([data-starter])')).toHaveCount(6)
  expect(await glow()).toEqual(names)
  const runner = page.getByRole('button', {name: 'Agent Runner', exact: true})
  await expect(runner).toHaveAccessibleDescription(/Suggested starting point/)
  await runner.focus()
  await expect(page.locator('#mapTip .starterHint')).toHaveText('Suggested starting point')
  expect(await glow()).toEqual([])
  await page.keyboard.press('Enter')
  await expect(page.locator('#componentName')).toHaveText('Agent Runner')
  await expect(starters.first()).toBeHidden()
  await page.keyboard.press('Escape')
  await page.locator('#libraryQuery').focus()
  expect(await glow()).toEqual(names)
  await page.locator('.mapNode[data-id=group-runner] circle').hover()
  expect(await glow()).toEqual([])
  await page.mouse.move(1, 1)
  expect(await glow()).toEqual(names)
  await page.locator('#mapLegend [data-legend=plan]').click()
  expect(await glow()).toEqual([])
  await page.locator('#mapLegend [data-legend=""]').click()
  await page.locator('[data-filter-level="5"]').click()
  expect(await glow()).toEqual([])
  await page.locator('[data-filter-level="5"]').click()
  await page.locator('#libraryQuery').fill('dashboard')
  expect(await glow()).toEqual([])
  await page.locator('#libraryQuery').clear()
  expect(await glow()).toEqual(names)
})

test('starter light follows changes to the system motion preference', async ({ page }) => {
  await page.goto('/#components')
  const chip = page.locator('[data-entry="group-runner"]')
  const motion = () => chip.evaluate(el => getComputedStyle(el, '::before').animationName)
  expect(await motion()).toBe('none')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(motion).toBe('starterGlow')
  expect(await chip.evaluate(el => getComputedStyle(el, '::before').animationDuration)).toBe('8s')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(motion).toBe('none')
  expect(await chip.evaluate(el => getComputedStyle(el, '::before').boxShadow)).not.toBe('none')
})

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

test('hovering a dot fills just its own icon tile in All and a category', async ({ page }) => {
  await page.goto('/#components')
  const dot = page.locator('.mapNode[data-id=group-runner] circle')
  const tile = page.locator('.mapChip[data-entry=group-runner]')
  for (const category of ['', 'run']) {
    if (category) await page.locator('#mapLegend [data-legend=run]').click()
    await dot.hover()
    await expect(tile.locator('svg')).toHaveCSS('stroke', 'rgb(255, 255, 255)')
    const shade = await page.locator('.mapGroup[data-family=run] h3').evaluate(el => {
      (el as HTMLElement).style.colorScheme = 'light'
      return getComputedStyle(el).color
    })
    await expect(tile).toHaveCSS('background-color', shade)
    await expect(page.locator('.mapChip.on')).toHaveCount(1)
    const others = page.locator('.mapChip.related svg')
    expect(await others.count()).toBeGreaterThan(0)
    expect(await others.evaluateAll(icons => icons.every(i => getComputedStyle(i).stroke !== 'rgb(255, 255, 255)'))).toBe(true)
    await tile.hover()
    await expect(tile.locator('svg')).toHaveCSS('stroke', 'rgb(255, 255, 255)')
    await page.mouse.move(1, 1)
    await expect(tile.locator('svg')).not.toHaveCSS('stroke', 'rgb(255, 255, 255)')
  }
})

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

test('the map eases between list and card in both directions and respects reduced motion', async ({ page }) => {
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
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect((await sample('[data-entry=group-runner]')).count).toBe(0)
  expect((await sample('#close')).count).toBe(0)
})
