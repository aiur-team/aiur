import assert from 'node:assert/strict'
import test from 'node:test'
import { applySegment, type Transcript } from './segment.ts'

const empty: Transcript = { session: 'B', next: 1, committed: [], preview: null }
const oak = { session: 'B', segment: '1', seq: 1, kind: 'preview', text: 'Oak' } as const
const elm = { ...oak, seq: 2, text: 'Elm' }
const commit = { ...elm, seq: 3, kind: 'commit' } as const

function accept(state: Transcript, event: Parameters<typeof applySegment>[1]) {
  const result = applySegment(state, event)
  assert.ok(typeof result !== 'string')
  return result
}

test('replace previews, append once per segment and refuse settled changes', () => {
  const first = accept(empty, oak)
  assert.equal(first.appended, undefined)
  const revised = accept(first.state, elm)
  assert.equal(revised.state.preview?.text, 'Elm')
  assert.equal(revised.appended, undefined)
  const settled = accept(revised.state, commit)
  assert.equal(settled.appended, 'Elm')
  assert.equal(settled.state.preview, null)
  assert.equal(applySegment(settled.state, commit), 'stale')
  const repeat = accept(settled.state, { ...commit, seq: 4 })
  assert.equal(repeat.appended, undefined)
  const second = accept(repeat.state, { ...commit, segment: '2', seq: 5 })
  assert.equal(second.appended, 'Elm')
  assert.deepEqual(second.state.committed.map(s => s.text), ['Elm', 'Elm'])
  assert.equal(applySegment(second.state, { ...commit, seq: 6, text: 'Pine' }), 'conflict')
  assert.deepEqual(empty.committed, [])
})

test('a competing preview cannot replace the active segment', () => {
  const { state } = accept(empty, oak)
  for (const text of ['Oak', 'Elm']) {
    assert.equal(applySegment(state, { ...elm, segment: '2', text }), 'conflict')
    assert.deepEqual(state, { ...empty, next: 2, preview: { segment: '1', text: 'Oak' } })
  }

  const revised = accept(state, elm)
  assert.deepEqual(revised.state.preview, { segment: '1', text: 'Elm' })
  assert.equal(revised.appended, undefined)
})

test('a preview cannot reopen a settled segment', () => {
  const { state } = accept(empty, { ...commit, seq: 1 })
  for (const text of ['Oak', 'Elm']) {
    assert.equal(applySegment(state, { ...elm, text }), 'conflict')
    assert.deepEqual(state, { ...empty, next: 2, committed: [{ segment: '1', text: 'Elm' }] })
  }

  const fresh = accept(state, { ...oak, seq: 2, segment: '2' })
  assert.deepEqual(fresh.state.preview, { segment: '2', text: 'Oak' })
  assert.equal(fresh.appended, undefined)
})

test('a new segment cannot commit ahead of the active preview', () => {
  const { state } = accept(empty, oak)
  const pine = { ...commit, segment: '2', seq: 2, text: 'Pine' }
  assert.equal(applySegment(state, pine), 'conflict')
  assert.deepEqual(state, { ...empty, next: 2, preview: { segment: '1', text: 'Oak' } })

  const first = accept(state, { ...commit, seq: 2 })
  assert.equal(first.appended, 'Elm')
  assert.equal(first.state.preview, null)
  const second = accept(first.state, { ...pine, seq: 3 })
  assert.equal(second.appended, 'Pine')
  assert.deepEqual(second.state.committed, [{ segment: '1', text: 'Elm' }, { segment: '2', text: 'Pine' }])
})

test('a replay or duplicate of a settled segment leaves another preview intact', () => {
  const original = { ...commit, seq: 1 }
  const settled = accept(empty, original)
  const { state } = accept(settled.state, { ...oak, segment: '2', seq: 2 })
  assert.equal(applySegment(state, original), 'stale')
  const repeat = accept(state, commit)
  assert.equal(repeat.appended, undefined)
  assert.deepEqual(repeat.state, { ...state, next: 4 })
})

test('a gap preserves the draft until the missing event arrives', () => {
  const { state } = accept(empty, oak)
  assert.equal(applySegment(state, commit), 'gap')
  assert.equal(state.preview?.text, 'Oak')
  assert.equal(state.next, 2)
  assert.deepEqual(state.committed, [])
  assert.equal(accept(accept(state, elm).state, commit).appended, 'Elm')
})

test('retired recordings cannot advance a current cursor or settle its preview', () => {
  const { state } = accept(empty, oak)
  assert.equal(applySegment(state, { ...commit, session: 'A', seq: 2 }), 'stale')
  const pine = accept(state, { ...commit, seq: 2, text: 'Pine' })
  assert.equal(pine.appended, 'Pine')
  assert.deepEqual(pine.state.committed, [{ segment: '1', text: 'Pine' }])
  assert.equal(applySegment(state, { ...commit, seq: NaN }), 'conflict')
})
