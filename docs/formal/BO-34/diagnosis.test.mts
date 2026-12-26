import assert from 'node:assert/strict'
import test from 'node:test'
import { diagnose, failure, records, type Report, type Weaker, type World, visitAll } from './diagnosis.mts'

const base: World = { access: true, run: 'wanted', head: 'A', attempt: 2, listing: 'complete', refusedAttempt: null, jobs: [] }
const flake = { id: 'j1' as const, ...failure(['flake']) }, lint = { id: 'j2' as const, ...failure(['new fault']) }
const causes = (world: World, weaker?: Weaker) => (diagnose(world, weaker) as Report).leads.map(lead => lead.cause)

test('BO-34 allowed: a flake beside a lint failure gives two leads, and only a proven refusal gives a run lead', () => {
  assert.deepEqual(causes({ ...base, jobs: [flake, lint] }), ['flake', 'new fault'])
  assert.deepEqual(diagnose({ ...base, refusedAttempt: 2 }),
    { leads: [{ job: null, cause: 'never started', also: [], other: null }], missing: [], next: 'compare the run with the target branch' })
  assert.deepEqual(causes({ ...base, refusedAttempt: 1 }), [])
  assert.equal((diagnose({ ...base, jobs: [{ id: 'j1', ...failure(['lost machine']) }] }) as Report).next, 'suggest a retry')
})

test('BO-34 refused: another head, a denied read, an unproven attempt and cut annotations', () => {
  assert.equal(diagnose({ ...base, head: 'B', jobs: [lint] }), 'changed-head')
  assert.equal(diagnose({ ...base, access: false, run: 'other repository', jobs: [lint] }), 'inaccessible')
  assert.deepEqual(diagnose({ ...base, attempt: null, jobs: [lint] }), { leads: [], missing: ['attempt of the run'], next: 'find the attempt of the run' })
  const cut = { ...base, jobs: [{ id: 'j1' as const, ...failure(['new fault', 'flake'], ['flake']) }] }
  assert.deepEqual([causes(cut), (diagnose(cut) as Report).next], [['unknown'], 'read: j1 annotations'])
  // A second known fault stays visible. A lost machine beside a flake is no reason for a retry.
  const two = (...faults: Parameters<typeof failure>[0]) => diagnose({ ...base, jobs: [{ id: 'j1', ...failure(faults) }] }) as Report
  assert.deepEqual(two('new fault', 'target fault').leads, [{ job: 'j1', cause: 'new fault', also: ['target fault'], other: null }])
  assert.deepEqual([two('target fault', 'flake').leads[0].also, (diagnose(cut) as Report).leads[0].also], [['flake'], ['flake']])
  assert.equal(two('lost machine', 'flake').next, 'compare j1 with the target branch')
  // A failed job that names no failure is a gap, also when its annotations claim to be complete.
  assert.deepEqual((diagnose({ ...base, jobs: [{ ...lint, shown: [] }] }) as Report).missing, ['j2 annotations'])
  assert.deepEqual([diagnose({ ...base, run: 'other run ID', jobs: [lint] }), diagnose({ ...base, attempt: 1, jobs: [lint] })], ['wrong-run', 'wrong-attempt'])
  // A refusal for this attempt and a listed job cannot both be true. A refusal of attempt 1 says nothing here.
  assert.deepEqual(([2, 1] as const).map(refusedAttempt => (diagnose({ ...base, refusedAttempt, jobs: [lint] }) as Report).missing), [['the refusal and the jobs disagree'], []])
  // A repeated first page does not replace the missing second page.
  assert.deepEqual((diagnose({ ...base, listing: 'partial', jobs: [lint, lint] }) as Report).missing, ['partial job list'])
})

test('BO-34 refused: without a refusal of this attempt, a complete list with no job of it proves nothing', () => {
  const old = { ...lint, attempt: 1 as const }, unknown = { leads: [], missing: ['jobs of this attempt'], next: 'read: jobs of this attempt' }
  for (const jobs of [[], [old]]) {
    for (const refusedAttempt of [null, 1] as const) assert.deepEqual(diagnose({ ...base, jobs, refusedAttempt }), unknown)
    assert.deepEqual([causes({ ...base, jobs, refusedAttempt: 2 }), (diagnose({ ...base, jobs, refusedAttempt: 2 }) as Report).missing], [['never started'], []])
  }
  assert.equal((diagnose({ ...base }, 'an empty list is no failure') as Report).next, 'nothing')
})

test('BO-34 bounded: every returned identity and every pair of job records', () => {
  const { inputs, reports, outcomes, found } = visitAll()
  assert.deepEqual(found, [])
  assert.deepEqual([records.length, inputs, reports], [31, 633_096, 35_172])
  assert.deepEqual([...outcomes].sort(), ['changed-head', 'compare', 'find', 'flake', 'inaccessible', 'lost machine', 'never started', 'new fault', 'nothing', 'read:',
    'setup fault', 'suggest', 'target fault', 'unknown', 'wrong-attempt', 'wrong-run'])
})

test('BO-34 negative control: each weaker reading breaks the promise it should keep', () => {
  const expected: Record<Weaker, string> = {
    'one flake explains the run': 'new fault excused', 'a target fault explains the run': 'new fault excused', 'cut evidence is enough': 'new fault excused',
    'the asked attempt is proof': 'evidence of another run',
    'an empty list never started': 'invented failure', 'drop contradictions': 'hidden failure', 'any repository': 'evidence of another run', 'any run ID': 'evidence of another run',
    'any head': 'evidence of another run', 'an old attempt': 'evidence of another run', 'use a denied read': 'evidence of another run',
    'any refusal': 'invented failure', 'a partial list is complete': 'hidden gap', 'retry any lost machine': 'unsupported retry',
    'name one fault': 'known fault hidden', 'an empty list is no failure': 'hidden gap',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(visitAll(weaker as Weaker).found.includes(fault), weaker)
  // The visible harm: the lint failure disappears behind a known flake.
  assert.deepEqual(causes({ ...base, jobs: [flake, lint] }, 'one flake explains the run'), ['flake', 'flake'])
})
