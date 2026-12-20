import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { assemble } from '../scripts/audit'
import { loadOptions } from '../../../docs/research/2026-12-17-reuse-options/reuse.mts'

const root = resolve('../..')
const { entries, directory } = assemble(root)

test('component pages link every reuse candidate and distinguish the priced alternative', () => {
  const options = new Map(loadOptions(root).map(o => [o.id, o.tools]))
  for (const { summary: r, ticket } of entries) {
    const path = 'components/' + r.slug + '.html'
    const html = readFileSync(resolve('../dist/docs', path), 'utf8')
    const review = html.split('id="reuse-options"')[1]?.split('<h2')[0] ?? ''
    const tools = options.get(r.id)!
    expect(review.match(/<strong>Also considered<\/strong>/g)?.length, path).toBe(tools.length - 1)
    for (const tool of tools) {
      expect(review.includes('href="' + tool.url.replaceAll('&', '&amp;') + '"'), path + ' missing ' + tool.name).toBe(true)
    }
    for (const expected of ['Open for review', 'Aiur package wrapper', '<code>' + ticket.component + '</code>',
      'Dependency impact', 'Direct build estimate of ', 'Reuse estimate of ', 'Candidate terms', 'Also considered', 'Research suggestion']) {
      expect(review.includes(expected), path + ' missing ' + expected).toBe(true)
    }
  }
})

test('search finds every component using a shared SDK by product and package name', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('v1/roadmap#reuse-options')
  const comparisons = page.getByRole('region', { name: 'Compare reuse options' })
  const rows = comparisons.getByRole('listitem')
  const input = comparisons.getByRole('searchbox')
  const agents = ['Agent Runner', 'Voice Conversation', 'Executor']
  for (const [tool, owners] of [
    ['DBOS', ['Workflow Engine']], ['LangGraph', ['Workflow Engine']],
    ['Vercel AI SDK', ['Agent Runner', 'Usage Ledger']],
    ['OpenAI Agents SDK', agents], ['@openai/agents', agents]
  ] as const) {
    await input.fill(tool)
    await expect(rows).toHaveCount(owners.length)
    for (const owner of owners) {
      const item = rows.filter({ has: page.getByRole('link', { name: owner, exact: true }) })
      await expect(item).toContainText(tool)
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('reuse comparison opens the cost of replacing a specific prototype', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('v1/roadmap#reuse-options')
  const comparisons = page.getByRole('region', { name: 'Compare reuse options' })
  const rows = comparisons.getByRole('listitem')
  await expect(rows).toHaveCount(directory.rows.length)
  const role = comparisons.getByLabel('Bash scope')
  await role.selectOption('Primary')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('TUI')
  await expect(rows.last()).toContainText('Session Launcher')
  await role.selectOption('Operation')
  await expect(rows).toHaveCount(10)
  await role.selectOption('Existing')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Experiment Statistics')
  await role.selectOption('None')
  await expect(rows).toHaveCount(65)
  await comparisons.getByRole('button', { name: 'Reset comparison' }).click()
  await comparisons.getByRole('searchbox').fill('bash')
  await expect(rows).toHaveCount(13)
  await comparisons.getByRole('searchbox').clear()
  await comparisons.getByLabel('First approach').selectOption('Bridge')
  await expect(rows).toHaveCount(8)
  await comparisons.getByLabel('Order by').selectOption('reuse')
  await expect(rows.last()).toContainText('Host Actions')
  const input = comparisons.getByRole('searchbox')
  await input.fill('no-such-dependency')
  await expect(rows).toHaveCount(0)
  await comparisons.getByRole('button', { name: 'Reset comparison' }).click()
  await expect(rows).toHaveCount(directory.rows.length)
  await input.fill('graphology')
  await expect(rows).toHaveCount(1)
  await rows.getByRole('link', { name: 'Build Order' }).click()
  await expect(page).toHaveURL(/#reuse-options$/)
  await expect(page.locator('summary#reuse-options')).toBeVisible()
  const main = page.locator('main')
  await expect(main.getByText('Open for review', { exact: true })).toBeVisible()
  await expect(main.getByText(/^Direct build estimate of [0-9.]+–[0-9.]+ days$/)).toBeVisible()
  await expect(main.getByText(/^Reuse estimate of [0-9.]+–[0-9.]+ days$/)).toBeVisible()
  await expect(main.getByRole('link', { name: 'Aiur package wrapper' })).toHaveAttribute('href', /architecture#interfaces$/)
  await expect(main.getByText('Later removal', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})
