import assert from 'node:assert/strict'
import test from 'node:test'
import { type Operation, plan, type Host, call, list, binding } from './rules.mts'

const remove: Operation = { owner: 'editor', name: 'deleteScene', major: 1, effect: 'write' }

const host: Host = { operation: list, member: true, scenes: ['forest', 'lake'] }

test('allowed: one selected read gives the same scenes as the app', () => {
  assert.deepEqual(plan([list, remove], 'editor.listScenes'), binding)
  assert.deepEqual(call(binding, 'editor.listScenes', 'P', host, host), { reply: { scenes: ['forest', 'lake'] }, handlers: 1 })
})

test('refused: a shared short name, a write, an unselected tool and a write under the old name', () => {
  assert.equal(plan([list, { ...list, owner: 'other' }], 'listScenes'), 'ambiguous')
  assert.equal(plan([list, remove], 'editor.deleteScene'), 'confirmation required')
  assert.deepEqual(call(binding, 'editor.deleteScene', 'P', host, host), { reply: 'unknown tool', handlers: 0 })
  assert.deepEqual(call(binding, 'editor.listScenes', 'P', host, { ...host, operation: { ...list, effect: 'write' } }), {
    reply: 'changed',
    handlers: 0
  })
  assert.deepEqual(call(binding, 'editor.listScenes', null, host, host), { reply: 'invalid input', handlers: 0 })
})

test('recovery: access that ended while a call waited gives a denial, and a new selection binds the new version', () => {
  assert.deepEqual(call(binding, 'editor.listScenes', 'P', host, { ...host, member: false }).reply, 'denied')
  const next: Operation = { ...list, major: 2 },
    chosen = plan([next], 'editor.listScenes')
  assert.equal(call(binding, 'editor.listScenes', 'P', host, { ...host, operation: next }).reply, 'changed')
  assert.ok(typeof chosen === 'object')
  assert.deepEqual(call(chosen, 'editor.listScenes', 'P', host, { ...host, operation: next }).reply, {
    scenes: ['forest', 'lake']
  })
})

test('refused: the host turns the selected object into a write in place', () => {
  const live: { -readonly [Part in keyof Operation]: Operation[Part] } = { ...list },
    chosen = plan([live], 'editor.listScenes')
  assert.ok(typeof chosen === 'object')
  live.effect = 'write'
  assert.deepEqual(call(chosen, 'editor.listScenes', 'P', host, { ...host, operation: live }), { reply: 'changed', handlers: 0 })
  // A binding that somehow holds a write starts nothing either.
  const wrong = { ...chosen, operation: live }
  assert.deepEqual(call(wrong, 'editor.listScenes', 'P', host, { ...host, operation: live }), { reply: 'changed', handlers: 0 })
  // The app itself refuses this one, so its handler did start.
  assert.deepEqual(call(binding, 'editor.listScenes', 'P', host, { ...host, member: false }), { reply: 'denied', handlers: 1 })
})
