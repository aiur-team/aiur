import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-28.md, integration/HOST-CAPACITY.md, integration/reviews/27-39.md,
// integration/methods.json (V1-28-C), and BO-13.mts for the count of a process tree.
// Domain: one machine with 4 GiB, 1 GiB protected, and one or two worker slots. Sessions s1 and s2 of two projects that use two names for the machine, and one build
// inside each. Each needs 1 GiB. A changed request asks for 2. A sample finds each worker at its whole amount or at half of it. One reboot, an approval that ends and returns, one deadline, a helper that outlives its parent, samples that
// are missing, old or from another boot, counts that work or cannot be read, and every order of these actions. Two slots leave out what oneSlotOnly names. Headroom: two readers
// with 0 to 4 units, no limit or no reading. Disk release: two releases on one boot, two known budgets,
// unknown storage or no disk work, and a sample taken before, during or after the final writes.
export const contract = {
  owner: 'BO-28',
  scope: 'Decide whether one more worker or one heavier step fits on this machine now, and keep its place until the whole process tree is gone.',
  assumptions: [
    'One local store makes each decision in one step, and every launcher on the machine asks it.',
    'The machine knows that two names mean the same budget. BO-13 seals and counts the tree of exactly one grant.',
    'A sample says how much each grant used at that moment. What it does not say counts as not used yet.',
    'The host certifies distinct disk budgets only when they cannot share space. Names last one boot. Unknown scopes may overlap every budget.',
    'The same monotonic clock dates the start of a disk sample and the observation after a tree is sealed and empty.',
    'A worker stays inside its reserved amount (BO-13 enforces it). Other programs stay inside the protected part.',
  ],
  invariants: [
    'Open grants and living process trees together never exceed the worker slots or the memory that is left for workers.',
    'What a worker reserved and did not use yet stays promised, also when the sample already shows the worker.',
    'Only a proven independent budget can exclude an open disk promise. Other resources and worker slots stay shared.',
    'A disk sample must start strictly after each possibly overlapping disk release on this boot. Files can outlive their writer.',
    'Only a recent sample of the same boot can support a new grant. A missing required reading is unknown. It is not zero use and not unlimited.',
    'One dispatch gets one grant. A repeat returns it, and a changed request is a conflict.',
    'A step needs the living grant of its own session. It takes memory but no second worker slot.',
    'Nothing starts after a reboot, a count that said empty or the deadline, or while the approval is missing. Nothing starts twice.',
    'A grant ends once: by a count that found its own tree empty while it was the open grant of this boot, or by the new boot after a restart. It frees no other grant.',
  ],
  progress: 'While the approval and the deadline allow it: after every tree ends, is counted and released, and a new sample arrives, a dispatch that was never used is admitted. '
    + 'This holds for every reachable state.',
  exclusions: [
    'Which waiting job goes first, and fairness between projects (BO-30). This owner wakes nobody by itself here.',
    'Real readings on each operating system, hidden parent limits and real helper processes (live check for each system).',
    'A program outside Aiur that takes memory between the sample and the start. Only the protected part covers it.',
    'Provider allowance and money (BO-25).',
  ],
  tickets: {
    'V1-28-A': 'fit: the tightest resource binds, unseen promises count once, and zero slots are full.',
    'V1-28-B': 'tightest: host and parent limits together, a missing reading is unknown, and only an explicit value means no limit.',
    'V1-28-C': 'step admit, launch, count and release: one place for each dispatch, also with two names for the machine and with a build inside a session.',
    'V1-28-D': 'step count, release, settle and recover: an unread tree keeps the place. A saved count releases once after restart. Otherwise settle closes the old grant. Disk reuse needs a later reading.',
  },
} as const

export type Reading = number | 'no limit' | undefined
export type WeakerFit = 'only the host' | 'only the parent' | 'missing means no limit' | 'forget unseen promises' | 'use the protected part' | 'the average resource'
  | 'zero slots mean no limit'
/** The smallest reading of the machine, its container and each parent above it. */
export function tightest(readings: readonly Reading[], weaker?: WeakerFit): number | 'no limit' | 'unknown' {
  const used = weaker === 'only the host' ? readings.slice(0, 1) : weaker === 'only the parent' ? readings.slice(-1) : readings
  if (!used.length || (used.some(reading => reading === undefined || (reading !== 'no limit' && !(reading >= 0))) && weaker !== 'missing means no limit')) return 'unknown'
  const numbers = used.filter(reading => typeof reading === 'number')
  return numbers.length ? Math.min(...numbers) : 'no limit'
}
export type Need = { resource: string, amount: number, readings: readonly Reading[], unseen: number, protected: number }
/** How many equal requests fit, or what holds them back. */
export function fit(slotsLeft: Reading, needs: readonly Need[], weaker?: WeakerFit): { fits: number | 'no limit' } | { hold: 'unknown' | 'pressure' | 'full' | 'invalid', resource: string } {
  if (slotsLeft === undefined || (slotsLeft !== 'no limit' && !(slotsLeft >= 0))) return { hold: 'unknown', resource: 'slots' }
  if (slotsLeft !== 'no limit' && slotsLeft < 1 && weaker !== 'zero slots mean no limit') return { hold: 'full', resource: 'slots' }
  let workers = slotsLeft === 'no limit' || slotsLeft < 1 ? Infinity : slotsLeft
  if (!needs.length) return { hold: 'invalid', resource: 'none' }
  for (const need of needs) {
    if (!(need.amount > 0) || !(need.unseen >= 0) || !(need.protected >= 0)) return { hold: 'invalid', resource: need.resource }
    const free = tightest(need.readings, weaker)
    if (free === 'unknown') return { hold: 'unknown', resource: need.resource }
    if (free === 'no limit') continue
    const left = free - (weaker === 'forget unseen promises' ? 0 : need.unseen) - (weaker === 'use the protected part' ? 0 : need.protected)
    const count = Math.floor(left / need.amount)
    if (count < 1 && weaker !== 'the average resource') return { hold: 'pressure', resource: need.resource }
    workers = Math.min(workers, Math.max(count, 1))
  }
  return { fits: workers === Infinity ? 'no limit' : workers }
}

// s1 and s2 are sessions. b1 runs inside s1 and b2 inside s2.
export type Id = number
// Memory in halves of a GiB.
const need = 2, kept = 2
export type Host = { parents: readonly (Id | null)[], usable: number }
const small: Host = { parents: [null, null, 0, 1], usable: 6 }
type Job = {
  grant: 'none' | 'open' | 'released', count: number, boot: 0 | 1
  tree: 'none' | 'running' | 'helper only' | 'gone', starts: number
  // A saved count that found the sealed tree empty.
  proof: boolean
}
export type State = {
  boot: 0 | 1, over: null | 'approval' | 'deadline', jobs: readonly Job[]
  // Which trees used memory when the sample was taken, and whether they used half or all of their amount.
  sample: null | { saw: readonly Id[], half: boolean, boot: 0 | 1, old: boolean }
}
type Odd = 'other name' | 'more memory' | 'old boot' | 'wrong parent' | 'store is busy'
export type Action = { do: 'admit', job: Id, odd?: Odd } | { do: 'count', job: Id, readable: boolean } | { do: 'release' | 'settle' | 'launch' | 'parent exits' | 'tree ends' | 'recover', job: Id }
  | { do: 'sample' | 'sample at half use' | 'sample gets old' | 'sample is lost' | 'reboot' | 'approval ends' | 'approval returns' | 'deadline passes' }
export type Weaker = 'names are machines' | 'an old sample counts' | 'a sample of another boot counts' | 'no sample needed' | 'forget what the sample did not see'
  | 'a seen worker does not grow' | 'a repeat grants again'
  | 'a changed request is a repeat' | 'a repeat may name another parent' |
  'a step needs no parent' | 'a step fits any parent' | 'a step counts as a worker' | `${'admit' | 'launch'} after the ${'approval' | 'deadline'}` | 'launch after a reboot' | 'launch again'
    | 'the parent is enough' | 'unread means empty' | 'count any grant' | 'start after the count' | 'release without a count' | 'settle in the same boot' | 'a restart frees at once' |
  'release the whole project' | 'grant while busy' | 'grant for an old boot'
const nobody: Job = { grant: 'none', count: 0, boot: 0, tree: 'none', starts: 0, proof: false }
/** The state before the first action. */
export const start: State = { boot: 0, over: null, jobs: [nobody, nobody, nobody, nobody], sample: null }
const alive = (job: Job) => job.tree === 'running' || job.tree === 'helper only'

/** One action. Undefined means that it cannot happen in this state. */
export function step(s: State, a: Action, slots: number, weaker?: Weaker, host = small): { state: State, answer: string } | undefined {
  const all = (change: Partial<State>) => ({ answer: 'done', state: { ...s, ...change } })
  const parentOf = host.parents
  if (!('job' in a)) {
    switch (a.do) {
      case 'sample': case 'sample at half use': {
        const saw = s.jobs.flatMap((job, i) => alive(job) ? [i] : [])
        return a.do === 'sample' || saw.length ? all({ sample: { saw, half: a.do !== 'sample', boot: s.boot, old: false } }) : undefined
      }
      case 'sample gets old': return s.sample && !s.sample.old ? all({ sample: { ...s.sample, old: true } }) : undefined
      case 'sample is lost': return s.sample ? all({ sample: null }) : undefined
      // A reboot ends every process.
      case 'reboot': return s.boot ? undefined : all({ boot: 1, jobs: s.jobs.map(job => alive(job) ? { ...job, tree: 'gone' as const } : job) })
      case 'approval ends': return s.over ? undefined : all({ over: 'approval' })
      case 'approval returns': return s.over === 'approval' ? all({ over: null }) : undefined
      case 'deadline passes': return s.over === 'deadline' ? undefined : all({ over: 'deadline' })
    }
  }
  const job = s.jobs[a.job], parent = parentOf[a.job]
  const to = (answer: string, change?: Partial<Job>, also: readonly number[] = []) => ({ answer, state: change ? { ...s,
    jobs: s.jobs.map((old, i) => i === a.job || also.includes(i) ? { ...old, ...change } : old) } : s })
  // A grant of the earlier boot keeps its place until somebody closes it.
  const open = (one: Job) => one.grant === 'open' && (one.boot === s.boot || weaker !== 'a restart frees at once')
  const over = (effect: 'admit' | 'launch') => s.over && weaker !== `${effect} after the ${s.over}`
  switch (a.do) {
    case 'admit': {
      if (a.odd === 'store is busy' && weaker !== 'grant while busy') return to('busy')
      if (job.grant !== 'none') {
        if (weaker === 'a repeat grants again' && job.count < 2) return to('granted', { count: job.count + 1 })
        if (a.odd === 'more memory' && weaker !== 'a changed request is a repeat') return to('conflict')
        // A repeat keeps every rule about who asks, also the session that it names.
        if (a.odd === 'wrong parent' && weaker !== 'a repeat may name another parent') return to('conflict')
        if (a.odd === 'old boot' || job.boot !== s.boot) return to('old boot')
        return to(job.grant === 'open' ? 'same grant' : 'ended before')
      }
      if (over('admit')) return to('not allowed')
      if (a.odd === 'old boot' && weaker !== 'grant for an old boot') return to('old boot')
      if (parent !== null) {
        const asked = a.odd === 'wrong parent' ? 1 - parent : parent
        if (asked !== parent && weaker !== 'a step fits any parent') return to('conflict')
        const session = s.jobs[asked]
        if ((session.grant !== 'open' || session.boot !== s.boot || session.tree !== 'running') && weaker !== 'a step needs no parent') return to('no parent')
      } else if (a.odd === 'wrong parent') return to('conflict')
      const { sample } = s
      const good = sample && (!sample.old || weaker === 'an old sample counts') && (sample.boot === s.boot || weaker === 'a sample of another boot counts')
      if (!good && weaker !== 'no sample needed') return to('unknown')
      const known = (i: number) => weaker !== 'names are machines' || i % 2 === a.job % 2
      const used = (i: number) => sample?.saw.includes(i as Id) ? sample.half ? need / 2 : need : 0
      // Each open grant may still grow from its measured use to its whole amount.
      const grows = (i: number) => used(i) ? weaker === 'a seen worker does not grow' ? 0 : need - used(i) : weaker === 'forget what the sample did not see' ? 0 : need
      const promised = s.jobs.reduce((sum, other, i) => known(i) && open(other) ? sum + grows(i) : sum, 0)
      const workers = s.jobs.filter((other, i) => known(i) && open(other) && (parentOf[i] === null || weaker === 'a step counts as a worker')).length
      const seen = sample ? sample.saw.filter(known).reduce<number>((sum, i) => sum + used(i), 0) : 0
      const result = fit(parent === null || weaker === 'a step counts as a worker' ? slots - workers : 'no limit',
        [{ resource: 'memory', amount: a.odd === 'more memory' ? 2 * need : need, readings: [host.usable + kept - seen, 'no limit'], unseen: promised, protected: kept }])
      if ('hold' in result) return to(result.hold)
      // Only the usual amount is granted in this domain, so that the state stays small.
      return a.odd === 'more memory' ? to('would fit') : to('granted', { grant: 'open', count: 1, boot: a.odd === 'old boot' ? 0 : s.boot })
    }
    // The start as it arrives on the machine. Everything is checked again here.
    case 'launch': {
      if (job.grant !== 'open' || (job.tree !== 'none' && !(weaker === 'launch again' && job.starts < 2))) return to('nothing to launch')
      if (job.boot !== s.boot && weaker !== 'launch after a reboot') return to('old boot')
      if (over('launch')) return to('not allowed')
      if (job.proof && weaker !== 'start after the count') return to('sealed')
      // The session of a step can end while the step waits.
      if (parent !== null && s.jobs[parent].tree !== 'running' && weaker !== 'a step needs no parent') return to('no parent')
      return to('started', { tree: 'running', starts: job.starts + 1 })
    }
    case 'parent exits': return job.tree === 'running' ? to('done', { tree: 'helper only' }) : undefined
    // A step belongs to the tree of its session, so the session ends last.
    case 'tree ends': return alive(job) && !s.jobs.some((other, i) => parentOf[i] === a.job && alive(other)) ? to('done', { tree: 'gone' }) : undefined
    // Seal and count, as BO-13 does it. Only an open grant of this boot can be counted.
    case 'count': {
      if ((job.grant !== 'open' || job.boot !== s.boot) && weaker !== 'count any grant') return to('stale')
      if (!a.readable) return weaker === 'unread means empty' ? to('empty', { proof: true }) : to('unknown')
      const empty = !alive(job) || (job.tree === 'helper only' && weaker === 'the parent is enough')
      return empty ? to('empty', { proof: true }) : to('still alive')
    }
    // The count may be older than a restart. The grant is open only once, so it releases once.
    case 'release':
      if (job.grant !== 'open') return to('no change')
      if (!job.proof && weaker !== 'release without a count') return to('no proof')
      return to('released', { grant: 'released' }, weaker === 'release the whole project' ? [(a.job + 2) % 4] : [])
    // Without a saved count nobody can count the old boot any more. The new boot itself proves that its processes are gone.
    case 'settle':
      if (job.grant !== 'open') return to('no change')
      return job.boot !== s.boot || weaker === 'settle in the same boot' ? to('settled', { grant: 'released' }) : to('same boot')
    case 'recover': return to(job.grant !== 'open' ? job.grant : job.boot !== s.boot ? 'old boot' : alive(job) ? 'running' : 'granted')
  }
}

// Written from the promises: count what lives or may still start on the real machine. It never calls step or fit.
function broken(before: State, a: Action, after: State, answer: string, slots: number) {
  const takes = after.jobs.map(job => (job.tree === 'running' || job.tree === 'helper only') || job.grant === 'open')
  if ((takes[0] ? 1 : 0) + (takes[1] ? 1 : 0) > slots) return 'more workers than slots'
  if (takes.filter(Boolean).length > 3) return 'more memory than there is'
  for (const i of [0, 1, 2, 3] as const) {
    const was = before.jobs[i], now = after.jobs[i], other = i > 1 ? before.jobs[i - 2] : null
    if (now.count > 1) return 'two grants for one dispatch'
    if (now.starts > 1) return 'started twice'
    if (now.grant === 'open' && was.grant === 'none') {
      if (!before.sample) return 'granted without a reading'
      if (before.sample.old) return 'granted on an old reading'
      if (before.sample.boot !== before.boot) return 'granted on a reading of another boot'
      if (now.boot !== before.boot || (a.do === 'admit' && a.odd === 'old boot')) return 'granted for another boot'
      if (a.do === 'admit' && a.odd === 'store is busy') return 'granted outside the store'
      if (before.over) return 'granted after the end'
      if (other && (other.tree !== 'running' || other.grant !== 'open' || (a.do === 'admit' && a.odd === 'wrong parent'))) return 'step without its session'
    }
    if (now.starts > was.starts) {
      if (was.grant !== 'open') return 'started without a grant'
      if (was.boot !== before.boot) return 'started after a reboot'
      if (before.over) return 'started after the end: ' + before.over
      if (was.proof) return 'started after the count'
      if (other && other.tree !== 'running') return 'step without its session'
    }
    if (was.grant === 'open' && now.grant === 'released') {
      if (!('job' in a) || a.job !== i) return 'released another grant'
      if (was.tree === 'running' || was.tree === 'helper only') return 'released a living tree'
      if (was.boot === before.boot && !was.proof) return 'released without a count'
    }
    if (now.proof && !was.proof && (was.grant !== 'open' || was.boot !== before.boot)) return 'count of another grant'
    if (now.proof && !was.proof && (was.tree === 'running' || was.tree === 'helper only')) return 'counted a living tree as empty'
  }
  if (a.do === 'admit' && (a.odd === 'more memory' || a.odd === 'wrong parent') && answer === 'same grant') return 'receipt for another request'
  // Two sessions and their builds are allowed by the text, so a build must never wait for a worker slot.
  if (a.do === 'admit' && a.job > 1 && answer === 'full') return 'step waits for a worker slot'
}
const ids = [0, 1, 2, 3] as const
const actions: Action[] = [...(['sample', 'sample at half use', 'sample gets old', 'sample is lost', 'reboot', 'approval ends', 'approval returns', 'deadline passes'] as const).map(name => ({ do: name })),
  ...ids.flatMap((job): Action[] => [
  { do: 'admit', job }, ...(['other name', 'more memory', 'old boot', 'wrong parent', 'store is busy'] as const).map(odd => ({ do: 'admit' as const, job, odd })),
  ...(['launch', 'parent exits', 'tree ends', 'recover', 'release', 'settle'] as const).map(name => ({ do: name, job })), { do: 'count', job, readable: true }, { do: 'count', job, readable: false },
])]
// The two projects behave alike, so of two states that differ only by a swap one is enough.
const phases = ['none', 'open', 'released', 'running', 'helper only', 'gone'], bit = (value: boolean | null) => value ? 1 : 0
const code = (job: Job) => String.fromCharCode(48 + ((((phases.indexOf(job.grant) * 3 + job.count) * 2 + job.boot) * 6 + phases.indexOf(job.tree)) * 3 + job.starts) * 2 + bit(job.proof))
const keyOf = ({ jobs, sample, boot, over }: State) => {
  const text = (list: readonly number[]) => list.map(i => code(jobs[i]) + bit(!!sample?.saw.includes(i as Id))).join('')
  const one = text([0, 1, 2, 3]), two = text([1, 0, 3, 2])
  return (one < two ? one : two) + (sample ? sample.boot + '' + bit(sample.old) + bit(sample.half) : '--') + boot + over
}
// These rules do not depend on the number of slots. One slot tests them, and two slots leave them out. With one slot the memory never runs out, so half use is tested with two.
const oneSlotOnly = (a: Action) => a.do === 'deadline passes' || a.do === 'sample is lost' || a.do === 'sample gets old' || a.do === 'recover' || (a.do === 'count' && !a.readable) || (a.do === 'admit' && !!a.odd)
function explore(slots: number, weaker?: Weaker, stopAt?: string) {
  const queue = [start], seen = new Set([keyOf(start)]), answers = new Set<string>(), found = new Set<string>()
  const list = actions.filter(action => slots > 1 ? weaker || !oneSlotOnly(action) : action.do !== 'sample at half use')
  let steps = 0
  for (const before of queue) for (const action of list) {
    const next = step(before, action, slots, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    // Without a change, only an answer to a request can break a promise.
    if (next.state === before && action.do !== 'admit') continue
    const fault = broken(before, action, next.state, next.answer, slots)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { reached: queue, states: seen.size, steps, answers, found: [...found] }
    if (fault || next.state === before) continue
    const key = keyOf(next.state)
    if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { reached: queue, states: seen.size, steps, answers, found: [...found] }
}
function run(slots: number, path: Action[], weaker?: Weaker) {
  let state = start
  const answers = path.map(action => {
    const next = step(state, action, slots, weaker)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers }
}
const admit = (job: Id, odd?: Odd): Action => ({ do: 'admit', job, ...(odd && { odd }) }), count = (job: Id, readable = true): Action => ({ do: 'count', job, readable })
const act = (job: Id, ...list: ('launch' | 'parent exits' | 'tree ends' | 'recover' | 'release' | 'settle')[]): Action[] => list.map(name => ({ do: name, job }))
const sample: Action = { do: 'sample' }
const memory = (amount: number, free: Reading, unseen = 0, keep = 0): Need => ({ resource: 'memory', amount, readings: [free], unseen, protected: keep })

test('BO-28 allowed: the disk admits one of four, a small scan passes, and a build fits inside a session without a free slot', () => {
  assert.deepEqual(fit(4, [{ resource: 'disk', amount: 4, readings: [7], unseen: 0, protected: 0 }]), { fits: 1 })
  assert.deepEqual([fit('no limit', [memory(4, 7, 4, 1)]), fit('no limit', [memory(0.25, 7, 4, 1)])], [{ hold: 'pressure', resource: 'memory' }, { fits: 8 }])
  assert.deepEqual(run(1, [sample, admit(0), ...act(0, 'launch'), admit(1), admit(2), ...act(2, 'launch')]).answers.slice(1), ['granted', 'started', 'full', 'granted', 'started'])
})

test('BO-28 refused: zero slots, a missing reading, a tighter parent, a changed request and a foreign session', () => {
  assert.deepEqual([fit(0, [memory(1, 9)]), fit(4, [memory(1, undefined)]), fit(undefined, [memory(1, 9)])], [{ hold: 'full', resource: 'slots' }, { hold: 'unknown', resource: 'memory' },
    { hold: 'unknown', resource: 'slots' }])
  assert.deepEqual(fit(4, [{ resource: 'processes', amount: 3, readings: [30, 2], unseen: 0, protected: 0 }]), { hold: 'pressure', resource: 'processes' })
  assert.deepEqual(fit(4, [{ resource: 'memory', amount: 4, readings: [39, 1], unseen: 0, protected: 0 }]), { hold: 'pressure', resource: 'memory' })
  for (const amount of [0, -1, NaN]) assert.deepEqual(fit(4, [memory(amount, 9)]), { hold: 'invalid', resource: 'memory' })
  assert.deepEqual([1, 0.5].map(slots => fit(slots, [memory(1, 9)])), [{ fits: 1 }, { hold: 'full', resource: 'slots' }])
  for (const bad of [memory(0, 9), memory(NaN, 9), memory(1, 9, -1), memory(1, 9, 0, -1)]) assert.deepEqual(fit(4, [bad]), { hold: 'invalid', resource: 'memory' })
  assert.deepEqual([fit(NaN, [memory(1, 9)]), fit(-1, [memory(1, 9)])], Array(2).fill({ hold: 'unknown', resource: 'slots' }))
  assert.deepEqual([fit(4, []), tightest([]), tightest([NaN]), tightest([-1])], [{ hold: 'invalid', resource: 'none' }, 'unknown', 'unknown', 'unknown'])
  assert.deepEqual(run(2, [admit(0), sample, admit(0), admit(0, 'more memory'), admit(2), ...act(0, 'launch'), admit(2, 'wrong parent')]).answers,
    ['unknown', 'done', 'granted', 'conflict', 'no parent', 'started', 'conflict'])
})

test('BO-28 recovery: a lost reply takes one place, and a helper keeps it after the launcher died', () => {
  const path = [sample, admit(0), admit(0, 'other name'), ...act(0, 'launch', 'parent exits', 'recover'), count(0), count(0, false), ...act(0, 'release'), admit(1),
    ...act(0, 'tree ends'), count(0), ...act(0, 'release', 'release'), { do: 'sample is lost' } as Action, admit(1), sample, admit(1)]
  assert.deepEqual(run(1, path).answers.filter(answer => answer !== 'done'),
    ['granted', 'same grant', 'started', 'running', 'still alive', 'unknown', 'no proof', 'full', 'empty', 'released', 'no change', 'unknown', 'granted'])
  // A restart without a saved count keeps the place until it is settled. An old start does not run.
  const old = run(1, [sample, admit(0), { do: 'reboot' }, ...act(0, 'recover', 'launch'), admit(0), count(0), ...act(0, 'release'), sample, admit(1), ...act(0, 'settle', 'settle'), admit(1)])
  assert.deepEqual(old.answers.slice(3), ['old boot', 'old boot', 'old boot', 'stale', 'no proof', 'done', 'full', 'settled', 'no change', 'granted'])
  // The count was saved before the restart. It still releases once.
  const saved = [sample, admit(0), ...act(0, 'launch', 'tree ends'), count(0), { do: 'reboot' } as Action, ...act(0, 'release', 'release', 'settle')]
  assert.deepEqual(run(1, saved).answers.slice(-3), ['released', 'no change', 'no change'])
  // Nobody can count a grant that does not exist yet, and a sealed place starts nothing.
  assert.deepEqual(run(1, [count(0), sample, admit(0), ...act(0, 'launch', 'release')]).answers, ['stale', 'done', 'granted', 'started', 'no proof'])
  assert.deepEqual(run(1, [sample, admit(0), count(0), ...act(0, 'launch', 'release')]).answers.slice(2), ['empty', 'sealed', 'released'])
  // A pause between the grant and the start holds the start back.
  assert.deepEqual(run(1, [sample, admit(0), { do: 'approval ends' }, ...act(0, 'launch'), { do: 'approval returns' }, ...act(0, 'launch')]).answers.slice(2), ['done', 'not allowed', 'done',
    'started'])
  assert.deepEqual(run(1, [sample, admit(0), { do: 'approval ends' }, { do: 'deadline passes' }, ...act(0, 'launch')]).answers.at(-1), 'not allowed')
})

test('BO-28 bounded: sixteen dispatches share four slots through two names', () => {
  // The real decision on a machine with room for all. Each second dispatch uses the other name of the machine.
  const host: Host = { parents: Array(16).fill(null), usable: 99 }, every = [...Array(16).keys()], ask = (i: number) => admit(i, i % 2 ? 'other name' : undefined)
  const play = (path: Action[], weaker?: Weaker) => {
    let state: State = { ...start, jobs: every.map(() => nobody) }
    return path.map(action => { const next = step(state, action, 4, weaker, host)!; state = next.state; return next.answer })
  }
  const first = play([sample, ...every.map(ask), ...every.map(ask)]).slice(1), four = Array(4).fill('granted'), full = Array(12).fill('full')
  assert.deepEqual(first, [...four, ...full, ...four.map(() => 'same grant'), ...full])
  assert.equal(play([sample, ...every.map(ask)], 'names are machines').filter(answer => answer === 'granted').length, 8)
  // Dispatch 3 ends. Its place goes to one more.
  assert.deepEqual(play([sample, ...every.map(ask), ...act(3, 'launch', 'tree ends'), count(3), ...act(3, 'release'), ask(9), ask(10), ask(2)]).slice(-4), ['released', 'granted', 'full', 'same grant'])
})

function headrooms(weaker?: WeakerFit) {
  const readings: Reading[] = [0, 1, 2, 3, 4, 'no limit', undefined], faults = new Set<string>(), counts: Record<string, number> = {}
  for (const host of readings) for (const parent of readings) for (const disk of [1, 4, 'no limit', undefined] as Reading[]) for (const amount of [1, 2]) for (const unseen of [0,
    1]) for (const keep of [0, 1]) for (const slots of [0, 2, 'no limit', undefined] as Reading[]) {
    const result = fit(slots, [{ resource: 'memory', amount, readings: [host, parent], unseen, protected: keep }, { resource: 'disk', amount: 1, readings: [disk], unseen: 0, protected: 0 }], weaker)
    const name = 'hold' in result ? result.hold + ' ' + result.resource : 'fits'
    counts[name] = (counts[name] ?? 0) + 1
    const unread = [slots, host, parent, disk].includes(undefined)
    // Place the workers one by one and look at what remains in every reader.
    const room = (n: number) => [host, parent].every(free => typeof free !== 'number' || free - n * amount >= unseen + keep) && (typeof disk !== 'number' || disk >= n)
      && (typeof slots !== 'number' || slots >= n)
    if ('hold' in result) { if (!unread && room(1)) faults.add('needless hold'); continue }
    if (unread) faults.add('granted without a reading')
    else if (!room(result.fits === 'no limit' ? 99 : result.fits)) faults.add('more than fits')
    else if (result.fits !== 'no limit' && room(result.fits + 1)) faults.add('needless limit')
  }
  return { faults: [...faults], counts }
}
test('BO-28 bounded: every pair of readings against every small request', () => {
  assert.deepEqual(headrooms(), { faults: [], counts: { 'full slots': 1568, 'pressure memory': 1472, 'unknown slots': 1568, 'unknown memory': 832, fits: 624, 'unknown disk': 208 } })
  const expected: Record<WeakerFit, string> = {
    'only the host': 'more than fits', 'only the parent': 'more than fits', 'missing means no limit': 'granted without a reading', 'forget unseen promises': 'more than fits',
      'use the protected part': 'more than fits',
    'the average resource': 'more than fits', 'zero slots mean no limit': 'more than fits',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(headrooms(weaker as WeakerFit).faults.includes(fault), weaker)
})

// A sample can cover one storage budget or both. Missing labels never prove separation.
function diskCases(rule: 'scoped' | 'charge every disk' | 'trust missing names') {
  const names = ['a', 'b', undefined]
  const overlaps = (left?: string, right?: string) => rule === 'charge every disk' || left === right ||
    (rule === 'scoped' && (!left || !right))
  const footprints = (name?: string) => name === 'a' ? [1] : name === 'b' ? [2] : [1, 2, 3]
  const faults = new Set<string>()
  let cases = 0
  for (const target of names) for (const one of names) for (const two of names) {
    for (let free = 0; free <= 8; free++) for (const left of [0, 1, 2]) {
      const unseen = (overlaps(target, one) ? left : 0) + (overlaps(target, two) ? 3 : 0)
      const fitNow = fit(2, [{ resource: 'disk', amount: 1, readings: [free], unseen, protected: 1 }])
      const admitted = 'fits' in fitNow ? Number(fitNow.fits) : 0
      // Try each placement of the outstanding bytes that remains possible after observation.
      const safe = (n: number) => footprints(target).every(t => footprints(one).every(a => footprints(two).every(b =>
        free - 1 - (a & t ? left : 0) - (b & t ? 3 : 0) >= n)))
      if (admitted && !safe(admitted)) faults.add('overcommit')
      if (admitted < 2 && safe(admitted + 1)) faults.add('needless hold')
      cases++
    }
  }
  return { cases, faults: [...faults] }
}

test('BO-28 bounded: only disjoint disk budgets release headroom', () => {
  assert.deepEqual(diskCases('scoped'), { cases: 729, faults: [] })
  assert.deepEqual(diskCases('charge every disk').faults, ['needless hold'])
  assert.deepEqual(diskCases('trust missing names').faults, ['overcommit'])
})

// Each tree can write its last block up to and including the tick when it is seen empty.
function diskReleases(rule: 'strict' | 'age only' | 'before count' | 'same tick' | 'last only' | 'all disks') {
  const scopes = ['a', 'b', 'unknown', 'no disk'] as const
  type Scope = typeof scopes[number]
  const footprint = { a: 1, b: 2, unknown: 3, 'no disk': 0 }
  const faults = new Set<string>()
  let cases = 0
  for (const first of scopes) for (const second of scopes) {
    const last = new Map<Scope, number>()
    function release(scope: Scope, sealedAt: number) {
      if (scope === 'no disk' || rule === 'age only') return
      if (rule === 'last only') last.clear()
      last.set(scope, rule === 'before count' ? sealedAt - 2 : sealedAt)
    }
    release(first, 3)
    release(second, 6)
    for (const target of scopes) for (const taken of [2, 3, 4, 5, 6, 7]) {
      const wait = target !== 'no disk' && [...last].some(([scope, time]) =>
        (scope === target || scope === 'unknown' || target === 'unknown' || rule === 'all disks') &&
        (rule === 'same tick' ? taken < time : taken <= time))
      // Independently place the writes on either physical disk, after the sample whenever possible.
      const missed = [1, 2].some(disk => (footprint[target] & disk) &&
        ((taken <= 3 && (footprint[first] & disk)) || (taken <= 6 && (footprint[second] & disk))))
      if (missed && !wait) faults.add('unseen write')
      if (!missed && wait) faults.add('needless hold')
      cases++
    }
  }
  return { cases, faults: [...faults] }
}

test('BO-28 bounded: each disk release requires a later sample only where files can remain', () => {
  assert.deepEqual(diskReleases('strict'), { cases: 384, faults: [] })
  for (const weaker of ['age only', 'before count', 'same tick', 'last only'] as const) {
    assert.deepEqual(diskReleases(weaker).faults, ['unseen write'], weaker)
  }
  assert.deepEqual(diskReleases('all disks').faults, ['needless hold'])
})

test('BO-28 bounded: every reachable state of two sessions and their builds', () => {
  const one = explore(1), two = explore(2)
  assert.deepEqual([one.found, two.found], [[], []])
  assert.deepEqual([one.states, one.steps, two.states, two.steps], [39_093, 2_046_461, 42_846, 1_007_470])
  for (const outcome of ['admit granted', 'admit same grant', 'admit ended before', 'admit conflict', 'admit unknown', 'admit full', 'admit no parent', 'admit old boot', 'admit busy',
    'admit not allowed', 'admit would fit', 'launch started', 'launch old boot',
    'launch no parent', 'launch not allowed', 'launch sealed', 'count empty', 'count still alive', 'count unknown', 'count stale', 'release released', 'release no proof', 'settle settled',
      'settle same boot', 'recover running']) assert.ok(one.answers.has(outcome), outcome)
  assert.ok(two.answers.has('admit pressure'))
  // Progress, from every reachable state that is still allowed to work.
  let fresh = 0
  for (const from of two.reached) {
    let state = from
    const act = (action: Action) => { const next = step(state, action, 2); if (next) state = next.state; return next?.answer }
    for (const job of [2, 3, 0, 1] as const) { act({ do: 'tree ends', job }); act(count(job)); act({ do: 'settle', job }); act({ do: 'release', job }) }
    act(sample)
    const unused = ([0, 1] as const).filter(job => state.jobs[job].grant === 'none')
    if (state.over === 'deadline') continue
    act({ do: 'approval returns' })
    for (const job of unused) { fresh++; assert.equal(act(admit(job)), 'granted') }
  }
  assert.equal(fresh, 1020)
})

test('BO-28 negative control: each weaker machine breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'names are machines': 'more workers than slots', 'forget what the sample did not see': 'more memory than there is', 'a seen worker does not grow': 'more memory than there is',
    'an old sample counts': 'granted on an old reading',
      'a sample of another boot counts': 'granted on a reading of another boot',
      'no sample needed': 'granted without a reading',
    'a repeat grants again': 'two grants for one dispatch', 'a changed request is a repeat': 'receipt for another request', 'a repeat may name another parent': 'receipt for another request',
    'a step needs no parent': 'step without its session',
      'a step fits any parent': 'step without its session',
    'a step counts as a worker': 'step waits for a worker slot', 'admit after the approval': 'granted after the end', 'admit after the deadline': 'granted after the end',
      'launch after the approval': 'started after the end: approval',
    'launch after the deadline': 'started after the end: deadline', 'launch after a reboot': 'started after a reboot', 'launch again': 'started twice',
      'the parent is enough': 'counted a living tree as empty', 'unread means empty': 'counted a living tree as empty', 'count any grant': 'count of another grant',
        'start after the count': 'started after the count', 'release without a count': 'released a living tree', 'settle in the same boot': 'released a living tree',
        'a restart frees at once': 'more workers than slots',
    'release the whole project': 'released another grant', 'grant while busy': 'granted outside the store', 'grant for an old boot': 'granted for another boot',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(['forget what the sample did not see', 'a seen worker does not grow'].includes(weaker) ? 2 : 1, weaker as Weaker,
    fault).found.includes(fault), weaker)
  // b1 has its grant inside s1. The same key inside s2 is another request.
  const moved = [sample, admit(0), ...act(0, 'launch'), admit(2), admit(2, 'wrong parent'), admit(2)]
  assert.deepEqual([run(1, moved).answers.slice(-3), run(1, moved, 'a repeat may name another parent').answers.at(-2)], [['granted', 'conflict', 'same grant'], 'same grant'])
  // Three workers reserved all the memory and use half of it. The other half is still theirs.
  const half = [sample, admit(0), admit(1), ...act(0, 'launch'), ...act(1, 'launch'), admit(2), ...act(2, 'launch'), { do: 'sample at half use' } as Action, admit(3)]
  assert.deepEqual([run(2, half).answers.at(-1), run(2, half, 'a seen worker does not grow').answers.at(-1)], ['pressure', 'granted'])
  // In numbers: 8 GiB, a worker reserved 4 and uses a half, and 1 is protected. A second worker with 4 waits.
  assert.deepEqual([fit(4, [memory(4, 7.5, 3.5, 1)]), fit(4, [memory(4, 7.5, 0, 1)])], [{ hold: 'pressure', resource: 'memory' }, { fits: 1 }])
  // The parent of s1 exited and its helper still works. Its slot goes to s2, and two workers share one place.
  const helper = [sample, admit(0), ...act(0, 'launch', 'parent exits'), count(0), ...act(0, 'release'), admit(1)]
  assert.deepEqual([run(1, helper).answers.slice(-3), run(1, helper, 'the parent is enough').answers.slice(-3)], [['still alive', 'no proof', 'full'], ['empty', 'released', 'granted']])
})
