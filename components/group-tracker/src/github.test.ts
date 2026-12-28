import assert from 'node:assert/strict'
import test from 'node:test'
import { githubTracker, type GitHubBinding, type Launch } from './github.ts'
import { read } from './tracker.ts'

const target = { provider: 'github', instance: 'github.com', project: 'o/r', nativeId: '7' }
const query = { ...target, fields: ['title', 'body', 'launch', 'ready'] }
const event = (id: number, name: string, label?: string, actor = 1) =>
  ({ id, event: name, created_at: '2026-12-01T00:00:00Z', actor: { id: actor }, ...(label && { label: { name: label } }) })

// Saved replies stand in for GitHub. No test makes a network request.
function fixture(more: Partial<GitHubBinding> = {}) {
  const issue: Record<string, any> = { number: 7, node_id: 'I_7', title: 'Fix it', body: 'Labels: to-do', state: 'open', state_reason: null,
    repository_url: 'https://api.github.com/repos/o/r', user: { login: 'someone' }, labels: [] as { name: string }[] }
  const f = {
    issue, events: [] as unknown[], status: 200, lostPage: 0, launch: null as Launch | null, gets: [] as string[],
    show: (fields = query.fields) => read({ ...query, fields }, tracker.fetchPage),
    etag: 'W/"1"' as string | undefined, links: false,
    tracker: undefined as unknown as ReturnType<typeof githubTracker>,
  }
  const tracker = f.tracker = githubTracker({
    host: 'github.com', repo: 'o/r', launch: async () => f.launch,
    async get(path) {
      f.gets.push(path)
      const page = Number(/&page=(\d+)/.exec(path)?.[1] ?? 0)
      if (!page) return { status: f.status, etag: f.etag, body: f.status === 200 || f.status === 500 ? issue : { message: 'Not Found' } }
      if (page === f.lostPage) throw new Error('connection lost')
      return { status: 200, link: f.links && page === 1 ? '<next>; rel="next"' : undefined, body: f.events.slice((page - 1) * 100, page * 100) }
    }, ...more,
  })
  return f
}
async function ok(f: ReturnType<typeof fixture>) {
  const result = await f.show()
  assert.equal(result.kind, 'ok')
  return result as Extract<typeof result, { kind: 'ok' }>
}

test('an open issue with a blocked reason stays Open and closure reasons are kept', async () => {
  const f = fixture()
  Object.assign(f.issue, { state_reason: 'blocked', labels: [{ name: 'aiur:blocked' }, { name: 'bug' }] })
  let shown = await ok(f)
  assert.deepEqual([shown.lifecycle, shown.reason, shown.labels, shown.values.title], ['Open', 'blocked', ['aiur:blocked', 'bug'], 'Fix it'])
  assert.equal(shown.coverage.prerequisites, 'unknown')
  assert.equal(f.gets.length, 2)
  Object.assign(f.issue, { state: 'closed', state_reason: 'not_planned' })
  f.events = [event(1, 'closed')]
  shown = await ok(f)
  assert.deepEqual([shown.lifecycle, shown.reason], ['Done', 'not_planned'])
})

test('a pull request, private 404, transferred issue or other repository is never read as this issue', async () => {
  const f = fixture()
  f.issue.pull_request = { url: 'x' }
  assert.deepEqual(await f.show(), { kind: 'inaccessible' })
  delete f.issue.pull_request
  f.status = 404
  assert.deepEqual(await f.show(), { kind: 'inaccessible' })
  f.status = 500
  assert.deepEqual(await f.show(), { kind: 'inaccessible' })
  f.status = 200
  f.etag = undefined
  assert.deepEqual(await f.show(), { kind: 'inaccessible' })
  f.etag = 'W/"2"'
  f.issue.number = 8
  assert.deepEqual(await f.show(), { kind: 'inaccessible' })
  f.issue.number = 7
  f.issue.repository_url = 'https://api.github.com/repos/o/other'
  assert.deepEqual(await f.show(), { kind: 'inaccessible' })
  const before = f.gets.length
  for (const wrong of [{ project: 'o/other' }, { instance: 'ghe.example' }, { nativeId: '../8' }, { provider: 'linear' }])
    assert.equal((await read({ ...query, ...wrong }, f.tracker.fetchPage)).kind, 'inaccessible')
  assert.equal(f.gets.length, before)
  assert.throws(() => fixture({ repo: 'r' }), TypeError)
})

test('only a confirmed launch of the current incarnation is Active', async () => {
  const f = fixture()
  f.launch = { incarnation: 'created', status: 'confirmed', atMs: 0 }
  assert.equal((await ok(f)).lifecycle, 'Active')
  f.launch.status = 'uncertain'
  assert.deepEqual([(await ok(f)).lifecycle, (await ok(f)).values.launch], ['Open', 'uncertain'])
  // Closed and reopened. The old launch stays visible as history only.
  f.launch.status = 'confirmed'
  f.events = [event(1, 'closed'), event(2, 'reopened')]
  let shown = await ok(f)
  assert.deepEqual([shown.lifecycle, shown.generation, shown.values.launch], ['Open', '2', 'previous'])
  assert.deepEqual(shown.history?.at(-1), { id: 'created', event: 'launch-confirmed', at: '1970-01-01T00:00:00.000Z' })
  f.launch = { incarnation: '2', status: 'confirmed', atMs: 0 }
  assert.equal((await ok(f)).lifecycle, 'Active')
  // The events already show another close that the issue reply does not.
  f.events.unshift(event(3, 'closed'))
  shown = await ok(f)
  assert.deepEqual([shown.lifecycle, shown.coverage.incarnation], ['Open', 'unknown'])
  f.issue.state = 'closed'
  shown = await ok(f)
  assert.deepEqual([shown.lifecycle, shown.values.launch], ['Done', 'confirmed'])
  const cold = fixture({ launch: async () => { throw new Error('authority offline') } })
  assert.deepEqual([(await ok(cold)).lifecycle, (await ok(cold)).values.launch], ['Open', 'unknown'])
})

test('a lost second page keeps dated history but proves no incarnation, launch or readiness', async () => {
  const f = fixture({ pickup: { label: 'to-do', publicOffer: 'donate:open', trusted: () => true } })
  f.launch = { incarnation: 'created', status: 'confirmed', atMs: 0 }
  f.events = Array.from({ length: 101 }, (_, i) => event(i + 1, 'mentioned'))
  f.lostPage = 2
  const shown = await ok(f)
  assert.deepEqual([shown.lifecycle, shown.coverage.history, shown.coverage.incarnation, shown.history?.length], ['Open', 'unknown', 'unknown', 101])
  assert.equal((shown.history as { at?: string }[])[0].at, '2026-12-01T00:00:00Z')
  assert.deepEqual(shown.unsupported, ['ready'])
  f.lostPage = 0
  assert.deepEqual([(await ok(f)).lifecycle, (await ok(f)).coverage.history], ['Active', 'complete'])
  f.events = Array.from({ length: 1000 }, (_, i) => event(i + 1, 'mentioned'))
  f.gets.length = 0
  assert.equal((await ok(f)).coverage.history, 'partial')
  assert.equal(f.gets.length, 11)
  // A short page that still names a next page is not the end.
  f.events = [event(1, 'mentioned')]
  f.links = true
  f.lostPage = 2
  assert.equal((await ok(f)).coverage.history, 'unknown')
  f.lostPage = 0
  f.events = [event(1, 'mentioned'), { id: 'bad', event: 'closed' }]
  assert.equal((await ok(f)).coverage.history, 'unknown')
  f.issue.labels = [{ name: 'bug' }, {} as { name: string }]
  assert.equal((await ok(f)).coverage.labels, 'partial')
})

test('readiness needs a current label applied by a trusted actor', async () => {
  const f = fixture({ pickup: { label: 'to-do', publicOffer: 'donate:open', trusted: id => id === 1 } })
  const ready = async () => (await ok(f)).values.ready
  assert.equal(await ready(), false, 'issue text is not a label')
  f.issue.labels = [{ name: 'to-do' }]
  assert.equal(await ready(), false, 'no record of who applied it')
  f.events = [event(1, 'labeled', 'to-do')]
  assert.equal(await ready(), true)
  f.events.push(event(2, 'unlabeled', 'to-do'))
  assert.equal(await ready(), false, 'the label reply and its history disagree')
  f.events = [event(1, 'closed'), event(2, 'labeled', 'to-do')]
  f.issue.state = 'closed'
  assert.equal(await ready(), false, 'a closed issue is not ready')
  f.issue.state = 'open'
  f.events = [event(1, 'labeled', 'to-do')]
  f.issue.labels.push({ name: 'donate:open' })
  assert.equal(await ready(), false, 'a public offer is not internal work')
  f.issue.labels = []
  assert.equal(await ready(), false, 'the label is gone')
  f.issue.labels = [{ name: 'to-do' }]
  f.events.push(event(2, 'unlabeled', 'to-do'), event(3, 'labeled', 'to-do', 9))
  assert.equal(await ready(), false, 'an untrusted actor applied it again')
})

test('a control is removed only by a guarded edit against the exact stop', async () => {
  const stop = { nativeId: '7', label: 'aiur:paused', expectedRevision: '1' }
  const plain = fixture()
  plain.events = [event(1, 'labeled', 'aiur:paused')]
  assert.deepEqual(await plain.tracker.removeControl(stop), { kind: 'unsupported' })
  assert.deepEqual((await ok(plain)).capabilities, [])

  const edits: unknown[] = []
  let reply: 'ok' | 'stale' | 'lost' = 'ok', allowed = true
  const f = fixture({ guarded: { controls: ['aiur:paused'], authorized: () => allowed, async removeLabel(edit) {
    edits.push(edit)
    if (reply === 'lost') throw new Error('connection lost')
    return reply === 'stale' ? 'stale' : { receipt: 'r1', revision: '4' }
  } } })
  f.events = [event(1, 'labeled', 'aiur:paused'), event(2, 'unlabeled', 'aiur:paused'), event(3, 'labeled', 'aiur:paused')]
  assert.deepEqual((await ok(f)).capabilities, ['remove-control-label'])
  assert.deepEqual(await f.tracker.removeControl(stop), { kind: 'stale' }, 'the stop was removed and applied again')
  const current = { ...stop, expectedRevision: '3' }
  assert.deepEqual(await f.tracker.removeControl({ ...current, label: 'bug' }), { kind: 'unsupported' })
  allowed = false
  assert.deepEqual(await f.tracker.removeControl(current), { kind: 'unsupported' })
  allowed = true
  f.lostPage = 1
  assert.deepEqual(await f.tracker.removeControl(current), { kind: 'unsupported' })
  f.lostPage = 0
  assert.equal(edits.length, 0)

  reply = 'stale'
  assert.deepEqual(await f.tracker.removeControl(current), { kind: 'stale' }, 'the destination saw a newer stop')
  reply = 'ok'
  assert.deepEqual(await f.tracker.removeControl(current), { kind: 'changed', receipt: 'r1', revision: '4' })
  assert.deepEqual(edits.at(-1), { path: 'repos/o/r/issues/7/labels/aiur%3Apaused', label: 'aiur:paused', expectedRevision: '3' })
  reply = 'lost'
  assert.deepEqual(await f.tracker.removeControl(current), { kind: 'uncertain' })
  reply = 'ok'
  assert.deepEqual(await f.tracker.removeControl(current), { kind: 'uncertain' })
  assert.equal(edits.length, 3, 'a lost reply is never sent again')
  f.events.push(event(4, 'unlabeled', 'aiur:paused'))
  for (const expectedRevision of ['3', '4'])
    assert.deepEqual(await f.tracker.removeControl({ ...stop, expectedRevision }), { kind: 'stale' })
  assert.equal(edits.length, 3)
})

test('a label-only guard cannot authorize a journaled edit', async () => {
  let sends = 0
  const f = fixture({ guarded: { controls: ['aiur:paused'], authorized: () => true, async removeLabel() {
    sends++
    return { receipt: 'legacy', revision: 'next' }
  } } })
  f.events = [event(1, 'labeled', 'aiur:paused')]
  const old = { nativeId: '7', label: 'aiur:paused', expectedRevision: '1' }
  const edit = { ...old, key: 'pause', account: 'one', project: 'o/r', provider: 'github',
    instance: 'github.com', grant: 1, generation: 'created', revision: 'base' }
  assert.deepEqual(await f.tracker.removeControl(edit, () => true), { kind: 'unsupported' })
  assert.equal(sends, 0)
  assert.equal((await f.tracker.removeControl(old)).kind, 'changed')
  assert.equal(sends, 1)
})

test('lost authority stops follow-up reads and edits, and a blank receipt confirms nothing', async () => {
  const stop = { nativeId: '7', label: 'aiur:paused', expectedRevision: '1' }
  let sends = 0
  const f = fixture({ guarded: { controls: [stop.label], authorized: () => true, async removeLabel() {
    sends++
    return { receipt: ' ', revision: '2' }
  } } })
  f.events = [event(1, 'labeled', stop.label)]
  assert.equal(await f.tracker.fetchPage(query, () => !f.gets.length), null)
  assert.equal(f.gets.length, 1)
  assert.deepEqual(await f.tracker.removeControl(stop, () => f.gets.length === 1), { kind: 'unsupported' })
  assert.equal(sends, 0)
  for (let i = 0; i < 2; i++) assert.deepEqual(await f.tracker.removeControl(stop), { kind: 'uncertain' })
  assert.equal(sends, 1)
})

test('a reopened issue cannot inherit pickup or a prerequisite list from the previous incarnation', async () => {
  let revision = 'W/"1"', generation = 'created', nativeId = '7', reads = 0
  const f = fixture({
    pickup: { label: 'todo', publicOffer: 'donate', trusted: actor => actor === 1 },
    async prerequisites(ticket) {
      reads++
      return { ...ticket, revision, generation, nativeId, items: [], coverage: 'complete' }
    },
  })
  f.issue.labels = ['todo']
  f.events = [event(1, 'labeled', 'todo'), event(2, 'closed'), event(3, 'reopened')]
  assert.equal((await ok(f)).values.ready, false)
  assert.equal(reads, 0)
  const inspect = async () => {
    const view = await f.show(['ready', 'prerequisites'])
    assert.ok(view.kind === 'ok')
    return [view.values.ready, view.coverage.prerequisites, view.prerequisites]
  }
  f.events.push(event(4, 'labeled', 'todo'))
  assert.deepEqual(await inspect(), [true, 'unknown', undefined])
  generation = '3'
  revision = 'stale'
  assert.deepEqual(await inspect(), [true, 'unknown', undefined])
  revision = f.etag!
  nativeId = '8'
  assert.deepEqual(await inspect(), [true, 'unknown', undefined])
  nativeId = '7'
  assert.deepEqual(await inspect(), [true, 'complete', []])
})
