import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { readArchitectures } from '../scripts/architectures'
import { readExamples } from '../scripts/journeys'
import { resolve } from 'node:path'
import { catalog } from '../scripts/usage'

const { directory } = catalog(resolve('../..'))

test('Runner distinguishes inspection, a coordinated start and recovery by the original key', async ({page}) => {
  await page.goto('./?group=runner#component-detail')
  const flow = page.locator('.walkthrough')
  await expect(flow).toHaveAccessibleName('Ask an agent to reproduce a failing test')
  await expect(flow.locator('#step-1')).toContainText('Nothing is reserved, uploaded or started')
  await expect(flow.locator('.path-entry')).toHaveText('For an approved run')
  await expect(flow.locator('[data-step="1"] .next')).toHaveCount(0)
  await expect(flow.locator('[data-step="3"] .step-choice')).toContainText('shared record and current owner')
  await flow.getByRole('link', {name: 'Recheck the original attempt'}).press('Enter')
  await expect(flow.locator('#step-2')).toBeFocused()
  await expect(flow.locator('[data-step="2"] .step-choice')).toContainText('unknown')
  await expect(flow.locator('#step-5')).toContainText('Reproduce the failure on the requested revision with the original test.')

  await flow.locator('#step-1 a').press('Enter')
  await expect(page).toHaveURL(/\?component=capability-routing#component-detail$/)
  await expect(flow.locator('[data-step]')).toHaveCount(1)
  await flow.getByRole('link', {name:'Full Runner flow'}).click()
  await expect(page).toHaveURL(/\?group=runner#component-detail$/)
  await expect(flow.locator('[data-step]')).toHaveCount(5)
  await flow.locator('#step-2 a').click()
  await flow.getByRole('link', {name:'recoverAttempt'}).press('Enter')
  await expect(page.locator('.call-shape[open] summary:focus')).toContainText('recoverAttempt')
  await expect(page.locator('.call-shape[open] pre')).toBeVisible()
  await page.goBack()
  await expect(flow.locator('[data-step]')).toHaveCount(5)
})

test('the full example stays reachable from a standalone tool and keeps Agent mode', async ({ page }) => {
  await page.goto('components/group-runner?view=agent')
  const link = page.getByRole('link', {name:'Full Runner flow'})
  await expect(link).toHaveAttribute('href', '/docs/?group=runner&view=agent#component-detail')
  await link.click()
  await expect(page.locator('.group-brief .walkthrough')).toBeVisible()
  await page.locator('.walkthrough #step-2 a').click()
  await expect(page).toHaveURL(/\?component=group-runner&view=agent#component-detail$/)
  const reference = page.locator('.brief-inline [data-section=signatures]')
  await expect(reference).toBeVisible()
  await expect(reference.locator('.call-shape:not([open])')).toHaveCount(0)
  await expect(reference.locator('#signature-recoverAttempt + pre')).toBeVisible()
})

test('Recovery in a worked example reveals that answer without switching reading modes', async ({page}) => {
  await page.goto('components/group-runner')
  const recovery = page.locator('#recovery')
  await expect(recovery).toBeHidden()
  await page.getByRole('navigation', {name:'Example reference'}).getByRole('link',{name:'Recovery'}).press('Enter')
  await expect(recovery).toBeInViewport()
  await expect(page.locator('[data-section=recovery] .topic-body')).toContainText('Check the original task key. A queue entry alone cannot confirm a start. Hold a replacement until you know.')
  await expect(page.locator('.extra-detail:visible')).toHaveCount(1)
  await expect(page.getByRole('button',{name:'Human',exact:true})).toHaveAttribute('aria-pressed','true')
  await expect(page.locator('.receipt')).toBeHidden()
})

test('the worked examples connect each tool and separate independent options at both breakpoints', async ({page}) => {
  test.setTimeout(90000)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('./?group=runner#component-detail')
  await expect(page.locator('.walkthrough')).toBeVisible()
  for (const width of [375, 1366]) {
    await page.setViewportSize({width,height:880})
    const findings = await page.evaluate(async groups => {
      await document.fonts.ready
      const issues: string[] = []
      const pause = () => new Promise<void>(done => requestAnimationFrame(() => done()))
      function box(el: Element) { return el.getBoundingClientRect() }
      for (const group of groups) {
        window.dispatchEvent(new CustomEvent('aiur:guide-open', { detail: {slug:group.slug} }))
        // Single-tool groups import their guide on demand. Wait for the matching
        // card, since the previous example stays visible during that import.
        const ready = () => document.querySelector('.expanded-guide')?.getAttribute('data-guide-key') === group.slug
        const deadline = performance.now() + 5000
        do { await pause() } while (!ready() && performance.now() < deadline)
        if (!ready()) {
          issues.push(group.slug + ' did not open')
          continue
        }
        if (group.slug === 'cli') {
          if (document.querySelectorAll('#cli-reference tr.command-row').length < 51) issues.push('incomplete command reference')
          continue
        }
        const flow = document.querySelector<HTMLElement>('.walkthrough')!
        const check = (ok: boolean, reason: string) => { if (!ok) issues.push(group.slug + ' ' + reason) }
        check(flow.dataset.example === group.slug, 'wrong group')
        const links = [...flow.querySelectorAll<HTMLAnchorElement>('.step-main a')]
          .map(a => new URL(a.href).searchParams.get('component'))
        const tools = [...flow.querySelectorAll<HTMLElement>('[data-tool]')].map(row => row.dataset.tool!)
        check(group.members.every(m => tools.includes(m)) && tools.every(t => group.members.includes(t)), 'step owners')
        if (group.members.length === 1) {
          check(!links.length && !!flow.querySelector('nav a[href="#recovery"]'), 'single tool references')
        } else {
          check(group.members.every(m => links.includes(m)) && links.every(t => t && group.members.includes(t)), 'tool links')
        }
        const path = [...flow.querySelectorAll('[data-step]')]
        const separate = ['devices','terminal','mcp'].includes(group.slug) ? 3 :
          group.slug === 'runner' ? 2 : group.slug === 'workflows' ? 5 : 0
        const mobile = box(flow).width <= 590
        check(mobile === (innerWidth < 600), 'wrong layout')
        for (const [i, row] of path.entries()) {
          const source = box(row.querySelector('.step-main')!)
          const after = path[i+1]?.querySelector('.step-main')
          const next = row.querySelector('.next')
          const choice = row.querySelector('.step-choice')
          const branch = row.querySelector('.branch')
          const near = (n: number) => Math.abs(n - 6) < 1
          check(!!row.querySelector('.path-entry') === (i + 1 === separate), 'independent entry')
          check(!!next === (!!after && i + 2 !== separate), 'step ' + (i+1))
          check(!!choice === !!branch, 'branch marker')
          for (const [edge, target] of [[next,after],[branch,choice]] as const) {
            if (!edge || !target) continue
            const line = box(edge)
            const end = box(target)
            const arrow = getComputedStyle(edge,'::after')
            const across = edge === branch && !mobile
            check(across ? near(line.left-source.right) && near(end.left-line.right)
              : near(line.top-source.bottom) && near(end.top-line.bottom), 'clearance at ' + (i+1))
            check(across ? line.top > Math.max(source.top,end.top)+5 && line.bottom < Math.min(source.bottom,end.bottom)-5
              : line.left > Math.max(source.left,end.left)+5 && line.right < Math.min(source.right,end.right)-5, 'off target')
            check(arrow.clipPath.includes(across ? '100% 50%' : '50% 100%'), 'arrow direction')
            if (choice && edge === next) check(mobile ? line.right + 5 < box(choice).left : line.top > box(choice).bottom, 'crossing')
          }
        }
        check(flow.scrollWidth <= flow.clientWidth + 1 && document.body.scrollWidth <= innerWidth, 'horizontal overflow')
      }
      return issues
    }, directory.groups.map(({slug,members})=>({slug,members})))
    expect(findings, String(width)).toEqual([])
  }
})

test('each guide uses its own graph and links to the stage that uses it', () => {
  const full = readExamples(resolve('../..'))[0]
  const diagrams = directory.groups.map(g =>
    JSON.parse(readFileSync(resolve('../diagrams/guides',g.slug+'.architecture.json'),'utf8')))
  const maps = readArchitectures(diagrams, directory.groups, full.steps)
  expect(new Set(Object.values(maps).map(m=>m.title)).size).toBe(directory.groups.length)
  expect(Object.keys(maps).filter(id=>!maps[id].stage).sort()).toEqual(['mcp','sdk'])
  for (const group of directory.groups) {
    const map = maps[group.slug]
    const uses = full.steps.filter(s=>s.tools.some(([id])=>id===group.slug))
    if (uses.length) expect(uses.map(s=>s.id),group.slug).toContain(map.stage?.id)
    for (const member of group.members) {
      const page = readFileSync(resolve('../dist/docs/components',member+'.html'),'utf8')
      const index = page.indexOf('data-diagram="'+group.slug+'"')
      expect(index,member).toBeGreaterThan(0)
      expect(page.indexOf('data-section="skills"'),member).toBeGreaterThan(index)
      expect(page,member).toContain('data-point="'+member+'"')
      expect(page,member).not.toContain('class="installation"')
    }
  }
  for (const g of ['github','tickets','budget']) expect(maps[g].stage?.id,g).toBe('launch')
  for (const g of ['events','listeners','chat']) expect(maps[g].stage?.id,g).toBe('handoff')
  const incoming = maps.github.links.filter(e=>e.to==='github-access')
  expect(incoming.map(e=>e.from).sort()).toEqual(['agent-a','agent-b'])
  expect(incoming[0].delay).toBe(incoming[1].delay)
  expect(maps.github.links.filter(e=>e.to==='shared').map(e=>e.from).sort())
    .toEqual(['github-access','repository-mirror'])
  expect(maps.github.links.find(e=>e.to==='current')).toMatchObject({from:'github-access',variant:'dashed'})
  const flow = maps.workflows.links.map(e=>e.delay)
  expect(new Set(flow).size).toBe(flow.length)
  expect(flow).toEqual([...flow].sort((a,b)=>a-b))
  const copies = structuredClone(diagrams)
  copies[0].components[0].row = -1
  expect(()=>readArchitectures(copies,directory.groups,full.steps)).toThrow(/invalid row/)
  const missing = structuredClone(diagrams)
  missing[0].connections = []
  expect(()=>readArchitectures(missing,directory.groups,full.steps)).toThrow(/disconnected/)
})

test('the shared cache leads to its operation and back to pickup with the same reading mode', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.setViewportSize({width:390,height:800})
  await page.goto('./?group=github&view=agent#component-detail')
  const map = page.locator('[data-diagram=github]')
  const cache = map.locator('a[data-point=github-access]')
  await expect(cache).toHaveAttribute('href','/docs/?component=github-access&view=agent#component-detail')
  await cache.press('Enter')
  await expect(page).toHaveURL(/\?component=github-access&view=agent#component-detail$/)
  await expect(map.locator('.map-point.is-key')).toHaveAttribute('data-point','github-access')
  await map.locator('.map-focus').press('Enter')
  await expect(page.locator('#signature-access')).toBeInViewport()
  await expect(page.locator('#signature-access + pre')).toBeVisible()
  await map.locator('figcaption a').click()
  await expect(page).toHaveURL(/\/v1\/overview\?view=agent#launch$/)
  // The action text is in the pre-rendered, closed stage. Check that the
  // bookmark opened the stage before testing the restored reading mode.
  await page.waitForLoadState('load')
  await expect(page.locator('#launch .step-toggle')).toHaveAttribute('aria-expanded','true')
  await expect(page.locator('#launch .action-title').filter({hasText:'Share cached GitHub state'})).toBeVisible()
  await expect(page.getByRole('button',{name:'Agent',exact:true})).toHaveAttribute('aria-pressed','true')
})

test('a reader can follow a bounded repair through the verification graph', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('v1/architecture')
  const main = page.locator('main')
  await main.getByRole('link', { name: 'loops, graphs and verification' }).click()
  await expect(page).toHaveURL(/\/v1\/verification$/)
  const graph = main.getByRole('group', { name: 'Example check result' })
  const status = main.getByRole('status')
  await expect(status).toContainText('Repair the rule')
  const stale = graph.getByRole('button', { name: 'Stale display' })
  await stale.press('Enter')
  await expect(stale).toHaveAttribute('aria-pressed', 'true')
  await expect(status).toContainText('Repair the display')
  await graph.getByRole('button', { name: 'Both pass' }).press('Space')
  await expect(stale).toHaveAttribute('aria-pressed', 'false')
  await expect(status).toContainText('Check the combined build')
  await expect(main).toContainText('a game that refuses every transfer')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await main.getByRole('link', { name: 'formal verification', exact: true }).click()
  await expect(main.locator('#formal-verification')).toBeInViewport()
})

test('workflow recovery distinguishes a confirmed failure from an unknown outcome', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('components/group-workflow#recovery')
  const main = page.locator('main')
  await expect(main.getByText(/Wait for a confirmed failure before spending a retry/)).toBeVisible()
  await page.goto('v1/verification#choose-a-workflow-tool')
  await expect(main.locator('#choose-a-workflow-tool')).toBeInViewport()
  const receipts = main.getByRole('table', { name: 'Outcomes after a worker restart' })
  await expect(receipts).toContainText('Accepted writes')
  await page.setViewportSize({ width: 320, height: 650 })
  await expect(receipts.getByRole('row')).toHaveCount(5)
  await expect(receipts.getByRole('row').filter({ hasText: 'Unknown' })).toHaveCount(2)
  expect(await receipts.evaluate(t => t.scrollWidth <= t.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('an impact sound can wait on combat without repeating the clip', async ({page}) => {
  await page.setViewportSize({width: 360, height: 780})
  await page.goto('v1/roadmap')
  await page.locator('main').getByRole('link', {name:'walk through parallel work'}).click()
  await expect(page.locator('#when-parallel-work-meets')).toBeInViewport()
  const view = page.getByRole('region', {name:'Example of parallel work'})
  await expect(view).toContainText('Use the existing hit detector')
  for (const [stage, result] of [['Waiting','Wiring is blocked'],['PR ready','resume wiring once'],['Landed','silence on a miss']]) {
    const button = view.getByRole('button', {name:stage, exact:true})
    await button.press('Enter')
    await expect(button).toHaveAttribute('aria-pressed','true')
    await expect(view).toContainText(result)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})
