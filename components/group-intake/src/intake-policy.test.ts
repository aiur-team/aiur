import assert from 'node:assert/strict'
import test from 'node:test'
import { proposalDigest, validateProposal, type Claim, type Lookup, type Proposal } from './intake-policy.ts'

// Synthetic lookups. The caller owns the search, the claim read and any edit.
const claim = (generation: string, holder = 'ann'): Claim => ({ holder, generation })
const ticket = (more = {}) => ({ project: 'A', ref: '7', revision: '7', claim: claim('4'), overlap: ['restore'], ...more })
const lookup = (candidates = [ticket()], more = {}) => ({ scope: ['A'], complete: true, candidates, ...more })
const extend: Proposal = { project: 'A', action: 'extend', needs: ['restore', 'autosave'], target: '7' }
const create: Proposal = { project: 'A', action: 'create', needs: ['export'] }

function check(proposal: Proposal, fresh: Lookup = lookup(), { reviewed = lookup(), actor = 'bot', digest = proposalDigest(proposal) } = {}) {
  return validateProposal({ proposal, actor, fresh, review: { proposalDigest: digest, actor: 'bot', lookup: reviewed } })
}
const stale = (...changes: object[]) => ({ kind: 'stale', changes })
const changed = (what: string, ref = '7', project = 'A') => ({ ref, project, what })

test('an unchanged review allows the edit and any later version is stale', () => {
  assert.deepEqual(check(extend), { kind: 'current', action: 'extend', project: 'A', target: { ref: '7', expectedRevision: '7', claim: claim('4') } })
  assert.deepEqual(check(extend, lookup([ticket({ revision: '8' })])), stale(changed('revision')))
  const later = lookup([ticket({ revision: '8' })])
  assert.equal(check(extend, later, { reviewed: later }).kind, 'current', 'a new review recovers')
})

test('creating beside a match needs a reason', () => {
  assert.deepEqual(check(create), { kind: 'reasonRequired', matches: ['7'] })
  assert.equal(check({ ...create, reason: ' ' }).kind, 'reasonRequired')
  assert.deepEqual(check({ ...create, reason: 'Export is a separate outcome' }), { kind: 'current', action: 'create', project: 'A' })
  const unrelated = lookup([ticket({ overlap: [] })])
  assert.equal(check(create, unrelated, { reviewed: unrelated }).kind, 'current')
})

test('a claim that moved away and came back is stale, and an unread owner is incomplete', () => {
  assert.deepEqual(check(extend, lookup([ticket({ claim: claim('5', 'ben') })])), stale(changed('claim')))
  assert.deepEqual(check(extend, lookup([ticket({ claim: claim('6') })])), stale(changed('claim')))
  assert.deepEqual(check(extend, lookup([ticket({ claim: null })])), stale(changed('claim')))
  const free = lookup([ticket({ claim: null })])
  assert.equal(check(extend, free, { reviewed: free }).kind, 'current')
  assert.deepEqual(check(extend, lookup(), { reviewed: free }), stale(changed('claim')), 'another machine started the work')
  for (const unread of ['unknown', undefined, { holder: 'ann', generation: '' }, { holder: '', generation: '4' }])
    assert.deepEqual(check(extend, lookup([ticket({ claim: unread })])), { kind: 'incomplete', missing: ['current owner of 7'] })
  const blind = lookup([ticket({ claim: 'unknown' })])
  assert.deepEqual(check(extend, lookup(), { reviewed: blind }), { kind: 'incomplete', missing: ['reviewed owner of 7'] })
})

test('a match that appears or disappears after an approved review is shown again', () => {
  const none = lookup([])
  assert.equal(check(create, none, { reviewed: none }).kind, 'current')
  assert.deepEqual(check(create, lookup([ticket({ ref: 'C' })]), { reviewed: none }), stale(changed('added', 'C')))
  assert.deepEqual(check(extend, none), stale(changed('removed')))
  // The same number in another project is a different ticket.
  const both = { scope: ['A', 'B'] }
  assert.deepEqual(check(extend, lookup([ticket({ project: 'B' })], both), { reviewed: lookup([ticket()], both) }),
    stale(changed('added', '7', 'B'), changed('removed')))
})

test('a changed proposal or actor needs another review', () => {
  const digest = proposalDigest(extend)
  for (const edit of [{ needs: ['restore'] }, { action: 'consolidate' as const }, { reason: 'new' }])
    assert.deepEqual(check({ ...extend, ...edit }, lookup(), { digest }), stale({ what: 'proposal' }))
  assert.equal(check({ ...extend, needs: ['autosave', 'restore'] }, lookup(), { digest }).kind, 'current')
  assert.deepEqual(check(extend, lookup(), { actor: 'other' }), stale({ what: 'actor' }))
})

test('a partial search or unproven project never allows an edit', () => {
  const partial = lookup([], { complete: false }), none = lookup([])
  assert.deepEqual(check(create, partial, { reviewed: none }), { kind: 'incomplete', missing: ['current search'] })
  assert.deepEqual(check(create, none, { reviewed: partial }), { kind: 'incomplete', missing: ['reviewed search'] })
  // Work meant for A cannot use a search that only covered B.
  const other = lookup([], { scope: ['B'] })
  assert.deepEqual(check(create, other, { reviewed: other }), { kind: 'incomplete', missing: ['reviewed scope A', 'current scope A'] })
  assert.deepEqual(check(create, none, { reviewed: lookup([], { scope: ['A', 'shared'] }) }), { kind: 'incomplete', missing: ['current scope shared'] })
  for (const rows of [[ticket(), ticket({ revision: '8' })], [ticket({ revision: '' })]])
    assert.deepEqual(check(extend, lookup(rows)), { kind: 'incomplete', missing: ['current ticket 7'] })
})

test('a ticket outside the searched scope leaves either lookup incomplete and stays hidden', () => {
  const foreign = ticket({ project: 'B', revision: 'hidden', claim: claim('hidden', 'hidden') })
  const gap = (...names: string[]) => ({ kind: 'incomplete', missing: names.map(name => name + ' ticket outside scope') })
  for (const proposal of [extend, { ...create, reason: 'Export is a separate outcome' }])
    // Ticket 7 of B is not ticket 7 of A, whatever its place in the list.
    for (const rows of [[foreign], [ticket(), foreign], [foreign, ticket()], [ticket(), foreign, foreign]]) {
      assert.deepEqual(check(proposal, lookup(rows)), gap('current'))
      assert.deepEqual(check(proposal, lookup(), { reviewed: lookup(rows) }), gap('reviewed'))
      assert.deepEqual(check(proposal, lookup(rows), { reviewed: lookup(rows) }), gap('reviewed', 'current'))
    }
  assert.deepEqual(check(extend, lookup([ticket({ project: 'B', ref: '', claim: 'unknown' })])), gap('current'))
  for (const project of [undefined, null, 7, '', ' ']) {
    const rows = [ticket(), ticket({ project, ref: '9' })]
    assert.deepEqual(check(extend, lookup(rows)), gap('current'))
    // Listing a blank project as searched does not make it one.
    assert.deepEqual(check(extend, lookup(rows, { scope: ['A', project] })), gap('current'))
  }
  assert.equal(check(extend).kind, 'current', 'a repaired search recovers')
})

test('every mix of three projects gives the expected decision for the searched scope', () => {
  const lists = ['', 'A', 'B', 'C', 'AB', 'AC', 'BC', 'ABC'], seen: Record<string, number> = {}
  // An extension of ticket 7 in A. Each letter is a project with its own ticket 7.
  function expected(scope: string, reviewed: string, fresh: string) {
    if ([...reviewed + fresh].some(project => !scope.includes(project))) return 'incomplete'
    if (reviewed !== fresh) return 'stale'
    return reviewed.startsWith('A') ? 'current' : 'invalid'
  }
  for (const scope of ['A', 'AB', 'ABC']) for (const reviewed of lists) for (const fresh of lists) {
    const search = (projects: string) => lookup([...projects].map(project => ticket({ project })), { scope: [...scope] })
    const result = check(extend, search(fresh), { reviewed: search(reviewed) })
    assert.equal(result.kind, expected(scope, reviewed, fresh), [scope, reviewed, fresh].join('/'))
    if (result.kind === 'current') assert.deepEqual([result.project, result.target?.ref], ['A', '7'])
    seen[result.kind] = (seen[result.kind] ?? 0) + 1
  }
  // Allowed pairs of lists: 2 x 2, 4 x 4 and 8 x 8 of 64 each.
  assert.deepEqual(seen, { incomplete: 108, stale: 70, current: 7, invalid: 7 })
})

test('a target must be a reviewed match in the destination project', () => {
  assert.deepEqual(check({ ...extend, target: '9' }), { kind: 'invalid', problem: 'target' })
  // Ticket 7 covers the work, so an unrelated ticket 9 cannot take it.
  const beside = lookup([ticket(), ticket({ ref: '9', overlap: [] })])
  for (const action of ['extend', 'split', 'consolidate'] as const)
    assert.deepEqual(check({ ...extend, action, target: '9' }, beside, { reviewed: beside }), { kind: 'invalid', problem: 'target' })
  assert.equal(check(extend, beside, { reviewed: beside }).kind, 'current')
  const elsewhere = lookup([ticket({ project: 'B' })], { scope: ['A', 'B'] })
  assert.deepEqual(check(extend, elsewhere, { reviewed: elsewhere }), { kind: 'invalid', problem: 'target' })
  for (const bad of [{ ...create, target: '7' }, { ...extend, target: undefined }, { ...create, needs: [] }, { ...create, needs: [''] },
    { ...create, project: '' }, { ...extend, action: 'delete' as 'extend' }])
    assert.deepEqual(check(bad), { kind: 'invalid', problem: 'proposal' })
  assert.deepEqual(check(create, lookup(), { actor: '' }), { kind: 'invalid', problem: 'proposal' })
})
