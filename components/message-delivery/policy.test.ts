import assert from 'node:assert/strict'
import test from 'node:test'
import { previewMode, type Preview } from './policy.ts'

const base: Preview = {
  settings: { channel: 'chat', listener: 'worker', mode: 'sync', locked: false, revision: 2 },
  actor: 'owner', channel: 'chat', listener: 'worker', requested: 'async',
  adapter: { verified: true, wake: true, ping: true, steer: true, queue: true },
  target: 'idle', addressed: true, fromAgent: false,
}

test('all 16 pinned listener wake cases on a verified idle adapter', () => {
  // src/priv/listener_spec/v1/wake.v1.json at 9fa063c5. Columns are
  // human broadcast, agent broadcast, human mention, agent mention.
  const rows = {
    steer: [true, true, true, true],
    sync: [true, false, true, true],
    async: [false, false, true, true],
    mute: [false, false, false, false],
  } as const
  for (const requested of Object.keys(rows) as (keyof typeof rows)[]) {
    rows[requested].forEach((expected, i) => {
      const result = previewMode({ ...base, requested, addressed: i >= 2, fromAgent: i % 2 === 1 })
      assert.equal(result.wake, expected, requested + i)
      if (expected) assert.equal(result.action, requested === 'async' ? 'ping' : 'wake')
    })
  }
})

test('a missing ping cannot become a stronger wake', () => {
  for (const adapter of [{ ...base.adapter, ping: false }, { ...base.adapter, verified: false }]) {
    const result = previewMode({ ...base, adapter })
    assert.equal(result.action, 'none')
    assert.match(result.reason, /ping|unverified/)
  }
  assert.equal(previewMode({ ...base, target: 'pull' }).wake, false)
  assert.equal(previewMode({ ...base, fromAgent: null }).wake, false)
})

test('channel, listener, locks and self-demotion constrain the preview', () => {
  const settings = { ...base.settings, mode: 'mute', locked: true } as const
  assert.equal(previewMode({ ...base, settings, actor: 'self' }).wake, false)
  assert.equal(previewMode({ ...base, channel: 'elsewhere' }).wake, false)
  assert.equal(previewMode({ ...base, listener: 'other' }).wake, false)
  assert.equal(previewMode({ ...base, actor: 'self', requested: 'steer' }).wake, false)
  assert.equal(previewMode({ ...base, actor: 'self' }).action, 'ping')
  assert.equal(base.settings.mode, 'sync')
})

test('busy sessions never start another turn, progress stays separate from chat', () => {
  const busy = { ...base, target: 'active' } as const
  assert.equal(previewMode({ ...busy, requested: 'steer' }).action, 'steer')
  assert.equal(previewMode({ ...busy, requested: 'sync' }).action, 'queue')
  assert.equal(previewMode(busy).action, 'none')
  for (const attention of ['off', 'queued', 'immediate'] as const) {
    const result = previewMode({ ...busy, attention })
    assert.equal(result.wake, false)
    assert.equal(result.action, attention === 'immediate' ? 'nextTurn' : attention === 'queued' ? 'queue' : 'none')
  }
})
