import { expect, test, type Page } from '@playwright/test'

const chapter = (page:Page,key:string) => page.locator('#' + key)
const fold = (page:Page,key:string) => chapter(page,key).locator('.step-toggle')

test('factory overview starts closed and connects each component to its guide', async ({ page }) => {
  await page.goto('./v1/overview')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How Aiur works')
  await expect(page.getByRole('tab')).toHaveText(['Full factory','Partial','Simple'])
  await expect(page.locator('.journey .step-toggle[aria-expanded=false]')).toHaveCount(9)
  const links = page.locator('.journey .tool-chip')
  await expect(links).toHaveCount(45)
  const urls = await links.evaluateAll(list => list.map(node => node.getAttribute('href')))
  expect(new Set(urls).size).toBe(45)
  expect(urls).toContain('/docs/donate')
  await expect(chapter(page,'handoff').getByRole('link',{name:'Chat',exact:true})).toBeVisible()
  await fold(page,'handoff').click()
  const step = chapter(page,'handoff')
  await expect(step.locator('.protocol')).toBeVisible()
  await expect(step.getByRole('columnheader').first()).toBeVisible()
  await expect(step.locator('table')).toContainText('Immediate')
  await expect(step.locator('.actors')).toHaveText('FlightEvent busControls')
  await expect(step.locator('.example-commands code')).toHaveText(['aiur ticket show', 'aiur workflow plan'])
  await step.getByText('A push is unrelated or repeated').click()
  await expect(step.locator('.recovery p')).toBeVisible()
  await expect(page).toHaveURL(/#handoff$/)
  await page.reload()
  await expect(fold(page,'handoff')).toHaveAttribute('aria-expanded','true')
  await fold(page,'handoff').click()
  await expect(fold(page,'handoff')).toHaveAttribute('aria-expanded','false')
  await expect(page).not.toHaveURL(/#handoff$/)
  await chapter(page,'launch').getByRole('link', { name: 'Runner',exact:true }).click()
  await expect(page.locator('#brief-title')).toHaveText('Runner')
})

test('factory overview explains each chip in the step, on hover and to screen readers', async ({page}) => {
  await page.goto('./v1/overview')
  for (const [tab, count] of [['Full factory',45], ['Partial',12], ['Simple',5]] as const) {
    await page.getByRole('tab',{name:tab,exact:true}).click()
    const stages = page.locator('.journey .stage')
    await expect(stages.locator('.tool-chip')).toHaveCount(count)
    for (const stage of await stages.all()) {
      await stage.locator('.step-toggle').click()
      await stage.locator('.component-notes summary').click()
      const notes = stage.locator('.component-notes dd')
      await expect(notes.first()).toBeVisible()
      const hints = await stage.locator('.tool-chip').evaluateAll(links => links.map(link => ({
        title: link.getAttribute('title'),
        description: link.getAttribute('aria-description')
      })))
      const captions = await notes.allTextContents()
      expect(captions.length).toBe(hints.length)
      for (const [i, caption] of captions.entries()) {
        expect(caption.trim()).not.toBe('')
        expect(hints[i].title).toBe(caption)
        expect(hints[i].description).toContain(caption)
      }
    }
  }
})

test.describe('factory overview without JavaScript', () => {
  test.use({ javaScriptEnabled:false })
  test('links directly to the pre-rendered CLI table', async ({page}) => {
    await page.goto('./v1/overview')
    const href = await chapter(page,'review').locator('.example-commands a').getAttribute('href')
    expect(href).toBe('/docs/components/cli#cli-reference')
    await page.goto(href!)
    await expect(page.locator('#cli-reference')).toBeInViewport()
    await expect(page.locator('#cli-reference tbody')).toContainText('aiur ticket show')
  })
})

test('factory overview preserves a shareable route and never dispatches work on the simple path', async ({page}) => {
  await page.goto('./v1/overview')
  const tabs = page.getByRole('tab')
  await tabs.first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected','true')
  await expect(page.locator('.step-toggle')).toHaveCount(3)
  await expect(page.locator('.route-prompt')).toContainText('drifting')
  await page.keyboard.press('End')
  await expect(tabs.nth(2)).toHaveAttribute('aria-selected','true')
  await expect(page.locator('.route-prompt')).toContainText('Why is Flight waiting?')
  await expect(page.locator('.step-toggle')).toHaveCount(2)
  await expect(page.locator('.journey a[href*="runner"]')).toHaveCount(0)
  await fold(page,'explain').click()
  await expect(page).toHaveURL(/\?route=simple#explain$/)
  await page.reload()
  await expect(fold(page,'explain')).toHaveAttribute('aria-expanded','true')
  await tabs.first().click()
  await expect(fold(page,'setup')).toHaveAttribute('aria-expanded','false')
  await page.goBack()
  await expect(fold(page,'explain')).toHaveAttribute('aria-expanded','true')
})

test('factory overview search opens the matching step even from another tab', async ({ page }) => {
  await page.goto('./v1/quick-start')
  for(const [term, step, tab] of [
    ['Unblock Flight','handoff','Full factory'],
    ['Reproduce the drift','reproduce','Partial'],
    ['Explain the wait','explain','Simple']
  ]){
    await page.keyboard.press('Control+k')
    const search=page.locator('#localsearch-input')
    await search.fill(term)
    const result=page.locator('.VPLocalSearchBox a.result').filter({hasText:term})
    // VitePress fetches and parses the locale index on first search.
    // Wait for a real result, including on a busy runner with a cold cache.
    await expect(result).toBeVisible({ timeout: step==='handoff' ? 15_000 : 5_000 })
    if (step==='reproduce') {
      await expect(result).toHaveClass(/selected/)
      await search.press('Enter')
    } else await result.click()
    await expect(page.getByRole('tab',{selected:true})).toHaveText(tab)
    await expect(fold(page,step)).toHaveAttribute('aria-expanded','true')
    await expect(fold(page,step)).toBeInViewport()
    await expect(page.locator('.step-toggle[aria-expanded=true]')).toHaveCount(1)
  }
})

test('a link into a review opens just that step and preserves the reader mode', async ({page}) => {
  await page.goto('./v1/overview?view=agent#review')
  await expect(fold(page,'review')).toHaveAttribute('aria-expanded','true')
  await expect(page.locator('.stage.expanded')).toHaveCount(1)
  await expect(chapter(page,'review').locator('.recovery p')).toBeVisible()
  await expect(chapter(page,'review').getByRole('link',{name:'Review',exact:true}))
    .toHaveAttribute('href','/docs/?group=review&view=agent#component-detail')
  await chapter(page,'review').getByRole('link',{name:'Planned CLI'}).click()
  await expect(page.locator('#cli-reference')).toBeInViewport()
  await expect(page).toHaveURL(/components\/cli\?view=agent#cli-reference$/)
})

test('factory examples distinguish recording from diagnosis and comparison', async ({page}) => {
  for(const [name,goal,example] of [
    ['analytics','Record when a build pauses','Record editor starts'],
    ['optimize','Investigate why ready jobs waited','Investigate failed editor loads'],
    ['experiments','Compare checkout times','Compare editor load failures'],
    ['terminal','Reconnect to the lead','']
  ]) {
    await page.goto('./?group='+name+'#component-detail')
    const section=page.locator('[data-section="scope"]')
    await section.locator('summary').click()
    await expect(section).toContainText(goal)
    if (example) await expect(section).toContainText(example)
    else await expect(section).toContainText('Factory only')
  }
})

for(const width of [320,390,768,1320]) {
  test('factory overview fits connected steps, messages and optional details at '+width+'px', async ({page}) => {
    await page.setViewportSize({width, height:830})
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: width===320 || width===768 ? 'light':'dark' })
    await page.goto('./v1/overview')
    for (const tab of await page.getByRole('tab').all()) {
      await tab.click()
      for(const btn of await page.locator('.step-toggle').all()) await btn.click()
      await page.locator('.journey details').evaluateAll(rows => rows.forEach(el => el.setAttribute('open','')))
      await page.evaluate(() => document.fonts.ready)
      const clipped = await page.locator('.journey, .actors b, .packet, .step-content, .step-toggle, .tool-chip, .step-table td, .step-table th').evaluateAll(els =>
        els.filter(el=> el.clientWidth && el.scrollWidth > el.clientWidth+1).map(el=>[el.className,el.textContent?.slice(0,55)]))
      expect(clipped).toEqual([])
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
    }
  })
}
