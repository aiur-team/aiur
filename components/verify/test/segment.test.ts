import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { applySegment, type Transcript } from '../../speech-transcription/src/segment.ts'
import { inspect, type Plan } from '../src/evidence.ts'
import { checkTable } from '../src/table.ts'

const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')
type Id = '1' | '2'
function row(open: Id, incoming: Id, seq: 2 | 3, expected: string) {
  return { label: `preview ${open}, commit ${incoming} at ${seq}`, input: { open, incoming, seq }, expected }
}

const rows = [
  row('1', '1', 2, 'append Elm, next 3, open -, settled 1=Elm'),
  row('1', '2', 2, 'conflict, next 2, open 1=Oak, settled -'),
  row('2', '1', 2, 'conflict, next 2, open 2=Oak, settled -'),
  row('2', '2', 2, 'append Elm, next 3, open -, settled 2=Elm'),
  row('1', '1', 3, 'gap, next 2, open 1=Oak, settled -'),
  row('1', '2', 3, 'gap, next 2, open 1=Oak, settled -'),
  row('2', '1', 3, 'gap, next 2, open 2=Oak, settled -'),
  row('2', '2', 3, 'gap, next 2, open 2=Oak, settled -'),
]

type Input = typeof rows[number]['input']
function observe({ open, incoming, seq }: Input, reduce = applySegment) {
  const before: Transcript = { session: 'B', next: 2, committed: [], preview: { segment: open, text: 'Oak' } }
  const result = reduce(before, { session: 'B', kind: 'commit', segment: incoming, text: 'Elm', seq })
  const state = typeof result === 'string' ? before : result.state
  const outcome = typeof result === 'string' ? result : `append ${result.appended}`
  const word = (part: Transcript['committed'][number]) => `${part.segment}=${part.text}`
  const draft = state.preview ? word(state.preview) : '-'
  return `${outcome}, next ${state.next}, open ${draft}, settled ${state.committed.map(word).join(' ') || '-'}`
}

test('Speech Transcription → Verify: a commit cannot overtake an open preview', t => {
  assert.ok(t.filePath)
  const plan: Plan = {
    project: 'aiur', subject: 'Speech Transcription', operation: 'applySegment', environment: 'fixture',
    digest: sha(resolve(dirname(t.filePath), '../../speech-transcription/src/segment.ts')),
    harness: sha(t.filePath), method: 'typescript', checker: process.version, producer: 'local-comparison',
    rule: 'Only an in-order commit for the open preview appends. Refusals preserve the draft and cursor.',
    assumptions: 'Recording B has one Oak preview at position 1, no settled words and one incoming Elm commit.',
    bounds: 'Preview and commit IDs each 1 or 2, commit position 2 or 3.', cases: 8,
    outside: 'Other histories, malformed events, provider delivery and the composer.',
  }
  const ignorePreview = (input: Input) => observe(input, (state, event) => applySegment({ ...state, preview: null }, event))
  const table = {
    plan, rows, positive: 'preview 1, commit 1 at 2',
    trace: { observationId: 'real', attempt: 'local', evidence: 'segment-table' },
    control: { label: 'preview 1, commit 2 at 2', wrong: 'append Elm, next 3, open -, settled 2=Elm', run: ignorePreview },
  }
  const actual = inspect(plan, [checkTable(table, observe)])
  assert.equal(actual.status, 'passed', JSON.stringify(actual.failure ?? actual.reason))
  assert.equal(actual.kind, 'bounded')
  assert.equal(actual.checked, 8)

  const variant = { ...table, plan: { ...plan, operation: 'ignorePreview' },
    trace: { observationId: 'ignore-preview', attempt: 'control', evidence: 'segment-fault' } }
  const fault = inspect(variant.plan, [checkTable(variant, ignorePreview)])
  assert.equal(fault.status, 'failed')
  assert.equal(fault.checked, 2)
  assert.deepEqual(fault.failure, {
    input: 'preview 1, commit 2 at 2',
    expected: 'conflict, next 2, open 1=Oak, settled -',
    actual: 'append Elm, next 3, open -, settled 2=Elm',
  })
})
