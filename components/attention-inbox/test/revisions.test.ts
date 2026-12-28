import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { request, type Authority, type Project } from '../../request/request-service/open.ts'
import { request as responses, type Response } from '../../request/request-service/respond.ts'
import { advance, type Step } from '../../group-workflow/graph.ts'
import { inbox } from '../src/inbox.ts'
import { takeCase, revisionCases, type Assignment, type CaseStore } from '../src/assignment.ts'

function records() {
  const questions: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  return { questions, routes: new Map<string, Assignment>() }
}

// Simulate a project transaction, current grants and one delivery per post-commit hint.
function host(saved = records(), wakes: string[] = []) {
  const grants = new Set(['creator', 'author', 'editor'])
  const allowed = (id: string) => grants.has(id)
  const reader = (actor: string): Authority & { project: string } => ({
    project: 'P',
    transact: (_, run) => allowed(actor) ? run(saved.questions, actor, 10) : 'forbidden',
  })
  const work = (actor: string) => request.revisions(reader(actor), { limit: 10 })
  function store(actor: string, loseReply = false): CaseStore {
    return {
      transact(link, run) {
        if (!allowed(actor) || link.project !== 'P') return 'denied'
        const page = work(actor)
        if (typeof page === 'string' || page.next) return 'unavailable'
        const item = page.items.find(row => row.reference === link.object)
        return run(saved.routes, { actor, allowed, canReassign: actor === 'creator',
          current: { ...link, revision: item?.revision ?? link.revision, open: !!item, author: item?.author } })
      },
      notify(notice) {
        wakes.push(notice.receipt)
        if (loseReply) throw Error('reply lost after the handler was notified')
      },
    }
  }
  const ask = (request_id: string, revision: number) => request.open(reader('author'), {
    request_id, revision, key: request_id + revision, question: 'Use preview?', evidenceHash: 'same bytes',
    blocking: true, requiredEffect: { step: 'ship', reason: 'sign-off' },
    options: ['approve', 'revise'], responder: { user: 'creator' },
  })
  const answer = (input: Response) => responses.respond({
    transact: (_, run) => run(saved.questions, { kind: 'user', id: 'creator' }),
  }, input)
  const view = (actor: string, page: ReturnType<typeof work> = work(actor)) =>
    inbox({ projects: ['P'], sources: ['revisions'], nowMs: 20, limit: 5 },
      { revisions: project => revisionCases(project, page, store(actor)) })
  const restart = () => host(deserialize(serialize(saved)), wakes)
  const writes = () => [saved.questions.notifications.size, saved.routes.size, wakes.length]
  return { creator: reader('creator'), work, answer, ask, store, view, restart, grants, writes, saved }
}

function ready(reader: Authority) {
  const decisions = ['A', 'B'].map(id => request.read(reader, id))
  const gates: Step[] = decisions.map((result, index) => ({
    id: ['A', 'B'][index], kind: 'decision', by: { id: 'creator' }, retries: 0, needs: [],
    instructions: typeof result === 'string' ? 'unconfirmed'
      : JSON.stringify([result.revision, result.evidenceHash, result.requiredEffect?.step]),
  }))
  const task = (id: string, needs: string[]): Step =>
    ({ id, needs, kind: 'work', by: { id: 'worker' }, retries: 0, instructions: id })
  const input = { steps: [...gates, task('ship', ['A', 'B']), task('audio', [])], available: new Set(['worker']) }
  const plan = advance(input)
  assert.equal(plan.error, undefined)
  const receipts = decisions.flatMap(result =>
    typeof result === 'object' && result.command?.choice === 'approve' && result.requiredEffect?.step === 'ship'
      ? [{ step: result.request_id, by: result.command.responder, definition: plan.definition }] : [])
  const next = advance({ ...input, receipts })
  assert.equal(next.error, undefined)
  return next.ready
}

test('a fresh reader finds B1 with its handler until only B2 needs a creator decision', () => {
  let session = host()
  const noWork = { rows: [], gaps: [] }
  function check(open: string[], handler?: string, steps = ['audio']) {
    const pending = request.list(session.creator, { limit: 5 })
    assert.ok(typeof pending === 'object')
    assert.deepEqual(pending.items.map(x => x.request_id + x.revision), open)
    const page = session.work('author')
    assert.ok(typeof page === 'object')
    assert.deepEqual(page.items.map(row => row.request_id), handler ? ['B'] : [])
    for (const actor of ['creator', 'author', 'editor']) {
      assert.deepEqual(session.view(actor), actor !== handler ? noWork : {
        rows: [{ link: { project: 'P', source: 'revisions', object: page.items[0].reference, revision: 1 }, ageMs: null }], gaps: [],
      })
    }
    assert.deepEqual(ready(session.creator), steps)
    return page
  }
  session.ask('A', 1)
  session.ask('B', 1)
  check(['A1', 'B1'])
  session.answer({ request_id: 'A', revision: 1, key: 'a', choice: 'approve' })
  check(['B1'])
  const revise = { request_id: 'B', revision: 1, key: 'b', choice: 'revise' }
  const command = session.answer(revise)
  assert.ok(typeof command === 'object')
  const page = check([], 'author'), [item] = page.items
  assert.deepEqual([item.command_id, item.evidenceHash, item.step], [command.command_id, 'same bytes', 'ship'])
  const author = session.view('author')
  assert.ok(typeof author === 'object')
  const claim = { link: author.rows[0].link, key: 'claim' }
  assert.equal(takeCase(claim, session.store('editor')), 'denied')
  const initial = takeCase(claim, session.store('author'))
  assert.ok(typeof initial === 'object')
  check([], 'author')
  const handoff = { link: claim.link, key: 'handoff', reassign: { handler: 'editor', receipt: initial.receipt } }
  assert.equal(takeCase(handoff, session.store('creator', true)), 'uncertain')
  check([], 'editor')
  session = session.restart()
  assert.deepEqual(check([], 'editor'), page)
  const recovered = takeCase(handoff, session.store('creator'))
  assert.ok(typeof recovered === 'object' && recovered.handler === 'editor')
  assert.deepEqual(session.answer(revise), command)
  assert.deepEqual(session.writes(), [4, 1, 2])
  assert.equal(session.view('guest'), 'denied')
  session.grants.delete('editor')
  assert.equal(session.view('editor', page), 'denied')
  assert.equal(takeCase(handoff, session.store('creator')), 'denied')
  session.grants.add('editor')
  session.saved.questions.gaps.push('missing')
  assert.deepEqual(ready(session.creator), ['audio'])
  assert.deepEqual(session.view('editor', page), { rows: [], gaps: [{ kind: 'source', project: 'P', source: 'revisions' }] })
  assert.equal(takeCase(handoff, session.store('creator')), 'unavailable')
  session.saved.questions.gaps.length = 0
  check([], 'editor')
  session.ask('B', 2)
  check(['B2'])
  assert.deepEqual(session.answer(revise), command)
  assert.equal(session.answer({ ...revise, key: 'late', choice: 'approve' }), 'stale')
  assert.equal(takeCase(handoff, session.store('creator')), 'stale')
  assert.deepEqual(session.view('editor', page), { rows: [], gaps: [{ kind: 'source', project: 'P', source: 'revisions' }] })
  check(['B2'])
  session.answer({ ...revise, revision: 2, key: 'b2', choice: 'approve' })
  check([], undefined, ['audio', 'ship'])
  assert.deepEqual(session.writes(), [6, 1, 2])
})

test('a forwarded revision cannot bypass the current handler, even with access to the question', () => {
  const link = { project: 'P', source: 'revisions' as const, object: 'B1', revision: 1 }
  const query = { projects: ['P'], sources: ['requests', 'revisions'], nowMs: 1, limit: 5 } as const
  const copy = { ...link, proven: true, open: true, createdMs: 1 }
  const requests = () => ({ complete: true, items: [copy] })
  assert.deepEqual(inbox(query, { requests, revisions: () => ({ complete: true, items: [] }) }),
    { rows: [], gaps: [{ kind: 'source', project: 'P', source: 'requests' }] })
  assert.deepEqual(inbox(query, { requests, revisions: () => 'forbidden' }), { rows: [], gaps: [] })
})
