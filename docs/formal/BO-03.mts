import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-03.md, integration/LANDING.md, integration/HANDOFFS.md,
// docs/research/2026-12-25-component-proofs/README.md (finding 1), probes CLAIMS.md and LEASE.md, components/work-claims/src/claim.ts and transfer.ts.
// Domain: tasks t1 {app, readme} and t2 {app}, holders h1 and h2 (t2: h2 only), generations 0 to 2 (t2: 0 and 1), times 0 to 3, leases of 2,
// a clock that can show one second less, one operation with contents x and y, and up to two children from three name and file pairs.
export const contract = {
  owner: 'BO-03',
  scope: 'Leases on tasks that share files in one repository, and one protected write that needs a lease at the moment it is saved.',
  assumptions: [
    'One store decides each grant, change and write in one step, and holds its clock while it decides.',
    'The caller proved who the holder is, and named every file and shared place that the task writes.',
    'The store saves the latest time that any decision read, also when it refuses. The merged code does not do this yet (finding 1 of 25 December, #9071).',
    'An effect and its receipt are saved together, or the destination is not supported.',
  ],
  invariants: [
    'Two live leases never share a file.',
    'Each new holder gets a new generation. An old generation never becomes valid again.',
    'A write lands only for the current holder and generation, strictly before the lease ends, on the store clock.',
    'An earlier check or a waiting request never permits a late write. A clock that stepped back never undoes what the store already did.',
    'A refusal counts as a decision. After one refusal for an ended lease, a clock that steps back cannot make that lease live again.',
    'One operation writes at most once. Its receipt is shown only for the same task, holder and content.',
    'Child grants inside one lease never share a file, and end with their generation.',
  ],
  progress: 'If the store is reachable and its clock moves, a lost holder blocks others only until its lease ends. Then one claimant gets the next generation and can write.',
  exclusions: [
    'A store clock that runs behind while no decision reads it. It can extend an old lease until the next call, but never beside a new owner. A repeated answer from history reads no clock.',
    'Writes by a child. A renewal of the parent does not extend a child grant, and a child write would need its own live grant.',
    'Whether a real destination can check the lease inside its own write (live check for each destination).',
    'GitHub pushes and landing, which need an authorized single publisher (BO-11).',
    'Which tasks overlap (BO-08) and what a ticket does next (BO-09).',
  ],
  tickets: {
    'V1-03-A': 'acquire and child: one winner for each generation, all files or none, and a repeat returns the first grant without restoring it.',
    'V1-03-B': 'renew, transfer and release: only the live holder can change the lease. Renewal keeps the generation and a transfer raises it.',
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
  // The highest time that the store saved, and for the judge only the highest time that any decision read.
  used: number, read: number, leases: Partial<Record<Task, Lease>>, grants: Readonly<Record<string, number>>
  receipt: string | null, writes: readonly string[]
  // What a worker once read. It gives no permission.
  checked: string | null
}
type Named = { task: Task, holder: Holder, generation: number }
export type Action =
  | { do: 'wait' } | { do: 'slip' } | { do: 'acquire' | 'renew' | 'release' | 'check', at: Named } | { do: 'transfer', at: Named, next: Holder }
  | { do: 'child', at: Named, name: string, file: string }
  | { do: 'commit', at: Named, content: string, destination: 'atomic' | 'read only' }
  | { do: 'recover', task: Task, holder: Holder, content: string, reachable: boolean }
export type Weaker = 'trust an earlier check' | 'trust any clock' | 'ignore the generation' | 'the last second counts' | 'save the receipt later' |
  'receipt for any content' | 'receipt for any task' | 'ignore shared files' | 'renew after the end' | 'children may overlap' | 'children survive a transfer' | 'a refusal forgets the time'
export const start: State = { time: 0, slipped: false, used: 0, read: 0, leases: {}, grants: {}, receipt: null, writes: [], checked: null }
const lastTime = 3, seconds = 2, lastGeneration = 2
const receiptFor = (task: Task, holder: Holder, content: string) => [task, holder, content].join('/')
const id = ({ task, holder, generation }: Named) => [task, holder, generation].join('/')

export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string } | undefined {
  const now = s.time - (s.slipped ? 1 : 0)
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
  const { task, holder, generation } = a.at, lease = s.leases[task]
  const live = (item: Lease) => now < item.until
  const mine = lease?.holder === holder && lease.generation === generation && live(lease)
  const grant = a.do === 'acquire' ? s.grants[id(a.at)] : undefined
  // A repeat reports history, also when the clock is wrong.
  if (grant !== undefined) return to('granted ' + grant)
  if (a.do === 'commit') {
    if (a.destination === 'read only') return to('unsupported')
    if (s.receipt) {
      const [savedTask, by, content] = s.receipt.split('/')
      const same = by === holder && (savedTask === task || weaker === 'receipt for any task') && (content === a.content || weaker === 'receipt for any content')
      return to(same ? 'receipt' : 'conflict')
    }
  }
  read = Math.max(s.read, now)
  if (now < s.used && weaker !== 'trust any clock') return to('clock went back')
  // The time is saved with the refusal.
  const lost = () => to('lost', weaker === 'a refusal forgets the time' ? {} : { used: Math.max(s.used, now) })
  const save = (answer: string, next: Lease, change: Partial<State> = {}) => to(answer, { ...change, used: now, leases: { ...s.leases, [task]: next } })
  switch (a.do) {
    case 'acquire': {
      if ((lease?.generation ?? 0) !== generation || (lease && live(lease))) return lost()
      const taken = Object.entries(s.leases).some(([name, item]) => name !== task && live(item) && files[name as Task].some(file => (files[task] as readonly string[]).includes(file)))
      if (taken && weaker !== 'ignore shared files') return lost()
      if (generation === lastGeneration) return
      return save('granted ' + (generation + 1), { generation: generation + 1, holder, until: now + seconds, children: [] }, { grants: { ...s.grants, [id(a.at)]: generation + 1 } })
    }
    case 'renew':
      if (!mine && !(weaker === 'renew after the end' && lease?.holder === holder && lease.generation === generation)) return lost()
      return save('renewed', { ...lease!, until: Math.max(lease!.until, now + seconds) })
    case 'release': return mine ? save('released', { ...lease, until: now }) : lost()
    case 'transfer':
      if (!mine || a.next === holder) return lost()
      if (generation === lastGeneration) return
      return save('granted ' + (generation + 1), { generation: generation + 1, holder: a.next, until: now + seconds, children: weaker === 'children survive a transfer' ? lease.children : [] })
    case 'child':
      if (!mine || !(files[task] as readonly string[]).includes(a.file) || lease.children.some(child => child.name === a.name || (child.file === a.file && weaker !== 'children may overlap'))) return lost()
      return save('child', { ...lease, children: [...lease.children, { name: a.name, file: a.file }] })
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

// Written from the promises. Sharing is judged on real time, a late change on the latest time that
// any decision has read or that the store shows now. It never calls step.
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
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers }
}
const at = (holder: Holder, generation: number, task: Task = 't1') => ({ task, holder, generation })
const write = (holder: Holder, generation: number, content = 'x'): Action => ({ do: 'commit', at: at(holder, generation), content, destination: 'atomic' })
const claim: Action = { do: 'acquire', at: at('h1', 0) }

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
    'a refusal forgets the time': 'late write',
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
