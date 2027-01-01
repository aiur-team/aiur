// Real: commitQueue for each hold and release, one syncQueue reader for each host, and projectPlanning with the pages of its owners.
// Simulated: two hosts with a private copy each, the shared queue and its revision order, late pages and peer reports, logins,
// the clock, a reopened ticket, and the owner who reads the current revision apart from the arriving page. Nothing runs live.
import assert from 'node:assert/strict'
import test from 'node:test'
import { commitQueue, type QueueCommit } from '../../group-queue/src/commit.ts'
import { syncQueue, type QueueAuthority } from '../../group-queue/src/replica.ts'
import { fixture } from '../fixtures/planning.ts'
import { projectPlanning, type PlanningRead } from './planning.ts'

type Head = NonNullable<ReturnType<QueueAuthority['read']>>
type Input = Parameters<typeof syncQueue>[0]
const queue = 'priority', work = (id: string) => 'admitted-' + id, order = ['3', '2', '4']
const withheld = { kind: 'unavailable' }
/** Rank, queue hold, pickup and dependency wait of each queued ticket. Ticket 2 waits for a hidden prerequisite. Ticket 4 depends on finished work only, so it is available. */
const rows = (held: boolean) => [['3', 1, held, false, false], ['2', 2, false, true, true], ['4', 3, false, true, false]]

/** One shared queue. Its first revision holds ticket 3, the second one releases it, and host A holds it again in the third. */
async function shared() {
  const base: PlanningRead & { current: object } = await fixture(), { asOfMs } = base, pages: Head[] = [{
    queue, revision: 'q1', order: order.map(work), holds: [work('3')], weights: { P: 1 }, weeklyBps: {}, accounts: [],
    projects: Object.fromEntries(order.map(id => [work(id), 'P'])),
  }]
  base.queue.data.bindings = order.map(id => ({ work: work(id), ref: base.current.members.find(row => row.id === id)!.ref, generation: 'created' }))
  const head = () => pages.at(-1)!, at = (revision: string) => pages.findIndex(page => page.revision === revision)
  function change(actor: string, kind: 'hold' | 'release') {
    const { revision: expected, projects: _, accounts: __, ...rest } = head()
    const edit: QueueCommit = { ...rest, actor, expected, key: actor + expected, preview: false, change: kind, holds: kind === 'hold' ? [work('3')] : [] }
    const receipt = commitQueue(edit, { transact: (_, decide) => decide({ actor, allowed: () => true, read: head, nextRevision: 'q' + (pages.length + 1),
      receipt: () => undefined, save(_, next) { pages.push({ ...head(), ...next }) } }) })
    assert.ok(typeof receipt === 'object', String(receipt))
  }
  change('B', 'release')
  change('A', 'hold')

  /** One host. `arrives` is the page that reaches it, or nothing. Each call is a restart, so only its private copy is left, as text. */
  function host(actor: string) {
    let disk: string | undefined
    return (arrives?: Head, more: Partial<Input> = {}) => {
      const answer = syncQueue({ queue, actor, work: work('3'), peers: ['A', 'B'], nowMs: asOfMs, maxAgeMs: 12, ...more }, {
        actor, allowed: () => true, read: () => disk && JSON.parse(disk), save(_, state) { disk = JSON.stringify(state) },
      }, !arrives ? undefined : { actor, allowed: () => true, read: () => arrives,
        compare: (a, b) => at(a) < 0 || at(b) < 0 ? undefined : at(a) - at(b) })
      assert.ok(typeof answer === 'object', String(answer))
      return answer
    }
  }
  /** The board of a host. Every other page is current. `pin` comes from the queue's owner and never from the arriving page. */
  function board({ head: arrived }: { head?: PlanningRead['queue']['data']['head'] }, pin = head().revision, read: PlanningRead = base) {
    const answer = projectPlanning({ ...read, current: { ...read.current!, queueRevision: pin },
      queue: { ...read.queue, data: { ...read.queue.data, head: arrived! } } })
    return answer.kind === 'ready' ? answer.sections.plan.map(row => [row.id, row.qpos, row.queueHeld === true, row.pickup, row.blocked === true]) : answer
  }
  return { base, host, board, change, head, pages }
}

test('a late release reads as free on a new host, and the board withholds it until the current page arrives', async () => {
  const { host, board, pages: [q1, q2, q3] } = await shared(), a = host('A'), b = host('B')
  const first = a(q3)
  assert.deepEqual([first.eligibility, board(first)], ['held', rows(true)])

  // B has no copy of its own, so it cannot know that the release is old.
  const late = b(q2)
  assert.deepEqual([late.eligibility, late.head?.revision, board(late)], ['free', 'q2', withheld])
  const fresh = b(q3)
  assert.deepEqual([fresh.eligibility, board(fresh)], ['held', rows(true)])
  assert.deepEqual(fresh.head, first.head)

  // From now on both hosts know better. An old page, the release under an unknown or the current name, or silence is no answer.
  for (const read of [a, b]) {
    for (const arrives of [q2, q1, { ...q2, revision: 'unknown' }, { ...q2, revision: 'q3' }, undefined]) {
      const old = read(arrives)
      assert.deepEqual([old.eligibility, old.head, board(old)], ['unknown', undefined, withheld], arrives?.revision)
    }
    assert.deepEqual(board(read(q3)), rows(true))
  }
})

test('the page of another queue with the same revision name reaches no host and no board', async () => {
  const { host, board, pages: [, , q3] } = await shared(), other = { ...q3, queue: 'other' }
  const answer = host('B')(other)
  assert.deepEqual([answer.eligibility, answer.head], ['unknown', undefined])
  assert.deepEqual([board({ head: q3 }), board({ head: other })], [rows(true), withheld])
})

test('control: a board that takes its pin from the arriving page shows the held ticket as free', async () => {
  const { host, board, pages: [, q2] } = await shared(), late = host('B')(q2)
  assert.deepEqual(board(late, late.head!.revision), rows(false))
  assert.deepEqual(board(late), withheld)
})

test('a late report of a peer about the release changes neither the hold nor the rank', async () => {
  const { base: { asOfMs }, host, board, pages: [, , q3] } = await shared(), a = host('A')
  const report = (revision: string, observedMs: number) => ({ queue, peer: 'B', revision, observedMs })
  const answer = a(q3, { reports: [report('q2', asOfMs - 1)] })
  assert.deepEqual([answer.eligibility, answer.peers[1].state, board(answer)], ['held', 'pending', rows(true)])
  const caught = a(q3, { reports: [report('q3', asOfMs), report('q2', asOfMs - 2)] })
  assert.deepEqual([caught.eligibility, caught.peers[1].state, board(caught)], ['held', 'applied', rows(true)])
})

test('only a new release frees the ticket, and no queue hold does not mean ready for pickup', async () => {
  const { host, board, change, head, pages: [, , q3] } = await shared(), a = host('A'), b = host('B'), before = a(q3)
  change('A', 'release')
  // A board of two revisions is withheld in both directions.
  const after = b(head())
  assert.deepEqual([board(before), board(after, 'q3')], [withheld, withheld])
  assert.deepEqual([after.eligibility, board(after), board(a(head()))], ['free', rows(false), rows(false)])
})

test('a reopened ticket needs every binding again, which keeps its rank and its hold', async () => {
  const { base, host, board, pages: [, , q3] } = await shared(), answer = host('B')(q3)
  const { ref } = base.current.members.find(row => row.id === '3')!
  const again = <T extends object>(list: readonly T[], own: (row: T) => boolean) => list.map(row => own(row) ? { ...row, generation: 'reopened' } : row)
  const byId = (row: { id: string }) => row.id === '3', byRef = (row: { ref: string }) => row.ref === ref
  const owners: Record<string, (next: PlanningRead) => void> = {
    members: next => { next.current!.members = again(next.current!.members, byId) },
    tracker: next => { next.tracker.data = again(next.tracker.data, byRef) },
    activity: next => { next.activity.data.tickets = again(next.activity.data.tickets, byId) },
    order: next => { next.order.data.bindings = again(next.order.data.bindings, byId) },
    queue: next => { next.queue.data.bindings = again(next.queue.data.bindings, byRef) },
  }
  const reopened = (old?: string) => {
    const next = structuredClone<PlanningRead>(base)
    for (const [name, bind] of Object.entries(owners)) if (name !== old) bind(next)
    return board(answer, 'q3', next)
  }
  assert.deepEqual(reopened(), rows(true))
  for (const old of Object.keys(owners)) assert.deepEqual(reopened(old), withheld, old)
})
