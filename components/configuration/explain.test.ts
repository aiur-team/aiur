import assert from 'node:assert/strict'
import test from 'node:test'
import { explainSetting, type Bound } from './explain.ts'
import { resolveSettings, type Input, type Owner } from './resolve.ts'

// Resolve with the real function. Owners, limits and layers are fixtures.
const anything = () => true
const workspace: Owner = { id: 'workspace', revision: 'w1', fields: {
  slots: { default: 2, valid: anything }, slotsNote: { default: 'n', valid: anything }, 'retention.mode': { default: 'report', valid: anything } } }
const providers: Owner = { id: 'providers', revision: 'p1', fields: {
  effort: { default: 'high', valid: anything },
  'billing.fallback': { default: false, valid: anything, last: 'project' },
  'account.ref': { default: 'none', valid: anything },
  routes: { default: {}, valid: anything } } }
const efforts = ['low', 'medium', 'high'], none = { revision: 'x', values: {} }
const machine: Bound = { key: 'workspace.slots', by: 'machine', revision: 'm1', max: 4 }
const floor: Bound = { key: 'providers.effort', by: 'project policy', revision: 'policy-2', min: 'high', order: efforts }

function settings(change: { profile?: object, project?: object, run?: object, expiresMs?: number, owners?: Owner[] } = {}) {
  const input: Input = { project: 'garden', owners: change.owners ?? [workspace, providers], activeRun: 'r1', nowMs: 100,
    profile: { revision: 'profile-1', values: { ...change.profile } }, projectValues: { revision: 'project-1', values: { ...change.project } },
    run: change.run ? { id: 'r1', project: 'garden', revision: 'run-1', expiresMs: change.expiresMs ?? 200, values: { ...change.run } } : undefined }
  const result = resolveSettings(input)
  assert.ok(result.error === undefined, JSON.stringify(result))
  return result
}
const explain = (key: string, change: Parameters<typeof settings>[0] = {}, bounds: Bound[] = [machine, floor], sensitive: string[] = []) =>
  explainSetting({ key, settings: settings(change), bounds, sensitive })
const limit = { kind: 'max', by: 'machine', revision: 'm1', value: 4 }

test('a run asking for 8 slots under a machine cap of 4 is refused, not trimmed', () => {
  assert.deepEqual(explain('workspace.slots', { project: { workspace: { slots: 3 } }, run: { workspace: { slots: 8 } } }), {
    error: 'exceedsLimit', key: 'workspace.slots', layer: 'run', revision: 'run-1', hidden: false, value: 8, limits: [limit],
    replaced: [{ layer: 'default', revision: 'w1' }, { layer: 'project', revision: 'project-1' }] })
  assert.deepEqual(explain('workspace.slots', { run: { workspace: { slots: 4 } } }), {
    error: undefined, key: 'workspace.slots', layer: 'run', revision: 'run-1', hidden: false, value: 4, limits: [limit],
    replaced: [{ layer: 'default', revision: 'w1' }] })
  // Every layer obeys the cap, defaults included.
  const lower = { ...machine, max: 1 }
  for (const [layer, change] of [['default', {}], ['profile', { profile: { workspace: { slots: 9 } } }], ['project', { project: { workspace: { slots: 9 } } }]] as const) {
    const result = explain('workspace.slots', change, [lower])
    assert.deepEqual([result.error, 'layer' in result && result.layer], ['exceedsLimit', layer])
  }
})

test('medium effort under a high floor is refused and names the policy', () => {
  const result = explain('providers.effort', { run: { providers: { effort: 'medium' } } })
  assert.ok(result.error === 'exceedsLimit')
  assert.deepEqual([result.layer, result.limits], ['run', [{ kind: 'min', by: 'project policy', revision: 'policy-2', value: 'high' }]])
  // Without the pin only the permitted high route remains.
  assert.equal(explain('providers.effort').error, undefined)
})

test('a private reference shows its source and never its value', () => {
  const secret = { profile: { providers: { account: { ref: 'acct-losing' }, routes: { main: { account: 'acct-nested', speed: 1 } } } },
    project: { providers: { account: { ref: 'acct-winning' } } } }
  const hide = ['providers.account', 'providers.routes.main.account']
  const account = explain('providers.account.ref', secret, [], hide)
  assert.deepEqual(account, { error: undefined, key: 'providers.account.ref', layer: 'project', revision: 'project-1', hidden: true, limits: [],
    replaced: [{ layer: 'default', revision: 'p1' }, { layer: 'profile', revision: 'profile-1' }] })
  // One private field inside a larger value hides all of it.
  const routes = explain('providers.routes', secret, [], hide)
  assert.ok(routes.error === undefined && routes.hidden && !('value' in routes))
  assert.doesNotMatch(JSON.stringify([account, routes]), /acct/)
  // A refusal and its limit stay private too.
  const capped = explain('workspace.slots', { run: { workspace: { slots: 8765 } } }, [{ ...machine, max: 4321 }], ['workspace.slots'])
  assert.ok(capped.error === 'exceedsLimit')
  assert.deepEqual([capped.limits, /8765|4321/.test(JSON.stringify(capped))], [[{ kind: 'max', by: 'machine', revision: 'm1' }], false])
  // A longer name that only starts the same is another setting.
  assert.ok('value' in explain('workspace.slotsNote', {}, [], ['workspace.slots']))
  assert.ok('value' in explain('workspace.slots', {}, [], ['workspace.retention']))
  assert.ok('value' in explain('workspace.slots', {}, [], ['workspace.retention.mode']))
})

test('the tightest limit wins, and limits that cannot both hold are refused', () => {
  const slots = (...bounds: Partial<Bound>[]) => explain('workspace.slots', {}, bounds.map((bound, i) => ({ key: 'workspace.slots', by: 'b' + i, revision: '1', ...bound })))
  const names = (result: ReturnType<typeof slots>) => 'limits' in result ? result.limits?.map(({ kind, by }) => kind + ' ' + by) : undefined
  assert.deepEqual(names(slots({ max: 9 }, { max: 3 }, { max: 5 }, { min: 1 }, { min: 2 })), ['min b4', 'max b1'])
  // Only the limit that was broken is blamed.
  assert.deepEqual(names(slots({ min: 1 }, { max: 1 })), ['max b1'])
  const clash = slots({ max: 3 }, { min: 5 })
  assert.deepEqual([clash.error, names(clash)], ['conflictingBounds', ['min b1', 'max b0']])
  assert.equal(slots({ min: 2, max: 2 }).error, undefined)
  assert.deepEqual(names(slots({ max: 3 }, { max: 3 })), ['max b0'])
})

test('a rule that would protect nothing is refused', () => {
  const bad = (bound: Partial<Bound>, more: Bound[] = []) => explain('workspace.slots', {}, [{ ...machine, ...bound }, ...more])
  assert.deepEqual(bad({ key: 'workspace.slot' }), { error: 'invalidRule', key: 'workspace.slot' })
  for (const bound of [{ max: undefined }, { max: NaN }, { max: Infinity }, { min: -Infinity }, { max: 'four' }, { order: efforts }]) assert.deepEqual(bad(bound), { error: 'invalidRule', key: 'workspace.slots' })
  assert.equal(explain('providers.effort', {}, [{ ...floor, min: 'huge' }]).error, 'invalidRule')
  assert.equal(explain('providers.effort', {}, [floor, { ...floor, order: ['high', 'low'] }]).error, 'invalidRule')
  for (const order of [['high', 'medium', 'high'], ['low', '', 'high'], ['low', 7, 'high'], 'low']) {
    assert.deepEqual(explain('providers.effort', { run: { providers: { effort: 'medium' } } }, [{ ...floor, order } as Bound]), { error: 'invalidRule', key: 'providers.effort' })
  }
  assert.deepEqual(explain('workspace.slots', {}, [], ['providers.acount']), { error: 'invalidRule', key: 'providers.acount' })
  // Rules for a package that is not in use wait until it is.
  assert.equal(explain('workspace.slots', { owners: [workspace] }, [machine, floor], ['providers.account']).error, undefined)
  assert.deepEqual(explain('providers.effort', { owners: [workspace] }), { error: 'unknownKey', key: 'providers.effort' })
  assert.deepEqual(explain('workspace.retention'), { error: 'unknownKey', key: 'workspace.retention' })
})

test('a value that cannot be compared with the limit is outside it', () => {
  for (const slots of [null, '3', true, []]) assert.equal(explain('workspace.slots', { project: { workspace: { slots } } }).error, 'exceedsLimit')
  assert.equal(explain('providers.effort', { project: { providers: { effort: 'extreme' } } }).error, 'exceedsLimit')
})

test('a simulated host previews an effort override and holds a stale or wider one', () => {
  // The host has already checked who signed the grant. It previews and writes nothing.
  // Two different tags for one field hold the choice before anything is resolved.
  function preview(options: object, expiresMs = 200, tags: string[] = []) {
    if (new Set(tags.filter(tag => tag.startsWith('effort:'))).size > 1) return 'conflictingTags'
    const owners = [workspace, providers], run = { id: 'r1', project: 'garden', revision: 'grant-1', expiresMs, values: { providers: options } }
    const result = resolveSettings({ project: 'garden', owners, activeRun: 'r1', nowMs: 100, profile: none, projectValues: none, run })
    if (result.error) return result.error
    if (!result.runApplied) return 'staleGrant'
    const shown = explainSetting({ key: 'providers.effort', settings: result, bounds: [{ ...floor, min: 'medium' }], sensitive: [] })
    return shown.error ?? (shown.layer + ' ' + shown.value)
  }
  assert.equal(preview({ effort: 'medium' }), 'run medium')
  assert.equal(preview({ effort: 'low' }), 'exceedsLimit')
  assert.equal(preview({ effort: 'medium' }, 100), 'staleGrant')
  assert.equal(preview({ effort: 'medium' }, 200, ['effort:medium', 'effort:high']), 'conflictingTags')
  assert.equal(preview({ effort: 'medium' }, 200, ['effort:medium', 'effort:medium', 'area:docs']), 'run medium')
  assert.equal(preview({ effort: 'medium', billing: { fallback: true } }), 'lockedKey')
})

test('the answer is a copy', () => {
  const now = settings({ project: { providers: { routes: { a: 1 } }, workspace: { slots: 3 } } }), saved = structuredClone(now)
  const result = explainSetting({ key: 'providers.routes', settings: now, bounds: [], sensitive: [] })
  assert.ok(result.error === undefined)
  Object.assign(result.value as object, { a: 2 })
  result.replaced[0].revision = 'changed'
  assert.deepEqual(now, saved)
})

test('bounded: a value passes exactly when it meets every limit', () => {
  // Every value 0 to 3 or null, with every pair of limits whose ends are 0 to 3
  // or open. Each limit is judged alone here, without looking for the tightest.
  const ends = [undefined, 0, 1, 2, 3], pairs = ends.flatMap(min => ends.map(max => ({ min, max }))).filter(({ min, max }) => min !== undefined || max !== undefined)
  let cases = 0
  for (const slots of [null, 0, 1, 2, 3]) {
    const now = settings({ project: { workspace: { slots } } })
    for (const one of pairs) for (const two of pairs) {
      const bounds = [one, two].map((pair, i) => ({ key: 'workspace.slots', by: 'b' + i, revision: '1', ...pair }))
      const { error } = explainSetting({ key: 'workspace.slots', settings: now, bounds, sensitive: [] })
      const meets = (value: number) => [one, two].every(({ min = 0, max = 3 }) => value >= min && value <= max)
      const possible = [0, 1, 2, 3].some(meets)
      assert.equal(error, !possible ? 'conflictingBounds' : slots !== null && meets(slots) ? undefined : 'exceedsLimit', JSON.stringify([slots, one, two]))
      cases++
    }
  }
  assert.equal(cases, 2880)
})
