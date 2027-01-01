// node --test components/message-delivery/examples/repair-readback.test.mts
// Runner admission and recovery, delivery, receipts and both SQLite files are real.
// The endpoint and the order of its replies, the worker's owner and its stop, the grants, the clock and the lost caller
// are simulated.
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { setImmediate as settled } from 'node:timers/promises'
import { reserveAttempt } from '../../group-runner/src/attempt.ts'
import { recoverAttempt, type Receipt, type Recovery } from '../../group-runner/src/recovery.ts'
import { sessionStore } from '../../group-runner/src/store.ts'
import { deliver, readReceipt, type DeliveryState, type Direction, type Observation } from '../receipts.ts'
import { readRepairs, type Repair, type Source } from './repair-readback.mts'

const payload = { inputHash: 'input', revision: 'H1', deadlineMs: 50, limitRef: 'limit-1' }
const readByMs = 10, readUntilMs = 20
const unknown = { receipt: 'unknown', missed: false }, missed = { receipt: 'unknown', missed: true }
const consumed = { receipt: 'consumed', missed: false }
type Rows = Awaited<ReturnType<typeof readRepairs>>
type Options = { nowMs?: number, evidence?: readonly Observation[], repairs?: readonly Repair[], report?: Receipt,
  lookup?: (attempt: string) => Promise<Receipt | undefined>, adapt?: (recovery: Recovery) => Recovery } & Partial<Source>

// The writer reads F1 and ends. The caller is lost after it saved the wake for F2, before or after the send.
function interrupted(t: TestContext, lost: 'wake' | 'reply' = 'wake') {
  const dir = mkdtempSync(join(tmpdir(), 'repair-')), path = (name: string) => join(dir, name)
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const effects: string[] = []
  using runner = new DatabaseSync(path('runner.db')), deliveries = new DatabaseSync(path('delivery.db'))
  const sessions = sessionStore(runner, 'create')
  function book(key: string, session: string, started = true) {
    const intent = { key, intentDigest: 'repair' }, reserved = reserveAttempt(intent, runner)
    assert.ok(typeof reserved === 'object')
    const { attempt } = reserved, binding = { attempt, route: 'local', account: 'A', model: 'M', role: 'writer' }
    assert.deepEqual(reserveAttempt(intent, runner, { attempt, payload }), { attempt, admitted: true })
    if (started) sessions.transact(attempt, () => ({ result: undefined,
      save: { binding, session, turns: 1, turnOpen: false, delivered: [] } }))
    const owner: Receipt = { binding, ...payload, session, turn: 1, disposition: 'Terminal', exit: 0, events: [] }
    const repair = (finding: string): Repair => ({ finding, writerKey: key, direction: {
      source: 'repo-7', channel: 'review', messageId: JSON.stringify([key, finding]), digest: 'notice-' + finding,
      recipient: 'writer', account: 'A', session, targetAttempt: attempt, route: 'local', addressed: true, fromAgent: true,
    } })
    return { attempt, owner, repair }
  }
  const { owner, repair } = book('writer/42', 'S'), other = book('writer/43', 'S3'), never = book('writer/44', 'S4', false)
  effects.push('booked')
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
    const { nowMs = readByMs, evidence = received, repairs = [first, second], report, lookup = async () => report,
      adapt = (row: Recovery) => row, ...change } = { report: owner, ...options }
    using runs = new DatabaseSync(path('runner.db'), { readOnly: true })
    using messages = new DatabaseSync(path('delivery.db'), { readOnly: true })
    const rows = await readRepairs({ recoverAttempt, readReceipt }, repairs, {
      recovery: adapt({
        reservations: runs, sessions: sessionStore(runs, 'observe'), access: () => 'result',
        async lookup({ attempt }, _, access) {
          assert.equal(access, 'status')
          return lookup(attempt)
        },
        async cancel() { effects.push('cancelled') },
      }),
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
  return { show, first, second, received, effects, owner, other, never }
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

test('one stop between two delayed replies shows one state for both findings, in either order', async t => {
  const { show, first, second, owner } = interrupted(t), { exit, ...running } = owner
  const names = new Map([first, second].map(({ finding, direction }) => [direction.messageId, finding]))
  /** Hold both replies. Let one go, stop the writer, then let the other go. */
  async function race(early: Repair, late: Repair, display: (options: Options) => Promise<Rows>) {
    const gates = new Map([first, second].map(({ finding }) => [finding, Promise.withResolvers<void>()])), steps: string[] = []
    let report: Receipt = { ...running, disposition: 'Started' }
    const rows = display({
      async endpoint({ messageId }) {
        const finding = names.get(messageId)!
        await gates.get(finding)!.promise
        steps.push('reply ' + finding)
        return [read(first, 'turn-F1-r1', 3)]
      },
      async lookup() { steps.push('writer ' + report.disposition); return report },
    })
    // Everything that one reply allows has run before the next step.
    gates.get(early.finding)!.resolve()
    await settled()
    report = owner
    gates.get(late.finding)!.resolve()
    return { rows: (await rows).map(({ finding, delivery, writer }) => [finding, delivery, writer]), steps }
  }
  for (const [early, late] of [[first, second], [second, first]]) {
    assert.deepEqual(await race(early, late, show), {
      rows: [['F1-r1', consumed, 'Terminal'], ['F2-r1', missed, 'Terminal']],
      steps: ['reply ' + early.finding, 'reply ' + late.finding, 'writer Terminal'],
    })
    // The control recovers the writer for each finding. The same attempt then has two states, and the order decides which.
    const each = async (options: Options) => (await Promise.all([first, second].map(row => show({ ...options, repairs: [row] })))).flat()
    const { rows } = await race(early, late, each)
    assert.deepEqual(rows.map(([finding, , writer]) => [finding, writer]),
      [['F1-r1', early === first ? 'Started' : 'Terminal'], ['F2-r1', early === second ? 'Started' : 'Terminal']])
  }
})

test('each writer is asked once, after the replies and before the saved records, and again for the next display', async t => {
  const { show, first, second, owner, other } = interrupted(t), { exit, ...running } = owner
  const third = other.repair('F3-r1'), moved = { ...second, direction: { ...second.direction, targetAttempt: other.attempt } }
  const repairs = [first, third, second, moved], ended = new Map([owner, other.owner].map(row => [row.binding.attempt, row]))
  const steps: string[] = [], writers = (rows: Rows) => rows.map(({ finding, writer }) => [finding, writer])
  const saved = (origin: Direction) => { steps.push('saved'); return { lookup: 'first' as const, origin, nowMs: readByMs, readUntilMs } }
  const endpoint = async () => { steps.push('reply'); return [] }
  const ask = (answer: (attempt: string) => Receipt | undefined) => async (attempt: string) => {
    steps.push(attempt === other.attempt ? 'writer 43' : 'writer 42')
    return answer(attempt)
  }
  const order = [...repairs.map(() => 'reply'), 'writer 42', 'writer 43', ...repairs.map(() => 'saved')]
  // Row four names the writer of ticket 42 with the attempt of ticket 43. Neither status is its own.
  const busy = ask(id => id === other.attempt ? ended.get(id) : { ...running, disposition: 'Started' })
  const now = await show({ repairs, endpoint, saved, lookup: busy })
  assert.deepEqual(writers(now), [['F1-r1', 'Started'], ['F3-r1', 'Terminal'], ['F2-r1', 'Started'], ['F2-r1', 'uncertain']])
  assert.deepEqual(steps.splice(0), order)
  const later = await show({ repairs, endpoint, saved, lookup: ask(id => ended.get(id)) })
  assert.deepEqual(writers(later), [['F1-r1', 'Terminal'], ['F3-r1', 'Terminal'], ['F2-r1', 'Terminal'], ['F2-r1', 'uncertain']])
  assert.deepEqual(steps, order)

  // A lost answer about one writer hides neither the other one nor any delivery.
  const lost = await show({ repairs: [first, third, second], async lookup(id) {
    if (id === owner.binding.attempt) throw Error('lost')
    return ended.get(id)
  } })
  assert.deepEqual(lost.map(({ delivery, writer }) => [delivery, writer]), [[consumed, 'uncertain'], ['absent', 'Terminal'], [missed, 'uncertain']])
})

test('a reader that is a class works as an object does, with its refusal, and only for the status', async t => {
  const { show, first, never } = interrupted(t), third = never.repair('F4-r1'), grants: unknown[] = []
  class Host implements Recovery {
    #inner: Recovery
    constructor(inner: Recovery) { this.#inner = inner }
    get reservations() { return this.#inner.reservations }
    get sessions() { return this.#inner.sessions }
    access(...args: Parameters<Recovery['access']>) { return this.#inner.access(...args) }
    lookup(...args: Parameters<Recovery['lookup']>) { grants.push(args[2]); return this.#inner.lookup(...args) }
    async refusal(attempt: string) {
      assert(this.#inner && attempt === never.attempt)
      return { attempt, intentDigest: 'repair', ...payload, disposition: 'ProvenNonStart' as const, nonStart: 'denied' as const,
        requestRef: 'request-1', fenced: 'attempt' as const }
    }
    cancel(attempt: string) { return this.#inner.cancel(attempt) }
  }
  const writers = async (options: Options) => (await show({ repairs: [first, third], ...options })).map(row => row.writer)
  assert.deepEqual(await writers({ adapt: inner => new Host(inner) }), ['Terminal', 'ProvenNonStart'])
  assert.deepEqual(grants, ['status'])
  // A missing refusal reader or grant proves nothing about a worker.
  assert.deepEqual(await writers({}), ['Terminal', 'uncertain'])
  assert.deepEqual(await writers({ adapt: inner => ({ ...inner, access: () => undefined }) }), ['uncertain', 'uncertain'])
  // If the host opens another store during the lookup, its answer no longer fits what was read before.
  using empty = new DatabaseSync(':memory:')
  for (const change of [{ sessions: sessionStore(empty, 'create') }, { reservations: empty }]) {
    const adapt = (inner: Recovery) => {
      const host: Recovery = { ...inner, lookup(...args) { Object.assign(host, change); return inner.lookup(...args) } }
      return host
    }
    assert.deepEqual(await writers({ adapt, repairs: [first] }), ['uncertain'])
  }
})
