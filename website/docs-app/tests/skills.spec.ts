import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { research } from '../scripts/audit'

const categoryOrder = ['Plan', 'Orchestrate', 'Ship', 'Measure', 'Message', 'Integrate']
const base = 'https://github.com/aiur-team/aiur/blob/v1/' + research + '/'
const updatesBrief = 'https://github.com/aiur-team/aiur/blob/v1/docs/spec/updates.md#agent-brief'

test('All skills publishes every active plan, procedure, guide and user-only draft with its GitHub source', async ({ page }) => {
  await page.goto('./')
  const nav = page.locator('.VPSidebar')
  await nav.getByRole('link', { name:'All skills', exact:true }).click()
  await expect(page).toHaveURL(/\/docs\/v1\/skills$/)
  await expect(nav.locator('.group-nav section button')).toHaveText(categoryOrder)
  const tree = page.locator('.skill-tree')
  await expect(tree.locator('.skill-row')).toHaveCount(103)
  await expect(tree.locator('article')).toHaveCount(43)
  const html = readFileSync(resolve('../dist/docs/v1/skills.html'), 'utf8')
  expect(html.match(/data-kind="(?:Outline|File|Guide|Procedure)"/g)).toHaveLength(103)
  expect(html).not.toMatch(/aiur-devices (phone|watch)|BO-(70|71)\.md/)
  const paths = await tree.locator('.source').evaluateAll(links => links.map(el => (el as HTMLAnchorElement).href))
  const plan = JSON.parse(readFileSync(resolve('../..', research, 'plan.json'), 'utf8'))
  const published = plan.tickets.filter((t: {id:string}) => !['BO-70','BO-71'].includes(t.id))
  expect(paths.filter(p => p.endsWith('#design')).sort()).toEqual(published.map((t: {id:string}) =>
    base + 'implementation/components/' + t.id + '.md#design').sort())
  expect(paths.filter(p => p.endsWith('/SKILL.md'))).toHaveLength(8)
  expect(paths.filter(p => !p.startsWith(base))).toEqual([
    'https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md',
    'https://github.com/aiur-team/aiur/blob/v1/components/verify/SKILL.md', updatesBrief
  ])
  const missing = await tree.locator('a[href^="#"]').evaluateAll(links =>
    links.map(l => (l as HTMLAnchorElement).hash).filter(id => !document.getElementById(id.slice(1))))
  expect(missing).toEqual([])
  const researchSkill = tree.locator('#aiur-research-spike')
  await researchSkill.locator('summary').click()
  await expect(researchSkill.locator('dd code')).toHaveText(['/aiur:research-spike','$aiur:research-spike'])
  await expect(researchSkill.locator('.references a')).toContainText(['its-everdred/research-spike','mattpocock/research'])
})

test('skill filters follow the spectrum and conditional routes reopen across categories and history', async ({page}) => {
  await page.goto('v1/skills')
  const tree = page.locator('.skill-tree')
  const buttons = tree.locator('nav button')
  await expect(buttons).toHaveText(['All 103','Plan 17','Orchestrate 18','Ship 16','Measure 15','Message 13','Integrate 22'])
  for (const [i,label] of categoryOrder.entries()) {
    await buttons.nth(i+1).click()
    await expect(tree.locator('section h2')).toHaveCount(1)
    await expect(tree.locator('section h2')).toContainText(label)
    await expect(buttons.nth(i+1)).toHaveAttribute('aria-pressed','true')
  }
  await buttons.nth(1).click()
  const start = tree.locator('#aiur-build-order')
  await start.locator('summary').focus()
  await page.keyboard.press('Enter')
  const target = tree.locator('#aiur-verify')
  await start.locator('.children a[href="#aiur-verify"]').click()
  await expect(page).toHaveURL(/skills#aiur-verify$/)
  await expect(target.locator('details')).toHaveAttribute('open','')
  await expect(target.locator('summary')).toBeFocused()
  await expect(target.locator('.source')).toHaveAttribute('href', 'https://github.com/aiur-team/aiur/blob/v1/components/verify/SKILL.md')
  await page.reload()
  await expect(target.locator('.detail')).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/skills\?category=plan$/)
  await expect(tree.locator('.skill-row')).toHaveCount(17)
  await tree.getByRole('searchbox').fill('no matching skill')
  await expect(tree.locator('.empty')).toBeVisible()
  await tree.getByText('Clear filters').click()
  await tree.getByRole('searchbox').fill('artifact-bridge')
  await expect(tree.locator('#artifact-bridge .source')).toHaveAttribute('href',/artifact-bridge\/SKILL.md$/)
  await expect(tree.locator('#aiur-artifact-bridge .source')).toHaveAttribute('href',/BO-63.md#design$/)
})

test('Updates links to its brief and opens only the selected branch from Integrate', async ({page}) => {
  await page.goto('v1/skills?category=extend#aiur-updates')
  const guide = page.locator('section[data-family="extend"] #aiur-updates')
  await expect(guide.locator('summary code')).toHaveText('/aiur updates')
  await expect(guide.locator('.source')).toHaveAttribute('href', updatesBrief)
  await expect(guide.locator('.detail')).toContainText('no model tokens')
  await expect(guide.locator('.children code')).toHaveText(['/aiur-research-spike', '/aiur-tools route', '/aiur-request'])
  await guide.locator('.children a[href="#aiur-request"]').click()
  await expect(page.locator('#aiur-request details')).toHaveAttribute('open','')
  await expect(page.locator('#aiur-research-spike details:not([open]), #aiur-tools-route details:not([open])')).toHaveCount(2)
})

test('skill branches reflow without clipped names or overlapping source links', async ({page}) => {
  await page.goto('v1/skills#aiur-login')
  await expect(page.locator('#aiur-login details')).toHaveAttribute('open','')
  await page.evaluate(async () => {
    await document.fonts.ready
    for (const d of document.querySelectorAll('.skill-row details')) (d as HTMLDetailsElement).open = true
  })
  for (const width of [320, 390, 576, 768, 1024, 1440]) {
    await page.setViewportSize({width,height:820})
    const errors = await page.locator('.skill-tree').evaluate(root => {
      const bad: string[] = []
      if (document.body.scrollWidth > innerWidth+1) bad.push('page width')
      for (const row of root.querySelectorAll('.skill-row')) {
        const link = row.querySelector('.source')!.getBoundingClientRect()
        if (link.width <= 0 || link.height <= 0) bad.push(row.id + ' missing link')
        for (const el of row.querySelectorAll('summary code,.task,.detail,.children a,.references a,dd,.source')) {
          const box = el.getBoundingClientRect()
          if (el.scrollWidth > el.clientWidth+1 || box.left < -1 || box.right > innerWidth+1) bad.push(row.id + ' overflow')
          if (el.matches('summary code,.task')) {
            const range = document.createRange()
            range.selectNodeContents(el)
            for (const r of range.getClientRects()) {
              if (r.right > link.left && r.bottom > link.top && r.top < link.bottom) bad.push(row.id + ' overlaps')
            }
          }
        }
      }
      return bad
    })
    expect(errors, String(width)).toEqual([])
  }
})
