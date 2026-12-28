import assert from 'node:assert/strict'
import test from 'node:test'
import { runCli } from '@aiur/cli/process'
import { validateOperation } from '@aiur/shared-contracts/declaration'
import { orderShow, bindOrderShow } from '@aiur/group-build-order/orderShow'
import { requestCommands, bindRequestReads } from '@aiur/request-service/cli'
import { request } from '@aiur/request-service/open'
import { request as decisions } from '@aiur/request-service/respond'

const scope = { project: 'demo', actor: 'kim', grant: 'local-only' }
const graph = {
  revision: 'r7', tickets: [{ id: 'prototype' }], gates: [{ key: 'layout' }],
  edges: [{ kind: 'gates', from: 'prototype', to: 'layout' }],
}
const review = {
  request_id: 'layout', key: 'opening-only', revision: 1, question: 'Which layout?',
  options: ['compact', 'wide'], evidenceHash: 'render-1', responder: { user: scope.actor },
  blocking: true, requiredEffect: { step: 'prototype', reason: 'layout' },
}

function install(store) {
  const calls = []
  const reads = bindRequestReads(viewer => {
    if (viewer.project !== scope.project || viewer.actor !== scope.actor || viewer.grant !== scope.grant) return
    return { ...viewer, revision: 'v1', transact(permission, decide) {
      calls.push(permission)
      return permission === 'request:read' ? decide(store, viewer.actor, 2) : 'forbidden'
    } }
  })
  async function run(words, status = 0, viewer = scope) {
    let line = ''
    const exit = await runCli({
      argv: [...words.split(' '), '--json'], selected: [orderShow, ...requestCommands], scope: viewer,
      validateOperation, stdout: { write(chunk) { line += chunk } }, stderr: { write: assert.fail },
      lookup(ref) {
        calls.push(ref)
        return ref === orderShow.cli.entryRef ? bindOrderShow(validateOperation) : reads(ref)
      },
      read(source) {
        calls.push(source.kind)
        if (source.kind !== 'stdin') throw Error('No file selected')
        return JSON.stringify(graph)
      },
    })
    assert.equal(exit, status, line)
    assert.equal(line.split('\n').length, 2)
    assert.doesNotMatch(line, /local-only|opening-only|response-only/)
    const result = JSON.parse(line)
    assert.equal(result.ok, status === 0)
    return result.ok ? result.value : result
  }
  return { run, calls }
}

test('inspect a held ticket, answer through Request, then read from a fresh command host', async () => {
  const store = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const author = { transact: (_, decide) => decide(store, 'author', 1) }
  assert.equal(request.open(author, review).request_id, 'layout')
  const before = structuredClone(store)
  const { run, calls } = install(store)
  assert.deepEqual((await run('--help')).map(o => o.operation), ['order.show', 'request.list', 'request.read'])
  assert.equal((await run('order show --file plan.json --stdin', 2)).code, 'usage')
  assert.equal((await run('request show --id layout --id other', 2)).code, 'usage')
  assert.deepEqual(calls, [])
  const held = await run('order show --stdin')
  assert.deepEqual(held.holds, [{ ticket: 'prototype', on: 'layout', kind: 'gate' }])
  assert.deepEqual(calls, [orderShow.cli.entryRef, 'stdin'])

  const list = 'request list --limit 1'
  const { items, coverage } = await run(list)
  assert.equal(coverage.complete, true)
  assert.deepEqual(items, [{ request_id: held.holds[0].on, revision: 1, createdMs: 1 }])
  const { request_id, revision } = items[0]
  const show = 'request show --id ' + request_id + ' --revision ' + revision
  const pending = await run(show)
  assert.equal(pending.question, review.question)
  assert.equal(pending.requiredEffect.step, held.holds[0].ticket)
  assert.equal(Object.hasOwn(pending, 'command'), false)
  assert.deepEqual(await run(show, 1, { ...scope, grant: 'revoked' }), { ok: false, code: 'forbidden' })
  assert.deepEqual(store, before)

  const writer = { transact: (_, decide) => decide(store, { id: scope.actor, kind: 'user' }) }
  const answer = { request_id, revision, choice: pending.options[1], key: 'response-only' }
  const command = decisions.respond(writer, answer)
  assert.equal(command.choice, 'wide')
  const saved = structuredClone(store)
  const again = install(saved)
  assert.deepEqual((await again.run(list)).items, [])
  const shown = await again.run(show)
  assert.equal(shown.command.command_id, command.command_id)
  assert.equal(shown.command.choice, 'wide')
  assert.equal(Object.hasOwn(shown, 'submission'), false)
  assert.deepEqual(await again.run(show, 1, { ...scope, project: 'other' }), { ok: false, code: 'forbidden' })
  assert.deepEqual(again.calls.filter(key => key === 'request:read'), ['request:read', 'request:read'])
  assert.deepEqual(saved, store)
  assert.deepEqual((await again.run('order show --stdin')).holds, held.holds)
})
