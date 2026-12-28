import assert from 'node:assert/strict'
import test from 'node:test'
import { bindOperation } from '../aiur-sdk/bind.ts'
import { runCli } from '../cli/process.ts'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { listenerShow } from './listenerShow.ts'
import { bindMessageShow, messageShow, type MessageViewer } from './messageShow.ts'
import { deliver, type DeliveryState, type Direction, type ReceiptSnapshot } from './receipts.ts'

const caller = { project: 'demo', actor: 'sender', grant: 'can-read', run: 'sending-run', attempt: 'sender-1' }
const input = { key: 'm7' }
const direction: Direction = {
  source: 'origin', messageId: 'private-id', digest: 'private-digest', recipient: 'worker', channel: 'team',
  account: 'other-account', session: 'other-session', route: 'local', targetAttempt: 'worker-2',
  addressed: true, fromAgent: true,
}
const delivered = { key: direction, kind: 'delivered', atMs: 7 } as const
const consumed = { key: direction, kind: 'consumed', atMs: 8, turn: 'private-turn' } as const
const response = (receipt: string) => ({ ok: true, value: { receipt, missed: false } })
const denied = { ok: false, code: 'denied' }
const unavailable = { ok: false, code: 'unavailable' }

function fixture(hold = false) {
  const status = { calls: 0, writes: 0, dispatches: 0, loads: 0, grants: 0 }
  const live: DeliveryState = {
    lookup: 'first', origin: direction, current: direction, nowMs: 6, readUntilMs: 20, sendUntilMs: 9,
    readByMs: 12, hold, target: 'active', event: null, observations: [],
    settings: { channel: 'team', listener: 'worker', revision: 4, mode: 'sync', locked: false },
    adapter: { verified: true, queue: true, wake: true, steer: false, ping: false },
  }
  deliver({ ...direction, operation: 'dispatch', settingsRevision: 4 }, {
    transact(_id, _key, decide) {
      const step = decide(live)
      if (step.save) { live.saved = step.save; status.writes++ }
      if (step.dispatch) status.dispatches++
      return step.result
    },
  })
  const snapshot: ReceiptSnapshot = {
    lookup: 'existing', origin: direction, saved: live.saved, readUntilMs: 20, nowMs: 10, observations: [],
  }
  const viewer: MessageViewer = {
    ...caller, ...input, direction: { ...direction }, revision: 'view-1',
    transact(permission, read) {
      status.calls++
      assert.equal(permission, 'message:read')
      return read(snapshot, caller.actor)
    },
  }
  const binding = bindMessageShow((_subject, key) => {
    status.grants++
    return key === input.key ? viewer : undefined
  })
  async function cli(flags: string[] = ['--key', 'm7']) {
    const lines: string[] = []
    const result = await runCli({
      argv: ['message', 'show', ...flags, '--json'], selected: [listenerShow, messageShow],
      validateOperation, scope: caller,
      lookup(ref) {
        status.loads++
        if (ref === messageShow.cli.entryRef) return binding
      },
      stdout: { write: line => lines.push(line) }, stderr: { write: assert.fail },
    })
    assert.equal(lines.length, 1)
    return [result, JSON.parse(lines[0])]
  }
  return { snapshot, viewer, status, binding, cli }
}

test('a selected command reads one handle without reconciling or disclosing a worker identity', async () => {
  const { snapshot, status, cli, binding } = fixture()
  const saved = structuredClone(snapshot.saved)
  assert.equal((await cli(['--help']))[0], 0)
  assert.deepEqual([status.loads, status.grants, status.calls], [0, 0, 0])
  const selected = validateOperation(messageShow)
  assert.ok(typeof selected === 'object' && 'id' in selected)
  const read = bindOperation(selected, await binding.load())
  assert.deepEqual(await cli(), [0, response('unknown')])
  snapshot.observations = [{ key: direction, kind: 'queued' }, { ...delivered, key: { ...direction, targetAttempt: 'other' } }]
  assert.deepEqual(await read(input, caller), response('queued'))
  snapshot.observations = [delivered]
  assert.deepEqual(await cli(), [0, response('delivered')])
  snapshot.observations = [delivered, consumed, { key: direction, kind: 'accepted', turn: consumed.turn, task: 'private' }]
  assert.deepEqual(await read(input, caller), response('consumed'))
  assert.deepEqual(await cli(), [0, response('consumed')])
  assert.deepEqual(snapshot.saved, saved)
  assert.deepEqual([status.calls, status.writes, status.dispatches], [5, 1, 1])
  const held = fixture(true)
  held.snapshot.observations = [delivered, consumed]
  assert.deepEqual(await held.cli(), [0, response('held')])
  assert.equal(held.status.dispatches, 0)
})

test('a missing journal is unavailable, conflicting receipts are explicit, and a different grant sees nothing', async () => {
  const { snapshot, cli, viewer } = fixture()
  snapshot.lookup = 'unknown'
  assert.deepEqual(await cli(), [1, unavailable])
  snapshot.lookup = 'existing'
  snapshot.observations = [consumed, { key: direction, kind: 'failed', atMs: 9 }]
  assert.deepEqual(await cli(), [1, { ok: false, code: 'conflict' }])
  snapshot.readUntilMs = snapshot.nowMs
  assert.deepEqual(await cli(), [1, denied])
  snapshot.readUntilMs = 20
  viewer.direction = { ...direction, targetAttempt: 'replacement' }
  assert.deepEqual(await cli(), [1, denied])
  assert.deepEqual(await cli(['--key', 'other']), [1, denied])
})

test('an interrupted reader cannot leak a late answer or substitute an actor, grant, slot or direction', async () => {
  for (const key of ['project', 'actor', 'grant', 'run', 'attempt', 'key', 'revision', 'direction']) {
    const { viewer, binding, snapshot } = fixture()
    viewer.transact = (_, read) => {
      const result = read(snapshot, caller.actor)
      if (key === 'direction') Object.assign(viewer.direction, { session: 'new' })
      else Object.assign(viewer, { [key]: 'new' })
      return result
    }
    assert.deepEqual((await binding.load()).invoke(input, caller), denied, key)
  }
  const { viewer, binding, snapshot, status } = fixture()
  const owner = await binding.load()
  for (const key of ['project', 'actor', 'grant', 'run', 'attempt'])
    assert.deepEqual(owner.invoke(input, { ...caller, [key]: 'other' }), denied)
  assert.equal(status.calls, 0)
  viewer.transact = (_, read) => read(snapshot, 'another')
  assert.deepEqual(owner.invoke(input, caller), denied)
  let late: Parameters<MessageViewer['transact']>[1] | undefined
  viewer.transact = (_, read) => { late = read; return true }
  assert.deepEqual(owner.invoke(input, caller), unavailable)
  assert.equal(late!(snapshot, caller.actor), false)
  viewer.transact = () => { throw Error('private') }
  assert.deepEqual(owner.invoke(input, caller), unavailable)
})

test('only an opaque key is accepted, and the response cannot carry extra data', async () => {
  const { cli, binding, status } = fixture()
  const owner = await binding.load()
  for (const field of ['project', 'actor', 'listener', 'grant', 'attempt', 'messageId', 'direction', 'operation']) {
    assert.deepEqual(await cli(['--key', 'm7', '--' + field, 'other']), [2, { ok: false, code: 'usage' }])
    assert.throws(() => owner.parseIn({ ...input, [field]: 'other' }))
  }
  for (const flags of [[], ['--key', 'm7', '--key', 'm8'], ['--key', ' ']])
    assert.deepEqual(await cli(flags), [2, { ok: false, code: 'usage' }])
  for (const value of [null, {}, { key: 7 }, { key: ' ' }]) assert.deepEqual(owner.invoke(value, caller), { ok: false, code: 'invalid' })
  for (const value of [{ ...denied, key: 'other' }, response('read'), { ok: true, value: { receipt: 'consumed', turn: 'private' } }])
    assert.throws(() => owner.parseOut(value))
  assert.equal(status.grants, 0)
})

test('a broken asynchronous reader cannot return an answer after the synchronous grant closes', async () => {
  const { viewer, binding, snapshot } = fixture()
  const owner = await binding.load()
  let later: boolean | undefined
  viewer.transact = ((_: 'message:read', read: Parameters<MessageViewer['transact']>[1]) => Promise.resolve().then(() => {
    later = read(snapshot, caller.actor)
    throw Error('late refusal')
  })) as unknown as MessageViewer['transact']
  assert.deepEqual(owner.invoke(input, caller), unavailable)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(later, false)
})
