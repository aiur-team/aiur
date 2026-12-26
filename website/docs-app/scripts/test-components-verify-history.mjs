import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { publicHistory } from './verify-history.mjs'

const source = new URL('../../../components/verify/examples/public.json', import.meta.url)
const examples = JSON.parse(readFileSync(source, 'utf8'))
const review = examples.find(example => example.id === 'review')

test('the saved Verify history reaches Build Order with both comparison paths', () => {
  assert.deepEqual(publicHistory(examples), examples)
  assert.ok(review.trace.checked.length && review.trace.challenge.length)
})

test('a live or unidentified record blocks the entire publication', () => {
  for (const view of ['pr', 'other', undefined]) {
    assert.throws(() => publicHistory([examples[0], { ...review, view }]), /Verify history/)
  }
  for (const empty of [[], null, {}, [null]]) {
    assert.throws(() => publicHistory(empty), /Verify history/)
  }
})

test('only public display fields reach the bundle, including inside the comparison', () => {
  const extra = { raw: 'private example' }
  for (const patch of [
    extra,
    { change: { ...review.change, ...extra } },
    { trace: { ...review.trace, ...extra } },
    { trace: { ...review.trace, checked: [...review.trace.checked, 'private example'] } },
    { trace: { ...review.trace, challenge: ['label', extra, 'note'] } },
    { change: { ...review.change, summary: extra } },
    { checked: extra }, { rule: extra }, { failure: { input: 'private example' } },
  ]) {
    assert.throws(() => publicHistory([{ ...review, ...patch }]), /Verify history/)
  }
})
