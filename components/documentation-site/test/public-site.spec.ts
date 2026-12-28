// Local packages and Chromium. The static host, release, deployment, tickets and Khala messages are fixtures.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'
import { publication, readPublication } from '../src/publication.ts'
import { npm, pack } from '../../../scripts/packages/pack.mts'
import type * as Controls from '../../ui-kit/scope.ts'
import type * as Widget from '../../conversation-widget/src/bind.ts'
import type { OrderReview } from '../../group-build-order/renderer/review.ts'
import { address, openPage, startBrowser } from '../../ui-kit/test/browser.ts'
import { publicCatalog } from '../src/catalog.ts'
import { resolvePublicRoutes } from '../src/routes.ts'

type Page = Awaited<ReturnType<typeof openPage>>
type Browser = Awaited<ReturnType<typeof startBrowser>>
const revision = 'a'.repeat(40)
const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const current = { revision, pages: { 'index.md': sha('home'), 'guide.md': sha('current guide') } }

function markup(raw: string, rev = revision) {
  const meta = '<meta name="aiur-revision" content="' + rev + '">'
  return '<head>' + meta + '</head><body><script>window.__VP_HASH_MAP__=JSON.parse(' +
    JSON.stringify(raw) + ');window.__VP_SITE_DATA__=JSON.parse("{}")</script></body>'
}

test('a current preview and matching production SHA cannot mask stale production pages', () => {
  const preview = { ...current, origin: 'preview', status: 200 } as const
  const production = { ...preview, origin: 'production' } as const
  assert.equal(publication(current), 'unverified')
  assert.equal(publication(current, preview), 'unverified')
  assert.equal(publication(current, { ...production, status: 503 }), 'unverified')
  assert.equal(publication(current, { ...production, revision: 'b'.repeat(40) }), 'stale')
  const changed: Record<string, string>[] = [
    { ...current.pages, 'guide.md': sha('old guide') }, { 'index.md': sha('home') },
    { ...current.pages, 'removed.md': sha('retired') }, {},
  ]
  for (const pages of changed) {
    assert.equal(publication(current, { ...production, pages }), 'stale')
  }
  assert.equal(publication(current, production), 'verified')
  assert.equal(publication(current, { ...production, pages: Object.fromEntries(Object.entries(current.pages).reverse()) }), 'verified')
  assert.equal(publication({ revision, pages: {} }, { ...production, pages: {} }), 'unverified')
  assert.equal(publication({ ...current, revision: 'a' }, { ...production, revision: 'a' }), 'unverified')
  assert.equal(publication(current, { ...production, revision: '' }), 'unverified')
  assert.equal(publication(current, { ...production, pages: { ...current.pages, 'guide.md': '' } }), 'unverified')
})

test('BO-56 publication verdicts across 145 combinations of origin, response and page coverage', () => {
  const build = { revision, pages: { home: 'new', guide: 'new' } }
  assert.equal(publication(build), 'unverified')
  let cases = 1
  const options = [null, 'old', 'new']
  for (const home of options) for (const guide of options) for (const extra of [false, true]) {
    const pages: Record<string, string> = {}
    if (home) pages.home = home
    if (guide) pages.guide = guide
    if (extra) pages.retired = 'old'
    for (const observed of [revision, 'b'.repeat(40)]) {
      const same = observed === revision && home === 'new' && guide === 'new' && !extra
      for (const origin of ['production', 'preview'] as const) for (const status of [200, 500]) {
        const answer = publication(build, { revision: observed, pages, origin, status })
        const expected = origin === 'preview' || status === 500 ? 'unverified' : same ? 'verified' : 'stale'
        assert.equal(answer, expected)
        cases++
      }
    }
  }
  assert.equal(cases, 145)
})

test('read the generated VitePress data only once, without evaluating scripts or guessing a revision', () => {
  const raw = JSON.stringify(current.pages)
  const html = markup(raw)
  assert.deepEqual(readPublication(html), current)
  const unusual = { 'nested_/guide_漢字.md': 'DG-7vS_R' }
  assert.deepEqual(readPublication(markup(JSON.stringify(unusual))), { revision, pages: unusual })
  assert.deepEqual(readPublication('<!-- build -->' + html), current)
  for (const body of ['', html + html, html.slice(html.indexOf('<body>')), html.replace('<script>', '<code>'),
    '<!--' + html + '-->', html.replace('<script>', '<!--<script>').replace('</script>', '</script>-->'),
    html.replace('<meta', '<!--<meta').replace('</head>', '--></head>'),
    html.replace('</script>', ';window.__VP_HASH_MAP__={}</script>'),
    html.replace('</script>', ';noop()</script>'), html + '<script>window.__VP_HASH_MAP__ = {}</script>',
    html.replace('window.', '/* unrelated example */window.'), html.replace('JSON.parse(', 'JSON.parse(call('),
    markup(raw, 'abcdef'), markup(raw, ''), markup(raw, '0'.repeat(40))]) {
    assert.equal(readPublication(body), undefined)
  }
  for (const pages of ['[]', '{}', 'null', 'false', '"a"', '{"home.md":"a","home.md":"b"}',
    '{"":"a"}', '{"home.md":1}', '{"home.md":" "}', '{"guide.md":{}}', 'not JSON']) {
    assert.equal(readPublication(markup(pages)), undefined)
  }
})

test('an independent consumer verifies the served pages with the published subpath alone', async () => {
  const home = mkdtempSync(join(tmpdir(), 'publication-'))
  try {
    const out = join(home, 'out')
    mkdirSync(out)
    const [docs] = pack(out, ['documentation-site'])
    install(home, 'check', docs)(docs, './publication')
    const entry = join(home, 'check', 'viewer.mjs')
    writeFileSync(entry, "export * from '@aiur/documentation-site/publication'\n")
    const api: typeof import('../src/publication.ts') = await import(entry)
    const observed = api.readPublication(markup(JSON.stringify(current.pages)))
    assert.ok(observed)
    assert.equal(api.publication(current, { ...observed, origin: 'production', status: 200 }), 'verified')
    const earlier = api.readPublication(markup('{"guide.md":"old"}'))
    assert.ok(earlier)
    assert.equal(api.publication(current, { ...earlier, origin: 'production', status: 200 }), 'stale')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

type Tar = ReturnType<typeof pack>[number]
const slugs = ['conversation-widget', 'group-build-order', 'ui-kit']

function install(home: string, name: string, ...packages: Tar[]) {
  const root = join(home, name)
  mkdirSync(root)
  writeFileSync(join(root, 'package.json'), '{"private":true,"type":"module"}')
  npm(home, root, ['install', '--save-exact', ...packages.map(tar => tar.file)])
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages
  assert.deepEqual(Object.keys(lock).sort(), ['', ...packages.map(tar => 'node_modules/' + tar.owner.manifest.name).sort()])
  return (tar: Tar, key: string) => {
    const manifest = tar.owner.manifest, at = 'node_modules/' + manifest.name
    assert.equal(lock[at].version, manifest.version)
    assert.equal(lock[at].integrity, tar.integrity)
    const entry = manifest.exports[key]
    return join(root, at, typeof entry === 'string' ? entry : entry.import)
  }
}

// Read the example as text. Never run the shell recipe or evaluate Markdown.
function example(widget: Tar, entry: string) {
  const guide = readFileSync(new URL('../examples/embed.md', import.meta.url), 'utf8')
  const code = readFileSync(entry)
  const credits = ['NOTICE', 'LICENSE'].map(name => readFileSync(join(entry, '../..', name), 'utf8'))
    .join('\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  const markup = guide.match(/writeFileSync\('index.html', `(<!doctype html>[\s\S]+?<\/html>)`\)/)?.[1]
  assert.ok(markup, 'Missing offline example')
  const html = markup.replace('${credits}', () => credits).replace("${code.toString('base64')}", code.toString('base64'))
  const digest = sha(readFileSync(widget.file))
  // npm preserves the checkout's file modes in tar headers. Compare every installed byte
  // by relative path, independent of the host umask. The recipe still pins its original archive.
  const contents = widget.contents.map(path => [path, sha(readFileSync(join(entry, '../..', path)))])
  assert.equal(sha(JSON.stringify(contents)), '264bdccede59c016c9b60b80c7069ddb06ca59df8385fe2110817b1704354fa1')
  const original = '0e21a8c30b9beefbca8a026e9dd79c53bf2580a589ce1c0bb75664dc4a6867f5'
  assert.ok(guide.includes(original + ' "$file"'), 'Missing original example pin')
  assert.ok(guide.includes("sha !== '" + sha(code) + "'"), 'Different binder')
  assert.ok(guide.includes(sha(html) + ' index.html'), 'Different HTML')
  return { html, digest, version: widget.owner.manifest.version, package: widget.owner.manifest.name }
}

function assets() {
  const home = mkdtempSync(join(tmpdir(), 'public-site-'))
  try {
    const out = join(home, 'out')
    mkdirSync(out)
    const [widget, order, ui] = pack(out, slugs)
    const demo = install(home, 'demo', widget), host = install(home, 'site', order, ui)
    const review = host(order, './review')
    const styles = readFileSync(host(order, './review.css'), 'utf8')
    assert.equal(styles, readFileSync(new URL('../../group-build-order/styles/review.css', import.meta.url), 'utf8'))
    const controls = readFileSync(host(ui, './scoped-controls.css'), 'utf8')
    assert.equal(controls, readFileSync(new URL('../../ui-kit/styles/scoped-controls.css', import.meta.url), 'utf8'))
    return {
      sample: example(widget, demo(widget, './bind')),
      files: {
        [address + 'scope.js']: readFileSync(host(ui, './scope'), 'utf8'),
        [address + 'review.js']: readFileSync(review, 'utf8'),
        [address + 'review-graph.js']: readFileSync(join(review, '../review-graph.js'), 'utf8'),
        [address + 'theme.css']: controls + '\n' + styles,
      },
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

const old = '/docs/widget#chat', target = '/docs/chat#composer'
const stages = ['Understand', 'Plan', 'Build', 'Review', 'Ship']
const plan: OrderReview = {
  revision: 'current-4', repository: 'example/demo', feature: '2', complete: true,
  tickets: [
    { id: '1', generation: 'a', title: 'Catalog', state: 'closed', wave: 1 },
    { id: '2', generation: 'b', title: 'Guide', state: 'active', wave: 2, progress: 40 },
  ],
  links: [{ from: '2', to: '1', kind: 'depends_on' }],
}

function projection(sample: ReturnType<typeof example>) {
  const { html, ...identity } = sample
  const operation: keyof typeof Widget = 'bindComposer'
  const bind = { ...identity, operation, major: 1 }
  const send = { ...bind, operation: 'send' }
  const group = 'Chat', component = 'Conversation Widget'
  const catalog = publicCatalog({
    declarations: [{ ...bind, group, component, claim: 'live' }, { ...send, group, component, claim: 'proposed' }],
    evidence: [{ ...bind, example: { input: 'Switch conversations', result: 'Restore a draft' } }],
    walkthroughs: [{ group, steps: [bind] }],
  })
  const routes = resolvePublicRoutes({
    catalog,
    products: [{ id: 'docs', prefix: '/' }],
    rendered: [{ path: '/docs/chat', headings: ['composer', 'send'] }],
    aliases: [{ from: old, to: target }],
    sections: [
      { release: bind, product: 'docs', href: target, search: old, skill: { operation, major: 1, guide: old } },
      { release: send, product: 'docs', href: '/docs/chat#send', search: '/docs/chat#send' },
    ],
  })
  const [read, write] = catalog.pages[0].operations
  assert.ok(read.state === 'installable' && write.state === 'proposed')
  assert.deepEqual(catalog.agentIndex.components[0].operations, [read, write])
  assert.deepEqual(routes.walkthroughs[0].steps, [target])
  assert.equal(routes.targets[0].skill, target)
  const links = routes.targets.map(({ row, search }) =>
    `<a href="${search}">${row.group} · ${row.operation} · ${row.state}</a>`).join(' ')
  const guide = `<h1 id="composer">${read.group} · ${read.operation}</h1>
    <code>${read.package}@${read.version}</code>
    <p>${read.example.input} → ${read.example.result}</p>
    <iframe title="Try the installed example" src="/demo"></iframe>
    <h2 id="send">${write.operation} · ${write.state}</h2>`
  return { links, guide, html, redirect: routes.redirects[0], read }
}

function diagram() {
  const arrow = '<svg viewBox="0 0 24 12" aria-hidden="true"><path d="M0 6H24" stroke="currentColor"/><polygon points="16,1 24,6 16,11" fill="currentColor"/></svg>'
  return `<section class="path">${stages.map(stage => '<span>' + stage + '</span>').join(arrow)}</section>
    <details><summary>Chat</summary>Resume an unfinished draft</details>`
}

function shell(body: string, run = '') {
  const scope: keyof typeof Controls = 'scopeControls'
  return `<!doctype html><html lang="en"><meta charset="utf-8"><link rel="icon" href="data:,">
    <meta name="revision" content="${revision}"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/theme.css">
    <style>
      body{margin:0;font:1rem/1.4 sans-serif;overflow-wrap:anywhere}main{padding:.5rem;--aiur-text-xs:11px}
      iframe{display:block;border:0;width:100%;height:34rem}a{display:block;color:inherit}a[hidden]{display:none}
      .path{display:flex;align-items:center;gap:6px}.path span{padding:.2em;border:1px solid}
      .path svg{width:24px;height:12px}a svg{width:1em;height:1em}
      @media(max-width:65rem){.path{flex-direction:column;gap:12px}.path svg{transform:rotate(90deg)}}
    </style><main>${body}<button id="theme">Dark theme</button></main>
    <script type="module">
      import { ${scope} } from '/scope.js'
      const panel = ${scope}({ root: document.querySelector('main'), theme: 'light' })
      document.querySelector('#theme').onclick = () => panel.setTheme('dark')
      ${run}
      globalThis.kit = true
    </script>`
}

// The outer frame stays still while the reader follows ordinary links between static pages.
function viewport(path: string, afterLoad = '') {
  return `<!doctype html><link rel="icon" href="data:,"><style>body{margin:0}iframe{display:block;width:100vw;height:100vh;border:0}</style>
    <iframe src="${path}" title="Reader"></iframe><script>
      globalThis.kit = {
        visits: 0,
        frame: document.querySelector('iframe'),
        get view(){ return this.frame.contentDocument },
        get demo(){ return this.view.querySelector('iframe').contentDocument }
      }
      kit.frame.onload = () => { kit.visits++; ${afterLoad} }
    </script>`
}
declare const kit: { visits: number, frame: HTMLIFrameElement, view: Document, demo: Document }

function site() {
  const { files, sample } = assets()
  const { links, guide, html, redirect, read } = projection(sample)
  const home = '<a href="/docs/"><svg aria-hidden="true" viewBox="0 0 16 16"><path d="M2 2h12v12H2z" fill="currentColor"/></svg>Docs</a>'
  const legacy = `if(location.pathname + location.hash === '${redirect.from}') history.replaceState(null, '', '${redirect.to}')`
  const paths = {
    [address]: shell(home + diagram()),
    [address + 'docs/']: shell(`<label>Search<input type="search"></label>${links}
      <a href="/docs/build-order">Build Order</a><a href="/docs/runner#inspect">Runner</a>`,
      `document.querySelector('input').oninput = ({target}) => {
        for (const link of document.links) link.hidden = !link.textContent.toLowerCase().includes(target.value.toLowerCase())
      }`),
    [address + 'docs/chat']: shell(guide + diagram()),
    [address + 'docs/widget']: shell(guide + diagram(), legacy),
    [address + 'demo']: html,
    [address + 'docs/build-order']: shell('<section id="order"></section>',
      `import { reviewOrder } from '/review.js'; reviewOrder(document.getElementById('order'), ${JSON.stringify(plan)})`),
    [address + 'docs/runner']: shell(`<h1 id="inspect">Inspect availability</h1><a href="#stop">Stop here</a>
      <p id="stop">No launch</p><a href="#authority">Continue</a><h2 id="authority">Direct or shared authority</h2>
      <a href="#lost">Lost reply</a><p id="lost">Start unknown</p><a href="/docs/tool#lookup">Find the same attempt</a>`),
    [address + 'docs/tool']: shell('<h1 id="lookup">Lookup by key</h1><a href="/docs/runner#lost">Return to Runner</a>'),
  }
  return { read, files: {
    ...files, ...paths,
    [address + 'reader']: viewport('/'),
    [address + 'direct']: viewport(target),
    [address + 'legacy']: viewport(old),
    [address + 'broken']: viewport(old, `if (innerWidth < 500) kit.view.querySelector('#composer').removeAttribute('id')`),
    [address + 'index']: viewport('/docs/'),
    [address + 'runner']: viewport('/docs/runner#inspect'),
    [address + 'tool']: viewport('/docs/tool#lookup'),
  } }
}

async function use<R>(browser: Browser, start: string, width: number, read: (page: Page) => Promise<R>) {
  const page = await openPage(browser, width, true, address + start)
  try {
    return await read(page)
  } catch (error) {
    const info = await page.run(() => ({
      path: kit.view.location.pathname + kit.view.location.hash,
      width: innerWidth, scale: kit.view.documentElement.style.fontSize || '100%',
    })).catch(() => null)
    const png = await page.picture().catch(() => null)
    if (info && png) {
      const dir = mkdtempSync(join(tmpdir(), 'docs-regression-'))
      writeFileSync(join(dir, 'page.png'), Buffer.from(png, 'base64'))
      writeFileSync(join(dir, 'view.json'), JSON.stringify(info))
      if (error instanceof Error) error.message += ' · ' + JSON.stringify(info) + ' · ' + dir
    }
    throw error
  } finally {
    await page.close()
  }
}

const at = () => kit.view.location.pathname + kit.view.location.hash
async function follow(page: Page, path: string) {
  const visits = await page.run(() => kit.visits)
  await page.press('Enter')
  const actual = await page.run(async before => {
    if (kit.visits === before) await new Promise(resolve => kit.frame.addEventListener('load', resolve, { once: true }))
    return kit.view.location.pathname + kit.view.location.hash
  }, visits)
  assert.equal(actual, path)
}

async function inspect(page: Page) {
  const info = await page.run(() => {
    const doc = kit.view, heading = doc.getElementById(doc.location.hash.slice(1))
    return {
      status: (doc.defaultView!.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).responseStatus,
      revision: doc.querySelector<HTMLMetaElement>('meta[name="revision"]')?.content,
      route: doc.location.pathname + doc.location.hash,
      width: doc.defaultView!.innerWidth,
      anchor: heading?.matches(':target') && heading.checkVisibility() ? heading.textContent : null,
      version: doc.querySelector('code')?.textContent,
    }
  })
  const bytes = Buffer.from(await page.picture(), 'base64')
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG')
  assert.equal(bytes.readUInt32BE(16), info.width)
  return { ...info, digest: sha(bytes) }
}
type Capture = Awaited<ReturnType<typeof inspect>>
function link(capture: Capture, width: number) {
  if (capture.status !== 200 || capture.revision !== revision) return 'wrong release'
  if (capture.route !== target || capture.width !== width) return 'wrong capture'
  if (capture.anchor !== 'Chat · bindComposer') return 'missing target'
  return 'reached'
}

async function tryExample(page: Page) {
  const state = () => {
    const doc = kit.demo
    return [
      doc.querySelector('strong')!.textContent, doc.querySelector('#title')!.textContent,
      doc.querySelector('textarea')!.value, ...Array.from(doc.querySelectorAll('li'), item => item.textContent),
    ]
  }
  const pick = (name: string) => {
    const control = kit.demo.querySelector('select')!
    control.value = name
    control.dispatchEvent(new Event('change'))
  }
  const offline = 'Simulated · Offline'
  assert.deepEqual(await page.run(state), [offline, 'Studio', '', 'Preview ready'])
  await page.run(() => kit.demo.querySelector('textarea')!.focus())
  for (const key of 'Blue sky') await page.press(key)
  await page.run(pick, 'Playtest')
  assert.deepEqual(await page.run(state), [offline, 'Playtest', '', 'Checking controls'])
  for (const key of 'Jump') await page.press(key)
  await page.press('Tab')
  assert.equal(await page.run(() => kit.demo.activeElement?.id), 'echo')
  await page.press('Enter')
  assert.deepEqual(await page.run(state), [offline, 'Playtest', 'Jump', 'Checking controls', 'Local echo · Jump'])
  await page.run(pick, 'Studio')
  assert.deepEqual(await page.run(state), [offline, 'Studio', 'Blue sky', 'Preview ready'])
}

async function discover(page: Page) {
  assert.equal(await page.run(at), '/')
  assert.equal(await page.run(() => {
    const mark = kit.view.querySelector<SVGPathElement>('a svg path')!
    return mark.checkVisibility() && mark.getBoundingClientRect().width > 0 && getComputedStyle(mark).fill !== 'none'
  }), true)
  await page.press('Tab')
  assert.equal(await page.run(() => kit.view.activeElement?.textContent), 'Docs')
  await follow(page, '/docs/')
  await page.press('Tab')
  assert.equal(await page.run(() => kit.view.activeElement?.tagName), 'INPUT')
  for (const key of 'composer') await page.press(key)
  assert.deepEqual(await page.run(() => [...kit.view.links].filter(link => link.checkVisibility()).map(link => link.textContent)),
    ['Chat · bindComposer · installable'])
  await page.press('Tab')
  await follow(page, target)
  assert.equal(await page.run(() => kit.view.querySelector('#send')?.textContent), 'send · proposed')
  assert.equal(await page.run(() => kit.view.querySelectorAll('iframe').length), 1)
}


function measureStages() {
  const doc = kit.view, row = doc.querySelector<HTMLElement>('.path')!
  row.scrollIntoView({ block: 'center' })
  const horizontal = getComputedStyle(row).flexDirection === 'row'
  const names = [...row.querySelectorAll('span')], boxes = names.map(node => node.getBoundingClientRect())
  const clear = names.every((node, i) => {
    const box = boxes[i]
    return node.checkVisibility() && node.scrollWidth <= node.clientWidth && box.width > 0 && box.left >= 0 &&
      box.top >= 0 && box.bottom <= doc.documentElement.clientHeight && box.right <= doc.documentElement.clientWidth
  })
  const edges = [...row.querySelectorAll('svg')].map((svg, i) => {
    const line = svg.querySelector('path')!, head = svg.querySelector('polygon')!
    const point = (p: DOMPoint, node: SVGGraphicsElement) => {
      const { x, y } = p.matrixTransform(node.getScreenCTM()!)
      return horizontal ? [x, y] : [y, x]
    }
    const [start, along] = point(line.getPointAtLength(0), line)
    const [end, across] = point(line.getPointAtLength(line.getTotalLength()), line)
    const [a, tip, b] = [...head.points].map(p => point(p, head))
    const from = boxes[i], to = boxes[i + 1]
    const gap = start - (horizontal ? from.right : from.bottom)
    const exit = (horizontal ? to.left : to.top) - end
    const center = (rect: DOMRect) => horizontal ? rect.top + rect.height / 2 : rect.left + rect.width / 2
    const near = (x: number, y: number) => Math.abs(x - y) < 0.5
    return start < end && gap > 1 && near(gap, exit) && near(along, center(from)) && near(across, center(to)) &&
      near(tip[0], end) && near(tip[1], across) && a[0] < end && b[0] < end && (a[1] - along) * (b[1] - along) < 0 &&
      getComputedStyle(line).stroke !== 'none' && getComputedStyle(head).fill !== 'none'
  })
  return { clear, names: names.map(node => node.textContent), edges }
}

async function layouts(page: Page) {
  const colors = () => {
    const doc = kit.view, main = doc.querySelector('main')!, theme = doc.querySelector('button')!
    const style = getComputedStyle(main)
    return { theme: style.colorScheme, ink: style.color, paper: style.backgroundColor, motion: getComputedStyle(theme).transitionDuration }
  }
  const light = await page.run(colors)
  await page.run(() => kit.view.querySelector('button')!.click())
  const dark = await page.run(colors)
  assert.deepEqual([light.theme, dark.theme, dark.motion], ['light', 'dark', '0s'])
  assert.notEqual(light.ink, dark.ink)
  assert.notEqual(light.paper, dark.paper)
  for (const width of [1280, 768, 375]) {
    await page.resize(width)
    for (const scale of [100, 125]) {
      for (const open of [false, true]) {
        const actual = await page.run(async (scale, open) => {
          const doc = kit.view
          doc.documentElement.style.fontSize = scale + '%'
          doc.querySelector('details')!.open = open
          await doc.fonts.ready
          return doc.defaultView!.innerWidth
        }, scale, open)
        assert.equal(actual, width)
        assert.deepEqual(await page.run(measureStages),
          { clear: true, names: stages, edges: [true, true, true, true] }, JSON.stringify({ width, scale, open }))
      }
    }
  }
}

async function reviewOrder(page: Page) {
  const wrong = await inspect(page)
  assert.equal(link(wrong, wrong.width), 'wrong capture')
  assert.match(wrong.digest, /^[0-9a-f]{64}$/)
  for (let n = 0; n < 4; n++) await page.press('Tab')
  assert.equal(await page.run(() => kit.view.activeElement?.textContent), 'Build Order')
  await follow(page, '/docs/build-order')
  const shown = await page.run(() => {
    const doc = kit.view
    const from = doc.querySelector('[data-ticket="2"] rect')!.getBoundingClientRect()
    const to = doc.querySelector('[data-ticket="1"] rect')!.getBoundingClientRect()
    const line = doc.querySelector<SVGPathElement>('[data-edge="depends_on"] path')!
    const point = (offset: number) => line.getPointAtLength(offset).matrixTransform(line.getScreenCTM()!)
    const start = point(0), end = point(line.getTotalLength())
    const arrow = doc.querySelector('.aiur-bo-edge-head')!.getBoundingClientRect()
    const table = doc.querySelector<HTMLElement>('.aiur-bo-table-wrap')!
    table.scrollLeft = table.scrollWidth
    const relation = table.querySelector('tr[data-ticket="2"] td:last-child')!.getBoundingClientRect()
    return {
      revision: doc.querySelector('.aiur-bo-meta span')?.textContent,
      table: [...doc.querySelectorAll('tr[data-ticket="2"] td')].map(cell => cell.textContent),
      fits: doc.documentElement.scrollWidth <= doc.documentElement.clientWidth &&
        relation.right <= doc.documentElement.clientWidth && relation.left >= 0,
      edge: start.x === from.left && end.x === to.right && start.x > end.x &&
        start.y === from.top + from.height / 2 && end.y === to.top + to.height / 2,
      head: arrow.left === end.x && arrow.right < start.x && arrow.top < end.y && arrow.bottom > end.y,
    }
  })
  assert.deepEqual(shown, {
    revision: plan.revision, table: ['#2', 'Guide', '—', '2', 'active', '40%', 'Depends on #1'],
    fits: true, edge: true, head: true,
  })
}

async function recovery(page: Page) {
  const heading = () => kit.view.querySelector(':target')?.textContent
  if (await page.run(at) === '/docs/runner#inspect') {
    assert.equal(await page.run(heading), 'Inspect availability')
    for (const label of ['No launch', 'Direct or shared authority', 'Start unknown']) {
      await page.press('Tab')
      await page.press('Enter')
      assert.equal(await page.run(heading), label)
    }
    await page.press('Tab')
    await follow(page, '/docs/tool#lookup')
  }
  assert.equal(await page.run(heading), 'Lookup by key')
  await page.press('Tab')
  await follow(page, '/docs/runner#lost')
  assert.equal(await page.run(heading), 'Start unknown')
}

/** Compare keyboard discovery and a bookmark against opening the generated guide directly. */
export async function discoverReleasedEmbed(browser: Browser, width: number, expected: string) {
  for (const start of ['direct', 'reader', 'legacy']) {
    await use(browser, start, width, async page => {
      if (start === 'reader') await discover(page)
      const capture = await inspect(page)
      assert.equal(link(capture, width), 'reached')
      assert.equal(capture.version, expected)
      assert.equal(link(capture, width + 1), 'wrong capture')
      await tryExample(page)
    })
  }
}

async function openExample() {
  const { read, files } = site()
  return { browser: await startBrowser(files), expected: read.package + '@' + read.version }
}

let trial: ReturnType<typeof openExample> | undefined
function fixture() { return trial ??= openExample() }
after(async () => {
  const opened = await trial?.catch(() => undefined)
  if (!opened) return
  await opened.browser.close()
  assert.deepEqual(opened.browser.refused, [])
})

for (const width of [1280, 375]) {
  test('discover the same installed version at ' + width, async () => {
    const { browser, expected } = await fixture()
    await discoverReleasedEmbed(browser, width, expected)
  })
  test('open the current order and check its dependency at ' + width, async () => {
    await use((await fixture()).browser, 'index', width, reviewOrder)
  })
  test('inspect, stop, find a lost reply and return at ' + width, async () => {
    const { browser } = await fixture()
    for (const route of ['runner', 'tool']) await use(browser, route, width, recovery)
  })
}
for (const route of ['reader', 'direct']) {
  test('resize ' + route + ' with the card open and closed', async () => {
    await use((await fixture()).browser, route, 1280, layouts)
  })
}

test('a phone loses the target on the right page at the right revision', async () => {
  const { browser } = await fixture()
  const desktop = await use(browser, 'broken', 1280, inspect)
  const phone = await use(browser, 'broken', 375, inspect)
  assert.equal(link(desktop, 1280), 'reached')
  assert.deepEqual([phone.route, phone.status, phone.revision], [target, 200, revision])
  assert.equal(link(phone, 375), 'missing target')
  assert.equal(link(await use(browser, 'legacy', 375, inspect), 375), 'reached')
})
