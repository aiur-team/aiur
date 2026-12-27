import assert from 'node:assert/strict'
import test from 'node:test'
import { projectAction, type ProjectContext } from './context.ts'
import { changeGeneration, type GenerationState, type GenerationStore } from './generation.ts'

const target = { host: 'local', project: 'studio/game', instance: 'X' }
const pause = { ...target, expectedGeneration: '3', action: 'pause', key: 'constructor' } as const
const resume = { ...pause, expectedGeneration: '4', action: 'resume', key: 'play' } as const
const reload = { ...pause, action: 'reload', settingsRevision: 'r8', key: 'update' } as const

function initial(instance = 'X'): GenerationState {
  return { ...target, instance, generation: '3', paused: false, applied: 'r7', pending: null, receipts: new Map() }
}

function gateway(rows = [initial()]) {
  const auth = { actor: 'alice', granted: true, loseReply: false }
  const released: string[] = []
  const registry = () => auth.granted
    ? { grantRevision: auth.actor, projects: [target.project], entries: rows }
    : undefined
  const store: GenerationStore = {
    transact(host, decide) {
      assert.equal(host, target.host)
      const result = decide({
        actor: auth.actor, registry,
        read: scope => rows.find(r => r.instance === scope.instance),
        validate: (scope, revision) => scope.instance === 'Y' && revision === 'r8',
        nextGeneration: scope => String(Number(scope.generation) + 1),
        releaseUnused: scope => { released.push(scope.instance + scope.generation) },
      })
      if (auth.loseReply) throw Error('reply lost')
      return result
    },
  }
  return { store, rows, auth, released, registry }
}

test('invalid settings stay pending, pause advances once and a delayed resume cannot clear it', () => {
  const { store, rows: [row], released } = gateway()
  const original = { ...target, generation: '3', applied: 'r7', pending: 'r8', paused: false }
  assert.deepEqual(changeGeneration(reload, store), { kind: 'invalid-settings', current: original })
  const current = { ...original, paused: true, generation: '4' }
  assert.deepEqual(changeGeneration(pause, store), { kind: 'applied', generation: '4', current })
  assert.deepEqual(changeGeneration(pause, store), { kind: 'receipt', generation: '4', current })
  assert.equal(changeGeneration({ ...resume, expectedGeneration: '3' }, store), 'stale')
  assert.deepEqual(released, ['X3'])
  assert.equal(row.paused, true)
})

test('after a lost reply, restart and later resume, only the original actor recovers the pause', () => {
  const record = { ...initial(), queueHeld: true }
  const first = gateway([record])
  let old: ProjectContext | undefined
  projectAction({ ...target, action: 'inspect' }, first.registry, scope => { old = scope })
  first.auth.loseReply = true
  assert.throws(() => changeGeneration(pause, first.store), /reply lost/)
  assert.equal(old!.receive({ ...target, generation: '3' }, () => assert.fail('late callback')), false)

  const { store, rows: [row], auth, released } = gateway(structuredClone(first.rows))
  auth.actor = 'bob'
  assert.equal(changeGeneration(pause, store), 'conflict')
  assert.equal(row.paused, true)
  const current = { ...target, generation: '5', applied: 'r7', pending: null, paused: false }
  assert.deepEqual(changeGeneration(resume, store), { kind: 'applied', generation: '5', current })
  assert.equal('queueHeld' in row && row.queueHeld, true)
  assert.equal(row.paused, false)
  auth.actor = 'alice'
  assert.deepEqual(changeGeneration(pause, store), { kind: 'receipt', generation: '4', current })
  auth.granted = false
  assert.equal(changeGeneration(pause, store), 'denied')
  assert.deepEqual(released, ['X4'])
  assert.equal(row.receipts.size, 2)
})

test('different builds apply only supported settings and retain independent pauses and receipts', () => {
  const { store, rows: [old, modern], released } = gateway([{ ...initial(), paused: true }, initial('Y')])
  for (const settingsRevision of ['out-of-range', 'r8']) {
    assert.deepEqual(changeGeneration({ ...reload, settingsRevision }, store), {
      kind: 'invalid-settings',
      current: { ...target, generation: '3', applied: 'r7', pending: settingsRevision, paused: true },
    })
  }
  modern.pending = 'bad'
  const command = { ...reload, instance: 'Y' }
  const current = { ...target, instance: 'Y', generation: '4', applied: 'r8', pending: null, paused: false }
  assert.deepEqual(changeGeneration(command, store), { kind: 'applied', generation: '4', current })
  assert.equal(changeGeneration({ ...command, settingsRevision: 'r9' }, store), 'conflict')
  assert.deepEqual({ ...old }, { ...initial(), paused: true, pending: 'r8' })
  assert.deepEqual(released, ['Y3'])
})

test('recheck authorization after validation, including a changed but still authorized actor', () => {
  const { store, auth, rows, released } = gateway()
  const changing: GenerationStore = {
    transact: (host, decide) => store.transact(host, t => decide({
      ...t, validate() { auth.actor = 'bob'; return true },
    })),
  }
  assert.equal(changeGeneration(reload, changing), 'stale')
  assert.deepEqual(rows, [initial()])
  assert.deepEqual(released, [])
})

test('malformed controls and an unavailable or wrong instance cannot change anything', () => {
  const { store, rows, released, auth } = gateway()
  for (const bad of [
    { ...pause, key: ' ' }, { ...pause, expectedGeneration: '' }, { ...pause, settingsRevision: 'r8' },
    { ...reload, settingsRevision: undefined }, { ...reload, settingsRevision: ' ' },
  ]) assert.equal(changeGeneration(bad, store), 'denied')
  assert.equal(changeGeneration({ ...pause, instance: undefined }, store), 'ambiguous')
  assert.equal(changeGeneration({ ...pause, instance: 'Y' }, store), 'unknown-project')
  auth.actor = ''
  assert.equal(changeGeneration(pause, store), 'denied')
  assert.deepEqual(rows, [initial()])
  assert.deepEqual(released, [])
})

test('only an exact replay can observe a completed control across all changed facts', () => {
  const { store, auth, rows, released } = gateway([initial(), initial('Y')])
  changeGeneration(pause, store)
  changeGeneration({ ...pause, instance: 'Y', key: 'other' }, store)
  const saved = structuredClone(rows)
  for (let bits = 0; bits < 32; bits++) {
    auth.actor = bits & 1 ? 'bob' : 'alice'
    const result = changeGeneration({
      ...pause, instance: bits & 2 ? 'Y' : 'X', action: bits & 4 ? 'resume' : 'pause',
      expectedGeneration: bits & 8 ? '2' : '3', key: bits & 16 ? 'unused' : pause.key,
    }, store)
    assert.equal(typeof result === 'object' && result.kind === 'receipt', bits === 0)
    assert.deepEqual(rows, saved)
  }
  assert.deepEqual(released, ['X3', 'Y3'])
})

test('a throwing settings parser retains the last applied revision and marks the proposal pending', () => {
  const { store, released } = gateway()
  const parser: GenerationStore = {
    transact: (host, decide) => store.transact(host, t => decide({
      ...t, validate() { throw Error('unrecognized setting') },
    })),
  }
  assert.deepEqual(changeGeneration(reload, parser), {
    kind: 'invalid-settings', current: { ...target, generation: '3', applied: 'r7', pending: 'r8', paused: false },
  })
  assert.deepEqual(released, [])
})
