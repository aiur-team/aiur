// node --test components/group-tickets/examples/interrupted-work.test.mts
// Runner admission, its progress journal and recovery, the promise and the delivery decision are real, and so are the three SQLite files.
// The worker and its owner, the stop, the claim, the ticket, the grants, the clock and the endpoint are simulated. No worker runs and nothing is sent.
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { reserveAttempt } from '../../group-runner/src/attempt.ts'
import { progressPort } from '../../group-runner/src/progress.ts'
import { recoverAttempt, type Receipt, type Recovery } from '../../group-runner/src/recovery.ts'
import { sessionStore } from '../../group-runner/src/store.ts'
import { deliver, type DeliveryState, type Direction, type Observation } from '../../message-delivery/receipts.ts'
import { recoverPromise, type PromiseJournal } from '../src/promises.ts'
import { readInterrupted, type Journal, type Original, type Source } from './interrupted-work.mts'

const ticket = { scope: 'game', ref: 'T', generation: '1' }, payload = { inputHash: 'input', revision: 'H1', deadlineMs: 50, limitRef: 'limit' }
const estimates = { p1: 60, p2: 50 }, readByMs = 30, untilMs = 40
type Answer = Awaited<ReturnType<Recovery['lookup']>>
type Options = { actor?: string, original?: Partial<Original>, seen?: Original['seen'], nowMs?: number, edit?: (journal: Journal) => void, owner?: Partial<Receipt> | 'lost'
  grant?: Partial<NonNullable<ReturnType<Source['grant']>>> | null, evidence?: readonly Observation[], recovery?: Partial<Recovery> } & Partial<Pick<Source, 'receipt'>>

/** One attempt under claim 4 that two outcomes wait for. It saves the named checkpoints and stops. The last one is reported twice. `turns` is what Runner sent. */
function interrupted(t: TestContext, saved: (keyof typeof estimates)[] = ['p1', 'p2'], turns = 1) {
  const dir = mkdtempSync(join(tmpdir(), 'interrupted-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const open = (name: string, readOnly = false) => new DatabaseSync(join(dir, name + '.db'), { readOnly })
  const intent = { key: 'T/paint', intentDigest: 'paint', coordinated: { work: 'T', generation: '4', child: 'paint' } }
  using runner = open('runner')
  const reserved = reserveAttempt(intent, runner)
  assert.ok(typeof reserved === 'object')
  const { attempt } = reserved, binding = { attempt, generation: '4', route: 'local', account: 'A', model: 'M', role: 'writer' }
  reserveAttempt(intent, runner, { attempt, payload, grant: { ...intent.coordinated, attempt, owned: true, host: true, spend: true, holdsClear: true } })
  const sessions = sessionStore(runner, 'create')
  sessions.transact(attempt, () => ({ result: undefined, save: { binding, session: 'S', handle: 'H', turns, turnOpen: turns > 1, delivered: [] } }))
  const port = progressPort(sessions, binding, 'H', () => 5, () => undefined)
  for (const key of [...saved, ...saved.slice(-1)]) assert.equal(port.milestone({ attempt, key, percent: estimates[key], step: 'paint' }), true)
  const events = sessions.transact(attempt, state => ({ result: state?.progress ?? [] }))
  assert.deepEqual(events.map(({ cursor, percent }) => [cursor, percent]), saved.map((key, i) => [i + 1, estimates[key]]))

  const audience = { recipient: 'creator', destination: 'D1' }
  const link = { ...ticket, version: 1, workKey: 'paint', attempt, claimGeneration: '4', ...audience, status: 'active' as const }
  const journal: Journal = { ...ticket, revision: 'r1', atMs: 10, attempt, publishedHead: null, holds: {}, notifications: new Map(), receipts: new Map(),
    promises: [{ ...link, outcome: 'O1' }, { ...link, outcome: 'O2' }],
    report: { ...ticket, revision: 'r1', attempt, claimGeneration: '4', stop: 'interrupted', branch: null },
    evidence: { complete: true, closed: false, confirmedLaunch: true, owner: 'self', attempt: 'stopped', ready: true, automatic: true, granted: true,
      competingOffer: false, labels: [], steps: [{ id: 'paint', prerequisiteCoverage: 'complete', prerequisites: [] }], children: [], prs: [], proof: null } }
  const direction = (messageId: string): Direction => ({ source: 'tickets', channel: 'inbox', messageId, digest: 'notice', recipient: 'creator',
    account: 'A', session: 'inbox', targetAttempt: 'listener', route: 'local', addressed: true, fromAgent: true })
  using records = open('ticket'), deliveries = open('delivery')
  for (const db of [records, deliveries]) db.exec('CREATE TABLE saved (id TEXT PRIMARY KEY, value BLOB)')
  records.prepare('INSERT INTO saved VALUES (?, ?)').run('T', serialize(journal))
  const find = (db: DatabaseSync, id: string) => {
    const row = db.prepare('SELECT value FROM saved WHERE id=?').get(id)
    return row && deserialize(row.value as Uint8Array)
  }
  const granted = (request: Parameters<Source['grant']>[0], revision = 'r1') => ({ ...request, ...audience, revision, expiresAtMs: untilMs, notify: true })

  const sent: string[] = []
  /** An earlier host queued the one notice of this interruption, and then lost the reply. */
  function notify() {
    const request = { ...ticket, outcome: 'O1', version: 1, workKey: 'paint', attempt, actor: 'first' }
    const earlier = recoverPromise(request, { ...journal, report: { ...journal.report!, progress: null } }, granted(request))
    assert.ok(earlier.status === 'interrupted' && earlier.notice)
    const key = direction(earlier.notice.messageId)
    using db = open('delivery')
    assert.equal(deliver({ ...key, operation: 'dispatch', settingsRevision: 1 }, { transact(_, origin, decide) {
      const step = decide({ lookup: 'first', origin, current: origin, nowMs: 11, readByMs, readUntilMs: untilMs, sendUntilMs: untilMs, hold: false, target: 'active',
        observations: [], event: null, settings: { channel: key.channel, listener: key.recipient, revision: 1, mode: 'sync', locked: true },
        adapter: { verified: true, queue: true, wake: false, steer: false, ping: false } })
      db.prepare('INSERT INTO saved VALUES (?, ?)').run(key.messageId, serialize(step.save))
      sent.push(key.messageId)
      throw Error('reply lost')
    } }), 'unavailable')
    return key
  }

  const answer: Answer = { binding, generation: '4', ...payload, session: 'S', turn: 1, disposition: 'Terminal', stopped: true, events: 'session' }
  const bytes = () => readdirSync(dir).sort().map(name => [name, readFileSync(join(dir, name), 'hex')])
  /** A new host opens the three files for reading only. Nothing may change in them, and nothing may be sent. */
  async function show({ actor = 'first', original, seen, nowMs = 12, edit, owner, grant = {}, evidence = [], recovery, receipt }: Options = {}) {
    const before = [bytes(), [...sent]]
    using runs = open('runner', true), tickets = open('ticket', true), messages = open('delivery', true)
    const host: Recovery = { reservations: runs, sessions: sessionStore(runs, 'observe'), access: () => 'result',
      async lookup() { return owner === 'lost' ? undefined : { ...answer, ...owner } as Answer },
      async cancel() { assert.fail('a reader cancelled the worker') }, ...recovery }
    const rows = await readInterrupted({ key: intent.key, attempt, seen, ...original }, { actor, recovery: host,
      journal() {
        const current: Journal = { ...find(tickets, 'T'), atMs: nowMs }
        edit?.(current)
        return current
      },
      grant: request => grant && { ...granted(request), ...grant },
      receipt: receipt ?? (({ messageId }) => {
        const saved: DeliveryState['saved'] = find(messages, messageId), origin = direction(messageId)
        return { direction: origin, snapshot: { lookup: saved ? 'existing' : 'first', saved, origin, nowMs, readUntilMs: untilMs, observations: evidence } }
      }) })
    assert.deepEqual([bytes(), sent], before)
    return rows
  }
  /** Control: an adapter that takes no events for no progress. */
  async function careless(after: number, owner: Partial<Receipt>) {
    using runs = open('runner', true)
    const found = await recoverAttempt(intent.key, after, { reservations: runs, sessions: sessionStore(runs, 'observe'), access: () => 'result',
      async lookup() { return { ...answer, ...owner } as Answer }, async cancel() {} })
    assert.ok(found !== 'uncertain')
    const request = { ...ticket, outcome: 'O1', version: 1, workKey: 'paint', attempt, actor: 'first' }
    const full: PromiseJournal = { ...journal, report: { ...journal.report!, progress: found.events.at(-1)?.eventId ?? null } }
    return { found, result: recoverPromise(request, full, granted(request)) }
  }
  return { show, careless, notify, direction, events, sent, attempt }
}
type Rows = Awaited<ReturnType<ReturnType<typeof interrupted>['show']>>

/** The promise, what is left of it, the checkpoint and the notice. */
const brief = ([row]: Rows) => [row.promise.status, 'reason' in row.promise ? row.promise.reason : undefined, row.promise.work, row.checkpoint.state, row.notice]
const facts = ([{ attempt, stop, claim }]: Rows) => [attempt.disposition, stop, claim]
const p1 = { cursor: 1, eventId: 'milestone/p1' }, held = ['unresolved', 'coverage', 'unknown', 'unknown', 'not read']

test('an expired cursor leaves the checkpoint unknown, and never turns the promise into queued work without progress', async t => {
  const { show, careless, events } = interrupted(t)
  const trimmed = { events: events.slice(1), window: { from: 2, through: 2 } }
  // The control has one checkpoint saved, and still says that the worker left nothing.
  const { found, result } = await careless(1, trimmed)
  assert.deepEqual([found.events, found.gap, result.status, 'work' in result && result.work], [[], 'expired', 'interrupted', 'queued'])

  const rows = await show({ seen: p1, owner: trimmed })
  assert.deepEqual(brief(rows), held)
  assert.deepEqual(rows[0].checkpoint, { state: 'unknown', gap: 'expired', seen: p1 })
  // The stop and the claim are known all the same.
  assert.deepEqual(facts(rows), ['Terminal', 'interrupted', 'original'])
  // A branch that is known stays visible beside it.
  assert.deepEqual(brief(await show({ seen: p1, owner: trimmed, edit: ({ report }) => { report!.branch = 'feature' } })), ['unresolved', 'coverage', 'branch', 'unknown', 'not read'])
})

test('two readers see both outcomes at the latest checkpoint in cursor order, also if it is a lower estimate or a repeat', async t => {
  const { show, attempt, events } = interrupted(t), [, p2] = events
  const rows = await show()
  assert.deepEqual(rows.map(({ outcome, workKey }) => [outcome, workKey]), [['O1', 'paint'], ['O2', 'paint']])
  for (const row of rows) {
    assert.deepEqual(row.checkpoint, { state: 'current', ...p2 })
    assert.deepEqual([row.promise.attempt, row.promise.progress, row.checkpoint.state === 'current' && row.checkpoint.percent], [attempt, 'milestone/p2', 50])
    assert.doesNotMatch(JSON.stringify(row), /D1|messageId/)
  }
  assert.deepEqual(brief(rows), ['interrupted', undefined, 'progress', 'current', 'absent'])
  assert.deepEqual(facts(rows), ['Terminal', 'interrupted', 'original'])
  // The second reader has an old checkpoint saved, the third one the latest.
  assert.deepEqual(await show({ actor: 'second', seen: p1 }), rows)
  const seen = { cursor: 2, eventId: 'milestone/p2' }
  assert.deepEqual((await show({ actor: 'third', seen })).map(row => row.checkpoint), [{ state: 'current', ...seen }, { state: 'current', ...seen }])
})

test('only a complete read up to the known end shows that the worker saved nothing', async t => {
  const empty = interrupted(t, []), full = interrupted(t), { events } = full
  assert.deepEqual(brief(await empty.show()), ['interrupted', undefined, 'queued', 'none', 'absent'])
  assert.deepEqual(brief(await empty.show({ owner: { events: [], window: { from: 0, through: 0 } } })), ['interrupted', undefined, 'queued', 'none', 'absent'])
  // The worker saved no checkpoint, but it did answer. The promise cannot know that, so the attempt says it.
  for (const answer of [{ exit: 0, outcome: 'answer', answerRef: 'ans' }, { answerRef: 'ans' }, { outcome: 'tool-limit' }] as const) {
    const [{ attempt, promise, checkpoint }] = await empty.show({ owner: answer })
    const { exit: _, ...shown } = { exit: 0, ...answer }
    assert.deepEqual([attempt, promise.work, checkpoint.state], [{ disposition: 'Terminal', ...shown }, 'queued', 'none'])
  }
  const unknown: [string, Options][] = [
    ['no known window', { owner: { events: [] } }], ['events without a window', { owner: { events } }],
    ['a missing last event', { owner: { events: events.slice(0, 1), window: { from: 0, through: 2 } } }], ['no events up to the end', { owner: { events: [], window: { from: 0, through: 2 } } }],
    ['a cursor after the end', { seen: { cursor: 3, eventId: 'milestone/p3' } }], ['a status without the journal', { recovery: { access: () => 'status' } }],
  ]
  for (const [name, options] of unknown) assert.deepEqual(brief(await full.show(options)), held, name)
  // The right to read the journal ends during the read.
  let asked = 0
  assert.deepEqual(brief(await full.show({ recovery: { access: () => ++asked > 2 ? 'status' : 'result' } })), held)
  const retained = { events: events.slice(1), window: { from: 1, through: 2 } }
  assert.deepEqual(brief(await full.show({ seen: p1, owner: retained })), ['interrupted', undefined, 'progress', 'current', 'absent'])
})

test('an unproven stop, another generation and an unclear claim each stay visible by themselves', async t => {
  const { show } = interrupted(t)
  const rows: [string, Options, unknown[], string, string][] = [
    // The cause was reported, but Runner does not know that the worker ended.
    ['a lost answer', { owner: 'lost' }, ['uncertain', 'unknown', 'original'], 'attempt', 'unknown'],
    ['a worker that still runs', { owner: { disposition: 'Started', stopped: undefined } }, ['Started', 'unknown', 'original'], 'attempt', 'current'],
    ['a stop without a cause', { edit: ({ report }) => { report!.stop = null } }, ['Terminal', 'unknown', 'original'], 'attempt', 'current'],
    ['a missing report', { edit: journal => { journal.report = null } }, ['Terminal', 'unknown', 'unknown'], 'attempt', 'current'],
    ['an old report', { edit: ({ report }) => { report!.revision = 'r0' } }, ['Terminal', 'unknown', 'unknown'], 'stale', 'current'],
    ['an answer of another generation', { owner: { generation: '5' } }, ['uncertain', 'unknown', 'original'], 'attempt', 'unknown'],
    // Runner has generation 4, and the promise belongs to claim 5.
    ['a promise of a later claim', { edit: ({ promises, report }) => { for (const row of promises) Object.assign(row, { claimGeneration: '5' }); report!.claimGeneration = '5' } },
      ['uncertain', 'unknown', 'original'], 'attempt', 'unknown'],
    ['a later claim', { edit: ({ report }) => { report!.claimGeneration = '5' } }, ['Terminal', 'interrupted', 'unknown'], 'claim', 'current'],
    ['an unknown holder', { edit: ({ evidence }) => { evidence.owner = 'unknown' } }, ['Terminal', 'interrupted', 'unknown'], 'claim', 'current'],
    ['another holder', { edit: ({ evidence }) => { evidence.owner = 'other' } }, ['Terminal', 'interrupted', 'other'], 'claim', 'current'],
    ['a second offer', { edit: ({ evidence }) => { evidence.competingOffer = true } }, ['Terminal', 'interrupted', 'unknown'], 'claim', 'current'],
    ['a free ticket with a claim', { edit: ({ evidence }) => { evidence.owner = 'free' } }, ['Terminal', 'interrupted', 'unknown'], 'claim', 'current'],
    // The promise names one gap. The claim beside it is unknown too.
    ['no stop and no holder', { owner: 'lost', edit: ({ evidence }) => { evidence.owner = 'unknown' } }, ['uncertain', 'unknown', 'unknown'], 'attempt', 'unknown'],
  ]
  for (const [name, options, expected, reason, checkpoint] of rows) {
    const shown = await show(options)
    assert.equal(shown.length, 2, name)
    assert.deepEqual([facts(shown), brief(shown).slice(0, 2), shown[0].checkpoint.state, shown[0].notice], [expected, ['unresolved', reason], checkpoint, 'not read'], name)
  }
  // The ticket went on with attempt B, and Runner's record is about the first one.
  const next = (journal: Journal) => {
    journal.attempt = journal.report!.attempt = 'B'
    journal.promises = journal.promises.map(row => ({ ...row, attempt: 'B' }))
  }
  for (const original of [{}, { attempt: 'B' }]) assert.deepEqual(facts(await show({ edit: next, original })), ['uncertain', 'unknown', 'original'])
  const free = await show({ edit: ({ evidence, report }) => { evidence.owner = 'free'; report!.claimGeneration = null } })
  assert.deepEqual([facts(free), brief(free)[0]], [['Terminal', 'interrupted', 'free'], 'interrupted'])
  const spent = await show({ edit: ({ report }) => { report!.stop = 'spending' } })
  assert.deepEqual([facts(spent)[1], spent[0].promise.held], ['spending', true])
  // Runner sent a second turn, and the worker's owner knows only the first one.
  const [late] = await interrupted(t, ['p1'], 2).show()
  assert.deepEqual([late.attempt, late.stop], [{ disposition: 'Terminal', unconfirmedTurn: 2 }, 'interrupted'])
  // The claim ends while Runner waits for its answer. Only the state after that wait counts.
  let ended = false
  const moved = await show({ recovery: { refusal: undefined, access: () => { queueMicrotask(() => { ended = true }); return 'result' } },
    edit: ({ evidence }) => { if (ended) evidence.owner = 'other' } })
  assert.equal(moved[0].claim, 'other')
})

test('one notice with a lost reply stays unknown until its own receipt arrives, and is never sent again', async t => {
  const { show, notify, sent } = interrupted(t), key = notify()
  const notices = async (options?: Options) => (await show(options)).map(row => row.notice)
  const both = (notice: unknown) => [notice, notice], unknown = { receipt: 'unknown', missed: false }
  assert.deepEqual(await notices(), both(unknown))
  assert.deepEqual(await notices({ actor: 'second' }), both(unknown))
  for (const change of [{ messageId: 'other' }, { session: 'other' }, { targetAttempt: 'other' }, { digest: 'other' }])
    assert.deepEqual(await notices({ evidence: [{ key: { ...key, ...change }, kind: 'delivered', atMs: 12 }] }), both(unknown), JSON.stringify(change))
  assert.deepEqual(await notices({ nowMs: readByMs }), both({ receipt: 'unknown', missed: true }))
  assert.deepEqual(await notices({ evidence: [{ key, kind: 'delivered', atMs: 12 }] }), both({ receipt: 'delivered', missed: false }))
  // A receipt settles the notice only. The promise stays open.
  assert.equal((await show({ evidence: [{ key, kind: 'delivered', atMs: 12 }] }))[0].promise.status, 'interrupted')

  const elsewhere = (change: Partial<Direction>, observations: Observation[] = []): Source['receipt'] => () => {
    const origin = { ...key, ...change }
    return { direction: origin, snapshot: { lookup: 'first', origin, nowMs: 12, readUntilMs: untilMs, observations } }
  }
  assert.deepEqual(await notices({ receipt: elsewhere({}) }), both('absent'))
  // The record is gone, but the notice did arrive.
  assert.deepEqual(await notices({ receipt: elsewhere({}, [{ key, kind: 'delivered', atMs: 12 }]) }), both('unavailable'))
  for (const receipt of [elsewhere({ messageId: 'other' }), elsewhere({ recipient: 'other' }), () => { throw Error('closed') }])
    assert.deepEqual(await notices({ receipt }), both('unavailable'))
  // Without the right to notify, nothing is read. That is no statement about the notice.
  assert.deepEqual(await notices({ grant: { notify: false } }), both('not read'))
  assert.equal(sent.length, 1)
})

test('a reader without a current grant gets no row', async t => {
  const { show } = interrupted(t)
  for (const grant of [null, { revision: 'r0' }, { actor: 'second' }, { expiresAtMs: 12 }, { destination: 'D2' }]) assert.deepEqual(await show({ grant }), [])
  // One outcome was withdrawn. The other one stays.
  const rows = await show({ edit: journal => { journal.promises = journal.promises.map((row, i) => i ? row : { ...row, status: 'withdrawn' as never }) } })
  assert.deepEqual(rows.map(row => row.outcome), ['O2'])
})
