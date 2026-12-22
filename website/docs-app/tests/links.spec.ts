import { test, expect } from '@playwright/test'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { publicSkills } from '../scripts/skills'

const root = resolve('../..')
const dist = resolve('../dist/docs')
const file = (path: string) => readFileSync(resolve(dist, path), 'utf8')

test('guides keep planning links within Tickets & specs and omit private context', () => {
  // The skills directory links to its actual plans and cited guides. Keep
  // that exception exact so an unrelated research link still fails.
  const { entries, names } = publicSkills(root)
  const sources = new Set([names, ...entries.flatMap(s =>
    [s.source, s.rule?.href, ...s.sources.map(c => c.url)])])
  const paths = ['index.html', 'components.json', ...['components', 'v1'].flatMap(dir =>
    readdirSync(resolve(dist, dir)).filter(f => f.endsWith('.html')).map(f => dir + '/' + f))]
  for (const path of paths) {
    const html = file(path)
    expect(html.match(/\b(?:phone|watch)[ -]app\b/i)?.[0], path).toBeUndefined()
    const content = path === 'v1/skills.html' ? html.replace(/href="([^"]+)"/g,
      (attr, href) => sources.has(href.replaceAll('&amp;', '&')) ? '' : attr) : html
    const outside = content.replace(/<details [^>]*data-section="tickets-and-specs"[^>]*>[\s\S]*?<\/details>/g, '')
    expect(html, path).not.toMatch(/chatgpt\.com\/c\/|chatgpt\.site|khala\.aiur\.team\/join\/|<iframe|My review|aiur-library-1|node docs\/v1\.mts/)
    const bad = outside.match(/href="[^"]*\/docs\/research\/|github\.com\/aiur-team\/aiur\/(?:issues|pull)\/\d+|\b(?:BO|V1)-\d+\b/)
    expect(bad?.[0], path).toBeUndefined()
    expect(outside.replace(/<[^>]*>/g, '').match(/#\d{3,}\b/)?.[0], path).toBeUndefined()
  }
})

test('all new static links and fragment targets exist', () => {
  const seen = new Set<string>()
  const paths = ['index.html', ...['components', 'v1', 'v0', 'khala'].flatMap(dir =>
    readdirSync(resolve(dist, dir)).filter(f => f.endsWith('.html')).map(f => dir + '/' + f))]
  const missing = new Set<string>()
  for (const path of paths) {
    const html = file(path)
    const base = new URL(path.replace(/(index)?\.html$/, ''), 'https://aiur.team/docs/')
    for (const [, href] of html.matchAll(/<a\b[^>]*? href="([^"]+)"/g)) {
      if (!href.startsWith('/docs/') && !href.startsWith('#')) continue
      const url = new URL(href, base)
      if (seen.has(url.href)) continue
      seen.add(url.href)
      let target = url.pathname.slice(6)
      if (!target || target.endsWith('/')) target += 'index'
      if (!/\.(json|svg)$/.test(target)) target += '.html'
      const anchor = decodeURIComponent(url.hash.slice(1))
      if (!existsSync(resolve(dist, target)) || (anchor && !file(target).includes('id="' + anchor + '"'))) {
        missing.add(path + ' → ' + href)
      }
    }
  }
  expect([...missing]).toEqual([])
})

test('docs switcher offers Aiur and Khala while direct Archon links stay readable', async ({page}) => {
  for (const [path, current] of [['./','Aiur'], ['khala/quick-start','Khala'], ['archon/quick-start','Archon']]) {
    await page.goto(path)
    const button = page.getByRole('button',{name:current+' docs. Switch product'})
    await expect(button).toBeEnabled()
    await button.press('Enter')
    await expect(button).toHaveAttribute('aria-expanded','true')
    const menu = page.locator('#product-switcher-menu')
    await expect(menu.locator('.item-name')).toHaveText(['Aiur','Khala'])
    await page.keyboard.press('End')
    await expect(menu.getByRole('menuitemradio').last()).toBeFocused()
    await page.keyboard.press('Home')
    await expect(menu.getByRole('menuitemradio').first()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(button).toBeFocused()
  }
})

test('the product menu accepts keys only after its controls are ready', async ({page}) => {
  let resume!: () => void
  const boot = new Promise<void>(resolve => { resume = resolve })
  await page.route('**/assets/app.*.js', async route => { await boot; await route.continue() })
  await page.goto('archon/quick-start',{waitUntil:'commit'})
  const button = page.getByRole('button',{name:'Archon docs. Switch product'})
  try {
    await expect(button).toBeVisible()
    await expect.soft(button).toBeDisabled({timeout:1000})
  } finally { resume() }
  await expect(button).toBeEnabled()
  await button.press('Enter')
  await expect(page.getByRole('menuitemradio').first()).toBeFocused()
  await page.keyboard.press('End')
  await expect(page.getByRole('menuitemradio').last()).toBeFocused()
})
