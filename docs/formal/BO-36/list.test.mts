import assert from 'node:assert/strict'
import test from 'node:test'
import { inbox, lists, type WeakerList } from './list.mts'

test('BO-36 bounded: every small case list, its scope and its limit', () => {
  assert.deepEqual(lists(), { count: 53_328, shown: 20_244, found: [] })
  const one = [{ name: 'requests', cases: [] }]
  for (const [sources, projects, limit] of [[one, [], 1], [[], ['P'], 1], [one, ['P'], 0], [one, ['P'], -1], [one, ['P'], 1.5], [one, ['P'], NaN]] as const)
    assert.equal(inbox(sources, projects, 100, limit), 'denied')
  const R = { project: 'P', origin: 'requests', proven: true, object: 'R', revision: 3, openedMs: 10, open: true }
  assert.deepEqual(inbox([{ name: 'requests', cases: [R, { ...R }] }, { name: 'incidents', cases: null }], ['P'], 100, 9), { rows: [{ id: '["P","requests","R",3]', ageMs: 90 }], gaps: ['incidents'] })
  // Any missing part of the name is a gap. A closed or private case says nothing.
  for (const part of ['project', 'origin', 'object', 'revision'] as const)
    assert.deepEqual(inbox([{ name: 'requests', cases: [R, { ...R, [part]: null }] }], ['P'], 100, 9),
      { rows: [{ id: '["P","requests","R",3]', ageMs: 90 }], gaps: ['requests'] }, part)
  assert.deepEqual(inbox([{ name: 'requests', cases: [{ ...R, revision: null, open: false }, { ...R, revision: null, project: 'Q' }] }], ['P'], 100, 9), { rows: [], gaps: [] })
  // Two copies that disagree stay visible with a gap. A closed old revision beside a new open one is normal.
  const copies = (...cases: object[]) => inbox(cases.map((more, i) => ({ name: 's' + i, cases: [{ ...R, ...more }] })), ['P'], 100, 9), id3 = '["P","requests","R",3]'
  assert.deepEqual(copies({}, { open: false }), { rows: [{ id: id3, ageMs: 90 }], gaps: ['disagree ' + id3] })
  assert.deepEqual(copies({}, { revision: 4 }), { rows: [{ id: id3, ageMs: 90 }, { id: '["P","requests","R",4]', ageMs: 90 }], gaps: ['disagree ' + id3] })
  for (const other of [{ project: 'Q' }, { origin: 'second' }, { object: 'S' }]) assert.deepEqual((copies({}, { revision: 4, open: false, ...other }) as { gaps: string[] }).gaps, [])
  assert.deepEqual(copies({ open: false }, { revision: 4 }), { rows: [{ id: '["P","requests","R",4]', ageMs: 90 }], gaps: [] })
  // Exactly as many cases as the limit is a whole list. A start in the future gives no age and comes last.
  const pair = [{ name: 'requests', cases: [{ ...R, openedMs: 101 }, { ...R, object: 'S', openedMs: 100 }] }]
  assert.deepEqual([inbox(pair, ['P'], 100, 2), inbox(pair, ['P'], 100, 1)], [
    { rows: [{ id: '["P","requests","S",3]', ageMs: 0 }, { id: '["P","requests","R",3]', ageMs: null }], gaps: [] }, { rows: [{ id: '["P","requests","S",3]', ageMs: 0 }], gaps: ['more cases'] }])
})

test('BO-36 refused: a copy from another source joins a case only with proof of the same origin', () => {
  const R = { project: 'P', origin: 'requests', proven: false, object: 'R', revision: 3, openedMs: 10, open: true }, copy = { ...R, openedMs: 5 }
  const read = (more: object, weaker?: WeakerList) => inbox([{ name: 'requests', cases: [R] }, { name: 'incidents', cases: [{ ...copy, ...more }] }], ['P'], 100, 9, weaker)
  const row = (origin: string, ageMs: number) => ({ id: JSON.stringify(['P', origin, 'R', 3]), ageMs })
  // The owner needs no proof for its own case. A proven copy is the same case, and its older start counts.
  assert.deepEqual(read({ proven: true }), { rows: [row('requests', 95)], gaps: [] })
  // Without proof the copy changes neither age nor state, and its source is not whole.
  for (const more of [{}, { open: false }, { revision: 4 }])
    assert.deepEqual(read(more), { rows: [row('requests', 90)], gaps: 'open' in more ? [] : ['incidents'] })
  assert.deepEqual(read({}, 'trust the claimed origin'), { rows: [row('requests', 95)], gaps: [] })
  // The same project, object and revision at another source is another case.
  assert.deepEqual(read({ origin: 'incidents' }), { rows: [row('incidents', 95), row('requests', 90)], gaps: [] })
  assert.deepEqual(read({ origin: 'incidents' }, 'one row for each source'), { rows: [row('incidents', 95)], gaps: [] })
})

test('BO-36 negative control: each weaker case list breaks the promise it should keep', () => {
  const rows: Record<WeakerList, string> = { 'one row for each object': 'case lost', 'one row for each revision number': 'case lost', 'a silent source is empty': 'silence hidden',
    'an unknown age is zero': 'invented age',
    'a cut list is complete': 'case lost', 'show every project': 'case not allowed', 'show closed cases': 'case not allowed', 'drop a case without a name': 'unnamed case hidden',
    'hide a disagreement': 'disagreement hidden', 'one row for each source': 'case lost', 'trust the claimed origin': 'unnamed case hidden' }
  for (const [weaker, fault] of Object.entries(rows)) assert.ok(lists(weaker as WeakerList).found.includes(fault), weaker)
})
