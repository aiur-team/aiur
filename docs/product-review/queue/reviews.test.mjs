import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeReviews, reviewGuide } from './reviews.mjs'

const batch = { reader: 'one', tickets: [3, 1, 2], assignment: 'test' }
const row = { offered: true, holds: ['reserved · one'], scope: 'Example', outcome: 'Trace the result.' }
const queue = {
  revision: 'test', order: ['9','2','1'], holds: ['9','1','2'], priorities: {1:3,2:2},
  donations: {1:row,2:row,9:row}, dependencies: {}
}
test('follows public order, skips closed and unrelated tickets, leaves claims untouched', () => {
  const before = structuredClone(queue)
  assert.deepEqual(activeReviews(queue, batch), ['2','1'])
  assert.deepEqual(queue, before)
  assert.match(reviewGuide(queue, batch), /2 of 3 checks/)
})
test('falls through when an offer is paused, reassigned, occupied or waiting', () => {
  for (const change of [{ offered:false }, { holds:['reserved · two'] }, { holds:[...row.holds,'PR #10'] }]) {
    const donations = {...queue.donations,2:{...row,...change}}
    assert.deepEqual(activeReviews({...queue, donations}, batch), ['1'])
  }
  assert.deepEqual(activeReviews({...queue, dependencies:{2:[1]}}, batch), ['1'])
  assert.deepEqual(activeReviews({...queue, holds:['1']}, batch), ['1'])
})
test('an empty batch never points back to a closed task', () => {
  const guide = reviewGuide({...queue,order:[]},batch)
  assert.match(guide,/No checks in this batch/)
  assert.doesNotMatch(guide,/\[ \]/)
})
