// The same finished ticket goes through the BO-09 model and through the real decision of Tickets. All facts are made up, and no tracker is asked.
// Bounds: one generation with complete facts and a grant, no steps or children, and at most one pull request, which is merged.
// This compares a finite list. It is no general proof.
import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { decide as model, plain, type Weaker } from '../../../docs/formal/BO-09/next-action.mts'
import { decide, type Snapshot } from './decide.ts'

type Evidence = Snapshot['evidence']
type Outcome = Pick<Evidence, 'proof' | 'prs'>
type Case = Outcome & Pick<Evidence, 'closed' | 'confirmedLaunch' | 'attempt' | 'owner' | 'labels'>

const merged = { id: '8', head: 'H', base: 'B', state: 'merged' } as const
/** The five outcomes of the first comparison. */
const first: readonly Outcome[] = [{ proof: 'noChange', prs: [] }, { proof: 'noChange', prs: [merged] },
  { proof: 'merged', prs: [merged] }, { proof: 'merged', prs: [] }, { proof: null, prs: [] }]
/** The tracker lists a merge, and nobody verified it. */
const unproved: Outcome = { proof: null, prs: [merged] }
const outcomes = [...first, unproved]

/** Open or closed, launched or not, six attempts and four owners: 96 cases for each outcome. */
const cases = (list: readonly Outcome[], labels: readonly string[] = []) => [false, true].flatMap(closed => [false, true].flatMap(confirmedLaunch =>
  (['none', 'queued', 'unknown', 'running', 'waiting', 'stopped'] as const).flatMap(attempt => (['free', 'self', 'other', 'unknown'] as const).flatMap(owner =>
    list.map((outcome): Case => ({ closed, confirmedLaunch, attempt, owner, labels, ...outcome }))))))

function real(facts: Case) {
  const evidence: Evidence = { ...facts, complete: true, ready: true, automatic: true, granted: true, competingOffer: false, steps: [], children: [] }
  const { phase, delivered, action, pauses, blockers, runnable } = decide({ ref: 'R/1', revision: 'r1', generation: '1', scope: 'R', atMs: 100, evidence })
  return { phase, delivered, action, pauses: pauses.map(({ reason }) => 'ticket: ' + reason), blockers: blockers.map(({ reason }) => 'ticket: ' + reason), runnable }
}
function reference({ closed, confirmedLaunch: launched, attempt, owner, labels, proof, prs }: Case, weaker?: Weaker) {
  const { phase, delivered, action, pauses, blockers, runnable } = model({ ...plain, closed, launched, attempt, owner, labels, steps: [], pulls: prs.map(() => merged),
    cancelled: proof === 'cancelled', proof: proof === 'cancelled' ? null : proof }, weaker)
  return { phase, delivered, action, pauses, blockers, runnable }
}
const name = ({ closed, proof, prs }: Case) => [closed ? 'closed' : 'open', proof ?? 'unproved', prs.length].join(' ')
function count(names: readonly string[]) {
  const tally: Record<string, number> = {}
  for (const name of names) tally[name] = (tally[name] ?? 0) + 1
  return tally
}
/** What differs, by state, proof and number of pull requests. */
const differences = (list: readonly Case[], weaker?: Weaker) => count(list.filter(facts => !isDeepStrictEqual(real(facts), reference(facts, weaker))).map(name))

test('the model and Tickets agree on 576 finished tickets, and only a proof that fits its pull requests closes one', () => {
  const list = cases(outcomes)
  assert.equal(list.length, 576)
  assert.deepEqual(differences(list), {})
  // Counted by hand, so the same mistake on both sides is seen, too. Two outcomes fit their proof.
  // A close needs attempt none or stopped and owner free or self. A delivery needs a known attempt and a known owner.
  assert.deepEqual(count(list.filter(facts => real(facts).action !== 'none').map(facts => name(facts) + ' ' + real(facts).action)), { 'open noChange 0 close': 8, 'open merged 1 close': 8 })
  assert.deepEqual(count(list.filter(facts => real(facts).delivered !== null).map(facts => name(facts) + ' ' + real(facts).delivered)), { 'closed noChange 0 true': 30, 'closed merged 1 true': 30 })
})

test('a cancelled or held ticket gets the same answer from both', () => {
  const list = [...cases([{ proof: 'cancelled', prs: [] }, { proof: 'cancelled', prs: [merged] }]), ...['aiur:paused', 'aiur:blocked'].flatMap(label => cases(outcomes, [label]))]
  assert.equal(list.length, 192 + 1152)
  assert.deepEqual(differences(list), {})
})

test('negative control: the earlier rule of the model fails in the 38 of 480 that were found, and in 38 more without a proof', () => {
  const old: Weaker = 'a listed merge is a proof'
  assert.equal(cases(first).length, 480)
  assert.deepEqual(differences(cases(first), old), { 'open noChange 1': 8, 'closed noChange 1': 30 })
  assert.deepEqual(differences(cases([unproved]), old), { 'open unproved 1': 8, 'closed unproved 1': 30 })
})
