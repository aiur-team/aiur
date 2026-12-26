import assert from 'node:assert/strict'
import test from 'node:test'

// Release Automation. A model of its decisions, not a check of shipped code.
// Sources: components/BO-43.md, reviews V1-43-A to V1-43-D, the V1-43-C row of
// methods.json, and the "Boundary check" that pauses publisher A.
// Domains: every build graph of three artifacts with every set of changes; every
// registry answer; every reachable state of two publishers, two required
// artifacts, four approvals, three successions and three starting registries,
// where any upload can land at once, land late, or be refused.
export const contract = {
  owner: 'BO-43',
  scope: 'Which artifacts a change releases, what a registry answer proves, when an upload may be sent again, and when a channel may move.',
  assumptions: [
    'The declared build links are complete. An undeclared link is not detected.',
    'A registry read names exact bytes, and a published version can never change.',
    'The channel accepts a write only from the current publisher, or one publisher does all promotions. Without that, promotion is withheld.',
    'Publishers share one durable record of uploads. It is written before an upload starts, and cleared only when the registry confirms that nothing was accepted.',
  ],
  invariants: [
    'The plan holds exactly the changed artifacts and everything built from them.',
    'Only a read that names the exact bytes verifies a target. Silence never proves absence.',
    'An upload is sent only by the current publisher, for an approved artifact that is missing, while no earlier upload of it is unresolved.',
    'An empty read during an unresolved upload proves nothing, also for a publisher that took over later.',
    'A channel moves only to an approved revision whose every required artifact is in the registry with the planned bytes.',
    'A replaced publisher never moves the channel, and the channel never goes back.',
  ],
  progress: 'From every reachable state, the current publisher of an approved release without foreign bytes can finish it once open uploads are settled and reads succeed.',
  exclusions: [
    'Whether a change is major, minor or patch. A person judges that.',
    'Where a release is installed or rolled back (BO-57), and which files a skill bundle holds (BO-41).',
    'Real registries, checksums and locks. Those need live evidence.',
  ],
  tickets: {
    'V1-43-A': 'plan: changed inputs reach every artifact built from them, and nothing else.',
    'V1-43-B': 'classify: verified, absent, conflict or uncertain. A timeout is uncertain.',
    'V1-43-C': 'step: no second upload while one is open, no promotion with a gap, and no late write by a replaced publisher.',
    'V1-43-D': 'recovery trace: one crate upload, two npm attempts, and no handoff with a wrong binary.',
  },
} as const

// `links` says which artifact is built from which.
export function plan(changed: ReadonlySet<string>, links: readonly { artifact: string, from: string }[]) {
  const release = new Set(changed)
  for (const id of release) for (const link of links) if (link.from === id) release.add(link.artifact)
  return release
}

export type Read = { kind: 'found', algorithm: string, digest: string } | { kind: 'absent' } | { kind: 'timeout' } | { kind: 'malformed' }
export type Known = 'verified' | 'absent' | 'conflict' | 'uncertain'
export function classify(planned: { algorithm: string, digest: string }, read: Read): Known {
  if (read.kind === 'absent') return 'absent'
  // Checksums of different kinds cannot be compared, equal or not.
  if (read.kind !== 'found' || read.algorithm !== planned.algorithm) return 'uncertain'
  return read.digest === planned.digest ? 'verified' : 'conflict'
}

type Publisher = 0 | 1
type Target = 0 | 1
export type World = {
  writer: Publisher, revision: readonly [number, number], approved: readonly number[], channel: number
  // What the registry really holds, by revision and target.
  registry: Readonly<Record<string, 'planned' | 'foreign'>>
  // The shared record. Publishers see that an entry exists, not whether it landed.
  sent: Readonly<Record<string, 'flying' | 'landed'>>
  // What each publisher last read.
  known: readonly [readonly [Known, Known], readonly [Known, Known]]
}
export type Event = { type: 'takeover' } | { type: 'read', by: Publisher, target: Target, answer: boolean }
  | { type: 'upload', by: Publisher, target: Target, outcome: 'lands' | 'flies' | 'refused' }
  | { type: 'settle', by: Publisher, target: Target, landed: boolean } | { type: 'promote', by: Publisher }

const place = (world: World, by: Publisher, target: Target) => world.revision[by] + '/' + target

// The two decisions a publisher makes. Everything else is what the world does.
export const rules = {
  maySend: (world: World, by: Publisher, target: Target) => world.writer === by && world.approved.includes(world.revision[by]) &&
    world.known[by][target] === 'absent' && !(place(world, by, target) in world.sent),
  mayPromote: (world: World, by: Publisher) => world.writer === by && world.approved.includes(world.revision[by]) &&
    world.known[by].every(known => known === 'verified') && world.revision[by] >= world.channel,
}
export type Rules = typeof rules

export function step(world: World, event: Event, { maySend, mayPromote }: Rules = rules): World {
  if (event.type === 'takeover') return { ...world, writer: 1 }
  if (event.type === 'promote') return mayPromote(world, event.by) ? { ...world, channel: world.revision[event.by] } : world
  const { by, target } = event, key = place(world, by, target)
  if (event.type === 'read') {
    const held = world.registry[key], known = !event.answer ? 'uncertain' : !held ? 'absent' : held === 'planned' ? 'verified' : 'conflict'
    return { ...world, known: world.known.map((row, who) => row.map((old, which) => who === by && which === target ? known : old)) as unknown as World['known'] }
  }
  if (event.type === 'upload') {
    if (!maySend(world, by, target)) return world
    if (event.outcome === 'refused') return world
    const landed = event.outcome === 'lands'
    return { ...world, sent: { ...world.sent, [key]: landed ? 'landed' : 'flying' }, registry: landed ? { ...world.registry, [key]: 'planned' } : world.registry }
  }
  // A late upload lands, or the registry confirms that it took nothing.
  if (world.sent[key] !== 'flying') return world
  const { [key]: _, ...rest } = world.sent
  return event.landed ? { ...world, sent: { ...rest, [key]: 'landed' }, registry: { ...world.registry, [key]: 'planned' } } : { ...world, sent: rest }
}

const people = [0, 1] as const, targets = [0, 1] as const
const events: Event[] = [{ type: 'takeover' }, ...people.flatMap((by): Event[] => [{ type: 'promote', by }, ...targets.flatMap((target): Event[] => [
  { type: 'read', by, target, answer: true }, { type: 'read', by, target, answer: false },
  ...(['lands', 'flies', 'refused'] as const).map(outcome => ({ type: 'upload' as const, by, target, outcome })),
  { type: 'settle', by, target, landed: true }, { type: 'settle', by, target, landed: false }])])]
function begin(revision: World['revision'], approved: number[], registry: World['registry'] = {}): World {
  return { writer: 0, revision, approved, channel: 0, registry, sent: {}, known: [['uncertain', 'uncertain'], ['uncertain', 'uncertain']] }
}
const run = (world: World, list: Event[], change?: Rules) => list.reduce((state, event) => step(state, event, change), world)
const read = (by: Publisher, target: Target): Event => ({ type: 'read', by, target, answer: true })
const upload = (by: Publisher, target: Target, outcome: 'lands' | 'flies' | 'refused' = 'lands'): Event => ({ type: 'upload', by, target, outcome })
const settle = (by: Publisher, target: Target, landed: boolean): Event => ({ type: 'settle', by, target, landed })
const finish = (by: Publisher) => [read(by, 0), read(by, 1), upload(by, 0), upload(by, 1), read(by, 0), read(by, 1), { type: 'promote', by } as const]

test('allowed: a changed binary takes its npm bundle along, and a complete release is promoted', () => {
  const links = [{ artifact: 'crate', from: 'binary' }, { artifact: 'npm bundle', from: 'binary' }, { artifact: 'skill', from: 'guide' }]
  assert.deepEqual([...plan(new Set(['binary']), links)], ['binary', 'crate', 'npm bundle'])
  assert.deepEqual([...plan(new Set(['guide']), links)], ['guide', 'skill'])
  assert.equal(run(begin([1, 2], [1]), finish(0)).channel, 1)
})

test('refused: the wrong approval, foreign bytes and a publisher that was replaced', () => {
  assert.deepEqual(run(begin([1, 2], [2]), finish(0)).registry, {})
  // Complete, but its approval has ended.
  assert.equal(run(begin([1, 2], [2], { '1/0': 'planned', '1/1': 'planned' }), finish(0)).channel, 0)
  assert.equal(run(begin([1, 2], [1], { '1/1': 'foreign' }), finish(0)).channel, 0)
  // Publisher 1 is ready to promote, stops, and wakes up after publisher 2 finished.
  const paused = run(begin([1, 2], [1, 2]), finish(0).slice(0, -1))
  assert.equal(run(paused, [{ type: 'takeover' }, ...finish(1), { type: 'promote', by: 0 }]).channel, 2)
})

test('refused: a late upload is not repeated, not even by a new publisher that finds nothing', () => {
  const late = run(begin([1, 1], [1]), [read(0, 0), upload(0, 0, 'flies'), { type: 'takeover' }, read(1, 0)])
  assert.equal(late.known[1][0], 'absent')
  assert.equal(step(late, upload(1, 0)), late)
  // It lands after all, and the new publisher finishes without sending it again.
  assert.equal(run(late, [settle(1, 0, true), ...finish(1)]).channel, 1)
  // If the registry confirms it took nothing, one new upload is allowed.
  assert.equal(rules.maySend(step(late, settle(1, 0, false)), 1, 0), true)
})

test('recovery: a lost npm reply is read back, and a refused npm upload is tried again alone', () => {
  const lost = run(begin([1, 2], [1]), [read(0, 0), read(0, 1), upload(0, 0), upload(0, 1), { type: 'promote', by: 0 }])
  assert.deepEqual([lost.channel, step(lost, upload(0, 1))], [0, lost])
  assert.equal(run(lost, [read(0, 0), read(0, 1), { type: 'promote', by: 0 }]).channel, 1)

  let world = begin([1, 2], [1])
  const attempts = [0, 0]
  for (const event of [read(0, 0), read(0, 1), upload(0, 0), upload(0, 1, 'refused'), read(0, 0), read(0, 1), upload(0, 0), upload(0, 1), read(0, 1), { type: 'promote', by: 0 } as const]) {
    if (event.type === 'upload' && rules.maySend(world, 0, event.target)) attempts[event.target]++
    world = step(world, event)
  }
  assert.deepEqual([attempts, world.channel], [[1, 2], 1])
})

const subsets = <T,>(items: readonly T[]) => Array.from({ length: 2 ** items.length }, (_, bits) => items.filter((_, index) => bits & 1 << index))
function checkPlans(decide: typeof plan) {
  const ids = ['a', 'b', 'c'], pairs = ids.flatMap(artifact => ids.filter(from => from !== artifact).map(from => ({ artifact, from })))
  let plans = 0
  for (const links of subsets(pairs)) for (const changed of subsets(ids)) {
    // The smallest set that holds the changes and leaves out nothing built from it.
    const closed = subsets(ids).filter(set => changed.every(id => set.includes(id)) && links.every(link => !set.includes(link.from) || set.includes(link.artifact)))
    const smallest = ids.filter(id => closed.every(set => set.includes(id)))
    assert.deepEqual([...decide(new Set(changed), links)].sort(), smallest)
    plans++
  }
  return plans
}

test('exhaustive: 512 plans of three artifacts, and every registry answer', () => {
  assert.equal(checkPlans(plan), 2 ** 6 * 2 ** 3)
  const planned = { algorithm: 'sha512', digest: 'x' }
  const answers = [...['sha512', 'sha1'].flatMap(algorithm => ['x', 'y'].map(digest => ({ kind: 'found' as const, algorithm, digest }))),
    { kind: 'absent' as const }, { kind: 'timeout' as const }, { kind: 'malformed' as const }]
  assert.deepEqual(answers.map(answer => classify(planned, answer)), ['verified', 'conflict', 'uncertain', 'uncertain', 'absent', 'uncertain', 'uncertain'])
})

// Follow every event from every reachable state until nothing new appears, so
// the length of a history is not limited.
// Counted by the search. A changed rule changes it, so look at the reason first.
const STATES = 45368
function explore(change: Rules) {
  let states = 0, moves = 0
  // Publisher 2 resumes the same release, brings the next one, or an older one.
  // The registry starts empty, with foreign bytes, or with release 1 complete
  // from an approval that may have ended.
  const starts: World['registry'][] = [{}, { '1/1': 'foreign' }, { '1/0': 'planned', '1/1': 'planned' }]
  for (const revision of [[1, 1], [1, 2], [2, 1]] as const) for (const approved of subsets([1, 2])) for (const registry of starts) {
    const first = begin(revision, approved, registry), queue = [first], known = new Set([JSON.stringify(first)])
    for (const world of queue) {
      states++
      for (const event of events) {
        moves++
        // Judge each decision by the real world, including what no publisher can see.
        if (event.type === 'upload' && change.maySend(world, event.by, event.target)) {
          const key = place(world, event.by, event.target)
          assert.equal(event.by, world.writer, 'sent by a replaced publisher')
          assert.ok(approved.includes(revision[event.by]), 'sent without approval')
          assert.equal(world.registry[key], undefined, 'sent again after it landed')
          assert.equal(world.sent[key], undefined, 'sent again while one is open')
        }
        if (event.type === 'promote' && change.mayPromote(world, event.by)) {
          const goal = revision[event.by]
          assert.equal(event.by, world.writer, 'promoted by a replaced publisher')
          assert.ok(approved.includes(goal), 'promoted without approval')
          assert.ok(targets.every(target => world.registry[goal + '/' + target] === 'planned'), 'promoted with a gap')
          assert.ok(goal >= world.channel, 'promoted an older release')
        }
        const after = step(world, event, change), text = JSON.stringify(after)
        if (!known.has(text)) { known.add(text); queue.push(after) }
      }
      const { writer } = world, goal = revision[writer]
      if (approved.includes(goal) && !targets.some(target => world.registry[goal + '/' + target] === 'foreign')) {
        for (const landed of [true, false]) {
          const settled = run(world, targets.map(target => settle(writer, target, landed)), change)
          assert.equal(run(settled, finish(writer), change).channel, Math.max(goal, world.channel), 'finished at the wrong release')
        }
      }
    }
  }
  return { states, moves }
}

test('exhaustive: every reachable state of two publishers, for histories of any length', () => {
  const { states, moves } = explore(rules)
  assert.equal(moves, states * events.length)
  assert.equal(states, STATES)
})

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  // Releasing only what changed directly.
  assert.throws(() => checkPlans(changed => new Set(changed)), assert.AssertionError)
  // The unchanged rules pass in the same wrapper, so a wrapper alone breaks nothing.
  assert.equal(explore({ ...rules }).states, STATES)
  const seen = (change: (world: World, by: Publisher) => World) => (world: World, by: Publisher) => change(world, by)
  const asWriter = seen((world, by) => ({ ...world, writer: by })), asApproved = seen(world => ({ ...world, approved: [1, 2] }))
  const weaker: [Partial<Rules>, RegExp][] = [
    // Checking authority early, not when the write happens.
    [{ maySend: (world, by, target) => rules.maySend(asWriter(world, by), by, target) }, /sent by a replaced publisher/],
    [{ mayPromote: (world, by) => rules.mayPromote(asWriter(world, by), by) }, /promoted by a replaced publisher/],
    // Skipping the exact approval.
    [{ maySend: (world, by, target) => rules.maySend(asApproved(world, by), by, target) }, /sent without approval/],
    [{ mayPromote: (world, by) => rules.mayPromote(asApproved(world, by), by) }, /promoted without approval/],
    // Taking an empty read as proof, although an upload is still open.
    [{ maySend: (world, by, target) => rules.maySend({ ...world, sent: {} }, by, target) }, /sent again/],
    // Sending without any read, and taking one verified artifact as the release.
    [{ maySend: (world, by, target) => world.writer === by && world.approved.includes(world.revision[by]) && !(place(world, by, target) in world.sent) }, /sent again after it landed/],
    [{ mayPromote: (world, by) => rules.mayPromote({ ...world, known: world.known.map(row => [row[0], row[0]]) as unknown as World['known'] }, by) }, /promoted with a gap/],
    // Trusting the record of an upload instead of reading the bytes back.
    [{ mayPromote: (world, by) => world.writer === by && world.approved.includes(world.revision[by]) && targets.every(target => place(world, by, target) in world.sent) }, /promoted with a gap/],
    // Letting a successor put an older release back.
    [{ mayPromote: (world, by) => rules.mayPromote({ ...world, channel: 0 }, by) }, /an older release|finished at the wrong release/],
    // Never sending again after an open upload, even when nothing was accepted.
    [{ maySend: () => false }, /finished at the wrong release/],
  ]
  for (const [change, reason] of weaker) assert.throws(() => explore({ ...rules, ...change }), { name: 'AssertionError', message: reason })
})
