import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeReadings } from './accounts.ts'
import { projectExhaustion } from './forecast.ts'

const hour = 3_600_000
const nowMs = 12 * hour
const load = { agents: 2, burnPerAgentHour: 5 }
const clock = { nowMs, maxAgeMs: 60_000 }
const request = { ...clock, ...load }
const window = { freshness: 'fresh' as const, observedMs: nowMs, resetMs: nowMs + 6 * hour, usedPercent: 50 }

test('the operator gets five hours from two agents and a measured five points per agent-hour', () => {
  const result = projectExhaustion({ ...request, window })
  assert.deepEqual(result, { hours: 5, lasts: false, assumes: load })
  const atReset = { ...window, resetMs: nowMs + 5 * hour }
  assert.equal(projectExhaustion({ ...request, window: atReset })?.lasts, true)
  const noReset = { ...window, resetMs: null }
  assert.deepEqual(projectExhaustion({ ...request, window: noReset }), { hours: 5, lasts: undefined, assumes: load })
})

test('a binding short window is visible alongside a week with more remaining. A conflict suppresses its estimate', () => {
  const binding = { provider: 'P', host: 'H', alias: 'work', permission: 'quota:read', accountRef: 'Q', rank: 2 }
  const short = { ...window, kind: 'short', usedPercent: 90, revision: 1 }
  const week = { ...short, kind: 'weekly', usedPercent: 20 }
  const read = (samples: typeof short[]) => {
    const result = mergeReadings({ ...clock, required: [short, week] }, [{ ...binding, readings: samples }])
    assert.ok(typeof result !== 'string')
    return result.pools[0].windows.map(window => projectExhaustion({ ...request, window })?.hours)
  }
  assert.deepEqual(read([week, short]), [1, 8])
  assert.deepEqual(read([week, short, { ...short, usedPercent: 75 }]), [undefined, 8])
})

test('recheck the observation at evaluation time and suppress missing, unresolved and stale data', () => {
  for (const change of [
    { observedMs: null }, { observedMs: nowMs + 1 }, { observedMs: nowMs - clock.maxAgeMs },
    { resetMs: nowMs }, { resetMs: NaN }, { usedPercent: null }, { usedPercent: -1 }, { usedPercent: Infinity },
    ...(['partial', 'unknown', 'missing', 'conflict', 'stale'] as const).map(freshness => ({ freshness })),
  ]) assert.equal(projectExhaustion({ ...request, window: { ...window, ...change } }), null)
  for (const change of [
    { agents: -1 }, { agents: 0.5 }, { nowMs: NaN }, { maxAgeMs: -1 }, { burnPerAgentHour: null },
    { burnPerAgentHour: -1 }, { burnPerAgentHour: Number.MAX_VALUE }, { burnPerAgentHour: Number.MIN_VALUE },
  ]) assert.equal(projectExhaustion({ ...request, window, ...change }), null)
})

test('distinguish zero load from unknown burn and an exhausted balance', () => {
  for (const change of [{ agents: 0 }, { burnPerAgentHour: 0 }]) {
    const result = projectExhaustion({ ...request, window, ...change })
    assert.deepEqual(result, { hours: null, lasts: true, assumes: { ...load, ...change } })
    const over = { ...window, usedPercent: 102 }
    assert.equal(projectExhaustion({ ...request, window: over, ...change })?.hours, 0)
  }
})

test('an aging sample cannot shift predicted exhaustion past reset', () => {
  const sample = { ...window, observedMs: nowMs - hour / 2, resetMs: nowMs + 4.75 * hour }
  const result = projectExhaustion({ ...request, window: sample, maxAgeMs: hour })
  assert.deepEqual(result, { hours: 4.5, lasts: false, assumes: load })
  const drained = { ...sample, usedPercent: 98 }
  assert.equal(projectExhaustion({ ...request, window: drained, maxAgeMs: hour })?.hours, 0)
})
