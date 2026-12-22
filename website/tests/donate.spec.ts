import { test, expect } from '@playwright/test'
import { expectStackPosition } from './support/stack'

test('Donate stack explains standing permission and draft PRs', async ({ page }) => {
  await page.goto('/#components')
  await page.locator('#stackMap [data-stack-id="donate"]').hover()
  await expect(page.locator('#stackExample')).toContainText('Set limits once')
  await expect(page.locator('#stackExample')).toContainText('draft PRs')
})

test('Donate footer opens the shared setup guide with a distinct, copyable donor prompt', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  const donate = page.getByRole('contentinfo').getByRole('link', { name: 'Build Aiur', exact: true })
  await expect(donate).toHaveAttribute('href', '/docs/donate')
  const footer = page.locator('#help-build')
  const preferred = page.locator('#ask-agent')
  const invitation = await footer.locator('.prompt p').innerText()
  await expect(page.locator('#discover h2')).toHaveText(['Use Aiur','Build Aiur'])
  await expect(page.locator('#discover hgroup p')).toHaveText([
    'Ship faster with a software factory', 'Donate your unused tokens today'
  ])
  await expect(page.locator('a[href="#discover"]')).toHaveText('Use Aiur')
  const readMore = page.locator('#discover .primary')
  for (const width of [1440, 960, 390, 320]) {
    await page.setViewportSize({ width, height:820 })
    const [ask, help] = await page.locator('#discover .prompt').evaluateAll(nodes =>
      nodes.map(el => el.getBoundingClientRect().toJSON()))
    const cta = await readMore.evaluate(el => el.getBoundingClientRect().toJSON())
    expect(cta.width).toBeGreaterThanOrEqual(170)
    expect(cta.height).toBeGreaterThanOrEqual(56)
    expect(cta.top).toBeGreaterThan(help.bottom)
    expect(Math.abs((cta.left + cta.right) - (ask.left + help.right))).toBeLessThan(2)
    if (width > 760) {
      expect(ask.right).toBeLessThan(help.left)
      expect(help.top).toBe(ask.top)
      expect(help.height).toBe(ask.height)
    } else {
      expect(ask.bottom).toBeLessThan(help.top)
      expect(help.left).toBe(ask.left)
    }
    expect(help.right).toBeLessThanOrEqual(width)
  }
  await footer.getByRole('button',{name:'Copy donation prompt'}).click()
  await expect(footer.getByRole('status')).toHaveText('Copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(invitation)
  await expect(preferred.getByRole('status')).toBeEmpty()
  const otherSites: string[] = []
  page.on('request', req => {
    if (req.isNavigationRequest() || req.frame() === page.mainFrame()) {
      const url = new URL(req.url())
      if (/^https?:$/.test(url.protocol) && url.origin !== new URL(page.url()).origin) otherSites.push(url.origin)
    }
  })
  expect(invitation).toBe('Help build Aiur with my spare tokens that would otherwise expire. Use the https://aiur.team/docs/donate component to open PRs to it.')
  await donate.click()
  const card = page.getByRole('article',{name:'Donate',exact:true})
  await expect(card).toBeInViewport()
  const install = card.locator('.aiur-command')
  const copy = install.getByRole('button',{name:'Copy prompt'})
  const text = await install.locator('.aiur-command__text').innerText()
  expect(text).toContain('https://raw.githubusercontent.com/aiur-team/aiur/v1/components/donate/SKILL.md')
  expect(text).toContain('node components/donate/donate.mjs preview')
  expect(text).not.toBe(invitation)
  await expect(card.locator('a[href="/docs/donate/agent.md"]')).toHaveCount(0)
  // An agent may start with the homepage's alternate text before it opens Donate.
  const index = await page.request.get('/llms.txt')
  expect(index.ok()).toBe(true)
  const onboarding = await index.text()
  expect(onboarding).toContain('https://aiur.team/docs/donate/agent.md')
  expect(onboarding).toMatch(/private estimate[\s\S]+reminder[\s\S]+recurring contributions[\s\S]+at setup/)
  expect(onboarding).toMatch(/v1\/quick-start\).*coming soon/i)
  const guide = await page.request.get('/docs/donate/agent.md')
  expect(guide.ok()).toBe(true)
  const setup = await guide.text()
  // Some static hosts serve Markdown as plain text without an explicit charset.
  expect((await guide.body()).toString('latin1')).toEqual(setup)
  await expect(page.locator('head link[rel=alternate][type="text/markdown"]')).toHaveAttribute('href','/docs/donate/agent.md')
  expect(setup).toContain('https://raw.githubusercontent.com/aiur-team/aiur/v1/components/donate/SKILL.md')
  expect(setup).toMatch(/my spare subscription tokens[\s\S]+Ask how I'd like to help[\s\S]+Set up with my permission/)
  expect(setup).toContain('80%')
  expect(setup).toContain('40%')
  expect(setup).toContain('20%')
  expect(setup).toContain('30% of each full allowance')
  expect(setup).toContain('minimum balance or total cap')
  expect(setup).toContain('168 hours')
  expect(setup).not.toMatch(/one (supervised task|open issue|draft PR)/i)
  for (const message of [onboarding, setup, text]) {
    expect(message).not.toMatch(/ask (?:separately|before)|approve (?:each|publication)|supervised task|new consent|fresh approval/i)
    expect(message).toMatch(/draft (?:PRs|pull requests)/i)
    expect(message).toMatch(/at setup/i)
  }
  expect(setup).toContain('until I pause or revoke')
  expect(setup).toContain('Never approve, queue or merge')
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 820 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(copy).toBeVisible()
  }
  await copy.click()
  await expect(install.getByRole('status')).toHaveText('Copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    Object.defineProperty(document, 'execCommand', {value:() => false})
  })
  await copy.click()
  await expect(install.getByRole('status')).toHaveText('Copy failed')
  await expect(install.locator('.aiur-command__text')).toHaveText(text)
  expect(otherSites).toEqual([])
})

test.use({ contextOptions: { reducedMotion: 'reduce' } })

test('Donate opens directly and keeps the standalone helper separate from planned integrations', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/?category=usage&level=4#component/donate')
  const card = page.getByRole('article', { name: 'Donate' })
  await expect(card.locator('.unitCommands dt')).toHaveText(['CLI'])
  await expect(card.locator('code')).toHaveText(['node components/donate/donate.mjs next'])
  await expect(card.locator('.edgeList dt')).toHaveText(['Planned connections'])
  await expect(card.locator('.edgeList a')).toHaveText(['Budget', 'Runner', 'Usage'])
  await expect(card).toContainText('a project you choose')
  await expect(card.locator('[href="/donate/"]')).toHaveCount(0)
  await expect(card.getByRole('link', { name: 'Read more' })).toHaveAttribute('href', '/docs/donate')
  await expectStackPosition(page, 'donate', { category: 'usage', level: 4 })
  await expect(page.getByRole('button', { name: 'Previous component' })).toHaveAttribute('title', 'Previous — Models')
  await page.getByRole('button', { name: 'Next component' }).click()
  await expect(page.locator('#componentName')).toHaveText('Experiments')
  await expect(page.locator('#about [href="/donate/"]')).toHaveCount(0)
})

test('both prompts remain readable without scripts, with the primary invitation first', async ({ browser }) => {
  const page = await browser.newPage({ javaScriptEnabled: false })
  try {
    await page.goto('/')
    const invitations = page.locator('.prompt p')
    await expect(invitations).toHaveCount(2)
    await expect(invitations.first()).toContainText('improve our workflow')
    await expect(invitations.first()).toBeVisible()
    const donate = await invitations.last().textContent()
    expect(donate).toContain('https://aiur.team/docs/donate component to open PRs')
    await page.goto('/donate/')
    await expect(page).toHaveURL(/\/docs\/donate\/?$/)
    await expect(page.locator('.aiur-command__text')).toContainText('components/donate/SKILL.md')
    await expect(page.locator('a[href="/docs/donate/agent.md"]')).toHaveCount(0)
  } finally {
    await page.close()
  }
})
