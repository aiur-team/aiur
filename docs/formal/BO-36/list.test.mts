import assert from 'node:assert/strict'
import test from 'node:test'
import { inbox, lists, type WeakerList } from './list.mts'

test('BO-36 bounded: every small case list, its scope and its limit', () => {
  assert.deepEqual(lists(), { count: 39_360, shown: 15_352, found: [] })
  const one = [{ name: 'requests', cases: [] }]
  for (const [sources, projects, limit] of [[one, [], 1], [[], ['P'], 1], [one, ['P'], 0], [one, ['P'], -1], [one, ['P'], 1.5], [one, ['P'], NaN]] as const)
    assert.equal(inbox(sources, projects, 100, limit), 'denied')
  const R = { project: 'P', origin: 'owner', object: 'R', revision: 3, openedMs: 10, open: true }
  assert.deepEqual(inbox([{ name: 'requests', cases: [R, { ...R }] }, { name: 'incidents', cases: null }], ['P'], 100, 9), { rows: [{ id: '["P","owner","R",3]', ageMs: 90 }], gaps: ['incidents'] })
  // Any missing part of the name is a gap. A closed or private case says nothing.
  for (const part of ['project', 'origin', 'object', 'revision'] as const)
    assert.deepEqual(inbox([{ name: 'requests', cases: [R, { ...R, [part]: null }] }], ['P'], 100, 9),
      { rows: [{ id: '["P","owner","R",3]', ageMs: 90 }], gaps: ['requests'] }, part)
  assert.deepEqual(inbox([{ name: 'requests', cases: [{ ...R, revision: null, open: false }, { ...R, revision: null, project: 'Q' }] }], ['P'], 100, 9), { rows: [], gaps: [] })
  // Exactly as many cases as the limit is a whole list. A start in the future gives no age and comes last.
  const pair = [{ name: 'requests', cases: [{ ...R, openedMs: 101 }, { ...R, object: 'S', openedMs: 100 }] }]
  assert.deepEqual([inbox(pair, ['P'], 100, 2), inbox(pair, ['P'], 100, 1)], [
    { rows: [{ id: '["P","owner","S",3]', ageMs: 0 }, { id: '["P","owner","R",3]', ageMs: null }], gaps: [] }, { rows: [{ id: '["P","owner","S",3]', ageMs: 0 }], gaps: ['more cases'] }])
})

test('BO-36 negative control: each weaker case list breaks the promise it should keep', () => {
  const rows: Record<WeakerList, string> = { 'one row for each object': 'case lost', 'one row for each revision number': 'case lost', 'a silent source is empty': 'silence hidden',
    'an unknown age is zero': 'invented age',
    'a cut list is complete': 'case lost', 'show every project': 'case not allowed', 'show closed cases': 'case not allowed', 'drop a case without a name': 'unnamed case hidden' }
  for (const [weaker, fault] of Object.entries(rows)) assert.ok(lists(weaker as WeakerList).found.includes(fault), weaker)
})
