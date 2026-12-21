import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { tools } from './support/groups'

test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }))

test('the runtime name and the directory lead to the six-category guide', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('AI Unit Runtime')
  await expect(page.locator('.yardTitle strong')).toHaveText('Open-source')
  await expect(page.locator('.yardTitle p')).toHaveText('Open-source machinery for your software factory')
  await expect(page.locator('#catalogTitle')).toHaveText('Components')
  await expect(page.locator('#components')).not.toContainText(/76 tools|44 groups|factory stack/i)
  await expect(page.locator('#catalogView, #stack, #nav a[href="#stack"]')).toHaveCount(0)
  await expect(page.locator('#mapLegend [data-legend=""]')).toHaveText(/All\s*44/)
  await expect(page.locator('input[type="search"], [role="search"], [role="searchbox"], #openSearch')).toHaveCount(0)
  const guide = page.locator('.mapHeading .guideLink')
  await expect(guide).toHaveAttribute('href', '/docs/')
  await expect(guide).toBeVisible()
  const [title, link] = await page.evaluate(() => ['#catalogTitle','.guideLink'].map(s => document.querySelector(s)!.getBoundingClientRect()))
  expect(link.left >= title.right || link.top >= title.bottom).toBe(true)
  await guide.click()
  await expect(page).toHaveURL(/\/docs\/$/)
  await page.waitForLoadState('load')
  const categories = page.getByRole('group', { name: 'Component categories' })
  await expect(categories.getByRole('button')).toHaveCount(6)
})

test('keyboard selection opens an inline proposal and Back preserves the category', async ({ page }) => {
  await page.goto('/#components')
  await expect(page.locator('#results .mapChip')).toHaveCount(44)
  await expect(page.locator('#mapLegend [data-family]')).toHaveText([/Plan/, /Orchestrate/, /Ship/, /Measure/, /Message/, /Integrate/])
  for (const [id, count] of Object.entries({ plan: 6, run: 8, ship: 6, usage: 6, connect: 6, extend: 12 })) {
    await expect(page.locator(`#stackMap .mapChip[data-family="${id}"]`)).toHaveCount(count)
  }
  const category = page.locator('#mapLegend [data-legend=connect]')
  const chip = page.locator('#results [data-entry="request"]')
  await category.press('Enter')
  await expect(page.locator('#results .mapChip:not([data-muted])')).toHaveCount(6)
  await expect(chip).toHaveAccessibleName('Request')
  await chip.press('Enter')
  const article = page.getByRole('article', { name: 'Request' })
  await expect(article).toBeInViewport()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(article.locator('code').first()).toHaveText('/aiur-request')
  await expect(article).toContainText(/Request.*Command/)
  await expect(article).not.toContainText(/or executor/i)
  await expect(article.locator('a[href^="/docs/"]')).toHaveCount(1)
  await expect(article.getByRole('link', { name: /Read more/ })).toHaveAttribute('href', '/docs/?group=request#component-detail')
  await expect(article.getByRole('button', { name: 'Close component' })).toBeFocused()
  await expect(page).toHaveURL(/\?category=connect#component\/request$/)
  await page.goBack()
  await expect(article).toBeHidden()
  await expect(page).toHaveURL(/\?category=connect#components$/)
  await expect(category).toHaveAttribute('aria-pressed', 'true')
  await chip.press('Space')
  await expect(chip).toBeVisible()
  await expect(chip.locator('span')).toBeHidden()
  await expect(chip).toHaveAttribute('aria-expanded', 'true')
  await article.getByRole('button', { name: 'Close component' }).click()
  await expect(category).toHaveAttribute('aria-pressed', 'true')
  await expect(chip).toBeVisible()
  await expect(chip).toBeFocused()
  await expect(chip).toHaveAttribute('aria-expanded', 'false')
  await expect(page).toHaveURL(/\?category=connect#components$/)
})

test('catalog motion keeps every icon unique and respects system motion changes',async ({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('/')
  const backdrop=page.locator('#drift')
  await expect(backdrop).toHaveAttribute('aria-hidden','true')
  for(const width of [1440,320,2560]){
    await page.setViewportSize({width,height:900})
    await expect.poll(()=>backdrop.evaluate(svg=>{
      const section=svg.parentElement!
      const tile=svg.querySelector('pattern')!
      const paths=[...tile.querySelectorAll('path')].map(p=>p.getAttribute('d'))
      const period=tile.width.baseVal.value
      const seconds=parseFloat(getComputedStyle(svg).animationDuration)
      // The return path stays off screen until the first instance has left.
      return {
        icons:new Set(paths).size,
        unique:paths.length===new Set(paths).size,
        wide:period>section.clientWidth+36,
        tall:tile.height.baseVal.value>=section.clientHeight,
        steady:period/seconds>=8&&period/seconds<=10,
        noScroll:document.documentElement.scrollWidth<=innerWidth
      }
    })).toEqual({icons:76,unique:true,wide:true,tall:true,steady:true,noScroll:true})
  }
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect(backdrop).toHaveCSS('animation-name','none')
  await page.emulateMedia({reducedMotion:'no-preference'})
  await expect(backdrop).toHaveCSS('animation-name','iconDrift')
})

test('the agent prompt remains independent of the selected component', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/#component/request')
  await expect(page.getByRole('article', { name: 'Request' })).toBeVisible()
  const section = page.locator('#discover'), copy = section.getByRole('button', { name: 'Copy prompt' })
  await expect(page.locator('footer, #motion')).toHaveCount(0)
  await expect(section.locator('p, a')).toHaveText(['Check out https://aiur.team and let me know how we might improve our workflow with software factory components.', 'Get started'])
  await expect(section.getByRole('link')).toHaveAttribute('href', '/docs/v1/quick-start')
  await expect(copy).toHaveText('')
  await copy.click()
  await expect(section.getByRole('status')).toHaveText('Copied')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(await section.locator('#ask').textContent())
  await page.setViewportSize({ width: 320, height: 680 })
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined }) })
  await copy.click()
  await expect(section.getByRole('textbox', { name: 'Copy this prompt' })).toBeFocused()
})

test('old workflow examples resolve to the same guide as the map', async ({ page }) => {
  await page.goto('/#components')
  await page.locator('#mapSvg [data-id="group-workflow"] circle').click()
  await expect(page).toHaveURL(/\/#component\/group-workflow$/)
  const link = page.getByRole('article').getByRole('link', { name: /Read more/ })
  await expect(link).toHaveAttribute('href', '/docs/?group=workflows#component-detail')
  for (const old of ['/?try=group-workflow#workflows', '/?try=group-workflow#example']) {
    await page.goto(old)
    await expect(page).toHaveURL(/\/#component\/group-workflow$/)
    await expect(link).toBeVisible()
  }
  await page.goto('/#component/group-commands')
  await expect(page).toHaveURL(/#component\/request$/)
  await expect(page.getByRole('article', { name: 'Request' })).toBeVisible()
})

test('the comparison table stays readable before the selector can handle a choice', async ({ page }) => {
  await page.route('**/assets/app.*.js', route => route.abort())
  await page.goto('/docs/v1/benchmark')
  await expect(page.getByRole('region', { name: 'Factory features' }).locator('tbody td a')).toHaveCount(52)
  await expect(page.getByRole('combobox', { name: 'Compare Aiur with' })).toBeDisabled()
})

test('workflow and comparison bookmarks now lead to the full guides on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#workflows', { waitUntil: 'commit' })
  await expect(page).toHaveURL(/\/docs\/v1\/verification$/)
  await expect(page.getByRole('heading', { level: 1, name: /Loops, graphs and verification/ })).toBeVisible()
  await page.goto('/#parallel-work', { waitUntil: 'commit' })
  await expect(page).toHaveURL(/\/docs\/v1\/verification#when-parallel-work-meets$/)
  await expect(page.locator('#when-parallel-work-meets')).toBeInViewport()
  await page.goto('/#compare', { waitUntil: 'commit' })
  await expect(page).toHaveURL(/\/docs\/v1\/benchmark#compare-documented-behavior$/)
  const comparison = page.getByRole('region', { name: 'Factory features' })
  await expect(comparison.locator('tbody td a')).toHaveCount(52)
  await page.getByRole('combobox', { name: 'Compare Aiur with' }).selectOption({ label: 'Gas Town' })
  await expect(comparison.getByRole('columnheader')).toHaveText(['Feature', 'Aiur', 'Gas Town'])
  await expect(comparison.locator('tbody td a')).toHaveCount(26)
})

test('one factory leads straight into the compact directory', async ({ page }) => {
  await page.goto('/#lifecycle')
  await expect(page).toHaveURL(/#top$/)
  await expect(page.locator('#mapSvg')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [[1024, 768], [1280, 720], [1366, 768], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height })
    const map = await page.locator('#mapSvg').boundingBox()
    expect(map!.width).toBeGreaterThan(350)
    expect(map!.y + map!.height).toBeLessThanOrEqual(height)
    expect(map!.width).toBeCloseTo(map!.height, 0)
  }
  await expect(page.locator('#factory > svg')).toHaveCount(1)
  await expect(page.locator('#lifecycle, #yardView, #assembly')).toHaveCount(0)
  await expect(page.locator('.hero + #components')).toHaveCount(1)
  const buildings = page.locator('#factory [data-chamber]')
  await expect(buildings).toHaveCount(12)
  for (const theme of ['dark','light']) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    const marks = await buildings.evaluateAll((nodes,tools) => nodes.map(node => {
      const badge = node.querySelector('use[href^="#yd-icon-"]')!
      const id = badge.getAttribute('href')!.slice(1)
      const icon = document.getElementById(id)!.querySelector('path')!
      const tool = tools[id.slice('yd-icon-'.length)]
      const chip = document.querySelector(`[data-entry="${tool.lead}"]`)!
      return {
        family: node.getAttribute('data-family'),
        matches: node.getAttribute('data-family') === chip.closest('[data-family]')!.getAttribute('data-family')
          && icon.getAttribute('d') === tool.path
          && chip.querySelector('path')!.getAttribute('d') === tools[tool.lead].path
          && getComputedStyle(badge).stroke === getComputedStyle(chip.querySelector('svg')!).color
      }
    }),tools)
    expect(marks.every(m => m.matches)).toBeTruthy()
    for (const family of ['plan','run','ship','usage','connect','extend']) {
      expect(marks.filter(m => m.family===family)).toHaveLength(2)
    }
  }
  await page.locator('.hero a[href="#components"]').click()
  await expect(page).toHaveURL(/#components$/)
  const chip = page.locator('[data-entry="group-runner"]')
  await expect(chip).toHaveAccessibleName('Runner')
  await expect(chip.locator('span')).toBeVisible()
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    const map = await page.locator('#mapStage').boundingBox()
    const results = await page.locator('#results').boundingBox()
    const title = await page.locator('#catalogTitle').boundingBox()
    const tags = await page.locator('#mapLegend').boundingBox()
    expect(map!.x + map!.width).toBeLessThan(results!.x)
    expect(title!.x + title!.width).toBeLessThan(results!.x)
    expect(tags!.x + tags!.width).toBeLessThan(results!.x)
    expect(tags!.y + tags!.height <= map!.y || tags!.y >= map!.y + map!.height).toBe(true)
  }
  await page.locator('[data-legend=run].family').click()
  await expect(chip.locator('span')).toBeVisible()
  await page.locator('.mapScale [data-filter-level="3"]').click()
  await expect(page.locator('#results .mapChip[data-muted]')).toHaveCount(44)
  await expect(page.locator('#results .empty')).toContainText('No matching components')
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.locator('.mapChip:not([data-muted])')).toHaveCount(44)
  await expect(page.locator('#mapLegend [data-legend=""]')).toBeFocused()
  await expect(page).toHaveURL(/\/#components$/)
})

test('category cross clears a filter without moving the map or the controls', async ({ page }) => {
  await page.goto('/#components')
  const legend = page.getByRole('group', { name: 'Show one category' })
  const ship = legend.locator('[data-legend="ship"]')
  const measure = legend.locator('[data-legend="usage"]')
  const layout = () => page.locator('#mapSvg, #catalogTitle, #mapLegend button').evaluateAll(nodes => nodes.map(node => {
    const { x, y, width, height } = node.getBoundingClientRect()
    return [x, y + scrollY, width, height].map(Math.round)
  }))
  await expect(legend.getByRole('button')).toHaveCount(7)
  await page.evaluate(() => document.fonts.ready)
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 844 })
    const initial = await layout()
    await expect(ship.locator('svg').last()).toBeHidden()
    await ship.click()
    await expect(ship).toHaveAccessibleName('Clear Ship filter')
    await expect(ship).toHaveAttribute('aria-pressed', 'true')
    await expect(ship.locator('svg').last()).toBeVisible()
    await expect(ship.locator('svg').first()).toBeHidden()
    expect(await layout()).toEqual(initial)
    await measure.click()
    await expect(measure).toHaveAccessibleName('Clear Measure filter')
    await expect(ship).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('#tally')).toHaveText('6 components')
    expect(await layout()).toEqual(initial)
    await measure.click()
    await expect(page.locator('#tally')).toHaveText('44 components')
    expect(await layout()).toEqual(initial)
  }
})

test('a category highlights matching components on the stack and map, and the link keeps it', async ({ page }) => {
  await page.goto('/#components')
  const chips = page.locator('#results .mapChip:not([data-muted])')
  await page.locator('#mapLegend [data-legend=ship]').click()
  await expect(chips).toHaveCount(6)
  await expect(chips.and(page.locator('[data-family=ship]'))).toHaveCount(6)
  await expect(page.locator('#mapSvg .mapNode.near')).toHaveCount(6)
  await expect(page.locator('#tally')).toHaveText('6 components')
  await expect(page).toHaveURL(/category=ship/)
  await page.reload()
  await expect(chips).toHaveCount(6)
  const queue = page.locator('#results [data-entry="merge-queue"]')
  await expect(queue.locator('span')).toBeVisible()
  await queue.click()
  await expect(page).toHaveURL(/\?category=ship#component\/merge-queue$/)
  await expect(page.getByRole('article', { name: 'Merge' }).locator('.levelName')).toHaveText('Code')
  await expect(queue).toBeVisible()
  await expect(queue.locator('span')).toBeHidden()
  await expect(page.locator('#mapLegend [data-legend=ship]')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(chips).toHaveCount(6)
  await expect(page.locator('#mapLegend [data-legend=ship]')).toHaveAttribute('aria-pressed', 'true')
  await expect(queue).toBeFocused()
  await expect(page.locator('#finder')).toBeHidden()
  await page.locator('#mapSvg .mapSector[data-legend=ship] text').click()
  await expect(chips).toHaveCount(44)
  await expect(page).toHaveURL(/\/#components$/)
})

test('mobile factory describes two machines and respects motion and menu preferences', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#factory-tour')
  await expect(page).toHaveURL(/#top$/)
  const factory = page.getByRole('img', { name: /Two gateways open as computers come online/ })
  await expect(factory.locator(':scope > svg')).toHaveAttribute('aria-hidden', 'true')
  await expect(factory.locator('[data-gateway] svg')).toHaveCount(2)
  const ids = await factory.locator('[data-gateway] [id]').evaluateAll(nodes => nodes.map(n => n.id))
  expect(new Set(ids).size).toBe(ids.length)
  await expect(page.getByRole('checkbox', { name: 'Reduce motion' })).toHaveCount(0)
  await expect(factory).toHaveClass(/still/)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(factory).not.toHaveClass(/still/)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(factory).toHaveClass(/still/)
  const menu = page.getByRole('button', { name: 'Menu' })
  await menu.click()
  await expect(menu).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('#nav a[href="/docs/"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('the standalone gateway switches between offline and online with reduced motion', async ({ page }) => {
  // Serve the local review controls against the public asset. The preview itself is not a production route.
  for (const file of ['index.html', 'preview.js']) {
    const path = fileURLToPath(new URL('../review/gateway/' + file, import.meta.url))
    await page.route('**/review/gateway/' + file, route => route.fulfill({ path }))
  }
  await page.goto('/review/gateway/index.html')
  const controls = page.getByRole('group', { name: 'Gateway preview' })
  const state = page.locator('#state')
  await expect(controls.getByRole('button', { name: 'Offline' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('img', { name: /Aiur Machine Gateway/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Download SVG' })).toHaveAttribute('href', '/images/gateway.svg')
  const hinge = page.locator('#mark .gw-hinge').first()
  const closed = await hinge.evaluate(node => getComputedStyle(node).transform)
  await controls.getByRole('button', { name: 'Online' }).click()
  await expect(state).toHaveText('Online')
  await expect(hinge).not.toHaveCSS('transform', closed)
  await controls.getByRole('button', { name: 'Offline' }).click()
  await expect(state).toHaveText('Offline')
  await expect(hinge).toHaveCSS('transform', closed)
})

test('docs, factory and theme remain available if the preview directory fails', async ({ page }) => {
  await page.route('**/directory.json', route => route.fulfill({ status: 503, body: 'Unavailable' }))
  await page.goto('/')
  await expect(page.locator('#directoryStatus')).toContainText('unavailable')
  await expect(page.locator('#stackMap')).toBeHidden()
  await expect(page.locator('#nav a[href="#stack"]')).toBeHidden()
  await expect(page.locator('#nav a[href="/docs/"]')).toBeVisible()
  await expect(page.locator('#directoryBody')).toBeHidden()
  await expect(page.locator('#copyPrompt')).toBeHidden()
  await expect(page.locator('#factory svg').first()).toBeVisible()
  await page.locator('#themeToggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('map dots pin a full tooltip without moving the page or needing another mousemove', async ({ page }) => {
  await page.goto('/#components')
  await page.evaluate(() => document.fonts.ready)
  const tip = page.locator('#mapTip')
  for (const [id, name] of [['group-discovery', 'Skills'], ['group-runner', 'Runner']]) {
    const dot = page.locator(`.mapNode[data-id="${id}"]`)
    if (id === 'group-runner') await expect(dot).not.toHaveClass(/near/)
    await dot.locator('circle').hover()
    await expect(tip.locator('strong')).toHaveText(name)
    const y = await page.evaluate(() => scrollY)
    await page.mouse.down()
    await page.mouse.up()
    expect.soft(await page.evaluate(() => scrollY)).toBe(y)
    expect.soft(await tip.isVisible()).toBe(true)
    expect.soft(await tip.locator('table').count()).toBe(id === 'group-discovery' ? 2 : 1)
    await expect(dot).toHaveAttribute('aria-current', 'true')
    await expect(page.locator('#componentName')).toHaveText(name)
  }
})

test('map dots outside the filtered choices can replace a pinned component', async ({ page }) => {
  await page.goto('/?category=ship#components')
  await expect(page.locator('#results .mapChip:not([data-muted])')).toHaveCount(6)
  const chip = page.locator('[data-entry="group-runner"]')
  await expect(chip).toHaveAttribute('data-muted')
  await page.locator('[data-id="merge-queue"] circle').click()
  await expect(page.locator('#componentName')).toHaveText('Merge')
  await page.locator('[data-id="group-runner"] circle').click()
  await expect(page.locator('#componentName')).toHaveText('Runner')
  await expect(chip).not.toHaveAttribute('data-muted')
  await expect(chip).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('#mapLegend [data-legend=""]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/\/#component\/group-runner$/)
  await page.keyboard.press('Escape')
  await expect(chip).toBeVisible()
  await expect(chip).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('#results .mapChip')).toHaveCount(44)
})

for (const target of ['center', 'outside']) {
  test(`map dots unpin on a blank ${target} click without outlining the graph`, async ({ page }) => {
    await page.goto('/#components')
    const map = page.locator('#mapSvg')
    await map.locator('[data-id="group-discovery"] circle').click()
    await expect(page.locator('#finder')).toBeVisible()
    if (target === 'center') await map.click()
    else await page.locator('#catalogTitle').click()
    await expect(page.locator('#finder')).toBeHidden()
    await expect(map.locator('.mapNode.on, [aria-current], #mapLinks :is(.in,.out)')).toHaveCount(0)
    await expect(page.locator('#mapTip')).toBeHidden()
    await expect(map).toHaveCSS('outline-width', '0px')
    await expect(page).toHaveURL(/#components$/)
  })
}

test('map dots keep keyboard focus after Enter so arrows continue exploring', async ({ page }) => {
  await page.goto('/#components')
  const node = page.locator('#mapSvg [data-id="group-runner"]')
  await node.focus()
  await page.keyboard.press('Enter')
  await expect(node).toHaveAttribute('aria-current', 'true')
  await expect(node).toBeFocused()
  await expect(node.locator('circle')).toHaveCSS('stroke-width', '4px')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.mapNode:focus')).toHaveCount(1)
  await expect(node).not.toBeFocused()
  await expect(node).toHaveAttribute('aria-current', 'true')
})

test('the catalog circle shows determinism and keyboard access to prerequisites', async ({ page }) => {
  await page.goto('/#components')
  const map = page.getByRole('group', { name: /Map of 44 components/ })
  await expect(map.locator('.mapNode')).toHaveCount(44)
  await expect(map.locator('.mapSector')).toHaveCount(6)
  await expect(map.locator('.mapNode[tabindex="0"]')).toHaveCount(1)
  // Check each ring, including levels that only occur on a secondary tool.
  const radii = await map.locator('.mapGuide:not(.mapBase)').evaluateAll(rows =>
    rows.map(row => Number(row.getAttribute('r'))))
  expect(radii).toHaveLength(5)
  for (let i = 0; i < radii.length; i++) {
    if (i) expect(radii[i]).toBeGreaterThan(radii[i - 1])
    const button = page.locator(`.mapScale [data-filter-level="${i + 1}"]`)
    await button.click()
    const distances = await map.locator('.mapNode.near').evaluateAll(nodes => nodes.map(node => {
      const id = node.getAttribute('data-id')
      const chip = document.querySelector(`#results [data-entry="${id}"]`)!
      const { e, f } = (node as SVGGraphicsElement).transform.baseVal.getItem(0).matrix
      return { radius: Math.round(Math.hypot(e, f)), band: Number(chip.getAttribute('data-band')) }
    }))
    expect(distances.length).toBeGreaterThan(0)
    expect(distances.length).toBe(await page.locator('#results .mapChip:not([data-muted])').count())
    expect(distances.every(d => d.radius === radii[i] && d.band === i)).toBe(true)
    await button.click()
  }

  const runner = map.locator('[data-id="group-runner"]')
  const card = page.locator('#mapTip')
  await runner.locator('circle').hover()
  await expect(card).toContainText('Runner')
  await expect(map.locator('#mapLinks path.in')).toHaveCount(6)
  await expect(map.locator('#mapLinks path.out')).toHaveCount(0)
  await expect(map.locator('.mapNode.near')).toHaveCount(7)
  await runner.locator('circle').click()
  await expect(runner).toHaveAttribute('aria-current', 'true')
  await expect(page.getByRole('article', { name: 'Runner' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.move(2, 2)
  await expect(map.locator('#mapLinks path.in')).toHaveCount(0)
  await expect(card).toBeHidden()
  await runner.focus()
  await page.keyboard.press('ArrowRight')
  await expect(runner).not.toBeFocused()
  await expect(card).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await expect(runner).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('article', { name: 'Runner' })).toBeVisible()
})

test('determinism sits with the category filters and leaves the circle keys clear', async ({ page }) => {
  await page.goto('/#components')
  const scale = page.getByRole('group', { name: 'Filter by determinism' })
  const picker = page.locator('.mapFilters').getByRole('combobox', { name: 'Determinism' })
  await expect(picker).toHaveText('Determinism')
  await expect(scale.getByText('Determinism', {exact: true})).toHaveCount(0)
  await expect(scale.getByRole('button')).toHaveCount(5)
  await page.evaluate(() => document.fonts.ready)
  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 880 })
    const filter = (await picker.boundingBox())!
    const ring = (await scale.boundingBox())!
    expect(filter.y + filter.height <= ring.y || ring.y + ring.height <= filter.y).toBe(true)
  }
})

test('filter by determinism and inspect the full proposed skill on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/?category=all#components')
  const shared = page.getByRole('button', { name: 'Shared', exact: true })
  await shared.click()
  await expect(shared).toHaveAttribute('aria-pressed', 'true')
  const matches = page.locator('#results .mapChip:not([data-muted])')
  const count = await matches.count()
  expect(count).toBeGreaterThan(0)
  await expect(matches.and(page.locator('[data-band="2"]'))).toHaveCount(count)
  await expect(page).toHaveURL(/level=3/)
  await page.reload()
  await expect(matches).toHaveCount(count)
  await shared.click()
  await expect(matches).toHaveCount(44)
  await page.locator('[data-entry="group-gateway"]').click()
  await expect(page.locator('#componentName')).toHaveText('Gateway')
  await expect(page.locator('#about code').first()).toContainText('/aiur-gateway')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})
