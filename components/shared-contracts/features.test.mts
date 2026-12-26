// Exercise a real component, check the declared cases, then grade what the run can establish.
import assert from 'node:assert/strict'
import test from 'node:test'
import { validateOperation } from './src/declaration.ts'
import { checkExamples } from './src/coverage.ts'
import { applySegment, type Transcript } from '../speech-transcription/src/segment.ts'
import { assess } from '../group-testing/src/assess.ts'

test('A passing transcript fixture can cover an operation without proving the live recognizer', () => {
  const state: Transcript = { session: 'one', next: 1, preview: null, committed: [] }
  const input = { session: 'one', segment: 'first', seq: 1, kind: 'commit' as const, text: 'hello' }
  const result = applySegment(state, input)
  assert.ok(typeof result === 'object' && result.appended === 'hello')
  const gap = applySegment(state, { ...input, seq: 2 })
  assert.equal(gap, 'gap')
  // This example declares the two outcomes under test, not the full provider surface.
  const example = { owner: 'voice', operation: 'transcript.example', major: 1, effect: 'preview',
    inputSchema: { type: 'object', required: ['session', 'seq'] },
    resultSchema: { type: 'object', required: ['appended'] }, errorCodes: ['gap'],
    examples: [{ input, result }, { input: { ...input, seq: 2 }, error: gap }] }
  const selected = validateOperation(example)
  assert.ok(typeof selected === 'object' && 'id' in selected)
  const event = { operation: selected.id, major: selected.major }
  const examples = [{ ...event, id: 'commit' }, { ...event, id: 'miss', error: gap }]
  const coverage = checkExamples([example], examples)
  assert.deepEqual(coverage, { stale: [], uncovered: [] })
  assert.deepEqual(checkExamples([example], examples.slice(0, 1)), { stale: [], uncovered: [{ ...event, error: 'gap' }] })
  const fixture = { operation: selected.id, environment: 'local', kind: 'fixture' } as const
  const live = { ...fixture, environment: 'recognizer', kind: 'live' } as const
  const observations = [{
    id: fixture, observationId: 'transcript/one', digest: 'fixture-v1', producer: 'node',
    attempt: 'one', result: 'pass', evidence: JSON.stringify(coverage),
  }] as const
  const report = assess({ digest: 'fixture-v1', required: [fixture, live], observations })
  const liveOnly = assess({ digest: 'fixture-v1', required: [live], observations })
  assert.ok(typeof liveOnly === 'object')
  assert.deepEqual(liveOnly.passed, [])
  assert.deepEqual(liveOnly.unverified, [live])
  assert.ok(typeof report === 'object')
  assert.deepEqual(report.passed, [fixture])
  assert.deepEqual(report.unverified, [live])
})
