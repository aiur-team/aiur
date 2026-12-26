import assert from 'node:assert/strict'
import test from 'node:test'

// Release Automation. A model of its decisions, not a check of shipped code.
// Sources: components/BO-43.md, reviews V1-43-A to V1-43-D, the V1-43-C row of
// methods.json, and the "Boundary check" that pauses publisher A.
// Domains: every build graph of three artifacts with every set of changes; every
// registry answer; every reachable state of two publishers, two required
// artifacts, four approvals, three successions and three starting registries.
export const contract = {
  owner: 'BO-43',
  scope: 'Which artifacts a change releases, what a registry answer proves, when an upload may be sent again, and when a channel may move.',
  assumptions: [
    'The declared build links are complete. An undeclared link is not detected.',
    'A registry read names exact bytes, and a published version can never change.',
    'The channel accepts a write only from the current publisher, or one publisher does all promotions. Without that, promotion is withheld.',
    'An upload has landed or failed before a later read. A write that lands after a read found nothing is outside this model.',
  ],
  invariants: [
    'The plan holds exactly the changed artifacts and everything built from them.',
    'Only a read that names the exact bytes verifies a target. Silence never proves absence.',
    'An upload is sent only for an artifact that is really missing, and only by the current publisher.',
    'A new publisher reads every target again after it takes over. An earlier read allows no upload.',
    'A channel moves only to an approved revision whose every required artifact is in the registry with the planned bytes.',
    'A replaced publisher never moves the channel, and the channel never goes back.',
  ],
  progress: 'From every reachable state, the current publisher of an approved release without foreign bytes can finish it once reads and uploads succeed.',
  exclusions: [
    'Whether a change is major, minor or patch. A person judges that.',
    'Where a release is installed or rolled back (BO-57), and which files a skill bundle holds (BO-41).',
    'Real registries, checksums and locks. Those need live evidence.',
  ],
  tickets: {
    'V1-43-A': 'plan: changed inputs reach every artifact built from them, and nothing else.',
    'V1-43-B': 'classify: verified, absent, conflict or uncertain. A timeout is uncertain.',
    'V1-43-C': 'step: no repeated upload, no promotion with a gap, and no late write by a replaced publisher.',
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
  registry: Record<string, 'planned' | 'foreign'>
  // What each publisher has learned so far.
  known: readonly [readonly [Known, Known], readonly [Known, Known]]
}
export type Event = { type: 'takeover' } | { type: 'read', by: Publisher, target: Target, answer: boolean }
  | { type: 'upload', by: Publisher, target: Target, outcome: 'confirmed' | 'reply lost' | 'failed' } | { type: 'promote', by: Publisher }

const place = (world: World, by: Publisher, target: Target) => world.revision[by] + '/' + target
function learn(world: World, by: Publisher, target: Target, known: Known): World {
  const next = world.known.map((row, who) => row.map((old, which) => who === by && which === target ? known : old))
  return { ...world, known: next as unknown as World['known'] }
}

export function step(world: World, event: Event): World {
  // Anything read before the takeover can be out of date, because the previous
  // publisher was still allowed to upload. Read it all again.
  if (event.type === 'takeover') return learn(learn({ ...world, writer: 1 }, 1, 0, 'uncertain'), 1, 1, 'uncertain')
  const { by } = event
  if (event.type === 'read') {
    const held = world.registry[place(world, by, event.target)]
    return learn(world, by, event.target, !event.answer ? 'uncertain' : !held ? 'absent' : held === 'planned' ? 'verified' : 'conflict')
  }
  if (event.type === 'upload') {
    if (world.writer !== by || world.known[by][event.target] !== 'absent' || !world.approved.includes(world.revision[by])) return world
    if (event.outcome === 'failed') return world
    const sent = { ...world, registry: { ...world.registry, [place(world, by, event.target)]: 'planned' as const } }
    // Even a confirmed upload is read back before it counts.
    return learn(sent, by, event.target, 'uncertain')
  }
  const revision = world.revision[by]
  return world.writer === by && world.approved.includes(revision) && world.known[by].every(known => known === 'verified') && revision >= world.channel
    ? { ...world, channel: revision } : world
}

const people = [0, 1] as const, targets = [0, 1] as const
const events: Event[] = [{ type: 'takeover' }, ...people.flatMap((by): Event[] => [{ type: 'promote', by }, ...targets.flatMap((target): Event[] => [
  { type: 'read', by, target, answer: true }, { type: 'read', by, target, answer: false },
  ...(['confirmed', 'reply lost', 'failed'] as const).map(outcome => ({ type: 'upload' as const, by, target, outcome }))])])]
function begin(revision: World['revision'], approved: number[], registry: World['registry'] = {}): World {
  return { writer: 0, revision, approved, channel: 0, registry, known: [['uncertain', 'uncertain'], ['uncertain', 'uncertain']] }
}
const run = (world: World, list: Event[]) => list.reduce(step, world)
const read = (by: Publisher, target: Target): Event => ({ type: 'read', by, target, answer: true })
const upload = (by: Publisher, target: Target, outcome: 'confirmed' | 'reply lost' | 'failed' = 'confirmed'): Event => ({ type: 'upload', by, target, outcome })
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

test('refused: a read from before the takeover allows no upload', () => {
  // Publisher 2 sees the crate missing, then publisher 1 uploads it and stops.
  const early = run(begin([1, 1], [1]), [read(1, 0), read(0, 0), upload(0, 0), { type: 'takeover' }])
  assert.equal(step(early, upload(1, 0)), early)
  assert.equal(run(early, finish(1)).channel, 1)
})

test('recovery: a lost npm reply is read back, and a failed npm upload is tried again alone', () => {
  const lost = run(begin([1, 2], [1]), [read(0, 0), read(0, 1), upload(0, 0), upload(0, 1, 'reply lost'), { type: 'promote', by: 0 }])
  assert.deepEqual([lost.channel, step(lost, upload(0, 1))], [0, lost])
  assert.equal(run(lost, [read(0, 0), read(0, 1), { type: 'promote', by: 0 }]).channel, 1)

  let world = begin([1, 2], [1])
  const attempts = [0, 0]
  for (const event of [read(0, 0), read(0, 1), upload(0, 0), upload(0, 1, 'failed'), read(0, 0), read(0, 1), upload(0, 0), upload(0, 1), read(0, 1), { type: 'promote', by: 0 } as const]) {
    if (event.type === 'upload' && world.known[0][event.target] === 'absent') attempts[event.target]++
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
const STATES = 5920
function explore(next: typeof step) {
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
        const after = next(world, event), label = JSON.stringify({ world, event })
        moves++
        for (const key of new Set([...Object.keys(world.registry), ...Object.keys(after.registry)])) {
          if (world.registry[key] === after.registry[key]) continue
          // Nothing is overwritten, and a replaced or unapproved publisher sends nothing.
          assert.ok(world.registry[key] === undefined && event.type === 'upload' && event.by === world.writer && approved.includes(world.revision[event.by]), label)
        }
        if (event.type === 'upload' && after !== world) assert.notDeepEqual(world.registry, after.registry, label)
        if (after.channel !== world.channel) {
          assert.ok(event.type === 'promote' && event.by === world.writer && after.channel > world.channel, label)
          assert.ok(approved.includes(after.channel) && targets.every(target => world.registry[after.channel + '/' + target] === 'planned'), label)
        }
        const text = JSON.stringify(after)
        if (!known.has(text)) { known.add(text); queue.push(after) }
      }
      const { writer } = world, goal = revision[writer]
      if (approved.includes(goal) && !targets.some(target => world.registry[goal + '/' + target] === 'foreign')) {
        assert.equal(finish(writer).reduce(next, world).channel, Math.max(goal, world.channel), JSON.stringify(world))
      }
    }
  }
  return { states, moves }
}

test('exhaustive: every reachable state of two publishers, for histories of any length', () => {
  const { states, moves } = explore(step)
  assert.equal(moves, states * events.length)
  assert.equal(states, STATES)
})

test('negative control: each check catches a real weaker rule', () => {
  const caught = (run: () => unknown) => assert.throws(run, assert.AssertionError)
  // Releasing only what changed directly.
  caught(() => checkPlans(changed => new Set(changed)))
  const pretend = (change: (world: World, event: Event) => World): typeof step => (world, event) => {
    const after = step(change(world, event), event)
    return { ...after, writer: event.type === 'takeover' ? after.writer : world.writer, approved: world.approved }
  }
  // Checking authority early, not when the write happens.
  caught(() => explore(pretend((world, event) => event.type === 'promote' ? { ...world, writer: event.by } : world)))
  caught(() => explore(pretend((world, event) => event.type === 'upload' ? { ...world, writer: event.by } : world)))
  // Promoting without the exact approval.
  caught(() => explore(pretend((world, event) => event.type === 'promote' ? { ...world, approved: [1, 2] } : world)))
  // Acting after a takeover on what was read before it.
  caught(() => explore((world, event) => event.type === 'takeover' ? { ...world, writer: 1 } : step(world, event)))
  // Taking silence as absence, and one verified artifact as the whole release.
  caught(() => explore((world, event) => event.type === 'read' && !event.answer ? learn(world, event.by, event.target, 'absent') : step(world, event)))
  caught(() => explore((world, event) => event.type === 'promote' && world.writer === event.by && world.known[event.by][0] === 'verified'
    && world.approved.includes(world.revision[event.by]) ? { ...world, channel: Math.max(world.channel, world.revision[event.by]) } : step(world, event)))
})
