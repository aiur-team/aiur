import assert from 'node:assert/strict'
import test from 'node:test'
import { request, type Project, type Authority } from '../../request/request-service/open.ts'
import { request as answers } from '../../request/request-service/respond.ts'
import type { CaseLink } from './inbox.ts'
import { takeCase, type Assignment, type CaseStore } from './assignment.ts'

const link: CaseLink = { project: 'P', source: 'requests', object: 'R', revision: 3 }
const take = { link, key: 'K' }

// Request is real. Simulate a serialized project store, login and notification sink.
function fixture() {
  const project: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const owner: Authority = { transact: (_, decide) => decide(project, 'creator', 100) }
  const open = (revision: number) => request.open(owner, {
    request_id: 'R', revision, key: 'R' + revision, question: 'Release?', evidenceHash: 'E',
    options: ['ship', 'wait'], responder: { user: 'person' }, blocking: true,
    requiredEffect: { step: 'ship', reason: 'permission' },
  })
  for (const n of [1, 2, 3]) assert.equal(typeof open(n), 'object')
  const granted = new Set(['person', 'executor', 'operator'])
  const notices: unknown[] = []
  const state = { saved: new Map<string, Assignment>(), online: true, failure: '', granted, notices }
  function login(actor: string): CaseStore {
    return {
      transact(_, decide) {
        if (!state.online) return 'unavailable'
        const current = request.read(owner, 'R')
        if (typeof current === 'string') return 'unavailable'
        const draft = structuredClone(state.saved)
        const result = decide(draft, {
          actor, allowed: id => granted.has(id), canReassign: actor === 'operator',
          current: { ...link, revision: current.revision, open: !current.command },
        })
        if (state.failure === 'before') throw Error('save failed')
        state.saved = draft
        if (state.failure === 'after') throw Error('reply lost')
        return result
      },
      notify(notice) {
        assert.ok([...state.saved.values()].some(row => row.receipt === notice.receipt))
        notices.push(notice)
      },
    }
  }
  return { project, state, open, login }
}

test('person and Executor contend for one Request in either order. Only the saved handler gets a receipt', () => {
  for (const [first, second] of [['person', 'executor'], ['executor', 'person']]) {
    const { project, state, login } = fixture()
    const before = structuredClone(project)
    const result = takeCase(take, login(first))
    assert.ok(typeof result === 'object')
    assert.equal(result.handler, first)
    assert.ok(result.receipt)
    assert.equal(takeCase(take, login(second)), 'taken')
    assert.equal(takeCase({ ...take, key: 'other' }, login(first)), 'taken')
    state.saved = structuredClone(state.saved)
    assert.deepEqual(takeCase(take, login(first)), result)
    assert.equal(state.saved.size, 1)
    assert.deepEqual(state.notices, [{ link, ...result }])
    assert.deepEqual(project, before)
  }
})

test('a failed save sends nothing and a lost commit reply requires current access before recovery', () => {
  const { state, login } = fixture()
  state.failure = 'before'
  assert.equal(takeCase(take, login('person')), 'uncertain')
  assert.equal(state.saved.size, 0)
  state.failure = 'after'
  assert.equal(takeCase(take, login('person')), 'uncertain')
  state.failure = ''
  state.saved = structuredClone(state.saved)
  const [record] = state.saved.values()
  assert.deepEqual(record.link, link)
  state.granted.delete('person')
  assert.equal(takeCase(take, login('person')), 'denied')
  assert.equal(takeCase(take, login('executor')), 'taken')
  state.granted.add('person')
  assert.deepEqual(takeCase(take, login('person')), { handler: 'person', receipt: record.receipt })
  assert.deepEqual(state.notices, [])
})

test('only a current operator can hand off the exact receipt to an eligible handler', () => {
  const { state, login, project } = fixture()
  const before = structuredClone(project)
  const prior = takeCase(take, login('person'))
  assert.ok(typeof prior === 'object')
  const move = { link, key: 'move', reassign: { receipt: prior.receipt, handler: 'executor' } }
  assert.equal(takeCase(move, login('executor')), 'denied')
  state.granted.delete('executor')
  assert.equal(takeCase(move, login('operator')), 'denied')
  state.granted.add('executor')
  const moved = takeCase(move, login('operator'))
  assert.ok(typeof moved === 'object')
  assert.equal(moved.handler, 'executor')
  assert.notEqual(moved.receipt, prior.receipt)
  state.saved = structuredClone(state.saved)
  assert.deepEqual(takeCase(move, login('operator')), moved)
  assert.equal(takeCase(take, login('person')), 'taken')
  assert.equal(takeCase({ ...move, key: 'other' }, login('operator')), 'stale')
  assert.equal(state.saved.size, 1)
  assert.deepEqual(state.notices, [{ link, ...prior }, { link, ...moved }])
  assert.equal(answers.respond({
    transact: (_, decide) => decide(project, { kind: 'executor', id: 'executor', delegated: false }),
  }, { request_id: 'R', revision: 3, choice: 'ship', key: 'answer' }), 'forbidden')
  assert.deepEqual(project, before)
})

test('a new revision, an actual Command or a silent owner invalidates even a winning retry', () => {
  const { state, login, project, open } = fixture()
  const actor = login('person')
  assert.equal(typeof takeCase(take, actor), 'object')
  state.online = false
  assert.equal(takeCase(take, actor), 'unavailable')
  state.online = true
  assert.equal(typeof open(4), 'object')
  const next = { link: { ...link, revision: 4 }, key: take.key }
  const before = structuredClone(project)
  assert.equal(takeCase(take, actor), 'stale')
  assert.equal(typeof takeCase(next, login('executor')), 'object')
  assert.equal(takeCase(take, actor), 'stale')
  assert.deepEqual(project, before)
  assert.equal(typeof answers.respond({
    transact: (_, decide) => decide(project, { kind: 'user', id: 'person' }),
  }, { request_id: 'R', revision: 4, choice: 'ship', key: 'answer' }), 'object')
  assert.equal(takeCase(next, login('executor')), 'stale')
  assert.equal(state.notices.length, 2)
})

test('INT-12 confines routing to the source scope and keeps identical keys on different cases independent', () => {
  const { state, login } = fixture()
  const person = login('person')
  const prior = takeCase(take, person)
  assert.ok(typeof prior === 'object')
  for (const patch of [{ project: 'Q' }, { source: 'incidents' as const }, { object: 'other' }]) {
    const other = { ...take, link: { ...link, ...patch } }
    assert.equal(takeCase(other, person), 'denied')
    const authorized: CaseStore = {
      transact: (_, decide) => decide(state.saved, {
        current: { ...other.link, open: true }, actor: 'person', allowed: () => true,
      }),
    }
    const assigned = takeCase(other, authorized)
    assert.ok(typeof assigned === 'object')
    assert.notEqual(assigned.receipt, prior.receipt)
    assert.deepEqual(takeCase(other, authorized), assigned)
  }
  assert.equal(state.saved.size, 4)
  assert.deepEqual(state.notices, [{ link, ...prior }])
})

test('an incomplete reference or reassignment is denied before opening a transaction', () => {
  let calls = 0
  const store: CaseStore = { transact() { calls++; return 'unavailable' } }
  for (const input of [{ ...take, link: null }, { ...take, link: { ...link, revision: 0 } },
    { ...take, link: { ...link, object: ' ' } }, { ...take, key: '' },
    { ...take, reassign: { receipt: '', handler: 'executor' } }]) {
    assert.equal(takeCase(input as Parameters<typeof takeCase>[0], store), 'denied')
  }
  assert.equal(calls, 0)
})
