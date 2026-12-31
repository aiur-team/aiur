import { expect, test, type Page } from '@playwright/test'
import { ratings } from './support/ratings'

test.use({ contextOptions: { reducedMotion: 'reduce' } })

const tile = (page: Page, id: string) => page.locator('#stackMap [data-stack-id="' + id + '"]')
const labels = (page: Page) => page.locator('#stackMap .mapChip > span:visible')
const buttons = (page: Page) => page.locator('#results #stackMap button.mapChip:visible')

test('bookmarks for apps on hold return to the public directory without opening a card', async ({ page }) => {
  for (const id of ['phone-app', 'watch-app']) {
    await page.goto('/#component/' + id)
    await expect(page).toHaveURL(/#components$/)
    await expect(page.locator('#finder')).toBeHidden()
    await expect(page.locator('#results [data-entry="group-testing"]')).toBeVisible()
    await page.locator('#results [data-entry="group-testing"]').click()
    await expect(page.locator('#stackMap [data-entry]:visible')).toHaveCount(ratings.length)
    await expect(page.locator(`[data-entry="${id}"], [data-id="${id}"], [data-stack-id="${id}"],
      a[href="#component/${id}"]`)).toHaveCount(0)
  }
})

test('the Aiur entry keeps a single readable name when the stack collapses', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#component/group-runner')
  await expect(page.locator('#componentName')).toHaveText('Runner')
  const entry = page.locator('#stackMap .stackEntry button')
  await entry.focus()
  for (const key of ['ArrowUp', 'ArrowDown', 'Home', 'End']) {
    const allowed = await entry.evaluate((el, key) =>
      el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })), key)
    expect(allowed, key + ' should retain its native action outside a toolbar').toBe(true)
  }
  await entry.hover()
  await expect(entry.locator('.stackName')).toBeVisible()
  await expect(entry).toHaveAccessibleName('Aiur')
  const rim = await entry.evaluate(el => {
    const style = getComputedStyle(el, '::after')
    return { content: style.content, field: style.backgroundImage }
  })
  expect(rim.content).not.toContain('Aiur')
  expect(rim.field).toContain('conic-gradient')
  await entry.click()
  await expect(page.locator('#componentName')).toHaveText('Aiur')
})

test('the circle and filters sit beside all components in one directory', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#components')
  await expect(buttons(page)).toHaveCount(ratings.length)
  await expect(page.locator('#catalogTitle')).toHaveText('Components')
  await expect(page.locator('#stackTitle, #stackActions, [data-density]')).toHaveCount(0)
  await expect(page.locator('#components')).not.toContainText(/\b76 tools\b/i)
  await expect(page.locator('#stackMap .stackLane h3')).toHaveText(['Understand', 'Plan', 'Build', 'Review', 'Ship'])
  await page.evaluate(() => document.fonts.ready)
  const stack = (await page.locator('#stackMap').boundingBox())!
  for (const selector of ['#mapStage', '#mapLegend', '#mapLevel']) {
    const control = (await page.locator(selector).boundingBox())!
    expect(control.x + control.width, selector).toBeLessThanOrEqual(stack.x + 1)
    expect(control.y, selector).toBeLessThan(stack.y + stack.height)
    expect(control.y + control.height, selector).toBeGreaterThan(stack.y)
  }

  const support = page.locator('#stackMap .stackSupport .stackPair')
  await expect(support).toHaveCount(2)
  await expect(support.first().locator('h3')).toHaveText(['Coordination', 'Resources'])
  await expect(support.last().locator('h3')).toHaveText(['Optimization', 'Shared services'])
  const dashboard = tile(page, 'dashboard'), runner = tile(page, 'group-runner')
  await dashboard.hover()
  await expect(dashboard).toHaveClass(/\bsource\b/)
  await expect(tile(page, 'request')).toHaveClass(/peer/)
  await expect(page.locator('#stackExample strong')).toHaveText('Dashboard')
  await expect(page.locator('#stackExample')).toContainText('Inspect a ticket')
  await expect(page.locator('#finder')).toBeHidden()
  await runner.click()
  await expect(page.locator('#componentName')).toHaveText('Runner')
  await expect(runner).toHaveAttribute('aria-expanded', 'true')
  await expect(tile(page, 'group-gateway')).toHaveClass(/peer/)
  await expect(tile(page, 'group-providers')).toHaveClass(/peer/)
  await expect(page.locator('.stackRail .lit:not([d=""])')).toHaveCount(2)
  await dashboard.hover()
  await expect(page).toHaveURL(/#component\/group-runner$/)
  await expect(page.locator('#componentName')).toHaveText('Runner')
  await expect(page.locator('#mapLegend')).toBeVisible()
  await expect(page.locator('#mapLevel')).toBeVisible()
  await page.locator('#close').click()
  await expect(page.locator('#stackMap .source')).toHaveCount(0)
  await expect(page.locator('#mapTip')).toBeHidden()
})

test('Updates checks sources through Workflows and routes new capabilities for review', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/?category=extend&level=4#components')
  const updates = page.getByRole('toolbar', {name:'Shared services'}).getByRole('button', {name:'Updates'})
  await tile(page, 'configuration').press('ArrowRight')
  await expect(updates).toBeFocused()
  await expect(page.locator('#stackExample')).toContainText('A provider adds agent messaging')
  for (const peer of ['group-workflow', 'research-spike', 'request']) await expect(tile(page, peer)).toHaveClass(/peer/)
  await updates.press('Enter')
  const card = page.getByRole('article', {name:'Updates'})
  await expect(card.locator('.unitCommands code')).toHaveText(['/aiur updates', 'aiur updates check'])
  await expect(card.locator('.edgeList a')).toHaveText(['Request', 'Research', 'Workflows'])
  await expect(card.locator('.unitDocs')).toHaveAttribute('href', '/docs/?group=updates#component-detail')
  await expect(page.getByRole('button', {name:'Previous component'})).toHaveAttribute('title', 'Previous — Setup')
  await page.getByRole('button', {name:'Next component'}).click()
  await expect(page.locator('#componentName')).toHaveText('Docs')
})

test('all five stage headings fit their lanes with and without a component card', async ({ page }) => {
  await page.goto('/#components')
  const headings = page.locator('#stackMap .stackLane h3:visible')
  const stages = ['Understand', 'Plan', 'Build', 'Review', 'Ship']
  await expect(headings).toHaveText(stages)
  await page.evaluate(() => document.fonts.ready)
  for (const selected of [false, true]) {
    if (selected) {
      await tile(page, 'group-runner').click()
      await expect(page.locator('#componentName')).toHaveText('Runner')
    }
    for (const width of [320, 360, 390, 540, 800, 826, 920, 1024, 1440]) {
      await page.setViewportSize({ width, height: 820 })
      const state = width + 'px ' + (selected ? 'compact' : 'expanded')
      await expect(headings, state).toHaveText(stages)
      const collisions = await headings.evaluateAll(nodes => nodes.filter(heading => {
        const lane = heading.parentElement!
        const bounds = lane.getBoundingClientRect()
        const icons = lane.querySelector('.stackItems')!.getBoundingClientRect()
        // A heading can fit its box while the word itself spills into the next lane.
        const range = new Range()
        range.selectNodeContents(heading)
        const text = range.getBoundingClientRect()
        return range.getClientRects().length !== 1 || !text.width || !text.height ||
          text.left < Math.max(0, bounds.left) - 1 ||
          text.right > Math.min(document.documentElement.clientWidth, bounds.right) + 1 ||
          text.top < bounds.top - text.height / 2 - 1 || text.bottom > bounds.bottom + 1 ||
          (text.bottom > icons.top + 1 && text.right > icons.left + 1)
      }).map(heading => heading.textContent))
      expect(collisions, state).toEqual([])
    }
  }
})

test('the stack bookmark opens Components and keyboard selection returns focus on Escape', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#stack')
  await expect(page).toHaveURL(/#components$/)
  await expect(page.locator('#catalogTitle')).toBeInViewport()
  const cli = tile(page, 'cli')
  await tile(page, 'dashboard').press('ArrowRight')
  await expect(cli).toBeFocused()
  await expect(cli).toHaveClass(/\bsource\b/)
  await expect(page.locator('#stackExample strong')).toHaveText('CLI')
  // CLI exposes the three operations used by this example.
  await expect(tile(page, 'group-runner')).toHaveClass(/peer/)
  await expect(tile(page, 'shared-contracts')).not.toHaveClass(/peer/)
  await page.keyboard.press('Space')
  await expect(page.locator('#componentName')).toHaveText('CLI')
  expect(await page.locator('#mapLinks .out').evaluateAll(paths => paths.map(p => p.getAttribute('data-to'))))
    .toEqual(['group-runner', 'pr-evidence-check', 'merge-queue'])
  await expect(page.locator('#close')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('#finder')).toBeHidden()
  await expect(cli).toBeFocused()
  await expect(cli).toHaveAttribute('aria-expanded', 'false')

  await tile(page, 'group-runner').press('ArrowDown')
  await expect(tile(page, 'workspace-manager')).toBeFocused()
  await page.keyboard.press('End')
  await expect(tile(page, 'artifact-bridge')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#component\/artifact-bridge$/)
  await expect(page.locator('#componentName')).toHaveText('Artifacts')
  const tabStops = await page.locator('#stackMap [role=toolbar]').evaluateAll(groups =>
    groups.map(group => group.querySelectorAll('button[tabindex="0"]').length))
  expect(tabStops).toEqual(Array(10).fill(1))
})

for (const source of ['circle', 'stack']) {
  test('Back restores both filters after opening a dimmed component from the ' + source, async ({ page }) => {
    await page.goto('/?category=ship&level=5#components')
    const ship = page.locator('#mapLegend [data-legend="ship"]')
    await expect(ship).toHaveAttribute('aria-pressed', 'true')
    const runner = source === 'circle'
      ? page.locator('#mapSvg .mapNode[data-id="group-runner"] circle')
      : tile(page, 'group-runner')
    await runner.click()
    await expect(page).toHaveURL('/#component/group-runner')
    await expect(page.locator('#mapLevel')).toHaveText('Determinism')
    await expect(page.locator('#componentName')).toHaveText('Runner')
    await page.goBack()
    await expect(page).toHaveURL(/\?category=ship&level=5#components$/)
    await expect(ship).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('#finder')).toBeHidden()
    await page.goForward()
    await expect(page.locator('#componentName')).toHaveText('Runner')
    await expect(ship).toHaveAttribute('aria-pressed', 'false')
  })
}

test.describe('in landscape', () => {
  test.use({ viewport: { width: 720, height: 330 }, hasTouch: true, isMobile: true })
  test('switching compact tiles by touch reveals the new card heading', async ({ page }) => {
    await page.goto('/#components')
    await page.evaluate(() => document.fonts.ready)
    await tile(page, 'group-runner').tap()
    await expect(page.locator('#componentName')).toHaveText('Runner')
    const dashboard = tile(page, 'dashboard')
    await dashboard.evaluate(el => el.scrollIntoView({ block: 'end' }))
    await dashboard.tap()
    await expect(page.locator('#componentName')).toHaveText('Dashboard')
    await expect(page.locator('#componentName')).toBeInViewport({ ratio: 1 })
  })
})

test('large text keeps filters, labels and header controls in the viewport', async ({ page }) => {
  await page.goto('/#components')
  await expect(labels(page)).toHaveCount(ratings.length)
  await page.evaluate(async () => {
    await document.fonts.ready
    document.documentElement.style.fontSize = '200%'
  })
  for (const width of [320, 390, 1040]) {
    await page.setViewportSize({ width, height: 900 })
    const clipped = await page.evaluate(() => {
      const screen = document.documentElement.clientWidth
      const nodes = document.querySelectorAll('#mast .controls, #mapLegend button, #mapLevel, #stackMap button')
      return [...nodes].filter(el => {
        const rect = el.getBoundingClientRect()
        return rect.left < -1 || rect.right > screen + 1 || el.scrollWidth > el.clientWidth + 1
      }).map(el => el.textContent?.trim() || el.className)
    })
    expect(clipped, 'width ' + width).toEqual([])
  }
})

for (const width of [320, 390, 826, 1440]) {
  test.describe('at ' + width + 'px', () => {
    test.use({ viewport: { width, height: 820 }, hasTouch: true, isMobile: width < 700 })
    test('the stack fits and keeps every component reachable while switching cards by touch', async ({ page }) => {
      await page.goto('/#components')
      await expect(labels(page)).toHaveCount(ratings.length)
      await page.evaluate(() => document.fonts.ready)
      const stack = page.locator('#stackMap')
      const expanded = (await stack.boundingBox())!
      const results = await stack.evaluate(section => {
        const visible = [...section.querySelectorAll<HTMLElement>('[data-stack-id]')]
        return {
          unique: new Set(visible.map(el => el.dataset.stackId)).size,
          split: visible.filter(el => {
            const name = el.querySelector('span')!.firstChild!
            return [...name.textContent!.matchAll(/[a-z]+/gi)].some(word => {
              const range = new Range()
              range.setStart(name, word.index!)
              range.setEnd(name, word.index! + word[0].length)
              return range.getClientRects().length > 1
            })
          }).map(el => el.dataset.stackId),
          clipped: visible.filter(el => el.scrollWidth > el.clientWidth + 1 ||
            el.scrollHeight > el.clientHeight + 1).map(el => el.dataset.stackId),
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
        }
      })
      expect(results).toEqual({ unique: ratings.length, split: [], clipped: [], overflow: false })

      await tile(page, 'group-gateway').tap()
      await expect(page.locator('#componentName')).toHaveText('Gateway')
      await expect(tile(page, 'group-runner')).toHaveClass(/peer/)
      await expect(page.locator('#mapBody')).toHaveClass(/\bhasCard\b/)
      await expect(buttons(page)).toHaveCount(ratings.length)
      await expect(labels(page)).toHaveText(['Aiur'])
      const compact = (await stack.boundingBox())!
      expect(compact.height).toBeLessThan(expanded.height)
      expect(compact.y + compact.height).toBeLessThanOrEqual((await page.locator('#finder').boundingBox())!.y + 1)

      const optimize = tile(page, 'configuration-optimizer')
      await expect(optimize).toHaveAccessibleName('Optimize')
      await optimize.tap()
      await expect(page.locator('#componentName')).toHaveText('Optimize')
      await expect(stack.locator('.source')).toHaveCount(1)
      await expect(optimize).toHaveAttribute('aria-expanded', 'true')
      await expect(page.locator('.mapNode[aria-current=true]')).toHaveAttribute('data-id', 'configuration-optimizer')
      await expect(page.locator('#stackMap [aria-expanded=true]')).toHaveAttribute('data-entry', 'configuration-optimizer')
      await page.locator('#close').tap()
      await expect(page).toHaveURL(/#components$/)
      await expect(labels(page)).toHaveCount(ratings.length)
      await expect(stack.locator('[aria-expanded=true]')).toHaveCount(0)
    })
  })
}

test('compact layers animate without grid offsets during close',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.goto('/#component/group-runner')
  const close=page.locator('#close')
  await expect(close).toBeVisible()
  await page.evaluate(()=>document.fonts.ready)
  const layout=await close.evaluate(el=>{
    el.click()
    const row=document.querySelector('#stackMap.reflowing [role=toolbar]')!
    return [getComputedStyle(row).position,getComputedStyle(row.querySelector('h3')!).margin]
  })
  expect(layout).toEqual(['absolute','0px'])
})

test('compact layers give the entire row to the component names',async({page})=>{
  for(const width of [360,390,420,492]){
    await page.setViewportSize({width,height:860})
    await page.goto('/#components')
    await page.evaluate(()=>document.fonts.ready)
    const bad=await page.locator('#stackMap [role=toolbar]').evaluateAll(rows=>rows.filter(row=>{
      const box=row.getBoundingClientRect()
      const title=row.querySelector('h3')!.getBoundingClientRect()
      const entries=row.querySelector('.stackItems')!.getBoundingClientRect()
      return Math.abs(title.top+title.height/2-box.top)>2 || entries.width<box.width-14 ||
        entries.top<title.bottom-1 || [...row.querySelectorAll('.stackName')].some(el=>el.scrollWidth>el.parentElement!.clientWidth+1)
    }).map(row=>row.getAttribute('aria-label')))
    expect(bad,String(width)).toEqual([])
  }
})
