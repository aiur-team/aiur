// node --test components/group-tickets/examples/successor.test.mts
// Request, the Work Claims desk, the delivery receipts and both SQLite files are real.
// The workers, the stop, the ticket, the list of questions, the links, the clock and the endpoint are simulated. No worker runs and nothing is sent.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { deliver, type DeliveryState, type Direction, type Observation } from '../../message-delivery/receipts.ts'
import { request, type Project } from '../../request/request-service/open.ts'
import { request as answers, type ResponseAuthority } from '../../request/request-service/respond.ts'
import { createDesk, openDesk, type Task } from '../../work-claims/examples/desk.mts'
import { readSuccessor, type ExampleAnswerLink, type SuccessorView } from './successor.mts'

const digest = (c: string) => c.repeat(64), ticket = { scope: 'game', ref: 'T', generation: '1' }
const first: Task = { action: 'acquire', repoId: 'R', workKey: 'T', holder: 'A', op: 'a', scopes: ['src'], expectedGeneration: '0', ttlMs: 10, base: 'a'.repeat(40), packetDigest: digest('b') }
type Stop = 'confirmed' | 'expired only'

const cards = [{ id: 'red', label: 'Red' }, { id: 'blue', label: 'Blue' }], judged = { likes: [{ id: 'blue' }], dislikes: [], primary: 'blue', reviewAgain: false }

/** A asks a blocking question, or for a whole review, and stops. B takes the work over. */
function handed(t: TestContext, stop: Stop = 'confirmed', whole = false) {
  const dir = mkdtempSync(join(tmpdir(), 'successor-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  let now = 100
  const location = createDesk(join(dir, 'desk'), 'R'), desk = () => openDesk(location, () => now)
  /** Every use opens the file again, as another process would. */
  function inRequest<T>(run: (requests: Project) => T): T {
    using db = new DatabaseSync(join(dir, 'request'))
    db.exec('CREATE TABLE IF NOT EXISTS saved (id INTEGER PRIMARY KEY, value BLOB)')
    const row = db.prepare('SELECT value FROM saved').get()
    const requests: Project = row ? deserialize(row.value as Uint8Array) : { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
    const result = run(requests)
    db.prepare('INSERT OR REPLACE INTO saved VALUES (1, ?)').run(serialize(requests))
    return result
  }
  const a = desk().reserve(first)
  assert.ok(typeof a === 'object' && desk().acknowledge(a))
  assert.equal(typeof inRequest(requests => request.open({ project: 'game', transact: (_, run) => run(requests, 'A', now) }, { request_id: 'Q', key: 'q', revision: 1, question: 'Red or blue?',
    ...(whole ? { options: [], review: { mode: 'single', cards } } : { options: ['red', 'blue'] }), evidenceHash: 'e', responder: { user: 'owner', executor: 'helper' }, blocking: true, requiredEffect: { step: 'paint', reason: 'colour' } })), 'object')
  now = 111
  if (stop === 'confirmed') assert.equal(desk().reconcile(a, { workerStopped: true, checkoutChecked: true, digest: digest('d') }), true)
  const b = desk().reserve({ ...first, holder: 'B', op: 'b', expectedGeneration: '1', ttlMs: 1000 })
  if (stop === 'confirmed') assert.ok(typeof b === 'object' && desk().acknowledge(b))
  // The desk refuses a second worker while nobody confirmed the stop.
  else assert.equal(b, 'blocked')

  const journal: SuccessorView['journal'] = { ...ticket, revision: 'r2', atMs: now, attempt: 'B1', publishedHead: 'H1', holds: {}, notifications: new Map(), receipts: new Map(), promises: [],
    report: { ...ticket, revision: 'r2', attempt: 'B1', claimGeneration: '2', stop: null, progress: null, branch: 'work' },
    evidence: { complete: true, closed: false, confirmedLaunch: true, owner: 'self', attempt: 'running', ready: true, automatic: true, granted: true, competingOffer: false, labels: [], children: [], proof: null,
      steps: [{ id: 'paint', prerequisiteCoverage: 'complete', prerequisites: [], requests: [{ id: 'Q', required: true, answered: false }] }],
      prs: [{ id: 'P', head: 'H1', base: 'V', state: 'review', contribution: 'c', finding: { revision: 'F1', head: 'H1', base: 'V', actionable: true, handled: false, step: 'paint', contribution: 'c' } }] } }
  function answer() {
    const saved = inRequest(requests => {
      const write: ResponseAuthority = { project: 'game', transact: (_, run) => run(requests, { kind: 'user', id: 'owner' }) }, reply = { request_id: 'Q', revision: 1, key: 'k' }
      return whole ? answers.review(write, { ...reply, optionsHash: requests.history.get('Q')![0].optionsHash, review: judged }) : answers.respond(write, { ...reply, choice: 'blue' })
    })
    assert.ok(typeof saved === 'object')
    return saved.receipt
  }
  const links: ExampleAnswerLink[] = [], messages = new Map<string, DeliveryState['saved']>(), seen: Observation[] = []
  /** The host sends the answer and saves the link. The message has its own ID. Reading it is a separate fact. */
  function send(receipt: string, change: Partial<ExampleAnswerLink> = {}, message: Partial<Direction> = {}) {
    const link = { request: 'Q', revision: 1, answer: receipt, successor: 'B', attempt: 'B1', head: 'H1', ...change }
    const key: Direction = { source: 'requests', channel: 'answers', messageId: 'm' + (messages.size + 1), digest: 'blue', recipient: link.successor, account: 'x', session: 's',
      targetAttempt: link.attempt, route: 'local', addressed: true, fromAgent: false, ...message }
    deliver({ ...key, operation: 'dispatch', settingsRevision: 1 }, { transact(_, origin, decide) {
      const step = decide({ lookup: 'first', origin, current: origin, nowMs: now, readByMs: 300, readUntilMs: 900, sendUntilMs: 900, hold: false, target: 'active', observations: [], event: null,
        settings: { channel: 'answers', listener: 'B', revision: 1, mode: 'sync', locked: true }, adapter: { verified: true, queue: true, wake: false, steer: false, ping: false } })
      messages.set(key.messageId, step.save)
      return step.result
    } })
    links.push({ ...link, delivery: key })
    const saw = (fact: 'delivered' | 'failed' | 'superseded') => () => { seen.push({ key, kind: fact, atMs: now }) }
    return { queued: () => { seen.push({ key, kind: 'queued' }) }, delivered: saw('delivered'), failed: saw('failed'), superseded: saw('superseded'),
      read: (atMs = now) => { now = Math.max(now, atMs); seen.push({ key, kind: 'consumed', turn: 't1', atMs }) } }
  }
  function show(edit?: (view: SuccessorView) => void) {
    return inRequest(requests => {
      const view: SuccessorView = { project: 'game', actor: 'B', nowMs: now, step: 'paint', work: { repoId: 'R', workKey: 'T' }, journal: structuredClone(journal), questions: { step: 'paint', revision: 'r2', complete: true },
        old: desk().lookup('a'), next: desk().lookup('b'), requests: structuredClone(requests), links: structuredClone(links),
        delivery: message => ({ lookup: 'existing', saved: messages.get(message.messageId), origin: message, nowMs: now, readUntilMs: 900, observations: seen }) }
      edit?.(view)
      return readSuccessor(view)
    })
  }
  return { show, answer, send, brief(edit?: (view: SuccessorView) => void) { const { status, why } = show(edit); return [status, ...why] } }
}
/** Everything is there. Each case below takes away or changes one fact. */
function good(t: TestContext) {
  const host = handed(t)
  host.send(host.answer()).read()
  assert.deepEqual(host.brief(), ['ready'])
  return host
}

test('a saved answer is not enough, only evidence that the successor received it is', t => {
  const { show, brief, answer, send } = handed(t), waits = show()
  assert.deepEqual([waits.status, waits.why], ['not ready', ['question Q waits for an answer']])
  assert.deepEqual(waits.questions, [{ id: 'Q', revision: 1, owedBy: 'owner', state: 'waiting', received: false, late: false }])
  assert.deepEqual(waits.repairs, [{ finding: 'F1', pull: 'P', head: 'H1' }])
  const receipt = answer()
  assert.deepEqual(brief(), ['unknown', 'answer to Q: no link from the answer to a message'])
  const sent = send(receipt)
  assert.deepEqual(brief(), ['unknown', 'answer to Q: the delivery receipt is unknown'])
  // The endpoint has it, and no turn read it yet.
  for (const fact of ['queued', 'delivered'] as const) {
    sent[fact]()
    assert.deepEqual(brief(), ['not ready', 'the successor has not received the answer to Q, the delivery receipt is ' + fact])
    assert.equal(show().questions[0].received, false)
  }
  sent.read()
  assert.deepEqual([show().status, show().questions], ['ready', [{ id: 'Q', revision: 1, owedBy: null, state: 'answered', received: true, late: false }]])
  for (const fact of ['failed', 'superseded'] as const) {
    const other = handed(t)
    other.send(other.answer())[fact]()
    assert.deepEqual(other.brief(), ['not ready', 'the successor has not received the answer to Q, the delivery receipt is ' + fact])
  }
})

test('a read after its deadline still counts and is shown as late', t => {
  const { answer, send, show } = handed(t)
  send(answer()).read(400)
  assert.deepEqual([show().status, show().questions[0].received, show().questions[0].late], ['ready', true, true])
})

test('a whole review is answered as well, and then nobody owes an answer', t => {
  const { answer, send, show, brief } = handed(t, 'confirmed', true)
  assert.deepEqual([show().questions[0].state, show().questions[0].owedBy, ...brief()], ['waiting', 'owner', 'not ready', 'question Q waits for an answer'])
  const receipt = answer()
  assert.deepEqual([show().questions[0].state, show().questions[0].owedBy, ...brief()], ['answered', null, 'unknown', 'answer to Q: no link from the answer to a message'])
  send(receipt).read()
  assert.deepEqual(brief(), ['ready'])
})

test('a link counts only for this answer, successor, attempt and head, and never by a matching ID', t => {
  const cases: [string, Partial<ExampleAnswerLink>, Partial<Direction>?][] = [
    ['the link is for another attempt', { attempt: 'A1' }], ['the link is for another attempt', { successor: 'A' }],
    ['the link is for another head', { head: 'H0' }], ['the link is for another head', { head: null }],
    ['the links contradict each other', { revision: 2 }], ['the links contradict each other', { request: 'Q2' }],
    ['the links contradict each other', {}, { targetAttempt: 'A1' }], ['the links contradict each other', {}, { recipient: 'A' }],
  ]
  for (const [why, link, message] of cases) {
    const { answer, send, brief } = handed(t)
    send(answer(), link, message).read()
    assert.deepEqual(brief(), ['unknown', 'answer to Q: ' + why], JSON.stringify([link, message]))
  }
  // The message has the ID of the answer and was read. Without a link that is a coincidence.
  const { answer, send, brief } = handed(t), receipt = answer()
  send(receipt, {}, { messageId: receipt }).read()
  assert.deepEqual(brief(), ['ready'])
  assert.deepEqual(brief(view => { view.links = [] }), ['unknown', 'answer to Q: no link from the answer to a message'])
  assert.deepEqual(brief(view => { view.links = null }), ['unknown', 'answer to Q: the links are not readable'])
})

test('two different links contradict each other, an exact copy and the link of the old attempt do not', t => {
  const { brief, show } = good(t), conflict = ['unknown', 'answer to Q: the links contradict each other']
  const add = (change: (link: ExampleAnswerLink) => object) => (view: SuccessorView) => { view.links = [...view.links!, { ...view.links![0], ...change(view.links![0]) }] }
  assert.deepEqual(brief(add(({ delivery }) => ({ delivery: { ...delivery, messageId: 'm9' } }))), conflict)
  // One message cannot carry two answers.
  assert.deepEqual(brief(add(() => ({ answer: 'other', request: 'Q2' }))), conflict)
  assert.deepEqual(brief(add(() => ({}))), ['ready'])
  assert.deepEqual(brief(add(({ delivery }) => ({ successor: 'A', attempt: 'A1', delivery: { ...delivery, messageId: 'm0', recipient: 'A', targetAttempt: 'A1' } }))), ['ready'])
  // One revision has one answer. Another answer for it is wrong, also if it went out as another message. An earlier revision can have its own.
  const second = (revision: number) => add(({ delivery }) => ({ revision, answer: 'other', delivery: { ...delivery, messageId: 'm9' } }))
  assert.deepEqual(brief(second(1)), conflict)
  assert.deepEqual(brief(second(2)), ['ready'])
  assert.deepEqual(brief(view => { view.delivery = () => null }), ['unknown', 'answer to Q: the delivery receipt is unavailable'])
  const before = (view: SuccessorView) => { const read = view.delivery; view.delivery = message => ({ ...read(message)!, readUntilMs: 1 }) }
  assert.deepEqual(brief(before), ['unknown', 'answer to Q: the delivery receipt is locked'])
  assert.equal(show().status, 'ready')
})

test('no question counts only if the step says so completely at this revision', t => {
  const { brief } = good(t), why = 'nobody says that the list of questions is complete', out = 'Request has a question that the list leaves out, or cannot be read'
  const list = (requests: { id: string, required: boolean, answered: boolean }[] | undefined) => (view: SuccessorView) => { view.journal.evidence.steps = [{ id: 'paint', requests }] }
  const none = (view: SuccessorView) => { list([])(view); view.requests.history.clear() }
  assert.deepEqual(brief(none), ['ready'])
  assert.deepEqual(brief(list(undefined)), ['unknown', why])
  // Only the word true says it. Saved data can have anything.
  for (const complete of ['yes', 1, {}, undefined]) assert.deepEqual(brief(view => { none(view); view.questions = { step: 'paint', revision: 'r2', complete: complete as boolean } }), ['unknown', why])
  for (const questions of [null, { step: 'paint', revision: 'r2', complete: false }, { step: 'paint', revision: 'r1', complete: true }, { step: 'other', revision: 'r2', complete: true }])
    assert.deepEqual(brief(view => { none(view); view.questions = questions }), ['unknown', why])
  assert.deepEqual(brief(view => { view.journal.evidence.complete = false }), ['unknown', why])
  // The step says that there is none, and Request has one for it. Nobody checked who got its answer, also if it is answered.
  for (const host of [handed(t), good(t)]) {
    assert.deepEqual(host.brief(list([])), ['unknown', out])
    assert.deepEqual(host.brief(list([{ id: 'Q', required: false, answered: true }])), ['unknown', out])
  }
  assert.deepEqual(brief(list([{ id: 'Q', required: true, answered: true }, { id: 'lost', required: true, answered: true }])), ['unknown', 'question lost is not readable for this step'])
  // Request lost something, or has a question that nobody can read. Then even an empty list proves nothing.
  assert.deepEqual(brief(view => { none(view); view.requests.gaps.push('lost') }), ['unknown', out])
  assert.deepEqual(brief(view => { none(view); view.requests.history.set('damaged', []) }), ['unknown', out])
  // The question belongs to another step.
  const other = (view: SuccessorView) => { view.step = 'sing'; view.questions!.step = 'sing'; view.journal.evidence.steps = [{ id: 'sing', requests: [{ id: 'Q', required: true, answered: true }] }] }
  assert.deepEqual(brief(other), ['unknown', 'question Q is not readable for this step'])
})

test('a changed or different head, an unknown stop and an attempt without its claim are each named', t => {
  const { brief, show } = good(t)
  const pull = (change: object, published = 'H1') => (view: SuccessorView) => {
    view.journal.publishedHead = published
    view.journal.evidence.prs = [{ ...view.journal.evidence.prs[0], ...change }]
    view.links = view.links!.map(link => ({ ...link, head: published }))
  }
  assert.deepEqual(brief(pull({ head: 'H2' }, 'H2')), ['unknown', 'the head changed since finding F1'])
  // The repair stays visible with the head that it was written for, and the open question beside the unknown head.
  assert.deepEqual(show(pull({ head: 'H2' }, 'H2')).repairs, [{ finding: 'F1', pull: 'P', head: 'H1' }])
  assert.deepEqual(handed(t).brief(pull({ head: 'H2' }, 'H2')), ['unknown', 'the head changed since finding F1', 'question Q waits for an answer'])
  assert.deepEqual(brief(pull({ base: 'V2' })), ['unknown', 'the head changed since finding F1'])
  assert.deepEqual(brief(pull({}, 'H2')), ['unknown', 'the published head is not the head of P'])
  assert.deepEqual(brief(pull({ finding: undefined }, 'H2')), ['unknown', 'the published head is not the head of P'])
  assert.deepEqual(show(pull({ finding: { ...({ revision: 'F1', head: 'H1', base: 'V', actionable: true, contribution: 'c' }), handled: true } })).repairs, [])
  assert.deepEqual(show(pull({ finding: { revision: 'F1', head: 'H1', base: 'V', actionable: true, handled: false, step: 'sing', contribution: 'c' } })).repairs, [])

  const unlinked = ['unknown', 'the new attempt is not linked to its claim']
  for (const change of [{ attempt: 'A1' }, { claimGeneration: '1' }, { claimGeneration: null }, { revision: 'r1' }, { ref: 'U' }, { scope: 'other' }, { generation: '2' }])
    assert.deepEqual(brief(view => { view.journal.report = { ...view.journal.report!, ...change } }), unlinked, JSON.stringify(change))
  assert.deepEqual(brief(view => { view.journal.report = null }), unlinked)
  assert.deepEqual(brief(view => { view.next = { ...view.next!, status: 'reserved' } }), ['unknown', 'the new claim is not confirmed'])
  assert.deepEqual(brief(view => { view.next = { ...view.next!, live: false } }), ['unknown', 'the new claim is not confirmed'])
  for (const change of [{ workKey: 'U' }, { repoId: 'S' }, { generation: '1' }])
    assert.deepEqual(brief(view => { view.next = { ...view.next!, assignment: { ...view.next!.assignment, ...change } } }), ['unknown', 'the new claim is not confirmed'], JSON.stringify(change))
  assert.equal(brief(view => { view.journal.attempt = ''; view.journal.report = { ...view.journal.report!, attempt: '' } })[1], unlinked[1])
  assert.deepEqual(brief(view => { view.old = undefined }), ['unknown', 'the old worker may still run', 'the new claim is not confirmed'])
  // Somebody skipped the desk's hold. An expired lease alone still proves no stop.
  // Evidence that came back is no stop either. A release is one.
  for (const status of ['acknowledged', 'returned'] as const) assert.deepEqual(brief(view => { view.old = { ...view.old!, status } }), ['unknown', 'the old worker may still run'])
  assert.deepEqual(brief(view => { view.old = { ...view.old!, status: 'released' } }), ['ready'])
  // Both deliveries belong to other work, or only the old one.
  for (const change of [{ workKey: 'ZZZ' }, { repoId: 'S' }]) for (const both of [true, false]) assert.deepEqual(brief(view => {
    view.old = { ...view.old!, assignment: { ...view.old!.assignment, ...change } }
    if (both) view.next = { ...view.next!, assignment: { ...view.next!.assignment, ...change } }
  }), ['unknown', 'the new claim is not confirmed'], JSON.stringify(change))
  // The ticket's own facts can contradict the desk.
  for (const owner of ['other', 'unknown', 'free'] as const) assert.deepEqual(brief(view => { view.journal.evidence.owner = owner }), ['unknown', 'the ticket names another owner, or none'])
  assert.deepEqual(brief(view => { view.journal.evidence.competingOffer = true }), ['unknown', 'another offer for this ticket is open, or nobody knows'])
  for (const stop of ['interrupted', 'spending'] as const) assert.deepEqual(brief(view => { view.journal.report!.stop = stop }), ['unknown', 'the new attempt may have stopped'])
  for (const attempt of ['stopped', 'none', 'unknown'] as const) assert.deepEqual(brief(view => { view.journal.evidence.attempt = attempt }), ['unknown', 'the new attempt may have stopped'])
  for (const attempt of ['queued', 'running', 'waiting'] as const) assert.deepEqual(brief(view => { view.journal.evidence.attempt = attempt }), ['ready'])
  const running = handed(t, 'expired only')
  assert.deepEqual(running.brief().slice(0, 3), ['unknown', 'the old worker may still run', 'the new claim is not confirmed'])
})
