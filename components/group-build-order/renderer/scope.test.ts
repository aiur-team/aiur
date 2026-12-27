import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeOrder, type Order, type Verified } from '../planner/analyzeOrder.ts'
import { projectScope, type AnnotatedOrder, type ReadScope } from './scope.ts'

type Edge = [string, Order['edges'][number]['kind'], string]
const url = (id: string) => 'https://example.test/' + id
const title = (id: string) => 'Title of ' + id

// Epic E holds features F and G. D in F needs A, which sits in G and needs base.
const example: Edge[] = [['E', 'contains', 'F'], ['E', 'contains', 'G'], ['F', 'contains', 'D'], ['G', 'contains', 'A'],
  ['D', 'depends_on', 'A'], ['A', 'depends_on', 'base']]
const everything = ['E', 'F', 'G', 'D', 'A', 'base']

function annotate(edges = example, verified?: Verified, gates: string[] = []): AnnotatedOrder {
  const ids = new Set([...everything, ...edges.flatMap(([from, kind, to]) => kind === 'gates' ? [from] : [from, to])])
  const order = { revision: 'r1', gates: gates.map(key => ({ key })), edges: edges.map(([from, kind, to]) => ({ from, kind, to })),
    tickets: [...ids].map(id => ({ id, title: title(id), url: url(id), notes: 'internal note' })) }
  const analysis = analyzeOrder(order, verified)
  assert.ok(analysis.ok)
  return { major: 1, order, analysis }
}
function view(plan: AnnotatedOrder, hidden: string[] = [], more: Partial<ReadScope> = {}) {
  const result = projectScope(plan, { revision: 'r1', feature: 'F', readable: {
    tickets: plan.order.tickets.map(({ id }) => id).filter(id => !hidden.includes(id)), gates: [] }, ...more })
  assert.ok(typeof result === 'object')
  return result
}
// A stand-in for the real renderer. It prints every field that it receives.
function html({ breadcrumbs, tickets, holds, links }: ReturnType<typeof view>) {
  const link = ({ id, title, url }: { id: string, title: string, url: string }) => `<a href="${url}" aria-label="${title}">${id}</a>`
  return [...breadcrumbs, ...tickets].map(link).join('') + links.map(({ from, to }) => `<i>${from} needs ${to}</i>`).join('') +
    holds.map(hold => `<p role="status">${'on' in hold ? hold.ticket + ' waits for ' + hold.on : hold.ticket + ' has an unresolved dependency'}</p>`).join('')
}

test('a reader can visit the outside blocker and return to the same ticket', () => {
  const plan = annotate(), start = view(plan, [], { selected: 'D' })
  assert.deepEqual(start, {
    revision: 'r1', feature: 'F', selected: 'D', complete: true,
    breadcrumbs: ['E', 'F'].map(id => ({ id, title: title(id), url: url(id) })),
    tickets: [{ id: 'F', title: title('F'), url: url('F'), wave: 0, external: false },
      { id: 'D', title: title('D'), url: url('D'), wave: 2, external: false },
      { id: 'A', title: title('A'), url: url('A'), wave: 1, external: true }],
    holds: [{ ticket: 'D', on: 'A', kind: 'check' }], links: [{ kind: 'depends_on', from: 'D', to: 'A' }],
  })
  assert.deepEqual(view(plan, [], { selected: 'A' }), { ...start, selected: 'A' })
  assert.deepEqual(view(plan, [], { selected: 'D' }), start)
})

test('a restricted blocker leaves one opaque hold and no trace of itself', () => {
  const secret = 'acquisition'
  const plan = annotate([...example, ['D', 'depends_on', secret], ['D', 'depends_on', 'deal'], ['D', 'gates', 'legal']], undefined, ['legal'])
  const result = view(plan, ['A', secret, 'deal'], { selected: secret })
  assert.deepEqual(result.holds, [{ ticket: 'D', restricted: true }])
  assert.deepEqual([result.selected, result.complete, result.links], [null, false, []])
  assert.equal(result.tickets.find(({ id }) => id === 'D')?.wave, 2)
  const page = html(result)
  assert.match(page, /D has an unresolved dependency/)
  for (const text of [JSON.stringify(result), page]) {
    for (const id of ['A', secret, 'deal']) for (const part of [title(id), url(id), `"${id}"`, `>${id}<`]) assert.equal(text.includes(part), false, part)
    assert.doesNotMatch(text, /legal|internal note/)
  }
})

test('a readable blocker beside a restricted one keeps both holds', () => {
  const plan = annotate([...example, ['D', 'depends_on', 'secret'], ['D', 'gates', 'review']], undefined, ['review'])
  const tickets = [...everything]
  assert.deepEqual(view(plan, [], { readable: { tickets, gates: ['review'] } }).holds,
    [{ ticket: 'D', on: 'A', kind: 'check' }, { ticket: 'D', restricted: true }, { ticket: 'D', on: 'review', kind: 'gate' }])
  const gated = view(annotate([...example, ['D', 'gates', 'review']], undefined, ['review']))
  assert.deepEqual([gated.holds.length, gated.complete], [2, false])
})

test('equivalent unresolved dependencies keep the same label, links and reading order', () => {
  const edges: Edge[] = [...example, ['D', 'depends_on', '1'], ['D', 'depends_on', 'Z'],
    ['D', 'gates', 'review'], ['D', 'gates', 'signoff']]
  const show = (checks: string[], gates: string[]) => {
    const plan = annotate(edges, { revision: 'r1', checks, gates }, ['review', 'signoff'])
    return view(plan, [], { selected: 'D', readable: { tickets: everything, gates: ['review'] } })
  }
  const waiting = show([], [])
  assert.deepEqual(waiting.holds, [
    { ticket: 'D', on: 'A', kind: 'check' }, { ticket: 'D', restricted: true }, { ticket: 'D', on: 'review', kind: 'gate' },
  ])
  for (const checks of [[], ['1'], ['Z'], ['1', 'Z']]) for (const gates of [[], ['signoff']]) {
    const projected = show(checks, gates)
    if (checks.length === 2 && gates.length) {
      assert.deepEqual(projected, { ...waiting, holds: waiting.holds.filter(hold => 'on' in hold) })
    } else {
      assert.deepEqual(projected, waiting)
      assert.equal(html(projected), html(waiting))
    }
  }
})

test('a finished restricted blocker clears the hold but the view stays incomplete', () => {
  const result = view(annotate(example, { revision: 'r1', checks: ['A'], gates: [] }), ['A'])
  assert.deepEqual([result.holds, result.complete], [[], false])
})

test('a feature keeps nested tickets, its own blocker and shared work', () => {
  const plan = annotate([...example, ['D', 'contains', 'step'], ['F', 'depends_on', 'base'], ['A', 'serializes_with', 'step'], ['A', 'suggested_after', 'D']])
  const result = view(plan)
  assert.deepEqual(result.tickets.map(({ id, external }) => [id, external]),
    [['F', false], ['D', false], ['A', true], ['base', true], ['step', false]])
  assert.deepEqual(result.links.map(({ kind, from, to }) => [from, kind, to]),
    [['D', 'depends_on', 'A'], ['F', 'depends_on', 'base'], ['A', 'serializes_with', 'step']])
  assert.deepEqual(result.holds.map(hold => hold.ticket), ['D', 'F'], 'the hold of A belongs to its own feature')
  assert.equal(view(plan, ['step']).complete, false)
  // The nested ticket stays even when its parent is restricted.
  const partial = view(plan, ['D'])
  assert.ok(partial.tickets.some(({ id }) => id === 'step'))
  assert.equal(partial.holds.some(({ ticket }) => ticket === 'D'), false)
})

test('a restricted parent is left out of the breadcrumbs', () => {
  const result = view(annotate(), ['E'])
  assert.deepEqual([result.breadcrumbs.map(({ id }) => id), result.complete], [['F'], false])
})

test('an old scope, a restricted feature and an unknown one get the same answer', () => {
  const plan = annotate(), scope = { revision: 'r1', feature: 'F', readable: { tickets: everything, gates: [] } }
  for (const change of [{ revision: 'r0' }, { feature: 'missing' }, { feature: 'missing', readable: { tickets: ['missing'], gates: [] } },
    { readable: { tickets: ['D'], gates: [] } }]) assert.equal(projectScope(plan, { ...scope, ...change }), 'staleScope')
  assert.equal(projectScope({ ...plan, analysis: { ...plan.analysis, revision: 'r0' } }, scope), 'staleScope')
  assert.equal(projectScope({ ...plan, major: 2 }, scope), 'unsupportedMajor')
})
