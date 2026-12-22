// One browser contract covers cross-site theme persistence and shared marketing component accessibility.
import { installFixture } from './support/install'
import { expect, test } from '@playwright/test'

const themes = ['light', 'dark'] as const

test('homepage establishes the canonical default theme', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('aiur-theme'))).toBe('dark')
})

test('light homepage preference is applied before module hydration', async ({ page }) => {
  // The preference must survive even when the application module never hydrates.
  await page.route('**/assets/index-*.js', route => route.abort())
  await page.addInitScript(() => {
    localStorage.setItem('aiur-theme', 'light')
    ;(window as typeof window & { darkHomepageObserved?: boolean }).darkHomepageObserved = false
    new MutationObserver(() => {
      if (document.documentElement.getAttribute('data-theme') === 'dark') {
        ;(window as typeof window & { darkHomepageObserved?: boolean }).darkHomepageObserved = true
      }
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  })

  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  expect(await page.evaluate(() => (window as typeof window & { darkHomepageObserved?: boolean }).darkHomepageObserved)).toBe(false)
  const init = page.locator('script[src$="/aiur-style/init/theme-init.js"]')
  expect(await init.getAttribute('type')).not.toBe('module')
  expect(await init.evaluate(script => {
    const stylesheet = document.querySelector('link[rel="stylesheet"]')!
    return Boolean(script.compareDocumentPosition(stylesheet) & Node.DOCUMENT_POSITION_FOLLOWING)
  })).toBe(true)
})

test('the light homepage uses the handbook sand and shared surfaces', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('aiur-theme', 'light'))
  await page.goto('/')
  const styles = await page.evaluate(() => {
    const root = document.documentElement
    const color = (selector: string) => getComputedStyle(document.querySelector(selector)!).backgroundColor
    const token = (name: string) => {
      const swatch = document.createElement('span')
      swatch.style.backgroundColor = 'var(--aiur-color-' + name + ')'
      document.body.append(swatch)
      const value = getComputedStyle(swatch).backgroundColor
      swatch.remove()
      return value
    }
    return {
      sand: getComputedStyle(root).backgroundColor === token('bg'),
      catalog: color('#components') === token('surface-3'),
      picker: color('#mapLevel') === token('surface')
    }
  })
  expect(styles).toEqual({ sand: true, catalog: true, picker: true })
})

test('GitHub moves into a compact footer with the docs and license', async ({ page }) => {
  await page.goto('/')
  const github = page.getByRole('link', { name: 'GitHub repository' })
  await page.evaluate(() => document.fonts.ready)
  await expect(page.locator('#mast a[aria-label="GitHub repository"]')).toHaveCount(0)
  await expect(page.locator('footer')).not.toContainText(/©|contributors/i)
  await expect(page.locator('#board-lane')).toHaveCount(0)
  await expect(page.locator('footer a[aria-label="GitHub repository"]')).toHaveAttribute('href','https://github.com/aiur-team/aiur')
  await expect(page.locator('footer').getByRole('link',{name:'Docs',exact:true})).toHaveAttribute('href','/docs/')
  await expect(page.locator('footer').getByRole('link',{name:'License'})).toHaveAttribute('href',/aiur-team\/aiur\/blob\/main\/LICENSE/)
  for (const width of [1280, 390, 360, 350, 320]) {
    await github.scrollIntoViewIfNeeded()
    expect(await github.evaluate(el=>!!el.querySelector('svg'))).toBe(true)
    await page.setViewportSize({width, height: 780})
    await github.scrollIntoViewIfNeeded()
    await expect(github).toBeInViewport({ratio: 1})
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    const positions = await page.locator('.branding,.controls,#menu').evaluateAll(items => items.map(x => {
      const { left, right } = x.getBoundingClientRect()
      return { left, right }
    }))
    expect(positions[0].right).toBeLessThan(positions[1].left)
    expect(positions[2].right).toBeLessThanOrEqual(width)
  }
})

test('light preference is applied before docs hydration', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('aiur-theme', 'light')
    localStorage.setItem('vitepress-theme-appearance', 'dark')
    ;(window as typeof window & { darkThemeObserved?: boolean }).darkThemeObserved = false
    new MutationObserver(() => {
      if (document.documentElement.classList.contains('dark')) {
        ;(window as typeof window & { darkThemeObserved?: boolean }).darkThemeObserved = true
      }
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  })

  // Block application hydration so only the synchronous shared init can repair the stale key.
  await page.route('**/assets/app.*.js', route => route.abort())
  await page.goto('/docs/guide/quick-start')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  expect(await page.evaluate(() => (window as typeof window & { darkThemeObserved?: boolean }).darkThemeObserved)).toBe(false)
  expect(await page.evaluate(() => localStorage.getItem('vitepress-theme-appearance'))).toBe('light')
})

for (const theme of themes) {
  test(`${theme} guide labels and receipt outcomes stay readable on tinted surfaces`, async ({ page }) => {
    const check = async (label: import('@playwright/test').Locator) => {
      await expect(label).toBeVisible()
      expect.soft(contrastRatio(...await renderedColors(label)), label.toString()).toBeGreaterThanOrEqual(4.5)
    }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(mode => localStorage.setItem('aiur-theme', mode), theme)
    await page.goto('/docs/v1/overview#launch')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    const action = page.locator('#launch a.action-method').first()
    await check(action.locator('.action-kind'))
    await action.hover()
    await check(action.locator('.action-kind'))

    await page.goto('/docs/v1/skills')
    await check(page.getByRole('navigation', { name: 'Filter skills by category' }).getByRole('button').first())

    await page.goto('/docs/components/group-runner?view=agent')
    const receipt = page.getByRole('region', { name: 'Example run receipt' })
    await check(receipt.locator('dt').first())
    await check(receipt.locator('button[aria-pressed=false]').first())
    await expect(receipt.locator('button')).toHaveCount(3)
    for (const choice of await receipt.locator('button').all()) {
      await choice.click()
      await expect(choice).toHaveAttribute('aria-pressed', 'true')
      await check(choice)
      await check(receipt.locator('[data-result]'))
    }
  })

  test(`${theme} theme remains accessible across home and docs`, async ({ page }) => {
    // Quarantined: owner #6654, expires 2026-11-10
    test.skip(theme === 'light', 'Quarantined: owner #6654, expires 2026-11-10')
    await page.addInitScript((savedTheme) => {
      localStorage.setItem('aiur-theme', savedTheme)
    }, theme)

    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await page.locator('#themeToggle').click()
    await expect.poll(() => page.evaluate(() => localStorage.getItem('aiur-theme'))).toBe(opposite(theme))
    await page.locator('#themeToggle').click()

    // Keep the app module delayed so this contract exercises the pre-hydration click race.
    await page.route('**/assets/app.*.js', async route => {
      const response = await route.fetch()
      await new Promise(resolve => setTimeout(resolve, 1_500))
      await route.fulfill({ response })
    })
    await page.getByRole('link', { name: 'Docs' }).first().click()
    await expect(page).toHaveURL(/\/docs\/$/)
    await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/)
    expect(localStorageTheme(await page.evaluate(() => localStorage.getItem('aiur-theme')))).toBe(theme)

    const docsThemeToggle = page.locator('.VPSwitchAppearance:visible').first()
    await page.waitForFunction(() => Boolean(document.querySelector('#app') && (document.querySelector('#app') as HTMLElement & { __vue_app__?: unknown }).__vue_app__))
    await docsThemeToggle.click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', opposite(theme))
    await expect.poll(() => page.evaluate(() => localStorage.getItem('aiur-theme'))).toBe(opposite(theme))
    await docsThemeToggle.click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)

    const contrast = await page.evaluate(() => {
      const styles = getComputedStyle(document.documentElement)
      return {
        muted: styles.getPropertyValue('--aiur-color-muted').trim(),
        brandButton: {
          foreground: styles.getPropertyValue('--vp-button-brand-text').trim(),
          background: styles.getPropertyValue('--vp-button-brand-bg').trim()
        },
        backgrounds: [
          styles.getPropertyValue('--aiur-color-bg').trim(),
          styles.getPropertyValue('--aiur-color-bg-2').trim()
        ]
      }
    })
    for (const background of contrast.backgrounds) {
      expect(contrastRatio(contrast.muted, background)).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrastRatio(contrast.brandButton.foreground, contrast.brandButton.background)).toBeGreaterThanOrEqual(4.5)

    await page.locator('.VPNavBarMenu').getByRole('link', { name:'V0 docs' }).click()
    await page.locator('.v0-handbook .VPButton.brand').click()
    await expect(page).toHaveURL(/\/docs\/guide\/quick-start/)
    const codeLanguageLabel = page.locator('.lang').first()
    await expect.poll(async () => contrastRatio(...await renderedColors(codeLanguageLabel))).toBeGreaterThanOrEqual(4.5)

    const homeLink = page.getByRole('link', { name: 'Home', exact: true })
    await expect(homeLink).toHaveAttribute('href', 'https://aiur.team/')
    await expect(homeLink).toHaveAttribute('target', '_self')
    await page.route('https://aiur.team/', (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Aiur home</title><h1>Aiur</h1>'
    }))
    const pageCount = page.context().pages().length
    await homeLink.click()
    await expect(page).toHaveURL('https://aiur.team/')
    expect(page.context().pages()).toHaveLength(pageCount)
  })
}

test('dark brand CTA interaction states meet contrast requirements', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('aiur-theme', 'dark'))
  await page.goto('/docs/v1/quick-start')
  const cta = page.locator('.guide-actions').getByRole('link', { name: 'All components', exact: true })
  await expect(cta).toHaveAttribute('href', '/docs/')

  await cta.hover()
  expect(contrastRatio(...await colors(cta))).toBeGreaterThanOrEqual(4.5)

  await page.mouse.move(0, 0)
  await cta.focus()
  expect(contrastRatio(...await colors(cta))).toBeGreaterThanOrEqual(4.5)
})

function localStorageTheme(value: string | null): 'light' | 'dark' | null {
  return value === 'light' || value === 'dark' ? value : null
}

function opposite(theme: 'light' | 'dark'): 'light' | 'dark' {
  return theme === 'light' ? 'dark' : 'light'
}

function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string) => {
    const channels = hex.match(/[a-f\d]{2}/gi)?.map((value) => Number.parseInt(value, 16) / 255) ?? []
    const linear = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
  }
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

async function colors(locator: import('@playwright/test').Locator): Promise<[string, string]> {
  return locator.evaluate((element) => {
    const styles = getComputedStyle(element)
    const toHex = (color: string) => {
      const channels = color.match(/\d+/g)?.slice(0, 3).map(Number) ?? []
      return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
    }
    return [toHex(styles.color), toHex(styles.backgroundColor)]
  })
}

async function renderedColors(locator: import('@playwright/test').Locator): Promise<[string, string]> {
  return locator.evaluate((element) => {
    // Let the browser resolve color-mix and composite translucent fills in paint order.
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const paint = canvas.getContext('2d', { willReadFrequently: true })!
    const read = () => '#' + Array.from(paint.getImageData(0, 0, 1, 1).data.slice(0, 3),
      value => value.toString(16).padStart(2, '0')).join('')
    const layers = []
    for (let el: Element | null = element; el; el = el.parentElement) {
      layers.push(getComputedStyle(el).backgroundColor)
    }
    for (const fill of layers.reverse()) {
      paint.fillStyle = fill
      paint.fillRect(0, 0, 1, 1)
    }
    const background = read()
    paint.fillStyle = getComputedStyle(element).color
    paint.fillRect(0, 0, 1, 1)
    return [read(), background]
  })
}

test('marketing features use the shared 720px breakpoint', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 700, height: 900 })
  await page.goto(installFixture)
  await page.evaluate(() => document.fonts.ready)
  const grid = page.locator('.aiur-features')
  await grid.scrollIntoViewIfNeeded()
  const screenshot = testInfo.outputPath('features-700px.png')
  await grid.screenshot({ path: screenshot })
  await testInfo.attach('features-700px', { path: screenshot, contentType: 'image/png' })
  const columns = () => grid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length)
  expect(await columns()).toBe(2)
  await page.setViewportSize({ width: 720, height: 900 })
  expect(await columns()).toBe(2)
  await page.setViewportSize({ width: 721, height: 900 })
  expect(await columns()).toBe(3)
  await page.setViewportSize({ width: 440, height: 900 })
  expect(await columns()).toBe(1)
})

test('shared command tabs support keyboard selection and announce copies', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto(installFixture)
  const prompt = page.getByRole('tab', { name: 'Prompt', exact: true })
  const npm = page.getByRole('tab', { name: 'npm', exact: true })
  await prompt.focus()
  await prompt.press('ArrowRight')
  await expect(npm).toBeFocused()
  await expect(npm).toHaveAttribute('aria-selected', 'true')
  await expect(prompt).toHaveAttribute('tabindex', '-1')
  await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'tab-npm')
  await page.getByRole('button', { name: 'Copy install command' }).click()
  await expect(page.getByRole('status')).toHaveText('Copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('npm i -g aiur-cli')
  await expect(page.locator('#nextSteps')).toHaveAttribute('aria-hidden', 'false')
  await npm.press('Home')
  await expect(prompt).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('status')).toBeEmpty()
  await expect(page.locator('#nextSteps')).toHaveAttribute('aria-hidden', 'true')
  await expect(page.getByRole('button', { name: 'Dark mode', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: 'Aiur', exact: true })).toBeVisible()
})

test('light marketing scroll cue meets text contrast', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('aiur-theme', 'light'))
  await page.goto(installFixture)
  expect(contrastRatio(...await renderedColors(page.locator('.aiur-scrollcue')))).toBeGreaterThanOrEqual(4.5)
})

for (const theme of themes) {
  test(`docs ${theme} walkthrough and CLI accents remain legible on tinted surfaces`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(saved => localStorage.setItem('aiur-theme', saved), theme)
    const readable = async (selector: string) => {
      const item = page.locator(selector).first()
      await expect(item).toBeVisible()
      const values = await renderedColors(item)
      expect(contrastRatio(...values), selector + ' ' + values.join(' on ')).toBeGreaterThanOrEqual(4.5)
    }
    await page.goto('/docs/v1/overview#handoff')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await readable('.journey .guide-heading span')
    await readable('.journey [role=tab][aria-selected=true]')
    await readable('#handoff .fork-path > b')
    const action = '#handoff .activity[data-component="tickets"]'
    await readable(`${action} .action-tag`)
    await readable(`${action} .action-kind`)
    await readable(`${action} .action-method code`)
    await readable(`${action} a.action-method[href$="#command-ticket-show"]`)
    await readable(`${action} .action-actor`)
    await readable('#handoff .recovery summary')
    await page.goto('/docs/?group=cli#component-detail')
    await readable('#cli-reference .flags code:visible')
    await readable('#cli-reference .namespace-count')
    await readable('#cli-reference p a')
    await page.goto('/docs/?group=analytics#component-detail')
    await readable('[data-section="skills"] .reference-link')
    await readable('[data-section="connections"] dt')
    await readable('[data-section="connections"] a')
  })

  test(`docs ${theme} CTA uses shared fill colours`, async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(saved => localStorage.setItem('aiur-theme', saved), theme)
    await page.goto('/docs/v1/quick-start')
    const cta = page.locator('.guide-actions').getByRole('link', { name: 'All components', exact: true })
    await expect(cta).toHaveAttribute('href', '/docs/')
    await expect(cta).toHaveCSS('background-color', 'rgb(31, 87, 196)')
    await cta.hover()
    await expect(cta).toHaveCSS('background-color', 'rgb(26, 74, 168)')
    const path = testInfo.outputPath(`docs-cta-${theme}-hover.png`)
    await cta.screenshot({ path })
    await testInfo.attach('CTA hover', { path, contentType: 'image/png' })
  })
}

for (const theme of themes) {
  test(`docs ${theme} keyboard focus uses shared offset`, async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(saved => localStorage.setItem('aiur-theme', saved), theme)
    await page.goto('/docs/')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    const focused = page.locator(':focus-visible')
    const path = testInfo.outputPath(`docs-focus-${theme}.png`)
    await page.screenshot({ path })
    await testInfo.attach('Keyboard focus', { path, contentType: 'image/png' })
    await expect(focused).toHaveCSS('outline-offset', '3px')
    await expect(focused).toHaveCSS('outline-width', '2px')
    await expect(focused).toHaveCSS('outline-color', theme === 'dark' ? 'rgb(47, 134, 255)' : 'rgb(31, 87, 196)')
  })
}
