import { test, expect } from '@playwright/test'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { publicSkills } from '../scripts/skills'
import { catalog, userGuides } from '../scripts/usage'
import { coverage } from '../scripts/verified'
import { comparePort, readPortInputs } from '../scripts/port-checks.mjs'

const root = resolve('../..')
const dist = resolve('../dist/docs')
const { directory } = catalog(root)
const operationIssues = new Set(Object.values(directory.plans).flatMap(plan => plan.issues.map(issue => issue.url)))
const file = (path: string) => readFileSync(resolve(dist, path), 'utf8')

// Model filenames use internal identifiers. Permit only the exact reviewed source anchor.
const verified = coverage(userGuides(root).directory)
const modelLabels = new Map([...verified.components, ...verified.handoffs].flatMap(row =>
  row.models.map(m => [m.url, 'Read ' + m.name + ' model'] as const)))
function withoutModelSources(html: string) {
  return html.replace(/<a href="([^"]+)" aria-label="([^"]+)">\s*Model\b/g, (tag, href, label) =>
    modelLabels.get(href) === label ? tag.replace(href, '') : tag)
}

test('only the corresponding model link can contain a model filename', () => {
  const { url, name } = verified.components[0].lead
  const start = '<a href="' + url + '" aria-label="Read ' + name + ' model">'
  expect(file('v1/verified.html')).toContain(start)
  const anchor = start + 'Model</a>'
  expect(withoutModelSources(anchor)).toBe(anchor.replace(url, ''))
  for (const wrong of [anchor.replace(name, 'Another'), anchor.replace('#L', '#L9'), anchor.replace('>Model', '>BO-01')])
    expect(withoutModelSources(wrong)).toBe(wrong)
})

const followUps = new Map([
  ['https://github.com/aiur-team/aiur/issues/9906', 'Worker cards and timeline'],
  ['https://github.com/aiur-team/aiur/issues/9282', 'Check ticket visibility'],
])

// The public V0 audit links the exact tickets, PRs and original replay evidence.
function withoutPortEvidence(html: string) {
  const { revision, scenarios } = comparePort(readPortInputs())
  const repo = 'https://github.com/aiur-team/aiur/'
  const base = repo + 'blob/' + revision + '/docs/research/'
  const files = ['README.md#what-the-checks-prove', '2026-12-29.md#what-changed-for-an-operator', 'components.md']
  const sources = new Set(files.map(file => base + '2026-12-27-v0-outcomes/' + file))
  sources.add(repo + 'blob/1b55e3546f5c88527a39357f55caa20446f679c5/docs/research/2026-12-27-v0-outcomes/2026-12-28.md#same-queue-two-readers')
  const labels = new Map<string, string>()
  for (const { file, id, n, later } of scenarios) {
    sources.add(base + '2026-12-15-aiur-v1-component-review/implementation/integration/history/' + file + '.md#' + id.toLowerCase())
    labels.set(repo + 'issues/' + n, '#' + n)
    for (const pr of later?.prs ?? []) labels.set(repo + 'pull/' + pr, '#' + pr)
  }
  return html.replace(/<a href="([^"]+)"(?: data-v-[a-f0-9]+)?>([^<]+)<\/a>/g, (tag, href, label) => {
    const marker = labels.get(href)
    if (marker && (label === marker || label.endsWith(' ' + marker))) return label.slice(0, -marker.length)
    return sources.has(href) || followUps.get(href) === label ? label : tag
  })
}

test('unrelated or mislabeled links remain visible to the public guide guard', () => {
  for (const url of ['issues/1', 'pull/1', 'blob/v1/docs/research/private.md', 'issues/9096']) {
    const link = '<a href="https://github.com/aiur-team/aiur/' + url + '">#1</a>'
    expect(withoutPortEvidence(link)).toEqual(link)
  }
})

test('each Dashboard follow-up names the check on its own ticket', () => {
  const page = file('v1/legacy.html')
  for (const [href, name] of followUps) {
    const link = page.match(new RegExp('<a href="' + href + '"[^>]*>' + name + '</a>'))?.[0] ?? ''
    expect(withoutPortEvidence(link), href).toEqual(name)
    for (const other of followUps.keys()) {
      if (other === href) continue
      const swapped = link.replace(href, other)
      expect(withoutPortEvidence(swapped)).toEqual(swapped)
    }
  }
})

test('public guides omit internal tickets, specifications and private context', () => {
  // The skills directory links to its actual plans and cited guides. Keep
  // that exception exact so an unrelated research link still fails.
  const { entries, names } = publicSkills(root)
  const sources = new Set([names, ...entries.flatMap(s =>
    [s.source, s.rule?.href, ...s.sources.map(c => c.url)])])
  const paths = ['index.html', 'donate.html', 'components.json', ...['components', 'v1'].flatMap(dir =>
    readdirSync(resolve(dist, dir)).filter(f => f.endsWith('.html')).map(f => dir + '/' + f))]
  for (const path of paths) {
    const html = file(path)
    expect(html.match(/\b(?:phone|watch)[ -]app\b/i)?.[0], path).toBeUndefined()
    const content = path === 'v1/skills.html' ? html.replace(/href="([^"]+)"/g,
      (attr, href) => sources.has(href.replaceAll('&amp;', '&')) ? '' : attr)
      : path === 'v1/overview.html' ? html.replace(/<a class="action-method" href="([^"]+)"[^>]*>/g,
        (tag,href) => operationIssues.has(href) && /aria-label="(?:Code|Listener|Automation|Event) GitHub issue for [\w.-]+"/.test(tag) ? '' : tag)
      : path === 'v1/verified.html' ? withoutModelSources(html)
      : path === 'v1/legacy.html' ? withoutPortEvidence(html) : html
    expect(html, path).not.toMatch(/chatgpt\.com\/c\/|chatgpt\.site|khala\.aiur\.team\/join\/|<iframe|My review|aiur-library-1|node docs\/v1\.mts/)
    const bad = content.match(/data-section="tickets-and-specs"|Tickets (?:&amp;|&) specs|href="[^"]*\/docs\/(?:research|spec)\/|github\.com\/aiur-team\/aiur\/(?:issues|pull)\/\d+|\b(?:BO|V1)-\d+\b/)
    expect(bad?.[0], path).toBeUndefined()
    expect(content.replace(/<[^>]*>/g, '').match(/#\d{3,}\b/)?.[0], path).toBeUndefined()
  }
})

test('handbook links and bookmarks resolve across every published page', () => {
  const seen = new Set<string>()
  const paths = readdirSync(dist, { recursive: true }).filter(path => path.endsWith('.html'))
  const ids = new Map<string, Set<string>>()
  function hasAnchor(target: string, anchor: string) {
    let anchors = ids.get(target)
    if (!anchors) {
      anchors = new Set([...file(target).matchAll(/\sid="([^"]+)"/g)].map(match => match[1]))
      if (target === 'build/index.html') {
        // Only the exact graph and the build's real ticket routes are addressable.
        anchors.add('dag')
        for (const ticket of JSON.parse(file('build/snapshot.json')).plan.tickets) {
          anchors.add('build?ticket=' + ticket.n)
        }
      }
      ids.set(target, anchors)
    }
    return anchors.has(anchor)
  }
  const missing = new Set<string>()
  for (const path of paths) {
    const html = file(path)
    const base = new URL(path.replace(/(index)?\.html$/, ''), 'https://aiur.team/docs/')
    for (const [, href] of html.matchAll(/<a\b[^>]*? href="([^"]+)"/g)) {
      const url = new URL(href.replaceAll('&amp;', '&'), base)
      if (url.origin !== base.origin || !url.pathname.startsWith('/docs/')) continue
      if (seen.has(url.href)) continue
      seen.add(url.href)
      let target = url.pathname.slice(6)
      if (!target || target.endsWith('/')) target += 'index'
      if (!/\.(?:html|json|svg|png|md|txt)$/i.test(target)) target += '.html'
      const anchor = decodeURIComponent(url.hash.slice(1))
      // Compositions are mounted on demand in the directory. Their call anchors
      // come from the owning guide instead of the initial directory shell.
      const group = url.searchParams.get('group')
      if (target === 'index.html' && group && directory.groups.find(g => g.slug === group)
        ?.capability?.guide?.calls.some(c => c.anchor === anchor)) continue
      if (!existsSync(resolve(dist, target)) || (anchor && !hasAnchor(target, anchor))) {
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

test('from the improvement example, open the Updates function and its proposed command on a phone', async ({ page }) => {
  await page.setViewportSize({width:390, height:844})
  await page.goto('v1/overview#improve')
  const operation = page.getByRole('link', { name: 'Code reference for planUpdates' })
  await expect(operation).toHaveAttribute('href','/docs/?group=updates#signature-planUpdates')
  await operation.click()
  const signature = page.locator('details[open] #signature-planUpdates')
  await expect(signature).toBeInViewport()
  await expect(page.getByRole('button', {name:'Human', exact:true})).toHaveAttribute('aria-pressed','true')
  // Simulate a new reading session following a shared link with no saved mode.
  await page.goto('./?group=updates&view=agent#signature-planUpdates')
  await expect(signature).toBeInViewport()
  const routes = page.locator('article[data-family] [data-section=interfaces]')
  await expect(routes.getByRole('link',{name:'/aiur updates',exact:true}))
    .toHaveAttribute('href','/docs/v1/skills?view=agent#aiur-updates')
  await routes.getByRole('link', {name:'aiur updates check',exact:true}).click()
  await expect(page).toHaveURL(/components\/cli\?view=agent#command-updates-check$/)
  await expect(page.locator('#command-updates-check')).toBeInViewport()
  await expect(page.getByRole('button',{name:'Agent', exact:true})).toHaveAttribute('aria-pressed','true')
})

test('a late API reference keeps the linked command in view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/*aiur-api-cli.*.js', async route => {
    await gate
    await route.continue()
  })
  const command = page.locator('#command-updates-check')
  try {
    await page.goto('components/cli?view=agent#command-updates-check', { waitUntil: 'domcontentloaded' })
    await expect(page.locator('#source-cli [role=status]')).toBeVisible()
    await expect(command).toBeFocused()
    await expect(command).toBeInViewport()
  } finally { release() }
  await expect(page.locator('#source-cli .declaration').first()).toBeVisible()
  await expect(command).toBeInViewport()
})
