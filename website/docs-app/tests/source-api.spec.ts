import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

test('Experimental source links stay separate from the proposed calls', async ({ page }) => {
  const { revision } = JSON.parse(readFileSync('../v1-source.json', 'utf8'))
  const { files } = JSON.parse(readFileSync('../../docs/api.json', 'utf8'))
  const path = 'components/group-runner/src/recovery.ts'
  const entry = files.find((f: {path: string}) => f.path === path)
    .entries.find((e: {name: string}) => e.name === 'recoverAttempt')
  await page.setViewportSize({ width: 320, height: 700 })
  const loads: string[] = []
  page.on('request', request => {
    const owner = request.url().match(/aiur-api-([a-z-]+)\./)
    if (owner) loads.push(owner[1])
  })
  await page.goto('?group=runner#component-detail')
  const api = page.locator('article .source-api')
  await expect(api.locator('h2')).toContainText('Experimental')
  await expect(api.locator('pre:visible')).toHaveCount(0)
  expect(loads).toEqual([])
  await api.getByRole('button', { name: /Source API/ }).press('Enter')
  await api.getByRole('button', { name: 'recoverAttempt', exact: true }).click()
  await expect(api.locator('pre:visible')).toHaveText(entry.signature)
  expect(loads).toEqual(['group-runner'])
  await expect(api.getByRole('link')).toHaveAttribute('href',
    'https://github.com/aiur-team/aiur/blob/' + revision + '/' + path + '#L' + entry.line)
  await expect(page.locator('#tool-group-runner a[href$="#signature-recoverAttempt"]')).toBeVisible()
  expect(await api.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)

  await page.goto('./components/group-runner?view=agent#source-api')
  await expect(api.locator('h2 button')).toHaveAttribute('aria-expanded', 'true')
  await expect(api.locator('pre:visible').filter({ hasText: 'recoverAttempt' })).toHaveCount(1)
  await expect(api.locator('pre:visible').filter({ hasText: 'openSession' })).toHaveCount(1)
})

test('an unavailable owner leaves its guide and pinned source accessible', async ({ page }) => {
  const { revision } = JSON.parse(readFileSync('../v1-source.json', 'utf8'))
  await page.route('**/*aiur-api-verify.*.js', route => route.abort())
  await page.goto('?group=verify#component-detail')
  const api = page.locator('article .source-api')
  await api.getByRole('button', { name: /Source API/ }).click()
  await expect(api.getByRole('alert')).toContainText('Reference unavailable')
  await expect(api.getByRole('link', { name: 'View source' })).toHaveAttribute('href',
    'https://github.com/aiur-team/aiur/blob/' + revision + '/docs/api.json')
  await expect(api.locator('.declaration')).toHaveCount(0)
  await expect(page.getByRole('article', { name: 'Verify', exact: true })).toBeVisible()
})

test.describe('Static source reference', () => {
  test.use({ javaScriptEnabled: false })
  test('links directly to the pinned declaration index without JavaScript', async ({ page }) => {
    const { revision } = JSON.parse(readFileSync('../v1-source.json', 'utf8'))
    await page.goto('./components/group-runner?view=agent#source-api')
    const link = page.locator('.source-api').getByRole('link', { name: 'View source' })
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href', 'https://github.com/aiur-team/aiur/blob/' + revision + '/docs/api.json')
  })
})
