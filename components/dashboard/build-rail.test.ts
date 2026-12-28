import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { planningInput, projectPlanning } from '../build-activity-board/src/planning.ts'
import { snapshot } from './examples/build/owner.mts'
import { mountBuild, type BuildHost } from './src/build.ts'
import { simulatedDOM } from './test/simulated-dom.ts'

async function fixture(t: TestContext) {
  const root = simulatedDOM(t)
  const desktop = Object.assign(new EventTarget(), { matches: true })
  Object.defineProperty(globalThis, 'matchMedia', { value: () => desktop, configurable: true })
  const frame = await snapshot({ planningInput, projectPlanning })
  const life = new AbortController()
  const host: BuildHost = {
    binding: frame.binding, path: '/build', signal: life.signal, now: () => frame.now,
    current: () => frame.stamp, read: () => frame.answers[0],
  }
  function mount() {
    const view = mountBuild(root as unknown as HTMLElement, host)
    if (view === 'invalidRoute') throw Error('Invalid fixture')
    t.after(view.dispose)
    const grip = root.querySelector('.aiur-shell__drag')!
    const width = () => grip.getAttribute('aria-valuenow')
    const key = (key: string) => grip.dispatchEvent(Object.assign(new Event('keydown'), { key }))
    return { ...view, grip, width, key }
  }
  return { host, mount, desktop, life, frame }
}

test('Build restores the desktop choice at mount and saves only a changed choice', async t => {
  const { host, mount } = await fixture(t)
  const writes: boolean[] = []
  let collapsed = true
  host.rail = () => ({ collapsed, save(value) { writes.push(value); collapsed = value } })
  const first = mount()
  assert.equal(first.width(), '60')
  first.key('Home')
  assert.deepEqual(writes, [])
  first.key('ArrowRight')
  assert.equal(first.width(), '188')
  first.dispose()
  const second = mount()
  assert.equal(second.width(), '188')
  second.key('Enter')
  second.dispose()
  assert.equal(mount().width(), '60')
  assert.deepEqual(writes, [false, true])
})

test('Only a completed click or drag saves. Cancellation, layout and teardown restore the settled width', async t => {
  const { host, mount, desktop, life } = await fixture(t)
  const writes: boolean[] = []
  host.rail = () => ({ save: value => writes.push(value) })
  const { grip, width, key } = mount()
  let capture: number | undefined
  Object.assign(grip, {
    setPointerCapture(id: number) { capture = id },
    hasPointerCapture(id: number) { return id === capture },
    releasePointerCapture() { capture = undefined },
  })
  const send = (type: string, clientX: number, pointerId = 1) =>
    grip.dispatchEvent(Object.assign(new Event(type), { clientX, pointerId, button: 0 }))
  const resize = (matches: boolean) => {
    desktop.matches = matches
    desktop.dispatchEvent(new Event('change'))
  }
  for (const stop of ['pointercancel', 'lostpointercapture', 'resize', 'Escape']) {
    send('pointerdown', 188)
    send('pointermove', 90)
    assert.equal(width(), '90')
    assert.deepEqual(writes, [])
    if (stop === 'resize') resize(false)
    else if (stop === 'Escape') key(stop)
    else send(stop, 90)
    assert.equal(capture, undefined)
    send('pointerup', 90)
    resize(true)
    assert.equal(width(), '188')
    assert.deepEqual(writes, [])
  }
  send('pointerdown', 188)
  send('pointerup', 187)
  assert.equal(width(), '60')
  resize(false)
  key('End')
  resize(true)
  assert.equal(width(), '60')
  send('pointerdown', 60)
  send('pointermove', 140)
  send('pointerup', 140, 2)
  assert.deepEqual(writes, [true])
  send('pointerup', 140)
  assert.equal(width(), '188')
  send('pointerdown', 188)
  send('pointermove', 85)
  life.abort()
  assert.equal(capture, undefined)
  key('Enter')
  send('pointerup', 85)
  assert.equal(width(), '188')
  assert.deepEqual(writes, [true, false])
})

test('An earlier abort listener cannot finish a drag and save a preference during teardown', async t => {
  const { host, mount, life } = await fixture(t)
  const writes: boolean[] = []
  host.rail = () => ({ save: value => writes.push(value) })
  let finish: () => void
  life.signal.addEventListener('abort', () => finish(), { once: true })
  const { grip } = mount()
  let captured = false
  Object.assign(grip, {
    setPointerCapture() { captured = true },
    hasPointerCapture() { return captured },
    releasePointerCapture() { captured = false },
  })
  const send = (type: string, clientX: number) =>
    grip.dispatchEvent(Object.assign(new Event(type), { clientX, pointerId: 1, button: 0 }))
  finish = () => { send('pointerup', 85) }
  send('pointerdown', 188)
  send('pointermove', 85)
  assert.equal(captured, true)
  life.abort()
  assert.equal(captured, false)
  assert.deepEqual(writes, [])
})

test('A host replaced during the final read cannot save an old choice', async t => {
  const { host, mount, frame } = await fixture(t)
  let writes = 0
  host.rail = () => ({ save() { writes++ } })
  const { key } = mount()
  host.current = () => {
    host.signal = new AbortController().signal
    return frame.stamp
  }
  key('Home')
  assert.equal(writes, 0)
})

test('Missing, malformed and unavailable preferences leave local controls usable', async t => {
  const { host, mount } = await fixture(t)
  for (const rail of [undefined, () => undefined, () => { throw Error('unavailable') },
    () => ({ collapsed: 'true' as never, save() { throw Error('full') } })]) {
    host.rail = rail
    const view = mount()
    assert.equal(view.width(), '188')
    view.key(' ')
    assert.equal(view.width(), '60')
    assert(view.refresh())
    assert.equal(view.width(), '60')
    view.dispose()
  }
})

test('A stale binding, expired grant or replaced preference owner receives no choice', async t => {
  const { host, mount, frame } = await fixture(t)
  let reads = 0, writes = 0
  const rail = () => {
    reads++
    return { collapsed:true, save() { writes++ } }
  }
  host.rail = rail
  const first = mount()
  host.rail = () => undefined
  first.key('End')
  first.dispose()
  host.rail = rail
  for (const changed of [{ account:'other' }, { grant:'new' }, { epoch:'later' }, { expiresAtMs:frame.now }]) {
    host.current = () => frame.stamp
    const active = mount()
    const before = reads
    host.current = () => ({ ...frame.stamp, ...changed })
    active.key('End')
    active.dispose()
    const denied = mount()
    assert.equal(denied.width(), '188')
    assert.equal(reads, before)
    denied.dispose()
  }
  assert.equal(writes, 0)
})
