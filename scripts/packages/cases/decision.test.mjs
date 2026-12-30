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
  checkRevision()
  checkWholeDecision()
})

function checkRevision() {
  const state = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const writer = { project: 'P', transact: (_, read) => read(state, 'author', 10) }
  const { provisionalOption, ...input } = question
  request.open(writer, { ...input, blocking: true, requiredEffect: { step: 'ship', reason: 'review' },
    options: ['approve', 'revise'] })
  const result = decisions.respond({ transact: (_, run) => run(state, actor) }, { ...answer, choice: 'revise' })
  const pending = format(request.list(writer, { limit: 5 }))
  assert.deepEqual(pending.items, [])
  const work = format(request.revisions(writer, { limit: 5 }))
  assert.deepEqual(work.items.map(row => [row.command_id, row.step]), [[result.command_id, 'ship']])
  assert.equal(Object.hasOwn(work, 'next') || Object.hasOwn(work, 'after'), false)
  assert.equal(JSON.stringify(work).includes(result.receipt), false)
}

function checkWholeDecision() {
  for (let count = 2; count <= 12; count++) {
    let state = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
    const scope = { project: 'demo' }
    const owner = { ...scope, transact: (_, apply) => apply(state, actor.id, 100, actor) }
    const writer = { ...scope, transact: (_, apply) => apply(state, actor) }
    const cards = Array.from({ length: count }, (_, i) => ({ id: 'card-' + i, label: 'Mock ' + i }))
    const revision = { request_id: 'layout', revision: 1 }
    format(request.open(owner, { ...question, ...revision, provisionalOption: undefined, blocking: true,
      requiredEffect: { step: 'mock', reason: 'Compare' }, options: [], review: { mode: 'multiple', cards } }))
    const { optionsHash } = format(request.read(owner, 'layout'))
    assert.equal(decisions.respond(writer, { ...answer, choice: cards[0].id }), 'invalid')
    const review = { likes: [], dislikes: cards.map(({ id }) => ({ id, reason: 'Too busy' })),
      reviewAgain: true, notes: 'Show alternatives', verdict: 'revise' }
    const submission = { key: answer.key, review, optionsHash }
    const saved = decisions.review(writer, { ...revision, ...submission })
    state = structuredClone(state)
    const retry = { ...submission, review: { ...review, dislikes: review.dislikes.toReversed() } }
    const returned = format(decisions.review(writer, { ...revision, ...retry }))
    assert.deepEqual(returned, saved)
    assert.equal(state.notifications.size, 2)
    assert.equal(state.receipts.size, 2)
    const card = format(request.read(owner, 'layout', 1, retry))
    assert.equal(card.submission, 'matched')
    assert.deepEqual(card.reviewCommand.review, review)
    assert.equal(card.command, undefined)
    assert.equal(card.reviewCommand.review.primary, undefined)
    assert.equal(decisions.review(writer, { ...revision, ...submission, review: { ...review, notes: 'Change' } }), 'conflict')
    assert.equal(request.read({ ...owner, project: 'second' }, 'layout'), 'unavailable')
  }
}
