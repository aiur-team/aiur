import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { observe, type Observation } from '../observe.ts'
import type { Page, Ports } from '../sweep.ts'
import { assessHook, sharedSweep, type HookCheck } from '../recovery.ts'

const target = { repoId: '17', scope: 'demo', visibility: 'private', kind: 'comment' } as const
const edit: Observation = { ...target, source: 'sweep', objectId: '31', version: '2026-06-24T12:01:00Z', normalizedHash: 'edit' }
const hook: Observation = { ...edit, source: 'hook' }
const activity = { edit, firstSeenMs: 10, hook: null }
const sample: HookCheck = { ...target, checkedAtMs: 30, subscription: 'matched', activity }
const policy = { nowMs: 35, maxAgeMs: 5, graceMs: 20 }

test('delivery and configuration are separate, dated findings for the affected repository', () => {
  const missing = { ...sample, subscription: 'missing' as const }
  assert.deepEqual(assessHook(target, missing, policy), {
    ...target, checkedAtMs: 30, subscription: 'missing', delivery: 'stale',
  })
  assert.equal(assessHook(target, { ...missing, activity: 'quiet' }, policy).delivery, 'quiet')
  assert.equal(assessHook(target, { ...sample, subscription: 'wrong-target' }, policy).subscription, 'wrong-target')
  assert.deepEqual(assessHook(target, { ...sample, subscription: 'unknown', activity: 'unknown' }, policy),
    { ...target, checkedAtMs: 30, subscription: 'unknown', delivery: 'unknown' })
  assert.equal(assessHook(target, null, policy).delivery, 'unknown')
})

test('only observed absence through grace is stale, and an exact hook must cover the edit', () => {
  function delivery(change: Partial<Exclude<HookCheck['activity'], string>>) {
    return assessHook(target, { ...sample, activity: { ...activity, ...change } }, policy).delivery
  }
  assert.equal(delivery({ firstSeenMs: 11 }), 'pending')
  assert.equal(delivery({}), 'stale')
  assert.equal(delivery({ hook: 'unknown' }), 'unknown')
  assert.equal(delivery({ hook: { ...hook, version: '2026-06-24T12:00:00Z' } }), 'unknown')
  assert.equal(delivery({ hook: { ...hook, objectId: '32' } }), 'unknown')
  assert.equal(delivery({ hook: { ...hook, version: '2026-06-24T12:02:00Z' } }), 'unknown')
  assert.equal(delivery({ hook: { ...hook, normalizedHash: 'conflict' } }), 'unknown')
  assert.equal(delivery({ hook: { ...hook, version: '2026-06-24T12:01:00.000Z' } }), 'confirmed')
  // Older deletion receipts can be duplicates for storage without witnessing this exact revision.
  assert.equal(delivery({
    edit: { ...edit, deleted: true },
    hook: { ...hook, deleted: true, version: '2026-06-24T12:00:00Z' },
  }), 'unknown')
  assert.equal(delivery({ hook: edit }), 'unknown')
  assert.equal(delivery({ edit: hook, hook }), 'unknown')
  assert.equal(delivery({ firstSeenMs: 31 }), 'unknown')
  assert.equal(delivery({ edit: { ...edit, objectId: '' } }), 'unknown')
})

test('either source can lack the review head of one edit, and a conflict is never confirmed', () => {
  const pull = { ...target, kind: 'pullRequest' } as const, first = { head: 'H1' }, older = '2026-06-24T12:00:00Z'
  const facts = { ...edit, ...pull, objectId: '9', draft: false, open: true, review: 'APPROVED' }
  function delivery(swept: Partial<Observation>, hooked: Partial<Observation> | null, nowMs = policy.nowMs) {
    const found = hooked && { ...facts, ...hooked, source: 'hook' as const }
    return assessHook(pull, { ...sample, ...pull, activity: { edit: { ...facts, ...swept }, firstSeenMs: 10, hook: found } },
      { ...policy, nowMs }).delivery
  }
  for (const [swept, hooked] of [[{}, {}], [first, {}], [{}, first], [first, first]]) {
    assert.equal(delivery(swept, hooked), 'confirmed')
    assert.equal(delivery(swept, null), 'stale')
    assert.equal(delivery(swept, hooked, 36), 'unknown')
    for (const conflict of [{ review: 'CHANGES_REQUESTED' }, { normalizedHash: 'other' }, { version: older }, { objectId: '10' },
      { draft: true }, { open: false }, { deleted: true }, { deleted: true, version: older }]) {
      assert.equal(delivery({ ...swept, ...conflict }, hooked), 'unknown', JSON.stringify([swept, hooked, conflict]))
      assert.equal(delivery(swept, { ...hooked, ...conflict }), 'unknown', JSON.stringify([swept, hooked, conflict]))
    }
    // Storage can count an older deletion as a repeat. It is still another edit.
    assert.equal(delivery({ ...swept, deleted: true }, { ...hooked, deleted: true, version: older }), 'unknown')
    assert.equal(delivery({ ...swept, deleted: true, version: older }, { ...hooked, deleted: true }), 'unknown')
  }
  // Storage accepts any repeated deletion. A delivery also needs both reports to agree.
  for (const state of [{}, { deleted: true }]) {
    const full = { ...first, ...state }
    for (const same of [{}, { head: undefined }, { draft: undefined }, { open: undefined }, { review: 'approved' },
      { head: undefined, draft: undefined, open: undefined }]) {
      assert.equal(delivery(full, { ...full, ...same }), 'confirmed', JSON.stringify([state, same, 'hook']))
      assert.equal(delivery({ ...full, ...same }, full), 'confirmed', JSON.stringify([state, same, 'sweep']))
    }
    // Only an absent head can be filled. An untyped host can send null.
    const empty = { ...full, head: null } as unknown as Partial<Observation>
    assert.deepEqual([delivery(empty, full), delivery(full, empty)], ['unknown', 'unknown'])
    assert.equal(delivery({ ...full, draft: undefined, open: undefined }, { ...full, head: undefined }), 'confirmed')
    assert.equal(delivery({ ...full, head: undefined }, { ...full, draft: undefined, open: undefined }), 'confirmed')
    for (const conflict of [{ head: 'H2' }, { draft: true }, { open: false }, { review: 'DISMISSED' }, { review: undefined },
      { review: null }, { normalizedHash: 'other' }]) {
      assert.equal(delivery(full, { ...full, ...conflict }), 'unknown', JSON.stringify([state, conflict, 'hook']))
      assert.equal(delivery({ ...full, ...conflict }, full), 'unknown', JSON.stringify([state, conflict, 'sweep']))
    }
  }
  // A deleted branch has no head to report.
  const ref = { ...target, kind: 'branch' } as const, gone = { ...edit, ...ref, objectId: 'refs/heads/a', deleted: true }
  for (const [change, expected] of [[{}, 'confirmed'], [{ before: 'B2' }, 'unknown'], [{ normalizedHash: 'other' }, 'unknown']] as const) {
    const activity = { edit: { ...gone, before: 'B1' }, firstSeenMs: 10, hook: { ...gone, before: 'B1', ...change, source: 'hook' as const } }
    assert.equal(assessHook(ref, { ...sample, ...ref, activity }, policy).delivery, expected)
  }
  // Confirmed delivery does not fill in the saved edit. Storage still asks for the head.
  const stored = observe({ ...facts, ...first, source: 'hook' }, () => facts)
  assert.equal(typeof stored === 'object' && stored.action, 'refresh')
})

test('expired or mismatched evidence cannot describe another watch', () => {
  for (const change of [{ scope: 'other' }, { visibility: 'public' }, { repoId: '18' }, { kind: 'issue' as const }]) {
    assert.deepEqual(assessHook(target, { ...sample, ...change }, policy),
      { ...target, checkedAtMs: null, subscription: 'unknown', delivery: 'unknown' })
    for (const fields of [{ edit: { ...edit, ...change } }, { hook: { ...hook, ...change } }]) {
      assert.equal(assessHook(target, { ...sample, activity: { ...activity, ...fields } }, policy).delivery, 'unknown')
    }
  }
  for (const checkedAtMs of [29, 36, -1, NaN]) {
    const result = assessHook(target, { ...sample, checkedAtMs, activity: 'quiet' }, policy)
    assert.equal(result.delivery, 'unknown')
    assert.equal(result.subscription, 'unknown')
  }
  for (const field of ['graceMs', 'maxAgeMs', 'nowMs']) {
    assert.throws(() => assessHook(target, sample, { ...policy, [field]: -1 }), TypeError)
  }
})

const ports = (read: Ports['read']): Ports => ({
  read, async reread() { assert.fail('unexpected conflict') }, async deliver() { assert.fail('unexpected delivery') },
})
const page = { items: [], next: null, until: 'cut' }

test('a second worker joins the active read and both see completion', async () => {
  using db = new DatabaseSync(':memory:')
  const started = Promise.withResolvers<void>(), response = Promise.withResolvers<Page>()
  let reads = 0
  const recover = sharedSweep(target, db, ports(async () => {
    reads++
    started.resolve()
    return response.promise
  }), 1, () => true)
  const first = recover()
  await started.promise
  const second = recover()
  response.resolve(page)
  const results = await Promise.all([first, second])
  assert.equal(reads, 1)
  assert.deepEqual(results.map(result => result.state), ['complete', 'complete'])
  assert.notEqual(results[0], results[1])
})

test('after a shared rejection one new attempt serves all retrying workers', async () => {
  using db = new DatabaseSync(':memory:')
  let reads = 0
  const recover = sharedSweep(target, db, ports(async at => {
    assert.deepEqual(at, { since: null, page: null })
    if (++reads === 1) throw Error('interrupted')
    return page
  }), 1, () => true)
  await Promise.all([assert.rejects(recover(), /interrupted/), assert.rejects(recover(), /interrupted/)])
  assert.equal(reads, 1)
  const results = await Promise.all([recover(), recover()])
  assert.deepEqual(results.map(result => result.cursor), ['cut', 'cut'])
  assert.equal(reads, 2)
})

test('separate grants never join, and revoking a pending reader withholds both the page and cursor', async () => {
  using db = new DatabaseSync(':memory:')
  let current = true, reads = 0
  const started = Promise.withResolvers<void>(), response = Promise.withResolvers<Page>()
  const original = sharedSweep(target, db, ports(async () => {
    reads++
    started.resolve()
    return response.promise
  }), 1, () => current)
  const first = original()
  await started.promise
  current = false
  const declined = assert.rejects(original(), /expired/)
  const publicTarget = { ...target, visibility: 'public' }
  const other = sharedSweep(publicTarget, db, ports(async () => { reads++; return { ...page, until: 'public-cut' } }), 1, () => true)
  publicTarget.visibility = 'private'
  assert.equal((await other()).cursor, 'public-cut')
  response.resolve({ ...page, items: [edit] })
  await Promise.all([declined, assert.rejects(first, /expired/)])
  const replacement = sharedSweep(target, db, ports(async at => {
    reads++
    assert.equal(at.since, null)
    return page
  }), 1, () => true)
  assert.equal((await replacement()).cursor, 'cut')
  assert.equal(reads, 3)
})

test('an incomplete sample cannot expose a route or confirm a conflicting tombstone', () => {
  const unavailable = { ...sample, subscription: 'private-address', activity: null } as unknown as HookCheck
  assert.deepEqual(assessHook(target, unavailable, policy),
    { ...target, checkedAtMs: 30, subscription: 'unknown', delivery: 'unknown' })
  const tombstone = { ...activity, edit: { ...edit, deleted: true }, hook: { ...hook, deleted: true, normalizedHash: 'other' } }
  assert.equal(assessHook(target, { ...sample, activity: tombstone }, policy).delivery, 'unknown')
})

test('a new grant for the same visibility scope can replace a stalled attempt', async () => {
  using db = new DatabaseSync(':memory:')
  const started = Promise.withResolvers<void>(), late = Promise.withResolvers<Page>()
  let grant = 1
  const old = sharedSweep(target, db, ports(async () => { started.resolve(); return late.promise }), 1, () => grant === 1)
  const first = old()
  await started.promise
  grant = 2
  const next = sharedSweep(target, db, ports(async () => page), 1, () => grant === 2)
  assert.equal((await next()).cursor, 'cut')
  late.resolve({ ...page, until: 'obsolete' })
  await assert.rejects(first, /expired/)
})
