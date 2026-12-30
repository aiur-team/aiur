import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveCommand } from '../../cli/commands.ts'
import { invokeCommand } from '../../cli/invoke.ts'
import { emitResult } from '../../cli/output.ts'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import { bindRequestReads, requestCommands, type RequestViewer } from './cli.ts'
import { request as answers } from './respond.ts'
import { request, type Authority, type Project } from './open.ts'

const selected = requestCommands
const scope = { project: 'sample', actor: 'reader', grant: 'private-grant' }

function fixture() {
  const state: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const direct: Authority = { transact: (_, decide) => decide(state, scope.actor, 10) }
  function open(id: string, revision = 1) {
    const receipt = request.open(direct, {
      request_id: id, revision, key: 'opening-key-' + id + revision, evidenceHash: 'preview-' + revision,
      question: 'Proceed with ' + id + '?', options: ['approve', 'revise'], blocking: true,
      requiredEffect: { step: 'implement', reason: 'review' }, responder: { user: 'creator' },
    })
    assert.equal(typeof receipt, 'object')
  }
  for (const id of ['layout', 'design', 'sound']) open(id)
  const audit = { reads: 0, lookups: 0, active: true, as: scope.actor }
  const viewer: RequestViewer = {
    ...scope, revision: 'read-generation-1',
    transact(permission, decide) {
      assert.equal(permission, 'request:read')
      audit.reads++
      return audit.active ? decide(state, audit.as, 10) : 'forbidden'
    },
  }
  const lookup = bindRequestReads(() => {
    audit.lookups++
    return audit.active ? viewer : undefined
  })
  async function run(...args: string[]) {
    const argv = ['request', ...args, '--json']
    const response = await invokeCommand({ selected, validateOperation, scope, argv, lookup })
    let output = ''
    const stdout = { write: (s: string) => { output += s } }
    const stderr = { write: (s: string) => assert.fail(s) }
    assert.equal(emitResult({ ...response, stdout, stderr }), response.status)
    assert.deepEqual(JSON.parse(output), response.outcome)
    return response.outcome
  }
  return { state, direct, open, viewer, audit, lookup, run }
}

test('selected Request commands list only read operations and reject caller-supplied authority before dispatch', async () => {
  const { run, audit, lookup } = fixture()
  const words = ['request']
  const help = resolveCommand({ selected, validateOperation, words, help: true })
  assert.equal(help.kind, 'help')
  assert.deepEqual(help.commands.map(c => [c.operation, c.owner, c.effect, c.path]), [
    ['request.list', 'request-service', 'read', ['request', 'list']],
    ['request.read', 'request-service', 'read', ['request', 'show']],
  ])
  assert.equal(resolveCommand({ selected: [], validateOperation, words, help: true }).kind, 'unknown')
  assert.equal(lookup('request.respond'), undefined)
  for (const args of [
    ['show'], ['show', '--id', 'design', '--revision', '1.5'], ['list'], ['respond', '--choice', 'revise'],
    ...['project', 'grant', 'actor', 'key', 'choice'].map(f => ['show', '--id', 'design', '--' + f, 'x']),
  ]) assert.deepEqual(await run(...args), { ok: false, code: 'usage' })
  assert.equal(audit.lookups, 0)
})

test('a page only finds unanswered revisions and show reads the same revision as the owner', async () => {
  const { state, direct, open, run } = fixture()
  const first = await run('list', '--limit', '1')
  assert.ok(first.ok)
  const { next, ...page } = first.value as { next: string }
  assert.deepEqual(page, { items: [{ request_id: 'design', revision: 1, createdMs: 10 }], coverage: { complete: true, gaps: [] } })
  assert.doesNotMatch(next, /sample|reader|private-grant|read-generation/)
  const show = ['show', '--id', 'design']
  assert.deepEqual(await run(...show), { ok: true, value: request.read(direct, 'design') })
  // A different client recorded a decision while this reader was paging.
  state.history.get('design')![0].command = { command_id: 'c1', choice: 'revise', responder: 'creator', receipt: 'r1' }
  assert.deepEqual(await run('list', '--limit', '2', '--cursor', next),
    { ok: true, value: request.list(direct, { unresolved: true, limit: 2 }) })
  open('design', 2)
  const snapshot = structuredClone(state)
  for (const revision of [1, 2]) {
    const result = await run(...show, '--revision', String(revision))
    assert.deepEqual(result, { ok: true, value: request.read(direct, 'design', revision) })
    assert.doesNotMatch(JSON.stringify(result), /opening-key|private-grant|submission/)
  }
  assert.deepEqual(await run(...show), { ok: true, value: request.read(direct, 'design', 2) })
  assert.deepEqual(await run('list', '--limit', '3'), { ok: true, value: request.list(direct, { limit: 3 }) })
  assert.deepEqual(state, snapshot)
})

test('gaps remain visible on discovery and never turn an unavailable revision into an approval', async () => {
  const { run, direct, state } = fixture()
  state.gaps.push('journal')
  assert.deepEqual(await run('list', '--limit', '3'), { ok: true, value: request.list(direct, { limit: 3 }) })
  assert.deepEqual(await run('show', '--id', 'layout'), { ok: false, code: 'unavailable' })
  for (const args of [['list', '--limit', '0'], ['show', '--id', ' '], ['show', '--id', 'layout', '--revision', '0']]) {
    assert.deepEqual(await run(...args), { ok: false, code: 'invalid' })
  }
})

test('page tokens cannot continue under another project, actor or access generation', async () => {
  const { run, viewer, audit } = fixture()
  const first = await run('list', '--limit', '1')
  assert.ok(first.ok)
  const { next } = first.value as { next: string }
  for (const change of [{ project: 'other' }, { actor: 'other' }, { revision: 'read-generation-2' }]) {
    const lookup = bindRequestReads(() => ({ ...viewer, ...change }))
    const argv = ['request', 'list', '--limit', '1', '--cursor', next]
    const result = await invokeCommand({ selected, validateOperation, scope: { ...scope, ...change }, lookup, argv })
    assert.deepEqual(result.outcome, { ok: false, code: 'invalid' })
  }
  assert.deepEqual(await run('list', '--limit', '1', '--cursor', 'design'), { ok: false, code: 'invalid' })
  assert.equal(audit.reads, 1)
})

test('a cached binding revalidates the exact viewer and live read permission on every invocation', async () => {
  const { audit, lookup } = fixture()
  const denied = { ok: false, code: 'forbidden' }
  for (const command of selected) {
    const binding = lookup(command.cli.entryRef)!
    const owner = await binding.load()
    const input = command.operation === 'request.read' ? { id: 'design' } : { limit: 1 }
    audit.active = true
    assert.ok((await owner.invoke(input, scope)).ok)
    for (const mismatch of [{ actor: ['reader', 'other'] }, { actor: 'other' }, { project: 'other' }, { grant: 'other' }]) {
      assert.deepEqual(await owner.invoke(input, { ...scope, ...mismatch }), denied)
    }
    audit.as = 'other'
    assert.deepEqual(await owner.invoke(input, scope), denied)
    audit.as = scope.actor
    audit.active = false
    assert.deepEqual(await owner.invoke(input, scope), denied)
  }
})

test('an access change during the transaction discards the entire result before output', async () => {
  const { state, viewer } = fixture()
  let revision = viewer.revision
  const lookup = bindRequestReads(() => ({
    ...viewer,
    get revision() { return revision },
    transact(_, decide) {
      const value = decide(state, scope.actor, 10)
      revision += '-revoked'
      return value
    },
  }))
  for (const args of [['list', '--limit', '1'], ['show', '--id', 'layout']]) {
    const argv = ['request', ...args, '--json']
    const result = await invokeCommand({ selected, validateOperation, scope, lookup, argv })
    assert.deepEqual(result.outcome, { ok: false, code: 'forbidden' })
  }
})

test('show returns the exact review, including negative reasons and no invented choice', async () => {
  const { state, direct, run, audit } = fixture()
  const reader = { ...direct, project: scope.project }
  const id = { request_id: 'deck', revision: 1 }
  const cards = [{ id: 'a', label: 'Left' }, { id: 'b', label: 'Right' }]
  const open = request.open(reader, { ...id, key: 'secret-open', question: 'Try these?', blocking: true,
    requiredEffect: { step: 'mock', reason: 'Review' }, responder: { user: 'creator' },
    evidenceHash: 'cards-v1', options: [], review: { mode: 'multiple', cards } })
  assert.equal(typeof open, 'object')
  const card = request.read(reader, 'deck')
  assert.ok(typeof card === 'object')
  const args = ['show', '--id', 'deck', '--revision', '1']
  assert.deepEqual(await run(...args), { ok: true, value: card })
  const saved = answers.review({
    project: reader.project, transact: (_, apply) => apply(state, { kind: 'user', id: 'creator' }),
  }, { ...id, key: 'secret-answer', optionsHash: card.optionsHash, review: {
    likes: [], dislikes: [{ id: 'a', reason: 'Hard to read' }], notes: 'Try again', reviewAgain: true, verdict: 'revise',
  } })
  assert.equal(typeof saved, 'object')
  const before = structuredClone(state)
  const result = await run(...args)
  assert.deepEqual(result, { ok: true, value: request.read(reader, 'deck', 1) })
  assert.doesNotMatch(JSON.stringify(result), /secret-open|secret-answer|"choice"/)
  audit.active = false
  assert.deepEqual(await run(...args), { ok: false, code: 'forbidden' })
  assert.deepEqual(state, before)
})
