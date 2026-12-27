import assert from 'node:assert/strict'
import test from 'node:test'
import { request, type Authority, type Project, type Question } from './open.ts'

// Disposable single writer shared by the simulated clients. The response
// owner supplies Command evidence separately from opening a question.
function fixture() {
  const projects = new Map<string, Project>()
  const client = (project: string, write = true): Authority => ({
    transact(permission, decide) {
      if (!write && permission === 'request:open') return 'forbidden'
      const draft: Project = structuredClone(projects.get(project) ?? {
        history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [],
      })
      const result = decide(draft, write ? 'editor' : 'reader', 100)
      projects.set(project, draft)
      return result
    },
  })
  return { client, projects }
}

const layout: Question = {
  request_id: 'R-15', revision: 1, key: 'layout-1', question: 'Which layout?',
  options: ['compact', 'wide'], evidenceHash: 'preview-1', responder: { user: 'owner' },
  blocking: false, provisionalOption: 'compact',
}
const art: Question = {
  request_id: 'art', key: 'art-1', revision: 1, question: 'Publish artwork?',
  options: ['publish', 'hold'], responder: { user: 'owner' }, evidenceHash: 'image-1',
  blocking: true, requiredEffect: { step: 'art publication', reason: 'reserved by owner' },
}

test('R-15 retries once, binds the entire decision and rejects revision gaps', () => {
  const { client, projects } = fixture()
  const a = client('P')
  const b = client('P', false)
  assert.equal(request.open(b, layout), 'forbidden')
  const receipt = request.open(a, layout)
  assert.equal(typeof receipt, 'object')
  assert.deepEqual(request.open(a, structuredClone(layout)), receipt)
  assert.equal(request.open(a, { ...layout, blocking: true }), 'conflict')
  assert.equal(request.open(a, { ...layout, options: ['wide', 'compact'] }), 'conflict')
  assert.equal(request.open(a, { ...layout, evidenceHash: 'other' }), 'conflict')
  assert.equal(request.open(a, { ...layout, revision: 3, key: 'three' }), 'stale')
  assert.equal(projects.get('P')!.notifications.size, 1)
  projects.get('P')!.notifications.clear()
  assert.deepEqual(request.open(a, layout), receipt)
  assert.equal(projects.get('P')!.notifications.size, 0)
  assert.equal(request.open(a, { ...art, requiredEffect: undefined }), 'invalid')
  request.open(a, art)
  const optional = request.read(b, 'R-15')
  const required = request.read(b, 'art')
  assert.ok(typeof optional === 'object' && typeof required === 'object')
  assert.equal(optional.provisionalOption, 'compact')
  assert.equal(optional.blocking, false)
  assert.deepEqual(required.requiredEffect, art.requiredEffect)
  assert.deepEqual(required.responder, art.responder)
  assert.equal(optional.command, undefined)
  assert.equal(required.command, undefined)
})

test('missing project history withholds latest and pinned decisions but preserves receipts and scoped discovery', () => {
  const { client, projects } = fixture()
  const writer = client('P'), reader = client('P', false)
  const receipt = request.open(writer, layout)
  assert.ok(typeof receipt === 'object')
  request.open(writer, art)
  request.open(client('Q'), layout)
  projects.get('P')!.history.get(layout.request_id)![0].command = {
    command_id: 'ok', choice: 'compact', responder: 'owner', receipt: 'answer',
  }
  const answered = request.read(reader, layout.request_id)
  assert.ok(typeof answered === 'object' && answered.command?.choice === 'compact')
  projects.get('P')!.gaps.push('missing page')
  const denied: Authority = { transact: () => 'forbidden' }
  for (const revision of [undefined, 1]) {
    assert.equal(request.read(denied, layout.request_id, revision), 'forbidden')
    assert.equal(request.read(reader, layout.request_id, revision), 'unavailable')
    assert.equal(typeof request.read(client('Q', false), layout.request_id, revision), 'object')
  }
  assert.deepEqual(request.open(writer, layout), receipt)
  assert.equal(request.open(writer, { ...layout, key: 'two', revision: 2 }), 'unavailable')
  const page = request.list(reader, { limit: 1 })
  assert.ok(typeof page === 'object')
  assert.deepEqual(page.coverage, { complete: false, gaps: ['missing page'] })
  assert.deepEqual(page.items, [{ request_id: 'art', revision: 1, createdMs: 100 }])
  projects.get('P')!.gaps.length = 0
  assert.deepEqual(request.read(reader, layout.request_id, 1), answered)
  assert.equal(projects.get('P')!.notifications.size, 2)
})

test('a retry over JSON recovers the receipt when optional fields were undefined', () => {
  const { client, projects } = fixture()
  const a = client('P')
  const input = { ...art, provisionalOption: undefined, responder: { user: 'owner', executor: undefined } }
  const receipt = request.open(a, input)
  assert.equal(typeof receipt, 'object')
  assert.deepEqual(request.open(a, JSON.parse(JSON.stringify(input))), receipt)
  // A host may also store the history as JSON.
  const entry = projects.get('P')!.history.get('art')![0]
  entry.input = JSON.parse(JSON.stringify(entry.input))
  assert.deepEqual(request.open(a, input), receipt)
  assert.equal(projects.get('P')!.notifications.size, 1)
})

test('unknown fields are not stored or shown to readers', () => {
  const { client } = fixture()
  const a = client('P')
  const extra = { ...art, submission: 'matched', responder: { ...art.responder, note: 'x' },
    requiredEffect: { ...art.requiredEffect!, note: 'x' } }
  assert.equal(typeof request.open(a, extra), 'object')
  const shown = request.read(a, 'art')
  assert.ok(typeof shown === 'object')
  assert.equal('submission' in shown, false)
  assert.deepEqual(shown.responder, art.responder)
  assert.deepEqual(shown.requiredEffect, art.requiredEffect)
})

test('malformed input is invalid and never throws or opens a Request', () => {
  const { client, projects } = fixture()
  const a = client('P')
  const bad: unknown[] = [null, undefined, 'text', {}]
  for (const responder of [undefined, null, 'owner', {}, { user: 'owner', executor: null }]) {
    bad.push({ ...layout, responder })
  }
  for (const requiredEffect of [undefined, null, 'step', {}]) bad.push({ ...art, requiredEffect })
  bad.push({ ...layout, requiredEffect: null }, { ...layout, options: null },
    { ...layout, provisionalOption: null }, { ...art, provisionalOption: null })
  for (const input of bad) assert.equal(request.open(a, input as Question), 'invalid')
  assert.equal(projects.get('P')!.history.size, 0)
})

test('a fresh reader discovers only current unresolved P revisions after host loss', () => {
  const { client, projects } = fixture()
  {
    const a = client('P')
    request.open(a, layout)
    request.open(a, art)
    request.open(a, { ...layout, request_id: 'done', key: 'done' })
    request.open(client('Q'), { ...layout, request_id: 'private' })
    const p = projects.get('P')!
    const approval = { command_id: 'ok', choice: 'compact', responder: 'owner', receipt: 'receipt' }
    p.history.get('done')![0].command = approval
    p.history.get('R-15')![0].command = approval
    request.open(a, { ...layout, revision: 2, key: 'two', evidenceHash: 'preview-2' })
  }
  const b = client('P', false)
  assert.equal(request.read(b, 'private'), 'unavailable')
  const page = request.list(b, { unresolved: true, limit: 1 })
  assert.ok(typeof page === 'object' && page.next)
  const tail = request.list(b, { limit: 1, cursor: page.next })
  assert.ok(typeof tail === 'object')
  assert.deepEqual([...page.items, ...tail.items], [
    { request_id: 'R-15', revision: 2, createdMs: 100 },
    { request_id: 'art', revision: 1, createdMs: 100 },
  ])
  assert.equal(tail.next, undefined)
  const latest = request.read(b, 'R-15')
  assert.ok(typeof latest === 'object')
  assert.equal(latest.command, undefined)
  projects.get('P')!.gaps.push('missing page')
  const partial = request.list(b, { limit: 1 })
  assert.ok(typeof partial === 'object')
  assert.deepEqual(partial.coverage, { complete: false, gaps: ['missing page'] })
})
