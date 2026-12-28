import assert from 'node:assert/strict'
import test from 'node:test'
import { emitResult } from '@aiur/cli/output'
import { request } from '@aiur/request-service/open'
import { request as decisions } from '@aiur/request-service/respond'

const actor = { id: 'creator', kind: 'user' }
const question = {
  request_id: 'layout', key: 'private-opening', revision: 1, question: 'Which layout?',
  options: ['compact', 'wide'], evidenceHash: 'render-1', responder: { user: actor.id },
  blocking: false, provisionalOption: 'compact',
}
const answer = { request_id: 'layout', revision: 1, choice: 'wide', key: 'private-response' }

function format(value, status = 0) {
  let line = ''
  const stdout = { write(chunk) { line += chunk } }
  const outcome = typeof value === 'string' ? { ok: false, code: value } : { ok: true, value }
  const code = emitResult({ json: true, outcome, stdout, stderr: { write: assert.fail } })
  assert.equal(code, status, line)
  assert.doesNotMatch(line, /private-opening|private-response/)
  const decoded = JSON.parse(line)
  if (!status) assert.deepEqual(decoded, outcome)
  return status ? decoded.code : decoded.value
}

test('a new caller can read a decision after losing the CLI reply', () => {
  const store = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const editor = { transact: (_, decide) => decide(store, 'author', 10) }
  const opened = format(request.open(editor, question))
  const other = { ...question, request_id: 'sidebar', key: 'sidebar-key' }
  format(request.open(editor, other))
  const pending = format(request.read(editor, 'layout'))
  assert.equal(pending.question, question.question)
  assert.ok(!Object.hasOwn(pending, 'command'))
  const first = format(request.list(editor, { limit: 1 }))
  assert.equal(first.next, 'layout')
  const last = format(request.list(editor, { limit: 1, cursor: first.next }))
  assert.deepEqual(last.items.map(item => item.request_id), ['sidebar'])
  assert.ok(!Object.hasOwn(last, 'next'))

  const writer = { transact: (_, decide) => decide(store, actor) }
  const command = decisions.respond(writer, answer)
  const saved = structuredClone(store)
  const reader = { transact: (_, decide) => decide(saved, actor.id, 11, actor) }
  const shown = format(request.read(reader, 'layout', 1, { key: answer.key, choice: answer.choice }))
  assert.equal(shown.submission, 'matched')
  assert.equal(shown.command.choice, answer.choice)
  assert.equal(shown.command.command_id, command.command_id)
  assert.equal(shown.command.receipt, command.receipt)
  const replay = decisions.respond({ transact: (_, decide) => decide(saved, actor) }, answer)
  assert.deepEqual(format(replay), command)
  assert.deepEqual(format(request.open({ transact: (_, decide) => decide(saved, 'author', 12) }, question)), opened)
  assert.deepEqual(saved, store)
  assert.equal(saved.notifications.size, 3)
  assert.deepEqual(format(request.list(reader, { limit: 2 })).items, last.items)
  assert.equal(format(request.read({ transact: () => 'forbidden' }, 'layout'), 1), 'forbidden')
  assert.equal(format({ value: undefined }, 1), 'invalidResult')
})
