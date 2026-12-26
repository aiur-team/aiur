import assert from 'node:assert/strict'
import test from 'node:test'

// Configuration Optimizer. A model of its decisions, not a check of shipped code.
// Sources: components/BO-62.md, reviews V1-62-A to V1-62-C and the V1-62-B row
// of methods.json.
// Domains: 331,776 pairs of groups; 1,152 proposals; 8,232 waits of one job
// beside one free worker; all 705 reachable states of one trial on one of two
// hosts, where the owner edits up to twice and replies can be lost.
export const contract = {
  owner: 'BO-62',
  scope: 'When a measured difference may support one settings proposal, and what may happen to the setting before, during and after its trial.',
  assumptions: [
    'The recorded workload, version, cache, host, times and other load of each group are true.',
    'Every change of a setting gets a new revision, even when an earlier value returns (BO-21).',
    'The settings owner applies, restores and looks up a command by its key. It serializes those steps.',
    'The person sees the exact proposal and revision that they approve (BO-15).',
  ],
  invariants: [
    'Two groups are comparable only if their worker counts differ and nothing else does, each fact is known, and their times on the shared host do not overlap.',
    'A proposal needs a supported verdict, full coverage, a baseline of the current revision and a value inside the owner’s bounds. Otherwise there is no settings change to show.',
    'A free worker is a missed chance only while the job was eligible and not held. An unknown start stays unknown.',
    'Nothing is written without an approval of the current revision. One approval starts at most one trial, on one host.',
    'An answer counts only for the question and revision that it was given to. A late answer to an older question changes nothing.',
    'One question is open at a time for one revision. After a refusal the same change is not asked for again.',
    'A trial is measured only after its value was seen in place at its own revision.',
    'The end of a trial restores the old value only if nobody changed the setting since. A newer edit stays.',
    'A trial never permits adoption. That needs its own approval of the current revision.',
  ],
  progress: 'With comparable groups, a current baseline and two approvals, one change can be tried, measured, ended and adopted.',
  exclusions: [
    'Whether the explanation is right. No known difference is not proof of a cause.',
    'Whether a trial is worth its cost. A person judges that.',
    'Statistics (BO-61), assignment and stopping (BO-05), and the Request itself (BO-15).',
    'A real settings owner, a real clock and a real host.',
  ],
  tickets: {
    'V1-62-A': 'propose and missed: one bounded change or a reason to abstain, and no write.',
    'V1-62-B': 'differences: each difference in workload, version, cache, host, sessions or time is named on its own.',
    'V1-62-C': 'step: refusal, stale approval, lost reply, expiry, newer edit and separate adoption.',
  },
} as const

export type Group = {
  workload: 'A' | 'B' | 'A and B', version: 1 | 2, cache: 'warm' | 'cold' | 'unknown', host: 'A' | 'B', sessions: 1 | 2, workers: 3 | 4
  otherLoad: 'none' | 'unknown', time: readonly [number, number]
}
export function differences(a: Group, b: Group): string[] {
  const found = (['workload', 'version', 'cache', 'host', 'sessions'] as const).filter(field => a[field] !== b[field]) as string[]
  // Without two worker counts there is nothing to compare.
  if (a.workers === b.workers) found.push('same workers')
  if ([a, b].some(group => group.cache === 'unknown' || group.otherLoad === 'unknown')) found.push('unknown')
  // Separate tasks still compete when they run on one host at one time.
  if (a.host === b.host && a.time[0] < b.time[1] && b.time[0] < a.time[1]) found.push('shared host')
  return found
}

export type Case = {
  verdict: 'supported' | 'descriptive' | 'inconclusive', coverage: boolean, comparable: boolean, baseline: boolean
  now: number, candidate: number, floor: number, ceiling: number
}
export function propose({ verdict, coverage, comparable, baseline, now, candidate, floor, ceiling }: Case) {
  if (candidate < floor || candidate > ceiling) return { result: 'invalid' as const }
  const reason = !baseline ? 'old baseline' : !coverage ? 'missing evidence' : !comparable ? 'confounded' : verdict !== 'supported' ? 'no supported difference' : candidate === now ? 'nothing to change' : null
  return reason ? { result: 'abstain' as const, reason } : { result: 'propose' as const, before: now, candidate, rollback: now }
}

export type Wait = { eligible: number | 'unknown', held: readonly [number, number], started: number, free: readonly [number, number] }
export function missed({ eligible, held, started, free }: Wait): 'missed' | 'not missed' | 'unknown' {
  // Before the start of the job and while the worker was free, outside the hold.
  const open = (from: number) => {
    const start = Math.max(from, free[0]), end = Math.min(started, free[1])
    return start < Math.min(end, held[0]) || Math.max(start, held[1]) < end
  }
  if (eligible === 'unknown') return open(0) ? 'unknown' : 'not missed'
  return open(eligible) ? 'missed' : 'not missed'
}

// The proposal is always the same: four workers become three on host B.
type Setting = { value: number, revision: number }
export type World = {
  a: number, b: Setting, edits: number, baseline: number
  request: 'none' | 'open' | 'approved' | 'declined', shown: number
  // The question that a newer one replaced. Its answer can still come.
  older: number | null
  trial: 'none' | 'running' | 'ended', placed: number
  reply: 'none' | 'lost' | 'known', measured: boolean
  adoption: number | null, adopted: boolean
}
export type Event = 'ask' | 'approve' | 'decline' | 'late yes' | 'late no' | 'edit to 2' | 'edit to 4' | 'new baseline' | 'apply' | 'apply, reply lost' | 'look up' | 'measure' | 'end' | 'approve adoption' | 'adopt'
const events: Event[] = ['ask', 'approve', 'decline', 'late yes', 'late no', 'edit to 2', 'edit to 4', 'new baseline', 'apply', 'apply, reply lost', 'look up', 'measure', 'end', 'approve adoption', 'adopt']
export const start: World = { a: 4, b: { value: 4, revision: 0 }, edits: 0, baseline: 0, request: 'none', shown: 0, older: null, trial: 'none', placed: 0, reply: 'none', measured: false, adoption: null, adopted: false }

export const rules = {
  // A stale approval permits a new question. A refusal does not.
  mayAsk: ({ b, baseline, request, shown, trial }: World) => b.value === 4 && baseline === b.revision && trial === 'none' && (request === 'none' || (request !== 'declined' && shown !== b.revision)),
  // `to` is the revision in the question that was answered.
  mayAnswer: ({ request, shown }: World, to: number) => request === 'open' && shown === to,
  mayApply: ({ b, request, shown, trial }: World) => request === 'approved' && shown === b.revision && trial === 'none',
  mayMeasure: ({ b, reply, placed }: World) => reply === 'known' && b.revision === placed,
  mayRestore: ({ b, placed }: World) => b.revision === placed,
  mayAdopt: ({ b, adoption }: World) => adoption === b.revision,
  hosts: ['b'] as readonly ('a' | 'b')[],
}
export type Rules = typeof rules

const write = (world: World, value: number): World => ({ ...world, b: { value, revision: world.b.revision + 1 } })
export function step(world: World, event: Event, allow: Rules = rules): World {
  switch (event) {
    case 'ask': return allow.mayAsk(world) ? { ...world, request: 'open', shown: world.b.revision, older: world.request === 'open' ? world.shown : world.older } : world
    case 'approve': case 'decline': case 'late yes': case 'late no': {
      const to = event.startsWith('late') ? world.older : world.shown
      return to !== null && allow.mayAnswer(world, to) ? { ...world, request: event === 'approve' || event === 'late yes' ? 'approved' : 'declined' } : world
    }
    case 'edit to 2': case 'edit to 4': return world.edits < 2 ? { ...write(world, event === 'edit to 2' ? 2 : 4), edits: world.edits + 1 } : world
    case 'new baseline': return { ...world, baseline: world.b.revision }
    case 'apply': case 'apply, reply lost': {
      if (!allow.mayApply(world)) return world
      const placed = write(world, 3)
      return { ...placed, a: allow.hosts.includes('a') ? 3 : world.a, trial: 'running', placed: placed.b.revision, reply: event === 'apply' ? 'known' : 'lost' }
    }
    case 'look up': return world.reply === 'lost' ? { ...world, reply: 'known' } : world
    case 'measure': return allow.mayMeasure(world) ? { ...world, measured: true } : world
    case 'end': return world.trial === 'running' ? { ...allow.mayRestore(world) ? write(world, 4) : world, trial: 'ended' } : world
    case 'approve adoption': return world.measured && world.trial === 'ended' && !world.adopted ? { ...world, adoption: world.b.revision } : world
    case 'adopt': return allow.mayAdopt(world) && !world.adopted ? { ...write(world, 3), adopted: true } : world
  }
}
const run = (list: readonly Event[]) => list.reduce((world, event) => step(world, event), start)

const quiet: Group = { workload: 'A', version: 1, cache: 'warm', host: 'B', sessions: 1, workers: 4, otherLoad: 'none', time: [0, 2] }
const good: Case = { verdict: 'supported', coverage: true, comparable: true, baseline: true, now: 4, candidate: 3, floor: 2, ceiling: 6 }

test('allowed: comparable windows support one change, which is tried, measured, ended and adopted', () => {
  assert.deepEqual(differences(quiet, { ...quiet, workers: 3, time: [2, 4] }), [])
  assert.deepEqual(propose(good), { result: 'propose', before: 4, candidate: 3, rollback: 4 })
  const tried = run(['ask', 'approve', 'apply', 'measure', 'end'])
  assert.deepEqual([tried.a, tried.b.value, tried.measured, tried.adopted], [4, 4, true, false])
  assert.equal(step(tried, 'adopt'), tried)
  assert.equal(step(step(tried, 'approve adoption'), 'adopt').b.value, 3)
})

test('refused: another repository, one warm cache, one shared host, a value below the floor, and a refusal', () => {
  const later: Group = { ...quiet, workers: 3, time: [2, 4] }
  assert.deepEqual(differences(quiet, { ...later, workload: 'B' }), ['workload'])
  assert.deepEqual(differences(quiet, { ...later, cache: 'cold' }), ['cache'])
  assert.deepEqual(differences(quiet, { ...later, workers: 4 }), ['same workers'])
  assert.deepEqual(differences(quiet, { ...later, time: [1, 3] }), ['shared host'])
  assert.deepEqual(differences(quiet, { ...later, time: [0, 2], host: 'A' }), ['host'])
  assert.deepEqual(propose({ ...good, candidate: 1 }), { result: 'invalid' })
  assert.deepEqual(propose({ ...good, verdict: 'descriptive' }), { result: 'abstain', reason: 'no supported difference' })
  const declined = run(['ask', 'decline'])
  assert.deepEqual([step(declined, 'ask'), step(declined, 'apply')], [declined, declined])
  assert.equal(missed({ eligible: 1, held: [1, 4], started: 5, free: [0, 4] }), 'not missed')
})

test('recovery: a lost reply is looked up, and a newer edit survives the end of the trial', () => {
  const lost = run(['ask', 'approve', 'apply, reply lost'])
  assert.deepEqual([step(lost, 'apply'), step(lost, 'measure')], [lost, lost])
  assert.equal(step(step(lost, 'look up'), 'measure').measured, true)
  assert.equal(step(step(lost, 'edit to 2'), 'end').b.value, 2)
  assert.equal(step(lost, 'end').b.value, 4)
  // A second question is open when the first answer comes. It stays open.
  const second = run(['ask', 'edit to 2', 'edit to 4', 'new baseline', 'ask'])
  assert.deepEqual([second.request, step(second, 'late yes'), step(second, 'late no'), step(second, 'approve').request], ['open', second, second, 'approved'])
  // The approval was for the old revision, although the value is the same again.
  const stale = run(['ask', 'approve', 'edit to 2', 'edit to 4'])
  assert.deepEqual([step(stale, 'apply'), step(stale, 'ask')], [stale, stale])
  assert.equal(['new baseline', 'ask', 'approve', 'apply'].reduce((world, event) => step(world, event as Event), stale).b.value, 3)
})

const flags = [false, true]
function checkGroups(rule: typeof differences) {
  const groups: Group[] = []
  for (const workers of [3, 4] as const) for (const workload of ['A', 'A and B'] as const) for (const version of [1, 2] as const) for (const cache of ['warm', 'cold', 'unknown'] as const) for (const host of ['A', 'B'] as const)
    for (const sessions of [1, 2] as const) for (const otherLoad of ['none', 'unknown'] as const) for (const time of [[0, 2], [1, 3], [2, 4]] as const) groups.push({ workload, version, cache, host, sessions, workers, otherLoad, time })
  // Without their times, comparable groups read the same and leave nothing open.
  const read = groups.map(({ time, workers, ...rest }) => ({ workers, text: JSON.stringify(rest), hours: [0, 1, 2, 3].filter(hour => time[0] <= hour && hour < time[1]) }))
  let pairs = 0
  for (const [i, a] of groups.entries()) for (const [j, b] of groups.entries()) {
    const found = rule(a, b), same = read[i].text === read[j].text && !read[i].text.includes('unknown'), together = read[i].hours.some(hour => read[j].hours.includes(hour))
    if (found.length === 0) {
      assert.ok(same, 'compared different work')
      assert.ok(!together, 'compared groups that shared a host')
      assert.notEqual(read[i].workers, read[j].workers, 'compared equal worker counts')
    } else assert.ok(!same || together || read[i].workers === read[j].workers, 'refused a fair comparison')
    pairs++
  }
  return pairs
}

function checkProposals(rule: typeof propose) {
  let cases = 0
  for (const verdict of ['supported', 'descriptive', 'inconclusive'] as const) for (const coverage of flags) for (const comparable of flags) for (const baseline of flags)
    for (const now of [2, 3, 4]) for (const candidate of [1, 2, 3, 4]) for (const [floor, ceiling] of [[1, 4], [2, 4], [3, 4], [2, 3]]) {
      const found = rule({ verdict, coverage, comparable, baseline, now, candidate, floor, ceiling }), inside = [1, 2, 3, 4].filter(value => value >= floor && value <= ceiling).includes(candidate)
      assert.equal(found.result === 'invalid', !inside, 'ignored the bounds of the owner')
      const enough = [verdict === 'supported', coverage, comparable, baseline].every(Boolean)
      if (inside) assert.equal(found.result, enough && candidate !== now ? 'propose' : 'abstain', enough ? 'wrong use of good evidence' : 'proposed without evidence')
      if (found.result === 'propose') assert.deepEqual([found.before, found.candidate, found.rollback], [now, candidate, now], 'the way back is wrong')
      else assert.ok(!('candidate' in found), 'showed a change while abstaining')
      cases++
    }
  return cases
}

function checkWaits(rule: typeof missed) {
  const spans: [number, number][] = []
  for (let from = 0; from <= 6; from++) for (let to = from; to <= 6; to++) spans.push([from, to])
  let waits = 0
  for (const eligible of [0, 1, 2, 3, 4, 5, 'unknown'] as const) for (const held of spans.filter(span => span[1] <= 5 && span[0] < 4 || span[0] === span[1])) for (const started of [3, 6]) for (const free of spans) {
    const result = rule({ eligible, held, started, free })
    // Hour by hour: was there a free worker while the job was not held?
    const hours = [0, 1, 2, 3, 4, 5].filter(hour => hour < started && free[0] <= hour && hour < free[1] && !(held[0] <= hour && hour < held[1]))
    const expected = eligible === 'unknown' ? hours.length ? 'unknown' : 'not missed' : hours.some(hour => hour >= eligible) ? 'missed' : 'not missed'
    if (result === 'missed') assert.equal(expected, 'missed', 'blamed capacity without a reason')
    assert.equal(result, expected, 'wrong account of a free worker')
    waits++
  }
  return waits
}

// Judged by what really happened to the settings, with the last value that the owner chose.
function explore(allow: Rules) {
  const queue = [{ world: start, chosen: 4, trials: 0, agreed: null as number | null }], seen = new Set([JSON.stringify(queue[0])])
  let adopted = 0
  for (const { world, chosen, trials, agreed } of queue) for (const event of events) {
    const next = step(world, event, allow), edit = event.startsWith('edit') && next !== world, wrote = next.b.revision !== world.b.revision
    const applied = event.startsWith('apply') && wrote, adopts = event === 'adopt' && wrote
    const now = { world: next, chosen: edit ? next.b.value : adopts ? 3 : chosen, trials: trials + Number(applied),
      // The last revision that the person really said yes to.
      agreed: event === 'approve' && world.request === 'open' ? world.shown : event === 'late yes' && world.older !== null && next !== world ? world.older : agreed }
    assert.equal(next.a, 4, 'changed another host')
    if (event === 'ask' && next !== world) {
      assert.notEqual(world.request, 'declined', 'asked again after a refusal')
      assert.ok(world.request === 'none' || world.shown !== world.b.revision, 'asked twice for one change')
      assert.ok(world.b.value === 4 && world.baseline === world.b.revision, 'asked with an old baseline')
    }
    if (event.startsWith('late') && world.shown !== world.older) assert.equal(next, world, 'an old answer settled a new question')
    if (applied) {
      assert.equal(world.request, 'approved', 'wrote without approval')
      assert.equal(agreed, world.b.revision, 'used an old approval')
      assert.ok(now.trials <= 1, 'started a second trial')
    }
    if (next.measured && !world.measured) assert.ok(world.reply === 'known' && world.trial === 'running' && world.b.revision === world.placed, 'measured something else')
    if (event === 'end' && next !== world) assert.equal(next.b.value, now.chosen, world.b.revision === world.placed ? 'left the trial value behind' : 'overwrote a newer edit')
    if (adopts) assert.equal(world.adoption, world.b.revision, 'adopted without its own approval')
    if (next.trial !== 'running') assert.equal(next.b.value, now.chosen, 'the setting is not what its owner chose')
    adopted += Number(adopts)
    const key = JSON.stringify(now)
    if (!seen.has(key)) { seen.add(key); queue.push(now) }
  }
  assert.ok(adopted > 0, 'nothing can be adopted')
  return seen.size
}

test('exhaustive: 331,776 pairs of groups, and all proposals and waits', () => {
  assert.equal(checkGroups(differences), 576 ** 2)
  assert.deepEqual([checkProposals(propose), checkWaits(missed)], [1152, 8232])
})
test('exhaustive: none of 705 reachable states writes without approval or loses an edit', () => assert.equal(explore(rules), 705))

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (run: () => unknown, message: RegExp) => assert.throws(run, { name: 'AssertionError', message })
  // Forgetting one difference at a time.
  for (const name of ['workload', 'version', 'cache', 'host', 'sessions', 'unknown']) fails(() => checkGroups((a, b) => differences(a, b).filter(found => found !== name)), /compared different work/)
  fails(() => checkGroups((a, b) => differences(a, b).filter(found => found !== 'shared host')), /compared groups that shared a host/)
  fails(() => checkGroups((a, b) => differences(a, b).filter(found => found !== 'same workers')), /compared equal worker counts/)
  fails(() => checkGroups((a, b) => a.time[0] === b.time[1] ? ['shared host'] : differences(a, b)), /refused a fair comparison/)
  for (const change of [{ verdict: 'supported' }, { coverage: true }, { comparable: true }, { baseline: true }] as const) fails(() => checkProposals(item => propose({ ...item, ...change })), /proposed without evidence/)
  fails(() => checkProposals(item => propose({ ...item, floor: 0 })), /ignored the bounds of the owner/)
  fails(() => checkProposals(item => { const found = propose(item); return found.result === 'propose' ? { ...found, rollback: 4 } : found }), /the way back is wrong/)
  // Ignoring the hold, and treating an unknown start as the beginning.
  fails(() => checkWaits(wait => missed({ ...wait, held: [0, 0] })), /blamed capacity without a reason/)
  fails(() => checkWaits(wait => missed({ ...wait, eligible: wait.eligible === 'unknown' ? 0 : wait.eligible })), /blamed capacity without a reason/)
  const weaker: [Partial<Rules>, RegExp][] = [
    [{ hosts: ['a', 'b'] }, /changed another host/],
    [{ mayAsk: world => rules.mayAsk({ ...world, request: world.request === 'declined' ? 'none' : world.request }) }, /asked again after a refusal/],
    [{ mayAsk: world => rules.mayAsk({ ...world, request: world.request === 'declined' ? 'declined' : 'none' }) }, /asked twice for one change/],
    [{ mayAsk: world => rules.mayAsk({ ...world, baseline: world.b.revision }) }, /asked with an old baseline/],
    [{ mayAnswer: world => world.request === 'open' }, /an old answer settled a new question/],
    [{ mayApply: world => rules.mayApply({ ...world, request: 'approved' }) }, /wrote without approval/],
    [{ mayApply: world => rules.mayApply({ ...world, shown: world.b.value === 4 ? world.b.revision : world.shown }) }, /used an old approval/],
    [{ mayApply: world => rules.mayApply({ ...world, trial: world.trial === 'ended' ? 'none' : world.trial, shown: world.trial === 'ended' ? world.b.revision : world.shown }) }, /used an old approval/],
    [{ mayMeasure: world => rules.mayMeasure({ ...world, reply: 'known' }) }, /measured something else/],
    [{ mayMeasure: world => rules.mayMeasure({ ...world, placed: world.b.revision }) }, /measured something else/],
    [{ mayRestore: () => true }, /overwrote a newer edit/],
    [{ mayRestore: () => false }, /left the trial value behind/],
    [{ mayAdopt: world => world.measured && world.trial === 'ended' }, /adopted without its own approval/],
    [{ mayAdopt: world => world.adoption !== null }, /adopted without its own approval/],
    [{ mayAdopt: () => false }, /nothing can be adopted/],
  ]
  for (const [change, reason] of weaker) fails(() => explore({ ...rules, ...change }), reason)
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(checkGroups((a, b) => [...differences({ ...a }, { ...b })]), 331776)
  assert.deepEqual([checkProposals(item => ({ ...propose({ ...item }) })), checkWaits(wait => missed({ ...wait }))], [1152, 8232])
  assert.equal(explore({ ...rules, mayAsk: world => rules.mayAsk({ ...world }), mayAnswer: (world, to) => rules.mayAnswer({ ...world }, to), mayApply: world => rules.mayApply({ ...world }), mayMeasure: world => rules.mayMeasure({ ...world }), mayRestore: world => rules.mayRestore({ ...world }), mayAdopt: world => rules.mayAdopt({ ...world }) }), 705)
})
