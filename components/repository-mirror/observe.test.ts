import assert from 'node:assert/strict'
import test from 'node:test'
import { affectedHeads, observe, type Changed, type Observation } from './observe.ts'

const t1 = '2026-06-24T12:00:00Z', t2 = '2026-06-24T12:05:00Z', t3 = '2026-06-24T12:10:00Z'
const comment: Observation = { repoId: '1', scope: 'acme', visibility: 'private', kind: 'comment', objectId: '31',
  version: t1, normalizedHash: 'first', source: 'hook' }
const branch: Observation = { ...comment, kind: 'branch', objectId: 'refs/heads/fix', head: 'aaa', normalizedHash: 'aaa' }
const review: Observation = { ...comment, kind: 'review', objectId: '8', review: 'approved' }

function decide(input: Observation, prior: Observation | null = null) {
  const result = observe(input, () => prior)
  assert.ok(typeof result === 'object')
  return result
}
const action = (input: Observation, prior: Observation) => decide(input, prior).action

// Simulated store for one reader. It keeps what a caller would keep.
function mirror() {
  const kept = new Map<string, Observation>(), emitted: string[] = []
  return { emitted, see(input: Observation) {
    let object = ''
    const result = observe(input, key => { object = key; return kept.get(key) ?? null })
    assert.ok(typeof result === 'object')
    if (result.action === 'emit') { kept.set(object, input); emitted.push(result.eventId) }
    return result.action
  } }
}

test('a hook and a sweep of comment 31 are one event and its edit is another', () => {
  const sweep: Observation = { ...comment, source: 'sweep', version: '2026-06-24T12:00:00.000Z' }
  const edit = { ...comment, version: t2, normalizedHash: 'second' }
  assert.equal(decide(comment).eventId, decide(sweep).eventId)
  assert.notEqual(decide(comment).eventId, decide(edit).eventId)
  for (const order of [[comment, sweep], [sweep, comment]]) {
    const { see, emitted } = mirror()
    assert.deepEqual([...order, order[0], edit, comment, sweep, edit].map(see),
      ['emit', 'duplicate', 'duplicate', 'emit', 'older', 'older', 'duplicate'])
    assert.equal(emitted.length, 2)
  }
})

test('the same number elsewhere is a different object', () => {
  const ids = [comment, { ...comment, repoId: '2' }, { ...comment, scope: 'other' },
    { ...comment, visibility: 'public' }, { ...comment, kind: 'issue' as const }, { ...comment, objectId: '32' }]
  assert.equal(new Set(ids.map(input => decide(input).eventId)).size, ids.length)
  const objects = new Set<string>()
  for (const input of [...ids, { ...comment, version: t2 }]) {
    observe(input, object => { objects.add(object); return null })
  }
  assert.equal(objects.size, ids.length)
})

test('missing identity is refused before the store is read', () => {
  const reads: string[] = []
  const refuse = (change: object) =>
    assert.equal(observe({ ...comment, ...change }, key => { reads.push(key); return null }), 'missingIdentity')
  for (const key of ['repoId', 'scope', 'visibility', 'kind', 'objectId', 'version', 'normalizedHash']) {
    for (const value of [undefined, ' ', 31]) refuse({ [key]: value })
  }
  refuse({ kind: 'release' })
  refuse({ ...branch, objectId: 'fix' })
  refuse({ ...branch, head: undefined })
  assert.deepEqual(reads, [])
  assert.equal(observe(comment, () => 'unavailable'), 'unavailable')
})

test('different content at one version needs a fresh read', () => {
  assert.equal(action({ ...comment, normalizedHash: 'second' }, comment), 'refresh')
  assert.equal(action({ ...comment, kind: 'pullRequest', head: 'bbb' },
    { ...comment, kind: 'pullRequest', head: 'aaa' }), 'refresh')
  assert.equal(action({ ...comment, kind: 'pullRequest', head: undefined },
    { ...comment, kind: 'pullRequest', head: 'aaa' }), 'duplicate')
  assert.equal(action({ ...comment, version: 'v2' }, { ...comment, version: 'v1' }), 'refresh')
  assert.equal(action({ ...comment, version: 'v1' }, comment), 'refresh')
  // Two times inside one millisecond keep separate IDs and are never put in order.
  const fine = (digits: string) => ({ ...comment, version: '2026-06-24T12:00:00.' + digits + 'Z' })
  assert.notEqual(decide(fine('000100')).eventId, decide(fine('000200')).eventId)
  assert.equal(action(fine('000200'), fine('000100')), 'refresh')
  assert.equal(action(fine('002'), fine('001')), 'emit')
})

test('a review verdict ignores case and an absent one stays unknown', () => {
  assert.deepEqual(['approved', 'APPROVED', 'changes_requested'].map(state => decide({ ...review, review: state }).review),
    ['APPROVED', 'APPROVED', 'CHANGES_REQUESTED'])
  for (const state of [undefined, null, '', 'lgtm']) assert.equal(decide({ ...review, review: state }).review, 'UNKNOWN')
  assert.equal(decide({ ...review, kind: 'pullRequest', review: null }).review, 'UNKNOWN')
  assert.equal('review' in decide(comment), false)
  assert.equal(action({ ...review, review: 'APPROVED', source: 'sweep' }, review), 'duplicate')
  assert.equal(action({ ...review, review: null }, review), 'refresh')
  assert.equal(action({ ...review, review: 'DISMISSED' }, review), 'refresh')
})

test('a deleted comment stays deleted', () => {
  const gone = { ...comment, deleted: true }
  assert.equal(action(gone, comment), 'emit')
  assert.notEqual(decide(gone).eventId, decide(comment).eventId)
  assert.equal(action({ ...gone, source: 'sweep', version: t2 }, gone), 'duplicate')
  assert.equal(action(comment, gone), 'older')
  assert.equal(action({ ...gone, version: t2 }, comment), 'emit')
  const edited = { ...comment, version: t2, normalizedHash: 'second' }
  assert.equal(action(gone, edited), 'refresh')
  assert.equal(action({ ...gone, version: 'v9' }, edited), 'refresh')
  assert.equal(action({ ...comment, version: t2 }, gone), 'refresh')
})

test('a branch that returns to an earlier commit is a new event', () => {
  const { see, emitted } = mirror(), forced = { ...branch, before: 'bbb', forced: true, version: t3 }
  const middle = { ...branch, head: 'bbb', normalizedHash: 'bbb', before: 'aaa', version: t2 }
  assert.deepEqual([branch, middle, forced, middle, { ...forced, source: 'sweep' as const, before: undefined }].map(see),
    ['emit', 'emit', 'emit', 'older', 'duplicate'])
  assert.equal(new Set(emitted).size, 3)
  assert.equal(action({ ...branch, deleted: true, head: undefined, version: t2 }, branch), 'emit')
  assert.equal(action({ ...branch, version: t3 }, { ...branch, deleted: true, head: undefined, version: t2 }), 'emit')
  assert.equal(action({ ...branch, deleted: true, head: undefined }, branch), 'refresh')
})

test('two known facts about one version must match and a missing one is allowed', () => {
  const push = { ...branch, before: 'zzz', forced: false }, pull: Observation = { ...comment, kind: 'pullRequest', draft: true, open: true }
  assert.equal(action({ ...push }, push), 'duplicate')
  assert.equal(action({ ...branch, source: 'sweep' }, push), 'duplicate')
  assert.equal(action(push, { ...branch, source: 'sweep' }), 'duplicate')
  assert.equal(action({ ...push, before: 'yyy' }, push), 'refresh')
  assert.equal(action({ ...push, forced: true }, push), 'refresh')
  assert.equal(action({ ...pull, draft: undefined, open: undefined }, pull), 'duplicate')
  assert.equal(action({ ...pull, draft: false }, pull), 'refresh')
  assert.equal(action({ ...pull, open: false }, pull), 'refresh')
})

test('a head that an active pull request lacked needs a fresh read', () => {
  const sparse: Observation = { ...comment, kind: 'pullRequest', draft: false, open: true }, full: Observation = { ...sparse, head: 'aaa', source: 'sweep' }
  assert.equal(action(full, sparse), 'refresh')
  assert.equal(action({ ...full, source: 'hook' }, { ...sparse, source: 'sweep', open: undefined }), 'refresh')
  assert.equal(decide(full, sparse).eventId, decide(sparse).eventId)
  for (const head of [undefined, '', ' ']) assert.equal(action({ ...full, head }, sparse), 'duplicate')
  assert.deepEqual([sparse, full, { ...full, head: 'bbb' }].map(input => action(input, full)), ['duplicate', 'duplicate', 'refresh'])
  // A closed one waits for its next change, and the order of versions still decides first.
  assert.equal(action({ ...full, open: false }, { ...sparse, open: false }), 'duplicate')
  assert.deepEqual([action({ ...full, version: t2 }, sparse), action(full, { ...sparse, version: t2 })], ['emit', 'older'])
  assert.equal(action(full, { ...sparse, deleted: true }), 'older')
  assert.equal(action({ ...full, deleted: true }, sparse), 'emit')
  for (const kind of ['comment', 'review', 'check', 'issue'] as const) assert.equal(action({ ...full, kind }, { ...sparse, kind }), 'duplicate')
})

test('a commit alone cannot order two branch moves', () => {
  const at = (head: string, before?: string): Observation =>
    ({ ...branch, head, version: head, normalizedHash: head, before })
  assert.equal(action(at('bbb', 'aaa'), at('aaa')), 'refresh')
  assert.equal(action(at('aaa', 'zzz'), at('aaa', 'zzz')), 'duplicate')
  assert.equal(action(at('aaa', 'bbb'), at('aaa', 'zzz')), 'refresh')
  assert.equal(action(at('aaa'), at('aaa')), 'duplicate')
  // The commit could have left and come back between these two reports.
  assert.equal(action(at('aaa', 'zzz'), at('aaa')), 'refresh')
  assert.equal(action({ ...branch, repoId: '2' }, branch), 'duplicate')
  assert.notEqual(decide({ ...branch, repoId: '2' }).eventId, decide(branch).eventId)
})

test('one check attempt is one event and a rerun or new group is another', () => {
  const { see, emitted } = mirror()
  const first: Observation = { ...comment, kind: 'check', objectId: 'run-5/attempt-1', head: 'group-1', normalizedHash: 'failed' }
  assert.deepEqual([first, { ...first, source: 'sweep' as const }, { ...first, objectId: 'run-5/attempt-2' },
    { ...first, objectId: 'run-6/attempt-1', head: 'group-2' }].map(see), ['emit', 'duplicate', 'emit', 'emit'])
  assert.equal(new Set(emitted).size, 3)
})

test('a merged rename reaches heads that use either name', () => {
  const merged: Changed = { repoId: '1', head: 'main', complete: true, files: [{ path: 'new.ts', previousPath: 'old.ts' }] }
  const pull = (head: string, path: string, more = {}): Changed =>
    ({ repoId: '1', head, complete: true, files: [{ path }], ...more })
  const open = [pull('a', 'old.ts'), pull('b', 'new.ts'), pull('c', 'other.ts'),
    pull('d', 'moved.ts', { files: [{ path: 'moved.ts', previousPath: 'old.ts' }] }),
    pull('e', 'other.ts', { complete: false }), pull('f', 'old.ts', { complete: false }), pull('g', 'old.ts', { repoId: '2' })]
  assert.deepEqual(affectedHeads(merged, open), { affected: ['a', 'b', 'd', 'f'], unknown: ['e'] })
  assert.deepEqual(affectedHeads({ ...merged, complete: false }, open).unknown, ['c', 'e'])
})
