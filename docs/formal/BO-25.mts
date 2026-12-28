import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-25.md, integration/reviews/14-26.md, integration/methods.json (V1-25-B),
// integration/HOST-CAPACITY.md, #9948.
// Domain: one account with two names and a limit of 3 units, and one initiative with a limit of 2 (1 after a policy change). Run r1 counts in both, run r2 only in
// the account. Each asks for 1 or 2 units. One reset, one policy change, a pause at any time, one late correction and an overrun of one unit for r1, and every order of these actions.
// Quotes: two limits with 0 to 4 units or no reading, amounts 1 to 4, two units, known or unknown overage protection.
export const contract = {
  owner: 'BO-25',
  scope: 'Reserve before launch. Settle measured work or release a proven non-start once, even without a ticket.',
  assumptions: [
    'One store decides each change in one step. It knows every limit of a run and which names mean the same account.',
    'BO-01 names the original attempt and proves a stop or excludes any start, including a late send. Another attempt is another run here.',
    'At the writer, original grant means the same payer, unit, policy and enforcement reference. Current access includes permission to reconcile.',
    'BO-22 names the run of each measurement, and a correction replaces the earlier number.',
    'The execution route can enforce the reserved ceiling. An overrun is still possible and becomes visible.',
  ],
  invariants: [
    'A new reservation fits in every limit that applies, together with everything that is still open from before a reset.',
    'The books of each window are exactly the open reservations plus the settled costs. A repeat changes nothing, and only the same run with the same amount, unit, limits, ceiling and policy revision sees its receipt.',
    'Nothing starts during a pause or a dispute, or after the policy or the window of its reservation changed, also when the request arrives late.',
    'Units come back after a stop and complete measurement, or after proof of both no start and no charge. Replaying a release needs current permission.',
    'A correction changes the original window once. A cost above the reservation, a limit of today that a correction breaks, or a lower correction blocks every reservation and start until an owner decides.',
    'Money and subscription units never fill in for each other. An unknown amount is not zero and not free.',
  ],
  progress: 'From every reachable state, once authorized callers supply measured stops or final no-start and no-charge evidence, only measured cost stays. A dispute still needs an '
    + 'owner before new spend.',
  exclusions: [
    'A run that crosses a reset. Its whole cost stays in the first window, as the text says. Units it used after the reset are missing in the new window (tested below).',
    'Real enforcement by a provider and a real store with several hosts (live check).',
    'How an owner clears a blocked limit, and how shares are set (BO-29).',
  ],
  tickets: {
    'V1-25-A': 'quote: the smallest limit binds, each unit counts alone, and a quote changes nothing.',
    'V1-25-B': 'step reserve: all limits come from the policy, one key debits once, and a wrong unit, old policy or missing ceiling gets nothing.',
    'V1-25-C': 'step settle and correct: only the measured cost stays, once, in its first window.',
    'V1-25-D': 'Keep an uncertain launch reserved through reset. Release once on scoped no-start and no-charge evidence. Recheck access on replay.',
  },
} as const

// Quantities travel as decimal text. Anything else is refused, because 1e3, -1 or 01 can hide a different amount.
/** Reads a whole number of units from decimal text. */
export function units(text: string | undefined) {
  return text !== undefined && /^(0|[1-9]\d*)$/.test(text) ? BigInt(text) : null
}
export type Limit = { name: string, unit: string, left?: string }
/** Says whether the amount fits every limit, and which limits stop it. */
export function quote(request: { unit: string, amount: string, includedOnly?: boolean, overage?: 'blocked' | 'possible' }, limits: readonly Limit[], weaker?: 'first limit only'
  | 'money fills the gap' | 'unknown is enough' | 'assume no overage') {
  const amount = units(request.amount)
  if (!amount || !request.unit || !limits.length || limits.some(limit => !limit.name || !limit.unit) || new Set(limits.map(limit => limit.name)).size < limits.length) return { fits: false,
    because: ['invalid'] }
  // A plan that may continue on paid credits cannot promise included use only.
  if (request.includedOnly && request.overage !== 'blocked' && weaker !== 'assume no overage') return { fits: false, because: ['overage'] }
  const because = (weaker === 'first limit only' ? limits.slice(0, 1) : limits).filter(({ unit, left }) => {
    const rest = units(left)
    if (rest === null) return weaker !== 'unknown is enough'
    return (unit !== request.unit && weaker !== 'money fills the gap') || rest < amount
  }).map(limit => limit.name)
  return { fits: !because.length, because }
}

type Hold = { amount: number, window: 0 | 1, policy: 0 | 1 }
type Run = {
  hold: Hold | null
  // What the store knows. An open hold counts in full.
  book: 'none' | 'held' | 'launched' | 'released' | 'settled', charged: number, releaseRef?: Id
  // What really happens. The store learns it only from proof.
  world: 'nothing' | 'travelling' | 'running' | 'stopped' | 'vanished', used: number, corrected: number, starts: number
}
// taken: the account before and after the reset, and the initiative.
type Books = readonly [number, number, number]
export type State = { window: 0 | 1, policy: 0 | 1, taken: Books, blocked: boolean, paused: boolean, runs: readonly [Run, Run] }
type Id = 0 | 1
// Each odd field stands for a wrong value and for a missing one.
type Ask = { amount: number, name?: 'other name', oldPolicy?: true, unit?: 'other unit', listed?: 'one limit', key?: 'of the other run', noCeiling?: true, offline?: true }
type Proof = 'stop of this run' | 'stop of the other run' | 'looks idle'
type NonStart = {
  attempt: Id, receipt: Id, grant: 'original' | 'reissued', access: 'current' | 'revoked'
  dispatch: 'fenced' | 'not seen', charge: 'excluded' | 'unreported'
}
export type Action = { do: 'reserve', run: Id, ask: Ask } | { do: 'settle', run: Id, usageOf: Id, complete: boolean, proof: Proof }
  | { do: 'release', run: Id, evidence?: NonStart }
  | { do: 'launch' | 'arrive' | 'vanish' | 'measure again' | 'measure less' | 'correct' | 'recover', run: Id } | { do: 'stop', run: Id, used: number } | { do: 'reset' |
    'change policy' | 'pause' | 'resume' }
export type Weaker = 'skip the account' | 'skip the initiative' | 'trust the listed limits' | 'names are accounts' | 'a repeat debits again'
  | `a repeat may change the ${'amount' | 'unit' | 'policy' | 'limits' | 'ceiling'}` | 'old policy is fine'
  | 'any unit' | 'no ceiling needed' |
  'grant without the store' | 'a reset forgets open runs' | `${'launch' | 'arrive'} after ${'a policy change' | 'a reset'}` | `${'reserve' | 'launch' | 'arrive'} during a pause` |
    `${'launch' | 'arrive'} on a dispute` | 'an ended receipt is current' | 'the key alone is enough' | 'launch again' | 'settle without a stop'
    | 'stop of any run' | 'idle is stopped' | 'a correction ignores the initiative' | 'settle a partial measurement' | 'usage of any run' |
  'settle again' | 'release without proof' | 'replay after revocation' | 'missing charge is free' |
  'correct again' | 'correct in the new window' | 'hide an overrun' | 'a lower correction pays back'
const fresh: Run = { hold: null, book: 'none', charged: 0, world: 'nothing', used: 0, corrected: 0, starts: 0 }
/** The state before the first action. */
export const start: State = { window: 0, policy: 0, taken: [0, 0, 0], blocked: false, paused: false, runs: [fresh, fresh] }
const accountCap = 3, initiativeCap = (policy: number) => policy ? 1 : 2

/** One action. Undefined means that it cannot happen in this state. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string } | undefined {
  if (!('run' in a)) {
    if (a.do === 'pause' || a.do === 'resume') return s.paused === (a.do === 'pause') ? undefined : { answer: 'done', state: { ...s, paused: !s.paused } }
    const key = a.do === 'reset' ? 'window' : 'policy'
    return s[key] ? undefined : { answer: 'done', state: { ...s, [key]: 1 } }
  }
  const run = s.runs[a.run], { hold } = run
  // Adds units to the account window and, for r1, to the initiative.
  const add = (amount: number, window = hold?.window ?? s.window): Books => [s.taken[0] + (window ? 0 : amount), s.taken[1] + (window ? amount : 0), s.taken[2] + (a.run ? 0 : amount)]
  const to = (answer: string, change?: Partial<Run>, more?: Partial<State>) =>
    ({ answer, state: !change ? s : { ...s, ...more, runs: a.run ? [s.runs[0], { ...run, ...change }] as const : [{ ...run, ...change }, s.runs[1]] as const } })
  const old = (effect: 'launch' | 'arrive') => (hold!.policy !== s.policy && weaker !== `${effect} after a policy change`) || (hold!.window !== s.window && weaker !== `${effect} after a reset`)
  // A pause or a dispute can come after the reservation, so it is checked before each effect.
  const stopped = (effect: 'launch' | 'arrive') => s.paused && weaker !== `${effect} during a pause` ? 'paused' : s.blocked && weaker !== `${effect} on a dispute` ? 'blocked' : null
  switch (a.do) {
    case 'reserve': {
      const { amount } = a.ask
      if (!Number.isSafeInteger(amount) || amount < 1) return to('invalid')
      if (a.ask.offline && weaker !== 'grant without the store') return to('unavailable')
      if (a.ask.key) {
        // The key belongs to the other run once that run used it.
        const other = s.runs[a.run ? 0 : 1].hold
        return other ? to(weaker === 'the key alone is enough' ? 'receipt ' + other.amount : 'conflict') : undefined
      }
      if (hold && weaker !== 'a repeat debits again') {
        // Everything that the first request fixed must be the same. A true repeat still names the revision of that time.
        const changed = { amount: hold.amount !== amount, unit: !!a.ask.unit, policy: hold.policy !== s.policy - (a.ask.oldPolicy ? 1 : 0), limits: !a.run && !!a.ask.listed, ceiling: !!a.ask.noCeiling }
        if (Object.entries(changed).some(([name, wrong]) => wrong && weaker !== 'a repeat may change the ' + name)) return to('conflict')
        return to((['held', 'launched'].includes(run.book) || weaker === 'an ended receipt is current' ? 'receipt ' : 'ended ') + hold.amount)
      }
      if (a.ask.oldPolicy && weaker !== 'old policy is fine') return to('stale')
      if (a.ask.noCeiling && weaker !== 'no ceiling needed') return to('unenforceable')
      if (a.ask.unit && weaker !== 'any unit') return to('wrong unit')
      if (!a.run && a.ask.listed && weaker !== 'trust the listed limits') return to('incomplete')
      if (s.blocked) return to('blocked')
      if (s.paused && weaker !== 'reserve during a pause') return to('paused')
      // After a reset, what is still open from before keeps its place.
      const open = s.window && weaker !== 'a reset forgets open runs' ? s.runs.filter(other => ['held', 'launched'].includes(other.book)
        && !other.hold!.window).reduce((sum, other) => sum + other.hold!.amount, 0) : 0
      const account = s.taken[s.window] + open + amount <= accountCap || weaker === 'skip the account' || (weaker === 'names are accounts' && a.ask.name)
      const initiative = a.run === 1 || s.taken[2] + amount <= initiativeCap(s.policy) || weaker === 'skip the initiative' || (weaker === 'trust the listed limits' && a.ask.listed)
      if (!account || !initiative) return to('exhausted')
      return to('reserved ' + amount, { hold: { amount, window: s.window, policy: s.policy }, book: 'held' }, { taken: add(amount, s.window) })
    }
    case 'launch': {
      if (!hold || (run.book !== 'held' && !(weaker === 'launch again' && run.book === 'launched'))) return to('nothing to launch')
      if (old('launch')) return to('stale')
      const why = stopped('launch')
      return why ? to(why) : to('sent', { book: 'launched', world: 'travelling' })
    }
    case 'arrive':
      if (run.world !== 'travelling') return
      return old('arrive') || stopped('arrive') ? to('refused', { world: 'vanished' }) : to('started', { world: 'running', starts: run.starts + 1 })
    case 'vanish': return run.world === 'travelling' ? to('done', { world: 'vanished' }) : undefined
    // The run used this much in the end. One unit above the reservation is an overrun.
    case 'stop': return run.world === 'running' && a.used <= hold!.amount + 1 ? to('done', { world: 'stopped', used: a.used }) : undefined
    case 'measure again': return run.book === 'settled' && !run.corrected ? to('done', { corrected: 1 }) : undefined
    case 'measure less': return run.book === 'settled' && !run.corrected && run.used ? to('done', { corrected: -1 }) : undefined
    case 'release': {
      const proof = a.evidence
      const skipAccess = run.book === 'released' && weaker === 'replay after revocation'
      if (!proof || (proof.access !== 'current' && !skipAccess)) return to('uncertain')
      if (!hold || run.book === 'settled') return to('nothing to release')
      if (proof.attempt !== a.run || proof.grant !== 'original') return to('conflict')
      if (proof.dispatch !== 'fenced' || (proof.charge !== 'excluded' && weaker !== 'missing charge is free')) return to('uncertain')
      if (!['nothing', 'vanished'].includes(run.world) && weaker !== 'release without proof') return to('uncertain')
      const answer = 'released ' + hold.amount + ' (receipt ' + proof.receipt + ')'
      if (run.book === 'released') return to(run.releaseRef === proof.receipt ? answer : 'conflict')
      return to(answer, { book: 'released', releaseRef: proof.receipt }, { taken: add(-hold.amount) })
    }
    case 'settle': {
      if (run.book === 'settled' && weaker !== 'settle again') return to('settled before')
      if (!hold || !['launched', 'settled'].includes(run.book)) return to('nothing to settle')
      if (a.usageOf !== a.run && weaker !== 'usage of any run') return to('conflict')
      if (a.proof === 'stop of the other run' && weaker !== 'stop of any run') return to('conflict')
      const idle = a.proof === 'looks idle' && weaker === 'idle is stopped', world = a.proof === 'stop of the other run' ? s.runs[a.run ? 0 : 1].world : run.world
      if (!idle && (a.proof === 'looks idle' || world !== 'stopped') && weaker !== 'settle without a stop') return to('uncertain')
      if (!a.complete && weaker !== 'settle a partial measurement') return to('uncertain')
      const cost = a.complete ? s.runs[a.usageOf].used : 0
      return to('charged ' + cost + ' of ' + hold.amount, { book: 'settled', charged: cost }, { taken: add(cost - hold.amount), blocked: s.blocked
        || (cost > hold.amount && weaker !== 'hide an overrun') })
    }
    case 'correct': {
      if (run.book !== 'settled') return to('nothing to correct')
      const cost = run.used + run.corrected, difference = weaker === 'correct again' ? run.corrected : cost - run.charged
      if (!difference) return to('no change')
      if (difference < 0 && weaker !== 'a lower correction pays back') return to('needs an owner', {}, { blocked: true })
      // The units that came back may be in use already. Then the limit is over, and nobody spends more.
      const taken = add(difference, weaker === 'correct in the new window' ? s.window : hold!.window)
      const over = cost > hold!.amount || taken[0] > accountCap || taken[1] > accountCap
        // The initiative of today governs, also when it was wider at the reservation.
        || (!a.run && taken[2] > initiativeCap(s.policy) && weaker !== 'a correction ignores the initiative')
      return to('corrected', { charged: cost }, { taken, blocked: s.blocked
        || (over && weaker !== 'hide an overrun') })
    }
    case 'recover': return to(run.book === 'launched' ? 'uncertain' : run.book)
  }
}

// Written from the promises. It adds up what each run really holds or cost. It never calls step.
function broken(before: State, a: Action, after: State, answer: string) {
  const [r1, r2] = after.runs
  const share = (run: Run) => !run.hold || run.book === 'released' ? 0 : run.book === 'settled' ? run.charged : run.hold.amount
  const inWindow = (n: number) => after.runs.reduce((sum, run) => sum + (run.hold?.window === n ? share(run) : 0), 0)
  if (inWindow(0) !== after.taken[0] || inWindow(1) !== after.taken[1] || share(r1) !== after.taken[2]) return 'books are wrong'
  if (r1.starts > 1 || r2.starts > 1) return 'started twice'
  const dispute = after.runs.some(run => run.book === 'settled' && run.charged > run.hold!.amount) || inWindow(0) > 3 || inWindow(1) > 3 || answer === 'needs an owner'
    || (answer === 'corrected' && share(r1) > (after.policy ? 1 : 2))
  if ((dispute || before.blocked) && !after.blocked) return 'dispute not visible'
  for (const i of [0, 1] as const) {
    const was = before.runs[i], now = after.runs[i]
    if (was.hold && was.hold !== now.hold && JSON.stringify(was.hold) !== JSON.stringify(now.hold)) return 'reservation changed'
    if (!was.hold && now.hold && a.do === 'reserve') {
      if (a.ask.offline || a.ask.oldPolicy || a.ask.unit || a.ask.noCeiling || (!i && a.ask.listed)) return 'reserved on bad input'
      const stillOpen = after.runs.filter(run => run.hold?.window !== after.window && (run.book === 'held' || run.book === 'launched')).reduce((sum, run) => sum + run.hold!.amount, 0)
      if (inWindow(after.window) + stillOpen > 3) return 'account over its limit'
      if (!i && now.hold.amount > (after.policy ? 1 : 2)) return 'initiative over its limit'
      if (before.blocked) return 'reserved on a dispute'
      if (before.paused) return 'reserved during a pause'
    }
    if (answer.startsWith('receipt') && a.do === 'reserve' && a.run === i && was.hold?.amount !== a.ask.amount) return 'receipt for another request'
    if (answer.startsWith('receipt') && a.do === 'reserve' && (a.ask.key || a.ask.unit || a.ask.noCeiling || (!a.run && a.ask.listed))) return 'receipt for another request'
    if (answer.startsWith('receipt') && a.do === 'reserve' && a.run === i && was.hold!.policy + (a.ask.oldPolicy ? 1 : 0) !== before.policy) return 'receipt for another request'
    if (answer.startsWith('receipt') && a.do === 'reserve' && a.run === i && was.book !== 'held' && was.book !== 'launched') return 'ended reservation shown as open'
    const effect = now.starts > was.starts ? 'started' : was.book === 'held' && now.book === 'launched' ? 'sent' : ''
    if (effect && now.hold?.policy !== before.policy) return effect + ' under an old policy'
    if (effect && now.hold?.window !== before.window) return effect + ' in another window'
    if (effect && before.paused) return effect + ' during a pause'
    if (effect && before.blocked) return effect + ' on a dispute'
    if (a.do === 'release' && a.run === i && answer.startsWith('released')) {
      if (a.evidence?.access !== 'current') return 'receipt after revocation'
      if (a.evidence.charge !== 'excluded') return 'released on missing usage'
      if (now.releaseRef !== a.evidence.receipt || now.book !== 'released' || now.charged) return 'wrong disposition'
      if (was.book === 'released' && before !== after) return 'release changed history'
    }
    if (was.book === now.book && was.charged === now.charged) continue
    if (was.book === 'released' || (was.book === 'settled' && now.book !== 'settled')) return 'changed terminal disposition'
    if (now.book === 'released' && a.do !== 'release') return 'released without proof'
    if (now.book === 'released' && (was.world === 'travelling' || was.world === 'running' || was.world === 'stopped')) return 'released without proof'
    if (a.do === 'settle' && a.usageOf !== i) return 'settled on usage of another run'
    if (a.do === 'settle' && a.proof === 'stop of the other run') return 'settled on a stop of another run'
    if (a.do === 'settle' && a.proof === 'looks idle') return 'settled on a guess'
    if (now.book === 'settled' && was.world !== 'stopped') return 'settled without a stop'
    if (now.book === 'settled' && now.charged !== now.used + (a.do === 'correct' ? now.corrected : 0)) return 'wrong cost'
    if (now.book === 'settled' && now.charged < was.charged) return 'paid back on a dispute'
  }
}
const ids = [0, 1] as const
const release = (run: Id, changes: Partial<NonStart> = {}): Action => ({
  do: 'release', run, evidence: {
    attempt: run, receipt: run, grant: 'original', access: 'current', dispatch: 'fenced', charge: 'excluded', ...changes,
  },
})
const oddities: Omit<Ask, 'amount'>[] = [{}, { name: 'other name' }, { oldPolicy: true }, { unit: 'other unit' }, { listed: 'one limit' }, { noCeiling: true }, { offline: true },
  { key: 'of the other run' }]
const actions: Action[] = [{ do: 'reset' }, { do: 'change policy' }, { do: 'pause' }, { do: 'resume' }, ...ids.flatMap((run): Action[] => [
  ...[1, 2].flatMap(amount => oddities.map(odd => ({ do: 'reserve' as const, run, ask: { amount, ...odd } }))),
  ...(['launch', 'arrive', 'vanish', 'release', 'recover'] as const).map(name => ({ do: name, run })),
  release(run), release(run, { access: 'revoked' }), release(run, { charge: 'unreported' }),
  // Corrections and overruns only happen to r1.
  ...(run ? [] : ['measure again', 'measure less', 'correct'] as const).map(name => ({ do: name, run })), ...(run ? [1] : [0, 1, 2, 3]).map(used => ({ do: 'stop' as const, run, used })),
  ...ids.flatMap(usageOf => [true, false].map(complete => ({ do: 'settle' as const, run, usageOf, complete, proof: 'stop of this run' as const }))),
  ...ids.flatMap(usageOf => (['stop of the other run', 'looks idle'] as const).map(proof => ({ do: 'settle' as const, run, usageOf, complete: true, proof }))),
])]
function explore(weaker?: Weaker, stopAt?: string) {
  const queue = [start], seen = new Set([JSON.stringify(start)]), answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state, next.answer)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { reached: queue, states: seen.size, steps, answers, found: [...found] }
    if (fault || next.state === before) continue
    const key = JSON.stringify(next.state)
    if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { reached: queue, states: seen.size, steps, answers, found: [...found] }
}
// Two tests read the same exploration.
let done: ReturnType<typeof explore> | undefined
const all = () => done ??= explore()
function trace(path: Action[], weaker?: Weaker) {
  let state = start
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers }
}
const ask = (run: Id, amount: number, odd: Omit<Ask, 'amount'> = {}): Action => ({ do: 'reserve', run, ask: { amount, ...odd } })
const go = (name: 'launch' | 'arrive' | 'vanish' | 'measure again' | 'measure less' | 'correct' | 'release' | 'recover', run: Id = 0): Action => ({ do: name, run })
const stop = (used: number, run: Id = 0): Action => ({ do: 'stop', run, used })
const settle = (run: Id = 0, usageOf: Id = run, complete = true, proof: Proof = 'stop of this run'): Action => ({ do: 'settle', run, usageOf, complete, proof })

test('BO-25 allowed: a quote, an exact fill, one measured cost and units that come back', () => {
  const limits = [{ name: 'account', unit: 'turns', left: '8' }, { name: 'initiative', unit: 'turns', left: '3' }]
  assert.deepEqual([quote({ unit: 'turns', amount: '3' }, limits), quote({ unit: 'turns', amount: '4' }, limits)], [{ fits: true, because: [] }, { fits: false, because: ['initiative'] }])
  const { answers, state } = trace([ask(0, 2), ask(1, 1), go('launch'), go('arrive'), stop(1), settle(), go('measure again'), go('correct'), go('correct')])
  assert.deepEqual(answers.slice(-4), ['charged 1 of 2', 'done', 'corrected', 'no change'])
  assert.deepEqual([state.taken, state.blocked], [[3, 0, 2], false])
})

test('BO-25 refused: the last unit twice, a hidden weekly limit, an old policy, a changed amount and an unknown reading', () => {
  assert.deepEqual(trace([ask(0, 2), ask(1, 2), ask(1, 2, { name: 'other name' }), ask(0, 1)]).answers, ['reserved 2', 'exhausted', 'exhausted', 'conflict'])
  for (const [odd, answer] of [[{ listed: 'one limit' }, 'incomplete'], [{ oldPolicy: true }, 'stale'], [{ noCeiling: true }, 'unenforceable'], [{ unit: 'other unit' }, 'wrong unit'],
    [{ offline: true }, 'unavailable']] as const) {
    const { answers, state } = trace([ask(0, 1, odd)])
    assert.deepEqual([answers, state], [[answer], start])
  }
  assert.deepEqual(trace([settle(), ask(0, 1), settle()]).answers, ['nothing to settle', 'reserved 1', 'nothing to settle'])
  for (const amount of [0, -1, 0.5, NaN]) assert.equal(trace([ask(0, amount)]).answers[0], 'invalid')
  const week = { name: 'week', unit: 'turns' }
  assert.deepEqual([quote({ unit: 'turns', amount: '1' }, [week]).fits, quote({ unit: 'turns', amount: '1' }, []).fits, quote({ unit: 'turns', amount: '01' }, [{ ...week, left: '9' }]).fits],
    [false, false, false])
  assert.deepEqual(quote({ unit: 'turns', amount: '3' }, [{ name: 'initiative', unit: 'turns', left: '2' }, { name: 'cash', unit: 'usd', left: '50' }]).because, ['initiative', 'cash'])
  assert.deepEqual(quote({ unit: 'turns', amount: '1', includedOnly: true }, [{ ...week, left: '9' }]).because, ['overage'])
  // Two missing names are not the same name.
  for (const [unit, limit] of [['', { ...week, unit: '' }], ['turns', { ...week, unit: '' }], ['turns', { ...week, name: '' }], ['', week]] as const)
    assert.deepEqual(quote({ unit, amount: '1' }, [{ ...limit, left: '9' }]).because, ['invalid'])
})

test('BO-25 recovery: a lost launch stays reserved after a reset until proof arrives', () => {
  const lost = [ask(0, 2), go('launch'), { do: 'reset' } as Action, go('recover'), go('release'), go('launch'), ask(0, 2), ask(1, 2)]
  assert.deepEqual(trace(lost).answers.slice(3), ['uncertain', 'uncertain', 'nothing to launch', 'receipt 2', 'exhausted'])
  const { answers, state } = trace([...lost, go('arrive'), go('recover', 1), release(0), release(0), ask(1, 2)])
  assert.deepEqual(answers.slice(-5), ['refused', 'none', 'released 2 (receipt 0)', 'released 2 (receipt 0)', 'reserved 2'])
  assert.deepEqual([state.taken, state.runs[0].starts], [[0, 2, 0], 0])
  // An ended reservation is history. Its key opens nothing again, and it answers nobody else.
  const ended = trace([ask(0, 2), go('launch'), go('vanish'), release(0), ask(0, 2), ask(1, 2, { key: 'of the other run' }), ask(1, 2)])
  assert.deepEqual(ended.answers.slice(-4), ['released 2 (receipt 0)', 'ended 2', 'conflict', 'reserved 2'])
  // A pause between the request and its arrival prevents the start. A resumed run needs its own reservation.
  assert.deepEqual(trace([ask(0, 2), { do: 'pause' }, go('launch'), { do: 'resume' }, go('launch'), { do: 'pause' }, go('arrive')]).answers, ['reserved 2', 'done', 'paused', 'done', 'sent',
    'done', 'refused'])
  // r1 gave one unit back and r2 took it. Then the correction asks for it again.
  const late: Action[] = [ask(0, 2), go('launch'), go('arrive'), stop(1), settle(), ask(1, 2), go('measure again'), go('correct'), go('launch', 1)]
  assert.deepEqual([trace(late).answers.slice(-2), trace(late).state.taken[0]], [['corrected', 'blocked'], 4])
  // The same key asks for another unit. That is another request.
  const swap = [ask(0, 1), ask(0, 1, { unit: 'other unit' }), ask(0, 1, { name: 'other name' })]
  assert.deepEqual([trace(swap).answers.slice(1), trace(swap, 'a repeat may change the unit').answers[1]], [['conflict', 'receipt 1'], 'receipt 1'])
  // The initiative gets one unit instead of two, and then the correction asks for two. The other run has no part in it, and it waits too.
  const tighter: Action[] = [ask(0, 2), go('launch'), go('arrive'), stop(1), settle(), { do: 'change policy' }, go('measure again'), go('correct'), ask(1, 1)]
  assert.deepEqual([trace(tighter).answers.slice(-2), trace(tighter, 'a correction ignores the initiative').answers.at(-1)], [['corrected', 'blocked'], 'reserved 1'])
  // Both runs stopped. A stop receipt of one and the usage of the other never belong together, and the hold stays.
  const pair = [ask(0, 1), ask(1, 1), ...([0, 1] as const).flatMap(run => [go('launch', run), go('arrive', run), stop(1, run)])]
  const mixed = trace([...pair, settle(0, 1), settle(0, 0, true, 'stop of the other run'), settle(0, 0, true, 'looks idle'), settle(0, 0, false)])
  assert.deepEqual([mixed.answers.slice(-4), mixed.state.runs[0].book, mixed.state.taken], [['conflict', 'conflict', 'uncertain', 'uncertain'], 'launched', [2, 0, 1]])
  // An owner must look at a cost above the reservation before anybody spends more.
  assert.deepEqual(trace([ask(0, 1), go('launch'), go('arrive'), stop(2), settle(), ask(1, 1)]).answers.slice(-2), ['charged 2 of 1', 'blocked'])
})

test('BO-25 non-start: no readings, a stale admission and an empty lookup all keep the hold', () => {
  const neverSent: Action[] = [ask(0, 2), { do: 'reset' }, { do: 'change policy' }]
  const lost: Action[] = [ask(0, 2), go('launch'), go('vanish'), { do: 'reset' }]
  for (const path of [neverSent, lost]) {
    const before = trace(path).state
    assert.deepEqual(before.taken, [2, 0, 2])
    assert.equal(step(before, go('launch'))?.state, before)
    assert.deepEqual(step(before, go('release')), { state: before, answer: 'uncertain' })
    for (const missing of [release(0, { dispatch: 'not seen' }), release(0, { charge: 'unreported' }), release(0, { access: 'revoked' })])
      assert.deepEqual(step(before, missing), { state: before, answer: 'uncertain' })
    for (const wrong of [release(0, { attempt: 1 }), release(0, { grant: 'reissued' })])
      assert.deepEqual(step(before, wrong), { state: before, answer: 'conflict' })
    assert.equal(step(before, ask(1, 2))?.answer, 'exhausted')
    const released = step(before, release(0))!.state
    assert.deepEqual([released.taken, released.runs[0].hold], [[0, 0, 0], { amount: 2, window: 0, policy: 0 }])
    assert.deepEqual(step(released, release(0, { grant: 'reissued' })), { state: released, answer: 'conflict' })
  }
})

test('BO-25 non-start: only the original receipt survives reset, lost reply and reuse of the units', () => {
  const lost: Action[] = [ask(0, 2), go('launch'), release(0), go('vanish'), { do: 'reset' }, release(0), ask(1, 2)]
  const { answers, state } = trace(lost)
  assert.deepEqual([state.taken, state.runs[0].charged, state.runs[0].starts], [[0, 2, 0], 0, 0])
  assert.deepEqual(step(state, release(0, { access: 'revoked' })), { state, answer: 'uncertain' })
  assert.deepEqual(answers.slice(2), ['uncertain', 'done', 'done', 'released 2 (receipt 0)', 'reserved 2'])
  assert.deepEqual(step(state, release(0, { charge: 'unreported' })), { state, answer: 'uncertain' })
  assert.deepEqual(step(state, release(0, { receipt: 1 })), { state, answer: 'conflict' })
  assert.deepEqual(step(state, release(0)), { state, answer: 'released 2 (receipt 0)' })
  assert.equal(step(state, go('arrive')), undefined)
  assert.deepEqual(step(state, go('launch')), { state, answer: 'nothing to launch' })
  assert.deepEqual(step(state, settle()), { state, answer: 'nothing to settle' })
  const measured = trace([ask(0, 2), go('launch'), go('arrive'), stop(0), release(0), settle(), release(0)])
  assert.deepEqual(measured.answers.slice(-3), ['uncertain', 'charged 0 of 2', 'nothing to release'])
})

test('BO-25 bounded: every reachable state of two runs, one reset and one policy change', () => {
  const { states, steps, answers, found } = all()
  assert.deepEqual(found, [])
  assert.deepEqual([states, steps], [25_822, 1_632_618])
  for (const outcome of ['reserve reserved 2', 'reserve receipt 1', 'reserve conflict', 'reserve exhausted', 'reserve blocked', 'reserve incomplete', 'launch sent', 'launch stale',
    'arrive started', 'arrive refused', 'release uncertain',
    'release released 2 (receipt 0)', 'settle charged 0 of 2', 'settle charged 3 of 2', 'settle uncertain', 'settle conflict', 'settle settled before', 'correct corrected', 'correct no change',
      'correct needs an owner', 'recover uncertain'])
    assert.ok(answers.has(outcome), outcome)
})

function quotes(weaker?: Parameters<typeof quote>[2]) {
  const limits = [undefined, 0, 1, 2, 3, 4].flatMap(left => ['turns', 'usd'].map(unit => ({ unit, ...(left !== undefined && { left: String(left) }) })))
  let count = 0, fitting = 0, harm = 0
  for (const a of limits) for (const b of limits) for (const amount of [1, 2, 3, 4]) for (const overage of ['blocked', 'possible', undefined] as const) for (const includedOnly of [true, false]) {
    count++
    const { fits } = quote({ unit: 'turns', amount: String(amount), includedOnly, ...(overage && { overage }) }, [{ name: 'a', ...a }, { name: 'b', ...b }], weaker)
    // Pay from both purses with the right coins. Nobody may end below zero or pay extra.
    const after = [a, b].map(purse => purse.unit === 'turns' && purse.left ? Number(purse.left) - amount : NaN)
    if (fits) fitting++
    if (fits && !(Math.min(...after) >= 0 && !(includedOnly && overage !== 'blocked'))) harm++
    if (!weaker) assert.equal(fits, Math.min(...after) >= 0 && !(includedOnly && overage !== 'blocked'))
  }
  return [count, fitting, harm]
}
test('BO-25 bounded: every quote against two limits', () => {
  assert.deepEqual(quotes(), [3_456, 120, 0])
  for (const weaker of ['first limit only', 'money fills the gap', 'unknown is enough', 'assume no overage'] as const) assert.ok(quotes(weaker)[2], weaker)
})

test('BO-25 bounded: after every run ended and was measured, only the measured cost stays', () => {
  let count = 0
  for (const from of all().reached) {
    let state = from
    const act = (action: Action) => { state = step(state, action)?.state ?? state }
    for (const run of ids) for (const action of [go('vanish', run), stop(1, run), settle(run), release(run)]) act(action)
    count++
    assert.ok(state.runs.every(run => ['none', 'released', 'settled'].includes(run.book)))
    assert.equal(state.taken[0] + state.taken[1], state.runs[0].charged + state.runs[1].charged)
    assert.equal(state.taken[2], state.runs[0].charged)
  }
  assert.equal(count, 25_822)
})

test('BO-25 negative control: each weaker store breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'skip the account': 'account over its limit', 'skip the initiative': 'initiative over its limit', 'trust the listed limits': 'reserved on bad input',
      'names are accounts': 'account over its limit',
    'a repeat debits again': 'books are wrong', ...Object.fromEntries((['amount', 'unit', 'policy', 'limits', 'ceiling'] as const).map(name => ['a repeat may change the ' + name,
    'receipt for another request'])) as
      Record<`a repeat may change the ${'amount' | 'unit' | 'policy' | 'limits' | 'ceiling'}`, string>, 'old policy is fine': 'reserved on bad input', 'any unit': 'reserved on bad input',
      'no ceiling needed': 'reserved on bad input',
    'grant without the store': 'reserved on bad input', 'a reset forgets open runs': 'account over its limit', 'launch after a policy change': 'sent under an old policy',
      'launch after a reset': 'sent in another window',
    'arrive after a policy change': 'started under an old policy', 'arrive after a reset': 'started in another window', 'launch again': 'started twice',
      'settle without a stop': 'settled without a stop',
    'settle a partial measurement': 'wrong cost', 'usage of any run': 'settled on usage of another run', 'stop of any run': 'settled on a stop of another run', 'idle is stopped': 'settled on a guess',
      'a correction ignores the initiative': 'dispute not visible', 'settle again': 'books are wrong', 'release without proof': 'released without proof',
      'replay after revocation': 'receipt after revocation', 'missing charge is free': 'released on missing usage',
      'correct again': 'books are wrong',
    'correct in the new window': 'books are wrong', 'hide an overrun': 'dispute not visible', 'reserve during a pause': 'reserved during a pause',
      'launch during a pause': 'sent during a pause', 'arrive during a pause': 'started during a pause', 'launch on a dispute': 'sent on a dispute',
      'arrive on a dispute': 'started on a dispute', 'an ended receipt is current': 'ended reservation shown as open', 'the key alone is enough': 'receipt for another request',
      'a lower correction pays back': 'paid back on a dispute',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.includes(fault), weaker)
  // The list hides the weekly limit of the initiative. After the policy change it has one unit, and the run takes two.
  const hidden = [{ do: 'change policy' } as Action, ask(0, 2, { listed: 'one limit' })]
  assert.deepEqual([trace(hidden).state.taken, trace(hidden, 'trust the listed limits').state.taken], [[0, 0, 0], [2, 0, 2]])
  // The limit of the text: r1 uses two units after the reset, but the new window shows room for three more.
  const crossing = trace([ask(0, 2), go('launch'), go('arrive'), { do: 'reset' }, stop(2), settle(), ask(1, 2)])
  assert.deepEqual([crossing.answers.at(-1), crossing.state.taken], ['reserved 2', [2, 2, 2]])
})
