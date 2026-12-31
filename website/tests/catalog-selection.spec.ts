import { expect, test } from '@playwright/test'
import { ratings } from './support/ratings'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

test('filters keep stack positions and only Aiur keeps its label when a card opens', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('aiur-group-view', 'icons'))
  await page.goto('/#components')
  const stack = page.locator('#results #stackMap')
  const names = stack.locator('.mapChip > span:visible')
  const shipping = ratings.filter(item => item.category === 'ship')
  const active = stack.locator('.mapChip:not([data-muted])')
  const merge = stack.getByRole('button', { name: 'Merge', exact: true })
  const positions = () => stack.locator('.mapChip').evaluateAll(chips => chips.map(chip => {
    const { x, y, width, height } = chip.getBoundingClientRect()
    return [x, y + scrollY, width, height].map(Math.round)
  }))
  await expect(page.locator('#catalogView')).toHaveCount(0)
  await expect(names).toHaveCount(ratings.length)
  await page.evaluate(() => document.fonts.ready)
  const start = await positions()
  await page.locator('#mapLegend [data-legend=ship]').click()
  await expect(active).toHaveCount(shipping.length)
  expect(await positions()).toEqual(start)
  for (const width of [320, 390, 820, 1024, 1280, 1440]) {
    await page.setViewportSize({width,height:820})
    await expect(names).toHaveCount(ratings.length)
    await merge.press('Space')
    await expect(page.locator('#componentName')).toHaveText('Merge')
    await expect(names).toHaveText(['Aiur'])
    await expect(stack.locator('.mapChip > svg:visible')).toHaveCount(ratings.length)
    await expect(merge).toHaveAttribute('aria-expanded','true')
    expect(await stack.evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
      document.documentElement.scrollWidth <= innerWidth), 'Compact stack at ' + width).toBe(true)
    await page.locator('#close').click()
    await expect(merge).toBeFocused()
    await expect(names).toHaveCount(ratings.length)
    await expect(active).toHaveCount(shipping.length)
  }
  await expect(page).toHaveURL(/category=ship#components$/)
  await page.reload()
  await expect(names).toHaveCount(ratings.length)
  await expect(active).toHaveCount(shipping.length)
})

test('determinism picker shares the circle filter, category and URL', async ({ page }) => {
  await page.goto('/?category=ship&level=5#components')
  const picker = page.getByRole('combobox', { name: 'Determinism' })
  const choices = page.getByRole('listbox')
  const scale = page.locator('.mapScale button')
  const ship = page.locator('#mapLegend [data-legend=ship]')
  await expect(picker).toHaveText('Code')
  await expect(picker).toHaveAttribute('aria-expanded', 'false')
  await expect(picker).toHaveAttribute('aria-controls', 'levelChoices')
  await expect(scale.last()).toHaveAttribute('aria-pressed', 'true')
  const queue = page.locator('#stackMap').getByRole('button', { name: 'Merge', exact: true })
  await expect(queue).toBeVisible()
  await picker.click()
  await expect(choices).toHaveAttribute('id', 'levelChoices')
  await expect(choices.getByRole('option')).toHaveText(['All levels', ...await scale.allTextContents()])
  await expect(choices.getByRole('option', { selected: true })).toHaveText('Code')
  await choices.getByRole('option', { name: 'Shared', exact: true }).click()
  await expect(choices).toBeHidden()
  await expect(picker).toHaveText('Shared')
  await expect(queue).toBeVisible()
  await expect(queue).toHaveAttribute('data-muted')
  await expect(scale.nth(2)).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/category=ship&level=3#components$/)
  await picker.click()
  await expect(choices.getByRole('option', { selected: true })).toHaveText('Shared')
  await choices.getByRole('option', { name: 'All levels' }).click()
  await expect(picker).toHaveText('Determinism')
  await expect(page).toHaveURL(/\?category=ship#components$/)
  await expect(ship).toHaveAttribute('aria-pressed', 'true')
  await expect(queue).not.toHaveAttribute('data-muted')
  await expect(page.locator('.mapScale [aria-pressed=true]')).toHaveCount(0)
  await scale.first().click()
  await expect(picker).toHaveText('Skill only')
  await ship.click()
  await expect(picker).toHaveText('Skill only')
  await expect(page).toHaveURL(/\?level=1#components$/)
  await page.reload()
  await expect(picker).toHaveText('Skill only')
  await scale.first().click()
  await expect(picker).toHaveText('Determinism')
  await expect(page.locator('.mapChip')).toHaveCount(ratings.length)
})

test('determinism keyboard navigation previews, cancels and commits one level', async ({ page }) => {
  await page.goto('/?category=ship&level=3#components')
  const picker = page.getByRole('combobox', { name: 'Determinism' })
  const choices = page.getByRole('listbox')
  const ring = page.locator('.mapScale [aria-pressed=true]')
  const preview = async (key: string, name: string) => {
    await page.keyboard.press(key)
    const option = choices.getByRole('option', { name, exact: true })
    await expect(option).toHaveAttribute('id', /.+/)
    await expect(picker).toHaveAttribute('aria-activedescendant', (await option.getAttribute('id'))!)
    await expect(picker).toBeFocused()
  }
  await expect(picker).toHaveText('Shared')
  await picker.press('ArrowDown')
  await expect(picker).toHaveAttribute('aria-expanded', 'true')
  await expect(choices).toBeVisible()
  await preview('Home', 'All levels')
  await preview('ArrowDown', 'Skill only')
  await expect(ring).toHaveText('Shared')
  await page.keyboard.press('Escape')
  await expect(choices).toBeHidden()
  await expect(picker).toHaveAttribute('aria-expanded', 'false')
  await expect(picker).not.toHaveAttribute('aria-activedescendant', /.+/)
  await expect(picker).toBeFocused()
  await expect(picker).toHaveText('Shared')
  await expect(page).toHaveURL(/category=ship&level=3#components$/)
  await page.keyboard.press('ArrowDown')
  await preview('End', 'Code')
  await preview('ArrowUp', 'Code-led')
  await page.keyboard.press('Enter')
  await expect(choices).toBeHidden()
  await expect(picker).toBeFocused()
  await expect(picker).toHaveText('Code-led')
  await expect(ring).toHaveText('Code-led')
  await expect(page).toHaveURL(/category=ship&level=4#components$/)
})

test.describe('small catalog controls', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 780 } })
  test('determinism icon clears only the active level with touch or keyboard', async ({ page }) => {
    await page.goto('/?category=ship#components')
    const picker = page.getByRole('combobox', { name: 'Determinism' })
    const clear = page.getByRole('button', { name: 'Clear determinism filter' })
    const icon = page.locator('.levelPicker [data-glyph=adjustments-horizontal]')
    const pill = page.locator('.levelPicker')
    await expect(page.locator('#mapLegend [data-legend=ship]')).toHaveAttribute('aria-pressed', 'true')
    await expect(clear).toBeHidden()
    await expect(icon).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const origin = await pill.boundingBox()
    await picker.tap()
    await page.getByRole('option', { name: 'Shared', exact: true }).tap()
    await expect(picker).toHaveText('Shared')
    await expect(icon).toBeHidden()
    expect((await pill.boundingBox())!.width).toBe(origin!.width)
    await clear.tap()
    await expect(icon).toBeVisible()
    await expect(picker).toHaveText('Determinism')
    await expect(page).toHaveURL(/\?category=ship#components$/)
    await expect(page.getByRole('button', { name: 'Merge', exact: true })).toBeVisible()
    await page.locator('[data-filter-level="5"]').tap()
    await expect(picker).toHaveText('Code')
    await picker.press('Tab')
    await expect(clear).toBeFocused()
    await clear.press('Enter')
    await expect(picker).toBeFocused()
    await expect(picker).toHaveText('Determinism')
    await expect(clear).toBeHidden()
    await expect(page.locator('#mapLegend [data-legend=ship]')).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL(/\?category=ship#components$/)
    await expect(page.locator('.mapScale [aria-pressed=true]')).toHaveCount(0)
  })
})

test('determinism controls fit with the category filters and keep keyboard focus visible', async ({ page }) => {
  await page.goto('/#components')
  const picker = page.getByRole('combobox', { name: 'Determinism' })
  const title = page.getByRole('heading', { name: 'Components', exact: true })
  const key = page.getByRole('button', { name: 'Shared', exact: true })
  await expect(title).toHaveAttribute('id', 'catalogTitle')
  await expect(key).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  for (const [width,height] of [[320,710],[390,844],[667,375],[812,375],[844,390],[820,840],[1080,840],[1440,840]]) {
    await page.setViewportSize({ width, height })
    await page.locator('#components').evaluate(el => el.scrollIntoView({ block: 'start' }))
    const filter = (await picker.boundingBox())!
    const overlaps = await page.locator('#catalogTitle, #mapLegend button').evaluateAll((elements, picker) =>
      elements.some(el => {
        const rect = el.getBoundingClientRect()
        return rect.right > picker.x && rect.left < picker.x + picker.width &&
          rect.bottom > picker.y && rect.top < picker.y + picker.height
      }), filter)
    expect(overlaps, 'Determinism overlaps category controls at ' + width).toBe(false)
    expect(filter.x + filter.width).toBeLessThanOrEqual(width)
    await picker.click()
    const menu = page.getByRole('listbox')
    await expect(menu).toBeInViewport({ ratio: 1 })
    expect(await menu.evaluate(el => el.scrollHeight <= el.clientHeight), `all levels at ${width}×${height}`).toBe(true)
    const options = (await menu.boundingBox())!
    const centered = filter.x + (filter.width - options.width) / 2
    if (centered >= 12 && centered + options.width <= width - 12) expect(options.x).toBeCloseTo(centered, 0)
    else expect(options.x < filter.x && options.x + options.width > filter.x + filter.width).toBe(true)
    await expect(page.getByRole('option', { name: 'Code', exact: true })).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Escape')
  }
  await expect(picker).toBeFocused()
  await expect(picker).toHaveCSS('outline-style', 'solid')
  await key.hover()
  await expect(key).toHaveCSS('text-decoration-line', 'none')
  await key.press('Space')
  await expect(key).toBeFocused()
  await expect(key).toHaveCSS('outline-style', 'solid')
  await expect(key).toHaveCSS('text-decoration-line', 'none')
  await expect(picker).toHaveText('Shared')
})

test('the overview suggests one starting point per category until a visitor explores', async ({ page }) => {
  await page.goto('/#components')
  const starters = page.locator('.mapChip[data-starter]')
  const glow = () => page.locator('.mapChip').evaluateAll(nodes => nodes.filter(node =>
    getComputedStyle(node, '::before').boxShadow !== 'none').map(node => node.getAttribute('aria-label')).sort())
  const names = ['Priorities', 'Runner', 'Release', 'Analytics', 'Chat', 'Dashboard'].sort()
  await expect(starters).toHaveCount(6)
  expect(await starters.evaluateAll(nodes => new Set(nodes.map(el => el.getAttribute('data-family'))).size)).toBe(6)
  expect(await glow()).toEqual(names)
  const runner = page.getByRole('button', {name: 'Runner', exact: true})
  await expect(runner).toHaveAccessibleDescription(/Suggested starting point/)
  await runner.focus()
  await expect(page.locator('#mapTip .starterHint')).toHaveText('Suggested starting point')
  expect(await glow()).toEqual([])
  await page.keyboard.press('Enter')
  await expect(page.locator('#componentName')).toHaveText('Runner')
  expect(await glow()).toEqual([])
  await page.keyboard.press('Escape')
  const picker = page.getByRole('combobox', { name: 'Determinism' })
  await picker.focus()
  expect(await glow()).toEqual(names)
  await page.locator('.mapNode[data-id=group-runner] circle').hover()
  expect(await glow()).toEqual([])
  await page.mouse.move(1, 1)
  // A scrollable preview stays open briefly so a pointer can cross to it.
  await expect.poll(glow).toEqual(names)
  await page.locator('#mapLegend [data-legend=plan]').click()
  expect(await glow()).toEqual([])
  await page.locator('#mapLegend [data-legend=""]').click()
  await page.locator('[data-filter-level="5"]').click()
  expect(await glow()).toEqual([])
  await page.locator('[data-filter-level="5"]').click()
  await picker.click()
  await page.getByRole('option', { name: 'Shared', exact: true }).click()
  expect(await glow()).toEqual([])
  await page.getByRole('button', { name: 'Clear determinism filter' }).click()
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
  const sources = await page.locator('#results .mapChip:not([data-muted])').evaluateAll(chips => chips.map(c => c.getAttribute('data-entry')))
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
    const categories = page.locator('#mapLegend button[data-family]')
    await expect(categories).toHaveCount(6)
    // The light theme's foreground colors are the deeper shades of each family.
    const shades = await categories.evaluateAll(buttons => buttons.map(b => getComputedStyle(b).color))
    if (theme === 'dark') await page.locator('#themeToggle').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)

    const selected = await categories.evaluateAll(buttons => buttons.map(button => {
      const family = button.getAttribute('data-family')
      // Use the first ordinary tile per category. The factory entry spans all six colors.
      const chip = document.querySelector<HTMLButtonElement>(`#stackMap [role=toolbar] .mapChip[data-family="${family}"]`)!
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
    const entry = page.locator('.stackEntry [data-entry=aiur]')
    await entry.click()
    const icon = page.locator('#finder .unitIcon.aiurSpectrum')
    await expect(icon).toBeVisible()
    await expect(icon.locator('path')).toHaveAttribute('d', (await entry.locator('path').getAttribute('d'))!)
    expect(await icon.evaluate(el => getComputedStyle(el, '::after').backgroundImage)).toContain('gradient(')
    await expect(page.locator('.mapHeading a')).toHaveCount(0)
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
    const shade = await page.locator('#mapLegend button[data-family=run]').evaluate(el => {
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
  await expect(chip).toBeVisible()
  await expect(chip).toHaveAttribute('aria-expanded', 'true')
  await expect(chip.locator('span')).toBeHidden()
  await expect(page.locator('.mapChip.related')).toHaveCount(10)
  await expect(page.locator('.mapChip.related[data-entry=donate]')).toHaveCount(1)
  await page.locator('.mapNode.linked circle').first().hover()
  await expect(page.locator('#componentName')).toHaveText('Runner')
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

test('the map eases between stack and card in both directions and respects reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/#components')
  await page.locator('html.ready').waitFor()
  await page.evaluate(() => document.fonts.ready)
  // Scrub the actual transition so the check does not depend on the test machine's frame rate.
  const sample = (trigger:string) => page.evaluate(selector => {
    const map = document.querySelector('#mapStage')!
    const runner = document.querySelector('#stackMap [data-stack-id=group-runner] svg')!
    const stackY = () => runner.getBoundingClientRect().top
    const before = map.getBoundingClientRect().width
    const startY = stackY()
    document.querySelector<HTMLElement>(selector)!.click()
    const animations = [...map.getAnimations(), ...runner.getAnimations()]
    for (const animation of animations) {
      animation.pause()
      animation.currentTime = Number(animation.effect!.getTiming().duration) / 2
    }
    const middle = map.getBoundingClientRect().width
    const midY = stackY()
    for (const animation of animations) animation.finish()
    return { before, middle, after: map.getBoundingClientRect().width, count: animations.length,
      startY, midY, endY: stackY() }
  },trigger)
  const open = await sample('[data-entry=group-runner]')
  expect(open.before).toBeGreaterThan(open.middle)
  expect(open.middle).toBeGreaterThan(open.after)
  expect(open.startY).toBeGreaterThan(open.midY)
  expect(open.midY).toBeGreaterThan(open.endY)
  const close = await sample('#close')
  expect(close.before).toBeLessThan(close.middle)
  expect(close.middle).toBeLessThan(close.after)
  expect(close.startY).toBeLessThan(close.midY)
  expect(close.midY).toBeLessThan(close.endY)
  expect(close.after).toBeCloseTo(open.before)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect((await sample('[data-entry=group-runner]')).count).toBe(0)
  expect((await sample('#close')).count).toBe(0)
})
