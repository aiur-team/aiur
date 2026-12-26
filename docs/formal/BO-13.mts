import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-13.md, integration/reviews/01-13.md (V1-13-A to D),
// integration/HOST-CAPACITY.md, integration/HARNESS.md, components/agent-sandbox/src/profile.ts, binding.ts and cleanup.ts.
// Domain of the run: one slot on one host, one restart, grants 1/1 and 1/2 before it and 2/1 after it (written boot/grant), two attempts,
// one parent and one helper in each tree, controls that can weaken and return, an end of each binding, lost starts, lost reads, every order.
// Domain of the profile: a local or hosted target, each limit asked for or left out, three controls with three values and three covers, two controls with two covers.
export const contract = {
  owner: 'BO-13',
  scope: 'One isolated worker tree on one host slot, from the check of its controls to the one release of that slot.',
  assumptions: [
    'The host itself reports the effective controls and how far each one reaches. An advertisement is not a report.',
    'Checking a binding and marking it as used is one durable step on the host.',
    'The host counts every process of a tree. After it seals a tree, nothing can start or join there, also not a late start.',
    'A restart ends every process of the earlier boot. Grant numbers can begin again after it.',
  ],
  invariants: [
    'A worker starts only if every requested control covers the whole tree with exactly the requested value.',
    'One binding starts at most one worker, only for the attempt that holds its grant, and only on the boot that issued it.',
    'While any process of a tree lives, its slot stays reserved.',
    'A slot is released once, by proof about its own boot and grant, made while that grant held the slot. Any other proof releases nothing.',
    'An attempt whose worker may be running is told so, also after the binding ended or the controls changed.',
    'A cleanup that cannot be read is unknown. It never means empty.',
  ],
  progress: 'On the same boot, once the host answers and the processes exit, sealing, counting and releasing frees the slot from every reachable state.',
  exclusions: [
    'A slot that was reserved without a saved proof when the host restarted. No new count can exist for the old boot, so it stays reserved until its owner (BO-28) settles it. A proof that was saved before the restart still releases it once. Tests show both.',
    'Controls that weaken while a worker runs. The host must keep them (live check of each profile).',
    'Whether a value such as a byte count is well formed. The merged code refuses zero and text that is not a number.',
    'Processes that escape the host count, and network rules inside an approved list.',
    'Hosted cleanup receipts. Completion at a provider never releases a local slot.',
  ],
  tickets: {
    'V1-13-A': 'prepare and unmet: a control that covers only one command is named as unmet. A full match on one identity and before its end is bound.',
    'V1-13-B': 'step bind and arrive: another boot, attempt or grant is stale with no start. The right attempt starts one worker once.',
    'V1-13-C': 'step observe and release: a living helper keeps the slot, a repeated proof releases once, a proof from another boot or grant releases nothing.',
    'V1-13-D': 'qualify: only real observations of parent, helper and a fresh reader qualify a host. That live evidence is still needed for each profile.',
  },
} as const

type Cover = 'tree' | 'command'
// Only these two can be left out, and only when a hosted service says that it has no such control.
type Omittable = 'memory' | 'cpu'
const controls = ['access', 'network', 'memory', 'cpu', 'deadline'] as const
export type Control = typeof controls[number]
export type Limits = Partial<Record<Control, string>>
export type Target = { local: boolean, wants: Limits, effective: Limits, covers: Partial<Record<Control, Cover>>, optional: readonly Omittable[] }

// The controls that this host does not enforce as asked. Empty means the profile fits.
export function unmet({ local, wants, effective, covers, optional }: Target): Control[] {
  return controls.filter(control => {
    if (wants[control] === undefined) return local || (control !== 'memory' && control !== 'cpu') || !optional.includes(control) || effective[control] !== undefined
    return effective[control] !== wants[control] || covers[control] !== 'tree'
  })
}

const identity = ['host', 'boot', 'grant', 'binding', 'workspace', 'policy'] as const
export type Identity = Partial<Record<typeof identity[number], string>>
// The whole check, made before the transfer and again on the host. The binding and the work each have an end, and the earlier one counts.
export function prepare(target: Target, asked: Identity, seen: Identity, now: number, ends: { binding?: number, work?: number }) {
  const until = ends.binding === undefined || ends.work === undefined ? NaN : Math.min(ends.binding, ends.work)
  if (!(now < until) || identity.some(part => asked[part] === undefined || asked[part] !== seen[part])) return 'stale'
  const fields = unmet(target)
  return fields.length ? { unsupported: fields } : { until }
}

const keys = ['1/1', '1/2', '2/1'] as const
export type Key = typeof keys[number]
type Attempt = 'a1' | 'a2'
const owner: Record<Key, Attempt> = { '1/1': 'a1', '1/2': 'a2', '2/1': 'a2' }
type Tree = {
  // What the host saved, and what is really there.
  usedBy: Attempt | null, sent: number, sealed: boolean, parent: boolean, helper: boolean, starts: number
  // A saved proof that this tree was empty, and how often it freed a slot.
  proof: boolean, frees: number
}
export type State = { boot: '1' | '2', weak: boolean, ended: boolean, slot: { key: Key, held: boolean }, trees: Record<Key, Tree> }
export type Action =
  | { do: 'bind', key: Key, attempt: Attempt } | { do: 'observe', key: Key, readable: boolean }
  | { do: 'arrive' | 'lose' | 'fork' | 'parentExits' | 'helperExits' | 'seal' | 'release', key: Key }
  | { do: 'controls' | 'end' | 'restart' | 'grant' }
export type Weaker = 'the parent is enough' | 'count without a seal' | 'unreadable means empty' | 'ignore the boot' | 'ignore the grant' |
  'any attempt may bind' | 'start again after silence' | 'fall back to weaker controls' | 'check the end first' | 'an accepted start has no end' | 'any grant can be counted'
const none: Tree = { usedBy: null, sent: 0, sealed: false, parent: false, helper: false, starts: 0, proof: false, frees: 0 }
export const start: State = { boot: '1', weak: false, ended: false, slot: { key: '1/1', held: true }, trees: { '1/1': none, '1/2': none, '2/1': none } }

export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string } | undefined {
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: { ...s, ...change } })
  switch (a.do) {
    case 'controls': return to('done', { weak: !s.weak })
    case 'end': return s.ended ? undefined : to('done', { ended: true })
    case 'grant': {
      const key = s.boot === '2' ? '2/1' : '1/2'
      return s.slot.held || s.slot.key === key ? undefined : to('done', { slot: { key, held: true }, ended: false })
    }
    case 'restart': {
      if (s.boot === '2') return
      // The record of use is gone too. The boot alone must stop an old start.
      const gone = (tree: Tree) => ({ ...tree, usedBy: null, sealed: false, parent: false, helper: false })
      return to('done', { boot: '2', trees: { '1/1': gone(s.trees['1/1']), '1/2': gone(s.trees['1/2']), '2/1': s.trees['2/1'] } })
    }
  }
  const { key } = a, tree = s.trees[key], [boot, grant] = key.split('/')
  const save = (answer: string, next: Partial<Tree>, change: Partial<State> = {}) => to(answer, { ...change, trees: { ...s.trees, [key]: { ...tree, ...next } } })
  const here = boot === s.boot || weaker === 'ignore the boot'
  const enforced = !s.weak || weaker === 'fall back to weaker controls'
  const [slotBoot, slotGrant] = s.slot.key.split('/')
  const mySlot = s.slot.held && (slotBoot === boot || weaker === 'ignore the boot') && (slotGrant === grant || weaker === 'ignore the grant')
  const active = (s.slot.held && s.slot.key === key) || weaker === 'any grant can be counted'
  switch (a.do) {
    case 'bind': {
      if (weaker === 'check the end first' && s.ended) return to('stale')
      if (tree.usedBy === a.attempt && weaker !== 'start again after silence') return to('already used')
      if (!here || !mySlot || s.ended || (owner[key] !== a.attempt && weaker !== 'any attempt may bind')) return to('stale')
      if (!enforced) return to('unsupported')
      if (tree.usedBy && tree.usedBy !== a.attempt) return to('used by another')
      return save('sent', { usedBy: a.attempt, sent: tree.sent + 1 })
    }
    case 'arrive':
      if (!tree.sent) return
      if (!here || tree.sealed || !enforced || (s.ended && weaker !== 'an accepted start has no end')) return save('refused', { sent: tree.sent - 1 })
      return save('started', { sent: tree.sent - 1, parent: true, starts: tree.starts + 1 })
    case 'lose': return tree.sent ? save('silence', { sent: tree.sent - 1 }) : undefined
    case 'fork': return tree.parent && !tree.helper && !tree.sealed ? save('done', { helper: true }) : undefined
    case 'parentExits': return tree.parent ? save('done', { parent: false }) : undefined
    case 'helperExits': return tree.helper ? save('done', { helper: false }) : undefined
    // Only the tree of the grant that holds the slot now. A count before the grant would be no proof of its end.
    case 'seal': return boot !== s.boot ? to('cleanup unknown') : active ? save('sealed', { sealed: true }) : to('stale')
    case 'observe': {
      if (!a.readable || boot !== s.boot) return weaker === 'unreadable means empty' ? save('empty', { proof: true }) : to('cleanup unknown')
      if (!active) return to('stale')
      const empty = !tree.parent && (!tree.helper || weaker === 'the parent is enough')
      return empty && (tree.sealed || weaker === 'count without a seal') ? save('empty', { proof: true }) : to('still open')
    }
    case 'release':
      if (!tree.proof) return to('no proof')
      if (mySlot) return save('released', { frees: tree.frees + 1 }, { slot: { ...s.slot, held: false } })
      return to(tree.frees ? 'released' : 'cleanup unknown')
  }
}

const actions: Action[] = [...(['controls', 'end', 'restart', 'grant'] as const).map(name => ({ do: name })), ...keys.flatMap((key): Action[] => [
  { do: 'bind', key, attempt: 'a1' }, { do: 'bind', key, attempt: 'a2' }, { do: 'observe', key, readable: true }, { do: 'observe', key, readable: false },
  ...(['arrive', 'lose', 'fork', 'parentExits', 'helperExits', 'seal', 'release'] as const).map(name => ({ do: name, key }))])]

// Written from the promises, on the processes that really live and the slot they need. It never calls step.
function broken(before: State, a: Action, after: State, answer: string) {
  if (before.slot.held && !after.slot.held && !('key' in a && a.key === before.slot.key)) return 'slot of another tree released'
  for (const key of keys) {
    const old = before.trees[key], now = after.trees[key]
    if ((now.parent || now.helper) && !(after.slot.held && after.slot.key === key)) return 'worker without a slot'
    if (now.starts + now.sent > 1) return 'two workers'
    if (now.starts > old.starts && before.ended) return 'start after the end'
    if (now.starts > old.starts && before.weak) return 'worker without its controls'
    if (now.starts > old.starts && !key.startsWith(after.boot + '/')) return 'start from an old boot'
    if (now.sent > old.sent && now.usedBy !== owner[key]) return 'worker of another attempt'
    if (now.frees > 1) return 'released twice'
    if (now.proof && !old.proof && !(before.slot.held && before.slot.key === key)) return 'proof for another grant'
  }
  if (a.do === 'bind' && a.attempt === owner[a.key]) {
    const mine = before.trees[a.key]
    if ((mine.parent || mine.helper) && answer !== 'already used') return 'running worker hidden'
  }
}

function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state, next.answer), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { reached: queue, steps, answers, found }
    if (!fault && !seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { reached: queue, steps, answers, found }
}

function run(path: Action[], weaker?: Weaker, from = start) {
  let state = from
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers, last: answers.at(-1) }
}
const full: Limits = { access: 'read', network: 'none', memory: '1000', cpu: '500', deadline: '9' }
const wholeTree = { access: 'tree', network: 'tree', memory: 'tree', cpu: 'tree', deadline: 'tree' } as const
const key = '1/1'
const bind: Action = { do: 'bind', key, attempt: 'a1' }, working: Action[] = [bind, { do: 'arrive', key }, { do: 'fork', key }]
const look: Action = { do: 'observe', key, readable: true }
const cleaned: Action[] = [...working, { do: 'seal', key }, { do: 'parentExits', key }, { do: 'helperExits', key }, look, { do: 'release', key }]

test('BO-13 allowed: a matching host starts one worker, and its last helper frees the slot once', () => {
  assert.deepEqual(unmet({ local: true, wants: full, effective: full, covers: wholeTree, optional: [] }), [])
  assert.deepEqual(unmet({ local: true, wants: full, effective: full, covers: { ...wholeTree, memory: 'command' }, optional: [] }), ['memory'])
  const { answers, state } = run([...cleaned, { do: 'release', key }])
  assert.deepEqual(answers, ['sent', 'started', 'done', 'sealed', 'done', 'done', 'empty', 'released', 'released'])
  assert.deepEqual([state.trees[key].starts, state.trees[key].frees, state.slot.held], [1, 1, false])
})

test('BO-13 refused: another attempt, a restart, weakened controls and a living helper', () => {
  assert.deepEqual(run([{ do: 'bind', key, attempt: 'a2' }, bind]).answers, ['stale', 'sent'])
  assert.deepEqual(run([bind, { do: 'restart' }, bind, { do: 'arrive', key }]).answers.slice(2), ['stale', 'refused'])
  assert.deepEqual(run([{ do: 'controls' }, bind, { do: 'controls' }, bind]).answers, ['done', 'unsupported', 'done', 'sent'])
  assert.deepEqual(run([...working, { do: 'seal', key }, { do: 'parentExits', key }, look, { do: 'release', key }]).answers.slice(-2), ['still open', 'no proof'])
})

test('BO-13 recovery: lost starts, late starts, unreadable hosts and old proofs', () => {
  assert.deepEqual(run([bind, { do: 'lose', key }, { do: 'end' }, bind]).last, 'already used')
  // The start is only late. The seal makes the empty count final.
  assert.deepEqual(run([bind, { do: 'seal', key }, look, { do: 'release', key }, { do: 'arrive', key }]).answers.slice(2), ['empty', 'released', 'refused'])
  assert.deepEqual(run([...working, { do: 'observe', key, readable: false }, { do: 'release', key }]).answers.slice(-2), ['cleanup unknown', 'no proof'])
  const next: Action[] = [...cleaned, { do: 'grant' }, { do: 'bind', key: '1/2', attempt: 'a2' }, { do: 'arrive', key: '1/2' }, { do: 'release', key }]
  assert.deepEqual([run(next).last, run(next).state.slot], ['released', { key: '1/2', held: true }])
  // The stated limit: a restart during work leaves the slot reserved, and no new count can free it.
  const stuck = run([...working, { do: 'restart' }, { do: 'seal', key }, look, { do: 'release', key }])
  assert.deepEqual([stuck.answers.slice(-3), stuck.state.slot.held], [['cleanup unknown', 'cleanup unknown', 'no proof'], true])
  // The proof was saved, then the host restarted. It still counts once.
  const saved = run([...cleaned.slice(0, -1), { do: 'restart' }, { do: 'release', key }, { do: 'release', key }])
  assert.deepEqual([saved.answers.slice(-2), saved.state.slot.held, saved.state.trees[key].frees], [['released', 'released'], false, 1])
  // Nobody can count the tree of a grant that does not exist yet.
  const early = run([{ do: 'seal', key: '1/2' }, { do: 'observe', key: '1/2', readable: true }, ...cleaned, { do: 'grant' }, { do: 'release', key: '1/2' }])
  assert.deepEqual([early.answers.slice(0, 2), early.answers.at(-1), early.state.slot], [['stale', 'stale'], 'no proof', { key: '1/2', held: true }])
})

test('BO-13 bounded: every reachable state of three grants around one restart', () => {
  const { reached, steps, answers, found } = explore()
  assert.deepEqual([...found], [])
  assert.deepEqual([reached.length, steps], [1_640, 35_216])
  for (const outcome of ['bind sent', 'bind stale', 'bind unsupported', 'bind already used', 'arrive started', 'arrive refused', 'observe empty', 'observe still open', 'observe cleanup unknown',
    'release released', 'release no proof', 'seal cleanup unknown', 'seal stale', 'observe stale']) assert.ok(answers.has(outcome), outcome)
  // Progress: from every state of the issuing boot, the reserved slot can still become free.
  let freed = 0
  for (const state of reached) {
    const { key } = state.slot, tree = state.trees[key]
    if (!state.slot.held || !key.startsWith(state.boot + '/')) continue
    const exits: Action[] = [...(tree.parent ? [{ do: 'parentExits' as const, key }] : []), ...(tree.helper ? [{ do: 'helperExits' as const, key }] : [])]
    assert.equal(run([{ do: 'seal', key }, ...exits, { do: 'observe', key, readable: true }, { do: 'release', key }], undefined, state).state.slot.held, false)
    freed++
  }
  assert.equal(freed, 1_224)
})

test('BO-13 negative control: each weaker rule breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'the parent is enough': 'worker without a slot', 'count without a seal': 'worker without a slot', 'unreadable means empty': 'worker without a slot',
    'ignore the boot': 'start from an old boot', 'ignore the grant': 'slot of another tree released', 'any attempt may bind': 'worker of another attempt',
    'start again after silence': 'two workers', 'fall back to weaker controls': 'worker without its controls', 'check the end first': 'running worker hidden',
    'an accepted start has no end': 'start after the end', 'any grant can be counted': 'proof for another grant',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.has(fault), weaker)
  assert.ok(explore('ignore the boot', 'slot of another tree released').found.has('slot of another tree released'))
  // The visible harm: the build helper still uses memory when the next worker gets its slot.
  const early = run([...working, { do: 'seal', key }, { do: 'parentExits', key }, look, { do: 'release', key }, { do: 'grant' }], 'the parent is enough').state
  assert.deepEqual([early.trees[key].helper, early.slot], [true, { key: '1/2', held: true }])
})

test('BO-13 bounded: a profile fits only if a helper really meets every requested limit', () => {
  const covers = ['tree', 'command', undefined] as const, sets = (['right', 'wrong', undefined] as const).flatMap(value => covers.map(cover => ({ value, cover })))
  let inputs = 0, fits = 0, bareHosted = 0
  for (const access of sets) for (const memory of sets) for (const cpu of sets) for (const network of ['tree', 'command'] as const) for (const deadline of ['tree', 'command'] as const)
    for (const local of [true, false]) for (const asks of [0, 1, 2, 3]) for (const optional of [[], ['memory'], ['cpu'], ['memory', 'cpu']] as Omittable[][]) {
      const wants: Limits = { access: 'right', network: 'right', deadline: 'right', ...(asks & 1 && { memory: 'right' }), ...(asks & 2 && { cpu: 'right' }) }
      const effective: Limits = { access: access.value, network: 'right', memory: memory.value, cpu: cpu.value, deadline: 'right' }
      const reach = { access: access.cover, network, memory: memory.cover, cpu: cpu.cover, deadline }
      const result = unmet({ local, wants, effective, covers: reach, optional })
      inputs++
      // What a helper process really meets. A cover of one command does not reach it.
      const helper = (control: Control) => reach[control] === 'tree' ? effective[control] : undefined
      const wrong = Object.entries(wants).filter(([control, value]) => helper(control as Control) !== value).map(([control]) => control)
      const omitted = (['memory', 'cpu'] as const).filter(control => !(control in wants))
      if (!result.length) {
        fits++
        assert.deepEqual(wrong, [])
        if (omitted.length) { bareHosted++; assert.ok(!local && omitted.every(control => optional.includes(control) && effective[control] === undefined)) }
      } else for (const control of wrong) assert.ok(result.includes(control as Control), control)
    }
  assert.deepEqual([inputs, fits, bareHosted], [93_312, 29, 21])
  // Access, network and deadline can never be left out, also when the service calls them optional.
  for (const control of controls) {
    const { [control]: _, ...rest } = full
    const result = unmet({ local: false, wants: rest, effective: rest, covers: wholeTree, optional: [control as Omittable] })
    assert.deepEqual(result, control === 'memory' || control === 'cpu' ? [] : [control])
  }
})

test('BO-13 bounded: one different or missing part of the identity, or the exact end, stops the start', () => {
  let bound = 0, inputs = 0
  const fits: Target = { local: true, wants: full, effective: full, covers: wholeTree, optional: [] }
  const asked: Identity = { host: 'x', boot: 'x', grant: 'x', binding: 'x', workspace: 'x', policy: 'x' }
  for (let n = 0; n < 3 ** identity.length; n++) for (const now of [8, 9]) for (const binding of [9, 12, undefined]) for (const work of [9, 12, undefined]) {
    const seen: Identity = Object.fromEntries(identity.map((part, i) => [part, ['x', 'y', undefined][Math.floor(n / 3 ** i) % 3]]))
    inputs++
    const result = prepare(fits, asked, seen, now, { binding, work }), open = [binding, work].every(end => end !== undefined && now < end)
    assert.equal(typeof result === 'object' && 'until' in result, open && identity.every(part => seen[part] === 'x'))
    if (typeof result === 'object' && 'until' in result) { bound++; assert.equal(result.until, binding === 9 || work === 9 ? 9 : 12) }
    // Two missing parts are not a match.
    assert.equal(prepare(fits, seen, seen, now, { binding, work }) !== 'stale', open && identity.every(part => seen[part] !== undefined))
  }
  assert.deepEqual([inputs, bound], [13_122, 5])
})

export type Trial = { host: 'real' | 'simulated', prerequisite?: boolean, workerCapped?: boolean, helperCapped?: boolean, markerSeen?: boolean, treeEmpty?: boolean, freshReader?: boolean }
// One disposable trial. The marker is a harmless value that only the host may see.
export function qualify(t: Trial) {
  if (t.prerequisite !== true) return 'unsupported'
  return t.host === 'real' && t.workerCapped && t.helperCapped && t.markerSeen === false && t.treeEmpty && t.freshReader ? 'qualified' : 'unqualified'
}

test('BO-13 bounded: one missing or bad observation leaves a host unqualified', () => {
  const values = [true, false, undefined], results: Record<string, number> = {}
  for (const host of ['real', 'simulated'] as const) for (const prerequisite of values) for (const workerCapped of values) for (const helperCapped of values)
    for (const markerSeen of values) for (const treeEmpty of values) for (const freshReader of values) {
      const trial = { host, prerequisite, workerCapped, helperCapped, markerSeen, treeEmpty, freshReader }, result = qualify(trial)
      results[result] = (results[result] ?? 0) + 1
      if (result === 'qualified') assert.deepEqual(Object.values(trial), ['real', true, true, true, false, true, true])
    }
  assert.deepEqual(results, { qualified: 1, unqualified: 485, unsupported: 972 })
})
