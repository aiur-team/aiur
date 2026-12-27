import assert from 'node:assert/strict'
import test from 'node:test'
import { request as service, type Authority, type Project, type Question } from './open.ts'
import { request, type Command, type Responder, type Response, type ResponseAuthority } from './respond.ts'

const layout: Question = {
  request_id: 'R-15', revision: 1, key: 'layout-1', question: 'Which layout?', options: ['compact', 'wide'],
  evidenceHash: 'mock-1', responder: { user: 'owner' }, blocking: false, provisionalOption: 'wide',
}
const second = { ...layout, revision: 2, key: 'layout-2', evidenceHash: 'mock-2' }
const shared = { ...second, responder: { user: 'owner', executor: 'exec' } }
const answer: Response = { request_id: 'R-15', revision: 2, choice: 'compact', key: 'k1' }
const owner: Responder = { kind: 'user', id: 'owner' }
const exec: Responder = { kind: 'executor', id: 'exec', delegated: true }

// One simulated writer. Each client sees the saved project, and a failed commit saves nothing.
function fixture(...questions: Question[]) {
  let saved: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const f = {
    loseCommit: false, gaps: (gaps: string[]) => { saved.gaps = gaps }, saved: () => saved,
    as: (responder: Responder): ResponseAuthority => ({ transact(permission, decide) {
      assert.equal(permission, 'request:respond')
      const draft = structuredClone(saved), result = decide(draft, structuredClone(responder))
      if (f.loseCommit) throw new Error('disk full')
      saved = draft
      return result
    } }),
    read: (revision?: number) => {
      const shown = service.read(opener, 'R-15', revision)
      assert.ok(typeof shown === 'object')
      return shown
    },
  }
  const opener: Authority = { transact: (_, decide) => decide(saved, 'agent', 100) }
  for (const question of questions) assert.equal(typeof service.open(opener, question), 'object')
  saved.notifications.clear()
  return f
}
function accepted(result: ReturnType<typeof request.respond>): Command {
  assert.ok(typeof result === 'object', String(result))
  return result
}

test('the owner answers revision 2 twice and gets one Command', () => {
  const f = fixture(layout, second)
  assert.equal(f.read().command, undefined, 'a provisional option is not a Command')
  const command = accepted(request.respond(f.as(owner), answer))
  assert.deepEqual({ ...command, command_id: '', receipt: '' },
    { command_id: '', request_id: 'R-15', revision: 2, choice: 'compact', responder: 'owner', receipt: '' })
  assert.ok(command.command_id && command.receipt && command.command_id !== command.receipt)
  assert.deepEqual(request.respond(f.as(owner), { ...answer }), command)
  const { request_id, revision, ...stored } = command
  assert.deepEqual(f.read().command, stored)
  assert.deepEqual([...f.saved().notifications], [[command.receipt, { request_id, revision, receipt: command.receipt }]])
  for (const change of [{ choice: 'wide' }, { key: 'k2' }]) assert.equal(request.respond(f.as(owner), { ...answer, ...change }), 'conflict')
  assert.equal(f.saved().notifications.size, 1)
})

test('only the named user or a currently delegated Executor can answer', () => {
  const userOnly = fixture(layout, second)
  assert.equal(request.respond(userOnly.as(exec), answer), 'forbidden')
  const f = fixture(layout, shared)
  for (const responder of [{ ...exec, delegated: false }, { ...exec, id: 'other' }, { ...exec, id: 'owner' }, { kind: 'user', id: 'exec' },
    { kind: 'user', id: 'other' }, { kind: 'agent', id: 'owner' }, { kind: 'agent', id: 'exec', delegated: true }] as Responder[]) {
    assert.equal(request.respond(f.as(responder), answer), 'forbidden')
    assert.equal(request.respond(f.as(responder), { ...answer, revision: 9 }), 'forbidden')
  }
  assert.equal(f.read().command, undefined)
  assert.equal(f.saved().notifications.size, 0)
  assert.equal(accepted(request.respond(f.as(exec), answer)).responder, 'exec')
})

test('the first of two clients wins and the other gets a conflict', () => {
  for (const [first, last] of [[owner, exec], [exec, owner]]) {
    const f = fixture(layout, shared)
    const winner = accepted(request.respond(f.as(first), answer))
    // Even the same key and choice belong to one responder.
    for (const key of ['k1', 'k2']) assert.equal(request.respond(f.as(last), { ...answer, key }), 'conflict')
    assert.equal(f.read().command?.command_id, winner.command_id)
    assert.equal(f.saved().notifications.size, 1)
  }
})

test('a revoked Executor cannot recover its receipt, and the user still reads the Command', () => {
  const f = fixture(layout, shared)
  const command = accepted(request.respond(f.as(exec), answer))
  assert.equal(request.respond(f.as({ ...exec, delegated: false }), answer), 'forbidden')
  assert.equal(f.read().command?.command_id, command.command_id)
  assert.equal(f.saved().notifications.size, 1)
})

test('an answer covers one revision and an old one cannot be answered', () => {
  const f = fixture(layout)
  const first = accepted(request.respond(f.as(owner), { ...answer, revision: 1 }))
  const g = fixture(layout, second)
  assert.equal(request.respond(g.as(owner), { ...answer, revision: 1 }), 'stale')
  assert.equal(request.respond(g.as(owner), { ...answer, revision: 3 }), 'stale')
  service.open({ transact: (_, decide) => decide(f.saved(), 'agent', 200) }, second)
  assert.equal(f.read().command, undefined, 'the changed mockup is undecided')
  assert.deepEqual(request.respond(f.as(owner), { ...answer, revision: 1 }), first)
  assert.equal(request.respond(f.as(owner), answer), 'conflict', 'a used key cannot answer another revision')
  assert.notEqual(accepted(request.respond(f.as(owner), { ...answer, key: 'k2' })).command_id, first.command_id)
  assert.equal(request.respond(f.as(owner), answer), 'conflict', 'the old key does not match the new receipt either')
})

test('a missing revision is stale only with a fresh key and complete history', () => {
  const f = fixture(layout)
  const first = { ...answer, revision: 1 }
  const command = accepted(request.respond(f.as(owner), first))
  const fresh = { ...answer, key: 'k2' }
  for (const missing of [true, false]) {
    f.gaps(missing ? ['missing page'] : [])
    assert.equal(request.respond(f.as(exec), fresh), 'forbidden')
    assert.deepEqual(request.respond(f.as(owner), first), command)
    assert.equal(request.respond(f.as(owner), fresh), missing ? 'unavailable' : 'stale')
    assert.equal(request.respond(f.as(owner), answer), 'conflict')
  }
  assert.equal(f.saved().notifications.size, 1)
})

test('a failed commit leaves nothing and the same key then succeeds once', () => {
  const f = fixture(layout, second)
  f.loseCommit = true
  assert.throws(() => request.respond(f.as(owner), answer), /disk full/)
  assert.deepEqual([f.read().command, f.saved().notifications.size], [undefined, 0])
  f.loseCommit = false
  const command = accepted(request.respond(f.as(owner), answer))
  f.gaps(['missing page'])
  assert.deepEqual(request.respond(f.as(owner), answer), command)
  const partial = fixture(layout, second)
  partial.gaps(['missing page'])
  assert.equal(request.respond(partial.as(owner), answer), 'unavailable')
})

test('malformed, unlisted and extended answers record nothing', () => {
  const f = fixture(layout, second)
  const { key, ...keyless } = answer
  const bad: unknown[] = [null, undefined, 'compact', {}, keyless, { ...answer, provisional: true }, { ...answer, release: true }, { ...answer, responder: 'owner' }]
  for (const change of [{ choice: 'Compact' }, { choice: 'compact and release' }, { choice: ' ' }, { choice: 1 }, { key: ' ' }, { key: 1 }, { request_id: '' },
    { request_id: 1 }, { revision: 0 }, { revision: 1.5 }, { revision: '2' }]) bad.push({ ...answer, ...change })
  for (const input of bad) assert.equal(request.respond(f.as(owner), input as Response), 'invalid', JSON.stringify(input))
  assert.equal(request.respond(f.as(owner), { ...answer, request_id: 'R-16' }), 'unavailable')
  f.saved().history.set('damaged', [])
  assert.equal(request.respond(f.as(owner), { ...answer, request_id: 'damaged' }), 'unavailable')
  assert.equal(f.read().command, undefined)
  assert.equal(f.saved().notifications.size, 0)
})
