import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { tools } from './support/groups'
import { ratings } from './support/ratings'

test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }))

test('the runtime name and the directory lead to the six-category guide', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('AI Unit Runtime')
  await expect(page.locator('.yardTitle strong')).toHaveText('Open-source')
  await expect(page.locator('.yardTitle p')).toHaveText('Open-source machinery for your software factory')
  await expect(page.locator('#catalogTitle')).toHaveText('Components')
  await expect(page.locator('#components')).not.toContainText(/\d+ tools|\d+ groups|factory stack/i)
  await expect(page.locator('#catalogView, #stack, #nav a[href="#stack"]')).toHaveCount(0)
  await expect(page.locator('#mapLegend [data-legend=""]')).toHaveText('All ' + ratings.length)
  await expect(page.locator('input[type="search"], [role="search"], [role="searchbox"], #openSearch')).toHaveCount(0)
  const guide = page.locator('.mapHeading .guideLink')
  await expect(guide).toHaveAttribute('href', '/docs/')
  await expect(guide).toBeVisible()
  const [title, link] = await page.evaluate(() => ['#catalogTitle','.guideLink'].map(s => document.querySelector(s)!.getBoundingClientRect()))
  expect(link.left >= title.right || link.top >= title.bottom).toBe(true)
  await guide.click()
  await expect(page).toHaveURL(/\/docs\/$/)
  await page.waitForLoadState('load')
  await expect(page.locator('.catalog-family')).toHaveCount(6)
  await expect(page.locator('.atlas-card')).toHaveCount(ratings.length)
})

test('keyboard selection opens an inline proposal and Back preserves the category', async ({ page }) => {
  await page.goto('/#components')
  await expect(page.locator('#results .mapChip')).toHaveCount(ratings.length)
  await expect(page.locator('#mapLegend [data-family]')).toHaveText([/Plan/, /Orchestrate/, /Ship/, /Measure/, /Message/, /Integrate/])
  for (const [id, count] of Object.entries({ plan: 6, run: 9, ship: 7, usage: 7, connect: 6, extend: 13 })) {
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

test('the Aiur stack entry opens the same factory card as the center of the map', async ({ page }) => {
  await page.goto('/#components')
  const stack = page.locator('#stackMap')
  const chip = stack.getByRole('button', { name: 'Aiur', exact: true })
  const center = page.locator('#mapSvg [data-id=aiur]')
  await expect(chip).toHaveCount(1)
  await expect(stack.locator(':scope > .stackEntry > button[data-stack-id=aiur]')).toHaveAccessibleName('Aiur')
  await expect(stack.locator('[data-stack-id]').first()).toHaveAttribute('data-stack-id', 'aiur')
  await expect(chip.locator('.stackName')).toBeVisible()
  const interfaces = stack.getByRole('toolbar', { name: 'Interfaces' })
  await expect(interfaces).toBeVisible()
  const entry = (await chip.boundingBox())!
  expect(entry.y + entry.height).toBeLessThanOrEqual((await interfaces.boundingBox())!.y + 1)
  await expect(chip).toHaveClass(/aiurSpectrum/)
  await chip.press('Enter')
  await expect(page).toHaveURL('/#component/aiur')
  await expect(chip).toHaveAttribute('aria-expanded', 'true')
  await expect(stack.locator('.stackName:visible')).toHaveText(['Aiur'])
  await expect(center).toHaveAttribute('aria-current', 'true')
  const card = page.getByRole('article', { name: 'Aiur', exact: true })
  await expect(card.locator('.family')).toHaveText('Orchestrate')
  await expect(card.locator('.levelName')).toHaveText('Code-led')
  await expect(card.locator('.unitFeatures li')).toHaveText([/setup/, /defaults/, /optional tools/])
  await expect(card.locator('.unitCommands code')).toHaveText(['/aiur-init', 'aiur --help'])
  await expect(card.locator('.componentGraphic')).toHaveAccessibleName(/Input, Project.*Work, Setup.*Returns Factory/)
  await expect(card.locator('.edgeList [data-direction=out] a')).toHaveText(['CLI', 'Executor', 'Setup'])
  await expect(card.getByRole('link', { name: 'Read more about Aiur' })).toHaveAttribute('href', '/docs/?group=aiur#component-detail')
  await page.keyboard.press('Escape')
  await expect(chip).toBeFocused()
  await expect(chip).toHaveAttribute('aria-expanded', 'false')
  await center.locator('circle').click()
  await expect(card).toBeVisible()
  await expect(chip).toHaveAttribute('aria-expanded', 'true')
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
  const section = page.locator('#ask-agent'), copy = section.getByRole('button', { name: 'Copy prompt' })
  await expect(page.locator('#motion')).toHaveCount(0)
  const footer = page.getByRole('contentinfo')
  await expect(footer.locator('.wrap:not(.footer-bar) a')).toHaveText(['Build Aiur', 'Read more'])
  await expect(footer.locator('.footer-bar a')).toHaveText(['Docs', 'License', ''])
  await expect(footer.getByRole('link', { name: 'GitHub repository' })).toHaveAttribute('href', 'https://github.com/aiur-team/aiur')
  await expect(section.locator('.prompt p, a')).toHaveText(['Check out https://aiur.team and let me know how we might improve our workflow with software factory components.'])
  await expect(page.locator('#discover .primary')).toHaveAttribute('href', '/docs/')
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
          && icon.getAttribute('d') === tools[tool.lead].path
          && node.querySelector('title')?.textContent?.startsWith(tool.group + ' (')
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
  await expect(page.locator('#results .mapChip[data-muted]')).toHaveCount(ratings.length)
  await expect(page.locator('#results .empty')).toContainText('No matching components')
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.locator('.mapChip:not([data-muted])')).toHaveCount(ratings.length)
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
    await expect(page.locator('#tally')).toHaveText('7 components')
    expect(await layout()).toEqual(initial)
    await measure.click()
    await expect(page.locator('#tally')).toHaveText(ratings.length + ' components')
    expect(await layout()).toEqual(initial)
  }
})

test('a category highlights matching components on the stack and map, and the link keeps it', async ({ page }) => {
  await page.goto('/#components')
  const chips = page.locator('#results .mapChip:not([data-muted])')
  const shipping = ratings.filter(item => item.category === 'ship').length
  await page.locator('#mapLegend [data-legend=ship]').click()
  await expect(chips.and(page.locator('[data-entry=verify]'))).toHaveCount(1)
  await expect(chips).toHaveCount(shipping)
  await expect(chips.and(page.locator('[data-family=ship]'))).toHaveCount(shipping)
  await expect(page.locator('#mapSvg .mapNode.near')).toHaveCount(shipping)
  await expect(page.locator('#tally')).toHaveText(shipping + ' components')
  await expect(page).toHaveURL(/category=ship/)
  await page.reload()
  await expect(chips).toHaveCount(shipping)
  const queue = page.locator('#results [data-entry="merge-queue"]')
  await expect(queue.locator('span')).toBeVisible()
  await queue.click()
  await expect(page).toHaveURL(/\?category=ship#component\/merge-queue$/)
  await expect(page.getByRole('article', { name: 'Merge' }).locator('.levelName')).toHaveText('Code')
  await expect(queue).toBeVisible()
  await expect(queue.locator('span')).toBeHidden()
  await expect(page.locator('#mapLegend [data-legend=ship]')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(chips).toHaveCount(shipping)
  await expect(page.locator('#mapLegend [data-legend=ship]')).toHaveAttribute('aria-pressed', 'true')
  await expect(queue).toBeFocused()
  await expect(page.locator('#finder')).toBeHidden()
  await page.locator('#mapSvg .mapSector[data-legend=ship] text').click()
  await expect(chips).toHaveCount(ratings.length)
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
  await expect(page.locator('#discover #copyPrompt')).toBeVisible()
  await expect(page.locator('#discover #ask')).toContainText('improve our workflow')
  await expect(page.locator('footer #copyDonation')).toBeVisible()
  await expect(page.locator('#factory svg').first()).toBeVisible()
  await page.locator('#themeToggle').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('map dots pin a full tooltip without moving the page or needing another mousemove', async ({ page }) => {
  await page.goto('/#components')
  await page.evaluate(() => document.fonts.ready)
  const tip = page.locator('#mapTip')
  for (const [id, name] of [['group-discovery', 'Skills'], ['group-chat', 'Chat']]) {
    const dot = page.locator(`.mapNode[data-id="${id}"]`)
    if (id === 'group-chat') await expect(dot).not.toHaveClass(/near/)
    await dot.locator('circle').hover()
    await expect(tip.locator('strong')).toHaveText(name)
    const y = await page.evaluate(() => scrollY)
    await page.mouse.down()
    await page.mouse.up()
    expect.soft(await page.evaluate(() => scrollY)).toBe(y)
    expect.soft(await tip.isVisible()).toBe(true)
    expect.soft(await tip.locator('table').count()).toBe(2)
    await expect(dot).toHaveAttribute('aria-current', 'true')
    await expect(page.locator('#componentName')).toHaveText(name)
  }
})

test('map dots outside the filtered choices can replace a pinned component', async ({ page }) => {
  await page.goto('/?category=ship#components')
  await expect(page.locator('#results .mapChip:not([data-muted])')).toHaveCount(ratings.filter(item => item.category === 'ship').length)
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
  await expect(page.locator('#results .mapChip')).toHaveCount(ratings.length)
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

for (const width of [1360, 390]) {
  test('public Dashboard runs on the V1 rewrite without account data at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const outside: string[] = []
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.hostname === '127.0.0.1') return route.continue()
      outside.push(url.hostname)
      return route.abort()
    })
    await page.goto('/#dashboard')
    const section = page.locator('#dashboard')
    await expect(section).toBeVisible()
    await expect(section.getByRole('link', { name: 'Open dashboard' })).toHaveAttribute('href', '/dashboard/')
    await expect(section.getByRole('link', { name: 'Build Order' })).toHaveAttribute('href', '/docs/v1/build-order')
    await section.scrollIntoViewIfNeeded()
    const board = section.frameLocator('iframe')
    await expect(board.locator('.aiur-shell')).toBeVisible()
    await expect(board.locator('body')).toContainText(/Sample/i)
    await expect(board.getByRole('tab', { name: 'Kanban', exact: true })).toBeVisible()
    const count = board.locator('#history')
    await expect(count).toBeInViewport()
    await expect(count.locator('.compact')).toHaveText(/^\d+\/285$/)
    const dashboard = board.locator('.aiur-build')
    await expect(dashboard).toHaveAttribute('data-theme', 'dark')
    // Click the pinned control in place. Playwright's automatic centering would scroll off the build.
    const toggle = (await page.locator('#themeToggle').boundingBox())!
    const initialY = await page.evaluate(() => scrollY)
    for (const mode of ['light', 'dark']) {
      await page.mouse.click(toggle.x + toggle.width / 2, toggle.y + toggle.height / 2)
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
    if (await fixture.count()) {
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
    }
    expect(await board.locator('body').evaluate(el => el.scrollWidth <= window.innerWidth)).toBe(true)
    expect(outside).toEqual([])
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
      expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
    }
  })
}

test('read the same interactive build from docs and compare with the V0 reference', async ({ page }) => {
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
