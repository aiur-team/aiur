import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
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
        const root = simulatedDOM(t)
        for (const item of [root,document,window,HTMLElement,matchMedia,ResizeObserver]) seen.add(item)
        for (const item of [root,document.createElement('div'),root.content.firstElementChild]) assert(item instanceof HTMLElement)
        // Nothing that an earlier page or its element class received is still there.
        assert.deepEqual([document,HTMLElement,root].map(item => 'used' in item),[false,false,false])
        for (const item of [document,HTMLElement,HTMLElement.prototype]) Object.assign(item,{ used:true })
        assert('used' in root)
      }
      assert.equal(seen.size,calls * 6)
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

test('Many calls in one test register one cleanup', async t => {
  const before = originals(t)
  await t.test('20 calls',t => {
    const { mock } = t.mock.method(t,'after')
    for (let i = 0; i < 20; i++) {
      simulatedDOM(t)
      assert.equal(mock.callCount(),1)
    }
  })
  same(before,'20 calls')
})
