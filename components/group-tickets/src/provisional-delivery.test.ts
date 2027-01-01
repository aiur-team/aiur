// A choice was built before the person answered. The person then changes it, and later changes it back. An old proof must not settle the new promise.
// Request open, read, changes and respond are real, and so are acceptance and checkEarned. The stores, the clock, the logins, the builds, the target
// and the check runs are simulated. So is the host that turns an answer into a new outcome version: no component does this yet. It has one request and one
// outcome in memory. A real host must read the request and save the new version in one transaction.
import assert from 'node:assert/strict'
import test from 'node:test'
import { request, type Project, type ProvisionalChange } from '../../request/request-service/open.ts'
import { request as answers } from '../../request/request-service/respond.ts'
import { acceptance, checkEarned, type Agreement, type Earned, type Facts, type OutcomeStep, type PromiseSet } from './acceptance.ts'

type Live = Facts & { kind: 'live' }
type Use = NonNullable<Live['use']>
type Name = (choice: string, decision: string) => string
const project = 'game', ticket = { scope: project, ref: 'T', generation: '1' }, place = { target: 'prod', cohort: 'players' }
/** A rule of this host, stricter than acceptance: the check names the decision. A choice alone comes back with A, B, A. */
const byDecision: Name = (choice, decision) => `layout ${choice} for ${decision}`
const byChoice: Name = choice => `layout ${choice}`

/** One ticket whose layout is a provisional choice, with the target that the players use. */
class Game {
  ms = 10
  requests: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  bound = new Set<string>()
  steps: PromiseSet['steps'][number][] = []
  agreements: Agreement[] = []
  serving: NonNullable<Live['serving']> = { target: place.target, build: 'none', changes: [], at: 0 }
  choice = ''
  name: Name
  constructor(name = byDecision) { this.name = name; this.ask(1, 'A'); this.promise('A', 'the first guess') }

  owner = { project, transact: <T,>(_: string, decide: (state: Project, actor: string, now: number) => T) => decide(this.requests, 'designer', this.ms) }
  ask(revision: number, provisionalOption: string) {
    const opened = request.open(this.owner, { request_id: 'layout', revision, key: 'ask-' + revision, question: 'Which layout?', options: ['A', 'B'],
      evidenceHash: 'shot-' + revision, responder: { user: 'kim' }, blocking: false, provisionalOption })
    assert.ok(typeof opened === 'object', String(opened))
  }
  answer(revision: number, choice: string) {
    const saved = answers.respond({ transact: (_, decide) => decide(this.requests, { kind: 'user', id: 'kim' }) }, { request_id: 'layout', revision, choice, key: 'answer-' + revision })
    assert.ok(typeof saved === 'object', String(saved))
  }
  changed() {
    const page = request.changes(this.owner, { limit: 10 })
    assert.ok(typeof page === 'object' && page.coverage.complete && !page.next)
    return page.items
  }

  /** Save the next version of the outcome. Every earlier one is replaced and stays in the list. */
  promise(choice: string, decision: string) {
    this.choice = choice
    const step = { ...ticket, outcome: 'layout', version: this.steps.length + 1, workKey: 'build' }
    this.steps = [...this.steps.map(row => ({ ...row, status: 'replaced' as const })), { ...step, status: 'active' }]
    this.agreements = [...this.agreements, { ...step, agreedMs: ++this.ms, end: { kind: 'live', branch: 'main', ...place, check: this.name(choice, decision) } }]
  }
  /** Bind one changed answer once, and only while it is still the newest decision. */
  correct({ reference, request_id, command_id, choice }: ProvisionalChange) {
    const newest = request.read(this.owner, request_id)
    if (typeof newest === 'string' || newest.command?.command_id !== command_id) return 'stale'
    if (this.bound.has(reference)) return 'bound'
    this.bound.add(reference)
    this.promise(choice, reference)
    return 'corrected'
  }
  /** The newest decision of the person, or the option that stands until they answer. */
  wanted() {
    const newest = request.read(this.owner, 'layout')
    assert.ok(typeof newest === 'object')
    return newest.command?.choice ?? newest.provisionalOption
  }
  /** Complete only if each answer that `changes` shows has its version and the newest decision is what the active version promises. `changes` alone compares an answer only with its own question. */
  settled() { return this.changed().every(({ reference }) => this.bound.has(reference)) && this.wanted() === this.choice }
  list(complete = this.settled()): PromiseSet {
    return { ...ticket, version: 'list-' + this.steps.length, complete, steps: this.steps, agreements: this.agreements }
  }

  current() { return this.agreements.at(-1)! }
  check() { const { end } = this.current(); assert.ok(end.kind === 'live'); return end.check }
  release(build: string, changes: string[]) { this.serving = { target: place.target, build, changes, at: this.serving.at + 1 } }
  /** Somebody plays what the target serves now. The result keeps the name of the check that ran. */
  play(check = this.check(), passed = true): Use {
    return { ...place, check, passed, independent: true, receipt: `video of ${check} on ${this.serving.build}`, build: this.serving.build, at: this.serving.at }
  }
  /** What the owners say about the newest version now. `mine` has the changes of this correction. */
  facts(mine: string[], use: Use | null, more: Partial<Live> = {}): Live {
    return { kind: 'live', landing: { branch: 'main', landed: true, changes: mine }, serving: this.serving, exposure: { ...place, enabled: true, at: this.serving.at }, use, ...more }
  }
  judge(facts: Facts, step: OutcomeStep = this.current(), set = this.list()) {
    const { scope, ref, generation, outcome, version, workKey } = step
    return acceptance(ticket, set, [{ scope, ref, generation, outcome, version, workKey, observedMs: ++this.ms, facts }])
  }
  verdict(facts: Facts) { const { accepted, steps: [step] } = this.judge(facts); return [accepted, step && 'reason' in step ? step.reason : undefined] }
  earn(facts: Facts): Earned {
    const { accepted, steps: [step] } = this.judge(facts)
    assert.ok(accepted && step.met && step.earned)
    return step.earned
  }
}

/** A is live and proven before the answer. */
function delivered(name?: Name) {
  const game = new Game(name)
  game.release('b1', ['c1'])
  const use = game.play(), facts = game.facts(['c1'], use)
  return { game, use, facts, proof: game.earn(facts) }
}
/** The person answers B, and A again to the next question. If `rebuilt`, both corrections were built. If not, B was never built and A is still live. */
function restored(rebuilt: boolean, name?: Name) {
  const first = delivered(name), { game } = first
  game.answer(1, 'B')
  assert.deepEqual(game.changed().map(change => game.correct(change)), ['corrected'])
  if (rebuilt) game.release('b2', ['c1', 'c2'])
  const useB = game.play(), checkB = game.check()
  if (rebuilt) game.earn(game.facts(['c2'], useB))
  game.ask(2, 'B')
  game.answer(2, 'A')
  assert.deepEqual(game.changed().map(change => game.correct(change)), ['corrected'])
  if (rebuilt) game.release('b3', ['c1', 'c2', 'c3'])
  return { ...first, useB, checkB, mine: rebuilt ? ['c3'] : ['c1'] }
}

test('the same answer changes nothing, and the delivered proof still holds', () => {
  const { game, facts, proof } = delivered(), list = game.list()
  game.answer(1, 'A')
  assert.deepEqual(game.changed(), [])
  assert.deepEqual(game.list(), list)
  assert.deepEqual(checkEarned(proof, game.list(), [{ ...game.current(), observedMs: ++game.ms, facts }]), { state: 'holds' })
})

test('another answer ends the old promise once, and the first proof stays as it was', () => {
  const { game, facts, proof } = delivered(), kept = structuredClone(proof), old = game.current()
  game.answer(1, 'B')
  const [change] = game.changed()
  assert.equal(change.choice, 'B')
  // Nobody bound the answer yet. So the list is not complete, and the old build settles nothing.
  assert.deepEqual(game.judge(facts), { accepted: null, steps: [] })
  assert.deepEqual(checkEarned(proof, game.list(), [{ ...old, observedMs: ++game.ms, facts }]), { state: 'unknown' })
  // Control: a host that calls this list complete accepts A after the person chose B.
  assert.equal(game.judge(facts, old, game.list(true)).accepted, true)

  assert.deepEqual([game.correct(change), game.correct(change)], ['corrected', 'bound'])
  assert.deepEqual(game.steps.map(({ version, status }) => [version, status]), [[1, 'replaced'], [2, 'active']])
  assert.deepEqual(game.verdict(facts), [null, 'evidence does not match'])
  // Evidence that still names the first version says nothing about the second.
  const [second] = game.judge(facts, old).steps
  assert.deepEqual([second.version, 'reason' in second && second.reason], [2, 'no evidence'])
  game.release('b2', ['c1', 'c2'])
  const next = game.earn(game.facts(['c2'], game.play()))
  assert.deepEqual([next.version, next.at], [2, 2])
  // The first promise was kept and is no longer owed. It is not a regression.
  assert.deepEqual(checkEarned(proof, game.list(), []), { state: 'ended' })
  assert.deepEqual(proof, kept)
})

test('an answer to an older question cannot be bound after the next question', () => {
  const { game } = delivered()
  game.answer(1, 'B')
  const [late] = game.changed()
  game.ask(2, 'A')
  assert.deepEqual([game.changed(), game.correct(late)], [[], 'stale'])
  game.answer(2, 'B')
  const [change] = game.changed()
  assert.notEqual(change.reference, late.reference)
  assert.deepEqual([game.correct(late), game.correct(change)], ['stale', 'corrected'])
  assert.equal(game.steps.length, 2)
})

test('an answer that the next question hides keeps the list open while it differs from the active promise', () => {
  // B is the answer to both questions. The second one already offers B, so `changes` shows nothing.
  const lost = delivered()
  lost.game.answer(1, 'B')
  lost.game.ask(2, 'B')
  lost.game.answer(2, 'B')
  assert.deepEqual([lost.game.changed(), lost.game.judge(lost.facts)], [[], { accepted: null, steps: [] }])
  // B is bound and live. The next question offers A, and the person takes it.
  const back = delivered(), { game } = back
  game.answer(1, 'B')
  game.correct(game.changed()[0])
  game.release('b2', ['c1', 'c2'])
  const facts = game.facts(['c2'], game.play())
  game.earn(facts)
  game.ask(2, 'A')
  game.answer(2, 'A')
  assert.deepEqual([game.changed(), game.judge(facts)], [[], { accepted: null, steps: [] }])
  // B once more is the live choice, but a new decision. It waits for its own version too.
  game.ask(3, 'A')
  game.answer(3, 'B')
  assert.deepEqual([game.changed().length, game.judge(facts)], [1, { accepted: null, steps: [] }])
  // The limit: if the next question offers A again, nothing here remembers the lost B. A host must bind an answer before it asks again,
  // and the next question must offer the active choice. Otherwise the list stays open and `changes` never shows the answer that could close it.
  const again = delivered()
  again.game.answer(1, 'B')
  again.game.ask(2, 'A')
  assert.equal(again.game.judge(again.facts).accepted, true)
})

type World = ReturnType<typeof restored>
const mismatch = 'evidence does not match'
const offers: [name: string, facts: (world: World) => Live, want: [boolean | null, string?]][] = [
  ['the current check on the new build', ({ game, mine }) => game.facts(mine, game.play()), [true, undefined]],
  ['no result yet', ({ game, mine }) => game.facts(mine, null), [null, 'no evidence']],
  ['a check that failed', ({ game, mine }) => game.facts(mine, game.play(undefined, false)), [false, 'check failed']],
  ['the first result for A with the requested check copied onto it', ({ game, mine, use }) => game.facts(mine, { ...use, check: game.check() }), [null, mismatch]],
  ['the new build, played with the check of the decision before', ({ game, mine, checkB }) => game.facts(mine, game.play(checkB)), [null, mismatch]],
  ['the current check on the build before', ({ game, mine }) => game.facts(mine, { ...game.play(), build: 'b2' }), [null, mismatch]],
  ['the current check from before the last switch of the target', ({ game, mine }) => game.facts(mine, { ...game.play(), at: game.serving.at - 1 }), [null, mismatch]],
  ['a landing that nobody confirmed', ({ game, mine }) => game.facts(mine, game.play(), { landing: null }), [null, 'no evidence']],
  ['a correction that did not land', ({ game, mine }) => game.facts(mine, null, { landing: { branch: 'main', landed: false, changes: mine } }), [false, 'not landed']],
  ['a landing that the build does not have', ({ game }) => game.facts(['c4'], null), [false, 'not served']],
  ['a correction that is switched off', ({ game, mine }) => game.facts(mine, null, { exposure: { ...place, enabled: false, at: game.serving.at } }), [false, 'not switched on']],
  ['a build that nobody could read', ({ game, mine }) => game.facts(mine, game.play(), { serving: null }), [null, 'no evidence']],
  ['a switch that nobody could read', ({ game, mine }) => game.facts(mine, game.play(), { exposure: null }), [null, 'no evidence']],
  ['a check by the writer', ({ game, mine }) => game.facts(mine, { ...game.play(), independent: false }), [null, mismatch]],
  ['a result from another target', ({ game, mine }) => game.facts(mine, { ...game.play(), target: 'preview' }), [null, mismatch]],
  ['a result from other players', ({ game, mine }) => game.facts(mine, { ...game.play(), cohort: 'testers' }), [null, mismatch]],
]
test('after A, B and A again, only the current check on the current build settles the last A', async t => {
  for (const [name, facts, want] of offers) await t.test(name, () => {
    const world = restored(true)
    assert.deepEqual(world.game.verdict(facts(world)), want)
  })
})

test('the last A needs its own agreement, and evidence from after it', () => {
  const { game, mine, proof } = restored(true), list = game.list(), facts = game.facts(mine, game.play()), { agreedMs, end: _, ...step } = game.current()
  const reason = (set: PromiseSet, observedMs: number) => {
    const { accepted, steps: [last] } = acceptance(ticket, set, [{ ...step, observedMs, facts }])
    return [accepted, 'reason' in last ? last.reason : undefined]
  }
  assert.deepEqual(reason(list, agreedMs), [true, undefined])
  assert.deepEqual(reason(list, agreedMs - 1), [null, 'evidence before agreement'])
  assert.deepEqual(reason({ ...list, agreements: list.agreements.slice(0, -1) }, agreedMs), [null, 'no agreed end'])
  // The same choice came back. The first promise did not.
  assert.deepEqual(checkEarned(proof, list, []), { state: 'ended' })
})

test('all old records together are held by the name of the check that ran, or by the landing of this correction', () => {
  const { game, facts, use, mine } = restored(true), copied = { ...use, check: game.check() }
  assert.deepEqual(game.verdict(facts), [null, mismatch])
  // The limit: acceptance cannot see that a host copied the requested name onto an old result.
  assert.deepEqual(game.verdict({ ...facts, use: copied }), [true, undefined])
  // The landing of this correction still shows that the old build does not have it.
  const { landing } = game.facts(mine, null)
  assert.deepEqual(game.verdict({ ...facts, use: copied, landing }), [null, mismatch])
  assert.deepEqual(game.verdict({ ...facts, use: null, landing }), [false, 'not served'])
})

test('if the last A needs no new change, only the name of the check that ran holds the old result', () => {
  const { game, facts, use, useB, mine } = restored(false)
  // B was never built, so each other fact of the first delivery is still current.
  assert.deepEqual(game.facts(mine, use), facts)
  assert.deepEqual(game.verdict(facts), [null, mismatch])
  assert.deepEqual(game.verdict(game.facts(mine, { ...use, receipt: 'new video' })), [null, mismatch])
  assert.deepEqual(game.verdict(game.facts(mine, useB)), [null, mismatch])
  // The limit again, and here no landing catches it.
  assert.deepEqual(game.verdict(game.facts(mine, { ...use, check: game.check() })), [true, undefined])
  const again = game.earn(game.facts(mine, game.play()))
  assert.deepEqual([again.version, again.at], [3, 1])
})

test('control: a check that names only the choice lets the first A settle the last one', () => {
  const { game, facts } = restored(false, byChoice)
  assert.deepEqual(game.verdict(facts), [true, undefined])
})
