// node --test components/group-tickets/examples/turnaround.test.mts
// The Request that blocks a worker and the SQLite file are real. The workers, the clock, the pickup, the submissions and their answers are simulated.
// No worker runs, and nothing is sent, pushed or merged.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { request, type Project } from '../../request/request-service/open.ts'
import { request as answers } from '../../request/request-service/respond.ts'
import { readTurnaround, type Turnaround, type Work } from './turnaround.mts'

const min = (n: number) => n * 60_000
const inside: Work = { scope: 'game', ref: 'T', generation: '1', attempt: 'A', claimGeneration: '4' }
const outside: Work = { ...inside, ref: 'U', attempt: 'B', claimGeneration: '7' }
type Rows<K extends 'revisions' | 'submissions' | 'results' | 'requests'> = NonNullable<Turnaround[K]>
type Submission = Rows<'submissions'>[number]
type Result = Rows<'results'>[number]
type Blocking = Rows<'requests'>[number]

const submitted = (at: number, head = 'H1', rest: Partial<Submission> = {}): Submission =>
  ({ work: inside, head, blocking: true, savedMs: min(at), receivedMs: null, acceptedMs: null, ...rest })
const result = (kind: Result['kind'], at: number, head = 'H1', rest: Partial<Result> = {}): Result => ({ work: inside, head, kind, savedMs: min(at), ...rest })
const revised = (id: string, at: number, estimate: number, reason = 'the schema changed') => ({ work: inside, id, savedMs: min(at), estimateMs: min(estimate), reason })
const asked = (at: number, rest: Partial<Blocking> = {}): Blocking => ({ work: inside, id: 'R/1', blocking: true, createdMs: min(at), closed: false, ...rest })

/** Picked up at minute 0 with an estimate of 30 and a grace of 10. */
const record = (rest: Partial<Turnaround> = {}): Turnaround => ({
  lastMs: 0, pickup: { work: inside, savedMs: 0, estimateMs: min(30), graceMs: min(10) }, revisions: [], submissions: [], results: [], requests: [], ...rest })

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') for (const part of Object.values(Object.freeze(value))) freeze(part)
  return value
}
/** Status, counted minutes and the minute it is due. A frozen record shows that reading changes nothing. */
function at(minute: number, rest: Partial<Turnaround> = {}, work = inside) {
  const shown = readTurnaround(work, freeze(structuredClone(record(rest))), min(minute))
  return shown.status === 'unknown' ? ['unknown', shown.source, shown.reason] : [shown.status, shown.countedMs / min(1), shown.dueMs === null ? null : shown.dueMs / min(1)]
}
/** The minute at which the same record first asks for a check. */
function due(minute: number, rest: Partial<Turnaround>, name?: string) {
  assert.deepEqual([at(minute - 1, rest)[0], at(minute, rest)[0], at(minute, rest)[2]], ['within', 'due', minute], name)
}

const review = { submissions: [submitted(10, 'H1', { receivedMs: min(12), acceptedMs: min(20) })], results: [result('findings', 30)] }

test('two workers with the same estimate get the same answer, and a review of 20 minutes is not their time', () => {
  for (const work of [inside, outside]) {
    const mine = <T,>(rows: T[]) => rows.map(row => ({ ...row, work }))
    const rest = { pickup: { ...record().pickup!, work }, submissions: mine(review.submissions), results: mine(review.results) }
    assert.deepEqual(at(45, rest, work), ['within', 25, 60])
    assert.deepEqual([at(59, rest, work)[0], at(60, rest, work)[0]], ['within', 'due'])
  }
  // Without a submission nothing is taken off.
  due(40, {})
  const shown = readTurnaround(inside, record(review), min(45))
  assert.ok(shown.status !== 'unknown')
  assert.deepEqual(shown.waits, [{ source: 'submission', ref: 'H1', startMs: min(10), endMs: min(30), endedBy: 'findings', receivedMs: min(12), acceptedMs: min(20) }])
})

test('the wait starts when the project saved the submission, and receipt or acceptance move nothing', () => {
  for (const times of [[null, null], [12, 20], [29, null], [null, 29]] as const) {
    const [receivedMs, acceptedMs] = times.map(time => time && min(time))
    assert.deepEqual(at(45, { ...review, submissions: [submitted(10, 'H1', { receivedMs, acceptedMs })] }), ['within', 25, 60], String(times))
  }
  // Nobody answers. Nobody even confirms that it arrived.
  assert.deepEqual(at(500, { submissions: [submitted(10)] }), ['within', 10, null])
  // An approval or a passed check still waits for the landing.
  for (const kind of ['approved', 'passed'] as const) assert.deepEqual(at(500, { submissions: [submitted(10)], results: [result(kind, 20)] }), ['within', 10, null])
  // A submission that the project need not answer first holds nobody up.
  due(40, { submissions: [submitted(10, 'H1', { blocking: false })] })
})

test('every saved answer on that exact head gives the turn back, and the first one counts', () => {
  for (const kind of ['findings', 'failedCheck', 'landed', 'withdrawn', 'replaced'] as const) due(45, { submissions: [submitted(10)], results: [result(kind, 15)] }, kind)
  due(45, { submissions: [submitted(10)], results: [result('findings', 30), result('failedCheck', 15)] })
  // Another head, attempt, claim or ticket generation answers nothing.
  const others = [result('findings', 15, 'H0'), ...[{ attempt: 'B' }, { claimGeneration: '5' }, { generation: '2' }, { ref: 'U' }, { scope: 'other' }]
    .map(other => result('findings', 15, 'H1', { work: { ...inside, ...other } }))]
  for (const other of others) assert.deepEqual(at(100, { submissions: [submitted(10)], results: [other] }), ['within', 10, null])
  for (const other of [{ attempt: 'B' }, { claimGeneration: '5' }, { generation: '2' }]) due(40, { submissions: [submitted(10, 'H1', { work: { ...inside, ...other } })] })
  // The check had already failed when this head was submitted, so the project owed no answer.
  due(40, { submissions: [submitted(10)], results: [result('failedCheck', 8)] })
})

test('the same head keeps its first time, and a newer head starts its own wait', () => {
  due(60, { submissions: [submitted(25), submitted(10)], results: [result('findings', 30)] })
  // The same saved submission twice is one.
  due(60, { ...review, submissions: [submitted(10), submitted(10)] })
  // Sending it again after the findings does not start a new wait.
  due(60, { ...review, submissions: [...review.submissions, submitted(35)] })
  // H1 waits from 10 to 20 and H2 from 20 to 30. Findings on the old head end nothing.
  const two = [submitted(10), submitted(20, 'H2')]
  due(60, { submissions: two, results: [result('findings', 25), result('findings', 30, 'H2')] })
  // A newer head that needs no answer takes the turn back all the same.
  due(50, { submissions: [submitted(10), submitted(20, 'H2', { blocking: false })] })
  // Findings at 15, and then the repaired head from 25 to 35.
  due(55, { submissions: [submitted(10), submitted(25, 'H2')], results: [result('findings', 15), result('landed', 35, 'H2')] })
  // Nobody can tell whose turn it is when an old head comes back.
  const unclear: Partial<Turnaround>[] = [{ submissions: [...two, submitted(30)] }, { submissions: [submitted(10), submitted(10, 'H2')] },
    ...(['withdrawn', 'landed', 'replaced'] as const).map(kind => ({ submissions: [submitted(10), submitted(30)], results: [result(kind, 20)] })),
    { submissions: [submitted(10), submitted(30)], results: [result('withdrawn', 30)] },
    { submissions: [submitted(10)], results: [result('withdrawn', 5)] }]
  for (const rest of unclear) assert.deepEqual(at(45, rest), ['unknown', 'submissions', 'order'])
})

test('overlapping waits count once', () => {
  due(65, { ...review, requests: [asked(15, { closed: true, closedMs: min(35) })] })
  due(60, { ...review, requests: [asked(15, { closed: true, closedMs: min(25) })] })
  due(70, { ...review, requests: [asked(32, { closed: true, closedMs: min(42) })] })
  // The same saved Request twice is one wait.
  const twice = { requests: [asked(15, { closed: true, closedMs: min(25) }), asked(15, { closed: true, closedMs: min(25) })] }
  due(50, twice)
  const shown = readTurnaround(inside, record(twice), min(45))
  assert.ok(shown.status !== 'unknown')
  assert.deepEqual(shown.waits, [{ source: 'request', ref: 'R/1', startMs: min(15), endMs: min(25), endedBy: 'closed' }])
  // A wait that begins after the time was used up does not hide that.
  assert.deepEqual(at(70, { submissions: [submitted(50)] }), ['due', 50, 40])
  assert.deepEqual(at(70, { submissions: [submitted(40)] }), ['due', 40, 40])
  // The Request was open before this worker came.
  const late = { pickup: { ...record().pickup!, savedMs: min(20) } }
  due(70, { ...late, requests: [asked(5, { closed: true, closedMs: min(30) })] })
  due(60, { ...late, requests: [asked(5, { closed: true, closedMs: min(15) })] })
})

test('only a new estimate with a reason moves the time, and never by a repeat', () => {
  for (const poll of [41, 50, 90]) assert.deepEqual(at(poll), ['due', poll, 40])
  due(40, { revisions: [revised('m1', 20, 30, 'still on it'), revised('m2', 35, 30, 'still on it')] })
  // A milestone is no new estimate, whatever number comes with it.
  for (const reason of ['', '  ', undefined, null]) due(40, { revisions: [{ ...revised('m1', 20, 90), reason: reason as never }] })
  due(70, { revisions: [revised('r1', 20, 60)] })
  due(50, { revisions: [revised('r2', 30, 40), revised('r1', 20, 60)] })
  // A late repeat of the first one does not undo the second one.
  due(50, { revisions: [revised('r1', 20, 60), revised('r2', 30, 40), revised('r1', 35, 60)] })
  // A progress report changes nothing, also if it reuses the ID of a revision or has no ID.
  for (const id of ['r1', ' ']) for (const order of [1, -1]) due(70, { revisions: [revised('r1', 20, 60), revised(id, 25, 30, '')].toSorted(() => order) })
  // It belongs to this claim only.
  due(40, { revisions: [{ ...revised('r1', 20, 60), work: outside }] })
  const shown = readTurnaround(inside, record({ revisions: [revised('r1', 20, 60), revised('m1', 25, 30, '')] }), min(45))
  assert.ok(shown.status !== 'unknown')
  assert.deepEqual(shown.revisions, [{ id: 'r1', savedMs: min(20), estimateMs: min(60), reason: 'the schema changed' }])
  for (const revisions of [[revised('r1', 20, 60), revised('r1', 20, 50)], [revised('r1', 20, 60), revised('r1', 20, 60, 'a new reason')], [revised('r1', 20, 60), revised('r2', 20, 50)]])
    assert.deepEqual(at(45, { revisions }), ['unknown', 'revisions', 'order'])
  for (const estimate of [0, -1, NaN, 0.000001]) assert.deepEqual(at(45, { revisions: [revised('r1', 20, estimate)] }), ['unknown', 'revisions', 'estimate'])
})

test('what nobody saved stays unknown, and is never due', () => {
  for (const source of ['pickup', 'revisions', 'submissions', 'results', 'requests'] as const) assert.deepEqual(at(500, { [source]: null }), ['unknown', source, 'unreadable'])
  const nobody = { ...inside, attempt: undefined as never }, pickup = record().pickup!
  const rows: [Partial<Turnaround>, string, string][] = [
    [{ submissions: [submitted(10, 'H1', { savedMs: null })] }, 'submissions', 'time'],
    [{ submissions: [submitted(10)], results: [result('findings', 15, 'H1', { savedMs: null })] }, 'results', 'time'],
    [{ revisions: [{ ...revised('r1', 20, 60), savedMs: null }] }, 'revisions', 'time'],
    [{ requests: [asked(10, { createdMs: null })] }, 'requests', 'time'],
    [{ requests: [asked(10, { closed: true, closedMs: null })] }, 'requests', 'time'],
    [{ requests: [asked(10, { closed: true })] }, 'requests', 'time'],
    [{ pickup: { ...pickup, savedMs: null } }, 'pickup', 'time'],
    [{ pickup: { ...pickup, estimateMs: null } }, 'pickup', 'estimate'], [{ pickup: { ...pickup, graceMs: null } }, 'pickup', 'estimate'],
    [{ pickup: { ...pickup, work: outside } }, 'pickup', 'work'],
    [{ submissions: [submitted(10, 'H1', { work: nobody })] }, 'submissions', 'work'],
    [{ submissions: [submitted(10, ' ')] }, 'submissions', 'work'],
    [{ submissions: [submitted(10, 'H1', { blocking: undefined as never })] }, 'submissions', 'work'],
    [{ results: [result('findings', 15, 'H1', { work: nobody })] }, 'results', 'work'],
    [{ results: [result('maybe' as never, 15)] }, 'results', 'work'],
    [{ results: [result('findings', 15, ' ')] }, 'results', 'work'],
    [{ revisions: [revised(' ', 20, 60)] }, 'revisions', 'work'],
    [{ requests: [asked(10, { work: nobody })] }, 'requests', 'work'],
    [{ requests: [asked(10, { id: ' ' })] }, 'requests', 'work'],
    [{ requests: [asked(10, { blocking: undefined as never })] }, 'requests', 'work'],
    // One revision of a Request cannot block and not block. The same holds for one submission.
    [{ requests: [asked(10), asked(10, { blocking: false })] }, 'requests', 'order'],
    [{ requests: [asked(10, { blocking: false }), asked(10)] }, 'requests', 'order'],
    [{ submissions: [submitted(10), submitted(10, 'H1', { blocking: false })] }, 'submissions', 'order'],
    // It says open and names an end.
    [{ requests: [asked(5, { closedMs: min(25) })] }, 'requests', 'order'],
    [{ requests: [asked(10, { closed: undefined as never })] }, 'requests', 'work'],
    [{ requests: [asked(10), asked(10, { closed: true, closedMs: min(20) })] }, 'requests', 'order'],
    [{ requests: [asked(10, { closed: true, closedMs: min(5) })] }, 'requests', 'order'],
    // A row of this claim cannot be older than the claim.
    [{ pickup: { ...pickup, savedMs: min(20) }, submissions: [submitted(10)] }, 'submissions', 'order'],
  ]
  for (const [rest, source, reason] of rows) assert.deepEqual(at(500, rest), ['unknown', source, reason], JSON.stringify(rest))
  assert.throws(() => readTurnaround({ ...inside, attempt: '' }, record(), 0), TypeError)
})

test('a clock that went back gives unknown', () => {
  assert.deepEqual(at(25, review), ['unknown', 'results', 'clock'])
  assert.deepEqual(at(5, { submissions: [submitted(10)] }), ['unknown', 'submissions', 'clock'])
  assert.deepEqual(at(5, { requests: [asked(10)] }), ['unknown', 'requests', 'clock'])
  assert.deepEqual(at(5, { revisions: [revised('r1', 10, 60)] }), ['unknown', 'revisions', 'clock'])
  // A saved time can be in the future without moving the wait. The clock went back all the same.
  const failed = { submissions: [submitted(10)], results: [result('failedCheck', 15)] }, H2 = submitted(20, 'H2', { blocking: false })
  const later = (rest: Partial<Submission>) => ({ ...failed, submissions: [submitted(10, 'H1', rest)] })
  const more = (row: Result) => ({ ...failed, results: [...failed.results, row] })
  const rows: [(atMs: number | null) => Partial<Turnaround>, string][] = [
    [receivedMs => later({ receivedMs }), 'submissions'], [acceptedMs => later({ acceptedMs }), 'submissions'],
    // Also on a repeat, and on a head that needs no answer.
    [receivedMs => ({ ...failed, submissions: [submitted(10), submitted(12, 'H1', { receivedMs })] }), 'submissions'],
    [acceptedMs => ({ ...failed, submissions: [submitted(10), { ...H2, acceptedMs }] }), 'submissions'],
    ...(['passed', 'approved'] as const).map((kind): [(atMs: number | null) => Partial<Turnaround>, string] => [savedMs => more({ ...result(kind, 0), savedMs }), 'results']),
    [savedMs => more({ ...result('findings', 0, 'H0'), savedMs }), 'results'],
    [savedMs => ({ ...failed, revisions: [{ ...revised('m1', 0, 30, ''), savedMs }] }), 'revisions'],
    [createdMs => ({ ...failed, requests: [asked(0, { blocking: false, createdMs })] }), 'requests'],
    [closedMs => ({ ...failed, requests: [asked(0, { blocking: false, closed: true, closedMs })] }), 'requests'],
  ]
  for (const [rest, source] of rows) {
    // Nobody saved it, or it was saved at this very moment.
    for (const fine of [null, min(45)]) assert.deepEqual(at(45, rest(fine)), ['due', 40, 45], String(rest))
    assert.deepEqual(at(45, rest(min(50))), ['unknown', source, 'clock'], String(rest))
    for (const broken of [NaN, -1]) assert.deepEqual(at(45, rest(broken)), ['unknown', source, 'time'], String(rest))
  }
  // Nothing was saved after minute 10, but this host already showed minute 45.
  assert.deepEqual(at(20, { submissions: [submitted(10)], lastMs: min(45) }), ['unknown', 'host', 'clock'])
  // Something saved at this very moment is not in the future.
  assert.deepEqual(at(30, { ...review, lastMs: min(30) }), ['within', 10, 60])
  for (const lastMs of [NaN, -1, null as never]) assert.deepEqual(at(45, { lastMs }), ['unknown', 'host', 'clock'])
  for (const now of [NaN, -1]) assert.deepEqual(at(now), ['unknown', 'host', 'clock'])
})

test('a real blocking Request counts from its saved time, and its answer has no time yet', () => {
  const project: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const host = (nowMs: number) => ({ transact: <T,>(_: string, decide: (project: Project, actor: string, now: number) => T) => decide(project, 'worker', nowMs) })
  /** Request names no attempt. The host that opened it for this claim has to join them. */
  const requests = (): Blocking[] => [...project.history].flatMap(([id, entries]) => entries.map(({ input, createdMs, command }, i) => {
    const next = entries[i + 1]
    return { work: inside, id: id + '/' + input.revision, blocking: input.blocking, createdMs, closed: !!command || !!next, closedMs: command ? null : next?.createdMs ?? null }
  }))
  const question = { request_id: 'art', key: 'art-1', revision: 1, question: 'Publish artwork?', options: ['publish', 'hold'], responder: { user: 'owner' }, evidenceHash: 'image-1' }
  assert.ok(typeof request.open(host(min(4)), { ...question, request_id: 'layout', key: 'layout-1', blocking: false, provisionalOption: 'hold' }) === 'object')
  due(40, { requests: requests() })
  assert.ok(typeof request.open(host(min(10)), { ...question, blocking: true, requiredEffect: { step: 'art', reason: 'reserved by owner' } }) === 'object')
  assert.deepEqual(at(500, { requests: requests() }), ['within', 10, null])
  // The worker asks again with better evidence. The second revision no longer blocks, so the wait ends with the first one.
  assert.ok(typeof request.open(host(min(25)), { ...question, key: 'art-2', revision: 2, blocking: false, provisionalOption: 'hold' }) === 'object')
  due(55, { requests: requests() })
  assert.ok(typeof request.open(host(min(30)), { ...question, key: 'art-3', revision: 3, blocking: true, requiredEffect: { step: 'art', reason: 'reserved by owner' } }) === 'object')
  assert.deepEqual(at(500, { requests: requests() }), ['within', 15, null])
  const command = answers.respond({ transact: (_, decide) => decide(project, { kind: 'user', id: 'owner' }) }, { request_id: 'art', revision: 3, choice: 'publish', key: 'yes' })
  assert.ok(typeof command === 'object')
  assert.deepEqual(at(500, { requests: requests() }), ['unknown', 'requests', 'time'])
})

test('a new host reads the same answer from the saved record', t => {
  const dir = mkdtempSync(join(tmpdir(), 'turnaround-')), file = join(dir, 'host.db')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const saved = record({ ...review, revisions: [revised('r1', 20, 35)] })
  {
    using first = new DatabaseSync(file)
    first.exec('CREATE TABLE saved (value BLOB)')
    first.prepare('INSERT INTO saved VALUES (?)').run(serialize(saved))
  }
  using next = new DatabaseSync(file, { readOnly: true })
  const again: Turnaround = deserialize(next.prepare('SELECT value FROM saved').get()!.value as Uint8Array)
  for (const minute of [45, 64, 65]) assert.deepEqual(readTurnaround(inside, again, min(minute)), readTurnaround(inside, saved, min(minute)))
  assert.deepEqual(at(65, again), ['due', 45, 65])
})
