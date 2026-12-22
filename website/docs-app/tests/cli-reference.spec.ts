import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { commandManifest } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/cli-manifest.mts'
import { research } from '../scripts/audit'
import { commandAnchor } from '../scripts/command-anchor'

const read = (name: string) => JSON.parse(readFileSync(resolve('../..', research,
  'implementation/integration', name + '.json'), 'utf8'))
const interfaces = read('interfaces'), groups = read('groups')
const commands = commandManifest(interfaces, groups).map(row => row.command)
const manifest = commandManifest(interfaces, groups, true)
const proposals = manifest.filter(row => row.proposed)

test('component guides keep CLI candidates separate from planned commands', () => {
  const { components } = JSON.parse(readFileSync(resolve('../dist/docs/components.json'), 'utf8'))
  const candidates: string[] = []
  for (const tool of components) {
    if (!tool.cliProposals) continue
    const html = readFileSync(resolve('../dist/docs/components', tool.slug + '.html'), 'utf8')
    expect(html).toContain('CLI proposals')
    for (const proposal of tool.cliProposals) {
      expect(tool.commands).not.toContain(proposal.cli)
      expect(tool.interfaces.some((op: {entry: string}) => op.entry === proposal.entry)).toBe(false)
      const row = proposals.find(item => item.command.split(' --')[0] === proposal.cli)
      expect(row).toMatchObject({entry: proposal.entry, purpose: proposal.help})
      expect(html).toContain('href="/docs/components/cli#' + commandAnchor(proposal.cli) + '"')
      candidates.push(proposal.cli)
    }
  }
  expect(candidates.sort()).toEqual(proposals.map(row => row.command.split(' --')[0]).sort())
})

test('CLI replaces its walkthrough with every planned command, including secondary actions', async ({ page }) => {
  await page.goto('?group=cli#component-detail')
  const table = page.getByRole('table', { name: 'Planned Aiur CLI commands' })
  await expect(table).toBeVisible()
  await expect(page.locator('.walkthrough[data-example=cli]')).toHaveCount(0)
  const entry = page.locator('article [data-section=interfaces]')
  await expect(entry.locator('h2')).toHaveText('Commands')
  await expect(entry.locator('a[href="#command-help"]')).toHaveText('aiur --help')
  await expect(entry.locator('a[href="#cli-reference"]')).toBeVisible()
  await expect(entry.locator('.route-list')).toHaveCount(0)
  // Namespaces are controls, not commands. Additional design candidates must
  // carry a visible status and must not replace a published command.
  const all = table.locator('tr.command-row')
  const rows = table.locator('tr.command-row:not(:has(.proposed))')
  await expect(rows).toHaveCount(commands.length)
  await expect(all).toHaveCount(manifest.length)
  await expect(table.getByRole('columnheader')).toHaveText(['Command', 'Flags', 'Description'])
  const anchors = await all.evaluateAll(items => items.map(row => ({
    id: row.id, href: row.querySelector('th a')?.getAttribute('href'),
    command: [...row.querySelectorAll('th code, .command-flags')].map(c => c.textContent).join(' '),
    proposed: row.querySelector('.proposed')?.textContent,
    purpose: row.querySelector('.purpose')?.textContent
  })))
  expect(new Set(anchors.map(row => row.id)).size).toBe(anchors.length)
  expect(anchors.map(row => row.command).sort()).toEqual(manifest.map(row => row.command).sort())
  expect(anchors.filter(row => !row.proposed).map(row => row.command).sort()).toEqual([...commands].sort())
  for (const {id, href, command, proposed, purpose} of anchors) {
    expect(id, command).toBe(commandAnchor(command))
    expect(href, command).toBe('#' + id)
    expect(purpose, command).toBe(manifest.find(row => row.command === command)?.purpose)
    if (!commands.includes(command)) expect(proposed, command).toBe('Proposed')
  }
  expect(await rows.locator('th[scope=row]').allTextContents()).toEqual(expect.not.arrayContaining([expect.stringMatching(/--(stdin|json)/)]))
  await expect(rows.filter({ hasText: 'aiur order show' }).locator('td').first()).toHaveText('--stdin --json')
  await expect(rows.filter({ hasText: 'aiur updates check' }).locator('.flags, .purpose')).toHaveText([
    '—', 'Read provider changes without starting work.'
  ])
  expect(await all.evaluateAll(items => items.every(row => row.querySelector('td:last-child')?.textContent?.trim()))).toBe(true)
  await expect(table.locator('#command-ticket-resume')).toContainText('pause')
  await expect(table.locator('#command-request-respond')).toContainText(/respond|reply/i)
  const reference = page.locator('#cli-reference')
  await expect(reference.getByRole('status')).toHaveText(commands.length + ' planned, ' + proposals.length + ' proposed')
  expect(await reference.evaluate(el => el.outerHTML)).not.toMatch(/\b(?:BO|V1)-\d+\b/)
  await expect(reference).toContainText('unspecified')
  await expect(reference).toContainText('future integration')
  await expect(reference).toContainText('enrollment ID')
  expect(anchors.every(row => !row.command.includes('--file'))).toBe(true)
  await expect(table).not.toContainText('donate.mjs')
})

test('proposal bookmarks and search distinguish commands from optional Fleet filters', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('components/cli#command-agent-progress')
  const panel = page.locator('#cli-reference')
  const search = panel.getByRole('searchbox')
  const progress = panel.locator('#command-agent-progress')
  await expect(progress).toBeFocused()
  await expect(progress.locator('.proposed')).toBeVisible()
  await expect(progress.locator('.command-flags')).toHaveText('--percent --step --key')
  await expect(progress.locator('.command-owner')).toHaveAttribute('href', '/docs/?group=runner#component-detail')
  await expect(panel.locator('#command-agent-run')).toBeVisible()
  await expect(panel.locator('#command-agent-run .proposed')).toHaveCount(0)
  await search.fill('proposed')
  await expect(panel.locator('tr.command-row:visible .proposed')).toHaveCount(proposals.length)
  await expect(panel.locator('tr.command-row:visible:not(:has(.proposed))')).toHaveCount(1)
  const fleet = panel.locator('#command-fleet-show')
  const view = manifest.find(row => row.command === 'aiur fleet show')!.viewProposal!
  for (const query of ['--view', 'fleet --role', 'stale reports']) {
    await search.fill(query)
    await expect(panel.locator('tr.command-row')).toHaveCount(1)
    await expect(fleet.locator('.proposal-label')).toHaveText('Proposed filters')
    await expect(fleet.locator('.view-proposal code')).toBeVisible()
    await expect(fleet.locator('.view-proposal code')).toHaveText(view.flags.join(' '))
    await expect(fleet.locator('.view-help')).toHaveText(view.help)
    await expect(fleet.locator('th .proposed')).toHaveCount(0)
  }
  await search.fill('listeners proposed')
  await expect(panel.locator('#command-message-send .command-owner')).toHaveText('Listeners')
  await page.evaluate(() => { location.hash = 'command-fleet-show' })
  await expect(fleet).toBeFocused()
  await expect(search).toHaveValue('')
  await page.goto('components/cli?view=agent#command-event-emit')
  const event = panel.locator('#command-event-emit')
  await expect(event).toBeFocused()
  await expect(event.locator('.command-owner')).toHaveAttribute('href', '/docs/?group=events&view=agent#component-detail')
})

test('namespaces expand independently by keyboard and search preserves the chosen groups', async ({ page }) => {
  await page.goto('./?group=cli#component-detail')
  const panel = page.locator('#cli-reference')
  const donate = panel.getByRole('button', { name: 'aiur donate', exact: true })
  const ticket = panel.getByRole('button', { name: 'aiur ticket', exact: true })
  const status = panel.locator('#command-donate-status')
  const search = panel.getByRole('searchbox')
  await expect(donate).toHaveAttribute('aria-expanded','false')
  await expect(donate).toHaveAttribute('aria-controls',/\bcommand-donate-status\b/)
  await expect(status).toBeHidden()
  await expect(panel.locator('#command-help')).toBeVisible()
  await donate.press('Enter')
  await expect(donate).toBeFocused()
  await expect(donate).toHaveAttribute('aria-expanded','true')
  await expect(status).toBeVisible()
  await ticket.press('Space')
  await expect(status).toBeVisible()
  await expect(panel.locator('#command-ticket-resume')).toBeVisible()
  await donate.press('Space')
  await expect(status).toBeHidden()
  await search.fill('DONATE status')
  await expect(status).toBeVisible()
  await expect(panel.locator('.namespace-toggle')).toHaveCount(0)
  await search.press('Escape')
  await expect(search).toBeFocused()
  await expect(donate).toHaveAttribute('aria-expanded','false')
  await expect(ticket).toHaveAttribute('aria-expanded','true')
  await expect(status).toBeHidden()
})

test('named command bookmarks work on load, after a filter and on the same page', async ({page}) => {
  await page.setViewportSize({width:320,height:740})
  await page.goto('components/cli#command-ticket-resume')
  const panel = page.locator('#cli-reference')
  const resume = panel.locator('#command-ticket-resume')
  const search = panel.getByRole('searchbox')
  await expect(resume).toBeFocused()
  await expect(resume).toBeInViewport()
  await expect(panel.getByRole('button',{name:'aiur ticket',exact:true})).toHaveAttribute('aria-expanded','true')
  await search.fill('not-a-command')
  await expect(panel.getByRole('table')).toHaveCount(0)
  await page.evaluate(() => { location.hash = 'command-donate-watch' })
  await expect(panel.locator('#command-donate-watch')).toBeFocused()
  await expect(search).toHaveValue('')
  await expect(panel.locator('#command-donate-watch')).toBeInViewport()
  await search.fill('donate')
  await panel.locator('a[href="#command-donate-history"]').press('Enter')
  await expect(page).toHaveURL(/#command-donate-history$/)
  await expect(search).toHaveValue('donate')
  await page.reload()
  await expect(panel.locator('#command-donate-history')).toBeInViewport()
  await expect(panel.locator('#command-donate-history')).toBeFocused()
})

test('the same command link works from a group and an individual guide', async ({page}) => {
  for (const pageUrl of ['?group=runner#component-detail','components/group-runner']) {
    await page.goto(pageUrl)
    const run = page.locator('article [data-section=interfaces] a[href$="#command-agent-run"]')
    await expect(run).toHaveText('aiur agent run')
    await run.press('Enter')
    await expect(page).toHaveURL(/\/docs\/components\/cli#command-agent-run$/)
    await expect(page.locator('#command-agent-run')).toBeInViewport()
    await expect(page.locator('#command-agent-run')).toBeFocused()
  }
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
      for (const toggle of await panel.locator('.namespace-toggle').all()) await toggle.click()
      await expect(panel.locator('.command-row:not(:visible)')).toHaveCount(0)
      await page.evaluate(() => document.fonts.ready)
      expect(await panel.evaluate(el => {
        const bounds = el.getBoundingClientRect()
        return document.documentElement.scrollWidth <= innerWidth &&
          [el, ...el.querySelectorAll('table, tbody tr, tbody th, td, input')].every(node => {
            if (node.matches('.flags:has(.no-flags)') && !node.getClientRects().length) return true
            const box = node.getBoundingClientRect()
            return node.scrollWidth <= node.clientWidth + 1 && box.left >= bounds.left - 1 && box.right <= bounds.right + 1
          })
      }), theme + ' at ' + width).toBe(true)
      const search = panel.getByRole('searchbox')
      await search.fill('WORKSPACE retention')
      await expect(panel.locator('tr.command-row:not(:has(.proposed)):visible')).toHaveCount(2)
      await search.fill('--stdin')
      await expect(panel.locator('tr.command-row:not(:has(.proposed)):visible th')).toHaveText('aiur order show')
      await search.fill('aiur definitely-missing')
      await expect(panel.getByRole('status')).toContainText('No matching commands')
      await search.press('Escape')
      await expect(panel.locator('tr.command-row:not(:has(.proposed)):visible')).toHaveCount(commands.length)
    })
  })
}
