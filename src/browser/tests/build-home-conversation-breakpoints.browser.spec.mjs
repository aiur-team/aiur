import { test, expect } from '@playwright/test'
import { mountConversation, scenario } from './support/build-conversation.mjs'
import { dashboardCredentials } from './support/layout-worker.mjs'

test.use({ httpCredentials: dashboardCredentials, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })

const AT = 1791407600000
const work = [
  { id: 'read:1', k: 'say', text: 'Reading the ticket', at: AT },
  { id: 'edit:1', k: 'tool', name: 'Edit', arg: 'lib/a.ex', res: 'ok', at: AT + 1000 },
  { id: 'commit:1', k: 'tool', name: 'Bash', arg: 'git commit -m "Add a"', res: 'ok', at: AT + 2000 },
  { id: 'test:1', k: 'tool', name: 'Bash', arg: 'mix test test/a_test.exs', res: 'ok', at: AT + 3000 },
  { id: 'ci:1', k: 'tool', name: 'Bash', arg: 'gh pr checks 1', res: 'lint failed', at: AT + 4000 },
  { id: 'ci:fix', k: 'tool', name: 'Edit', arg: 'lib/a.ex', res: 'ok', at: AT + 5000 },
  { id: 'ci:say', k: 'say', text: 'Fixed the lint failure', at: AT + 6000 },
]

test('a commit, a test run and a CI fix render as ordered phase sections, only the current one open', async ({ page }, info) => {
  await mountConversation(page, info)
  await scenario(page, 'kinds', { entries: work })
  const sections = page.locator('#cv-log > .cv-phase')
  await expect(sections).toHaveCount(5)
  await expect(sections.locator('> summary')).toHaveText([/^Reading ticket · 1 step/, /^Progress · 1 step/, /^Commits · 1 step/, /^Testing · 1 step/, /^CI fixes · 3 steps/])
  for (let i = 0; i < 4; i++) await expect(sections.nth(i)).not.toHaveAttribute('open', '')
  await expect(sections.nth(4)).toHaveAttribute('open', '')
  await expect(sections.nth(4).locator('[data-eid="ci:say"]')).toBeVisible()

  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await page.evaluate(() => document.querySelector('#cv-log').scrollWidth <= document.querySelector('#cv-log').clientWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath(`conversation-phases-${width}.png`) })
  }
})

test('the timeline lists one summary row per phase and jumps into a closed section', async ({ page }, info) => {
  await mountConversation(page, info)
  await scenario(page, 'kinds', { entries: work })
  await page.locator('#cv-tab-timeline').click()
  const rows = page.locator('.bm-workphases button')
  await expect(rows).toHaveCount(5)
  await expect(rows.nth(1).locator('span')).toHaveText('Progress · 1 file edited · lib/a.ex')
  await expect(rows.nth(1).locator('small')).toContainText('1 step')
  await expect(rows.nth(2).locator('span')).toHaveText('Commits · git commit -m "Add a" · ok')
  await expect(rows.nth(2).locator('small')).toContainText('1 step')
  await expect(rows.nth(3).locator('span')).toHaveText('Testing · mix test test/a_test.exs · ok')
  await expect(rows.nth(4).locator('span')).toHaveText('CI fixes · Fixed the lint failure')
  await expect(page.locator('#cv-panel-timeline')).not.toContainText('No recorded activity')
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.screenshot({ path: info.outputPath(`timeline-phases-${width}.png`) })
  }
  await rows.nth(2).click()
  await expect(page.locator('#cv-tab-conversation')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.cv-phase[data-phase="commits"]')).toHaveAttribute('open', '')
  await expect(page.locator('[data-eid="commit:1"]')).toBeVisible()
})

test('live entries open a new phase section and collapse the previous one unless the reader opened it', async ({ page }, info) => {
  await mountConversation(page, info)
  await scenario(page, 'kinds', { entries: work.slice(0, 2) })
  await page.locator('.cv-phase[data-phase="reading"] > summary').click()
  await page.evaluate(entries => window.buildConversation.fx.appendEntries(entries), work.slice(2, 4))
  await expect(page.locator('#cv-log > .cv-phase')).toHaveCount(4)
  await expect(page.locator('.cv-phase[data-phase="reading"]')).toHaveAttribute('open', '')
  await expect(page.locator('.cv-phase[data-phase="progress"]')).not.toHaveAttribute('open', '')
  await expect(page.locator('.cv-phase[data-phase="testing"]')).toHaveAttribute('open', '')
})

test('loading an earlier page regroups the older rows into their own sections', async ({ page }, info) => {
  await mountConversation(page, info)
  const entries = [
    { id: 'read:early', k: 'say', text: 'Earlier reading', at: AT },
    { id: 'ev:breakpoint:1:implementation_started', k: 'ev', ev: 'milestone', label: 'Implementation started', sub: 'phase.work.start', at: AT + 1 },
    { id: 'work:early', k: 'say', text: 'Earlier work', at: AT + 2 },
    ...Array.from({ length: 100 }, (_, index) => ({ id: `tail:${index}`, k: 'say', text: `Turn ${index}`, at: AT + 3 + index })),
  ]
  await scenario(page, 'kinds', { entries })
  await expect(page.locator('#cv-log > .cv-phase')).toHaveCount(1)
  await page.locator('#cv-log').evaluate(log => { log.scrollTop = 0; log.dispatchEvent(new Event('scroll')) })
  await expect(page.locator('#cv-log [data-k]')).toHaveCount(103)
  await expect(page.locator('#cv-log > .cv-phase > summary')).toHaveText([/^Reading ticket · 1 step/, /^Progress · 102 steps/])
  await expect(page.locator('.cv-phase[data-phase="reading"]')).not.toHaveAttribute('open', '')
  await expect(page.locator('.cv-phase[data-phase="progress"] [data-eid="work:early"]')).toHaveCount(1)
})
