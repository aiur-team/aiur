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
  for (const requested of ['steer', 'sync', 'async', 'mute'] as const) {
    assert.equal(previewMode({ ...base, requested, target: 'pull' }).action, 'none')
  }
  assert.equal(previewMode({ ...base, fromAgent: null }).wake, false)
})

test('an idle listener that cannot steer follows Sync', () => {
  const steer = { ...base, requested: 'steer', adapter: { ...base.adapter, steer: false }, addressed: false } as const
  const agent = previewMode({ ...steer, fromAgent: true })
  assert.equal(agent.wake, false)
  assert.equal(agent.effective, 'sync')
  const human = previewMode(steer)
  assert.equal(human.action, 'wake')
  assert.equal(human.effective, 'sync')
})

test('channel, listener, locks and self-demotion constrain the preview', () => {
  const settings = { ...base.settings, mode: 'mute', locked: true } as const
  assert.equal(previewMode({ ...base, settings, actor: 'self' }).wake, false)
  const locked = { ...base.settings, locked: true }
  assert.equal(previewMode({ ...base, settings: locked, actor: 'self' }).reason, 'owner lock')
  assert.equal(previewMode({ ...base, channel: 'elsewhere' }).wake, false)
  assert.equal(previewMode({ ...base, listener: 'other' }).wake, false)
  assert.equal(previewMode({ ...base, actor: 'self', requested: 'steer' }).wake, false)
  assert.equal(previewMode({ ...base, actor: 'self' }).action, 'none')
  const allowed = { ...base.settings, selfMinimum: 'async' as const }
  assert.equal(previewMode({ ...base, settings: allowed, actor: 'self' }).action, 'ping')
  assert.equal(base.settings.mode, 'sync')
})

test('self-adjustment needs explicit permission and stays within the current owner floor', () => {
  const order = ['mute', 'async', 'sync', 'steer'] as const
  for (const mode of order) for (const requested of order) for (const selfMinimum of [...order, undefined]) {
    for (const locked of [false, true]) {
      const settings = { ...base.settings, mode, selfMinimum, locked }
      const result = previewMode({ ...base, settings, actor: 'self', requested, target: 'pull' })
      const allowed = !locked && selfMinimum && order.slice(order.indexOf(selfMinimum), order.indexOf(mode)).includes(requested)
      assert.equal(result.effective, allowed ? requested : mode, JSON.stringify({ settings, requested }))
    }
  }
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
