import assert from 'node:assert/strict'
import test from 'node:test'
import { lists, openOutages } from './restart-list.mts'

test('BO-35 bounded: every restart list is complete or names its gap', () => {
  assert.deepEqual(lists(), { count: 32_400, whole: 3_125, found: [] })
  assert.deepEqual([openOutages([{ scope: [], rows: [] }]), openOutages([]), openOutages([{ scope: ['P'], rows: [] }, { scope: [], rows: [] }])], ['denied', 'denied', 'denied'])
  // The same outage number in two projects is two outages.
  const rows = (['P', 'Q'] as const).map(project => ({ id: 'i', project, active: true }))
  assert.deepEqual(openOutages([{ scope: ['P', 'Q'], rows: [...rows, rows[0]] }]), { open: ['P/i', 'Q/i'], gaps: [] })
  // A row without an ID is a gap, but only for a project that he may see.
  for (const [project, gaps] of [['P', ['page 1']], ['Q', []]] as const)
    assert.deepEqual(openOutages([{ scope: ['P'], rows: [{ id: '', project, active: true }] }]), { open: [], gaps })
})

test('BO-35 negative control: each weaker restart list breaks the promise it should keep', () => {
  assert.deepEqual([lists('a missing page is empty').found, lists('show all projects').found, lists('show closed outages').found,
    lists('keep what the first page allowed').found, lists('ignore a wider scope').found,
    lists('drop a row without a name').found],
  [['open outage lost', 'unknown outage hidden'], ['private outage shown'], ['closed outage shown'], ['private outage shown'], ['open outage lost'], ['unknown outage hidden']])
})
