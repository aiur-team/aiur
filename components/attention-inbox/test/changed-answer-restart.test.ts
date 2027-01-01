// node --test components/attention-inbox/test/changed-answer-restart.test.ts
// Request changes, read, revisions and waits and Inbox takeCase are real. Storage, grants, the clock and the lost notice are simulated.
import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { request, type Authority, type ChangePage, type Project, type ProvisionalChange } from '../../request/request-service/open.ts'
import { request as answers, type Responder } from '../../request/request-service/respond.ts'
import { applyStanding, listWaits, type FollowUp, type WaitAuthority } from '../../request/request-service/waits.ts'
import { revisionCases, takeCase, type Assignment, type CaseStore } from '../src/assignment.ts'
import type { CaseLink } from '../src/inbox.ts'

const project = 'P', coordinators = ['first', 'second']
type Scan = { seen: ProvisionalChange[], complete: boolean, total: number, next?: string }
type Saved = { questions: Project, routes: Map<string, Assignment>, followUps: Map<string, FollowUp>, scan?: Scan }

function found<T>(result: T) {
  assert.ok(typeof result === 'object', String(result))
  return result as Exclude<T, string>
}
const whole = (page: ChangePage) => page.coverage.complete && page.after === undefined && page.next === undefined
const names = (items: readonly ProvisionalChange[]) => items.map(item => item.request_id + item.revision)
const linkOf = ({ reference, revision }: ProvisionalChange): CaseLink => ({ project, source: 'changes', object: reference, revision })

/** One process. It knows only the saved bytes, and wakes counts what left it. */
function start(bytes: Buffer, wakes: string[] = []) {
  const saved: Saved = deserialize(bytes)
  const as = (actor: string): Authority & { project: string } => ({ project, transact: (_, run) => run(saved.questions, actor, 10) })
  const creator = { project, transact: <T>(_: string, run: (questions: Project, responder: Responder) => T) =>
    run(saved.questions, { kind: 'user', id: 'creator' }) }
  const ask = (request_id: string, revision = 1) => found(request.open(as('designer'), {
    request_id, revision, key: request_id + revision, question: 'Which layout?', options: ['compact', 'wide', 'tall'],
    evidenceHash: 'shot', responder: { user: 'creator' }, blocking: false, provisionalOption: 'compact',
  }))
  const answer = (request_id: string, revision: number, choice: string) =>
    found(answers.respond(creator, { request_id, revision, choice, key: request_id + revision + choice }))

  const page = (limit: number, cursor?: string) => found(request.changes(as('second'), { limit, cursor }))
  /** Read up to `pages` pages of one row, starting after the saved position if there is one. */
  function walk(pages: number, from?: Scan): Scan {
    const scan = from ? structuredClone(from) : { seen: [], complete: true, total: 0 }
    for (let count = 0; count < pages && (count === 0 || scan.next !== undefined); count++) {
      const { items, next, total, coverage } = page(1, scan.next)
      scan.seen.push(...items)
      Object.assign(scan, { next, total, complete: scan.complete && coverage.complete })
    }
    return scan
  }
  /** The newest revision still holds this exact answer. */
  function current(item: ProvisionalChange, pinned?: number) {
    const now = found(request.read(as('second'), item.request_id, pinned))
    return now.revision === item.revision && now.evidenceHash === item.evidenceHash &&
      now.command?.command_id === item.command_id && now.command.choice === item.choice
  }

  // The owner is read again inside the lock. Only a control passes an earlier page.
  const store = (actor: string, trusted?: ChangePage): CaseStore => ({
    transact(link, run) {
      const changes = link.source === 'changes'
      const listed = changes ? trusted ?? page(10) : found(request.revisions(as(actor), { limit: 10 }))
      if (!listed.coverage.complete || listed.next !== undefined) return 'unavailable'
      const item = listed.items.find(row => row.reference === link.object)
      return run(saved.routes, { actor, allowed: id => !changes || coordinators.includes(id),
        current: { ...link, revision: item?.revision ?? link.revision, open: !!item, author: item && 'author' in item ? item.author : undefined } })
    },
    notify: ({ handler, link }) => { wakes.push(handler + ' ' + link.object) },
  })
  const take = (actor: string, link: CaseLink, trusted?: ChangePage) => takeCase({ link, key: 'take ' + actor }, store(actor, trusted))
  /** Take every listed answer that is still current. */
  const takeAll = (actor: string, items: readonly ProvisionalChange[]) =>
    items.filter(item => current(item)).map(item => found(take(actor, linkOf(item))).handler + ' ' + item.reference)
  const reviews = (actor: string) => revisionCases(project, request.revisions(as(actor), { limit: 10 }), store(actor))

  const waits: WaitAuthority = { transact: (_, run) => run({ project, user: 'creator', nowMs: 20, requests: saved.questions,
    followUps: saved.followUps, signer: { kind: 'executor', id: 'exec', delegated: true } }) }
  return { saved, as, creator, ask, answer, page, walk, current, take, takeAll, reviews, waits, wakes,
    restart: (calls = wakes) => start(serialize(saved), calls) }
}

/** A1, B1 and C1 are saved. The first coordinator reads A1 and stops. A2 then replaces it, and no notice arrives. */
function interrupted() {
  const first = start(serialize({
    questions: { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }, routes: new Map(), followUps: new Map(),
  } satisfies Saved))
  for (const id of ['A', 'B', 'C']) {
    first.ask(id)
    first.answer(id, 1, 'wide')
  }
  // The designer owns one review. The creator also holds one release, which no standing permission may answer.
  const blocking = { revision: 1, evidenceHash: 'shot', responder: { user: 'creator', executor: 'exec' }, blocking: true }
  found(request.open(first.as('designer'), { ...blocking, request_id: 'mocks', key: 'mocks', question: 'Which mock?', options: [],
    review: { mode: 'multiple', cards: [{ id: 'a', label: 'A' }] }, requiredEffect: { step: 'mock', reason: 'Choose' } }))
  const { optionsHash } = found(request.read(first.as('designer'), 'mocks'))
  found(answers.review(first.creator, { request_id: 'mocks', revision: 1, key: 'mocks', optionsHash,
    review: { likes: [], dislikes: [], notes: 'Bigger map', reviewAgain: true } }))
  const { receipt } = found(request.open(first.as('designer'), { ...blocking, request_id: 'release', key: 'release', question: 'Release?',
    options: ['yes', 'no'], requiredEffect: { step: 'ship', reason: 'sign-off' } }))
  // This permission would answer the question if nothing held it.
  const shown = found(request.read(first.as('designer'), 'release'))
  first.saved.followUps.set(receipt, { kind: 'hold', route: 'reachable', remindAtMs: null, instruction: { kind: 'standing', id: 'routine', project,
    user: 'creator', executor: 'exec', object: 'release', revision: 1, opening: receipt, step: 'ship', evidenceHash: 'shot',
    optionsHash: shown.optionsHash, choice: 'yes', expiresMs: 99 } })

  const before = first.page(10)
  first.saved.scan = first.walk(1)
  assert.deepEqual([names(first.saved.scan.seen), first.saved.scan.next, first.saved.scan.total], [['A1'], 'A', 3])
  first.ask('A', 2)
  const { receipt: lost } = first.answer('A', 2, 'tall')
  assert.ok(first.saved.questions.notifications.delete(lost))
  return { first, second: first.restart(), before, A1: first.saved.scan.seen[0] }
}

test('a full fresh scan after a restart finds the answer that changed behind the saved position', () => {
  const { second, A1 } = interrupted()
  const reviews = second.reviews('designer'), wait = listWaits(second.waits)
  const fresh = second.page(10), [A2] = fresh.items
  assert.ok(whole(fresh))
  assert.deepEqual(names(fresh.items), ['A2', 'B1', 'C1'])
  assert.notEqual(A2.reference, A1.reference)
  assert.equal(second.current(A1), false)
  for (const actor of coordinators) assert.equal(second.take(actor, linkOf(A1)), 'stale')
  const routed = fresh.items.map(item => 'second ' + item.reference)
  assert.deepEqual(second.takeAll('second', fresh.items), routed)

  // Another restart, a retry and the other coordinator add no route and no wake.
  const third = second.restart(), held = third.take('second', linkOf(A2))
  assert.deepEqual(held, second.take('second', linkOf(A2)))
  assert.deepEqual(third.takeAll('second', third.page(10).items), routed)
  assert.equal(third.take('first', linkOf(A2)), 'taken')
  assert.equal(third.take('first', linkOf(A1)), 'stale')
  assert.deepEqual([...third.saved.routes.values()].map(route => route.handler + ' ' + route.link.object), routed)
  assert.deepEqual(third.wakes, routed)

  // The review stays with its author, and the hold still waits for the creator.
  const own = found(reviews)
  assert.deepEqual([own.complete, own.items.length], [true, 1])
  assert.deepEqual(third.reviews('designer'), reviews)
  for (const actor of coordinators) {
    assert.deepEqual(third.reviews(actor), { complete: true, items: [] })
    assert.equal(third.take(actor, own.items[0]), 'denied')
  }
  assert.equal(found(third.take('designer', own.items[0])).handler, 'designer')
  assert.equal(third.take('designer', linkOf(A2)), 'denied')
  const [release] = found(wait).items
  assert.deepEqual([release.object, release.decision, release.fallback], ['release', 'hold', 'stay blocked'])
  assert.equal(applyStanding(third.waits, release), 'hold')
  assert.equal(third.take('second', { project, source: 'changes', object: release.object, revision: 1 }), 'stale')
  assert.deepEqual(listWaits(third.waits), wait)
  assert.equal(found(request.read(third.as('creator'), 'release')).command, undefined)
  // Without the hold, the same permission answers the same question.
  const unheld = third.restart([])
  for (const followUp of unheld.saved.followUps.values()) followUp.kind = 'routine'
  assert.equal(found(applyStanding(unheld.waits, release)).choice, 'yes')
})

test('an answer that changes between the fresh scan and the take is refused, and only its replacement is routed', () => {
  const { second } = interrupted(), fresh = second.page(10), [A2, B1, C1] = fresh.items
  second.ask('B', 2)
  second.answer('B', 2, 'tall')
  // The take reads the owner again. A take that trusts the scan accepts B1.
  assert.equal(second.take('second', linkOf(B1)), 'stale')
  assert.equal(found(second.restart([]).take('second', linkOf(B1), fresh)).handler, 'second')
  assert.deepEqual(second.takeAll('second', fresh.items), [A2, C1].map(item => 'second ' + item.reference))
  const now = second.page(10).items
  assert.deepEqual(names(now), ['A2', 'B2', 'C1'])
  second.takeAll('second', now)
  assert.deepEqual(second.wakes, [A2, C1, now[1]].map(item => 'second ' + item.reference))
})

test('controls: a matching total, an earlier page and a named revision each confirm the wrong answer', () => {
  const { second, before, A1 } = interrupted()
  // Going on from the saved position looks finished: every page is complete and the count equals the total.
  const scan = second.walk(Infinity, second.saved.scan)
  assert.deepEqual([scan.complete, scan.next, scan.seen.length, scan.total], [true, undefined, 3, 3])
  assert.deepEqual(names(scan.seen), ['A1', 'B1', 'C1'])
  second.takeAll('second', scan.seen)
  assert.deepEqual(names(second.page(10).items), ['A2', 'B1', 'C1'])
  assert.deepEqual(second.wakes, scan.seen.slice(1).map(item => 'second ' + item.reference), 'B1 and C1 are routed, and the total alone never reaches A2')

  // A read of the named revision still confirms A1, and only the take refuses it. A take that trusts the earlier page accepts it.
  assert.deepEqual([second.current(A1, 1), second.take('second', linkOf(A1))], [true, 'stale'])
  const control = second.restart([])
  found(control.take('second', linkOf(A1), before))
  assert.deepEqual(control.wakes, ['second ' + A1.reference])
  // With a known gap in the history, nobody can take even a listed answer.
  const gap = second.restart([]), [A2] = gap.page(10).items
  gap.saved.questions.gaps.push('lost')
  assert.deepEqual([gap.take('second', linkOf(A2)), gap.wakes], ['unavailable', []])
})
