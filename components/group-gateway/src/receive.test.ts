import assert from 'node:assert/strict'
import test from 'node:test'
import { callDigest, receiveAction, type ActionBody, type ActionCall, type Handler, type Receipt, type Receiver, type Refusal } from './receive.ts'

const box = { kind: 'local', host: 'box-a', instance: '3', boot: '8' } as const
const body: ActionBody = { gateway: 'A', binding: box, project: 'game', op: 'project.pause', major: 1, payload: '{"reason":"disk"}', expectedGeneration: 'g4', key: 'k1', expiresMs: 200 }
const signed = (more: Partial<ActionBody> = {}, caller = 'ann'): ActionCall => { const call = { ...body, ...more }; return { ...call, digest: callDigest(caller, call) } }

/** A simulated machine with a simulated project owner. Only the pause of a project is installed, and note as a second operation. */
function machine(more: Partial<Receiver> = {}) {
  const world = { generation: 'g4', boot: '8', grants: new Set(['ann project.pause', 'ann note', 'bob project.inspect']), paused: 0, did: [] as string[], beforeSave() {} }
  const pause: Handler<{ reason: string }> = {
    major: 1,
    parse(payload) {
      world.did.push('parse')
      const { reason } = JSON.parse(payload)
      if (typeof reason !== 'string') throw Error('reason')
      return { reason }
    },
    async apply({ reason }, { caller }, current) {
      world.did.push('apply ' + reason + ' for ' + caller)
      await null
      world.beforeSave()
      const refused = current()
      if (refused) return refused
      world.paused++
      world.generation = 'g5'
      return { receipt: 'r1', applied: world.generation }
    },
  }
  const note: Handler<string> = { major: 1, parse: payload => payload, async apply(input) { world.did.push('note ' + input); return { receipt: 'n1', applied: world.generation } } }
  const handlers: Record<string, Handler> = { 'project.pause': pause, note }
  const receiver: Receiver = {
    gateway: 'A', machine: () => ({ host: 'box-a', instance: '3', boot: world.boot }), permits: (caller, project, op) => world.grants.has(caller + ' ' + op),
    generation: project => project === 'game' ? world.generation : undefined, now: () => 100, saved: async () => null, handlers: () => handlers, ...more,
  }
  return { world, handlers, pause, receiver }
}
/** A refusal before the owner is asked: no handler ran and the project is as before. */
async function refused(call: ActionCall, expected: Refusal | 'unknown', at = machine(), caller = 'ann') {
  const before = at.world.generation
  assert.equal(await receiveAction(caller, call, at.receiver), expected)
  assert.deepEqual([at.world.did, at.world.paused, at.world.generation], [[], 0, before], expected)
}

test('a permitted pause acts once and names the generation that it made', async () => {
  const { world, receiver } = machine(), call = signed()
  assert.deepEqual(await receiveAction('ann', call, receiver),
    { caller: 'ann', target: '["A","local","box-a","3"]', project: 'game', key: 'k1', digest: call.digest, receipt: 'r1', applied: 'g5' })
  assert.deepEqual([world.paused, world.did], [1, ['parse', 'apply disk for ann']])
})

test('an operation that is not selected, or a caller who may only read, does nothing', async () => {
  for (const op of ['preview.capture', 'toString', '__proto__']) await refused(signed({ op }), 'not-selected', machine({ permits: () => true }))
  await refused(signed({}, 'bob'), 'denied', machine(), 'bob')
  // Without a grant nobody learns what is selected or which projects exist.
  await refused(signed({ op: 'preview.capture' }), 'denied')
  await refused(signed({ project: 'other' }), 'denied', machine({ permits: () => true }))
})

test('a grant that ended after the discovery blocks the pause, up to the step that saves it', async () => {
  const early = machine(), late = machine(), after = machine()
  early.world.grants.delete('ann project.pause')
  // The tab still has its familiar name, and the caller can still read.
  early.world.grants.add('ann project.inspect')
  await refused(signed({ payload: '{"reason":"disk","tab":"T04 agent"}' }), 'denied', early)
  late.world.beforeSave = () => late.world.grants.clear()
  assert.deepEqual([await receiveAction('ann', signed(), late.receiver), late.world.paused], ['denied', 0])
  // Too late to stop it. The caller gets no receipt, and no claim that nothing happened.
  const { apply } = after.pause
  after.pause.apply = async (...args) => { const answer = await apply(...args); after.world.grants.clear(); return answer }
  assert.deepEqual([await receiveAction('ann', signed(), after.receiver), after.world.paused], ['unknown', 1])
})

test('another machine, a new boot, a changed project and a passed deadline each block the pause', async () => {
  const hosted = { kind: 'hosted', service: 'P', tenantRef: 'X', projectRef: 'Y', connectionRevision: '4' } as const
  for (const binding of [{ ...box, host: 'box-b' }, { ...box, instance: '4' }, hosted]) await refused(signed({ binding }), 'wrong-target')
  await refused(signed({ gateway: 'B' }), 'wrong-target')
  const rebooted = machine(), moved = machine()
  rebooted.world.boot = '9'
  await refused(signed(), 'new-boot', rebooted)
  moved.world.generation = 'g5'
  await refused(signed(), 'stale', moved)
  await refused(signed(), 'expired', machine({ now: () => 200 }))
  await refused(signed(), 'expired', machine({ now: () => NaN }))
  assert.equal(typeof await receiveAction('ann', signed(), machine({ now: () => 199 }).receiver), 'object')
  // The same facts count again in the step that saves.
  const changes: [Refusal, (at: ReturnType<typeof machine>) => void][] = [['new-boot', at => { at.world.boot = '9' }], ['stale', at => { at.world.generation = 'g5' }],
    ['not-selected', at => { delete at.handlers['project.pause'] }]]
  for (const [expected, change] of changes) {
    const at = machine()
    at.world.beforeSave = () => change(at)
    assert.deepEqual([await receiveAction('ann', signed(), at.receiver), at.world.paused], [expected, 0])
  }
})

test('version 2 of pause refuses a call for version 1, and another operation stays usable', async () => {
  const at = machine(), call = signed(), other = signed({ op: 'note', payload: '"hi"' })
  at.handlers['project.pause'] = { ...at.pause, major: 2 }
  await refused(call, 'other-version', at)
  // The version is in the digest, so nobody can raise it on the way.
  await refused({ ...call, major: 2 }, 'invalid', at)
  assert.equal(typeof await receiveAction('ann', other, at.receiver), 'object')
  assert.deepEqual(at.world.did, ['note "hi"'])
})

test('a changed or incomplete call never acts', async () => {
  const call = signed(), changed: Partial<ActionBody>[] = [{ gateway: 'B' }, { binding: { ...box, host: 'b' } }, { binding: { ...box, instance: '4' } }, { binding: { ...box, boot: '9' } },
    { project: 'site' }, { op: 'note' }, { major: 2 }, { payload: '{"reason":"other"}' }, { expectedGeneration: 'g5' }, { key: 'k2' }, { expiresMs: 900 }]
  for (const change of changed) await refused({ ...call, ...change }, 'invalid')
  await refused(call, 'invalid', machine({ permits: () => true }), 'bob')
  const incomplete: Partial<ActionBody>[] = [{ gateway: '' }, { binding: { ...box, boot: null } }, { binding: { ...box, host: ' ' } }, { binding: { ...box, instance: '' } }, { project: '' }, { op: '' },
    { major: -1 }, { major: 1.5 }, { payload: '' }, { expectedGeneration: '' }, { key: ' ' }, { expiresMs: NaN }, { expiresMs: Infinity }, { binding: { ...box, kind: 'other' } as never }]
  for (const change of incomplete) await refused(signed(change), 'invalid')
  await refused(signed({}, ''), 'invalid', machine({ permits: () => true }), '')
  for (const nothing of [null, undefined, {}, { ...call, binding: null }]) await refused(nothing as never, 'invalid')
})

test('a repeat gets the saved receipt before any other check, but never without a grant', async () => {
  const { digest } = signed(), first: Receipt = { caller: 'ann', target: '["A","local","box-a","3"]', project: 'game', key: 'k1', digest, receipt: 'r1', applied: 'g5' }
  // Afterwards the project moved, the machine restarted, the version changed and the deadline passed.
  const later = (saved: unknown, more: Partial<Receiver> = {}) => {
    const at = machine({ now: () => 900, saved: async () => saved as Receipt, ...more })
    Object.assign(at.world, { generation: 'g9', boot: '9' })
    at.handlers['project.pause'] = { ...at.pause, major: 2 }
    return at
  }
  const again = later(first), asked: string[] = []
  again.receiver.saved = async ({ caller, project, key }) => { asked.push(caller, project, key); return first }
  assert.deepEqual([await receiveAction('ann', signed(), again.receiver), again.world.did, asked], [first, [], ['ann', 'game', 'k1']])
  await refused(signed({ payload: '{"reason":"other"}' }), 'conflict', later(first))
  // Without a grant, or at another place, the owner is not even asked.
  const saved = async () => assert.fail('looked')
  await refused(signed(), 'denied', later(null, { permits: () => false, saved }))
  await refused(signed({ gateway: 'B' }), 'wrong-target', later(null, { saved }))
  // A first call that may act needs no lookup.
  assert.equal(typeof await receiveAction('ann', signed(), machine({ saved: async () => assert.fail('looked') }).receiver), 'object')
  // The grant ends while the owner looks.
  const ending = later(first)
  ending.receiver.saved = async () => { ending.world.grants.clear(); return first }
  await refused(signed(), 'denied', ending)
  // A receipt of another request, or a store that cannot answer, proves nothing and starts nothing.
  for (const odd of [{ caller: 'bob' }, { target: 'x' }, { project: 'site' }, { key: 'k2' }, { receipt: '' }, { applied: 7 }]) await refused(signed(), 'unknown', later({ ...first, ...odd }))
  for (const saved of [async () => { throw Error('disk') }, () => { throw Error('disk') }]) await refused(signed(), 'unknown', later(null, { saved }))
  await refused(signed(), 'expired', later(null))
})

test('two copies at the same moment give one effect and one receipt, and never stale', async () => {
  // The second copy arrives, or its lookup starts, at every possible turn before, during and after the first one.
  for (let turns = 0; turns < 12; turns++) for (let slow = 0; slow < 6; slow++) {
    const at = machine(), call = signed(), wait = async (count: number) => { for (let i = 0; i < count; i++) await null }
    let row: Receipt | null = null
    at.receiver.saved = async () => { const found = row; await wait(slow); return found }
    at.pause.apply = async (_, { caller, project, key, digest }, current) => {
      await wait(3)
      if (row) return { receipt: row.receipt, applied: row.applied! }
      const refused = current()
      if (refused) return refused
      at.world.paused++
      at.world.generation = 'g5'
      row = { caller, target: '["A","local","box-a","3"]', project, key, digest, receipt: 'r1', applied: 'g5' }
      return { receipt: 'r1', applied: 'g5' }
    }
    const answers = await Promise.all([receiveAction('ann', call, at.receiver), wait(turns).then(() => receiveAction('ann', call, at.receiver))])
    assert.deepEqual([answers, at.world.paused], [[row, row], 1], turns + ' ' + slow)
  }
})

test('the owner gets the checked call, also when the given object changes later', async () => {
  const at = machine(), binding: { kind: 'local', host: string, instance: string, boot: string } = { ...box }, { digest } = signed(), { apply } = at.pause
  let reads = 0, given = ''
  const call = { ...signed(), binding, get key() { return reads++ ? 'k9' : 'k1' } }
  at.pause.apply = (input, checked, current) => { given = checked.key; return apply(input, checked, current) }
  at.world.beforeSave = () => { binding.host = 'box-b' }
  const answer = await receiveAction('ann', call, at.receiver)
  assert.ok(typeof answer === 'object', String(answer))
  assert.deepEqual([given, answer.key, answer.digest, answer.target], ['k1', 'k1', digest, '["A","local","box-a","3"]'])
})

test('a payload that the operation does not know is invalid, and an unclear answer of the owner is unknown', async () => {
  const at = machine()
  for (const payload of ['no json', '{}']) assert.equal(await receiveAction('ann', signed({ payload }), at.receiver), 'invalid')
  assert.deepEqual([at.world.did, at.world.paused], [['parse', 'parse'], 0])
  for (const answer of [null, undefined, {}, { receipt: 'r1' }, { receipt: 'r1', applied: null }, { receipt: '', applied: 'g5' }, 'paused']) {
    at.pause.apply = async () => answer as never
    assert.equal(await receiveAction('ann', signed(), at.receiver), 'unknown')
  }
  at.pause.apply = () => { throw Error('private path') }
  assert.equal(await receiveAction('ann', signed(), at.receiver), 'unknown')
  at.pause.apply = async () => { throw Error('private path') }
  assert.equal(await receiveAction('ann', signed(), at.receiver), 'unknown')
  at.pause.apply = async () => 'conflict'
  assert.equal(await receiveAction('ann', signed(), at.receiver), 'conflict')
})
