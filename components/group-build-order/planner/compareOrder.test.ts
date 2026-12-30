import assert from 'node:assert/strict'
import test from 'node:test'
import { compareOrder, summarizePrerequisites } from './compareOrder.ts'

const pin = { project: 'studio', revision: 'r2', grant: 'g1' }
const viewer = { ...pin, readable: ['10', '11', '12'], asOfMs: 100, maxAgeMs: 10 }
const ten = { id: '10', rank: 1, needs: ['11'] }
const eleven = { id: '11', rank: 2, needs: [], closed: true }
const plan = { ...pin, observedMs: 90, rows: [eleven, ten] }

test('display rank survives the opposite dependency and a tracker closure leaves delivery unknown', () => {
  const saved = structuredClone(plan)
  const result = compareOrder(plan, viewer)
  assert.equal(result.kind, 'compared')
  assert.deepEqual(result.rows, [
    { id: '10', rank: 1, closed: null, delivery: 'unknown' },
    { id: '11', rank: 2, closed: true, delivery: 'unknown' },
  ])
  assert.deepEqual(result.counts, { input: 2, output: 2 })
  assert.deepEqual(result.conflicts, [{ ticket: '10', on: '11', reason: 'prerequisite ranked later' }])
  assert.deepEqual(result.holds, [{ ticket: '10', on: '11', reason: 'closed without landing evidence' }])
  assert.deepEqual(result.waves, [['11'], ['10']])
  assert.deepEqual([result.revision, result.observedMs, result.stale], ['r2', 90, false])
  assert.deepEqual(plan, saved)
})

const proof = { ...pin, observedMs: 95, landed: ['11'], live: [] }

test('a malformed JSON clock is invalid before any comparison with evidence', () => {
  const reader = { ...viewer, asOfMs: JSON.parse('{"toString":null}') }
  assert.deepEqual(compareOrder(plan, reader), { kind: 'invalid' })
  assert.deepEqual(compareOrder({ ...plan, evidence: proof }, reader), { kind: 'invalid' })
})

test('the projected row uses the same ID that passed the access check', () => {
  let reads = 0
  const row = { ...ten, get id() { return ++reads === 1 ? ten.id : 'changed' } }
  const result = compareOrder({ ...plan, rows: [eleven, row] }, viewer)
  assert.equal(result.kind, 'compared')
  assert.deepEqual(result.rows.map(item => item.id), ['10', '11'])
  assert.deepEqual(result.waves, [['11'], ['10']])
  assert.equal(reads, 1)
})

test('only fresh evidence of this revision settles a dependency. Landing alone never implies live', () => {
  for (const live of [[], ['11']]) {
    const result = compareOrder({ ...plan, evidence: { ...proof, live } }, viewer)
    assert.equal(result.kind, 'compared')
    assert.equal(result.rows[1].delivery, live.length ? 'live' : 'landed')
    assert.deepEqual(result.holds, [])
    assert.equal(result.conflicts.length, 1)
    assert.equal(result.evidenceObservedMs, 95)
  }
  for (const snapshot of [
    { ...plan, observedMs: 89, evidence: proof },
    { ...plan, evidence: { ...proof, observedMs: 89, live: ['11'] } },
  ]) {
    const result = compareOrder(snapshot, viewer)
    assert.equal(result.kind, 'compared')
    assert.equal(result.stale, true)
    assert.equal(result.rows[1].delivery, 'unknown')
    assert.deepEqual(result.holds, [{ ticket: '10', on: '11', reason: 'stale evidence' }])
  }
})

test('revocation, different scope or unapproved rows and evidence disclose no identifiers or counts', () => {
  const denied = { kind: 'denied' }
  assert.deepEqual(compareOrder(plan, null), denied)
  assert.deepEqual(compareOrder(plan, { ...viewer, readable: ['10'] }), denied)
  for (const change of [{ project: 'other' }, { revision: 'r1' }, { grant: 'revoked' }, { grant: '' }]) {
    assert.deepEqual(compareOrder(plan, { ...viewer, ...change }), denied)
    assert.deepEqual(compareOrder({ ...plan, evidence: { ...proof, ...change } }, viewer), denied)
  }
  assert.deepEqual(compareOrder({ ...plan, grant: '' }, { ...viewer, grant: '' }), denied)
  assert.deepEqual(compareOrder({ ...plan, evidence: { ...proof, landed: ['secret'] } }, viewer), denied)
})

test('equal ranks retain caller order and explain conflicts in that order', () => {
  const tied = { ...eleven, rank: 1 }
  for (const rows of [[ten, tied], [tied, ten]]) {
    const result = compareOrder({ ...plan, rows }, viewer)
    assert.equal(result.kind, 'compared')
    assert.deepEqual(result.rows.map(row => row.id), rows.map(row => row.id))
    assert.deepEqual(result.conflicts, rows[0] === ten
      ? [{ ticket: '10', on: '11', reason: 'prerequisite later in tie' }] : [])
  }
})

test('a permitted missing ID never aliases a qualified row. Unknown lists and restricted needs withhold waves', () => {
  const missing = compareOrder({ ...plan, rows: [ten, { ...eleven, id: 'team/11' }] },
    { ...viewer, readable: [...viewer.readable, 'team/11'] })
  assert.equal(missing.kind, 'compared')
  assert.deepEqual(missing.counts, { input: 2, output: 2 })
  assert.deepEqual(missing.holds, [{ ticket: '10', on: '11', reason: 'missing prerequisite' }])
  assert.deepEqual(missing.conflicts, [])
  assert.equal(missing.waves, null)
  const unknown = compareOrder({ ...plan, rows: [{ ...ten, needs: null }] }, viewer)
  assert.equal(unknown.kind, 'compared')
  assert.deepEqual(unknown.holds, [{ ticket: '10', reason: 'unknown prerequisites' }])
  assert.equal(unknown.waves, null)
  const hidden = (needs: string[]) => compareOrder({ ...plan, rows: [{ ...ten, needs }] }, viewer)
  const restricted = hidden(['private/11'])
  assert.equal(restricted.kind, 'compared')
  assert.equal(restricted.waves, null)
  assert.deepEqual(restricted.holds, [{ ticket: '10', reason: 'restricted prerequisite' }])
  assert.deepEqual(restricted, hidden(['private/12', 'private/13']))
})

test('a reversed edge gives a closed witness with ranks intact and no ordering claim', () => {
  const cycle = { ...plan, rows: [{ ...eleven, needs: ['10'] }, ten], evidence: proof }
  const result = compareOrder(cycle, viewer)
  assert.equal(result.kind, 'cycle')
  assert.deepEqual(result.cycle, ['10', '11', '10'])
  assert.deepEqual(result.rows.map(row => row.id), ['10', '11'])
  assert.deepEqual(result.counts, { input: 2, output: 2 })
  assert.equal(result.waves, null)
  assert.deepEqual(compareOrder(cycle, { ...viewer, readable: ['10'] }), { kind: 'denied' })
})

test('a cycle preserves unrelated holds, stale evidence and restricted gaps without leaking references', () => {
  const reader = { ...viewer, readable: [...viewer.readable, '13'] }
  const rows = [ten, { ...eleven, needs: ['10'] },
    { id: '12', rank: 0, needs: ['13', 'private/14'] }, { ...eleven, id: '13', rank: 4 }]
  const result = compareOrder({ ...plan, rows, evidence: proof }, reader)
  assert.equal(result.kind, 'cycle')
  assert.deepEqual(result.cycle, ['10', '11', '10'])
  assert.equal(result.waves, null)
  assert.deepEqual(result.gaps, [{ ticket: '12', reason: 'restricted prerequisite' }])
  assert.deepEqual(result.holds, [
    ...result.gaps,
    { ticket: '11', on: '10', reason: 'unverified' },
    { ticket: '12', on: '13', reason: 'closed without landing evidence' },
  ])
  assert.doesNotMatch(JSON.stringify(result), /private/)
  const stale = compareOrder({ ...plan, rows, evidence: { ...proof, observedMs: 89 } }, reader)
  assert.equal(stale.kind, 'cycle')
  assert.deepEqual(stale.holds, [
    ...result.gaps,
    { ticket: '10', on: '11', reason: 'stale evidence' },
    { ticket: '11', on: '10', reason: 'stale evidence' },
    { ticket: '12', on: '13', reason: 'stale evidence' },
  ])
})

test('a bare ID and a qualified ID with the same suffix resolve exactly, including proofs and cycles', () => {
  const team = { ...eleven, id: 'team/11' }
  const reader = { ...viewer, readable: [...viewer.readable, team.id] }
  const rows = [ten, team, eleven]
  const result = compareOrder({ ...plan, rows, evidence: { ...proof, landed: [team.id] } }, reader)
  assert.equal(result.kind, 'compared')
  assert.deepEqual(result.rows.map(row => row.id), ['10', 'team/11', '11'])
  assert.deepEqual(result.waves, [['11', 'team/11'], ['10']])
  assert.deepEqual(result.conflicts, [{ ticket: '10', on: '11', reason: 'prerequisite ranked later' }])
  assert.deepEqual(result.holds, [{ ticket: '10', on: '11', reason: 'closed without landing evidence' }])
  const loop = compareOrder({ ...plan, rows: [ten, { ...team, needs: ['10'] },
    { ...eleven, needs: [team.id] }], evidence: proof }, reader)
  assert.equal(loop.kind, 'cycle')
  assert.deepEqual(loop.cycle, ['10', '11', 'team/11', '10'])
  const slash = compareOrder({ ...plan, rows: [{ id: 'team/', rank: 1, needs: ['team/'] }] },
    { ...viewer, readable: ['team/'] })
  assert.equal(slash.kind, 'cycle')
  assert.deepEqual(slash.cycle, ['team/', 'team/'])
})

test('duplicate identities, unusable metadata and contradictory evidence fail without a partial result', () => {
  const invalid = { kind: 'invalid' }
  for (const snapshot of [
    { ...plan, rows: [ten, ten] },
    { ...plan, rows: [{ ...ten, needs: ['11', '11'] }] },
    { ...plan, rows: [{ ...ten, rank: NaN }] },
    { ...plan, rows: [{ ...ten, needs: [''] }] },
    { ...plan, observedMs: 101 },
    { ...plan, evidence: { ...proof, observedMs: -1 } },
    { ...plan, evidence: { ...proof, live: ['10'] } },
    { ...plan, evidence: { ...proof, landed: ['11', '11'] } },
  ]) assert.deepEqual(compareOrder(snapshot, viewer), invalid)
  assert.deepEqual(compareOrder({ ...plan, evidence: proof }, { ...viewer, maxAgeMs: NaN }), invalid)
  assert.deepEqual(compareOrder({ ...plan, evidence: proof }, { ...viewer, asOfMs: 94 }), invalid)
})

test('opaque IDs and explicit empty input survive. A tracker may report an open check', () => {
  const empty = compareOrder({ ...plan, rows: [] }, viewer)
  assert.equal(empty.kind, 'compared')
  assert.deepEqual(empty.counts, { input: 0, output: 0 })
  const rows = [{ ...ten, id: '010' }, { ...eleven, closed: false }]
  const result = compareOrder({ ...plan, rows }, { ...viewer, readable: ['010', '11'] })
  assert.equal(result.kind, 'compared')
  assert.deepEqual(result.holds, [{ ticket: '010', on: '11', reason: 'unverified' }])
})

test('open prerequisites lead the summary while unconfirmed landings stay together in creator order', () => {
  const rows = [
    { ...ten, id: 'team/10', needs: ['11', 'team/11'] }, ten, eleven,
    { ...eleven, id: 'team/11', closed: false },
  ]
  const raw = compareOrder({ ...plan, rows }, { ...viewer, readable: rows.map(row => row.id) })
  assert.equal(raw.kind, 'compared')
  const before = structuredClone(raw)
  assert.deepEqual(summarizePrerequisites(raw), {
    kind: 'compared', revision: 'r2', stale: false,
    groups: [
      { kind: 'open', label: 'Open prerequisite', items: [{ ticket: 'team/10', on: 'team/11' }] },
      { kind: 'unconfirmed', label: 'Landing unconfirmed', items: [
        { ticket: 'team/10', on: '11' }, { ticket: '10', on: '11' },
      ] },
    ],
  })
  assert.deepEqual(raw, before)
})

test('outside notices reveal neither the cause nor the number of omitted prerequisites', () => {
  const compare = (needs: string[]) => compareOrder({ ...plan, rows: [{ ...ten, needs }] }, viewer)
  const missing = compare(['11'])
  assert.equal(missing.kind, 'compared')
  assert.deepEqual(missing.holds, [{ ticket: '10', on: '11', reason: 'missing prerequisite' }])
  for (const result of [missing, compare(['private']), compare(['private', 'secret']), compare(['private', '11', '12'])]) {
    assert.deepEqual(summarizePrerequisites(result), {
      kind: 'compared', revision: 'r2', stale: false,
      groups: [{ kind: 'outside', label: 'Prerequisite outside this list', items: [{ ticket: '10' }] }],
    })
  }
})

test('unknown lists and unknown tracker states stay distinct, including alongside a cycle', () => {
  const rows = [ten, { ...eleven, needs: ['10'] }, { id: '12', rank: 3, needs: null }]
  const result = compareOrder({ ...plan, rows, evidence: proof }, viewer)
  assert.deepEqual(summarizePrerequisites(result), {
    kind: 'cycle', revision: 'r2', stale: false,
    groups: [
      { kind: 'unknown', label: 'Prerequisite status unknown', items: [{ ticket: '11', on: '10' }] },
      { kind: 'unknown-list', label: 'Prerequisites unknown', items: [{ ticket: '12' }] },
    ],
  })
})

test('an old snapshot or old proof yields only historical states, never current open blockers', () => {
  const rows = [
    { ...ten, needs: ['11', '12', '13'] }, eleven,
    { ...eleven, id: '12', closed: false }, { id: '13', rank: 3, needs: [] },
  ]
  const reader = { ...viewer, readable: rows.map(row => row.id) }
  const snapshot = { ...plan, rows, evidence: { ...proof, landed: ['11', '12', '13'] } }
  for (const old of [
    { ...snapshot, observedMs: 89 },
    { ...snapshot, evidence: { ...snapshot.evidence, observedMs: 89 } },
  ]) {
    assert.deepEqual(summarizePrerequisites(compareOrder(old, reader)), {
      kind: 'compared', revision: 'r2', stale: true,
      groups: [{ kind: 'stale', label: 'Stale evidence', items: [
        { ticket: '10', on: '11', lastObserved: 'closed' },
        { ticket: '10', on: '12', lastObserved: 'open' },
        { ticket: '10', on: '13', lastObserved: 'unknown' },
      ] }],
    })
  }
  assert.deepEqual(summarizePrerequisites(compareOrder(snapshot, reader)), {
    kind: 'compared', revision: 'r2', stale: false, groups: [],
  })
})

test('a refused reader or conflicting observations yield no summary', () => {
  for (const reader of [null, { ...viewer, grant: 'revoked' }, { ...viewer, readable: ['10'] }]) {
    assert.deepEqual(summarizePrerequisites(compareOrder(plan, reader)), { kind: 'denied' })
  }
  const conflicting = { ...plan, rows: [ten, eleven, { ...eleven, closed: false }] }
  assert.deepEqual(summarizePrerequisites(compareOrder(conflicting, viewer)), { kind: 'invalid' })
})
