import { expect, test } from '@playwright/test'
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
  await expect(flow.locator('#step-5')).toContainText('ticket can advance')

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
  await expect(page.locator('.brief-inline [data-section=signatures]')).toHaveAttribute('open', '')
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
        await pause()
        if (group.slug === 'cli') {
          if (!document.querySelector('#cli-reference tbody tr')) issues.push('missing command reference')
          continue
        }
        const flow = document.querySelector<HTMLElement>('.walkthrough')!
        const check = (ok: boolean, reason: string) => { if (!ok) issues.push(group.slug + ' ' + reason) }
        check(flow.dataset.example === group.slug, 'wrong group')
        const tools = [...flow.querySelectorAll<HTMLAnchorElement>('.step-main a')]
          .map(a => new URL(a.href).searchParams.get('component'))
        check(group.members.every(m => tools.includes(m)) && tools.every(t => t && group.members.includes(t)), 'tool links')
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
