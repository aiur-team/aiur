import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test, { type TestContext } from 'node:test'
import { readProofs, verifyPage } from '../src/page.ts'
const scope = { actor: 'owner', account: 'alpha', project: 'game', repository: 'studio/game', grantRevision: 'r1' }
const proof = {
  id: 'flight', view: 'history', subject: 'Workers', rule: 'Start once', status: 'passed', kind: 'model', method: 'model',
  reason: 'Checked', assumptions: 'Two readers', bounds: 'One submission', outside: 'Longer histories',
  checker: 'TLC', checked: 15, digest: 'subject-v1',
  trace: { start: 'Submitted', decision: 'No reply', checked: ['Observe', 'One start', 'Wait for the receipt.'],
    challenge: ['Retry', 'Two starts', 'The old request can still arrive.'] },
}
test('a cold reader can open a saved report with only the browser modules', () => {
  const entry = new URL('../src/page.ts', import.meta.url)
  const view = new URL('./view.ts', entry)
  // A fresh process also checks imports already cached in this test module.
  const run = spawnSync(process.execPath, ['--no-global-search-paths', '--input-type=module', '--eval', `
    import { registerHooks } from 'node:module'
    const allowed = new Set(process.argv.slice(1, 3))
    registerHooks({ resolve(specifier, context, next) {
      const target = next(specifier, context)
      if (!allowed.has(target.url)) throw Error('unexpected reader dependency ' + specifier)
      return target
    } })
    const { readProofs } = await import(process.argv[1])
    const { scope, proofs } = JSON.parse(process.argv[3])
    console.log(JSON.stringify(readProofs(scope, { scope, proofs })))
  `, entry.href, view.href, JSON.stringify({ scope, proofs: [proof] })],
  { encoding: 'utf8', env: {}, timeout: 10_000 })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(JSON.parse(run.stdout), [proof])
})

test('the Verify slot uses the scoped snapshot and exposes a stable selection', () => {
  assert.deepEqual([verifyPage.id, verifyPage.slot], ['verify', 'page'])
  const value = { scope, proofs: [proof] }
  const shown = readProofs(scope, value)
  assert.deepEqual(shown, [proof])
  assert.deepEqual(readProofs(scope, { ...value, proofs: [] }), [])
  for (const key of [...Object.keys(scope), 'instance']) {
    const stale = { ...scope, [key]: 'other' }
    assert.equal(readProofs(scope, { ...value, scope: stale }), null, key)
  }
  assert.equal(readProofs({ ...scope, grantRevision: '' }, value), null)
  assert.equal(readProofs(scope, { ...value, proofs: [proof, proof] }), null)
  for (const change of [{ id: '../secret' }, { view: 'unknown' }, { view: 'pr' }, { method: 'unsupported' }, { view: undefined }, { status: 'completed' }, { checked: -1 }, { trace: {} },
    { rule: '' }, { kind: 'theorem' }, { trace: { ...proof.trace, checked: ['yes'] } }]) {
    assert.equal(readProofs(scope, { ...value, proofs: [{ ...proof, ...change }] }), null)
  }
  assert.notEqual(shown![0].trace, proof.trace)
  const change = { previous: 'a'.repeat(40), current: 'b'.repeat(40), summary: 'Requires both grants' }
  const review = { ...proof, view: 'pr', change }
  assert.deepEqual(readProofs(scope, { scope, proofs: [review] }), [review])
  for (const invalid of [{ warning: 'No witness' }, { change: { ...change, current: 'javascript:run()' } }]) {
    assert.equal(readProofs(scope, { scope, proofs: [{ ...review, ...invalid }] }), null)
  }
  const gap = { ...review, status: 'unverified', warning: 'No witness' }
  assert.equal(readProofs(scope, { scope, proofs: [gap] })?.[0].warning, 'No witness')
})

test('public examples are valid records. A reported failure must stay distinct from a hypothetical one', async () => {
  const { readFileSync } = await import('node:fs')
  const proofs = JSON.parse(readFileSync(new URL('../examples/public.json',import.meta.url),'utf8'))
  const samples = readProofs(scope, { scope, proofs })!
  assert.deepEqual(samples.map(s => s.subject), ['Runner','Setup','Events','Ownership','PR review','Branch Health'])
  const target = samples.find(s => s.id === 'branch')!
  assert.deepEqual([target.view, target.method, target.kind, target.status], ['history','typescript','bounded','passed'])
  assert.equal(target.change?.current, 'de35e9d1431bcc668362248b5e754c06659e76a8')
  assert.equal(target.trace?.checked[1], 'Check missing')
  assert.equal(target.trace?.challenge[1], 'False pass')
  const failure = { input: 'resume', expected: 'wait', actual: 'retry' }
  const bad = { ...proof, status: 'failed', failure }
  assert.deepEqual(readProofs(scope, { scope, proofs: [bad] })?.[0].failure, failure)
  for (const change of [{ status: 'passed' }, { failure: { ...failure, actual: 'wait' } }, { failure: {} }]) {
    assert.equal(readProofs(scope, { scope, proofs: [{ ...bad, ...change }] }), null)
  }
})

function testDocument(t: TestContext) {
  class Item extends EventTarget {
    href = ''
    className = ''
    textContent = ''
    children: Item[] = []
    parentElement?: Item
    scrollTop = 0
    classList = { toggle() {} }
    querySelectorAll() { return [] }
    setAttribute() {}
    append(...items: (Item | string)[]) {
      for (const item of items) {
        const child = typeof item === 'string' ? Object.assign(new Item(), { textContent: item }) : item
        this.children.push(child)
        child.parentElement = this
      }
    }
    replaceChildren(...items: Item[]) { this.children = []; this.append(...items) }
    remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(x => x !== this) }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => new Item() } })
  return Item
}

test('a saved review compares its exact endpoints even after a branch rewrite', t => {
  const Item = testDocument(t), root = new Item()
  const change = { previous: 'a'.repeat(40), current: 'b'.repeat(40), summary: 'Add the deadline check.' }
  t.after(verifyPage.mount({
    root: root as unknown as HTMLElement, scope, signal: new AbortController().signal,
    route: { view: 'verify', path: [], filter: '', scrollTop: 0, focus: '' },
    read: () => ({ state: 'ready', validatedAtMs: 0, value: { scope, proofs: [{ ...proof, change }] } }),
    save() {},
  }))
  const main = root.children[0].children[1]
  const link = main.children.flatMap(row => row.children).find(item => item.textContent === 'Compare revisions')
  assert.equal(link?.href, 'https://github.com/studio/game/compare/' + change.previous + '..' + change.current)
})

test('only a passed rule can illustrate the broken variant, even with a saved challenge selected', t => {
  const Item = testDocument(t)
  const root = new Item()
  const failure = { input: 'resume', expected: 'wait', actual: 'retry' }
  const proofs = [proof, { ...proof, id: 'broken', status: 'failed', failure },
    { ...proof, id: 'missing', status: 'unverified', reason: 'New evidence pending' }]
  const dispose = verifyPage.mount({
    root: root as unknown as HTMLElement, scope, signal: new AbortController().signal,
    route: { view: 'verify', path: [], filter: 'challenge', scrollTop: 0, focus: '' },
    read: () => ({ state: 'ready', validatedAtMs: 0, value: { scope, proofs } }),
    save() {},
  })
  t.after(dispose)
  const [menu, body] = root.children[0].children
  const labels = () => body.children.map(item => item.textContent).filter(Boolean)
  assert.deepEqual(labels(), ['Illustrated comparison'])
  menu.children[1].dispatchEvent(new Event('click'))
  assert.deepEqual(labels(), ['Recorded counterexample'])
  menu.children[2].dispatchEvent(new Event('click'))
  assert.deepEqual(labels(), ['New evidence pending'])
})

// Keep a reference a previous Dashboard contribution could still hold after navigation.
test('a missing rule never selects a different comparison and retired controls stay inert', t => {
  const Item = testDocument(t)
  const missing = new Item()
  const release = verifyPage.mount({
    root: missing as unknown as HTMLElement, scope, signal: new AbortController().signal,
    route: { view: 'verify', path: ['gone'], filter: 'challenge', scrollTop: 123, focus: 'challenge' },
    read: () => ({ state: 'ready', validatedAtMs: 0, value: { scope, proofs: [proof] } }),
    save: () => assert.fail('viewing a withdrawn rule must not save a replacement'),
  })
  const [menu, body] = missing.children[0].children
  assert.equal(menu.children.length, 1)
  assert.equal(body.children.length, 1)
  assert.equal(body.children[0].textContent, 'This rule is unavailable. Choose another rule.')
  assert.equal(missing.children[0].scrollTop, 0)
  release()

  for (const abort of [true,false]) {
    const root = new Item(), ctrl = new AbortController()
    const dispose = verifyPage.mount({
      root: root as unknown as HTMLElement, scope, signal: ctrl.signal,
      route: { view: 'verify', path: [], filter: '', scrollTop: 0, focus: '' },
      read: () => ({ state: 'ready', validatedAtMs: 0, value: { scope, proofs: [proof, { ...proof, id: 'other', rule: 'Private' }] } }),
      save: () => assert.fail('retired mount saved a route'),
    })
    const page = root.children[0], [chooser, main] = page.children, old = chooser.children[1]
    if (abort) ctrl.abort()
    else dispose()
    old.dispatchEvent(new Event('click'))
    assert.equal(root.children.length, 0)
    assert.equal(page.children.length, 0)
    assert.equal(main.children.length, 0)
    dispose()
  }
})
