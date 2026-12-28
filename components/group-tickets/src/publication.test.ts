import assert from 'node:assert/strict'
import test from 'node:test'
import { claim, type RepositoryState } from '../../work-claims/src/claim.ts'
import { sampleIntake } from './intake.ts'
import { assessPublication, type PublicationWindow } from './publication.ts'

const target = { target: 'game/main', revision: 'policy-2' }
const fresh = { ...target, key: 'new', kind: 'reserve' } as const
function pulls(count: number, conflicts = 0) {
  return Array.from({ length: count }, (_, n) => ({
    id: 'pr-' + n, head: 'head-' + n, key: 'change-' + n, held: false, draft: false, conflict: n < conflicts, overlap: false,
  }))
}
const full: PublicationWindow = {
  ...target, observedAtMs: 90, expiresAtMs: 110, complete: true, healthy: true,
  limit: 12, freezeAbove: { nonDrafts: 12, conflicts: 3 }, pulls: pulls(12, 3), reserved: [],
}

test('normal pacing at twelve cannot authorize a thirteenth claim when the repository limit is twelve', () => {
  const sample = sampleIntake(undefined, {
    ...target, atMs: 100, sampleMs: 10, horizonMs: 60, window: 12, conflicts: 3, complete: true,
    places: full.pulls.map(row => row.key), baseIncident: false, progress: true, arrivals: 1, landed: 1, oldestActionableMs: 0,
  })
  assert.equal(sample.mode, 'normal')
  const state: RepositoryState = { leases: new Map(), receipts: new Map() }
  const result = claim({
    repoId: fresh.target, workKey: fresh.key, scopes: ['a.ts', 'place:' + fresh.key], holder: 'writer',
    action: 'acquire', ttlMs: 10, expectedGeneration: '0', op: 'start',
  }, { transact: (_, decide) => assessPublication(fresh, full, 100).status === 'fits' ? decide(state, 100) : 'lost' })
  assert.equal(result, 'lost')
  assert.equal(state.leases.size, 0)
})

function check(fields: Partial<PublicationWindow>) {
  return assessPublication(fresh, { ...full, ...fields }, 100)
}

test('a freeze is strictly above the configured limits, and a draft still needs a place', () => {
  const dozen = { ...full, limit: 15 }
  assert.equal(check(dozen).status, 'fits')
  for (const rows of [pulls(13, 3), pulls(12, 4)]) {
    const reading = { ...dozen, pulls: rows }
    assert.equal(check(reading).status, 'hold')
    assert.equal(check({ ...reading, freezeAbove: null }).status, 'fits')
  }
  assert.equal(check({ ...dozen, healthy: false }).status, 'hold')
  const rows = pulls(13, 3)
  rows[0].draft = true
  rows[1].held = true
  const ok = check({ pulls: rows, limit: 14 })
  assert.ok(ok.status === 'fits')
  assert.deepEqual([ok.count, ok.nonDrafts, ok.conflicts, ok.ageMs], [13, 12, 3, 10])
  assert.deepEqual([ok.held, ok.drafts], [['pr-1'], ['pr-0']])
  assert.equal(check({ pulls: rows, limit: 13 }).status, 'hold')
  assert.equal(check({ pulls: [], limit: 0 }).status, 'hold')
  assert.equal(check({ pulls: [], limit: null }).status, 'hold')
})

test('the reservation and its PR are one publication, and an external arrival can still stop the write', () => {
  const rows = pulls(11)
  const reserved = ['new']
  const atLimit = { ...full, pulls: rows, reserved }
  const publish = { ...fresh, kind: 'publish' } as const
  assert.equal(check({ pulls: rows }).status, 'fits')
  assert.equal(check(atLimit).status, 'hold')
  assert.equal(assessPublication(publish, atLimit, 100).status, 'fits')
  assert.equal(assessPublication(publish, { ...atLimit, reserved: [] }, 100).status, 'hold')
  assert.equal(assessPublication(publish, { ...full, reserved }, 100).status, 'hold')
  const live = { ...atLimit, pulls: [...rows, { ...pulls(12)[11], key: fresh.key }] }
  const current = assessPublication(publish, live, 100)
  assert.ok(current.status === 'hold')
  assert.equal(current.count, 12)
  assert.equal(assessPublication(publish, { ...live, limit: 20 }, 100).status, 'hold')
  assert.equal(check({ ...live, limit: 20 }).status, 'hold')
})

test('reordered pages report the same blocking, draft and held PRs', () => {
  const rows = pulls(4)
  rows[2].overlap = rows[3].overlap = true
  rows[0].draft = rows[1].draft = true
  rows[1].held = rows[2].held = true
  const expected = check({ pulls:rows })
  assert.equal(expected.status,'hold')
  assert.deepEqual(check({ pulls:rows.toReversed() }),expected)
})

test('a repair is for the exact open head only and cannot bypass a hold or competing overlap', () => {
  const repair = { ...target, kind: 'repair', key: 'change-0', pull: 'pr-0', head: 'head-0' } as const
  const rows = pulls(13, 4)
  rows[0].overlap = true
  const excess = { ...full, pulls: rows, healthy: false }
  for (const limit of [null, 12]) {
    assert.equal(assessPublication(repair, { ...excess, limit }, 100).status, 'fits')
    assert.equal(check({ ...excess, limit }).status, 'hold')
  }
  for (const wrong of [{ key: 'change-1' }, { pull: 'pr-1' }, { head: 'old' }])
    assert.equal(assessPublication({ ...repair, ...wrong }, excess, 100).status, 'hold')
  rows[0].held = true
  assert.equal(assessPublication(repair, excess, 100).status, 'hold')
  rows[0].held = false
  rows[1].overlap = true
  const blocked = assessPublication(repair, excess, 100)
  assert.ok(blocked.status === 'hold')
  assert.deepEqual(blocked.blocking, ['pr-1'])
})

test('invalid scope, identity, coverage, limits and observation time cannot make room', () => {
  const [one, two] = pulls(2)
  const broken: Partial<PublicationWindow>[] = [
    { target: 'other' }, { revision: 'changed' }, { complete: false }, { observedAtMs: 101 }, { expiresAtMs: 100 },
    { limit: NaN }, { limit: -1 }, { freezeAbove: { nonDrafts: 1.1, conflicts: 1 } },
    { reserved: ['', 'x'] }, { reserved: ['x', 'x'] },
    { pulls: [one, { ...two, id: one.id }] }, { pulls: [one, { ...two, key: one.key }] },
    { pulls: [{ ...one, overlap: null }] }, { pulls: [{ ...one, head: '' }] },
  ]
  for (const field of broken) assert.equal(check({ ...full, pulls: [], ...field }).status, 'unknown')
  assert.equal(assessPublication(fresh, full, NaN).status, 'unknown')
  const repair = { ...fresh, kind: 'repair', key: one.key, pull: one.id, head: one.head } as const
  assert.equal(assessPublication(repair, full, 110).status, 'unknown')
  assert.equal(assessPublication(repair, { ...full, complete: false }, 105).status, 'unknown')
})

test('an independent two-PR table checks all draft, conflict, reservation and room combinations', () => {
  // Each row is one publication. A matched reservation cannot increment its charge.
  const states = ['absent', 'reserved', 'draft', 'draft+lease', 'open', 'open+lease', 'red', 'red+lease']
  let cases = 0
  for (const left of states) for (const right of states) {
    const pair = [left, right]
    const rows = pulls(2).map((row, n) => ({
      ...row, draft: pair[n].startsWith('draft'), conflict: pair[n].startsWith('red'),
    })).filter((_, n) => !['absent', 'reserved'].includes(pair[n]))
    const reserved = pulls(2).filter((_, n) => pair[n] === 'reserved' || pair[n].endsWith('+lease')).map(r => r.key)
    const charged = pair.filter(slot => slot !== 'absent').length
    const stop = pair.some(slot => slot.startsWith('red')) || pair.every(slot => slot.startsWith('open'))
    for (const limit of [0, 1, 2, 3]) {
      const observed = check({ pulls: rows, reserved, limit, freezeAbove: { nonDrafts: 1, conflicts: 0 } })
      assert.ok(observed.status !== 'unknown')
      assert.equal(observed.count, charged)
      assert.equal(observed.frozen, stop)
      assert.equal(observed.status, stop || charged >= limit ? 'hold' : 'fits')
      cases++
    }
  }
  assert.equal(cases, 256)
})
