import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { research } from '../scripts/audit'

type Port = { cli?: string, entry: string }
const source = resolve('../..', research, 'implementation/integration/interfaces.json')
const surfaces: (Port & { capability: string, more?: Port[] })[] = JSON.parse(readFileSync(source, 'utf8'))
const commands = surfaces.flatMap(s => s.capability === 'cli' ? [s.entry] :
  [s, ...(s.more ?? [])].flatMap(p => p.cli ? [p.cli] : []))
commands.push('aiur updates check', 'aiur donate preview PROJECT --component URL',
  ...['status', 'once', 'watch', 'pause', 'resume', 'revoke', 'history'].map(action => 'aiur donate ' + action))

test('CLI replaces its walkthrough with every planned command, including secondary actions', async ({ page }) => {
  await page.goto('?group=cli#component-detail')
  const table = page.getByRole('table', { name: 'Planned Aiur CLI commands' })
  await expect(table).toBeVisible()
  await expect(page.locator('.walkthrough[data-example=cli]')).toHaveCount(0)
  const expected = commands.map(c => c === 'aiur order show' ? c + ' --stdin --json' : c)
  const rows = table.locator('tbody tr')
  await expect(rows).toHaveCount(expected.length)
  await expect(table.getByRole('columnheader')).toHaveText(['Command', 'Flags', 'Description'])
  const displayed = await rows.evaluateAll(items => items.map(row =>
    [...row.querySelectorAll('code')].map(c => c.textContent).join(' ')))
  expect(displayed.sort()).toEqual(expected.sort())
  expect(await table.locator('th[scope=row]').allTextContents()).toEqual(expect.not.arrayContaining([expect.stringMatching(/--(stdin|json)/)]))
  await expect(rows.filter({ hasText: 'aiur order show' }).locator('td').first()).toHaveText('--stdin --json')
  await expect(rows.filter({ hasText: 'aiur updates check' }).locator('td')).toHaveText([
    '—', 'Read provider changes without starting work.'
  ])
  expect(await rows.evaluateAll(items => items.every(row => row.querySelector('td:last-child')?.textContent?.trim()))).toBe(true)
  await expect(table.getByRole('row').filter({ hasText: 'aiur ticket resume' })).toContainText('pause')
  await expect(table.getByRole('row').filter({ hasText: 'aiur request respond' })).toContainText(/respond|reply/i)
  const reference = page.locator('#cli-reference')
  await expect(reference).toContainText('unspecified')
  await expect(reference).toContainText('future integration')
  await expect(reference).toContainText('enrollment ID')
  await expect(reference).not.toContainText('--file')
  await expect(table).not.toContainText('donate.mjs')
})

for (const [theme, width] of [['light', 320], ['dark', 390], ['light', 1366], ['dark', 1366]] as const) {
  test.describe('CLI in ' + theme + ' at ' + width + 'px', () => {
    test.use({ viewport: { width, height: 800 }, isMobile: width < 500, contextOptions: { reducedMotion: 'reduce' } })
    test('searches the complete inventory without horizontal scrolling', async ({ page }) => {
      await page.addInitScript(mode => localStorage.setItem('aiur-theme', mode), theme)
      await page.goto('?group=cli#component-detail')
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      const panel = page.locator('#cli-reference')
      await expect(panel.getByRole('table')).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      expect(await panel.evaluate(el => {
        const bounds = el.getBoundingClientRect()
        return document.documentElement.scrollWidth <= innerWidth &&
          [el, ...el.querySelectorAll('table, tbody tr, tbody th, td, input')].every(node => {
            if (node.matches('.flags:has(span)') && !node.getClientRects().length) return true
            const box = node.getBoundingClientRect()
            return node.scrollWidth <= node.clientWidth + 1 && box.left >= bounds.left - 1 && box.right <= bounds.right + 1
          })
      }), theme + ' at ' + width).toBe(true)
      const search = panel.getByRole('searchbox')
      await search.fill('WORKSPACE retention')
      await expect(panel.getByRole('rowheader')).toHaveCount(2)
      await search.fill('--stdin')
      await expect(panel.getByRole('rowheader')).toHaveText('aiur order show')
      await search.fill('aiur definitely-missing')
      await expect(panel.getByRole('status')).toContainText('No matching commands')
      await search.press('Escape')
      await expect(panel.getByRole('rowheader')).toHaveCount(commands.length)
    })
  })
}
