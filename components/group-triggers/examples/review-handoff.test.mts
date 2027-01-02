// A draft came back, and its lead leaves. Another lead must find the same reader, answer, owner and next check.
// Real: Request, the Inbox assignment, Message Delivery's and Runner's readers, one SQLite file, two processes that race, and SIGKILL.
// Simulated: the checked return, the people and their rights, the clock, the delivery facts, the session and receipt of the worker, and the saved result.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { takeCase, type Assignment } from '../../attention-inbox/src/assignment.ts'
import { inbox } from '../../attention-inbox/src/inbox.ts'
import { reserveAttempt } from '../../group-runner/src/attempt.ts'
import { recoverAttempt, type Receipt } from '../../group-runner/src/recovery.ts'
import type { Saved as Session } from '../../group-runner/src/session.ts'
import { deliver, type DeliveryState, type Observation } from '../../message-delivery/receipts.ts'
import { request, type Project } from '../../request/request-service/open.ts'
import { request as answers } from '../../request/request-service/respond.ts'
import { listWaits, type FollowUp } from '../../request/request-service/waits.ts'
import { answerHandoff, openHandoff, owedReviews, type CheckedReturn, type Evidence, type HandoffHost, type HandoffView } from './review-handoff.mts'

const back: CheckedReturn = { project: 'game', ticket: '42', generation: '1', claim: '5', pull: '8', base: 'B', head: 'H1', audience: 'outside drafts', reader: 'reader', grant: 'G1' }
const pushed = { ...back, head: 'H2' }
type Saved = { requests: Project, routes: Map<string, Assignment>, followUps: Map<string, FollowUp>, current: CheckedReturn | null, grantUntilMs: number }
type Point = 'history' | 'followUp' | 'owner' | 'committed'

/** One file for the Requests, their follow-ups and assignments, and the current facts. Each process opens it again. */
class Desk {
  ms = 10; lose = false; leads = new Set(['first', 'second']); evidence: Evidence = {}; stop = (_: Point) => {}
  db: DatabaseSync
  constructor(dir: string) {
    this.db = new DatabaseSync(join(dir, 'desk.sqlite'), { timeout: 10_000 })
    this.db.exec('CREATE TABLE IF NOT EXISTS saved (id INTEGER PRIMARY KEY, state BLOB NOT NULL) STRICT')
  }
  edit<T>(edit: (state: Saved) => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const row = this.db.prepare('SELECT state FROM saved').get()
      const state: Saved = row ? deserialize(row.state as Uint8Array) : { current: back, grantUntilMs: 90, followUps: new Map(), routes: new Map(),
        requests: { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] } }
      const answer = edit(state)
      this.db.prepare('REPLACE INTO saved VALUES (1, ?)').run(serialize(state))
      this.db.exec('COMMIT')
      return answer
    } finally { if (this.db.isTransaction) this.db.exec('ROLLBACK') }
  }
  /** The host of one login. It commits before it replies, and nothing if the decision throws. */
  as(actor: string): HandoffHost {
    return { transact: (project, run) => {
      const answer = this.edit(state => {
        const { requests, followUps, routes, current, grantUntilMs } = state, watch = <K, V>(map: Map<K, V>, point: Point) => {
          const set = map.set.bind(map)
          map.set = (key, value) => { set(key, value); this.stop(point); return map }
          return () => { delete (map as Partial<Map<K, V>>).set }
        }
        const done = [watch(requests.history, 'history'), watch(followUps, 'followUp'), watch(routes, 'owner')]
        const view: HandoffView = { project, actor, nowMs: this.ms, requests, followUps, routes, current, grantUntilMs, mayLead: login => this.leads.has(login), evidence: () => this.evidence }
        try { return run(view) } finally { for (const end of done) end() }
      })
      this.stop('committed')
      if (this.lose) { this.lose = false; throw Error('lost reply') }
      return answer
    } }
  }
  open(actor = 'first', checked = back, dueMs = 20) { return openHandoff(this.as(actor), checked, dueMs) }
  /** The same call, when it must succeed. */
  show(actor = 'first', checked = back, dueMs = 20) {
    const seen = this.open(actor, checked, dueMs)
    assert.ok(!('hold' in seen), JSON.stringify(seen))
    return seen
  }
  /** The reader answers the invitation of one revision, the first one unless a test says otherwise. */
  answer(choice: 'accept' | 'decline' = 'accept', key = 'k1', actor = 'reader', checked = back, revision = 1) {
    return answerHandoff(this.as(actor), checked, { choice, key, opening: this.opening(revision) })
  }
  opening(revision: number) { return this.edit(({ requests }) => [...requests.history.values()][0]?.[revision - 1]?.receipt.receipt ?? 'none') }
  push(current: CheckedReturn | null) { this.edit(state => { state.current = current }) }
  /** What is saved: revisions, answers, owner rows and notices. */
  count() {
    return this.edit(({ requests, routes, followUps }) => {
      const rows = [...requests.history.values()].flat()
      return { requests: requests.history.size, revisions: rows.length, answers: rows.filter(row => row.command).length, owners: routes.size, due: followUps.size }
    })
  }
  reassign(handler: string, revision = 1) {
    return this.edit(({ routes, requests }) => {
      const row = [...routes.values()].find(({ link }) => link.revision === revision)!, rows = requests.history.get(row.link.object)!
      return takeCase({ link: row.link, key: 'move', reassign: { handler, receipt: row.receipt } }, { transact: (link, decide) => decide(routes,
        { actor: 'operator', canReassign: true, allowed: login => login === 'operator' || this.leads.has(login), current: { ...link, open: !rows.at(-1)!.command } }) })
    })
  }
}

// One step in its own process, for a race or a kill.
if (process.argv[2] === 'step') {
  const [dir, actor, point] = process.argv.slice(3), desk = new Desk(dir)
  desk.stop = at => { if (at === point) process.kill(process.pid, 'SIGKILL') }
  process.stdout.write('ready\n')
  await once(process.stdin, 'data')
  process.stdout.write(JSON.stringify(desk.open(actor)))
  process.exit(0)
}

function start(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'review-handoff-')), desks: Desk[] = []
  t.after(() => { for (const { db } of desks) db.close(); rmSync(dir, { recursive: true, force: true }) })
  /** A new process sees only the file. */
  const restart = (ms = 10) => { const desk = new Desk(dir); desk.ms = ms; desks.push(desk); return desk }
  /** Start every process first, then let all of them go at once. */
  async function steps(...calls: [actor: string, point?: Point][]) {
    const children = calls.map(([actor, point = '']) => spawn(process.execPath, [import.meta.filename, 'step', dir, actor, point], { env: {}, stdio: ['pipe', 'pipe', 'pipe'], timeout: 20_000 }))
    await Promise.all(children.map(child => once(child.stdout, 'readable')))
    return Promise.all(children.map(async child => {
      const out = child.stdout.setEncoding('utf8').toArray(), errors = child.stderr.setEncoding('utf8').toArray()
      child.stdin.write('go\n')
      const [code, signal] = await once(child, 'close')
      if (signal) return signal as string
      assert.equal(code, 0, (await errors).join(''))
      return JSON.parse((await out).join('').replace('ready\n', ''))
    }))
  }
  return { restart, steps }
}

const waiting = { revision: 1, reader: 'reader', owner: 'first', reassign: false, dueMs: 20, grant: 'current', delivery: 'unknown', answer: null, started: 'unknown', result: false }
const accepted = { ...waiting, answer: { choice: 'accept', inTime: 'unknown' } }
const one = { requests: 1, revisions: 1, answers: 0, owners: 1, due: 1 }
/** Everything except the name of the Request and its opening receipt. */
const plain = ({ request_id: _, opening: __, ...rest }: ReturnType<Desk['show']>) => rest

test('two leads race to open, and both get the one invitation', async t => {
  for (let round = 0; round < 3; round++) {
    const { restart, steps } = start(t), [a, b] = await steps(['first'], ['second']), desk = restart()
    assert.deepEqual([a.status, b.status].sort(), ['opened', 'recovered'])
    const { status: _, ...left } = a, { status: __, ...right } = b
    assert.deepEqual(left, right)
    assert.equal(left.owner, a.status === 'opened' ? 'first' : 'second')
    assert.deepEqual(desk.count(), one)
  }
})

test('after a lost reply and two restarts another lead finds the same answer, owner and due time', t => {
  const { restart } = start(t), desk = restart()
  desk.lose = true
  assert.deepEqual(desk.open(), { hold: 'uncertain' })
  const second = restart(12).show('second', back, 77)
  assert.deepEqual(plain(second), { status: 'recovered', ...waiting, next: { check: 'answer', overdue: false } })
  const reader = restart(13)
  reader.lose = true
  assert.deepEqual(reader.answer(), { hold: 'uncertain' })
  const retry = restart(14).answer()
  assert.ok('receipt' in retry)
  assert.deepEqual([retry.revision, retry.choice, retry.current], [1, 'accept', true])
  const after = restart(15).show('second')
  assert.equal(after.opening, second.opening)
  assert.deepEqual(plain(after), { status: 'recovered', ...accepted, next: { check: 'result', overdue: false } })
  assert.deepEqual(restart().count(), { ...one, answers: 1 })
  // Another key or choice is no retry.
  assert.deepEqual([restart().answer('accept', 'k2'), restart().answer('decline')], [{ hold: 'conflict' }, { hold: 'conflict' }])
})

test('a silent reader is still owed a check, although nothing changed and the lead has an empty list', t => {
  const { restart } = start(t)
  restart().show()
  const before = restart(19).show('second'), after = restart(25).show('second'), edge = restart(20).show('second')
  assert.deepEqual([before.next, edge.next, after.next], [false, true, true].map(overdue => ({ check: 'answer', overdue })))
  assert.deepEqual({ ...after, next: null }, { ...before, next: null })
  // A later due time neither asks the reader again nor moves the saved one.
  assert.deepEqual(restart(25).show('second', back, 77), after)
  // The control: the landed list of this lead is whole and empty.
  const list = restart().edit(({ requests, followUps }) => listWaits({ transact: (_, run) => run({ project: 'game', user: 'second', nowMs: 25, requests, followUps }) }))
  assert.deepEqual(list, { complete: true, items: [] })
})

test('an acceptance does not end the check, only a result for this opening does', t => {
  const { restart } = start(t), desk = restart(25), { opening } = restart().show()
  assert.ok('receipt' in desk.answer())
  assert.deepEqual(plain(desk.show()), { status: 'recovered', ...accepted, next: { check: 'result', overdue: true } })
  desk.evidence = { result: 'another opening' }
  assert.deepEqual(desk.show().next, { check: 'result', overdue: true })
  desk.evidence = { result: opening }
  assert.deepEqual(plain(desk.show('second')), { status: 'recovered', ...accepted, result: true, next: null })
  // A result without the reader's acceptance, or after a refusal, settles nothing.
  const other = start(t).restart(), id = other.show().opening
  other.evidence = { result: id }
  assert.deepEqual(other.show().next, { check: 'answer', overdue: false })
  other.answer('decline')
  assert.deepEqual([other.show().answer, other.show().next], [{ choice: 'decline', inTime: 'unknown' }, { check: 'another reader', overdue: false }])
})

test('another person, a stale return and a lost right open and answer nothing', t => {
  const { restart } = start(t), desk = restart(), none = { requests: 0, revisions: 0, answers: 0, owners: 0, due: 0 }
  const wrong: [Partial<CheckedReturn>, string][] = [[{ head: 'H0' }, 'stale head'], [{ base: 'A' }, 'stale base'], [{ claim: '4' }, 'stale claim'], [{ generation: '0' }, 'stale generation'],
    [{ grant: 'G0' }, 'stale grant'], [{ audience: 'everyone' }, 'stale audience'], [{ reader: 'other' }, 'stale reader'], [{ ticket: '41' }, 'stale ticket'], [{ pull: '9' }, 'stale pull'], [{ head: ' ' }, 'invalid']]
  for (const [change, hold] of wrong) assert.deepEqual(desk.open('first', { ...back, ...change }), { hold }, hold)
  assert.deepEqual([desk.open('reader'), desk.open('stranger'), desk.open('first', back, 10), desk.open('first', back, 1.5)], ['forbidden', 'forbidden', 'invalid', 'invalid'].map(hold => ({ hold })))
  desk.push(null)
  assert.deepEqual(desk.open(), { hold: 'unavailable' })
  desk.push(back)
  desk.ms = 90
  assert.deepEqual(desk.open('first', back, 99), { hold: 'expired grant' })
  assert.deepEqual(desk.count(), none)

  desk.ms = 10
  desk.show()
  // The same checks again when the reader answers.
  assert.deepEqual([desk.answer('accept', 'k', 'other'), desk.answer('accept', 'k', 'first')], [{ hold: 'forbidden' }, { hold: 'forbidden' }])
  for (const [change, hold] of wrong.slice(0, 7)) {
    desk.push({ ...back, ...change })
    assert.deepEqual(desk.answer(), { hold }, 'answer: ' + hold)
  }
  desk.push(back)
  desk.ms = 90
  assert.deepEqual(desk.answer(), { hold: 'expired grant' })
  // The lead still sees the silent reader, and that this reader may not answer any more.
  assert.deepEqual(plain(desk.show()), { status: 'recovered', ...waiting, grant: 'expired', next: { check: 'answer', overdue: true } })
  assert.deepEqual(desk.count(), one)
})

test('another reader for the same head is no silent second review', t => {
  const desk = start(t).restart(), other = { ...back, reader: 'other', grant: 'G2' }
  desk.show()
  for (const claim of ['5', '6']) {
    desk.push({ ...other, claim })
    assert.deepEqual(desk.open('second', { ...other, claim }), { hold: 'another reader' })
  }
  assert.deepEqual(desk.count(), one)
  // A renewed grant of the same reader keeps the invitation and its answer. A new claim needs a fresh answer.
  const renewed = { ...back, grant: 'G3' }, claimed = { ...renewed, claim: '6' }
  desk.push(renewed)
  assert.equal(desk.show('first', renewed).revision, 1)
  assert.ok('receipt' in desk.answer('accept', 'k1', 'reader', renewed))
  desk.push(claimed)
  assert.deepEqual(desk.answer('accept', 'k2', 'reader', claimed), { hold: 'not opened' })
  const fresh = desk.show('first', claimed)
  assert.deepEqual([fresh.status, fresh.revision, fresh.answer], ['opened', 2, null])
})

test('two pulls of one ticket, and one pull number under two tickets, are two invitations', t => {
  for (const change of [{ pull: '9' }, { ticket: '43' }]) {
    const desk = start(t).restart(), other = { ...back, ...change }, first = desk.show()
    desk.push(other)
    assert.equal(desk.show('first', other).revision, 1)
    desk.push(back)
    assert.deepEqual(desk.show(), { ...first, status: 'recovered' })
  }
})

test('a lost answer is still current for its reader after the grant was renewed, and only a new answer needs the new grant', t => {
  const { restart } = start(t), desk = restart(), renewed = { ...back, grant: 'G2' }
  desk.show()
  desk.lose = true
  assert.deepEqual(desk.answer(), { hold: 'uncertain' })
  desk.push(renewed)
  // Reader and lead must see the same: this answer counts.
  for (const checked of [back, renewed]) {
    const retry = restart().answer('accept', 'k1', 'reader', checked)
    assert.ok('receipt' in retry)
    assert.deepEqual([retry.revision, retry.current], [1, true], checked.grant)
  }
  assert.deepEqual(plain(desk.show('second', renewed)), { status: 'recovered', ...accepted, next: { check: 'result', overdue: false } })
  // Anything else that changed beside the grant ends it.
  for (const field of ['project', 'ticket', 'generation', 'claim', 'pull', 'base', 'head', 'audience', 'reader']) {
    desk.push({ ...renewed, [field]: 'changed' })
    const retry = desk.answer()
    assert.ok('receipt' in retry)
    assert.deepEqual([retry.revision, retry.current], [1, false], field)
  }
  const other = start(t).restart()
  other.show()
  other.push(renewed)
  assert.deepEqual(other.answer(), { hold: 'stale grant' })
  assert.ok('receipt' in other.answer('accept', 'k1', 'reader', renewed))
})

test('an unknown time of the grant or the clock opens and answers nothing', t => {
  for (const until of [NaN, undefined, '90']) {
    const desk = start(t).restart(), unknown = () => desk.edit(state => { state.grantUntilMs = until as number })
    unknown()
    assert.deepEqual(desk.open(), { hold: 'expired grant' })
    desk.edit(state => { state.grantUntilMs = 90 })
    desk.show()
    unknown()
    assert.deepEqual(desk.answer(), { hold: 'expired grant' })
    assert.equal(desk.show().grant, 'expired')
    desk.ms = NaN
    assert.deepEqual([desk.open(), desk.answer()], [{ hold: 'unavailable' }, { hold: 'unavailable' }])
    assert.deepEqual(desk.count(), one)
  }
})

test('a declined invitation stays owed by its owner, and only a person can name another reader', t => {
  const { restart } = start(t), desk = restart(), other = { ...back, reader: 'other', grant: 'G2' }
  desk.show()
  assert.ok('receipt' in desk.answer('decline'))
  const declined = { ...waiting, answer: { choice: 'decline', inTime: 'unknown' } }
  assert.deepEqual(plain(restart(25).show('second')), { status: 'recovered', ...declined, next: { check: 'another reader', overdue: true } })
  for (const claim of ['5', '6']) {
    desk.push({ ...other, claim })
    assert.deepEqual(desk.open('second', { ...other, claim }), { hold: 'another reader' })
  }
  desk.push(back)
  assert.deepEqual(plain(desk.show('second')), { status: 'recovered', ...declined, next: { check: 'another reader', overdue: false } })
  assert.deepEqual(desk.count(), { ...one, answers: 1 })
  // Under a new claim only the same reader can be asked again. The refusal stays in the history.
  const claimed = { ...back, claim: '6' }
  desk.push(claimed)
  assert.deepEqual(plain(desk.show('second', claimed)), { status: 'opened', ...waiting, revision: 2, owner: 'second', next: { check: 'answer', overdue: false } })
})

test('a push ends the old check, keeps it as history, and an earlier head needs a fresh answer', t => {
  const { restart } = start(t), desk = restart(), first = desk.show()
  desk.lose = true
  assert.deepEqual(desk.answer(), { hold: 'uncertain' })
  desk.push(pushed)
  assert.deepEqual(desk.open(), { hold: 'stale head' })
  desk.ms = 30
  const next = desk.show('second', pushed, 40)
  assert.deepEqual(plain(next), { status: 'opened', ...waiting, revision: 2, owner: 'second', dueMs: 40, next: { check: 'answer', overdue: false } })
  assert.equal(next.request_id, first.request_id)
  // The reader learns that the lost answer was saved, and that it is over. It does not count for the new head.
  const old = restart().answer()
  assert.ok('receipt' in old)
  assert.deepEqual([old.revision, old.choice, old.current], [1, 'accept', false])
  assert.deepEqual(restart().answer('accept', 'late'), { hold: 'stale head' })
  assert.equal(desk.show('first', pushed).answer, null)
  const history = desk.edit(({ requests }) => request.read({ project: 'game', transact: (_, run) => run(requests, 'first', 30) }, first.request_id, 1))
  assert.ok(typeof history === 'object')
  assert.deepEqual([history.command?.choice, history.command?.responder], ['accept', 'reader'])

  // Back to the first head. Neither the old answer, its key nor its evidence counts.
  desk.push(back)
  desk.evidence = { result: first.opening, attempt: { key: first.opening, found: { attempt: 'A', disposition: 'Started', events: [] } } }
  const third = desk.show('first', back, 50)
  assert.deepEqual(plain(third), { status: 'opened', ...waiting, revision: 3, dueMs: 50, next: { check: 'answer', overdue: false } })
  const same = desk.answer()
  assert.ok('receipt' in same)
  assert.deepEqual([same.revision, same.current], [1, false])
  assert.equal(desk.show().answer, null)
  const again = desk.answer('accept', 'k3', 'reader', back, 3)
  assert.ok('receipt' in again)
  assert.deepEqual([again.revision, again.current], [3, true])
  assert.deepEqual(desk.count(), { requests: 1, revisions: 3, answers: 2, owners: 3, due: 3 })
})

test('a first answer that was delayed across two pushes does not count for the returned head', t => {
  for (const choice of ['accept', 'decline'] as const) {
    const { restart } = start(t), desk = restart(), seen = desk.show().opening
    desk.push(pushed)
    desk.show('second', pushed)
    desk.push(back)
    const third = desk.show()
    assert.deepEqual([third.revision, third.answer], [3, null])
    // The reader decided on the first invitation, and only now this arrives.
    const late = { choice, key: 'K', opening: seen }
    assert.deepEqual(answerHandoff(restart().as('reader'), back, late), { hold: 'older opening' }, choice)
    assert.deepEqual(answerHandoff(restart().as('reader'), back, { ...late, opening: 'unknown' }), { hold: 'unknown opening' })
    assert.deepEqual(answerHandoff(restart().as('reader'), back, { ...late, opening: ' ' }), { hold: 'invalid' })
    assert.deepEqual(desk.show(), { ...third, status: 'recovered' })
    assert.equal(desk.count().answers, 0)
    // A fresh decision on the third one counts, also under the key that saved nothing.
    const fresh = answerHandoff(restart().as('reader'), back, { ...late, opening: third.opening })
    assert.ok('receipt' in fresh)
    assert.deepEqual([fresh.revision, fresh.choice, fresh.current, desk.show().answer?.choice], [3, choice, true, choice])
    assert.deepEqual(answerHandoff(restart().as('reader'), back, { ...late, opening: third.opening }), fresh)
    assert.deepEqual(answerHandoff(restart().as('reader'), back, late), { hold: 'older opening' })
  }
  // A key that saved an answer once is no answer to another invitation.
  const desk = start(t).restart()
  desk.show()
  assert.ok('receipt' in desk.answer())
  for (const checked of [pushed, back]) {
    desk.push(checked)
    desk.show('first', checked)
  }
  assert.deepEqual(desk.answer('accept', 'k1', 'reader', back, 3), { hold: 'conflict' })
  assert.equal(desk.show().answer, null)
})

test('the owner is never replaced silently, and the reader can answer without the case', t => {
  const { restart } = start(t), desk = restart()
  desk.show()
  // The reader cannot take the case of the lead, and answers anyway.
  const taken = desk.edit(({ routes }) => takeCase({ link: [...routes.values()][0].link, key: 'mine' }, { transact: (link, decide) => decide(routes, { actor: 'reader', allowed: () => true, current: { ...link, open: true } }) }))
  assert.equal(taken, 'taken')
  // The first lead lost the right. The next one sees that and owns nothing.
  desk.leads = new Set(['second', 'third'])
  desk.ms = 25
  assert.deepEqual(plain(desk.show('second')), { status: 'recovered', ...waiting, reassign: true, next: { check: 'answer', overdue: true } })
  assert.ok(typeof desk.reassign('third') === 'object')
  assert.deepEqual(plain(desk.show('second')), { status: 'recovered', ...waiting, owner: 'third', next: { check: 'answer', overdue: true } })
  assert.ok('receipt' in desk.answer())
  // After the answer the Inbox moves nothing. The owed check still shows who has it.
  desk.leads = new Set(['second'])
  assert.equal(desk.reassign('second'), 'stale')
  assert.deepEqual(plain(desk.show('second')), { status: 'recovered', ...accepted, owner: 'third', reassign: true, next: { check: 'result', overdue: true } })
})

test('a process that is killed between the steps leaves all of them or none', async t => {
  for (const [point, status, owner] of [['history', 'opened', 'second'], ['followUp', 'opened', 'second'], ['owner', 'opened', 'second'], ['committed', 'recovered', 'first']] as const) {
    const { restart, steps } = start(t)
    assert.deepEqual(await steps(['first', point]), ['SIGKILL'], point)
    const after = restart()
    assert.deepEqual(after.count(), point === 'committed' ? one : { requests: 0, revisions: 0, answers: 0, owners: 0, due: 0 }, point)
    assert.deepEqual(plain(after.show('second')), { status, ...waiting, owner, next: { check: 'answer', overdue: false } }, point)
    assert.deepEqual(after.count(), one, point)
  }
})

test('a refused owner undoes the opening, and a file with only a part of it is completed visibly', t => {
  const desk = start(t).restart()
  // The Inbox already has a case for the revision that would be opened now.
  desk.show()
  desk.edit(state => { state.requests = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }; state.followUps.clear() })
  assert.deepEqual(desk.open('second'), { hold: 'owner: taken' })
  assert.deepEqual(desk.count(), { requests: 0, revisions: 0, answers: 0, owners: 1, due: 0 })

  const part = start(t).restart()
  const { opening } = part.show()
  part.edit(({ routes }) => routes.clear())
  assert.deepEqual(plain(part.show('second')), { status: 'completed', ...waiting, owner: 'second', next: { check: 'answer', overdue: false } })
  part.edit(({ followUps }) => followUps.clear())
  const due = part.show('first', back, 33)
  assert.deepEqual([due.status, due.owner, due.dueMs, due.opening], ['completed', 'second', 33, opening])
  assert.equal(part.show('first', back, 44).dueMs, 33)
  assert.deepEqual(part.count(), one)
  // After the answer nobody can take the case, so the gap itself is the result.
  assert.ok('receipt' in part.answer())
  part.edit(({ routes }) => routes.clear())
  assert.deepEqual(part.open('second'), { hold: 'owner: stale' })
  part.edit(({ followUps }) => { for (const row of followUps.values()) row.remindAtMs = null })
  assert.deepEqual(part.open('second'), { hold: 'due time' })
  part.edit(({ requests }) => requests.gaps.push('lost'))
  assert.deepEqual([part.open('second'), part.answer('accept', 'k9')], [{ hold: 'unavailable' }, { hold: 'unavailable' }])
})

test('delivered, read, accepted and started stay four facts about one opening', async t => {
  const desk = start(t).restart(), { opening, request_id } = desk.show()
  const origin = { source: 'reviews', channel: 'agents', messageId: opening, digest: request_id, recipient: 'reader', account: 'team', session: 's', targetAttempt: 'reader-1', route: 'local', addressed: true, fromAgent: true }
  let saved: DeliveryState['saved'], observations: Observation[] = [], sent = 0
  const state = (): DeliveryState => ({ lookup: saved ? 'existing' : 'first', saved, origin, current: origin, nowMs: 12, readByMs: 50, readUntilMs: 60, sendUntilMs: 60, hold: false, event: null,
    settings: { channel: 'agents', listener: 'reader', mode: 'sync', locked: true, revision: 1 }, target: 'idle', adapter: { verified: true, ping: true, queue: true, wake: true, steer: true }, observations })
  const post = (operation: 'dispatch' | 'reconcile') => deliver({ ...origin, settingsRevision: 1, operation }, { transact(_, __, decide) {
    const step = decide(state())
    if (step.dispatch) sent++
    if (step.save) saved = step.save
    return step.result
  } })
  post('dispatch')
  assert.equal(saved?.issued?.action, 'wake')
  const see = () => { const { delivery, answer, started, next } = desk.show('second'); return [delivery, answer?.choice ?? null, started, next?.check] }
  const show = (change: Partial<typeof origin> = {}) => { desk.evidence = { ...desk.evidence, delivery: { ...state(), origin: { ...origin, ...change }, observations: [] } } }
  assert.deepEqual(see(), ['unknown', null, 'unknown', 'answer'])
  for (const [fact, receipt] of [[{ kind: 'delivered', atMs: 12 }, 'delivered'], [{ kind: 'consumed', turn: 'T', atMs: 12 }, 'consumed'], [{ kind: 'accepted', turn: 'T', task: 'read it' }, 'consumed']] as const) {
    observations = [{ key: origin, ...fact }]
    post('reconcile')
    show()
    // Even a task that the turn took is not the reader's answer.
    assert.deepEqual(see(), [receipt, null, 'unknown', 'answer'], fact.kind)
  }
  assert.equal(saved?.status.acceptedTask, 'read it')
  for (const change of [{ messageId: 'an older opening' }, { recipient: 'other' }]) {
    show(change)
    assert.equal(see()[0], 'unknown', JSON.stringify(change))
  }
  show()

  // Runner knows the attempt by the opening receipt.
  const runner = new DatabaseSync(':memory:')
  t.after(() => runner.close())
  const payload = { inputHash: 'i', revision: 'H1', limitRef: 'offline', deadlineMs: 50 }, intent = { key: opening, intentDigest: 'i', coordinated: { work: '42', generation: '5', child: opening } }
  const booked = reserveAttempt(intent, runner)
  assert.ok(typeof booked === 'object')
  const { attempt } = booked
  reserveAttempt(intent, runner, { attempt, payload, grant: { ...intent.coordinated, attempt, owned: true, host: true, spend: true, holdsClear: true } })
  const binding = { attempt, route: 'cloud', account: 'team', model: 'M', role: 'review' }
  const look = async (disposition?: 'Queued' | 'Started') => {
    const turn = disposition === 'Started' ? 1 : 0, session: Session = { binding, turns: turn, turnOpen: turn > 0, delivered: [], ...(turn && { session: 's' }) }
    const receipt: Receipt | undefined = disposition && { binding, generation: '5', ...payload, turn, disposition, events: [], ...(turn ? { session: 's' } : { requestRef: 'q' }) }
    const found = await recoverAttempt(opening, 0, { reservations: runner, access: () => 'result', lookup: async () => receipt, async cancel() { assert.fail('reading cancels nothing') },
      sessions: { transact: (_, decide) => decide(structuredClone(session)).result } })
    desk.evidence = { ...desk.evidence, attempt: { key: opening, found } }
  }
  await look()
  assert.deepEqual(see(), ['consumed', null, 'unknown', 'answer'])
  await look('Queued')
  assert.deepEqual(see(), ['consumed', null, 'not started', 'answer'])
  await look('Started')
  assert.deepEqual(see(), ['consumed', null, 'started', 'answer'])
  assert.ok('receipt' in desk.answer())
  assert.deepEqual(see(), ['consumed', 'accept', 'started', 'result'])
  desk.evidence = {}
  assert.deepEqual(see(), ['unknown', 'accept', 'unknown', 'result'])
  // Only this test sent the invitation, once. The handoff has no way to send, start or release.
  assert.equal(sent, 1)
})

test('a stored answer that only another writer could have made is not taken for the reader', t => {
  const desk = start(t).restart(), { request_id } = desk.show()
  const respond = (id: string) => desk.edit(({ requests }) => answers.respond({ project: 'game', transact: (_, run) => run(requests, { kind: 'user', id }) }, { request_id, revision: 1, choice: 'accept', key: 'direct' }))
  assert.equal(respond('other'), 'forbidden')
  assert.ok(typeof respond('reader') === 'object')
  desk.edit(({ requests }) => { requests.history.get(request_id)![0].command!.responder = 'other' })
  assert.deepEqual(desk.open(), { hold: 'unavailable' })
})

type Look = { returns?: CheckedReturn[], grantUntilMs?: number, complete?: boolean, limit?: number }

/**
 * What one person gets after a restart: the real Inbox, over these rows and the ordinary waits together.
 * A host has to join the two pages like this. `readRequestSource` in `request-source.mts` builds its own page and does not show these rows yet.
 */
function look(desk: Desk, actor: string, { returns = [back], grantUntilMs = 90, complete = true, limit = 9 }: Look = {}) {
  const stored = () => Buffer.from(desk.db.prepare('SELECT state FROM saved').get()!.state as Uint8Array)
  const before = stored(), { requests, followUps, routes }: Saved = deserialize(before)
  const memory = serialize({ requests, followUps, routes })
  const owed = owedReviews({
    project: 'game', actor, nowMs: desk.ms, requests, followUps, routes, complete,
    returns: returns.map(current => ({ current, grantUntilMs })),
    mayLead: login => desk.leads.has(login), evidence: () => desk.evidence,
  })
  const waits = listWaits({ transact: (_, run) => run({ project: 'game', user: actor, nowMs: desk.ms, requests, followUps }) })
  const { page } = owed, whole = (part: typeof page | typeof waits) => typeof part === 'string' ? part === 'forbidden' : part.complete
  const rows = [page, waits].flatMap(part => typeof part === 'string' ? [] : part.items)
  const seen = inbox({ projects: ['game'], sources: ['requests'], nowMs: desk.ms, limit },
    { requests: () => ({ complete: whole(page) && whole(waits), items: rows }) })
  assert.ok(seen !== 'denied')
  assert.deepEqual(serialize({ requests, followUps, routes }), memory, 'a read changes nothing in memory')
  assert.deepEqual(stored(), before, 'a read changes nothing in the file')
  return { owed, rows: seen.rows, gaps: seen.gaps, page }
}

/** An empty answer that is complete, or the one of a person without a right here. */
function nothing(seen: ReturnType<typeof look>, page: 'forbidden' | 'empty', message?: string) {
  assert.deepEqual([seen.rows, seen.gaps, seen.owed.items], [[], [], []], message)
  assert.deepEqual(seen.page, page === 'forbidden' ? page : { complete: true, items: [] }, message)
  assert.equal(seen.owed.unseenPushes, 'unknown', message)
}

/** State and next check of each row, without its other facts. */
const steps = ({ owed }: ReturnType<typeof look>) => owed.items.map(item => 'next' in item ? [item.state, item.next.check] : [item.state])
const named = ({ owed }: ReturnType<typeof look>) => owed.items.map(({ ticket, pull }) => [ticket, pull])

/** An ordinary blocking question of the same project, which has nothing to do with a review. */
function askPainter(desk: Desk) {
  desk.edit(({ requests }) => request.open({ project: 'game', transact: (_, run) => run(requests, 'first', 10) }, {
    request_id: 'colour', revision: 1, key: 'c', evidenceHash: 'e', responder: { user: 'painter' },
    question: 'Red?', options: ['yes', 'no'], blocking: true, requiredEffect: { step: 'paint', reason: 'The colour is open' },
  }))
}
function answerPainter(desk: Desk) {
  desk.edit(({ requests }) => answers.respond({ project: 'game', transact: (_, run) => run(requests, { kind: 'user', id: 'painter' }) },
    { request_id: 'colour', revision: 1, choice: 'yes', key: 'c1' }))
}

test('an accepted review stays one row for its reader and its owner until its own result is there', t => {
  const { restart } = start(t), { opening, request_id } = restart().show()
  askPainter(restart())
  assert.deepEqual(look(restart(), 'painter').rows.map(({ link }) => link.object), ['colour'])
  answerPainter(restart())
  assert.ok('receipt' in restart().answer())

  const link = { project: 'game', source: 'requests', object: request_id, revision: 1 }
  for (const ms of [19, 20, 25]) {
    for (const actor of ['reader', 'first', 'reader', 'first']) {
      const seen = look(restart(ms), actor)
      assert.deepEqual(seen.rows, [{ link, ageMs: ms - 10 }], actor + ' at ' + ms)
      assert.deepEqual(seen.gaps, [])
      assert.deepEqual(seen.owed.items, [{
        ticket: '42', pull: '8', head: 'H1', grant: 'current', state: 'pending', link, owner: 'first', reassign: false, dueMs: 20,
        next: { check: 'result', overdue: ms >= 20 },
      }])
    }
  }
  // Another lead has no step while the owner can act. The others have no right here, also if the host says that facts are missing.
  const desk = restart(25)
  nothing(look(desk, 'second'), 'empty')
  for (const actor of ['painter', 'stranger']) for (const complete of [true, false]) nothing(look(desk, actor, { complete }), 'forbidden', actor)

  // A later due time invites nobody again and moves nothing, and a report of another opening clears nothing.
  const before = look(desk, 'reader').owed
  desk.show('second', back, 77)
  desk.evidence = { result: 'another opening' }
  assert.deepEqual(look(desk, 'reader').owed, before)
  // The Inbox cannot move the case after the answer. So every other lead sees it when its owner has lost the right.
  desk.leads = new Set(['second'])
  const [left] = look(desk, 'second').owed.items
  assert.deepEqual(left, { ...before.items[0], reassign: true })

  desk.leads = new Set(['first', 'second'])
  desk.evidence = { result: opening }
  for (const actor of ['reader', 'first', 'second']) nothing(look(desk, actor), 'empty', actor)
})

test('before the answer the Inbox has one row, although two pages name the same invitation', t => {
  const desk = start(t).restart()
  desk.show()
  for (const actor of ['reader', 'first']) {
    const seen = look(desk, actor)
    assert.deepEqual([seen.rows.length, steps(seen)], [1, [['pending', 'answer']]], actor)
  }
})

test('a decline, a refusal by Workflow and an expired grant leave the step with the lead', t => {
  const { restart } = start(t), declined = restart()
  declined.show()
  declined.answer('decline')
  nothing(look(declined, 'reader'), 'empty')
  assert.deepEqual(steps(look(declined, 'first')), [['pending', 'another reader']])

  const desk = start(t).restart(), { opening } = desk.show()
  desk.answer()
  // A draft has no ready notice. That alone is no refusal, so the result is still the next step.
  assert.deepEqual(steps(look(desk, 'reader')), [['pending', 'result']])
  for (const complete of [true, false]) nothing(look(desk, 'reader', { grantUntilMs: 10, complete }), 'forbidden')
  const [expired] = look(desk, 'first', { grantUntilMs: 10 }).owed.items
  assert.deepEqual([expired.grant, steps(look(desk, 'first', { grantUntilMs: 10 }))], ['expired', [['pending', 'result']]])

  const { rows } = look(desk, 'first')
  desk.evidence = { refused: { opening: 'another opening', reason: 'reviewed' } }
  assert.deepEqual(steps(look(desk, 'reader')), [['pending', 'result']])
  desk.evidence = { refused: { opening, reason: 'reviewed' } }
  nothing(look(desk, 'reader'), 'empty')
  const next = { check: 'refusal', overdue: false, refused: 'reviewed' }, refused = look(desk, 'first')
  assert.deepEqual(refused.owed.items.map(item => 'next' in item && item.next), [next])
  assert.deepEqual(refused.rows, rows, 'the link says nothing about the reason')
  // The single handoff has the same step. A result for this opening still ends it.
  assert.deepEqual(desk.show().next, next)
  desk.evidence = { ...desk.evidence, result: opening }
  nothing(look(desk, 'first'), 'empty')
  assert.equal(desk.show().next, null)
})

test('a refusal by Workflow is the step of the lead before an answer and after a decline too', t => {
  const desk = start(t).restart(), { opening } = desk.show(), next = { check: 'refusal', overdue: false, refused: 'reviewed' }
  desk.evidence = { refused: { opening, reason: 'reviewed' } }
  for (const state of ['no answer', 'declined']) {
    if (state === 'declined') desk.answer('decline')
    assert.deepEqual(look(desk, 'first').owed.items.map(item => 'next' in item && item.next), [next], state)
    assert.deepEqual(desk.show().next, next, state)
    assert.deepEqual(look(desk, 'reader').owed.items, [], state)
    // The limit: the list of ordinary waits knows no refusal, so it shows the reader the question until the answer.
    assert.equal(look(desk, 'reader').rows.length, state === 'no answer' ? 1 : 0, state)
  }
  // A result without an acceptance settles nothing.
  desk.evidence = { ...desk.evidence, result: opening }
  assert.deepEqual(desk.show().next, next)
})

test('a refusal that is gone leaves the same invitation, its due time and its answer', t => {
  const desk = start(t).restart(), { opening } = desk.show()
  askPainter(desk)
  desk.ms = 25
  const painter = look(desk, 'painter')
  assert.equal(painter.rows.length, 1)
  for (const check of ['answer', 'result']) {
    if (check === 'result') desk.answer()
    const before = look(desk, 'reader'), single = desk.show()
    assert.deepEqual(steps(before), [['pending', check]])
    desk.evidence = { refused: { opening, reason: 'reviewed' } }
    assert.deepEqual([steps(look(desk, 'first')), look(desk, 'reader').owed.items], [[['pending', 'refusal']], []], check)
    assert.deepEqual(look(desk, 'painter'), painter, 'an unrelated question stays the same')
    desk.evidence = {}
    // A later due time in the next look does not count either.
    assert.deepEqual(desk.show('second', back, 77), single, check)
    assert.deepEqual(look(desk, 'reader'), before, check)
    assert.deepEqual([single.opening, single.dueMs, single.answer?.choice], [opening, 20, check === 'result' ? 'accept' : undefined])
  }
  assert.deepEqual(look(desk, 'painter'), painter)
})

test('a draft whose formal review cannot start is a step of the lead, and this list shows its reader nothing until it can', t => {
  const { restart } = start(t), { opening } = restart().show()
  for (const check of ['answer', 'result']) {
    if (check === 'result') restart().answer()
    const desk = restart(25), answer = desk.show().answer
    // The host has identified this draft. Each look also checks that no saved byte changes.
    desk.evidence = { refused: { opening, reason: 'source' } }
    for (const _ of ['first look', 'second look']) {
      const [item] = look(desk, 'first').owed.items
      assert.deepEqual('next' in item && [item.next, item.dueMs], [{ check: 'refusal', overdue: true, refused: 'source' }, 20], check)
      assert.deepEqual(look(desk, 'reader').owed.items, [], check)
    }
    // Now it is ready, or nobody knows a reason. Nothing is claimed, and the first invitation stands as it was.
    desk.evidence = {}
    const [item] = look(desk, 'reader').owed.items, single = desk.show()
    assert.deepEqual('next' in item && [item.next, item.dueMs], [{ check, overdue: true }, 20], check)
    assert.deepEqual([single.opening, single.dueMs, single.answer], [opening, 20, answer], check)
  }
})

test('a step of the lead is never shown to somebody without that right', t => {
  const desk = start(t).restart()
  desk.show()
  desk.answer('decline')
  desk.leads = new Set(['second'])
  nothing(look(desk, 'reader'), 'empty')
  nothing(look(desk, 'first'), 'forbidden')
  assert.deepEqual(steps(look(desk, 'second')), [['pending', 'another reader']])
})

test('a changed return needs its own invitation, and nothing of an earlier one clears it', t => {
  const desk = start(t).restart(), { opening } = desk.show()
  desk.answer()
  desk.evidence = { result: opening }
  for (const change of [{ head: 'H2' }, { base: 'C' }, { claim: '6' }, { generation: '2' }]) {
    const returns = [{ ...back, ...change }], seen = look(desk, 'first', { returns })
    assert.deepEqual([steps(seen), seen.rows, seen.gaps.length], [[['superseded']], [], 1], JSON.stringify(change))
    assert.deepEqual(named(seen), [['42', '8']])
    nothing(look(desk, 'reader', { returns }), 'empty', JSON.stringify(change))
  }
  // H1, then H2, then H1 again. Each opening was saved, so the result of the first one does not count for the third.
  desk.push(pushed)
  desk.show('first', pushed)
  assert.deepEqual(steps(look(desk, 'first')), [['superseded']])
  desk.push(back)
  desk.show('first', back)
  desk.answer('accept', 'k3', 'reader', back, 3)
  assert.deepEqual(look(desk, 'reader').rows.map(({ link }) => link.revision), [3])
})

test('if nobody opened the head in between, the first opening counts again and the read says what it cannot know', t => {
  const desk = start(t).restart(), { opening } = desk.show()
  desk.answer()
  desk.push(pushed)
  desk.push(back)
  assert.deepEqual(steps(look(desk, 'reader')), [['pending', 'result']])
  desk.evidence = { result: opening }
  nothing(look(desk, 'reader'), 'empty')
})

test('several returns stay apart, and a full page or an unopened return is a gap', t => {
  const desk = start(t).restart(), returns = [back, { ...back, pull: '9' }, { ...back, ticket: '43' }]
  for (const checked of returns.slice(0, 2)) {
    desk.push(checked)
    desk.show('first', checked)
  }
  desk.push(back)
  desk.answer()
  const seen = look(desk, 'first', { returns })
  assert.deepEqual(steps(seen), [['pending', 'result'], ['pending', 'answer'], ['not opened']])
  assert.deepEqual(named(seen), [['42', '8'], ['42', '9'], ['43', '8']])
  assert.deepEqual([seen.rows.length, seen.gaps.length], [2, 1])
  const two = returns.slice(0, 2)
  assert.deepEqual(look(desk, 'reader', { returns: two, limit: 2 }).gaps, [])
  assert.deepEqual(look(desk, 'reader', { returns: two, limit: 1 }).gaps, [{ kind: 'more' }])
  // A host that cut its own list must say so. A reader with a saved invitation then learns that something can be missing.
  for (const actor of ['first', 'reader']) assert.equal(look(desk, actor, { returns: [], complete: false }).gaps.length, 1, actor)
  nothing(look(desk, 'stranger', { returns: [], complete: false }), 'forbidden')
})

test('contradictory facts about one return settle nothing', t => {
  const desk = start(t).restart(), { opening } = desk.show()
  desk.answer()
  desk.evidence = { result: opening }
  for (const returns of [[back, pushed], [pushed, back]]) {
    const lead = look(desk, 'first', { returns }), reader = look(desk, 'reader', { returns })
    assert.deepEqual([steps(lead), lead.gaps.length, steps(reader), reader.gaps.length], [[['contradictory']], 1, [], 1])
    assert.deepEqual(named(lead), [['42', '8']])
  }
  nothing(look(desk, 'first', { returns: [back, back] }), 'empty')
})

test('a lost due time alone or a lost owner alone is unknown', t => {
  for (const [lost, dueMs, owner] of [['followUps', null, 'first'], ['routes', 20, null]] as const) {
    const desk = start(t).restart()
    desk.show()
    desk.answer()
    desk.edit(state => state[lost].clear())
    for (const actor of ['reader', 'first']) {
      const seen = look(desk, actor), [item] = seen.owed.items
      assert.deepEqual([item.state, 'dueMs' in item && item.dueMs, 'owner' in item && item.owner], ['unknown', dueMs, owner], lost + ' for ' + actor)
      assert.equal(seen.gaps.length, 1)
    }
  }
})

test('a return of another project or without a field is a gap and no row', t => {
  const desk = start(t).restart()
  desk.show()
  for (const change of [{ project: 'other' }, { audience: ' ' }]) {
    for (const actor of ['reader', 'first']) {
      const { owed } = look(desk, actor, { returns: [{ ...back, ...change }] })
      assert.deepEqual([owed.items, owed.page], [[], { complete: false, items: [] }], actor + JSON.stringify(change))
    }
  }
})

test('a lost due time, owner, history or clock is a gap of this page and never looks done', t => {
  const desk = start(t).restart()
  desk.show()
  desk.answer()
  desk.edit(({ routes, followUps }) => { routes.clear(); followUps.clear() })
  for (const actor of ['reader', 'first', 'second']) {
    const seen = look(desk, actor), [item] = seen.owed.items
    assert.deepEqual([item.state, 'dueMs' in item && item.dueMs, 'owner' in item && item.owner], ['unknown', null, null], actor)
    assert.ok(typeof seen.page === 'object' && !seen.page.complete, actor)
  }
  const incomplete = { complete: false, items: [] }
  desk.edit(({ requests }) => requests.gaps.push('lost'))
  for (const actor of ['reader', 'first']) assert.deepEqual(look(desk, actor).page, incomplete, actor)
  assert.equal(look(desk, 'stranger').page, 'forbidden')
  desk.edit(({ requests }) => {
    requests.gaps.length = 0
    for (const [entry] of requests.history.values()) entry.command!.responder = 'other'
  })
  for (const actor of ['reader', 'first']) assert.deepEqual(look(desk, actor).page, incomplete, actor)
  // With the whole Request gone, only the saved gap shows that something was there.
  desk.edit(({ requests }) => { requests.history.clear(); requests.gaps.push('lost') })
  assert.deepEqual(look(desk, 'reader').page, incomplete)
  const saved: Saved = desk.edit(state => structuredClone(state))
  const clock = (actor: string) => owedReviews({
    ...saved, project: 'game', actor, nowMs: NaN, complete: true, returns: [{ current: back, grantUntilMs: 90 }],
    mayLead: login => desk.leads.has(login), evidence: () => ({}),
  }).page
  assert.deepEqual(['reader', 'first', 'stranger'].map(clock), ['unavailable', 'unavailable', 'forbidden'])
})
