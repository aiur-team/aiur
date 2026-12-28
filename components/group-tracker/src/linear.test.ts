import assert from 'node:assert/strict'
import test from 'node:test'
import { issueQuery, linearTracker, relationQuery, type LinearBinding } from './linear.ts'
import { read } from './tracker.ts'

const uid = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const target = { provider: 'linear', instance: 'org-1', project: 'P', nativeId: uid(1) }
const query = { ...target, fields: ['key', 'title', 'ready'] }
const blocks = (n: number, project: string | null = 'P') =>
  ({ id: 'r' + n, type: 'blocks', issue: { id: uid(n), project: project && { id: project } } })
const page = (nodes: unknown[], next?: string) => ({ nodes, pageInfo: { hasNextPage: next !== undefined, endCursor: next ?? null } })
const ref = (n: number, project = 'P') => JSON.stringify(['linear', 'org-1', project, uid(n)])

// Synthetic replies in the shape of the two queries. No test contacts Linear.
function fixture(more: Partial<LinearBinding> = {}) {
  const f = {
    organization: 'org-1', errors: undefined as unknown[] | undefined, calls: [] as { query: string, variables: { id: string, after?: string } }[],
    issue: { id: uid(1), identifier: 'A-7', title: 'Fix it', description: 'text', url: 'u', updatedAt: 't1', archivedAt: null as string | null,
      project: { id: 'P' } as { id: string } | null, state: { id: 'Y', name: 'Ready', type: 'unstarted' },
      labels: page([{ name: 'bug' }]) as any, inverseRelations: page([]) as any },
    // Replies for later relation pages, by cursor.
    pages: {} as Record<string, unknown>,
    show: (more: Partial<typeof query> = {}, current?: () => boolean) =>
      read({ ...query, ...more }, request => fetchPage(request, current)),
  }
  const fetchPage = linearTracker({
    organizationId: 'org-1', projectId: 'P', states: { Y: 'open', S: 'in_progress', D: 'closed', C: 'closed' }, ready: ['Y', 'S'],
    async query(request) {
      f.calls.push(request)
      const { after } = request.variables
      if (!after) return { data: { organization: { id: f.organization }, issue: f.issue }, errors: f.errors }
      if (!(after in f.pages)) throw new Error('page lost')
      const { errors, ...issue } = { id: uid(1), updatedAt: 't1', project: { id: 'P' }, ...f.pages[after] as object } as any
      return { data: { organization: { id: 'org-1' }, issue }, errors }
    }, ...more,
  })
  return f
}
async function ok(f: ReturnType<typeof fixture>) {
  const result = await f.show()
  assert.equal(result.kind, 'ok')
  return result as Extract<typeof result, { kind: 'ok' }>
}

test('a renamed key keeps its reference, and a lost relation page never confirms the blocker list', async () => {
  const f = fixture()
  const before = await ok(f)
  assert.deepEqual([before.ref, before.values.key, before.prerequisites, before.coverage.prerequisites], [ref(1), 'A-7', [], 'complete'])
  Object.assign(f.issue, { identifier: 'B-7', inverseRelations: page([blocks(2)], 'p2') })
  let after = await ok(f)
  assert.deepEqual([after.ref, after.values.key, after.prerequisites, after.coverage.prerequisites], [before.ref, 'B-7', [ref(2)], 'partial'])
  f.issue.inverseRelations = page([], 'p2')
  assert.deepEqual([(await ok(f)).prerequisites, (await ok(f)).coverage.prerequisites], [[], 'partial'])
  // The page becomes readable again.
  f.calls.length = 0
  f.pages.p2 = { inverseRelations: page([blocks(3, 'Q'), { id: 'x', type: 'related', issue: null }]) }
  after = await ok(f)
  assert.deepEqual([after.prerequisites, after.coverage.prerequisites], [[ref(3, 'Q')], 'complete'])
  // Linear leaves archived blockers out unless asked.
  for (const { query } of f.calls) assert.match(query, /inverseRelations\([^)]*includeArchived: true/)
  assert.deepEqual(f.calls, [{ query: issueQuery, variables: { id: uid(1) } }, { query: relationQuery, variables: { id: uid(1), after: 'p2' } }])
})

test('a reused display key, another workspace or a moved issue is never read as this ticket', async () => {
  const f = fixture()
  for (const wrong of [{ nativeId: 'A-7' }, { instance: 'org-2' }, { project: 'Q' }, { provider: 'github' }])
    assert.deepEqual(await f.show(wrong), { kind: 'inaccessible' })
  assert.equal(f.calls.length, 0)
  // A-7 now names a different item.
  f.issue.id = uid(9)
  assert.deepEqual(await f.show(), { kind: 'inaccessible' })
  f.issue.id = uid(1)
  f.organization = 'org-2'
  assert.deepEqual(await f.show(), { kind: 'inaccessible' })
  f.organization = 'org-1'
  for (const project of [{ id: 'Q' }, null]) {
    f.issue.project = project
    assert.deepEqual(await f.show(), { kind: 'inaccessible' })
  }
  assert.deepEqual(await read(query, linearTracker({ organizationId: 'org-1', projectId: 'P', states: {},
    query: async () => ({ data: null, errors: [{ message: 'forbidden' }] }) })), { kind: 'inaccessible' })
  assert.throws(() => fixture({ projectId: '' }), TypeError)
})

test('a grant that ends after the first Linear page permits no continuation', async () => {
  const f = fixture()
  f.issue.inverseRelations = page([], 'p2')
  assert.deepEqual(await f.show({}, () => f.calls.length === 0), { kind: 'inaccessible' })
  assert.equal(f.calls.length, 1)
})

test('a workflow state is mapped by ID and never by its label', async () => {
  const f = fixture()
  assert.deepEqual([(await ok(f)).lifecycle, (await ok(f)).values.ready, (await ok(f)).capabilities], ['Open', true, []])
  assert.equal((await ok(f)).reason, undefined)
  for (const id of ['X', 'open', 'constructor']) {
    f.issue.state = { id, name: 'Ready', type: 'unstarted' }
    const result = await f.show()
    assert.deepEqual([result.kind, 'capabilities' in result, 'values' in result], ['unmapped', false, false])
  }
  f.issue.state = { id: 'S', name: 'Ready', type: 'started' }
  assert.deepEqual([(await ok(f)).lifecycle, (await ok(f)).values.ready], ['Active', false])
  f.issue.state = { id: 'C', name: 'Dropped', type: 'canceled' }
  assert.deepEqual([(await ok(f)).lifecycle, (await ok(f)).reason], ['Done', 'cancelled'])
  f.issue.state = { id: 'D', name: 'Shipped', type: 'completed' }
  assert.equal((await ok(f)).reason, 'completed')
  Object.assign(f.issue, { state: { id: 'Y', name: 'Ready', type: 'unstarted' }, archivedAt: 't0' })
  assert.equal((await ok(f)).values.ready, false, 'an archived issue is not ready')
})

test('hidden blockers, field errors, changed revisions and endless pages leave coverage incomplete', async () => {
  const f = fixture()
  const coverage = async (relations: unknown, pages: Record<string, unknown> = {}) => {
    f.issue.inverseRelations = relations
    f.pages = pages
    return (await ok(f)).coverage.prerequisites
  }
  assert.equal(await coverage(page([blocks(2)])), 'complete')
  for (const hidden of [{ id: 'r', type: 'blocks', issue: null }, blocks(3, null), { ...blocks(4), type: undefined }, null]) {
    assert.equal(await coverage(page([blocks(2), hidden])), 'partial')
    assert.deepEqual((await ok(f)).prerequisites, [ref(2)])
  }
  assert.equal(await coverage(null), 'partial')
  assert.equal(await coverage({ nodes: [] }), 'partial')
  assert.equal(await coverage({ nodes: [], pageInfo: { hasNextPage: true, endCursor: null } }), 'partial')
  const second = { inverseRelations: page([blocks(3)]) }
  assert.equal(await coverage(page([], 'p2'), { p2: second }), 'complete')
  assert.equal(await coverage(page([], 'p2'), { p2: { ...second, updatedAt: 't2' } }), 'partial')
  assert.deepEqual((await ok(f)).prerequisites, [])
  assert.equal(await coverage(page([], 'p2'), { p2: { ...second, errors: [{}] } }), 'partial')
  assert.equal(await coverage(page([], 'p2'), { p2: { ...second, project: null } }), 'partial', 'access ended between pages')
  f.calls.length = 0
  assert.equal(await coverage(page([], 'p2'), { p2: { inverseRelations: page([], 'p2') } }), 'partial')
  assert.equal(f.calls.length, 2)
  f.calls.length = 0
  const many = Object.fromEntries(Array.from({ length: 20 }, (_, i) => ['c' + i, { inverseRelations: page([], 'c' + (i + 1)) }]))
  assert.equal(await coverage(page([], 'c0'), many), 'partial')
  assert.equal(f.calls.length, 10)

  f.errors = [{ message: 'field error', path: ['issue', 'inverseRelations'] }]
  assert.equal(await coverage(page([])), 'partial')
  assert.equal((await ok(f)).coverage.labels, 'partial')
  f.errors = undefined
  assert.equal((await ok(f)).coverage.labels, 'complete')
  f.issue.labels = page([{ name: 'bug' }], 'more')
  assert.equal((await ok(f)).coverage.labels, 'partial')
  f.issue.labels = page([{ name: 'bug' }, {}])
  assert.deepEqual([(await ok(f)).coverage.labels, (await ok(f)).labels], ['partial', ['bug']])
  f.issue.labels = null
  assert.equal((await ok(f)).coverage.labels, 'unknown')
})
