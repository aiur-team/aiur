import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-03.md, components/BO-01.md, integration/COORDINATION.md,
// integration/LANDING.md, integration/HANDOFFS.md,
// docs/research/2026-12-25-component-proofs/README.md (finding 1), probes CLAIMS.md and LEASE.md, components/work-claims/src/claim.ts and transfer.ts.
// Domain: tasks t1 {app, readme} and t2 {app}, holders h1 and h2 (t2: h2 only), generations 0 to 2 (t2: 0 and 1), times 0 to 3, leases of 2,
// a clock that can show one second less, one operation with contents x and y, and up to two children from three name and file pairs.
// A separate table follows c1 on t1/app with a requested lifetime of one or two seconds and a monotone clock.
// The search repeats acquire keys. Separate cases repeat an exact renewal or transfer and restore a cloned store snapshot.
export const contract = {
  owner: 'BO-03',
  scope: 'Leases on tasks that share files in one repository, child eligibility for Runner admission and one protected write that needs a lease at the moment it is saved.',
  assumptions: [
    'One store decides each grant, change and write in one step, and holds its clock while it decides.',
    'The caller proved who the holder is, and named every file and shared place that the task writes.',
    'Each admission row checks one fresh, matching Runner reservation. The authority supplies the original child grant and current time. Host and spend grants are valid. Clearance of prior workers is separate evidence.',
    'The proposed Work Claims caller (#9621) uses a durable clock record per repository. Every transaction supplies an authority sample, including a replay. Destination enforcement remains separate (#9071).',
    'An effect and its receipt are saved together, or the destination is not supported.',
  ],
  invariants: [
    'Two live leases never share a file.',
    'Each new holder gets a new generation. An old generation never becomes valid again.',
    'A write lands only for the current holder and generation, strictly before the lease ends, on the store clock.',
    'An earlier check or a waiting request never permits a late write. A clock that stepped back never undoes what the store already did.',
    'Every valid later sample advances the clock record, even on refusal or receipt replay. A stale or missing sample permits authorized history only. A malformed clock record cannot authorize fresh work.',
    'One operation writes at most once. Its receipt is shown only for the same task, holder and content.',
    'Child grants inside one lease never share a file, and end with their generation.',
    'Admit only a child of the current live generation, strictly before its original deadline. Renewing the parent cannot extend that deadline. Expiry or transfer alone never establishes cleanup.',
  ],
  progress: 'If the store is reachable and its clock moves, a lost holder blocks others only until its lease ends. Then one claimant gets the next generation and can write.',
  exclusions: [
    'Time that passes without a store sample. A record-only recovery outside a transaction supplies no time. The model treats the store snapshot as durable and does not check a real restart.',
    'The child table covers only the listed histories. It omits clock regressions, child receipt replay, Runner deduplication, launches, actual cleanup and child writes. Destination enforcement remains a separate check (#9071).',
    'The adapter guarantees milliseconds. No safe automatic repair for a future reading or a bad unit is modeled. The operation combines several refusals under conflict.',
    'Whether a real destination can check the lease inside its own write (live check for each destination).',
    'GitHub pushes and landing, which need an authorized single publisher (BO-11).',
    'Which tasks overlap (BO-08) and what a ticket does next (BO-09).',
  ],
  tickets: {
    'V1-03-A': 'acquire and child: one winner for each generation, all files or none, and a repeat returns the first grant without restoring it. A child grant ends no later than the parent at issue.',
    'V1-03-B': 'renew, transfer and release: only the live holder can change the lease. Renewal preserves the generation and child deadlines. Transfer raises the generation and drops its children.',
    'V1-03-C': 'commit: holder, generation and time are checked in the step that saves the write and its receipt.',
    'V1-03-D': 'commit again and recover: the first receipt returns once for the same content. Without the store the result stays uncertain.',
  },
} as const

// t1 and t2 share a file. t3 is independent work.
const files = { t1: ['app', 'readme'], t2: ['app'], t3: ['docs'] } as const
export type Task = keyof typeof files
export type Holder = 'h1' | 'h2'
type Lease = { generation: number, holder: Holder, until: number, children: readonly { name: string, file: string }[] }
export type State = {
  // Real time, and whether the store clock now shows one second less.
  time: number, slipped: boolean
  // The highest time the store saved, and for the judge only the highest time the store supplied.
  used: number, read: number, leases: Partial<Record<Task, Lease>>, grants: Readonly<Record<string, number>>
  receipt: string | null, writes: readonly string[]
  // What a worker once read. It gives no permission.
  checked: string | null
}
type Named = { task: Task, holder: Holder, generation: number }
type ChildGrant = Readonly<Named & { name: string, file: string, until: number }>
export type Action =
  | { do: 'wait' } | { do: 'slip' } | { do: 'acquire' | 'release' | 'check', at: Named }
  | { do: 'renew', at: Named, repeatable?: true } | { do: 'transfer', at: Named, next: Holder, repeatable?: true }
  | { do: 'child', at: Named, name: string, file: string, ttl?: 1 | 2 }
  | { do: 'commit', at: Named, content: string, destination: 'atomic' | 'read only' }
  | { do: 'recover', task: Task, holder: Holder, content: string, reachable: boolean }
export type Weaker = 'trust an earlier check' | 'trust any clock' | 'ignore the generation' | 'the last second counts' | 'save the receipt later' |
  'receipt for any content' | 'receipt for any task' | 'ignore shared files' | 'renew after the end' | 'children may overlap' | 'children survive a transfer' |
  'a refusal forgets the time' | 'a grant replay forgets the time'
export const start: State = { time: 0, slipped: false, used: 0, read: 0, leases: {}, grants: {}, receipt: null, writes: [], checked: null }
const lastTime = 3, seconds = 2, lastGeneration = 2
const receiptFor = (task: Task, holder: Holder, content: string) => [task, holder, content].join('/')
const id = ({ task, holder, generation }: Named) => [task, holder, generation].join('/')
const validTime = (value: number) => Number.isSafeInteger(value) && value >= 0

// Other renewals and transfers use fresh operation keys, including consecutive renewals.
function grantKey(a: Action) {
  if (a.do === 'acquire') return id(a.at)
  if (a.do === 'renew' && a.repeatable) return 'renew/' + id(a.at)
  if (a.do === 'transfer' && a.repeatable) return 'transfer/' + id(a.at) + '/' + a.next
}

type Transition = { state: State, answer: string, child?: ChildGrant }

export function step(s: State, a: Action, weaker?: Weaker): Transition | undefined {
  let read = s.read
  // An answer that changes nothing returns the same state, so the search does not compare it again.
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: read === s.read && Object.entries(change).every(([field, value]) => s[field as keyof State] === value) ? s : { ...s, read, ...change } })
  if (a.do === 'wait' || a.do === 'slip') {
    if (a.do === 'wait') return s.time < lastTime ? to('done', { time: s.time + 1, slipped: false }) : undefined
    return s.time > 0 && !s.slipped ? to('done', { slipped: true }) : undefined
  }
  if (a.do === 'recover') {
    if (!a.reachable || !s.receipt) return to('uncertain')
    return to(s.receipt === receiptFor(a.task, a.holder, a.content) ? 'receipt' : 'conflict')
  }
  if (a.do === 'commit' && a.destination === 'read only') return to('unsupported')
  const now = validTime(s.time) ? s.time - (s.slipped ? 1 : 0) : NaN
  const { task, holder, generation } = a.at, lease = s.leases[task]
  const key = grantKey(a)
  const grant = key === undefined ? undefined : s.grants[key]
  const sampled = validTime(now), recorded = validTime(s.used)
  if (sampled) read = Math.max(s.read, now)
  // History is still available if the clock fails. Never replace a damaged clock record by guessing.
  const observed = sampled && recorded && now > s.used ? { used: now } : {}
  if (grant !== undefined) {
    const answer = a.do === 'renew' ? 'renewed' : 'granted ' + grant
    return to(answer, weaker === 'a grant replay forgets the time' ? {} : observed)
  }
  if (a.do === 'commit' && s.receipt) {
    const [savedTask, by, content] = s.receipt.split('/')
    const same = by === holder && (savedTask === task || weaker === 'receipt for any task') && (content === a.content || weaker === 'receipt for any content')
    return to(same ? 'receipt' : 'conflict', observed)
  }
  if (!sampled || !recorded) return to('clock unavailable')
  if (now < s.used && weaker !== 'trust any clock') return to('clock went back')
  const live = (item: Lease) => now < item.until
  const mine = lease?.holder === holder && lease.generation === generation && live(lease)
  // The time is saved with the refusal.
  const lost = () => to('lost', weaker === 'a refusal forgets the time' ? {} : observed)
  const save = (answer: string, next: Lease) => to(answer, {
    grants: key === undefined ? s.grants : { ...s.grants, [key]: next.generation },
    used: now, leases: { ...s.leases, [task]: next },
  })
  switch (a.do) {
    case 'acquire': {
      if ((lease?.generation ?? 0) !== generation || (lease && live(lease))) return lost()
      const taken = Object.entries(s.leases).some(([name, item]) => name !== task && live(item) && files[name as Task].some(file => (files[task] as readonly string[]).includes(file)))
      if (taken && weaker !== 'ignore shared files') return lost()
      if (generation === lastGeneration) return
      return save('granted ' + (generation + 1), { generation: generation + 1, holder, until: now + seconds, children: [] })
    }
    case 'renew':
      if (!mine && !(weaker === 'renew after the end' && lease?.holder === holder && lease.generation === generation)) return lost()
      return save('renewed', { ...lease!, until: Math.max(lease!.until, now + seconds) })
    case 'release': return mine ? save('released', { ...lease, until: now }) : lost()
    case 'transfer':
      if (!mine || a.next === holder) return lost()
      if (generation === lastGeneration) return
      return save('granted ' + (generation + 1), { generation: generation + 1, holder: a.next, until: now + seconds, children: weaker === 'children survive a transfer' ? lease.children : [] })
    case 'child': {
      if (!mine || !(files[task] as readonly string[]).includes(a.file) || lease.children.some(child => child.name === a.name || (child.file === a.file && weaker !== 'children may overlap'))) return lost()
      // Return the grant to the caller. The overlap search only needs the reservation.
      const child = { ...a.at, name: a.name, file: a.file, until: Math.min(lease.until, now + (a.ttl ?? seconds)) }
      const result = save('child', { ...lease, children: [...lease.children, { name: a.name, file: a.file }] })
      return { ...result, child }
    }
    case 'check': return mine ? to('valid now', { used: now, checked: id(a.at) }) : lost()
    case 'commit': {
      const permitted = mine || (weaker === 'trust an earlier check' && s.checked === id(a.at)) || (weaker === 'ignore the generation' && lease?.holder === holder && live(lease)) ||
        (weaker === 'the last second counts' && lease?.holder === holder && lease.generation === generation && now === lease.until)
      if (!permitted) return lost()
      return to('written', { used: now, writes: [...s.writes, task + ' ' + a.content], receipt: weaker === 'save the receipt later' && !s.writes.length ? null : receiptFor(task, holder, a.content) })
    }
  }
}

const named = (tasks: readonly Task[]) => tasks.flatMap(task => (['h1', 'h2'] as const).filter(holder => task === 't1' || holder === 'h2')
  .flatMap(holder => [0, 1, 2].filter(generation => task === 't1' || generation < 2).map(generation => ({ task, holder, generation }))))
const both = named(['t1', 't2']), first = named(['t1'])
const actions: Action[] = [{ do: 'wait' }, { do: 'slip' },
  ...both.filter(at => at.task === 't1' || at.generation === 0).map(at => ({ do: 'acquire' as const, at })), ...both.flatMap(at => (['renew', 'release'] as const).map(name => ({ do: name, at }))),
  ...first.map(at => ({ do: 'check' as const, at })), ...first.map(at => ({ do: 'transfer' as const, at, next: at.holder === 'h1' ? 'h2' as const : 'h1' as const })),
  ...first.flatMap(at => [['c1', 'app'], ['c2', 'app'], ['c2', 'readme']].map(([name, file]) => ({ do: 'child' as const, at, name, file }))),
  ...both.flatMap(at => ['x', 'y'].map(content => ({ do: 'commit' as const, at, content, destination: 'atomic' as const }))),
  { do: 'commit', at: { task: 't1', holder: 'h1', generation: 1 }, content: 'x', destination: 'read only' },
  ...(['h1', 'h2'] as const).flatMap(holder => ['x', 'y'].flatMap(content => (['t1', 't2'] as const).flatMap(task => [true, false].map(reachable => ({ do: 'recover' as const, task, holder, content, reachable }))))),
]

// Written from the promises. Sharing is judged on real time and a late change on the latest
// sample supplied by the store. The judge never calls step.
function broken(before: State, a: Action, after: State, answer: string) {
  const alive = Object.entries(after.leases).filter(([, lease]) => after.time < lease.until).flatMap(([task]) => files[task as Task] as readonly string[])
  if (new Set(alive).size < alive.length) return 'shared file'
  if (after.writes.length > 1) return 'written twice'
  const latest = Math.max(before.read, before.slipped ? before.time - 1 : before.time)
  for (const task of ['t1', 't2'] as const) {
    const old = before.leases[task], now = after.leases[task]
    if (!now) { if (old) return 'lease vanished'; continue }
    const raised = now.generation - (old?.generation ?? 0)
    if (raised < 0 || raised > 1 || (!raised && now.holder !== old!.holder)) return 'generation reused'
    if (raised && a.do === 'acquire' && old && latest < old.until) return 'stolen'
    if (!raised && now.until > old!.until && latest >= old!.until) return 'late renewal'
    if (raised && now.children.length) return 'old child kept'
    if (new Set(now.children.map(child => child.file)).size < now.children.length) return 'children share a file'
  }
  if (after.writes.length > before.writes.length) {
    if (a.do !== 'commit' || a.destination !== 'atomic') return 'unprotected write'
    const lease = before.leases[a.at.task]
    if (!lease || lease.holder !== a.at.holder || lease.generation !== a.at.generation || latest >= lease.until) return 'late write'
  }
  if (answer === 'receipt' && (a.do === 'commit' || a.do === 'recover') &&
      !before.writes.includes((a.do === 'commit' ? a.at.task : a.task) + ' ' + a.content)) return 'false receipt'
  const sampled = a.do !== 'wait' && a.do !== 'slip' && a.do !== 'recover' && !(a.do === 'commit' && a.destination === 'read only')
  const expectedTime = sampled ? latest : before.read
  if (after.used !== expectedTime || after.read !== expectedTime) return 'wrong store time'
}

// Child grants and writes never touch each other here, so each group is complete on its own.
const groups = {
  writes: actions.filter(action => action.do !== 'child'),
  children: actions.filter(action => !['commit', 'recover', 'check', 'slip'].includes(action.do)),
}
function explore(group: keyof typeof groups, weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of groups[group]) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state, next.answer)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { states: seen.size, steps, answers, found }
    if (next.state === before) continue
    const key = JSON.stringify(next.state)
    if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found }
}

function run(path: Action[], weaker?: Weaker) {
  let state = start
  const issued: ChildGrant[] = []
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    if (next.child) issued.push(next.child)
    state = next.state
    return next.answer
  })
  return { state, answers, issued }
}
const at = (holder: Holder, generation: number, task: Task = 't1') => ({ task, holder, generation })
const write = (holder: Holder, generation: number, content = 'x'): Action => ({ do: 'commit', at: at(holder, generation), content, destination: 'atomic' })
const claim: Action = { do: 'acquire', at: at('h1', 0) }

// One admission decision per history, at the same authority instant as the parent check.
function admission(state: State, grant: ChildGrant, holdsClear: boolean, weaker?: 'use only the parent deadline') {
  if (!holdsClear || step(state, { do: 'check', at: grant })?.answer !== 'valid now') return 'deny'
  if (state.time >= grant.until && weaker !== 'use only the parent deadline') return 'deny'
  const reserved = state.leases[grant.task]?.children.some(child => child.name === grant.name && child.file === grant.file)
  return reserved ? 'admit' : 'deny'
}

test('BO-03 child admission: renewal preserves the original deadline and transfer requires a fresh grant and clearance', () => {
  const wait: Action = { do: 'wait' }
  const parent = at('h1', 1)
  const child = { do: 'child', at: parent, name: 'c1', file: 'app' } as const
  const renew: Action = { do: 'renew', at: parent }
  const transfer: Action = { do: 'transfer', at: parent, next: 'h2' }
  const fresh: Action = { ...child, at: at('h2', 2) }
  const renewed = [claim, child, wait, renew]
  const moved = [claim, child, wait, transfer, fresh]
  const replaced = [claim, child, wait, wait, { do: 'acquire', at: at('h2', 1) } as const, fresh]

  // Worked by hand: grant at 0 ends at 2. At 1 renewal moves only the parent to 3.
  // A successor at 1 can issue the same child key in generation 2, with its own end at 3.
  const rows: [label: string, path: Action[], grantIndex: number, holdsClear: boolean, until: number, expected: 'admit' | 'deny'][] = [
    ['live', [claim, child], 0, true, 2, 'admit'],
    ['renewed before the end', renewed, 0, true, 2, 'admit'],
    ['original end', [...renewed, wait], 0, true, 2, 'deny'],
    ['after the end', [...renewed, wait, renew, wait], 0, true, 2, 'deny'],
    ['shorter child', [claim, { ...child, ttl: 1 }, wait], 0, true, 1, 'deny'],
    ['parent cap at issue', [claim, wait, child, renew, wait], 0, true, 2, 'deny'],
    ['early release', [claim, child, { do: 'release', at: parent }], 0, true, 2, 'deny'],
    ['old grant after transfer', [claim, child, transfer], 0, true, 2, 'deny'],
    ['reused child key', moved, 0, true, 2, 'deny'],
    ['old grant expired, cleanup unknown', [...moved, wait], 1, false, 3, 'deny'],
    ['same successor with clearance', [...moved, wait], 1, true, 3, 'admit'],
    ['expired parent, cleanup unknown', replaced, 1, false, 4, 'deny'],
    ['replacement with clearance', replaced, 1, true, 4, 'admit'],
  ]
  const counterexamples: string[] = []
  for (const [label, path, index, clear, until, expected] of rows) {
    const { state, issued } = run(path)
    assert.equal(issued[index]?.until, until, label)
    assert.equal(admission(state, issued[index], clear), expected, label)
    if (admission(state, issued[index], clear, 'use only the parent deadline') !== expected) counterexamples.push(label)
  }
  assert.deepEqual(counterexamples, ['original end', 'after the end', 'shorter child', 'parent cap at issue'])
})

test('BO-03 allowed: one winner, a renewal in time, an independent task and one write', () => {
  const { answers, state } = run([claim, { do: 'acquire', at: at('h2', 0) }, { do: 'acquire', at: at('h2', 0, 't3') }, { do: 'wait' }, { do: 'renew', at: at('h1', 1) }, { do: 'wait' }, write('h1', 1)])
  assert.deepEqual(answers, ['granted 1', 'lost', 'granted 1', 'done', 'renewed', 'done', 'written'])
  assert.deepEqual([state.leases.t1!.generation, state.leases.t1!.until], [1, 3])
})

test('BO-03 refused: a paused writer after a transfer, the exact end, a shared file and a destination that only reads', () => {
  assert.deepEqual(run([claim, { do: 'check', at: at('h1', 1) }, { do: 'transfer', at: at('h1', 1), next: 'h2' }, write('h1', 1), write('h2', 2)]).answers.slice(-2), ['lost', 'written'])
  assert.deepEqual(run([claim, { do: 'check', at: at('h1', 1) }, { do: 'wait' }, { do: 'wait' }, write('h1', 1), { do: 'renew', at: at('h1', 1) }]).answers.slice(-2), ['lost', 'lost'])
  const { answers, state } = run([claim, { do: 'acquire', at: at('h2', 0, 't2') }, { do: 'commit', at: at('h1', 1), content: 'x', destination: 'read only' }])
  assert.deepEqual([answers.slice(1), state.writes, state.leases.t2], [['lost', 'unsupported'], [], undefined])
})

test('BO-03 recovery: a lost reply returns the first receipt after a new owner, and never writes again', () => {
  const { answers, state } = run([claim, write('h1', 1), { do: 'wait' }, { do: 'wait' }, { do: 'acquire', at: at('h2', 1) }, write('h1', 1), write('h1', 1, 'y'),
    { do: 'recover', task: 't1', holder: 'h1', content: 'x', reachable: true }, { do: 'recover', task: 't1', holder: 'h1', content: 'x', reachable: false }, claim])
  assert.deepEqual(answers.slice(4), ['granted 2', 'receipt', 'conflict', 'receipt', 'uncertain', 'granted 1'])
  // The repeated claim reports history. The new owner keeps the lease.
  assert.deepEqual([state.writes, state.leases.t1!.holder, state.leases.t1!.generation], [['t1 x'], 'h2', 2])
  assert.equal(run([claim, { do: 'recover', task: 't1', holder: 'h1', content: 'x', reachable: true }]).answers.at(-1), 'uncertain')
  // The same holder and content on another task is another write.
  const other: Action[] = [{ do: 'acquire', at: at('h2', 0) }, write('h2', 1), { do: 'release', at: at('h2', 1) }, { do: 'acquire', at: at('h2', 0, 't2') },
    { do: 'commit', at: at('h2', 1, 't2'), content: 'x', destination: 'atomic' }, { do: 'recover', task: 't2', holder: 'h2', content: 'x', reachable: true }]
  assert.deepEqual(run(other).answers.slice(-2), ['conflict', 'conflict'])
})

test('BO-03 grant replay: a later store sample survives restart without reviving an expired lease', () => {
  const first = at('h1', 1)
  const wait: Action = { do: 'wait' }
  // At 0 each operation leaves the current lease ending at 2. Repeat it at 2, restart, then try fresh work at 1.
  const cases: [operation: Action, receipt: string, owner: Named][] = [
    [claim, 'granted 1', first],
    [{ do: 'renew', at: first, repeatable: true }, 'renewed', first],
    [{ do: 'transfer', at: first, next: 'h2', repeatable: true }, 'granted 2', at('h2', 2)],
  ]
  for (const [operation, receipt, owner] of cases) {
    const prefix: Action[] = operation.do === 'acquire' ? [claim] : [claim, operation]
    const renew: Action = { do: 'renew', at: owner }
    const timely = run([...prefix, wait, operation, renew])
    assert.deepEqual(timely.answers.slice(-2), [receipt, 'renewed'])
    assert.equal(timely.state.leases.t1?.until, 3)

    const end: State = run([...prefix, wait, wait]).state
    const replay: Transition = step(end, operation)!
    assert.equal(replay.answer, receipt)
    assert.deepEqual(replay.state, { ...end, read: 2, used: 2 })
    const restored = structuredClone(replay.state)
    assert.equal(step(restored, renew)?.answer, 'lost')
    const stale = step(restored, { do: 'slip' })!.state
    assert.deepEqual(step(stale, operation), { answer: receipt, state: stale })
    assert.equal(step(stale, renew)?.answer, 'clock went back')
    const weak = step(end, operation, 'a grant replay forgets the time')!
    assert.equal(weak.answer, receipt)
    assert.equal(step({ ...weak.state, slipped: true }, renew)?.answer, 'renewed')

    for (const bad of [{ ...stale, time: NaN }, { ...stale, used: NaN }, { ...stale, used: -1 }]) {
      assert.deepEqual(step(bad, operation), { answer: receipt, state: bad })
      assert.deepEqual(step(bad, renew), { answer: 'clock unavailable', state: bad })
    }
  }
})

test('BO-03 receipt lookup outside the transaction supplies no clock sample', () => {
  const commit = write('h1', 1)
  const { state } = run([claim, commit, { do: 'wait' }, { do: 'wait' }])
  const lookup: Action = { do: 'recover', task: 't1', holder: 'h1', content: 'x', reachable: true }
  assert.deepEqual(step(state, lookup), { answer: 'receipt', state })
  assert.deepEqual(step(state, commit), { answer: 'receipt', state: { ...state, used: 2, read: 2 } })
})

test('BO-03 bounded: every reachable state of two tasks, two holders, two generations and four times', () => {
  const { states, steps, answers, found } = explore('writes'), children = explore('children')
  assert.deepEqual([...found, ...children.found], [])
  assert.deepEqual([states, steps, children.states, children.steps], [50_049, 3_400_744, 9_574, 442_587])
  for (const outcome of ['child child', 'child lost']) assert.ok(children.answers.has(outcome), outcome)
  for (const outcome of ['acquire granted 1', 'acquire granted 2', 'acquire lost', 'acquire clock went back', 'renew renewed', 'renew lost', 'release released', 'transfer granted 2',
    'commit written', 'commit lost', 'commit receipt', 'commit conflict', 'commit unsupported', 'commit clock went back', 'recover receipt', 'recover conflict', 'recover uncertain']) assert.ok(answers.has(outcome), outcome)
})

test('BO-03 negative control: each weaker rule breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'trust an earlier check': 'late write', 'trust any clock': 'late write', 'ignore the generation': 'late write', 'the last second counts': 'late write', 'save the receipt later': 'written twice',
    'receipt for any content': 'false receipt', 'receipt for any task': 'false receipt', 'ignore shared files': 'shared file', 'renew after the end': 'late renewal', 'children may overlap': 'children share a file', 'children survive a transfer': 'old child kept',
    'a refusal forgets the time': 'late write', 'a grant replay forgets the time': 'late renewal',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker.startsWith('children') ? 'children' : 'writes', weaker as Weaker, fault).found.has(fault), weaker)
  // Finding 1 of 25 December: h1 released, h2 took the file, then the clock went back.
  const slip: Action[] = [claim, { do: 'wait' }, { do: 'release', at: at('h1', 1) }, { do: 'acquire', at: at('h2', 0, 't2') }, { do: 'slip' }, write('h1', 1)]
  assert.deepEqual([run(slip).answers.at(-1), run(slip, 'trust any clock').answers.at(-1)], ['clock went back', 'written'])
  // A refusal at second 2 is a decision too. The clock steps back, and the ended lease stays ended for each kind of request.
  for (const last of [write('h1', 1), { do: 'check', at: at('h1', 1) }, { do: 'renew', at: at('h1', 1) }, { do: 'transfer', at: at('h1', 1), next: 'h2' }, { do: 'child', at: at('h1', 1), name: 'c1', file: 'app' }, { do: 'release', at: at('h1', 1) }] as Action[]) {
    const back: Action[] = [claim, { do: 'wait' }, { do: 'wait' }, last, { do: 'slip' }, last]
    assert.deepEqual([run(back).answers.slice(3), run(back).state.used], [['lost', 'done', 'clock went back'], 2])
    assert.notEqual(run(back, 'a refusal forgets the time').answers.at(-1), 'clock went back')
  }
  // The limit of that rule: no decision read the clock at second 2, so the store cannot know that it is wrong.
  const unused: Action[] = [claim, { do: 'wait' }, { do: 'wait' }, { do: 'slip' }, write('h1', 1)]
  assert.equal(run(unused).answers.at(-1), 'written')
  assert.deepEqual(run([...unused.slice(0, 3), { do: 'acquire', at: at('h2', 1) }, { do: 'slip' }, write('h1', 1)]).answers.at(-1), 'clock went back')
})
