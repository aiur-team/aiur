// Use the request ID from a real notification intent. The host routing and attention settings are fixtures.
import assert from 'node:assert/strict'
import test from 'node:test'
import { request, type Project } from '../request/request-service/open.ts'
import { request as responses } from '../request/request-service/respond.ts'
import { previewMode, type Preview } from './policy.ts'

test('Notify the blocked worker at a safe boundary, queue background events and honor muted listeners', () => {
  const project: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const question = request.open({ transact: (_, apply) => apply(project, 'worker', 0) }, {
    request_id: 'mock', key: 'ask', revision: 1, question: 'Choose a design', evidenceHash: 'pair',
    options: ['A', 'B'], responder: { user: 'creator' }, blocking: true,
    requiredEffect: { step: 'prototype', reason: 'needs a choice' },
  })
  assert.ok(typeof question === 'object')
  const answer = responses.respond({ transact: (_, apply) => apply(project, { kind: 'user', id: 'creator' }) },
    { request_id: 'mock', key: 'selected', revision: 1, choice: 'B' })
  assert.ok(typeof answer === 'object')
  const event = project.notifications.get(answer.receipt)
  assert.ok(event)
  const input: Preview = {
    settings: { channel: 'mock', listener: 'worker', mode: 'sync', locked: false, revision: 1 },
    channel: event.request_id, listener: 'worker', actor: 'self', requested: 'sync', target: 'active',
    adapter: { verified: true, ping: false, wake: true, queue: true, steer: false },
    addressed: true, fromAgent: false, attention: 'immediate',
  }
  assert.equal(previewMode(input).action, 'nextTurn')
  assert.equal(previewMode({ ...input, target: 'idle' }).action, 'wake')
  assert.equal(previewMode({ ...input, attention: 'queued' }).action, 'queue')
  for (const change of [{ attention: 'off' as const }, { channel: 'other' },
    { adapter: { ...input.adapter, verified: false } }]) {
    assert.equal(previewMode({ ...input, ...change }).action, 'none')
  }
})
