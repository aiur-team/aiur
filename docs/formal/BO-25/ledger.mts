type Hold = { amount: number, window: 0 | 1, policy: 0 | 1 }
export type Run = {
  hold: Hold | null
  // What the store knows. An open hold counts in full.
  book: 'none' | 'held' | 'launched' | 'released' | 'settled', charged: number, releaseRef?: Id
  // What really happens. The store learns it only from proof.
  world: 'nothing' | 'travelling' | 'running' | 'stopped' | 'vanished', used: number, corrected: number, starts: number
}
// taken: the account before and after the reset, and the initiative.
type Books = readonly [number, number, number]
export type State = { window: 0 | 1, policy: 0 | 1, taken: Books, blocked: boolean, paused: boolean, runs: readonly [Run, Run] }
export type Id = 0 | 1
// Each odd field stands for a wrong value and for a missing one.
export type Ask = { amount: number, name?: 'other name', oldPolicy?: true, unit?: 'other unit', listed?: 'one limit', key?: 'of the other run', noCeiling?: true, offline?: true }
export type Proof = 'stop of this run' | 'stop of the other run' | 'looks idle'
export type NonStart = {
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
  'correct again' | 'correct in the new window' | 'trust a replaced window' | 'hide an overrun' | 'a lower correction pays back'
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
        // Nobody knows what was still free in a window that is gone.
        || (hold!.window !== s.window && weaker !== 'trust a replaced window')
      return to('corrected', { charged: cost }, { taken, blocked: s.blocked
        || (over && weaker !== 'hide an overrun') })
    }
    case 'recover': return to(run.book === 'launched' ? 'uncertain' : run.book)
  }
}
