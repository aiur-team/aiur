import { expect, test, type Page } from '@playwright/test'

const chapter = (page:Page,key:string) => page.locator('#' + key)
const fold = (page:Page,key:string) => chapter(page,key).locator('.step-toggle')

test('factory overview starts closed and connects each component to its guide', async ({ page }) => {
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(/hydration/i.test(m.text())) errors.push(m.text())})
  await page.goto('./v1/overview')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How Aiur works')
  await expect(page.getByRole('tab')).toHaveText(['Full factory','Partial','Simple'])
  await expect(page.locator('.journey .step-toggle[aria-expanded=false]')).toHaveCount(9)
  await expect(page.locator('.guide-heading')).toContainText('Most work independently')
  await expect(page.locator('.scenario-card [role=tablist]+[role=tabpanel]')).toHaveCount(1)
  await expect(page.locator('.journey')).not.toContainText('What each component does')
  await expect(page.locator('.journey .tool-chip.optional, .step-front sup')).toHaveCount(0)
  const links = page.locator('.journey .tool-chip')
  await expect(links).toHaveCount(46)
  const urls = await links.evaluateAll(list => list.map(node => node.getAttribute('href')))
  expect(new Set(urls).size).toBe(46)
  expect(urls).toContain('/docs/donate')
  expect(urls).toContain('/docs/?group=updates#component-detail')
  await expect(chapter(page,'handoff').getByRole('link',{name:'Chat',exact:true})).toBeVisible()
  await fold(page,'handoff').click()
  expect(errors).toEqual([])
  await expect(page.locator('.scenario-card .activity-map')).toHaveCount(9)
  await expect(page.locator('.scenario-card .route-index nav a')).toHaveCount(46)
  const step = chapter(page,'handoff')
  await expect(step.getByRole('figure', {name:'Unblock Flight activity diagram'})).toBeVisible()
  await expect(step.getByRole('columnheader').first()).toBeVisible()
  await expect(step.locator('table')).toContainText('Immediate')
  await expect(step.locator('.parallel .fork-path>b')).toHaveText(['Flight','Controls'])
  await expect(step.locator('.choice .fork-label')).toContainText('readControls()')
  await expect(step.locator('.action-method code')).toContainText(['/aiur-tools route'])
  const action = step.locator('.activity').filter({hasText:'Check direct communication'})
  await action.locator('summary').click()
  await expect(action.locator('.action-facts p')).toBeVisible()
  await expect(action.getByRole('link',{name:'Open Runner guide'})).toHaveAttribute('href','/docs/?group=runner#component-detail')
  await expect(step.locator('.action-method code').filter({hasText:/^aiur /})).toHaveText(['aiur ticket show', 'aiur workflow plan'])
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

test('the alphabetical index matches the current route and only full setup starts at step zero', async ({page}) => {
  await page.goto('./v1/overview')
  const index = page.getByRole('navigation',{name:'Components in this example'})
  const total = await page.locator('.journey .tool-chip').count()
  for (const [tab, start] of [['Full factory',0],['Partial',1],['Simple',1]] as const) {
    await page.getByRole('tab',{name:tab,exact:true}).click()
    const stages = page.locator('.route-track .stage')
    const names = await stages.locator('.tool-chip').allInnerTexts()
    const sorted = [...new Set(names.map(name=>name.trim()))].sort((a,b)=>a.localeCompare(b,'en'))
    await expect(index).toBeVisible()
    await expect(index.getByRole('link')).toHaveText(sorted)
    const count = start===0 ? 'All '+total : sorted.length+' of '+total
    await expect(page.locator('.route-index summary')).toContainText(count+' components')
    await expect(page.locator('.route-track')).toHaveAttribute('start',String(start))
    if (!start) await expect(stages.first()).toHaveAttribute('id','setup')
    await expect(stages.locator('.stage-number')).toHaveText(
      Array.from({length:await stages.count()},(_,i)=>String(i+start)))
    await expect(stages.first().locator('.step-toggle')).toHaveAccessibleName(new RegExp('^Step '+start+'\\.'))
  }
})

test('index jumps open a step and focus its guide link on a narrow screen', async ({page}) => {
  await page.setViewportSize({width:320,height:640})
  await page.goto('./v1/overview?view=agent')
  const index = page.getByRole('navigation',{name:'Components in this example'})
  const jump = index.getByRole('link',{name:'Chat',exact:true})
  await expect(jump).toHaveAttribute('href','#handoff')
  await jump.press('Enter')
  await expect(fold(page,'handoff')).toHaveAttribute('aria-expanded','true')
  const chat = chapter(page,'handoff').getByRole('link',{name:'Chat',exact:true})
  await expect(chat).toBeFocused()
  await expect(chat).toBeInViewport()
  await expect(chat).toHaveCSS('outline-style','solid')
  await expect(chat).toHaveAttribute('href','/docs/?group=chat&view=agent#component-detail')
  await expect(page).toHaveURL(/\?view=agent#handoff$/)
  await index.getByRole('link',{name:'Events',exact:true}).click()
  await expect(fold(page,'handoff')).toHaveAttribute('aria-expanded','true')
  await expect(chapter(page,'handoff').getByRole('link',{name:'Events',exact:true})).toBeFocused()
})

test('factory overview explains each chip in the step, on hover and to screen readers', async ({page}) => {
  await page.goto('./v1/overview')
  for (const [tab, count] of [['Full factory',46], ['Partial',12], ['Simple',5]] as const) {
    await page.getByRole('tab',{name:tab,exact:true}).click()
    const stages = page.locator('.journey .stage')
    await expect(stages.locator('.tool-chip')).toHaveCount(count)
    for (const stage of await stages.all()) {
      await stage.locator('.step-toggle').click()
      const notes = stage.locator('.activity')
      await expect(notes.first()).toBeVisible()
      const hints = await stage.locator('.tool-chip').evaluateAll(links => links.map(link => ({
        title: link.getAttribute('title'),
        name: link.textContent!.trim(),
        description: link.getAttribute('aria-description')
      })))
      const tags = await notes.locator('.action-tag').allTextContents()
      for (const hint of hints) {
        expect(hint.title?.trim()).toBeTruthy()
        expect(hint.description).toContain(hint.title!)
        expect(tags.map(tag=>tag.trim())).toContain(hint.name+(hint.description?.startsWith('Optional.')?'*':''))
      }
    }
  }
})

test('default setup discovers instructions before applying a reviewed plan', async ({page}) => {
  await page.goto('./v1/overview#setup')
  const setup=chapter(page,'setup')
  await expect(setup.locator('.action-method code')).toContainText(['/aiur-init','aiur --help','aiur config explain','previewSetup','applySetup'])
  await expect(setup).not.toContainText(/open PR|Claude|Codex/)
  const command=setup.locator('.activity').filter({hasText:'Preview missing changes'})
  await expect(command.locator('p')).not.toBeVisible()
  await command.locator('summary').press('Enter')
  await expect(command.locator('p')).toContainText('file edits')
  await command.locator('summary').press('Space')
  await expect(command.locator('p')).not.toBeVisible()
  await expect(setup.locator('.action-tag sup[aria-label=Optional]')).toHaveCount(1)
})

test.describe('factory overview without JavaScript', () => {
  test.use({ javaScriptEnabled:false })
  test('links directly to the pre-rendered CLI table', async ({page}) => {
    await page.goto('./v1/overview')
    const href = await chapter(page,'review').locator('.activity a[href*=cli-reference]').first().getAttribute('href')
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
  await chapter(page,'review').getByRole('link',{name:'Planned CLI'}).first().click()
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
      const clipped = await page.locator('.journey, .route-index, .route-index a, .activity, .action-node, .action-tag, .action-facts, .action-method, .fork-path, .step-content, .step-toggle, .tool-chip, .step-table td, .step-table th').evaluateAll(els =>
        els.filter(el=> el.clientWidth && el.scrollWidth > el.clientWidth+1).map(el=>[el.className,el.textContent?.slice(0,55)]))
      expect(clipped).toEqual([])
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
    }
  })
}
