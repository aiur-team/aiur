import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-27.md, integration/reviews/27-39.md, integration/methods.json (V1-27-B),
// integration/LANDING.md. No code of this owner is merged yet.
// Domain: publish: two seed keys, two builders for the first and one for the second, one host slot that another worker can take, an approval that ends and returns, a deadline for each caller,
// one change of the inputs, two results of a setup, a helper that outlives its launcher, one death for each builder, also just before or after the rename, one damaged file, and every order
// of these actions.
// Restore: a checkout with two own files, one of them in a folder, and every list of up to two files from seventeen kinds, with a right or wrong key, a right or wrong manifest, and open or closed at the start and at the write. Keys: each of nine
// inputs changed or missing.
export const contract = {
  owner: 'BO-27',
  scope: 'Prepare one verified set of setup files for exact build inputs, and give each checkout on the same host its own copy. Without it, normal setup runs.',
  assumptions: [
    'The volume makes a folder exclusively and renames within itself in one step.',
    'BO-28 gives and takes back the host slot. It proves that a builder and its helpers are gone.',
    'The project approved the recipe. Its input list names everything that changes the output.',
    'Digests are computed over the real bytes, and two different contents never share one.',
  ],
  invariants: [
    'A key changes with every build input and never with the order of the lockfiles. A missing input gives no key.',
    'A seed becomes visible only when it is whole, verified, and built from the inputs of its key.',
    'One builder for each key, and never more setups on the host than it has slots. A slow builder and a helper without its launcher keep the lock and the slot.',
    'Nothing is built, shown, used or written while the approval is missing or after the deadline of its own caller. A caller that runs out of time changes nothing for the others. The check comes again right before each of these effects.',
    'A checkout gets only declared, regular files inside its own folder, never over a file or a folder name that is already there, and the copied bytes are the ones that were verified. Otherwise it stays as it was. The answer names each part that is left out.',
    'A change in one checkout never reaches the seed or another checkout.',
  ],
  progress: 'From every reachable state, once helpers without a launcher end and the other worker leaves, each caller gets a seed or the reason for a normal setup, and no lock or slot stays.',
  exclusions: [
    'Whether a seed saves time, CPU or downloads. That needs a measured run with sixteen real checkouts (V1-27-D).',
    'Real copy on write, hard links and power loss on a real volume (live check).',
    'Whether the listed inputs are enough for a real toolchain.',
    'A crash while verified files move into the checkout. BO-26 treats that checkout as interrupted. File names that only some file systems see as equal (live check).',
    'Repair of a damaged seed. Every caller then runs the normal setup.',
    'Removing old seeds, and cleaning a checkout (BO-26).',
  ],
  tickets: {
    'V1-27-A': 'seedKey: sorted lockfiles give one key, each changed input another one, and a missing input is unknown.',
    'V1-27-B': 'step: a lock for the key and a slot for the host come first. Only a whole and verified folder is renamed, and a crash shows nothing.',
    'V1-27-C': 'restoreSeed: verified private copies, or an untouched checkout and the reason.',
    'V1-27-D': 'step and restoreSeed with sixteen checkouts: one setup and sixteen private outputs. The times need a live run.',
  },
} as const

export type Inputs = { project: string, revision: string, locks: readonly { name: string, digest: string }[], recipe: string, toolchain: string, platform: string, arch: string, env: string }
export type WeakerKey = 'keep the lock order' | 'join the fields' | 'only the revision' | 'missing is empty'
/** One key for all inputs of a setup, or unknown. */
export function seedKey(i: Inputs, weaker?: WeakerKey) {
  if (weaker === 'only the revision') return i.revision
  const fields = [i.project, i.revision, i.recipe, i.toolchain, i.platform, i.arch, i.env], locks = i.locks.map(({ name, digest }) => [name, digest])
  const missing = [...fields, ...locks.flat()].some(value => !value) || !locks.length || new Set(locks.map(([name]) => name)).size < locks.length
  if (missing && weaker !== 'missing is empty') return 'unknown input'
  if (weaker !== 'keep the lock order') locks.sort(([a], [b]) => a < b ? -1 : 1)
  return weaker === 'join the fields' ? [...fields, ...locks.flat()].join('') : JSON.stringify([fields, locks])
}

// Bytes sit in a cell, so a shared cell shows up as a leak. later is what a second read of the source returns.
export type Cell = { bytes: string, later?: string }
export type Entry = { path: string, kind: 'file' | 'link' | 'folder of paths' | 'device', digest: string, cell: Cell | null }
export type Seed = { key: string, manifest: string, entries: readonly Entry[] }
export type WeakerRestore = 'any key' | 'any manifest' | 'follow links' | 'any path' | 'trust the bytes' | 'verify before the copy' | 'share the files' | 'write while checking'
  | 'names can reach the prototype' | 'skip a missing file' | 'copy bound folders' | 'do not ask at the start' | 'do not ask before the write' | 'overwrite own files' | 'one name for a file and a folder'
  | 'look only inside the seed' | 'hide what is left out'
// Approved recipe and time left, asked before the work and again before the first write.
export type Open = { atStart: boolean, atWrite: boolean }
const digest = (bytes: string) => 'digest of ' + bytes
const manifestOf = (entries: readonly Entry[]) => digest(JSON.stringify(entries.map(({ path, kind, digest }) => [path, kind, digest])))
// A file may be called __proto__. A plain assignment would not make a file of it.
const put = (folder: Record<string, Cell>, path: string, value: Cell) => Object.defineProperty(folder, path, { value, enumerable: true, writable: true, configurable: true })
/** Copies a verified seed into the checkout, or leaves the checkout untouched. */
export function restoreSeed(inputs: Inputs, seed: Seed | null, manifest: string, checkout: Record<string, Cell>, open: Open, weaker?: WeakerRestore): { skipped: string[] } | { cold: string } {
  const key = seedKey(inputs)
  if (key === 'unknown input') return { cold: key }
  if (!open.atStart && weaker !== 'do not ask at the start') return { cold: 'not open' }
  if (!seed || (seed.key !== key && weaker !== 'any key')) return { cold: 'no seed' }
  if ((seed.manifest !== manifest || manifestOf(seed.entries) !== manifest) && weaker !== 'any manifest') return { cold: 'invalid' }
  const staging: Record<string, Cell> = weaker === 'write while checking' ? checkout : {}, names = new Set<string>(), skipped: string[] = []
  const clash = (a: string, b: string) => a.startsWith(b + '/') || b.startsWith(a + '/')
  for (const { path, kind, digest: expected, cell } of seed.entries) {
    // A folder that contains absolute paths only works where it was built. The caller must make it again.
    if (kind === 'folder of paths' && weaker !== 'copy bound folders') { if (weaker !== 'hide what is left out') skipped.push(path); continue }
    if (kind !== 'file' && weaker !== 'follow links' && weaker !== 'copy bound folders') return { cold: 'invalid' }
    if ((names.has(path) || path.split('/').some(part => ['', '.', '..'].includes(part))) && weaker !== 'any path') return { cold: 'invalid' }
    // A name can be a file or a folder, never both. Work that is already there stays.
    if ([...names].some(name => clash(name, path)) && weaker !== 'one name for a file and a folder') return { cold: 'invalid' }
    if (Object.hasOwn(checkout, path) && weaker !== 'overwrite own files' && weaker !== 'write while checking') return { cold: 'occupied' }
    if (weaker !== 'look only inside the seed' && weaker !== 'write while checking' && Object.keys(checkout).some(name => clash(name, path))) return { cold: 'occupied' }
    names.add(path)
    if (!cell) { if (weaker === 'skip a missing file') continue; return { cold: 'invalid' } }
    const copy = weaker === 'share the files' ? cell : { bytes: weaker === 'verify before the copy' ? cell.later ?? cell.bytes : cell.bytes }
    if (digest(weaker === 'verify before the copy' ? cell.bytes : copy.bytes) !== expected && weaker !== 'trust the bytes') return { cold: 'invalid' }
    if (weaker === 'names can reach the prototype') staging[path] = copy
    else put(staging, path, copy)
  }
  if (!open.atWrite && weaker !== 'do not ask before the write') return { cold: 'not open' }
  for (const [path, copy] of Object.entries(staging)) put(checkout, path, copy)
  return { skipped }
}

// b1 and b2 want key 0, b3 wants key 1.
const wants = [0, 0, 1] as const
type Builder = 'idle' | 'locked' | 'ready' | 'building' | 'built' | 'done' | 'cold' | 'helper left' | 'dead'
type Place = { lock: number | null, staged: null | 'part' | 'whole' | 'wrong', from: 0 | 1, seed: null | 'good' | 'part' | 'wrong' | 'old inputs' | 'damaged', shown: number }
export type State = { builders: readonly Builder[], places: readonly [Place, Place], slot: null | number | 'worker', approved: boolean, late: readonly boolean[], inputs: 0 | 1 }
export type Action = { do: 'ask' | 'take slot' | 'build' | 'publish' | 'dies' | 'helper ends' | 'clear' | 'time ends', by: number, crash?: 'before' | 'after' } | { do: 'finish', by: number,
  result: 'whole' | 'wrong' }
  | { do: 'worker takes slot' | 'worker leaves' | 'approval ends' | 'approval returns' | 'inputs change' | 'damage' }
type Gate = 'approval' | 'deadline' | 'inputs' | 'verification' | 'whole folder'
export type Weaker = 'no lock' | 'break an old lock' | 'build without a slot' | `publish without ${Gate}` | `${'build' | 'use'} without ${'approval' | 'deadline'}` | 'any seed is a hit'
  | 'one deadline for all' | 'a late waiter breaks the lock' | 'clear without proof' | 'clear when the launcher died'
const empty: Place = { lock: null, staged: null, from: 0, seed: null, shown: 0 }
/** The state before the first action. */
export const start: State = { builders: ['idle', 'idle', 'idle'], places: [empty, empty], slot: null, approved: true, late: [false, false, false], inputs: 0 }

/** One action. Undefined means that it cannot happen in this state. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string } | undefined {
  if (!('by' in a)) {
    switch (a.do) {
      case 'worker takes slot': return s.slot === null ? { answer: 'done', state: { ...s, slot: 'worker' } } : undefined
      case 'worker leaves': return s.slot === 'worker' ? { answer: 'done', state: { ...s, slot: null } } : undefined
      case 'approval ends': return s.approved ? { answer: 'done', state: { ...s, approved: false } } : undefined
      case 'approval returns': return s.approved ? undefined : { answer: 'done', state: { ...s, approved: true } }
      // The compiler of the host is replaced. Key 0 no longer describes it.
      case 'inputs change': return s.inputs ? undefined : { answer: 'done', state: { ...s, inputs: 1 } }
      case 'damage': return s.places[0].seed === 'good' ? { answer: 'done', state: { ...s, places: [{ ...s.places[0], seed: 'damaged' }, s.places[1]] } } : undefined
    }
  }
  const { by } = a, key = wants[by], place = s.places[key], me = s.builders[by]
  const to = (answer: string, builder: Builder = me, change?: Partial<Place>, more?: Partial<State>) => ({ answer, state: builder === me && !change && !more ? s : {
    ...s, ...more, builders: s.builders.map((old, i) => i === by ? builder : old), places: s.places.map((old, i) => i === key && change ? { ...old, ...change } : old) as unknown as [Place, Place],
  } })
  // Giving up drops the private folder, the lock and the slot. Nothing was visible.
  const giveUp = (why: string) => to('cold: ' + why, 'cold', { staged: null, ...(place.lock === by && { lock: null }) }, { slot: s.slot === by ? null : s.slot })
  const ended = (effect: 'publish' | 'build' | 'use') => !s.approved && weaker !== `${effect} without approval` ? 'approval' : (weaker === 'one deadline for all' ? s.late.includes(true)
    : s.late[by]) && weaker !== `${effect} without deadline` ? 'timeout' : null
  switch (a.do) {
    case 'time ends': return s.late[by] ? undefined : to('done', me, undefined, { late: s.late.map((late, i) => late || i === by) })
    case 'ask': {
      if (me !== 'idle') return
      const why = ended(place.seed ? 'use' : 'build')
      if (why) return to('cold: ' + why, 'cold', weaker === 'a late waiter breaks the lock' && why === 'timeout' ? { lock: null, staged: null } : undefined)
      if (s.inputs && !key) return to('cold: no seed for these inputs', 'cold')
      if (place.seed === 'good' || (place.seed && weaker === 'any seed is a hit')) return to('hit ' + place.seed, 'done')
      if (place.seed) return to('cold: invalid', 'cold')
      if (place.lock !== null && weaker !== 'no lock' && !(weaker === 'break an old lock' && s.builders[place.lock] === 'building')) return to('busy')
      return to('locked', 'locked', { lock: by, staged: null })
    }
    case 'take slot':
      if (me !== 'locked') return
      return s.slot === null ? to('slot', 'ready', undefined, { slot: by }) : weaker === 'build without a slot' ? to('slot', 'ready') : giveUp('busy')
    case 'build': {
      if (me !== 'ready') return
      const why = ended('build')
      return why ? giveUp(why) : to('building', 'building', { staged: 'part', from: s.inputs })
    }
    case 'finish': return me === 'building' ? to('built', 'built', { staged: a.result }) : undefined
    case 'publish': {
      const early = me === 'building' && weaker === 'publish without whole folder'
      if (me !== 'built' && !early) return
      const why = ended('publish')
      if (why) return giveUp(why)
      // The second key does not depend on this compiler.
      if (!key && (place.from !== 0 || s.inputs) && weaker !== 'publish without inputs') return giveUp('inputs changed')
      if (place.staged === 'wrong' && weaker !== 'publish without verification') return giveUp('invalid')
      const seed = place.staged === 'whole' ? (!key && place.from ? 'old inputs' : 'good') : place.staged!
      if (a.crash) return to('unknown', 'dead', a.crash === 'after' ? { seed, staged: null, shown: place.shown + 1 } : {})
      return to('published', 'done', { seed, staged: null, lock: null, shown: place.shown + 1 }, { slot: s.slot === by ? null : s.slot })
    }
    // A launcher that dies during the setup leaves a helper that still writes.
    case 'dies': return ['locked', 'ready', 'building', 'built'].includes(me) ? to('done', me === 'building' ? 'helper left' : 'dead') : undefined
    case 'helper ends': return me === 'helper left' ? to('done', 'dead') : undefined
    case 'clear': {
      if (place.lock !== by) return
      if (me !== 'dead' && weaker !== 'clear without proof' && !(me === 'helper left' && weaker === 'clear when the launcher died')) return to('still alive')
      return to('cleared', me === 'dead' ? 'cold' : me, { lock: null, staged: null }, { slot: s.slot === by ? null : s.slot })
    }
  }
}

// Written from the promises on what is visible and what really runs. It never calls step.
function broken(before: State, a: Action, after: State, answer: string) {
  const running = after.builders.flatMap((builder, i) => builder === 'building' || builder === 'helper left' ? [i] : [])
  if (new Set(running.map(i => wants[i])).size < running.length) return 'two builders for one key'
  if (running.length + (after.slot === 'worker' ? 1 : 0) > 1) return 'more work than the host has slots'
  for (const n of [0, 1] as const) {
    const was = before.places[n], now = after.places[n]
    if (was.lock !== null && now.lock === null && 'by' in a && a.by !== was.lock) return 'removed the lock of another builder'
    if (now.shown > 1) return 'published twice'
    if (now.shown === was.shown) continue
    if (now.seed === 'part') return 'showed an unfinished folder'
    if (now.seed === 'wrong') return 'showed unverified files'
    if (now.seed === 'old inputs' || (!n && before.inputs)) return 'showed files of other inputs'
    if (!before.approved) return 'published without approval'
    if (!('by' in a) || before.late[a.by]) return 'published too late'
  }
  if (a.do === 'build' && answer === 'building' && !before.approved) return 'built without approval'
  if ('by' in a && answer === 'cold: timeout' && !before.late[a.by]) return 'stopped by the time of another caller'
  if (a.do === 'build' && answer === 'building' && before.late[a.by]) return 'built too late'
  if (answer.startsWith('hit') && a.do === 'ask' && before.places[wants[a.by]].seed !== 'good') return 'hit on a bad seed'
  if (answer.startsWith('hit') && !before.approved) return 'used without approval'
  if (answer.startsWith('hit') && a.do === 'ask' && before.late[a.by]) return 'used too late'
}
const actions: Action[] = [...(['worker takes slot', 'worker leaves', 'approval ends', 'approval returns', 'inputs change', 'damage'] as const).map(name => ({ do: name })),
  ...[0, 1, 2].flatMap((by): Action[] => [
  ...(['ask', 'take slot', 'build', 'publish', 'dies', 'helper ends', 'clear', 'time ends'] as const).map(name => ({ do: name, by })), { do: 'publish', by, crash: 'before' }, { do: 'publish', by,
    crash: 'after' },
    { do: 'finish', by, result: 'whole' },
    { do: 'finish', by, result: 'wrong' },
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
function run(path: Action[], weaker?: Weaker) {
  let state = start
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers }
}
const act = (by: number, ...list: ('ask' | 'take slot' | 'build' | 'publish' | 'dies' | 'helper ends' | 'clear' | 'time ends')[]): Action[] => list.map(name => ({ do: name, by }))
const whole = (by = 0): Action => ({ do: 'finish', by, result: 'whole' })
const inputs: Inputs = { project: 'game', revision: 'A', locks: [{ name: 'pnpm-lock', digest: 'l1' }, { name: 'mix.lock', digest: 'l2' }], recipe: 'install', toolchain: 'node abi 137',
  platform: 'linux', arch: 'x64', env: 'e1' }
const file = (path: string, change: Partial<Entry> = {}): Entry => ({ path, kind: 'file', digest: digest('good'), cell: { bytes: 'good' }, ...change })
const open: Open = { atStart: true, atWrite: true }
const seedOf = (entries: readonly Entry[], key = seedKey(inputs)): Seed => ({ key, manifest: manifestOf(entries), entries })

test('BO-27 allowed: one setup, fifteen hits and sixteen private copies', () => {
  let { state } = run([...act(0, 'ask', 'take slot', 'build'), whole(), ...act(0, 'publish')]), hits = 0
  for (let i = 0; i < 15; i++) {
    const next = step({ ...state, builders: ['idle', 'done', 'idle'] }, { do: 'ask', by: 0 })!
    if (next.answer === 'hit good') hits++
    state = next.state
  }
  assert.deepEqual([hits, state.places[0].shown], [15, 1])
  const seed = seedOf([file('dep/index.js')]), checkouts = Array.from({ length: 16 }, () => ({}) as Record<string, Cell>)
  for (const checkout of checkouts) assert.equal('skipped' in restoreSeed(inputs, seed, seed.manifest, checkout, open), true)
  checkouts[0]['dep/index.js'].bytes = 'edited'
  assert.deepEqual([checkouts.filter(checkout => checkout['dep/index.js'].bytes === 'good').length, seed.entries[0].cell], [15, { bytes: 'good' }])
})

test('BO-27 refused: another compiler, a missing recipe, a full host, a link and a wrong hash', () => {
  assert.equal(seedKey({ ...inputs, locks: inputs.locks.toReversed() }), seedKey(inputs))
  assert.notEqual(seedKey({ ...inputs, toolchain: 'node abi 127' }), seedKey(inputs))
  assert.equal(seedKey({ ...inputs, recipe: '' }), 'unknown input')
  assert.deepEqual(run([{ do: 'worker takes slot' }, ...act(0, 'ask', 'take slot')]).answers.slice(1), ['locked', 'cold: busy'])
  // The approved list and the list in the seed must both match the files.
  const fine = seedOf([file('a')]), swapped = { ...fine, entries: [file('b')] }
  for (const [seed, manifest] of [[swapped, fine.manifest], [{ ...fine, manifest: 'other' }, fine.manifest], [fine, 'other']] as const)
    assert.deepEqual(restoreSeed(inputs, seed, manifest, {}, open), { cold: 'invalid' })
  // dep is a file in one checkout and a folder in the other. The seed uses it in the other way.
  for (const [mine, theirs] of [['dep', 'dep/index.js'], ['dep/x', 'dep']]) {
    const seed = seedOf([file('first'), file(theirs)]), checkout = { [mine]: { bytes: 'work' } }
    assert.deepEqual([restoreSeed(inputs, seed, seed.manifest, checkout, open), checkout], [{ cold: 'occupied' }, { [mine]: { bytes: 'work' } }])
  }
  const bound = seedOf([file('a'), file('venv', { kind: 'folder of paths' })])
  assert.deepEqual(restoreSeed(inputs, bound, bound.manifest, {}, open), { skipped: ['venv'] })
  // Two different keys still share the one slot.
  assert.deepEqual(run([...act(0, 'ask', 'take slot', 'build'), ...act(2, 'ask', 'take slot')]).answers.slice(-2), ['locked', 'cold: busy'])
  for (const bad of [file('dep', { kind: 'link' }), file('../sibling/dep'), file('/etc/dep'), file('dep', { cell: { bytes: 'other' } }), file('dep', { cell: null })]) {
    const seed = seedOf([file('first'), bad]), checkout = { mine: { bytes: 'work' } }
    assert.deepEqual([restoreSeed(inputs, seed, seed.manifest, checkout, open), checkout], [{ cold: 'invalid' }, { mine: { bytes: 'work' } }])
  }
})

test('BO-27 recovery: a builder that dies before the rename shows nothing and blocks its key only until its end is proven', () => {
  const crash: Action[] = [...act(0, 'ask', 'take slot', 'build'), whole(), { do: 'publish', by: 0, crash: 'before' }, ...act(1, 'ask')]
  assert.deepEqual([run(crash).answers.slice(-2), run(crash).state.places[0].seed], [['unknown', 'busy'], null])
  const { answers, state } = run([...crash, ...act(0, 'clear'), ...act(1, 'ask', 'take slot', 'build'), whole(1), ...act(1, 'publish')])
  assert.deepEqual([answers.at(-1), state.places[0].shown], ['published', 1])
  // The rename happened and only the reply was lost. The next caller uses the seed.
  assert.equal(run([...act(0, 'ask', 'take slot', 'build'), whole(), { do: 'publish', by: 0, crash: 'after' }, ...act(1, 'ask')]).answers.at(-1), 'hit good')
  // The launcher died, but its helper still writes. The next builder waits for the end of the helper.
  assert.deepEqual(run([...act(0, 'ask', 'take slot', 'build', 'dies', 'clear'), ...act(1, 'ask'), ...act(0, 'helper ends', 'clear'), ...act(1, 'ask')]).answers.slice(-5), ['still alive',
    'busy', 'done', 'cleared', 'locked'])
  // b2 waits for the seed of b1 and runs out of time. It goes on with a normal setup, and b1 still publishes.
  const waits = [...act(0, 'ask', 'take slot', 'build'), ...act(1, 'ask', 'time ends', 'ask'), whole(), ...act(0, 'publish')]
  assert.deepEqual([run(waits).answers.slice(3), run(waits, 'one deadline for all').answers.at(-1)], [['busy', 'done', 'cold: timeout', 'built', 'published'], 'cold: timeout'])
  // The other way round: b1 runs out of time and gives up. b2 still has time and builds.
  assert.deepEqual(run([...act(0, 'ask', 'take slot', 'build'), whole(), ...act(1, 'ask'), ...act(0, 'time ends', 'publish'), ...act(1, 'ask', 'take slot', 'build'), whole(1), ...act(1, 'publish')])
    .answers.slice(4), ['busy', 'done', 'cold: timeout', 'locked', 'slot', 'building', 'built', 'published'])
  // The approval ends after the setup and before the rename.
  assert.deepEqual([run([...act(0, 'ask', 'take slot', 'build'), whole(), { do: 'approval ends' }, ...act(0, 'publish')]).answers.at(-1)], ['cold: approval'])
  // A slow builder is not a dead builder.
  assert.deepEqual(run([...act(0, 'ask', 'take slot', 'build', 'clear'), ...act(1, 'ask')]).answers.slice(-2), ['still alive', 'busy'])
  assert.deepEqual(run([...act(0, 'ask', 'take slot', 'build'), whole(), { do: 'inputs change' }, ...act(0, 'publish'), ...act(1, 'ask')]).answers.slice(-2),
    ['cold: inputs changed', 'cold: no seed for these inputs'])
})

function badKeys(weaker?: WeakerKey) {
  const names = ['project', 'revision', 'recipe', 'toolchain', 'platform', 'arch', 'env'] as const, first = seedKey(inputs, weaker), faults: string[] = []
  for (const name of names) {
    if (seedKey({ ...inputs, [name]: inputs[name] + '2' }, weaker) === first) faults.push('same key for another ' + name)
    if (seedKey({ ...inputs, [name]: '' }, weaker) !== 'unknown input') faults.push('key without ' + name)
  }
  const [a, b] = inputs.locks
  if (seedKey({ ...inputs, locks: [b, a] }, weaker) !== first) faults.push('order of lockfiles')
  for (const locks of [[], [a, a], [a, { ...b, digest: '' }], [a, { ...b, name: '' }]]) if (seedKey({ ...inputs, locks }, weaker) !== 'unknown input') faults.push('key without a lockfile')
  for (const locks of [[a], [a, { ...b, digest: 'l3' }], [a, { ...b, name: 'other' }], [{ ...a, digest: b.digest }, { ...b, digest: a.digest }]]) if (seedKey({ ...inputs, locks },
    weaker) === first) faults.push('same key for other lockfiles')
  // Moving a letter from one field to the next gives other inputs.
  if (seedKey({ ...inputs, project: 'gam', revision: 'eA' }, weaker) === first) faults.push('two inputs share a key')
  return faults
}
test('BO-27 bounded: every single change of the build inputs', () => {
  assert.deepEqual(badKeys(), [])
  const expected: Record<WeakerKey, string> = { 'keep the lock order': 'order of lockfiles', 'join the fields': 'two inputs share a key', 'only the revision': 'same key for another toolchain',
    'missing is empty': 'key without recipe' }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(badKeys(weaker as WeakerKey).includes(fault), weaker)
})

function restores(weaker?: WeakerRestore) {
  const kinds = (): Entry[] => [file('a'), file('b'), file('a', { cell: { bytes: 'good', later: 'bad' } }), file('b', { cell: { bytes: 'bad' } }),
    file('b', { cell: { bytes: 'bad', later: 'good' } }), file('a', { cell: null }), file('a', { kind: 'link' }),
    file('../x'), file('/x'), file('b//c'), file('out', { kind: 'folder of paths' }), file('mine'), file('a/b'), file('b', { kind: 'device' }), file('__proto__'), file('mine/x'), file('own')]
  const faults = new Set<string>(), counts: Record<string, number> = {}
  for (let i = -1; i < 17; i++) for (let j = -1; j < 17; j++) for (const keyFits of [true, false]) for (const manifestFits of [true, false]) for (const atStart of [true,
    false]) for (const atWrite of [true, false]) {
    if (i < 0 && j >= 0) continue
    const entries = [i, j].filter(n => n >= 0).map(n => kinds()[n]), seed = seedOf(entries, keyFits ? undefined : 'other'), checkout: Record<string, Cell> = { mine: { bytes: 'work' },
      'own/x': { bytes: 'work' } }
    const result = restoreSeed(inputs, seed, manifestFits ? seed.manifest : 'other', checkout, { atStart, atWrite }, weaker), name = 'skipped' in result ? 'restored' : result.cold
    counts[name] = (counts[name] ?? 0) + 1
    // Look only at the folder afterwards, and at the seed after an edit.
    const added = Object.keys(checkout).filter(path => path !== 'mine' && path !== 'own/x')
    if (checkout.mine.bytes !== 'work' || checkout['own/x'].bytes !== 'work') faults.add('own work changed')
    if ('cold' in result) {
      if (added.length) faults.add('half a restore')
      const plain = entries.every(entry => (['a', 'b'].includes(entry.path) && entry.kind === 'file' && entry.cell?.bytes === 'good') || entry.path === 'out')
      if (plain && new Set(entries.map(entry => entry.path)).size === entries.length && keyFits && manifestFits && atStart && atWrite) faults.add('needless cold start')
      continue
    }
    if (!keyFits || !manifestFits) faults.add('files of another build')
    if (!atStart) faults.add('started when it was closed')
    if (!atWrite) faults.add('wrote when it was closed')
    // Every folder above a file must not be a file itself.
    const above = Object.keys(checkout).flatMap(path => path.split('/').slice(0, -1).map((_, n, parts) => parts.slice(0, n + 1).join('/')))
    if (above.some(folder => Object.hasOwn(checkout, folder))) faults.add('one name is a file and a folder')
    if (result.skipped.length !== entries.filter(entry => entry.path === 'out' && !added.includes('out')).length) faults.add('missing part not named')
    if (added.some(path => !['a', 'b', 'a/b', 'out', '__proto__', 'mine/x', 'own'].includes(path))) faults.add('file outside the checkout')
    if (added.includes('out')) faults.add('folder with foreign paths')
    if (entries.some(entry => entry.kind === 'link' || entry.kind === 'device')) faults.add('followed a link')
    if (added.some(path => checkout[path].bytes !== 'good')) faults.add('wrong bytes')
    if (entries.some(entry => entry.kind === 'file' && !added.includes(entry.path))) faults.add('missing file')
    for (const path of added) checkout[path].bytes = 'edited'
    if (entries.some(entry => entry.cell?.bytes === 'edited')) faults.add('edit reached the seed')
  }
  return { faults: [...faults], counts }
}
test('BO-27 bounded: every small seed that a checkout can meet', () => {
  assert.deepEqual(restores(), { faults: [], counts: { restored: 32, 'not open': 2488, invalid: 1020, 'no seed': 1228, occupied: 144 } })
  const expected: Record<WeakerRestore, string> = {
    'any key': 'files of another build', 'any manifest': 'files of another build', 'follow links': 'followed a link', 'any path': 'file outside the checkout', 'trust the bytes': 'wrong bytes',
      'verify before the copy': 'wrong bytes',
    'share the files': 'edit reached the seed', 'write while checking': 'half a restore', 'skip a missing file': 'missing file', 'copy bound folders': 'folder with foreign paths',
      'do not ask at the start': 'started when it was closed', 'do not ask before the write': 'wrote when it was closed', 'overwrite own files': 'own work changed',
      'look only inside the seed': 'one name is a file and a folder', 'hide what is left out': 'missing part not named', 'names can reach the prototype': 'missing file',
        'one name for a file and a folder': 'one name is a file and a folder',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(restores(weaker as WeakerRestore).faults.includes(fault), weaker)
})

test('BO-27 bounded: every reachable state of three builders, two keys and one slot', () => {
  const { states, steps, answers, found } = all()
  assert.deepEqual(found, [])
  assert.deepEqual([states, steps], [40_960, 259_424])
  for (const outcome of ['ask locked', 'ask busy', 'ask hit good', 'ask cold: invalid', 'ask cold: timeout', 'take slot cold: busy', 'build cold: approval', 'publish published',
    'publish unknown', 'publish cold: invalid', 'publish cold: inputs changed',
    'publish cold: timeout', 'clear cleared', 'clear still alive']) assert.ok(answers.has(outcome), outcome)
})

test('BO-27 bounded: from every reachable state each caller comes to an end', () => {
  const ends = new Set<string>()
  let count = 0
  for (const from of all().reached) {
    let state = from
    const next = (action: Action) => { state = step(state, action)?.state ?? state }
    next({ do: 'worker leaves' })
    for (const by of [0, 1, 2]) for (const action of act(by, 'helper ends', 'clear')) next(action)
    for (const by of [0, 1, 2, 0, 1, 2]) for (const action of [...act(by, 'ask', 'take slot', 'build'), whole(by), ...act(by, 'publish')]) next(action)
    for (const builder of state.builders) ends.add(builder)
    assert.deepEqual([state.slot, state.places[0].lock, state.places[1].lock], [null, null, null], JSON.stringify(from))
    count++
  }
  assert.deepEqual([count, [...ends].sort()], [40_960, ['cold', 'done']])
})

test('BO-27 negative control: each weaker builder breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'no lock': 'published twice', 'break an old lock': 'removed the lock of another builder', 'use without approval': 'used without approval', 'use without deadline': 'used too late',
      'build without a slot': 'more work than the host has slots',
      'publish without approval': 'published without approval', 'publish without deadline': 'published too late',
    'publish without inputs': 'showed files of other inputs', 'publish without verification': 'showed unverified files', 'publish without whole folder': 'showed an unfinished folder',
      'build without approval': 'built without approval',
    'build without deadline': 'built too late', 'any seed is a hit': 'hit on a bad seed', 'one deadline for all': 'stopped by the time of another caller',
    'a late waiter breaks the lock': 'removed the lock of another builder', 'clear without proof': 'two builders for one key',
      'clear when the launcher died': 'two builders for one key',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.includes(fault), weaker)
  // Without the checks the second worker gets half of the files and believes that setup is done.
  const half = [...act(0, 'ask', 'take slot', 'build', 'publish'), ...act(1, 'ask')]
  assert.equal(step(run(half.slice(0, 3)).state, half[3]), undefined)
  assert.equal(run(half.slice(0, 4), 'publish without whole folder').state.places[0].seed, 'part')
})
