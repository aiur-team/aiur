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
      globalThis.kit = true
    </script>`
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
          if (mode) {
            await page.run(() => document.querySelector('button')!.focus())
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
