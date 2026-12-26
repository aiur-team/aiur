// Use the request ID from a real notification intent. The host routing and attention settings are fixtures.
import assert from 'node:assert/strict'
import test from 'node:test'
import { request, type Project } from '../request/request-service/open.ts'
import { request as responses } from '../request/request-service/respond.ts'
import { previewMode, type Preview } from './policy.ts'
import { changeMode, type Authority, type Setting } from './settings.ts'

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
  const held = new Set([event.receipt])
  let setting: Setting = { mode: 'off', revision: 1, notice: null }
  const authority: Authority = { transact(scope, apply) {
    assert.equal(scope, JSON.stringify(['worker', 'watch', 'build', event.request_id]))
    const { result, save } = apply({ setting, pending: held.size, held: held.size, locked: false, limit: 'immediate' },
      { role: 'agent', id: 'worker' })
    if (save) setting = save
    return result
  } }
  const change = (requested: 'immediate' | 'off') => changeMode({
    listener: 'worker', run: 'build', watch: event.request_id, requested, expectedRevision: setting.revision,
  }, authority)
  change('immediate')
  assert.deepEqual(setting.notice, { revision: 2, held: 1 })
  setting = { ...setting, notice: null }
  change('off')
  change('immediate')
  assert.equal(setting.notice, null)
  assert.equal(project.notifications.get(answer.receipt), event)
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
