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
  const page = request.list(b, { limit: 1 })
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
