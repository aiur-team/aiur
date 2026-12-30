import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { readExchange } from '@aiur/conversations/history'
import { deliver, readReceipt } from '@aiur/message-delivery/receipts'

// Conversations owns the text and the access. Message Delivery owns the receipt.
// Simulated: the grant, the policy, the clock, both workers and an observer that sees the input of each turn.
const digest = text => createHash('sha256').update(text).digest('hex')
const body = 'Use the blue door. Keep the old handle until Friday.'
const source = { project: 'game', repository: 'studio/game', ticket: 'T7', account: 'one', run: 'run', attempt: 'X', session: 'original' }
const key = {
  source: 'studio/game', channel: 'build', messageId: 'm7', digest: digest(body), recipient: 'worker',
  account: source.account, session: source.session, targetAttempt: source.attempt, route: 'native', addressed: true, fromAgent: true,
}
const sibling = { ...source, attempt: 'Y', session: 'replacement' }

function client(mode) {
  let saved, now = 5, access = true, facts = []
  const sent = [], calls = []
  const store = { transact(_, request, decide) {
    const step = decide({
      lookup: saved ? 'existing' : 'first', saved: structuredClone(saved), origin: key, current: key, nowMs: now, readByMs: 10,
      readUntilMs: access ? 100 : undefined, sendUntilMs: 100, hold: false, event: null, target: 'idle', observations: facts,
      settings: { channel: key.channel, listener: key.recipient, revision: 1, mode, locked: true },
      adapter: { verified: true, ping: true, queue: true, wake: true, steer: true },
    })
    if (step.save) saved = structuredClone(step.save)
    if (step.dispatch) sent.push([step.dispatch, request.messageId])
    return step.result
  } }
  const run = operation => deliver({ ...key, settingsRevision: 1, operation }, store)

  /** The worker calls a read tool. `transfer` is what happens to the reply on its way into the input of the turn. */
  function pull(worker, turn, atMs, transfer = text => text) {
    calls.push(turn)
    const journal = { grant: from => access ? { source: from, revision: 'v1', grant: 'reader' } : undefined,
      load: scope => ({ scope, complete: true, rows: [
        { source: worker, position: 6, role: 'user', excerpt: 'Earlier', recorded: 'm6', visibility: 'visible' },
        { source: worker, position: 7, role: 'user', excerpt: body, recorded: key.messageId, visibility: 'visible' }] }) }
    const page = readExchange({ source: worker, limit: 1 }, journal)
    const input = typeof page === 'object' ? transfer(page.entries.find(row => row.recorded === key.messageId)?.excerpt) : undefined
    // The observer reports only text that stands in the input of this turn, with the identity of that worker.
    if (input !== undefined) facts = [...facts, { kind: 'pulled', turn, atMs, received: digest(input),
      key: { ...key, account: worker.account, session: worker.session, targetAttempt: worker.attempt } }]
  }
  return { run, pull, sent, calls, at(ms) { now = ms }, allow(value) { access = value }, report(...more) { facts = more },
    show: () => readReceipt(key, { lookup: 'existing', saved, origin: key, nowMs: now, readUntilMs: access ? 100 : undefined, observations: [] }) }
}

test('a full read counts once after a ping or a mute, when the text reached the exact turn', () => {
  for (const [mode, sends] of [['async', [['ping', 'm7']]], ['mute', []]]) {
    const { run, pull, sent, calls, at, allow, report, show } = client(mode)
    assert.equal(run('dispatch').receipt, 'held')
    at(6)
    // Each of these is a real tool call on a readable message, or a refused one. None puts the whole text in this turn.
    pull(source, 't0', 6, () => undefined)
    pull(source, 't0', 6, text => text.slice(0, 18))
    pull(sibling, 't9', 6)
    allow(false)
    pull(source, 't0', 6)
    allow(true)
    assert.equal(calls.length, 4)
    assert.equal(run('reconcile').receipt, 'held')
    assert.deepEqual(show(), { receipt: 'held', missed: false })

    pull(source, 't1', 6)
    const read = run('reconcile')
    assert.deepEqual([read.receipt, read.turn, read.missed, read.acceptedTask], ['consumed', 't1', false, undefined])
    // The worker reads it again, the client loses its evidence, and the deadline passes.
    at(12)
    pull(source, 't2', 11)
    assert.deepEqual(run('reconcile'), read)
    report()
    assert.deepEqual(run('dispatch'), read)
    assert.deepEqual(show(), { receipt: 'consumed', missed: false })
    allow(false)
    assert.deepEqual([run('reconcile'), show()], ['locked', 'locked'])
    allow(true)
    report({ kind: 'accepted', key, turn: 't2', task: 'door' })
    assert.equal(run('reconcile').acceptedTask, undefined)
    report({ kind: 'accepted', key, turn: 't1', task: 'door' })
    assert.equal(run('reconcile').acceptedTask, 'door')
    assert.deepEqual(sent, sends)
  }

  // Negative control. A witness that trusts the tool call counts a read that never arrived.
  const { run, pull, at, report } = client('async')
  run('dispatch')
  at(6)
  pull(source, 't0', 6, () => undefined)
  assert.equal(run('reconcile').receipt, 'held')
  report({ kind: 'pulled', key, turn: 't0', atMs: 6, received: key.digest })
  assert.equal(run('reconcile').receipt, 'consumed')
})
