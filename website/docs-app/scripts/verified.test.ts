import assert from 'node:assert/strict'
import { test } from 'node:test'
import { comparedCases } from './compared-cases.ts'
import { resolve } from 'node:path'
import { userGuides } from './usage.ts'
import { coverage, evidence, matches, comparisons, matchingRule } from './verified.ts'

const { directory } = userGuides(resolve('../..'))
const { components, handoffs } = coverage(directory)
const models = components.flatMap(row => row.models)

test('every public component has evidence, including bundled capabilities', () => {
  assert.deepEqual(components.map(row => row.slug), directory.groups.map(group => group.slug))
  assert.ok(components.every(row => row.models.length))
  assert.equal(new Set(models.map(m => m.id)).size, models.length)
  assert.ok(models.some(m => m.id === 'BO-79'))
  assert.deepEqual(handoffs.map(row => row.name), ['Dispatch', 'Resume', 'Landing'])
  assert.ok(components.find(c => c.slug === 'runner')?.models.some(m => m.id === 'BO-20'))
  assert.ok(!models.some(m => m.id === 'BO-70' || m.id === 'BO-71'))
  for (const model of [...models, ...handoffs.flatMap(h => h.models)]) {
    assert.ok(model.rules.length)
    assert.equal(model.rules.length, evidence.results[model.id].rules.length)
    for (const rule of model.rules)
      assert.doesNotMatch(rule, /\b(?:BO|V1)-\d+\b|#\d{3,}|\b(?:phone|watch)[ -]app\b/i)
  }
})

test('search includes the secondary rules, their bounds and their friendly names', () => {
  const runner = components.find(c => c.slug === 'runner')!
  for (const q of [' runner ', 'Capability Routing', 'partial offers', 'bridge']) assert.ok(matches(runner, q))
  assert.equal(matches(runner, 'unrelated phrase'), false)
  assert.match(matchingRule(runner, 'one turn at a time').rule, /progress interval/i)
  assert.match(matchingRule(runner, 'assignment checks').rule, /eight assignment checks/)
})

test('incomplete, mixed or malformed evidence stops the build', () => {
  const change = (mutate: (copy: typeof evidence) => void) => {
    const copy = structuredClone(evidence)
    mutate(copy)
    assert.throws(() => coverage(directory, copy))
  }
  change(copy => { delete copy.results['BO-01'] })
  change(copy => { copy.results['BO-01'].passed = 0 })
  change(copy => { copy.results['BO-01'].sha256 = 'unverified' })
  change(copy => { copy.results['BO-01'].line = -2 })
  change(copy => { copy.results['BO-01'].rules = [] })
  change(copy => { copy.results['BO-01'].rules[0] = ' ' })
  change(copy => { copy.results.Extra = copy.results.Donate })
  change(copy => { copy.revision = 'main' })
  change(copy => { copy.checked = 'never' })
})
test('code comparisons remain separate and pinned to the model revision', () => {
  const runner = components.find(row => row.slug === 'runner')!
  const voice = components.find(row => row.slug === 'voice')!
  assert.ok(runner.codeCases && matches(runner, 'assignment checks'))
  assert.equal(voice.codeCases, 8)
  assert.equal(handoffs[0].codeCases, 0)
  assert.throws(() => coverage(directory, evidence, { ...comparisons, revision: 'c'.repeat(40) }))
  const copy = structuredClone(comparisons)
  copy.comparisons[0].source = '../not-a-test.ts'
  assert.throws(() => coverage(directory, evidence, copy))
  const other = structuredClone(comparisons)
  other.comparisons[0].id = 'BO-09'
  assert.throws(() => coverage(directory, evidence, other))
  other.comparisons[0].id = 'BO-01'
  other.comparisons[0].cases = 1
  assert.throws(() => coverage(directory, evidence, other))
  assert.throws(() => coverage(directory, evidence, { ...comparisons, comparisons: comparisons.comparisons.slice(1) }))
  const double = { ...comparisons, comparisons: [...comparisons.comparisons, comparisons.comparisons[0]] }
  assert.throws(() => coverage(directory, evidence, double))
})

test('capture counts the passing comparison even when the negative control counts other cases', () => {
  const test = [
    "test('a', () => {",
    '  const actual = inspect(plan, [checkTable(table, decide)])',
    "  assert.equal(actual.status, 'passed')",
    "  assert.equal(fault.status, 'failed')",
    '  assert.equal(fault.checked, 1)',
    '  assert.equal(actual.checked, 70)',
    '})',
  ]
  assert.equal(comparedCases(test, 1), 70)
  assert.throws(() => comparedCases(test.filter(row => !row.includes('actual.checked')), 1))
  assert.throws(() => comparedCases(test.filter(row => !row.includes('actual.status')), 1))
  const direct = [
    'const plan: Plan = {', '  cases: 4,', '}',
    "test('b', () => {",
    '  const current = checkTable(table, evaluate)',
    "  assert.equal(inspect(plan, [current]).status, 'passed')",
    '  const prior = { ...plan, cases: 3, }',
    '})',
  ]
  assert.equal(comparedCases(direct, 4), 4)
  assert.throws(() => comparedCases(direct.filter(s => s.trim() !== 'cases: 4,'), 3))
})
