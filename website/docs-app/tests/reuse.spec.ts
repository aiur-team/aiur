import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { historicalAudit } from '../scripts/audit'
import { displayName } from '../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs'
import { catalog, type PublicGuide } from '../scripts/usage'
import { groups, loadOptions, location, range } from '../../../docs/research/2026-12-17-reuse-options/reuse.mts'

const root = resolve('../..')
const { entries } = historicalAudit(root)
const names = new Map(entries.map(({ ticket }) => [ticket.id, displayName(ticket)]))
const options = loadOptions(root)

test('the repository keeps both estimates, candidate sources and the cost to replace a prototype', () => {
  const guides = groups.map(group => readFileSync(resolve(root, location, 'guide', group + '.md'), 'utf8')).join('\n')
  const headings = Array.from(guides.matchAll(/^## (BO-\d+)$/gm), m => m[1])
  expect(headings).toEqual([...names.keys()].sort())
  expect(options.map(row => row.id)).toEqual(headings)
  for (const row of options) {
    const block = guides.split('## ' + row.id + '\n')[1].split('\n## ')[0]
    expect(block, row.id).toContain('/implementation/components/' + row.id + '.md)')
    expect(block, row.id).toContain(row.alternative.source)
    const lines = block.split('\n')
    for (const tool of row.tools) {
      const candidate = lines.find(line => line.includes('[' + tool.name + '](<' + tool.url + '>)'))
      expect(candidate, row.id + ' missing ' + tool.name).toContain(tool.terms)
    }
    for (const [name, days] of [['Direct', row.direct], ['Reuse', row.reuse]] as const) {
      expect(lines.find(line => line.startsWith('- **' + name + ' ')), row.id).toContain(range(days) + ' days')
    }
    if (row.route === 'Bridge') {
      const removal = lines.find(line => line.startsWith('**Later removal**'))
      expect(removal, row.id).toContain(range(row.removal!.days) + ' days')
      expect(removal, row.id).toContain(row.removal!.plan)
    }
  }
})

test('shared tools and shell boundaries remain traceable to the components considering them', () => {
  const agents = ['Agent Runner', 'Voice Conversation', 'Executor']
  for (const [tool, owners] of [
    ['graphology', ['Build Order']],
    ['DBOS', ['Workflow Engine']], ['LangGraph', ['Workflow Engine']],
    ['Vercel AI SDK', ['Agent Runner', 'Usage Ledger']],
    ['OpenAI Agents SDK', agents], ['@openai/agents', agents]
  ] as const) {
    const matches = options.filter(row => row.tools.some(t => t.name.includes(tool)))
    expect(matches.map(row => names.get(row.id)), tool).toEqual(owners)
  }
  const shell = (role: string) => options.filter(row => row.language.bash === role).map(row => names.get(row.id))
  expect(shell('Primary')).toEqual(['TUI', 'Session Launcher'])
  expect(shell('Existing')).toEqual(['Experiment Statistics'])
  expect(shell('Operation')).toHaveLength(10)
  expect(shell('Shortcut')).toEqual(['Model Registry'])
  expect(shell('None')).toHaveLength(64)
  expect(options.filter(row => row.route === 'Bridge')).toHaveLength(8)
})

test('public guides and their machine-readable versions leave estimates and implementation notes in the repository', () => {
  const dist = resolve('../dist/docs')
  const { components }: { components: PublicGuide[] } = JSON.parse(readFileSync(resolve(dist, 'components.json'), 'utf8'))
  const { rows, plans } = catalog(root).directory
  expect(components.map(guide => guide.slug).sort()).toEqual(rows.map(row => row.slug).sort())
  const planning = /\b(?:BO|V1)-\d{2}\b|\/docs\/research\/|github\.com\/aiur-team\/aiur\/(?:issues|pull)\/|Implementation units|Dependency impact|(?:Direct build|Reuse) estimate of|Candidate terms|Research suggestion|Also considered|Later removal/
  for (const guide of components) {
    const html = readFileSync(resolve(dist, 'components', guide.slug + '.html'), 'utf8')
    const article = html.match(/<article\b[^>]*\buser-guide\b[\s\S]*?<\/article>/)?.[0] ?? ''
    expect(article, guide.name).toContain('class="guide-example"')
    expect(article, guide.name).toContain('data-section="tickets-and-specs"')
    // Allow only the owner's exact destinations. Implementation notes and
    // estimates still belong in the repository, even inside the disclosure.
    const plan = plans[guide.slug]
    let prose = article
    for (const url of [plan.spec, ...plan.issues.map(issue => issue.url)]) {
      const href = 'href="' + url + '"'
      expect(prose, guide.name).toContain(href)
      prose = prose.replace(href, '')
    }
    expect(prose, guide.name).not.toMatch(planning)
    expect(JSON.stringify(guide), guide.name).not.toMatch(planning)
    const keys = ['ticket', 'tickets', 'effort', 'approach', 'confidence', 'reuse', 'tools', 'research']
    expect(keys.filter(key => Object.hasOwn(guide, key)), guide.name).toEqual([])
  }
})

test('a saved reuse bookmark leads a phone reader to a Dashboard example and its recovery steps', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('v1/roadmap#reuse-options')
  await expect(page.locator('main #reuse-options')).toHaveCount(1)
  await page.locator('main').getByRole('link', { name: 'Dashboard', exact: true }).click()
  const guide = page.getByRole('article', { name: 'Dashboard' })
  await expect(guide.locator('#brief-title')).toHaveText('Dashboard')
  await guide.locator('summary#capabilities').click()
  const example = guide.locator('.guide-example')
  await expect(example).toBeVisible()
  await expect(example.locator('dd').first()).toContainText('review a Request')
  await expect(example.locator('dd').last()).toContainText('confirm a Command')
  await guide.locator('summary#recovery').click()
  await expect(guide.locator('[data-section="recovery"] .topic-body')).toContainText('check its revision')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})
