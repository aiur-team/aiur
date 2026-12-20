import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { assemble } from '../scripts/audit'
import { harnessChecks } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/examples.mts'

const root = resolve('../..')
const { directory } = assemble(root)
const pageHtml = (file: string) => readFileSync(resolve('../dist/docs', file + '.html'), 'utf8')

test('review order covers the 78 guides in order of first implementation ticket', () => {
  const rows = [...directory.rows].sort((a,b) => a.reviewRank - b.reviewRank)
  expect(rows.map(r => r.reviewRank)).toEqual(Array.from({length:78},(_,i) => i+1))
  expect(rows.slice(0,8).map(r => r.id)).toEqual(['BO-01','BO-40','BO-41','BO-42','BO-15','BO-50','BO-02','BO-48'])
  for (const [index,row] of rows.entries()) {
    const nav = pageHtml('components/' + row.slug).match(/<nav class="review-order"[\s\S]*?<\/nav>/)?.[0] || ''
    expect(nav.match(/<option /g),row.id).toHaveLength(78)
    for (const peer of [rows[index-1],rows[index+1]].filter(Boolean)) {
      expect(nav,row.id).toContain('href="/docs/components/'+peer.slug+'"')
    }
  }
})

test('trust checks stay on the tickets that can verify them', () => {
  const checks = Object.entries(harnessChecks)
  for (const row of directory.rows) {
    const html = pageHtml('components/' + row.slug)
    const matches = checks.filter(([ticket]) => ticket.startsWith('V1-' + row.id.slice(3) + '-'))
    const links = html.match(/\/integration\/HARNESS\.md"/g) || []
    expect(links.length,row.id).toEqual(matches.length)
    for (const [ticket,check] of matches) {
      const block = html.split('<summary>' + ticket + ' · ')[1]?.split('</details>')[0] || ''
      expect(block,ticket).toContain(check)
    }
  }
})

test('reader links open the repository, formatted file or package page', () => {
  const pages = ['v1/benchmark','v1/aiur-claude', ...directory.rows.map(r=>'components/'+r.slug)]
  for (const file of pages) {
    const targets = Array.from(pageHtml(file).matchAll(/<a\b[^>]*? href="([^"]+)"/g),m=>m[1])
    const machine = /https:\/\/(?:api\.github\.com|raw\.githubusercontent\.com|registry\.npmjs\.org)\//
    expect(targets.filter(url=>machine.test(url)),file).toEqual([])
  }
  expect(pageHtml('v1/benchmark')).toContain('href="https://github.com/paperclipai/paperclip"')
})

test('CLI, Dashboard and Fleet View point to the same read-only gateway example', () => {
  const anchor = 'one-machine-two-projects'
  for (const slug of ['cli', 'dashboard', 'fleet-view']) {
    expect(pageHtml('components/' + slug)).toContain('href="/docs/components/group-gateway#' + anchor + '"')
  }
  const html = pageHtml('components/group-gateway')
  const example = html.split('id="' + anchor + '"')[1]?.split('<h2')[0] || ''
  expect(example).toContain('proposed commands are read-only')
  for (const command of ['aiur gateway inspect', 'gateway.inspect', 'aiur fleet show', 'fleet.show']) {
    expect(example).toContain('<code>' + command + '</code>')
  }
  for (const owner of ['project-runtime', 'host-capacity', 'fleet-view', 'cli', 'dashboard']) {
    expect(example).toContain('href="/docs/components/' + owner + '"')
  }
  expect(example).toContain('Offline before sending')
  expect(example).toContain('Lost reply after sending')
  expect(html).toContain('href="/docs/reference/cli-gateways"')
})

test('review begins with delegating one task and can jump to a later guide', async ({page}) => {
  await page.setViewportSize({width: 390,height:844})
  await page.goto('./')
  await page.locator('#plan').click()
  await expect(page).toHaveURL(/components\/group-runner$/)
  const nav = page.getByRole('navigation',{name:'Component review order'})
  await expect(nav.locator('select')).toHaveValue('BO-01')
  for (const img of await page.locator('.runner-diagrams img').all()) {
    await img.scrollIntoViewIfNeeded()
    await img.evaluate(async el => { await (el as HTMLImageElement).decode() })
  }
  await nav.getByRole('link',{name:'Next · Build Order'}).click()
  await expect(page.locator('h1')).toHaveText('Build Order')
  await nav.locator('select').selectOption('BO-48')
  await expect(page.locator('h1')).toHaveText('Dashboard')
  await expect(nav.locator('select')).toHaveValue('BO-48')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('V1 is home and the complete V0 guide keeps legacy bookmarks', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('h1')).toHaveText('Component guide')
  const map = page.locator('.guide-map')
  await expect(map.locator('.choices [data-family]')).toHaveCount(6)
  await expect(map.locator('.icons a')).toHaveCount(78)
  await map.getByRole('button', { name: 'Understand phase', exact: true }).click()
  await expect(map.locator('#phase-detail')).toContainText('Only the prototype waits for your Command')
  await expect(map.locator('#phase-detail')).toContainText('Sound design continues')
  await expect(map.locator('#phase-detail a[href="/docs/components/request"]')).toBeVisible()
  await map.getByRole('button', { name: 'Verify phase', exact: true }).click()
  await expect(map.locator('#phase-detail a').first()).toHaveAttribute('href', '/docs/components/pr-evidence-check')
  for (const { id, title } of directory.families) {
    const rows = directory.rows.filter(r => r.family === id)
    const button = map.locator('button[data-family="' + id + '"]')
    await button.click()
    await expect(button).toHaveAccessibleName('Clear ' + title + ' filter')
    await expect(map.locator('.icons a')).toHaveCount(rows.length)
    const paths = await map.locator('.icons a').evaluateAll(list => list.map(a => a.getAttribute('href')))
    expect(paths.sort()).toEqual(rows.map(r => '/docs/components/' + r.slug).sort())
    await button.click()
  }
  await map.locator('button[data-family="run"]').click()
  await page.reload()
  await expect(map.locator('.icons.detailed')).toBeVisible()
  await expect(map.getByRole('button', {name:'Verify phase', exact:true})).toHaveAttribute('aria-pressed','true')
  await map.locator('.all-link').click()
  await expect(page.locator('.family')).toHaveCount(1)
  await expect(page.locator('.family h2')).toContainText('Orchestrate')
  const area = directory.areas[0]
  await page.goto('components/?category='+encodeURIComponent(area))
  await expect(page.locator('.atlas-card')).toHaveCount(directory.rows.filter(r => r.area === area).length)
  await page.goto('./#the-label-lifecycle')
  await expect(page).toHaveURL(/\/docs\/v0\/#the-label-lifecycle$/)
  await expect(page.locator('#the-label-lifecycle')).toBeInViewport()
  await page.locator('.VPNavBarMenu').getByText('V1 docs', { exact:true }).click()
  await expect(page.locator('#overview')).toHaveText('Component guide')
})
