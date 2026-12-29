// A direct reader and an embedded ticket picker share the same optional Build Order viewer.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'
import test from 'node:test'
import { address, openPage, startBrowser } from '../../ui-kit/test/browser.ts'
import type { OrderReview } from '../renderer/review.ts'

const order: OrderReview = {
  repository: 'example/demo', revision: 'r1', feature: '2', complete: true,
  tickets: [
    { id: '1', title: 'Catalog', state: 'closed', generation: 'a', wave: 1 },
    { id: '2', title: 'Guide', state: 'active', generation: 'b', wave: 2, progress: 40 },
  ],
  links: [{ from: '2', to: '1', kind: 'depends_on' }],
}

const installed = process.env.AIUR_BUILD_ORDER
function entry(source: URL, name: string) {
  if (installed) return readFileSync(join(installed, 'dist', name), 'utf8')
  const text = readFileSync(source, 'utf8')
  return name.endsWith('.css') ? text : stripTypeScriptTypes(text)
}

function fixture(interactive: boolean) {
  return `<!doctype html><link rel="icon" href="data:,"><link rel="stylesheet" href="/review.css">
    <style>main { --aiur-space-2:8px; --aiur-space-4:16px; --aiur-text-sm:13px }</style>
    <button>Before</button><main></main><output></output>
    <script type="module">
      import { reviewOrder } from '/review.js'
      const select = ticket => { document.querySelector('output').value = ticket.id }
      reviewOrder(document.querySelector('main'), ${JSON.stringify(order)}, ${interactive ? 'select' : 'undefined'})
      window.update = name => {
        const data = ${JSON.stringify(order)}
        const [a,b] = data.tickets
        a.lane = 'Core'
        b.lane = 'UI'
        const rows = [{ id:a.id, generation:a.generation, done:true }, { id:b.id, generation:b.generation, done:false }]
        data.issues = { title:'Public project', revision:data.revision, repository:data.repository, rows }
        if (name === 'default') delete data.issues
        if (name === 'filtered' || name === 'local') {
          data.tickets = [b]
          data.links = []
          data.complete = name === 'local'
        }
        if (name === 'closed') rows[0].done = false
        if (name === 'reopened') { a.state = 'open'; rows[0].done = false; b.state = 'not_planned' }
        if (name === 'different') rows[0].generation = 'other'
        if (name === 'missing') rows.pop()
        if (name === 'refused') a.state = 'not_planned'
        if (name === 'duplicate') rows.push(rows[0])
        if (name === 'repository') data.issues.repository = 'other'
        if (name === 'revision') data.issues.revision = 'stale'
        if (name === 'malformed') rows[0].done = 'true'
        reviewOrder(document.querySelector('main'),data, ${interactive ? 'select' : 'undefined'})
      }
      globalThis.kit = true
    </script>`
}

function measureIssues() {
  const root = document.querySelector('main')!
  function fraction() {
    const bar = root.querySelector<HTMLElement>('.aiur-bo-bar')!
    return bar.querySelector('span')!.getBoundingClientRect().width / bar.clientWidth
  }
  const read = () => ({
    fraction: fraction(),
    qualifier: root.textContent?.includes('Issue completion only'),
    title: root.querySelector('h2')!.textContent,
    label: root.querySelector('[data-section="progress"] [role="img"]')?.getAttribute('aria-label'),
    percent: root.querySelector<HTMLElement>('.aiur-bo-bar')!.style.getPropertyValue('--bo-pct'),
    lanes: [...root.querySelectorAll('.aiur-bo-card .aiur-bo-bar')].map(row => row.getAttribute('aria-label')),
    compact: !root.querySelector('.aiur-bo-critical') && !!root.querySelector('[data-section="progress"] + [aria-label="Ticket dependencies"]'),
    width: root.scrollWidth <= root.clientWidth,
  })
  const update = (window as unknown as { update: (variant: string) => void }).update
  return ['default','public','filtered','local','closed','reopened','different','missing','refused','duplicate','repository','revision','malformed'].map(name => {
    update(name)
    return read()
  })
}

function assertIssues(result: ReturnType<typeof measureIssues>) {
  const [legacy, all, subset, local, closed, reopened, ...uncertain] = result
  assert.equal(legacy.title, 'Guide')
  assert.equal(legacy.label, 'Progress unknown')
  assert.equal(all.title, 'Public project')
  assert.equal(all.label, '1 of 2 tickets complete')
  assert.equal(all.percent, '50%')
  assert.equal(all.qualifier, true)
  assert.ok(Math.abs(all.fraction - .5) < .01)
  assert.deepEqual(all.lanes, ['1 of 1 ticket complete','0 of 1 ticket complete'])
  assert.equal(all.compact, true)
  assert.equal(subset.title, 'Visible tickets')
  assert.equal(subset.label, '0 of 1 ticket complete')
  assert.equal(subset.percent, '0%')
  assert.deepEqual(local, subset)
  assert.equal(closed.label, '0 of 2 tickets complete')
  assert.equal(closed.fraction, 0)
  assert.equal(reopened.label, '0 of 2 tickets complete')
  assert.ok(uncertain.every(row => row.label === 'Progress unknown' && !row.percent))
  assert.ok(result.every(row => row.width))
}

function measure() {
  const root = document.querySelector('main')!, scroller = root.querySelector<HTMLElement>('[aria-label="Visible tickets"]')!
  const table = root.querySelector('table')!
  const last = root.querySelector('tbody tr:last-child td:last-child')!
  const width = document.documentElement.clientWidth
  scroller.scrollLeft = scroller.scrollWidth
  const inside = last.getBoundingClientRect(), box = scroller.getBoundingClientRect()
  const result = {
    width, page: document.documentElement.scrollWidth,
    host: root.clientWidth, content: root.scrollWidth, table: table.offsetWidth,
    scrolls: scroller.scrollLeft > 0, visible: inside.left >= box.left && inside.right <= box.right + 1,
    relation: last.textContent,
  }
  scroller.scrollLeft = 0
  return result
}

test('the host stays narrow while all ticket columns and keyboard actions remain reachable', async () => {
  const browser = await startBrowser({
    [address]: fixture(false), [address + 'picker']: fixture(true),
    [address + 'review.js']: entry(new URL('../renderer/review.ts', import.meta.url), 'review.js').replace('./review-graph.ts', './review-graph.js'),
    [address + 'review-graph.js']: entry(new URL('../renderer/review-graph.ts', import.meta.url), 'review-graph.js'),
    [address + 'review.css']: entry(new URL('../styles/review.css', import.meta.url), 'review.css'),
  })
  try {
    for (const mode of ['', 'picker']) {
      const page = await openPage(browser, 1280, true, address + mode)
      try {
        for (const width of [320, 375, 1280]) {
          await page.resize(width)
          const view = await page.run(measure)
          assert.equal(view.width, width)
          assert.equal(view.page, width)
          assert.equal(view.content, view.host)
          assert.ok(view.table >= 42 * 16)
          assert.equal(view.scrolls, width < 672)
          assert.ok(view.visible)
          assert.equal(view.relation, 'Depends on #1')
          assertIssues(await page.run(measureIssues))
          for (const variant of ['public','default']) {
            await page.run((name: string) => {
              const host = window as unknown as { update: (name: string) => void }
              host.update(name)
              document.querySelector('output')!.value = ''
              document.querySelector('button')!.focus()
            },variant)
            if (!mode) continue
            for (const id of ['1', '2']) {
              await page.press('Tab')
              if (await page.run(() => document.activeElement?.role === 'region')) await page.press('Tab')
              assert.equal(await page.run(() => (document.activeElement as HTMLElement).dataset.id), id)
              await page.press('Enter')
              assert.equal(await page.run(() => document.querySelector('output')!.value), id)
            }
          }
        }
      } finally {
        await page.close()
      }
    }
    assert.deepEqual(browser.refused, [])
  } finally {
    await browser.close()
  }
})
