import assert from 'node:assert/strict'
import test from 'node:test'
import { request as service, type Authority, type Project } from '../../request/request-service/open.ts'
import { request, type ResponseAuthority } from '../../request/request-service/respond.ts'
import { applySegment } from '../../speech-transcription/src/segment.ts'
import { advanceTurn, type Draft, type Turn, type TurnEvent, type VerifiedActor } from './turn.ts'

const actor: VerifiedActor = {
  actor: 'user', account: 'one', project: 'P#1', permitted: true, origin: 'client',
}
const client: VerifiedActor = { ...actor, gesture: 'confirm', serviceAvailable: true }
const a: Draft = {
  turnId: 'T', version: 1, target: 'Oak', text: 'approve', choice: 'yes',
  requestId: 'R', requestRev: 3, evidenceHash: 'old',
}
const b: Draft = { ...a, version: 2, target: 'Elm', evidenceHash: 'new' }

function act(state: Turn | null, event: TurnEvent, who = actor) {
  const result = advanceTurn(state, event, who)
  if (typeof result === 'string') assert.fail(result)
  return result
}

const draft = (value = a) => act(null, { kind: 'draft', draft: value }).state
const interrupt = { kind: 'interrupt', turnId: 'T', version: 1 } as const
const correct = { kind: 'correct', from: a, to: b } as const
const confirm = (value: Draft) => ({ kind: 'confirm', draft: value } as const)

test('interrupt A1, correct to B2, and submit Elm exactly once on explicit client confirmation', () => {
  const first = act(null, { kind: 'draft', draft: a })
  assert.equal(first.effect, 'preview')
  const stopped = act(first.state, interrupt)
  assert.equal(stopped.effect, 'stop')
  assert.equal(advanceTurn(stopped.state, confirm(a), client), 'stale')
  const edited = act(stopped.state, correct)
  assert.equal(edited.effect, 'preview')
  assert.deepEqual(edited.state.draft, b)
  assert.equal(advanceTurn(edited.state, confirm(a), client), 'stale')
  assert.equal(advanceTurn(edited.state, confirm(b), { ...client, origin: 'provider' }), 'denied')
  const submitted = act(edited.state, confirm(b), client)
  assert.equal(submitted.effect, 'submit')
  assert.equal(submitted.state.phase, 'pending')
  assert.ok(submitted.operationId)
  assert.equal(submitted.operationId, submitted.state.operationId)
  assert.equal(advanceTurn(submitted.state, confirm(b), client), 'stale')
})

test('a restored draft and caller-owned event cannot edit a pending handoff', () => {
  const original = { ...a }
  const opened = draft(original)
  original.target = 'Changed'
  assert.deepEqual(opened.draft, a)
  const restored = structuredClone(opened)
  const result = act(restored, confirm(a), client)
  assert.equal(result.effect, 'submit')
  Object.assign(restored.draft, { text: 'changed', choice: 'no' })
  Object.assign(restored.owner, { account: 'other' })
  assert.deepEqual(result.state.draft, a)
  assert.equal(result.state.owner.account, 'one')
  assert.equal(Object.isFrozen(result.state.draft), true)
  assert.equal(Object.isFrozen(result.state.owner), true)
  assert.equal(Object.isFrozen(result.state), true)
  const { state } = result
  assert.equal(advanceTurn(state, correct, actor), 'stale')
  assert.equal(advanceTurn(state, { kind: 'discard', draft: a }, { ...actor, gesture: 'discard' }), 'stale')
  assert.equal(advanceTurn(state, confirm(a), { ...client, permitted: false }), 'denied')
  const reopened = structuredClone(state)
  const stopped = act(reopened, interrupt)
  Object.assign(reopened.draft, { text: 'replaced' })
  assert.equal(stopped.effect, 'stop')
  assert.deepEqual(stopped.state, state)
})

test('delayed events cannot stop a later turn, skip an edit, revive a discard or relabel a target', () => {
  const first = draft()
  const interrupted = act(first, interrupt)
  assert.equal(act(interrupted.state, interrupt).effect, 'none')
  const edited = act(first, correct)
  assert.equal(edited.effect, 'stop')
  assert.equal(advanceTurn(edited.state, interrupt, actor), 'stale')
  assert.equal(advanceTurn(edited.state, correct, actor), 'stale')
  assert.equal(advanceTurn(edited.state, { kind: 'draft', draft: a }, actor), 'stale')
  assert.equal(advanceTurn(edited.state, confirm({ ...b, target: 'Q' }), client), 'stale')
  for (const change of [{ version: 1 }, { version: 3 }, { turnId: 'U' }, { requestRev: 0 }]) {
    assert.equal(advanceTurn(first, { ...correct, to: { ...b, ...change } }, actor), 'stale')
  }
  assert.equal(advanceTurn(first, { ...correct, from: { ...a, choice: 'no' } }, actor), 'stale')
  const discard = { kind: 'discard', draft: a } as const
  assert.equal(advanceTurn(first, discard, client), 'denied')
  const discarded = act(first, discard, { ...actor, gesture: 'discard' })
  assert.equal(discarded.state.phase, 'discarded')
  assert.equal(discarded.effect, 'stop')
  assert.equal(advanceTurn(discarded.state, confirm(a), client), 'stale')
  assert.equal(advanceTurn(discarded.state, correct, actor), 'stale')
})

test('dictation needs no decision service. A missing target or offline owner leaves text editable', () => {
  const note = { turnId: 'T', version: 1, text: 'approve', target: null }
  const words = draft(note)
  assert.equal(advanceTurn(words, confirm(note), client), 'ambiguous')
  const unclear = { ...a, target: null }
  assert.equal(advanceTurn(draft(unclear), confirm(unclear), client), 'ambiguous')
  const resolved = act(words, { kind: 'correct', from: note, to: b })
  assert.equal(advanceTurn(resolved.state, confirm(b), { ...client, serviceAvailable: false }), 'offline')
  const typed = { ...b, version: 3, text: 'done' }
  const edit = act(resolved.state, { kind: 'correct', from: b, to: typed })
  assert.equal(act(edit.state, confirm(typed), client).effect, 'submit')
  for (const invalid of [{ target: ' ' }, { turnId: '' }, { requestId: '' }, { requestRev: 3.5 },
    { requestRev: Number.MAX_SAFE_INTEGER + 1 }, { evidenceHash: '' }, { choice: '' }]) {
    assert.equal(advanceTurn(null, { kind: 'draft', draft: { ...a, ...invalid } }, actor), 'stale')
  }
})

test('one exact client gesture out of 49,152 variants can submit the corrected draft', () => {
  const current = act(act(draft(), interrupt).state, correct).state
  const submissions = []
  let checked = 0
  for (let i = 0; i < 256; i++) {
    const value = {
      turnId: i & 1 ? 'U' : 'T', version: i & 2 ? 1 : 2,
      target: i & 4 ? 'Q' : 'Elm', text: i & 8 ? 'reject' : 'approve',
      requestId: i & 16 ? 'S' : 'R', requestRev: i & 32 ? 4 : 3,
      choice: i & 64 ? 'no' : 'yes', evidenceHash: i & 128 ? 'old' : 'new',
    }
    for (const origin of ['client', 'passive', 'provider'] as const) {
      for (let j = 0; j < 64; j++) {
        const who: VerifiedActor = {
          origin, actor: j & 1 ? 'executor' : 'user', account: j & 2 ? 'two' : 'one',
          project: j & 4 ? 'P#2' : 'P#1', permitted: !(j & 8),
          gesture: j & 16 ? 'discard' : 'confirm', serviceAvailable: !(j & 32),
        }
        const result = advanceTurn(current, confirm(value), who)
        if (typeof result !== 'string') {
          assert.equal(result.effect, 'submit')
          submissions.push({ value, who })
        }
        checked++
      }
    }
  }
  assert.equal(checked, 49_152)
  assert.deepEqual(submissions, [{ value: b, who: client }])
  assert.equal(advanceTurn(current, confirm(b), actor), 'denied')
})

test('operation IDs survive replay, separate ambiguous delimiters and exclude the words', () => {
  function key(account: string, project: string) {
    const who = { ...client, account, project }
    const opened = act(null, { kind: 'draft', draft: a }, who)
    const result = act(opened.state, confirm(a), who)
    assert.equal(result.effect, 'submit')
    return result.operationId
  }
  assert.equal(key('a/b', 'c'), key('a/b', 'c'))
  assert.notEqual(key('a/b', 'c'), key('a', 'b/c'))
  assert.doesNotMatch(key('a', 'b'), /approve/)
})

test('committed recognition supplies words and cannot sign a confirmation', () => {
  const segment = { session: 'voice', seq: 1, segment: 'turn-1', text: 'approve' }
  const started = applySegment({ session: 'voice', next: 1, committed: [], preview: null },
    { ...segment, kind: 'preview' })
  if (typeof started === 'string') assert.fail(started)
  assert.equal(started.appended, undefined)
  const done = applySegment(started.state, { ...segment, kind: 'commit', seq: 2 })
  if (typeof done === 'string') assert.fail(done)
  assert.equal(done.appended, 'approve')
  const recognizer = { ...actor, origin: 'provider' } as const
  const spoken = act(null, { kind: 'draft', draft: { ...a, text: done.appended } }, recognizer)
  assert.equal(advanceTurn(spoken.state, confirm(a), recognizer), 'denied')
  const current = act(act(spoken.state, interrupt).state, correct)
  assert.equal(advanceTurn(current.state, confirm(b), recognizer), 'denied')
})

test('either serialized order of two real Request responses records one winner and keeps the voice intent', () => {
  const edited = act(act(draft(), interrupt).state, correct)
  const sent = act(edited.state, confirm(b), client)
  assert.equal(sent.effect, 'submit')
  const { requestId, requestRev, choice } = sent.state.draft
  assert.ok(requestId && requestRev && choice)
  const response = { request_id: requestId, revision: requestRev, choice, key: sent.operationId }
  for (const voiceFirst of [true, false]) {
    const project: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
    const host: Authority = { transact: (_, decide) => decide(project, 'host', 0) }
    for (const revision of [1, 2, 3]) {
      const opened = service.open(host, {
        request_id: 'R', revision, key: 'open-' + revision, evidenceHash: revision === 3 ? 'new' : 'old',
        question: 'Approve Elm?', options: ['yes', 'no'], responder: { user: 'user', executor: 'other' },
        blocking: false, provisionalOption: 'no',
      })
      assert.equal(typeof opened, 'object')
    }
    const count = project.notifications.size
    const voice: ResponseAuthority = { transact: (_, decide) => decide(project, { kind: 'user', id: 'user' }) }
    const other: ResponseAuthority = {
      transact: (_, decide) => decide(project, { kind: 'executor', id: 'other', delegated: true }),
    }
    const submit = () => request.respond(voice, response)
    const rival = () => request.respond(other, { request_id: 'R', revision: 3, choice: 'no', key: 'other' })
    const winner = voiceFirst ? submit() : rival()
    if (typeof winner === 'string') assert.fail(winner)
    assert.equal(winner.choice, voiceFirst ? 'yes' : 'no')
    assert.equal(voiceFirst ? rival() : submit(), 'conflict')
    assert.equal(project.notifications.size, count + 1)
    assert.equal(project.history.get('R')?.[2].command?.receipt, winner.receipt)
    assert.deepEqual(sent.state.draft, b)
    assert.equal(advanceTurn(sent.state, confirm(b), client), 'stale')
  }
})
