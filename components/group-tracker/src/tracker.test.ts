import assert from 'node:assert/strict'
import test from 'node:test'
import { read, type Page } from './tracker.ts'

// Simulated native transport. Only the caller knows how to contact the tracker.
const ticket = { provider: 'github', instance: 'one', project: 'P', nativeId: '7' }
const query = { ...ticket, fields: ['title', 'missing'] }
const page: Page = {
  ...ticket, revision: '1', state: 'open', labels: { items: [], coverage: 'complete' },
  values: { title: 'GitHub fixture', body: 'unrequested' },
}

test('same item and revision stay separate across projects and instances', async () => {
  const refs = new Set<string>()
  for (const target of [query, { ...query, project: 'Q' }, { ...query, instance: 'two' }]) {
    const result = await read(target, async request => {
      assert.deepEqual(request, target)
      return { ...page, ...target }
    })
    assert.equal(result.kind, 'ok')
    assert.equal(result.lifecycle, 'Open')
    assert.equal(result.revision, '1')
    assert.deepEqual(result.values, { title: page.values.title })
    assert.deepEqual(result.unsupported, ['missing'])
    assert.equal(result.coverage.incarnation, 'unknown')
    refs.add(result.ref)
  }
  assert.equal(refs.size, 3)
})

test('a cancelled close remains Done despite stale labels and proves no delivery', async () => {
  const result = await read(query, async () => ({
    ...page, state: 'closed', reason: 'cancelled',
    labels: { items: ['in_progress', 'aiur:paused'], coverage: 'complete' },
  }))
  assert.equal(result.kind, 'ok')
  assert.equal(result.lifecycle, 'Done')
  assert.equal(result.reason, 'cancelled')
  assert.equal('delivered' in result, false)
  assert.equal((await read(query, async () => ({ ...page, state: 'custom' }))).kind, 'unmapped')
})

test('removing a manual block preserves the pause and native prerequisite', async () => {
  const dependency = { ...ticket, project: 'other' }
  const related = await read({ ...query, ...dependency }, async () => ({ ...page, ...dependency }))
  assert.equal(related.kind, 'ok')
  for (const [revision, items] of [['1', ['aiur:paused', 'aiur:blocked']], ['2', ['aiur:paused']]] as const) {
    const result = await read(query, async () => ({
      ...page, revision, state: 'in_progress', labels: { items, coverage: 'complete' },
      prerequisites: { items: [dependency], coverage: 'complete' },
    }))
    assert.equal(result.kind, 'ok')
    assert.equal(result.lifecycle, 'Active')
    assert.equal(result.revision, revision)
    assert.deepEqual(result.labels, items)
    assert.deepEqual(result.prerequisites, [related.ref])
    assert.equal(result.coverage.prerequisites, 'complete')
  }
  const unreadable = await read(query, async () => page)
  assert.equal(unreadable.kind, 'ok')
  assert.equal(unreadable.coverage.prerequisites, 'unknown')
  assert.equal(unreadable.prerequisites, undefined)
})

test('history continuation is scoped to the original ticket and revision', async () => {
  const first = await read(query, async () => ({
    ...page, history: { items: ['closed'], coverage: 'partial', next: 'p2' },
  }))
  assert.equal(first.kind, 'ok')
  assert.ok(first.next)
  assert.equal(first.coverage.history, 'partial')
  const more = { ...query, cursor: first.next }
  const second = await read(more, async request => {
    assert.equal(request.cursor, 'p2')
    return { ...page, generation: 'g2', history: { items: ['reopened'], coverage: 'complete' } }
  })
  assert.equal(second.kind, 'ok')
  assert.deepEqual(second.history, ['reopened'])
  assert.equal(second.generation, 'g2')
  assert.equal((await read({ ...more, instance: 'two' }, async () => assert.fail())).kind, 'inaccessible')
  assert.equal((await read(more, async () => ({ ...page, revision: '2' }))).kind, 'inaccessible')
  assert.equal((await read(query, async () => ({ ...page, project: 'Q' }))).kind, 'inaccessible')
  assert.equal((await read(query, async () => null)).kind, 'inaccessible')
})
