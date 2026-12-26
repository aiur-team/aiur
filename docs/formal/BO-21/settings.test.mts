import assert from 'node:assert/strict'
import test from 'node:test'
import { count, review, workspace } from './owners.mts'
import { explain, resolve, type Bound, type Input, type Refusal, type Settings, type Weaker } from './settings.mts'

const input = (change: Partial<Input> = {}): Input => ({ project: 'garden', activeRun: 'r', nowMs: 10, owners: [workspace(), review], profile: { workspace: { slots: 2 } },
  projectValues: { workspace: { slots: 3 } }, bounds: [], ...change })
const good = (result: Settings | Refusal) => { assert.ok(result.error === undefined); return result }
const preference = (slots: unknown, change = {}) => ({ id: 'r', project: 'garden', endsMs: 20, values: { workspace: { slots } }, ...change })

test('BO-21 allowed: the project beats the profile, and a run beats both', () => {
  const first = good(resolve(input({ profile: { workspace: { slots: 2 }, provider: 'broken' } })))
  assert.deepEqual([first.values['workspace.slots'], first.from['workspace.slots'].map(({ layer }) => layer), first.ignored], [3, ['default', 'profile', 'project'], ['provider']])
  assert.equal(good(resolve(input({ run: preference(4) }))).values['workspace.slots'], 4)
  assert.equal(first.revision, good(resolve(input({ owners: [review, workspace()], profile: {} }))).revision)
  assert.notEqual(first.revision, good(resolve(input({ owners: [{ ...workspace(), fields: { ...workspace().fields, idle: { default: 48, valid: count } } }, review] }))).revision)
})

test('BO-21 refused: a value above the cap, a misspelled key, null, a locked rule, and a private value stays private', () => {
  const cap: Bound[] = [{ key: 'workspace.slots', by: 'machine', max: 4 }]
  assert.deepEqual(resolve(input({ run: preference(8), bounds: cap })), { error: 'outside limit', key: 'workspace.slots', by: 'machine' })
  assert.deepEqual(resolve(input({ projectValues: { workspace: { slot: 3 } } })), { error: 'unknown key', key: 'workspace.slot', by: 'project' })
  assert.deepEqual(resolve(input({ projectValues: { workspace: { ['constructor' as string]: 3 } } })), { error: 'unknown key', key: 'workspace.constructor', by: 'project' })
  assert.equal(good(resolve(input({ owners: [{ ...workspace(5), id: 'constructor' }] }))).values['constructor.slots'], 5)
  assert.deepEqual(resolve(input({ profile: { workspace: { slots: null } } })), { error: 'wrong value', key: 'workspace.slots', by: 'profile' })
  assert.deepEqual(resolve(input({ run: { ...preference(3), values: { review: { required: false } } } })), { error: 'locked', key: 'review.required', by: 'run' })
  assert.deepEqual([resolve(input({ owners: [review, review] })).error, resolve(input({ bounds: [{ key: 'workspace.slot', by: 'machine', max: 4 }] })).error,
    resolve(input({ bounds: [...cap, { key: 'workspace.slots', by: 'team', min: 5 }] })).error], ['duplicate owner', 'unknown limit', 'limits conflict'])
  for (const bound of [{}, { max: NaN }, { min: NaN, max: 9 }]) assert.equal(resolve(input({ bounds: [{ key: 'workspace.slots', by: 'machine', ...bound }] })).error, 'wrong limit')
  assert.deepEqual(resolve(input({ owners: [workspace(0)] })), { error: 'wrong value', key: 'workspace.slots', by: 'default' })
  assert.deepEqual([resolve(input({ profile: { workspace: 'two' } })).error, resolve(input({ profile: { workspace: [2] } })).error,
    resolve(input({ profile: { workspace: null } })).error], ['wrong value', 'wrong value', 'wrong value'])
  // A cap and a floor of the same number leave exactly that number.
  assert.equal(resolve(input({ bounds: [{ key: 'workspace.slots', by: 'machine', max: 3 }, { key: 'workspace.slots', by: 'team', min: 3 }] })).error, undefined)
  // Of two caps the smaller one counts, in both orders. A limit of an unused package says nothing here.
  const caps: Bound[] = [{ key: 'workspace.slots', by: 'machine', max: 9 }, { key: 'workspace.slots', by: 'team', max: 2 }]
  for (const bounds of [caps, [...caps].reverse()]) assert.deepEqual(resolve(input({ bounds })), { error: 'outside limit', key: 'workspace.slots', by: 'team' })
  // A misspelled package name looks like a package that is not in use. The limit is listed, so a person can see that it protects nothing.
  const typing = good(resolve(input({ projectValues: { workspace: { slots: 9 } }, bounds: [{ key: 'workspce.slots', by: 'machine', max: 4 }] })))
  assert.deepEqual([typing.values['workspace.slots'], typing.ignored], [9, ['workspce.slots']])
  // The run preference has no end, so nobody knows whether it still counts.
  const endless = { ...preference(4), endsMs: undefined as unknown as number }
  assert.equal(good(resolve(input({ run: endless }))).values['workspace.slots'], 3)
  const settings = good(resolve(input({ profile: { workspace: { slots: 777 } }, projectValues: { workspace: { slots: 555 } }, bounds: [{ key: 'workspace.slots', by: 'machine', max: 999 }] })))
  const about = (weaker?: 'show the replaced value' | 'show the limit') => JSON.stringify(explain(settings, 'workspace.slots', new Set(['workspace.slots']), weaker))
  assert.deepEqual(JSON.parse(about()), { key: 'workspace.slots', layer: 'project', replaced: ['default', 'profile'], limitedBy: [{ by: 'machine' }], hidden: true })
  // 777 was replaced, 555 is used and 999 is the limit.
  assert.deepEqual([about(), about('show the replaced value'), about('show the limit')].map(text => text.match(/777|555|999/g)), [null, ['777'], ['999']])
})

function layers(weaker?: Weaker) {
  const slots = ['absent', 2, 3, 9, null] as const, section = (value: typeof slots[number], more = {}) => ({ workspace: { ...(value !== 'absent' && { slots: value }), ...more } })
  let accepted = 0, refused = 0
  const faults = new Set<string>()
  for (const profile of slots) for (const project of slots) for (const own of slots) for (const kind of ['now', 'at its end', 'other run', 'other project'] as const)
    for (const cap of [4, undefined]) for (const floor of [2, undefined]) for (const flags of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const broken = !!(flags & 1), misspelled = !!(flags & 2), unlocks = !!(flags & 4)
      const result = resolve(input({ profile: { ...section(profile), ...(broken && { provider: 'broken' }) }, projectValues: section(project, misspelled ? { [broken ? 'constructor' : 'slot']: 1 } : {}),
        run: { id: kind === 'other run' ? 'q' : 'r', project: kind === 'other project' ? 'yard' : 'garden', endsMs: kind === 'at its end' ? 10 : 20,
          values: { ...section(own), ...(unlocks && { review: { required: false } }) } },
        bounds: [...(cap ? [{ key: 'workspace.slots', by: 'machine', max: cap }] : []), ...(broken ? [{ key: 'workspce.slots', by: 'machine', max: 1 }] : []),
          ...(floor ? [{ key: 'workspace.slots', by: 'team', min: floor }] : [])] }), weaker)
      // Judged on how the input was built.
      const heard = kind === 'now' ? [own, project, profile] : [project, profile], winner = heard.find(value => value !== 'absent') ?? 1
      const wrong = heard.includes(null) || misspelled || (unlocks && kind === 'now') || Number(winner) > (cap ?? 9) || Number(winner) < (floor ?? 1)
      if (result.error === undefined) {
        accepted++
        if (wrong) faults.add('accepted')
        else if (result.values['workspace.slots'] !== winner || result.values['review.required'] !== true) faults.add('wrong winner')
        else if (result.ignored.join() !== (broken ? 'provider,workspce.slots' : '')) faults.add('unused section lost')
      } else { refused++; if (!wrong) faults.add('refused without reason') }
    }
  return { accepted, refused, faults: [...faults] }
}

test('BO-21 bounded: every combination of layers, limits and mistakes', () => {
  assert.deepEqual(layers(), { accepted: 3_544, refused: 12_456, faults: [] })
})

test('BO-21 negative control: each weaker rule for values breaks the promise it was meant to keep', () => {
  const values: Record<Weaker, string> = {
    'profile beats project': 'wrong winner', 'any run': 'wrong winner', 'any project': 'wrong winner', 'the end still counts': 'wrong winner', 'ignore unknown keys': 'accepted',
    'null is absent': 'accepted', 'inherited names count': 'accepted', 'hide an unused limit': 'unused section lost',
    'check every section': 'refused without reason', 'a run may unlock': 'accepted', 'no cap': 'accepted', 'no floor': 'accepted', 'cut to the cap': 'accepted', 'check only the winner': 'accepted',
  }
  for (const [weaker, fault] of Object.entries(values)) assert.ok(layers(weaker as Weaker).faults.includes(fault), weaker)
})
