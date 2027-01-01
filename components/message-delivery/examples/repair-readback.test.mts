// node --test components/message-delivery/examples/repair-readback.test.mts
// Runner admission and recovery, delivery, receipts and both SQLite files are real.
// The endpoint, the worker's owner, the grants, the clock and the lost caller are simulated.
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { reserveAttempt } from '../../group-runner/src/attempt.ts'
import { recoverAttempt, type Receipt } from '../../group-runner/src/recovery.ts'
import { sessionStore } from '../../group-runner/src/store.ts'
import { deliver, readReceipt, type DeliveryState, type Direction, type Observation } from '../receipts.ts'
import { readRepairs, type Repair, type Source } from './repair-readback.mts'

const payload = { inputHash: 'input', revision: 'H1', deadlineMs: 50, limitRef: 'limit-1' }
const readByMs = 10, readUntilMs = 20
const unknown = { receipt: 'unknown', missed: false }, missed = { receipt: 'unknown', missed: true }
const consumed = { receipt: 'consumed', missed: false }
type Rows = Awaited<ReturnType<typeof readRepairs>>
type Options = { nowMs?: number, evidence?: readonly Observation[], repairs?: readonly Repair[], report?: Receipt } & Partial<Source>

// The writer reads F1 and ends. The caller is lost after it saved the wake for F2, before or after the send.
function interrupted(t: TestContext, lost: 'wake' | 'reply' = 'wake') {
  const dir = mkdtempSync(join(tmpdir(), 'repair-')), path = (name: string) => join(dir, name)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const intent = { key: 'writer/42', intentDigest: 'repair' }, effects: string[] = []
  using runner = new DatabaseSync(path('runner.db')), deliveries = new DatabaseSync(path('delivery.db'))
  const reserved = reserveAttempt(intent, runner)
  assert.ok(typeof reserved === 'object')
  const { attempt } = reserved
  assert.deepEqual(reserveAttempt(intent, runner, { attempt, payload }), { attempt, admitted: true })
  effects.push('booked')
  const binding = { attempt, route: 'local', account: 'A', model: 'M', role: 'writer' }
  sessionStore(runner, 'create').transact(attempt, () => ({ result: undefined,
    save: { binding, session: 'S', turns: 1, turnOpen: false, delivered: [] } }))
  const owner: Receipt = { binding, ...payload, session: 'S', turn: 1, disposition: 'Terminal', exit: 0, events: [] }

  const repair = (finding: string): Repair => ({ finding, writerKey: intent.key, direction: {
    source: 'repo-7', channel: 'review', messageId: JSON.stringify(['repair/42', finding]), digest: 'notice-' + finding,
    recipient: 'writer', account: 'A', session: 'S', targetAttempt: attempt, route: 'local', addressed: true, fromAgent: true,
  } })
  const first = repair('F1-r1'), second = repair('F2-r1')
  const received: Observation[] = []
  deliveries.exec('CREATE TABLE deliveries (message TEXT PRIMARY KEY, record TEXT NOT NULL) STRICT')
  const submit = ({ finding, direction }: Repair, nowMs: number, operation: 'dispatch' | 'reconcile', lose?: typeof lost) =>
    deliver({ ...direction, operation, settingsRevision: 1 }, { transact(_, key, decide) {
      const saved = find(deliveries, key)
      const step = decide({
        lookup: saved ? 'existing' : 'first', saved, origin: key, current: key, nowMs, readByMs, readUntilMs, sendUntilMs: readUntilMs,
        hold: false, target: 'idle', observations: received, event: { attention: 'immediate', revision: 1 },
        settings: { channel: key.channel, listener: key.recipient, revision: 1, mode: 'sync', locked: true },
        adapter: { verified: true, ping: true, queue: true, wake: true, steer: false },
      })
      if (step.save) deliveries.prepare('REPLACE INTO deliveries VALUES (?, ?)').run(key.messageId, JSON.stringify(step.save))
      if (step.dispatch && lose !== 'wake') {
        effects.push('sent ' + finding)
        received.push({ key, kind: 'consumed', turn: 'turn-' + finding, atMs: nowMs + 1 })
      }
      if (lose) throw Error('caller lost')
      return step.result
    } })
  submit(first, 2, 'dispatch')
  submit(first, 4, 'reconcile')
  assert.equal(submit(second, 5, 'dispatch', lost), 'unavailable')

  const bytes = () => readdirSync(dir).sort().map(name => [name, readFileSync(path(name), 'hex')])
  const before = { bytes: bytes(), effects: [...effects] }
  /** Reopen both files for one read. Nothing may change on disk or outside it. */
  async function show(options: Options = {}): Promise<Rows> {
    const { nowMs = readByMs, evidence = received, repairs = [first, second], report, ...change } = { report: owner, ...options }
    using runs = new DatabaseSync(path('runner.db'), { readOnly: true })
    using messages = new DatabaseSync(path('delivery.db'), { readOnly: true })
    const rows = await readRepairs({ recoverAttempt, readReceipt }, repairs, {
      recovery: {
        reservations: runs, sessions: sessionStore(runs, 'observe'), access: () => 'result',
        async lookup(_, __, access) {
          assert.equal(access, 'status')
          return report
        },
        async cancel() { effects.push('cancelled') },
      },
      async endpoint() { return evidence },
      saved(direction) {
        const saved = find(messages, direction)
        return { lookup: saved ? 'existing' : 'first', saved, origin: direction, nowMs, readUntilMs }
      },
      ...change,
    })
    assert.deepEqual({ bytes: bytes(), effects }, before)
    return rows
  }
  return { show, first, second, received, effects, owner }
}

function find(db: DatabaseSync, { messageId }: Direction): DeliveryState['saved'] {
  const row = db.prepare('SELECT record FROM deliveries WHERE message=?').get(messageId)
  return row && JSON.parse(String(row.record))
}

const deliveriesOf = (rows: Rows) => rows.map(row => row.delivery)
const read = ({ direction }: Repair, turn: string, atMs: number): Observation => ({ key: direction, kind: 'consumed', turn, atMs })

test('a lost wake stays unknown and missed beside a consumed first finding and an ended writer', async t => {
  const { show, first, effects } = interrupted(t)
  assert.deepEqual(effects, ['booked', 'sent F1-r1'])
  const attempt = first.direction.targetAttempt
  const expected = (second: typeof unknown) => [['F1-r1', consumed], ['F2-r1', second]].map(([finding, delivery]) => ({
    finding, attempt, destination: { recipient: 'writer', account: 'A', session: 'S', route: 'local' }, delivery, writer: 'Terminal',
  }))
  assert.deepEqual(await show({ nowMs: readByMs - 1 }), expected(unknown))
  const rows = await show({ nowMs: readByMs })
  assert.deepEqual(rows, expected(missed))

  const dropsMissed = rows.map(row => ({ ...row, delivery: typeof row.delivery === 'object' ? row.delivery.receipt : row.delivery }))
  const reusesFirst = rows.map(row => ({ ...row, delivery: rows[0].delivery }))
  for (const broken of [dropsMissed, reusesFirst]) assert.throws(() => assert.deepEqual(broken, expected(missed)), assert.AssertionError)
})

test('only evidence from the exact destination updates the second finding, and the first receipt survives a replay', async t => {
  const { show, first, second, received } = interrupted(t)
  const { direction } = second
  for (const change of [{ session: 'other' }, { account: 'other' }, { route: 'other' }, { recipient: 'other' }, { targetAttempt: 'other' }]) {
    const elsewhere = read({ ...second, direction: { ...direction, ...change } }, 'turn-2', 6)
    assert.deepEqual(deliveriesOf(await show({ evidence: [...received, elsewhere] })), [consumed, missed], JSON.stringify(change))
  }
  assert.deepEqual(deliveriesOf(await show({ evidence: [...received, ...received] })), [consumed, missed])
  assert.deepEqual(deliveriesOf(await show({ evidence: [] })), [consumed, missed])
  // A saved wake for one destination says nothing about another one, and neither does its writer.
  const moved = { ...second, direction: { ...direction, targetAttempt: 'W2', session: 'S2' } }
  const [, row] = await show({ repairs: [first, moved] })
  assert.deepEqual([row.attempt, row.destination.session, row.delivery, row.writer], ['W2', 'S2', 'locked', 'uncertain'])
})

test('a second delivery is confirmed by its own endpoint after only the reply was lost', async t => {
  const { show, received, effects } = interrupted(t, 'reply')
  assert.deepEqual(effects, ['booked', 'sent F1-r1', 'sent F2-r1'])
  assert.deepEqual(deliveriesOf(await show({ evidence: received.slice(0, 1) })), [consumed, missed])
  assert.deepEqual(deliveriesOf(await show()), [consumed, consumed])
})

test('an absent record and missing, conflicting, unavailable and expired evidence stay apart', async t => {
  const { show, first, second, received, owner } = interrupted(t)
  assert.deepEqual(deliveriesOf(await show()), [consumed, missed])
  const conflict = [...received, read(second, 'turn-2', 6), read(second, 'turn-3', 7)]
  assert.deepEqual(deliveriesOf(await show({ evidence: conflict })), [consumed, 'conflict'])
  const lostLookup = await show({ async endpoint({ messageId }) {
    if (messageId === second.direction.messageId) throw Error('lookup lost')
    return received
  } })
  assert.deepEqual(lostLookup.map(row => [row.delivery, row.writer]), [[consumed, 'Terminal'], ['unavailable', 'Terminal']])
  const unsaved = { ...second, direction: { ...second.direction, messageId: 'never saved' } }
  for (const evidence of [received, [...received, read(unsaved, 'turn-2', 6)]]) {
    assert.deepEqual(deliveriesOf(await show({ evidence, repairs: [first, unsaved] })), [consumed, 'absent'])
  }
  assert.deepEqual(deliveriesOf(await show({ nowMs: readUntilMs, repairs: [unsaved] })), ['expired'])
  const unread = (origin: Direction) => ({ lookup: 'unknown' as const, origin, nowMs: readByMs, readUntilMs })
  assert.deepEqual(deliveriesOf(await show({ saved: unread })), ['unavailable', 'unavailable'])
  assert.deepEqual(deliveriesOf(await show({ saved() { throw Error('store lost') } })), ['unavailable', 'unavailable'])
  assert.deepEqual(deliveriesOf(await show({ nowMs: readUntilMs - 1 })), [consumed, missed])
  assert.deepEqual(deliveriesOf(await show({ nowMs: readUntilMs })), ['expired', 'expired'])

  // Losing sight of the writer, or finding it still at work, leaves each delivery as it was.
  const { exit, ...ended } = owner
  for (const [report, writer] of [[undefined, 'uncertain'], [{ ...ended, disposition: 'Started' }, 'Started']] as const) {
    assert.deepEqual((await show({ report })).map(row => [row.delivery, row.writer]), [[consumed, writer], [missed, writer]])
  }
})
