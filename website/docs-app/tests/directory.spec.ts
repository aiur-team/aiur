import { test, expect } from '@playwright/test'
import { resolve } from 'node:path'
import { catalog } from '../scripts/usage'

const { directory } = catalog(resolve('../..'))

test('one directory expands the chosen component and keeps its neighbors in reading order', async ({page}) => {
  await page.goto('./')
  const sidebar = page.locator('.group-nav')
  await expect(page.locator('h1')).toHaveText('All components')
  await expect(sidebar.getByRole('heading')).toHaveText('Components')
  const all = sidebar.getByRole('link', {name:'All', exact:true})
  await expect(all.locator('svg')).toHaveCount(1)
  await expect(all).toHaveAttribute('aria-current','page')
  const directory = page.locator('#browse')
  await expect(directory.locator('.atlas-card')).toHaveCount(45)
  const before = await directory.locator('.group-name').evaluateAll(items => items.map(el => el.id))
  await directory.evaluate(el => el.setAttribute('data-retained','yes'))
  await sidebar.getByRole('button', {name:'Orchestrate'}).click()
  await sidebar.getByRole('link', {name:'Runner',exact:true}).click()
  await expect(page.locator('#brief-title')).toHaveText('Runner')
  await expect(directory.locator('.atlas-card:visible')).toHaveCount(44)
  await expect(directory.locator('.catalog-family')).toHaveCount(6)
  const following = page.locator('#component-detail ~ .atlas-card:visible').first()
  const title = await following.locator('h3').getAttribute('id')
  await following.click()
  await expect(page.locator('#brief-title')).not.toHaveText('Runner')
  await expect(page.locator('.user-guide')).toHaveCount(1)
  await expect(page.locator('#component-detail')).toBeInViewport()
  await expect(sidebar.locator('a[aria-current]')).toHaveAttribute('href', '/docs/?group='+title!.slice(6)+'#component-detail')
  await page.goBack()
  await expect(page.locator('#brief-title')).toHaveText('Runner')
  await all.click()
  await expect(page.locator('.user-guide')).toHaveCount(0)
  await expect(directory).toHaveAttribute('data-retained','yes')
  expect(await directory.locator('.group-name').evaluateAll(items => items.map(el => el.id))).toEqual(before)
})

test('V0 overview, V1 status, skills and the directory share navigation and typography', async ({page}) => {
  await page.goto('./')
  const nav = page.locator('.VPSidebar')
  await expect(nav.locator('.VPSidebarItem.level-0 > .item .text')).toHaveText(['Aiur V0','Aiur V1'])
  await expect(nav.locator('.VPSidebarItem.level-1 > .item .text')).toHaveText(['Overview','Getting started','All skills'])
  const heading = () => page.locator('h1').evaluate(el => {
    const s = getComputedStyle(el)
    return [s.fontFamily, s.fontSize, s.fontWeight, s.lineHeight, s.letterSpacing]
  })
  const style = await heading()
  for (const [label, title] of [['Overview','Aiur V0'],['Getting started','Getting started'],['All skills','All skills']]) {
    await nav.getByRole('link',{name:label, exact:true}).click()
    await expect(page.locator('h1')).toHaveText(title)
    expect(await heading()).toEqual(style)
    if (label === 'Overview') await expect(page.locator('main a[href="/docs/v0/"]')).toBeVisible()
    if (label === 'Getting started') {
      await expect(page.locator('main')).toContainText('Coming soon')
      await expect(page.locator('main')).toContainText('one component at a time')
      await expect(page.locator('main blockquote')).toHaveCount(0)
    }
  }
  await nav.getByRole('button',{name:'Measure',exact:true}).click()
  await nav.getByRole('link',{name:'Donate',exact:true}).click()
  await expect(page.locator('#brief-title')).toHaveText('Donate')
  await expect(page.locator('.catalog-family')).toHaveCount(6)
  await expect(page.locator('.user-guide')).toBeInViewport()
})

test('direct references keep the directory and old V0 bookmarks still work', async ({ page }) => {
  await page.goto('components/group-runner')
  await expect(page.locator('.brief-single')).toBeInViewport()
  await expect(page.locator('.catalog-family')).toHaveCount(6)
  await page.getByRole('button',{name:'Close component details'}).click()
  await expect(page.locator('.atlas-card:visible')).toHaveCount(45)
  const area = directory.areas[0]
  await page.goto('components/?category='+encodeURIComponent(area))
  await expect(page.locator('.atlas-card')).toHaveCount(directory.rows.filter(r => r.area === area).length)
  await page.goto('./#the-label-lifecycle')
  await expect(page).toHaveURL(/\/docs\/v0\/#the-label-lifecycle$/)
  await expect(page.locator('#the-label-lifecycle')).toBeInViewport()
  await page.locator('.VPNavBarMenu').getByText('V1 docs', { exact:true }).click()
  await expect(page.locator('#overview')).toHaveText('All components')
})

test('component search accepts input only when ready', async ({page}) => {
  let resume!: () => void
  const boot = new Promise<void>(resolve => { resume = resolve })
  await page.route('**/assets/app.*.js', async route => { await boot; await route.continue() })
  const search = page.getByRole('searchbox',{name:'Search components'})
  await page.goto('components/',{waitUntil:'commit'})
  try {
    await expect(search).toBeVisible()
    await expect.soft(search).toBeDisabled({timeout:1000})
  } finally { resume() }
  await expect(search).toBeEnabled()
  await search.fill('Model Registry')
  await expect(page.locator('.atlas-card')).toHaveCount(1)
})

test('component search keeps typed text when leaving a direct reference', async ({page}) => {
  const search = page.getByRole('searchbox',{name:'Search components'})
  await page.goto('components/group-runner')
  await expect(page.locator('.brief-single')).toBeInViewport()
  await search.click()
  await page.keyboard.type('Host Capacity',{delay:65})
  await expect(search).toHaveValue('Host Capacity')
  await expect(search).toBeFocused()
  await expect(page.locator('.atlas-card h3')).toHaveText('Host Capacity')
  await expect(page.locator('h1')).toHaveText('All components')
  await expect(page.locator('.group-nav a[aria-current]')).toHaveText('All')
  await search.press('Enter')
  await expect(page.locator('#brief-title')).toHaveText('Host Capacity')
  await expect(page.locator('.catalog-family')).toHaveCount(6)
  await page.getByRole('button',{name:'Close component details'}).click()
  await expect(search).toHaveValue('Host Capacity')
  await expect(search).toBeFocused()
})
