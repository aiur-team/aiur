import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { simulatedDOM } from './simulated-dom.ts'

const names = ['document','window','HTMLElement','matchMedia','ResizeObserver']
// Compare by identity. Two empty documents would pass a deep comparison.
const state = () => names.flatMap(name => {
  const { value,get,set,writable,enumerable,configurable } = Object.getOwnPropertyDescriptor(globalThis,name) ?? {}
  return [name in globalThis,value,get,set,writable,enumerable,configurable]
})
function same(expected: unknown[], when: string) {
  const changed = state().flatMap((field,i) => Object.is(field,expected[i]) ? [] : [names[Math.floor(i / 7)]])
  assert.deepEqual([...new Set(changed)],[],when)
}
/** Start with a value, an accessor and a hidden property. The other two names stay absent. */
function originals(t: TestContext) {
  const before = names.map(name => Object.getOwnPropertyDescriptor(globalThis,name))
  t.after(() => names.forEach((name,i) => {
    Reflect.deleteProperty(globalThis,name)
    if (before[i]) Object.defineProperty(globalThis,name,before[i])
  }))
  for (const name of names) Reflect.deleteProperty(globalThis,name)
  Object.defineProperties(globalThis,{
    document:{ value:{},writable:true,enumerable:true,configurable:true },
    window:{ get:() => 'window',set() {},enumerable:true,configurable:true },
    matchMedia:{ value() {},writable:false,enumerable:false,configurable:true },
  })
  return state()
}

test('Every call gives a fresh page. The end of the test restores the exact originals', async t => {
  const before = originals(t)
  for (const calls of [1,2,3]) {
    await t.test(calls + ' calls',t => {
      const seen = new Set<unknown>()
      for (let i = 0; i < calls; i++) {
        for (const item of [simulatedDOM(t),document,window,matchMedia,ResizeObserver]) seen.add(item)
        assert.equal(Object.hasOwn(document,'used'),false)
        Object.assign(document,{ used:true })
      }
      assert.equal(seen.size,calls * 5)
    })
    same(before,calls + ' calls')
  }
})

test('A nested test gives its parent the same page back', async t => {
  const before = originals(t)
  await t.test('parent',async t => {
    for (const round of ['first','second']) {
      simulatedDOM(t)
      // A test may replace a global after its setup.
      Object.defineProperty(globalThis,'matchMedia',{ value:() => round,configurable:true })
      const parent = state()
      await t.test('child',async t => {
        simulatedDOM(t)
        simulatedDOM(t)
        const child = state()
        await t.test('grandchild',t => { simulatedDOM(t); simulatedDOM(t) })
        same(child,round + ' child')
      })
      same(parent,round + ' parent')
    }
  })
  same(before,'after the parent')
})

test('A long test keeps only its current page', async t => {
  const pages: WeakRef<Document>[] = []
  for (let i = 0; i < 20; i++) {
    simulatedDOM(t)
    pages.push(new WeakRef(document))
  }
  setFlagsFromString('--expose-gc')
  const collect: () => void = runInNewContext('gc')
  // A WeakRef keeps its target until the current turn ends.
  await new Promise(done => setImmediate(done))
  collect()
  assert.deepEqual(pages.flatMap((page,i) => page.deref() ? [i] : []),[19])
})
