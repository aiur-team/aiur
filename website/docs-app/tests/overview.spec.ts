import { expect, test, type Page } from '@playwright/test'

import { resolve } from 'node:path'
import { readExamples } from '../scripts/journeys'
const stories = readExamples(resolve('../..'))
const chipCount = (route: typeof stories[number]) => route.steps.reduce((sum, step) => sum + step.tools.length, 0)

const chapter = (page:Page,key:string) => page.locator('#' + key)
const fold = (page:Page,key:string) => chapter(page,key).locator('.step-toggle')

test('factory overview starts closed and connects demonstrated components to their guides', async ({ page }) => {
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(/hydration/i.test(m.text())) errors.push(m.text())})
  await page.goto('./v1/overview')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How Aiur works')
  await expect(page.getByRole('tab')).toHaveText(['Full factory','Partial','Simple'])
  await expect(page.locator('.journey .step-toggle[aria-expanded=false]')).toHaveCount(11)
  await expect(page.locator('.guide-heading')).toContainText('Most work independently')
  await expect(page.locator('.scenario-card [role=tablist]+[role=tabpanel]')).toHaveCount(1)
  await expect(page.locator('.journey')).not.toContainText('What each component does')
  await expect(page.locator('.journey .tool-chip.optional, .step-front sup')).toHaveCount(0)
  const links = page.locator('.journey .tool-chip')
  await expect(links).toHaveCount(chipCount(stories[0]))
  const urls = await links.evaluateAll(list => list.map(node => node.getAttribute('href')))
  expect(new Set(urls).size).toBe(46)
  for (const group of ['aiur', 'updates', 'verify']) expect(urls).toContain('/docs/?group=' + group + '#component-detail')
  expect(urls).toContain('/docs/donate')
  await expect(chapter(page,'handoff').getByRole('link',{name:'Chat',exact:true})).toBeVisible()
  await fold(page,'handoff').click()
  expect(errors).toEqual([])
  await expect(page.locator('.scenario-card .activity-map')).toHaveCount(11)
  await expect(page.locator('.route-index')).toHaveCount(0)
  const step = chapter(page,'handoff')
  await expect(step.getByRole('figure', {name:'Unblock parallel work activity diagram'})).toBeVisible()
  await expect(step.getByRole('columnheader').first()).toBeVisible()
  await expect(step.locator('[data-artifact=listeners] table')).toContainText('Immediate')
  await expect(step.locator('.parallel .fork-path>b')).toHaveText(['Blocking agent','Blocked agent'])
  const lanes = step.locator('.parallel .fork-path')
  await expect(lanes.first().locator('[data-component=events]')).toContainText('Publish the commit event')
  await expect(lanes.last().locator('[data-component=listeners]')).toContainText('Receive the push between turns')
  await expect(lanes.last().locator('progress')).toHaveAttribute('value','60')
  await expect(step.locator('[data-artifact=channels] tbody th')).toHaveText(['Native chat','Runner','Khala'])
  await expect(step.locator('.activity-map')).not.toContainText(/Flight|Controls|readControls|missed push|save tests/i)
  await expect(step.locator('.action-method code')).toContainText(['/aiur-tools route'])
  const action = step.locator('.activity').filter({hasText:'Check how the two agents'})
  await expect(action.locator('.action-tag')).toHaveAttribute('href','/docs/?group=runner#component-detail')
  await expect(step.locator('.activity summary, .action-context, .decisions')).toHaveCount(0)
  await expect(step.locator('.activity-map .action-method code').filter({hasText:/^aiur /})).toHaveText(['aiur ticket show', 'aiur workflow plan'])
  await step.getByText('The update does not clear the blocker').click()
  await expect(step.locator('.recovery[open] .recovery-outcome')).toContainText('Unrelated work can continue')
  await expect(step.locator('.recovery[open] .action-title')).toHaveText([
    'Keep only the dependent step waiting','Continue watching the branch'
  ])
  await expect(page).toHaveURL(/#handoff$/)
  await page.reload()
  await expect(fold(page,'handoff')).toHaveAttribute('aria-expanded','true')
  await fold(page,'handoff').click()
  await expect(fold(page,'handoff')).toHaveAttribute('aria-expanded','false')
  await expect(page).not.toHaveURL(/#handoff$/)
  await chapter(page,'launch').getByRole('link', { name: 'Runner',exact:true }).click()
  await expect(page.locator('#brief-title')).toHaveText('Runner')
})

test('each example quotes its prompt and only full setup starts at step zero', async ({page}) => {
  await page.goto('./v1/overview')
  for (const [tab, start] of [['Full factory',0],['Partial',1],['Simple',1]] as const) {
    await page.getByRole('tab',{name:tab,exact:true}).click()
    const stages = page.locator('.route-track .stage')
    await expect(page.locator('.route-prompt p')).toHaveText(/^“.+”$/)
    await expect(page.locator('.route-track')).toHaveAttribute('start',String(start))
    if (!start) await expect(stages.first()).toHaveAttribute('id','setup')
    await expect(stages.locator('.stage-number')).toHaveText(
      Array.from({length:await stages.count()},(_,i)=>String(i+start)))
    await expect(stages.first().locator('.step-toggle')).toHaveAccessibleName(new RegExp('^Step '+start+'\\.'))
  }
})

test('narrow screens keep the disclosure at the right and guide links keyboard accessible', async ({page}) => {
  await page.setViewportSize({width:320,height:640})
  await page.goto('./v1/overview?view=agent')
  const step=chapter(page,'handoff')
  const chevron=step.locator('.disclosure')
  const edge=await step.locator('.step-front').boundingBox()
  const icon=await chevron.boundingBox()
  expect(Math.abs(edge!.x+edge!.width-icon!.x-icon!.width)).toBeLessThan(5)
  await chevron.click()
  await expect(fold(page,'handoff')).toHaveAttribute('aria-expanded','true')
  const chat=step.getByRole('link',{name:'Chat',exact:true})
  await expect(chat).toHaveAttribute('href','/docs/?group=chat&view=agent#component-detail')
  await expect(page).toHaveURL(/\?view=agent#handoff$/)
  await fold(page,'handoff').press('Space')
  await expect(fold(page,'handoff')).toHaveAttribute('aria-expanded','false')
  await page.keyboard.press('Tab')
  await expect(step.locator('.tool-chip').first()).toBeFocused()
})

test('factory overview explains each chip in the step, on hover and to screen readers', async ({page}) => {
  await page.goto('./v1/overview')
  for (const route of stories) {
    const {tab} = route
    const count = chipCount(route)
    await page.getByRole('tab',{name:tab,exact:true}).click()
    const stages = page.locator('.journey .stage')
    await expect(stages.locator('.tool-chip')).toHaveCount(count)
    for (const stage of await stages.all()) {
      await stage.locator('.step-toggle').click()
      const notes = stage.locator('.activity-map .activity')
      await expect(notes.first()).toBeVisible()
      const methods = await stage.locator('.activity .action-method').evaluateAll(items => items
        .filter(item => item.querySelector('code'))
        .map(item => [item.tagName,item.getAttribute('href')]))
      for (const [tag,href] of methods) {
        expect(tag).toBe('A')
        expect(href).toMatch(/^(?:\/docs\/[^#]*#[\w.-]+|https:\/\/github\.com\/aiur-team\/aiur\/issues\/\d+)$/)
      }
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

test('each failure branches from its matching action', async ({page}) => {
  await page.goto('./v1/overview')
  for (const tab of await page.getByRole('tab').all()) {
    await tab.click()
    const stages = await page.locator('.journey .stage').evaluateAll(stages => stages.map(stage => {
      const routes = stage.querySelector('.activity-map')!
      const cases = [...routes.querySelectorAll('details')]
      return {
        id:stage.id,
        placed: cases.every(item=>{
          const li = item.closest('li')!
          const parent = li.matches('.failure-branch') ? li.previousElementSibling : li
          return item.dataset.after===parent?.getAttribute('data-checkpoint') &&
            item.querySelector('summary .action-actor')?.textContent?.trim()==='Failure'
        }),
        count: cases.length,
        complete: cases.every(item => item.querySelector('.failure-title')?.textContent?.trim()
          && item.querySelector('.recovery-outcome')?.textContent?.trim() && item.querySelector('a.action-method[href]')
          && [...item.querySelectorAll('.activity')].every(row => row.querySelector('.action-actor')
            && row.querySelector('a.action-tag[href]') && row.querySelector('.action-title')?.textContent?.trim()))
      }
    }))
    expect(stages.length).toBeGreaterThan(0)
    for (const stage of stages) {
      expect(stage.placed, stage.id).toBeTruthy()
      expect(stage.count, stage.id).toBeGreaterThanOrEqual(1)
      expect(stage.count, stage.id).toBeLessThanOrEqual(3)
      expect(stage.complete, stage.id).toBeTruthy()
    }
  }
})

test('default setup discovers instructions before applying a reviewed plan', async ({page}) => {
  await page.goto('./v1/overview#setup')
  const setup=chapter(page,'setup')
  await expect(setup.locator('.tool-chip').first()).toHaveAttribute('href','/docs/?group=aiur#component-detail')
  await expect(setup.locator('[data-component=aiur] .action-tag.aiurSpectrum')).toHaveText('Aiur')
  await expect(setup.locator('[data-component=cli] code')).toContainText(['aiur --help'])
  await expect(setup.locator('.action-method code')).toContainText(['/aiur-init','aiur --help','aiur config explain','previewSetup','applySetup'])
  await expect(setup).not.toContainText(/open PR|Claude|Codex/)
  await expect(setup).not.toContainText(/planned CLI|project setup/i)
  await expect(setup).toContainText('Set up Aiur with the default settings.')
  for(const type of ['Human','Agent','System']){
    await expect(setup.locator(`[data-invoker="${type}"] svg`).first()).toBeVisible()
  }
  await expect(setup.locator('[data-component=cli] .action-kind').first()).toHaveText('Command')
  await expect(setup.locator('.activity summary, .action-context, .decisions')).toHaveCount(0)
  await expect(setup.locator('.action-title')).toContainText(['Preview edits, installs and checks together','Approve these changes only'])
  await expect(setup.locator('.action-tag sup[title]')).toHaveCount(1)
  const help=setup.getByRole('link',{name:'Command reference for aiur --help'})
  await expect(help).toHaveAttribute('href','/docs/components/cli#command-help')
  await help.hover()
  await expect(help).toHaveCSS('text-decoration-line','none')
  await expect(help.locator('code')).toHaveCSS('text-decoration-line','none')
})

test('action pills open the exact skill, function or verified implementation ticket', async ({ page }) => {
  await page.goto('./v1/overview#setup')
  const setup=chapter(page,'setup')
  const skill=setup.getByRole('link',{name:'Skill reference for /aiur-init'})
  await expect(skill).toHaveAttribute('href','/docs/v1/skills#aiur-init')
  await skill.click()
  await expect(page.locator('#aiur-init details')).toHaveAttribute('open','')
  await expect(page.locator('#aiur-init summary')).toBeInViewport()
  await page.goto('./v1/overview?view=agent#setup')
  const preview=setup.getByRole('link',{name:'Code reference for previewSetup'}).first()
  await expect(preview).toHaveAttribute('href','/docs/components/project-setup?view=agent#signature-previewSetup')
  await preview.click()
  await expect(page.locator('#signature-previewSetup')).toBeInViewport()
  await expect(page.locator('details[data-section="signature-previewSetup"]')).toHaveAttribute('open','')
  await page.goto('./v1/overview#launch')
  await expect(chapter(page,'launch').getByRole('link',{name:'Code GitHub issue for reserveAttempt'}))
    .toHaveAttribute('href','https://github.com/aiur-team/aiur/issues/9061')
  await expect(chapter(page,'launch').getByRole('link',{name:'Code GitHub issue for openSession'}))
    .toHaveAttribute('href','https://github.com/aiur-team/aiur/issues/9062')
})

test.describe('touch activity key', () => {
  test.use({ hasTouch:true })
  test('explains stars only inside optional steps', async ({page}) => {
    await page.goto('./v1/overview#setup')
    const setup=chapter(page,'setup')
    await expect(setup.locator('.action-tag sup').first()).toBeVisible()
    await expect(setup.locator('.optional-key')).toBeVisible()
    await expect(page.locator('.step-front .optional-key')).toHaveCount(0)
  })
})

test('all non-link space on a stage header toggles it, including gaps between the tags', async ({page}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('./v1/overview')
  for (const width of [1380,390,320]) {
    await page.setViewportSize({width,height:900})
    const step = chapter(page,'plan')
    const front = step.locator('.step-front')
    await front.scrollIntoViewIfNeeded()
    const misses = await front.evaluate(el => {
      const r = el.getBoundingClientRect()
      const missed: string[] = []
      for (let y = r.top+8; y < r.bottom-6; y+=11) for (let x = r.left+8; x < r.right-8; x+=13) {
        const hit = document.elementFromPoint(x,y)
        if (!hit?.closest('.step-toggle, a.tool-chip')) missed.push([Math.round(x),Math.round(y),hit?.className].join(' '))
      }
      return missed.slice(0,5)
    })
    expect(misses).toEqual([])
    await front.click({position:{x:12,y:8}})
    await expect(fold(page,'plan')).toHaveAttribute('aria-expanded','true')
    await front.click({position:{x:14,y:8}})
    await expect(fold(page,'plan')).toHaveAttribute('aria-expanded','false')
    for (const output of await page.locator('.stage .step-output').all()) {
      await expect(output.locator('xpath=..')).toHaveClass(/activity/)
    }
  }
  await chapter(page,'plan').getByRole('link',{name:'Research',exact:true}).click()
  await expect(page.locator('#brief-title')).toHaveText('Research')
})

test('research fans out before the graph and priority preview, then checks overlap at pickup', async ({ page }) => {
  await page.goto('./v1/overview#plan')
  const plan = chapter(page,'plan')
  const graph = plan.locator('.activity-map')
  await expect(graph.locator(':scope > .activity-track > li').nth(2).locator('.parallel')).toBeVisible()
  await expect(graph.locator('.research-deck .fork-path b')).toHaveText(['Visuals','Audio','Controls','Gameplay','Performance'])
  await expect(graph.locator('.action-title')).toContainText(['Define the problem space','Group open questions','Reconcile findings','Validate shared inputs','Write ticket drafts','File the approved work','Build the dependency graph','Inspect the dependency graph','Preview the build queue','Save approved priorities'])
  await expect(graph).not.toContainText(/readControls|axes|steering|overlap|MCP|reader|suites/i)
  const tickets = graph.locator('[data-artifact=tickets]')
  await expect(tickets.locator('tbody tr')).toHaveCount(6)
  await expect(tickets.locator('.issue-tag.role')).toContainText(['role:visual','role:audio','role:controls','role:gameplay','role:vfx','role:qa'])
  await expect(tickets.locator('.issue-tag.complexity')).toHaveCount(6)
  await expect(tickets).not.toContainText(/model/i)
  await expect(plan.locator('.recovery[data-after=reports] summary')).toContainText('original report is missing')
  await expect(plan.locator('.recovery[data-after=findings] summary')).toContainText('lacks evidence')
  await fold(page,'launch').click()
  await expect(chapter(page,'launch').locator('.activity-map .action-title')).toContainText(['Check active work before pickup','Claim each ticket once'])
  await fold(page,'design').click()
  await expect(page.locator('.activity-map :is([data-component=mcp],[data-component=sdk])')).toHaveCount(0)
})

test('pickup runs in code, with optional planning before the ready label', async ({page}) => {
  await page.goto('./v1/overview#setup')
  const setup=chapter(page,'setup').locator('[data-artifact=settings]')
  await expect(setup).toContainText('.aiur/v1.yaml')
  await expect(setup.locator('td')).toHaveText(['automatic','to-do','ordered','queued','300','draft'])
  await fold(page,'model').click()
  const check=chapter(page,'model').locator('.activity-map')
  await expect(check.locator('.action-title')).toContainText(['Check remaining allowances','Compare estimated costs','Adjust token priority','Suggest low-risk tickets'])
  await expect(check).not.toContainText(/point work|5-point|2-point|rank logins|game editor|Model [AB]/i)
  await fold(page,'launch').click()
  const pickup=chapter(page,'launch').locator('.activity-map')
  const cache = pickup.locator('li[data-parallel]').filter({hasText:'Share cached GitHub state'}).last()
  await expect(cache.getByRole('img',{name:'In parallel across workers'})).toBeVisible()
  await expect(cache.getByRole('link',{name:'Code reference for access'})).toHaveAttribute('href', /github-access.*#signature-access$/)
  await expect(pickup.getByRole('link',{name:'Code reference for resolveModel'})).toHaveAttribute('href', /group-providers.*#signature-resolveModel$/)
  await expect(pickup.locator('.action-title')).toContainText(['to-do label','Wake the project','Recheck permission','Check active work','Check local and cloud workers','Resolve model','Rank eligible','Match work to eligible workers','Claim each ticket','Reserve an attempt for each dispatch','Follow each ticket','Share cached GitHub state','Reserve shared capacity once','Reserve spend under a shared cap','Start workers in parallel','Link each verified session'])
  await expect(pickup.locator(':scope > .activity-track > li > .activity [data-invoker=Agent]')).toHaveCount(0)
  await expect(pickup.locator('.action-title')).toContainText(['Claim each ticket','Follow each ticket and its linked PRs','Read the role assigned','Resolve required skills','Include active listeners','Build the first prompt','Start workers in parallel'])
  await expect(pickup.locator('[data-parallel] > [data-component=github]')).toContainText(['Share cached GitHub state across agents'])
  const brief=pickup.locator('[data-artifact=brief]')
  await expect(brief).toContainText('role:controls')
  await expect(brief).toContainText('gm-input')
  await expect(brief).toContainText('Queue ticket and PR updates. Prioritize blockers.')
  for(const key of ['gateways','workers','tickets']){
    await expect(pickup.getByRole('img',{name:'In parallel across '+key}).first()).toBeVisible()
  }
  await expect(pickup.locator('[data-artifact=capacity]')).toContainText('Free builds')
  const cloud = pickup.locator('[data-artifact=capacity] tbody tr').filter({hasText:'Cloud'})
  await expect(cloud.locator('td')).toHaveText(['Review only','Unknown','Unknown','6 s'])
  await expect(pickup.locator('[data-artifact=fleet]')).not.toContainText('Cloud')
  await expect(pickup.locator('[data-artifact=fleet] tbody th')).toHaveText(['Controls','Flight','Visual direction'])
})

test('an assembly action opens the grouped operation signature', async ({page}) => {
  await page.goto('./?group=updates#signature-planUpdates')
  await expect(page.locator('#signature-planUpdates')).toBeInViewport()
  await expect(page.locator('[data-section=signature-planUpdates] pre')).toBeVisible()
})

test('the creator follows the build alongside the factory after the design sign-offs', async ({page}) => {
  await page.goto('./v1/overview#request')
  const intake=chapter(page,'request')
  await expect(intake).not.toContainText(/solo duel|brief|lead|multiplayer/i)
  await expect(intake.locator('.action-title')).toContainText(['space combat game','feel like','short sessions','able to play','keyboard or touch','worth trying','steer and shoot'])
  await expect(intake.locator('[data-component=request]')).toHaveCount(0)
  await fold(page,'design').click()
  const design=chapter(page,'design')
  await expect(design.locator('.stage-number')).toHaveText('5')
  await expect(design.locator('.action-actor').filter({hasText:/Artist|Designer|Developer/})).toHaveCount(0)
  await expect(design).not.toContainText(/Assign a role|steering|firing/)
  await expect(design.locator('.review-example')).toHaveCount(2)
  await expect(design.locator('[data-artifact=mock] .chosen b')).toHaveText('B')
  await expect(design.locator('[data-artifact=prototype] .came-from')).toContainText('Mock B')
  await expect(design.locator('[data-artifact=prototype] .chosen b')).toHaveText('A')
  await expect(design.locator('.sample .votes')).toHaveCount(4)
  await expect(design.locator('.sample .note')).toHaveCount(4)
  await expect(design.locator('.wireframe')).toHaveCount(2)
  expect(await design.locator('progress').evaluateAll(list=>list.map(el=>el.getAttribute('value')))).toEqual(['25','65','100'])
  await expect(design.locator('.action-title')).toContainText(['Create two visual directions','compare the mocks','Use mock B','Make two interactive versions','try both prototypes','Approve prototype A','Implement the approved prototype'])
  await expect(design.locator('.activity-map > .activity-track > li > [data-component=request]')).toHaveCount(4)
  await expect(design.locator('[data-component=review]')).toHaveCount(0)
  await fold(page,'progress').click()
  await expect(chapter(page,'progress').locator('.tool-chip')).toContainText(['Request'])
  const follow = chapter(page,'progress').locator('.activity-map')
  const tracks = follow.locator('.parallel .fork-path')
  await expect(tracks.locator(':scope > b')).toHaveText(['Creator','Factory'])
  for (const side of await tracks.all()) await expect(side.locator(':scope > ol > li > .activity')).toHaveCount(7)
  await expect(tracks.first().locator('.action-title')).toContainText([
    'dashboard','build order','chat','token use','gateway status','Requests','Stream Deck'
  ])
  await expect(tracks.first().locator(':scope > ol > li > .activity [data-invoker=Human]')).toHaveCount(7)
  await expect(tracks.last().locator('.action-title')).toContainText([
    'Stream build changes to the dashboard','configured interval','estimate','timestamp',
    'token use','stale gateway reports','one alert for a provider outage'
  ])
  await expect(tracks.last().locator('[data-component=api] a.action-method')).toHaveAttribute('href',/mount|issues\/\d+|function/i)
  await expect(follow).not.toContainText(/five minutes|every 5|playable revision|outdated reminders|game editor|prototype/i)
  await expect(chapter(page,'progress').locator('.recovery')).toHaveCount(3)
  await expect(design.locator('.recovery')).toHaveCount(3)
})

test.describe('factory overview without JavaScript', () => {
  test.use({ javaScriptEnabled:false })
  test('links directly to the pre-rendered CLI table', async ({page}) => {
    await page.goto('./v1/overview')
    const href = await chapter(page,'review').locator('.activity a[href$="#command-pr-verify"]').first().getAttribute('href')
    expect(href).toBe('/docs/components/cli#command-pr-verify')
    await page.goto(href!)
    await expect(page.locator('#command-pr-verify')).toBeInViewport()
    await expect(page.locator('#command-ticket-show')).toContainText('aiur ticket show')
    await expect(page.locator('#command-ticket-show')).toBeVisible()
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
  await expect(page.locator('.route-prompt')).toContainText('Why is this ticket blocked?')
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
    ['Unblock parallel work','handoff','Full factory'],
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
  const recovery=chapter(page,'review').locator('.recovery').first()
  await expect(recovery.locator('.recovery-route')).toBeVisible()
  await recovery.locator('summary').press('Enter')
  await expect(recovery.locator('.recovery-route')).toBeHidden()
  await recovery.locator('summary').press('Enter')
  await expect(recovery.locator('.recovery-outcome')).toBeVisible()
  await expect(recovery.locator('.action-context').first()).toBeVisible()
  await expect(recovery.getByRole('link',{name:'Code reference for diagnoseCI'}))
    .toHaveAttribute('href','/docs/components/ci-diagnosis?view=agent#signature-diagnoseCI')
  await expect(chapter(page,'review').getByRole('link',{name:'Command reference for aiur pr verify'}))
    .toHaveAttribute('href','/docs/components/cli?view=agent#command-pr-verify')
  await expect(chapter(page,'review').getByRole('link',{name:'Review',exact:true}))
    .toHaveAttribute('href','/docs/?group=review&view=agent#component-detail')
  await chapter(page,'review').getByRole('link',{name:'Command reference for aiur pr verify'}).click()
  await expect(page.locator('#command-pr-verify')).toBeInViewport()
  await expect(page).toHaveURL(/components\/cli\?view=agent#command-pr-verify$/)
})

test('review, CI repair, merge authority and live evidence stay separate', async ({page}) => {
  await page.goto('./v1/overview#review')
  const review=chapter(page,'review')
  await expect(review.locator('.parallel .fork-path > b')).toHaveText(['Reviewer','Writer'])
  await expect(review.locator('.choice .fork-path > b')).toHaveText(['Human review and merge','Automatic merge'])
  await expect(review.locator('.parallel [data-component=listeners]')).toHaveCount(2)
  const checks = review.locator('.parallel [data-component=verify]')
  await expect(checks.first().locator('a[href="/docs/components/cli#command-verify-show"]')).toBeVisible()
  await expect(checks.last().locator('a[href="/docs/v1/skills#aiur-verify"]')).toBeVisible()
  await expect(review.locator('.parallel [data-component=workflows]').filter({hasText:'resumeStep'})).toHaveCount(2)
  await expect(review.locator('.activity-map [data-component=release]')).toHaveCount(0)
  await expect(review.locator('.activity-map')).not.toContainText('compareLanding')
  await expect(review.locator('.choice a[href$="#signature-evaluateReview"]')).toHaveCount(1)
  await expect(review.locator('.recovery[data-after=checks]')).toContainText('diagnoseCI')
  await expect(review.locator('.parallel .action-title')).toContainText(['Match a review','Start an independent reviewer','Submit findings','Recheck the handoff'])
  await fold(page,'verify').click()
  const stage=chapter(page,'verify')
  await expect(stage.locator('.activity-map .action-title')).toContainText([
    'latest main commit','Isolate the failing job','Propose one linked repair','repair PR',
    'production deployment','Verify the serving build','verification agent','live behavior'
  ])
  await expect(stage.locator('details[open]')).toHaveCount(1)
  await expect(stage.locator('.recovery[open]')).toHaveAttribute('data-after','main')
  await expect(stage.locator('.recovery')).toHaveCount(3)
})

test('the card itself distinguishes recording, diagnosis and comparison', async ({page}) => {
  for (const [name,goal,feature] of [
    ['analytics','Record facts from the factory or your own app','Record app metrics at the source'],
    ['optimize','investigate slow delivery','Find unused capacity'],
    ['experiments','Check whether a change helped','Compare effects and uncertainty'],
    ['terminal','Keep local agents in project tabs','Rejoin the original session']
  ]) {
    await page.goto('./?group='+name+'#component-detail')
    const card=page.locator('.expanded-guide article.user-guide')
    await expect(card.locator('.profile-value')).toContainText(goal)
    await expect(card.locator('.guide-features')).toContainText(feature)
    await expect(card.locator('[data-section=scope]')).toHaveCount(0)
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
      const clipped = await page.locator('.journey, .action-actor, .action-title, .activity, .action-node, .action-tag, .action-row, .action-method, .fork-path, .step-content, .step-toggle, .tool-chip, .step-table td, .step-table th, .recovery summary, .recovery-route, .recovery-outcome, .review-example, .sample, .event-estimate, .feedback').evaluateAll(els =>
        els.filter(el=> el.clientWidth && el.scrollWidth > el.clientWidth+1).map(el=>[el.className,el.textContent?.slice(0,55)]))
      expect(clipped).toEqual([])
      if (width===390 && await tab.textContent()==='Full factory') {
        const row=chapter(page,'launch').locator('.activity[data-component=github]').filter({hasText:'Share cached GitHub state'})
        const strip=await row.evaluate(el=>{
          const bounds=(s:string)=>el.querySelector(s)!.getBoundingClientRect()
          const who=bounds('.action-node'), call=bounds('.action-method'), title=bounds('.action-title')
          return who.right<call.left && call.top<who.bottom && call.bottom<title.top
        })
        expect(strip).toBe(true)
      }
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
    }
  })
}
