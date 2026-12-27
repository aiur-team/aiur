import assert from 'node:assert/strict'
import test from 'node:test'
import { projectAction, type ProjectContext, type ProjectRegistry } from './context.ts'

const x = { host: 'H', project: 'P', instance: 'X', generation: '3' }
const y = { ...x, instance: 'Y' }
const z = { ...x, project: 'Q', instance: 'Z' }
const one = { grantRevision: 'u1/s1', projects: ['P'], entries: [x] }
const inspect = { host: 'H', action: 'inspect' } as const
const pause = { host: 'H', action: 'pause', key: 'stop1', expectedGeneration: '3' } as const
const identity = (context: ProjectContext) => context
const reject = () => assert.fail('unexpected owner call')

test('one visible project permits default inspection only. A folder hint grants no authority', () => {
  const registry = () => one
  const status = projectAction(inspect, registry, identity)
  assert.ok(typeof status !== 'string')
  assert.deepEqual([status.project, status.instance, status.generation], ['P', 'X', '3'])
  const local = { ...pause, folder: 'X' }
  // @ts-expect-error A project is required even for a caller inside its checkout.
  assert.equal(projectAction(local, registry, reject), 'ambiguous')
  assert.equal(projectAction({ ...pause, project: 'P' }, registry, reject), 'ambiguous')
  const scoped = { ...local, project: 'P' }
  assert.equal(projectAction(scoped, registry, reject), 'ambiguous')
  // @ts-expect-error The instance alone still cannot identify the target of a change.
  assert.equal(projectAction({ ...pause, instance: 'X' }, registry, reject), 'ambiguous')
})

const twins = { ...one, entries: [x, y] }
const both = { ...one, projects: ['P', 'Q'], entries: [x, z] }
const stopX = { ...pause, project: 'P', instance: 'X' }

test('a scoped pause reaches only X. Y keeps its admission, settings, history and share of the host', () => {
  // Simulated control owner and shared machine limit. A pause changes admission only.
  const rows = new Map([x, y].map(row => [row.instance, {
    paused: false, applied: 'r7', history: ['42-' + row.instance],
  }]))
  const machine = { host: 'H', ceiling: 1, active: ['Y'] }
  const before = structuredClone({ y: rows.get('Y'), machine })
  function pauseOwner(scope: ProjectContext) {
    assert.equal(scope.host, machine.host)
    rows.get(scope.instance)!.paused = true
    return scope.instance
  }
  const request = { ...pause, project: 'P' }
  const bound = () => ({ ...twins, bound: 'X' })
  assert.equal(projectAction(request, () => twins, reject), 'ambiguous')
  const pretend = { ...request, bound: 'X' }
  assert.equal(projectAction(pretend, () => twins, reject), 'ambiguous')
  assert.equal(projectAction({ ...request, instance: 'Y' }, bound, reject), 'ambiguous')
  assert.equal(projectAction(request, bound, pauseOwner), 'X')
  assert.equal(rows.get('X')!.paused, true)
  assert.deepEqual({ y: rows.get('Y'), machine }, before)
  assert.equal(projectAction(stopX, () => twins, scope => scope.instance), 'X')
})

test('only authorized stable IDs can match. A missing destination never redirects to the local checkout', () => {
  const other = () => ({ ...both, entries: [z] })
  const local = { ...stopX, folder: 'Z' }
  assert.equal(projectAction(local, other, reject), 'unknown-project')
  assert.equal(projectAction({ ...inspect, host: 'elsewhere' }, () => one, reject), 'unknown-project')
  assert.equal(projectAction(inspect, () => both, reject), 'ambiguous')
  const hidden = () => ({ ...both, projects: ['P'] })
  assert.equal(projectAction(inspect, hidden, c => c.project), 'P')
  assert.equal(projectAction({ ...inspect, project: 'Q' }, hidden, reject), 'unknown-project')
  assert.equal(projectAction({ ...inspect, instance: 'X', project: 'Q' }, () => both, reject), 'unknown-project')
  assert.equal(projectAction(inspect, () => ({ ...both, projects: [] }), reject), 'denied')
  const readOnly: ProjectRegistry = (_, action) => action === 'inspect' ? one : undefined
  assert.equal(projectAction(inspect, readOnly, c => c.instance), 'X')
  assert.equal(projectAction(stopX, readOnly, reject), 'denied')
})

test('a repeat can recover its own pause receipt after generation advances without running twice', () => {
  let generation = '3'
  let granted = true
  const registry = () => granted ? { ...one, entries: [{ ...x, generation }] } : undefined
  let writes = 0, reads = 0
  function pauseOwner() {
    writes++
    generation = '4'
    return generation
  }
  function retry(request: Parameters<typeof projectAction>[0]) {
    return projectAction(request, registry, pauseOwner, original => {
      reads++
      assert.equal(original.instance, 'X')
      assert.equal(original.project, 'P')
      return original.action === 'pause' && original.key === stopX.key &&
        original.expectedGeneration === '3' ? generation : undefined
    })
  }
  retry(stopX) // The first reply never reached the caller.
  assert.equal(retry(stopX), '4')
  assert.equal(retry({ ...stopX, action: 'resume' }), 'stale')
  assert.equal(retry({ ...stopX, key: 'another' }), 'stale')
  granted = false
  assert.equal(retry(stopX), 'denied')
  assert.deepEqual([writes, reads], [1, 3])
})

test('reject unknown authority, malformed identifiers, stale controls and missing keys before delivery', () => {
  assert.equal(projectAction(stopX, () => undefined, reject), 'denied')
  assert.equal(projectAction(stopX, () => { throw Error('offline') }, reject), 'denied')
  assert.equal(projectAction(stopX, () => ({ ...one, grantRevision: '' }), reject), 'denied')
  // @ts-expect-error A partial registry response cannot resolve a command.
  assert.equal(projectAction(stopX, () => ({ ...one, entries: null }), reject), 'denied')
  // @ts-expect-error A malformed instance cannot default to the only visible one.
  assert.equal(projectAction({ ...inspect, instance: null }, () => one, reject), 'unknown-project')
  assert.equal(projectAction({ ...stopX, key: '' }, () => one, reject), 'denied')
  for (const action of ['pause', 'reload', 'resume'] as const) {
    const old = { ...stopX, action, expectedGeneration: '2' }
    assert.equal(projectAction(old, () => one, reject), 'stale')
  }
  for (const field of ['instance', 'project']) {
    assert.equal(projectAction({ ...inspect, [field]: '' }, () => one, reject), 'unknown-project')
  }
})

function context(registry: ProjectRegistry, request: { host: string, action: 'inspect', project?: string } = inspect) {
  const scope = projectAction(request, registry, identity)
  assert.ok(typeof scope !== 'string')
  return scope
}

test('the same ticket has separate storage across hosts, projects, instances and generations', () => {
  const rows = [x, y, z, { ...x, host: 'H2' }, { ...x, project: 'Q' }, { ...x, generation: '4' },
    { ...x, project: 'P/a' }, { ...x, instance: 'a/X' }]
  const keys = rows.map(row => {
    const scope = context(() => ({ ...both, projects: [row.project], entries: [row] }), { host: row.host, action: 'inspect' })
    return scope.storageKey('42')
  })
  assert.equal(new Set(keys).size, rows.length)
  const copy = context(() => one)
  assert.equal(copy.storageKey('42'), keys[0])
  assert.notEqual(copy.storageKey('042'), copy.storageKey('42'))
})

test('late child results cannot cross selection, generation or authority, even with both tickets numbered 42', () => {
  let current = both, online = true
  const registry: ProjectRegistry = (host, action) => {
    assert.deepEqual([host, action], ['H', 'inspect'])
    return online ? current : undefined
  }
  const request = { ...inspect, project: 'P' }
  const a = context(registry, request)
  const checkpoints = new Map<string, string>()
  assert.equal(a.receive(x, () => checkpoints.set(a.storageKey('42'), 'A1')), true)
  for (const source of [undefined, y, z, { ...x, host: 'other' }, { ...x, generation: '4' }]) {
    assert.equal(a.receive(source, reject), false)
  }
  // The new selection still has access to P. No callback can inherit B's context.
  request.project = 'Q'
  current = { ...both, grantRevision: 'u1/s2' }
  const b = context(registry, request)
  assert.equal(b.receive(z, () => checkpoints.set(b.storageKey('42'), 'B1')), true)
  assert.equal(a.receive(x, reject), false)
  assert.equal(b.receive(x, reject), false)
  assert.deepEqual([...checkpoints.values()], ['A1', 'B1'])
  current = { ...current, projects: ['P'] }
  assert.equal(b.receive(z, reject), false)
  current = { ...current, projects: ['P', 'Q'], entries: [x, { ...z, generation: '4' }] }
  assert.equal(b.receive(z, reject), false)
  online = false
  assert.equal(b.receive(z, reject), false)
})

test('changing request and registry objects cannot retarget an existing callback or storage key', () => {
  const entry = { ...x, privateSetting: 'secret' }
  const view = { ...one, entries: [entry] }
  const request = { ...inspect, project: 'P' }
  const scope = context(() => view, request)
  const old = scope.storageKey('42')
  assert.equal('privateSetting' in scope, false)
  request.project = 'Q'
  assert.equal(scope.receive(x, () => {}), true)
  entry.generation = '4'
  assert.equal(scope.storageKey('42'), old)
  assert.equal(scope.receive(entry, reject), false)
  assert.equal(scope.receive(x, reject), false)
})

test('every delivery checks the action grant, original source and current host registration', () => {
  for (let mask = 0; mask < 64; mask++) {
    let fresh = true
    const registry: ProjectRegistry = (host, action) => {
      assert.deepEqual([host, action], ['H', 'inspect'])
      if (fresh) return one
      return {
        ...one, grantRevision: mask & 1 ? 'u1/s2' : one.grantRevision,
        entries: [{ ...x, generation: mask & 2 ? '4' : '3' }],
      }
    }
    const scope = context(registry)
    fresh = false
    const source = {
      host: mask & 4 ? 'other' : 'H', project: mask & 8 ? 'Q' : 'P',
      instance: mask & 16 ? 'Y' : 'X', generation: mask & 32 ? '4' : '3',
    }
    let delivered = 0
    assert.equal(scope.receive(source, () => { delivered++ }), mask === 0)
    assert.equal(delivered, mask === 0 ? 1 : 0)
  }
})
