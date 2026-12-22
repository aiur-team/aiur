import { test, expect } from '@playwright/test'

test('Donate footer opens a local-only prompt with a working copy fallback and agent guide', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  const donate = page.getByRole('contentinfo').getByRole('link', { name: 'Donate' })
  await expect(donate).toHaveAttribute('href', '/donate/')
  const otherSites: string[] = []
  page.on('request', req => {
    if (req.isNavigationRequest() || req.frame() === page.mainFrame()) {
      const url = new URL(req.url())
      if (/^https?:$/.test(url.protocol) && url.origin !== new URL(page.url()).origin) otherSites.push(url.origin)
    }
  })
  await donate.click()
  await expect(page.getByRole('heading', { name: 'Donate to Aiur' })).toBeVisible()
  const prompt = page.getByLabel('Your prompt')
  const text = await prompt.inputValue()
  expect(text).toContain('https://aiur.team/donate/agent.md')
  expect(text).toContain('Ask before setup, work or sharing')
  expect(text).toContain('Never use paid credits')
  const guide = await page.request.get('/donate/agent.md')
  expect(guide.ok()).toBe(true)
  expect(await guide.text()).toContain('https://raw.githubusercontent.com/aiur-team/aiur/v1/components/donate/SKILL.md')
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 820 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(page.getByRole('button', {name: 'Copy prompt'})).toBeVisible()
  }
  await page.getByRole('button', { name: 'Copy prompt' }).click()
  await expect(page.getByRole('status')).toHaveText(/Copied/)
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text)
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await prompt.fill('Check my model only.')
  await page.getByRole('button', { name: 'Copy prompt' }).click()
  await expect(page.getByRole('status')).toHaveText(/Prompt selected/)
  expect(await prompt.evaluate(el => (el as HTMLTextAreaElement).selectionEnd)).toBe('Check my model only.'.length)
  const toggle = page.getByRole('button', {name:'Dark mode'})
  const before = await toggle.getAttribute('aria-pressed')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true')
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--aiur-color-fg').trim())).toBeTruthy()
  expect(otherSites).toEqual([])
})

test.use({ contextOptions: { reducedMotion: 'reduce' } })

test('Donate opens directly and keeps the standalone helper separate from planned integrations', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/?category=usage&level=4#component/donate')
  const card = page.getByRole('article', { name: 'Donate' })
  await expect(card.locator('.unitCommands dt')).toHaveText(['CLI'])
  await expect(card.locator('code')).toHaveText(['node components/donate/donate.mjs list'])
  await expect(card.locator('.edgeList dt')).toHaveText(['Planned connections'])
  await expect(card.locator('.edgeList a')).toHaveText(['Budget', 'Runner', 'Usage'])
  await expect(card.getByRole('link', { name: 'Help build Aiur' })).toHaveAttribute('href', '/donate/')
  await expect(card.getByRole('link', { name: 'Read more' })).toHaveAttribute('href', '/docs/?group=donate#component-detail')
  await expect(page.locator('.stepCount')).toHaveText('2 / 3')
  await page.getByRole('button', { name: 'Next component' }).click()
  await expect(page.locator('#componentName')).toHaveText('Experiments')
  await expect(page.locator('#about [href="/donate/"]')).toHaveCount(0)
})
