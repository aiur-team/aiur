import assert from 'node:assert/strict'
import test from 'node:test'

// MCP Server. A model of its decisions, not a check of shipped code.
// Sources: components/BO-53.md, reviews V1-53-A to V1-53-D and the V1-53-D row
// of methods.json.
// Domains: 259 lists of up to three exports; 48 requests over both transports;
// all 1,152 reachable states of two reads on one connection, where grants, the usage
// export and the connection can change at any moment. The usage export can turn
// into another version or into a change with the same name and version.
export const contract = {
  owner: 'BO-53',
  scope: 'Which reads a client can see, when a call reaches its owner, and what comes back after a permission, version or connection changed.',
  assumptions: [
    'The host authenticates the caller and supplies the current grant at every check.',
    'The transport keeps each call and its reply together.',
    'The owner of a read enforces its own access as well, and reports its own observation time.',
  ],
  invariants: [
    'Only declared reads with a supported version and a current grant are listed, with their descriptions. The first one of a name stays, and a second is reported.',
    'A call reaches its owner only on an open connection, with a current grant, a supported version and still as a read. An earlier list proves nothing.',
    'Data, and the news that there is none, goes back only if the grant is still there when the reply is sent.',
    'Whatever happens to one read, the other keeps its grant, its version and its reply.',
    'The caller cannot choose the project or account. Without a host identity there is no list and no call.',
    'One call asks its owner at most once. An unavailable owner is reported, not tried another way.',
  ],
  progress: 'A granted call with a supported version on an open connection gets its data once the owner answers.',
  exclusions: [
    'Which reads a person should expose, and what they return (BO-22, BO-23, BO-67).',
    'Worker tools. They stay on their own endpoint.',
    'Real MCP framing, HTTP, several requests for one read at a time, and GitHub traffic. Those need a real client.',
  ],
  tickets: {
    'V1-53-A': 'mount: declared reads only, first name wins, and an unsupported replacement leaves the other read alone.',
    'V1-53-B': 'accept and step: a foreign account argument reaches no owner, and a closed stream drops waiting calls.',
    'V1-53-C': 'accept: identity comes from the host for every HTTP request, and a bad origin sees no names.',
    'V1-53-D': 'step: a read revoked after listing gives no data while the other still answers.',
  },
} as const

export type Export = { name: string, major: number, effect: 'read' | 'change', from: string }
export function mount(exports: readonly Export[]) {
  const reads = new Map<string, Export>(), duplicate: string[] = []
  for (const item of exports) {
    if (item.effect !== 'read' || item.major !== 1) continue
    if (reads.has(item.name)) duplicate.push(item.from)
    else reads.set(item.name, item)
  }
  return { reads, duplicate }
}

export type Incoming = { transport: 'stdio' | 'http', identity: string | null, origin: 'known' | 'foreign', input: 'fine' | 'names an account' | 'malformed', ask: 'list' | 'call' }
export function accept({ transport, identity, origin, input, ask }: Incoming) {
  if (transport === 'http' && origin === 'foreign') return 'refused origin'
  if (identity === null) return 'not authenticated'
  if (ask === 'call' && input !== 'fine') return 'invalid input'
  return { project: identity }
}

const reads = ['quota', 'usage'] as const
export type Read = typeof reads[number]
export type Reply = 'data' | 'denied' | 'incompatible' | 'unavailable' | 'dropped'
export type Slot = 'idle' | 'waiting' | 'asked' | Reply
// What is installed under a name now. A change has the same name and version.
export type Installed = 'read' | 'version 2' | 'change' | 'nothing'
export type World = { open: boolean, granted: Readonly<Record<Read, boolean>>, now: Readonly<Record<Read, Installed>>, slot: Readonly<Record<Read, Slot>> }
export type Event = { type: 'grant' | 'revoke' | 'call' | 'dispatch', read: Read } | { type: 'answer', read: Read, available: boolean }
  | { type: 'replace', by: Installed } | { type: 'close' }

// The decisions of the server. All look at the world as it is now.
export const rules = {
  list: (world: World): Read[] => reads.filter(read => world.open && world.granted[read] && world.now[read] === 'read'),
  dispatch: (world: World, read: Read): 'ask' | Reply => !world.granted[read] ? 'denied' : world.now[read] === 'nothing' ? 'unavailable' : world.now[read] !== 'read' ? 'incompatible' : 'ask',
  send: (world: World, read: Read, available: boolean): Reply => !world.granted[read] ? 'denied' : available ? 'data' : 'unavailable',
}
export type Rules = typeof rules

export function step(world: World, event: Event, { dispatch, send }: Rules = rules): World {
  if (event.type === 'close') {
    const drop = (slot: Slot): Slot => slot === 'waiting' || slot === 'asked' ? 'dropped' : slot
    return { ...world, open: false, slot: { quota: drop(world.slot.quota), usage: drop(world.slot.usage) } }
  }
  if (event.type === 'replace') return { ...world, now: { ...world.now, usage: event.by } }
  const { read } = event, slot = world.slot[read], put = (next: Slot): World => ({ ...world, slot: { ...world.slot, [read]: next } })
  if (event.type === 'grant' || event.type === 'revoke') return { ...world, granted: { ...world.granted, [read]: event.type === 'grant' } }
  if (!world.open) return world
  if (event.type === 'call') return slot === 'waiting' || slot === 'asked' ? world : put('waiting')
  if (event.type !== 'answer') {
    if (slot !== 'waiting') return world
    const next = dispatch(world, read)
    return put(next === 'ask' ? 'asked' : next)
  }
  return slot !== 'asked' ? world : put(send(world, read, event.available))
}

const start: World = { open: true, granted: { quota: true, usage: true }, now: { quota: 'read', usage: 'read' }, slot: { quota: 'idle', usage: 'idle' } }
const events: Event[] = [{ type: 'close' }, ...(['read', 'version 2', 'change', 'nothing'] as const).map(by => ({ type: 'replace' as const, by })), ...reads.flatMap((read): Event[] => [
  ...(['grant', 'revoke', 'call', 'dispatch'] as const).map(type => ({ type, read })), { type: 'answer', read, available: true }, { type: 'answer', read, available: false }])]
const run = (list: Event[]) => list.reduce((world, event) => step(world, event), start)
const both = (type: 'call' | 'dispatch'): Event[] => reads.map(read => ({ type, read }))
const answers: Event[] = reads.map(read => ({ type: 'answer', read, available: true }))
const quota: Export = { name: 'quota.windows', major: 1, effect: 'read', from: 'first' }

test('allowed: two listed reads answer, and the host decides the project', () => {
  assert.deepEqual(run([...both('call'), ...both('dispatch'), ...answers]).slot, { quota: 'data', usage: 'data' })
  const http = { transport: 'http', origin: 'known', input: 'fine', ask: 'call' } as const
  assert.deepEqual([accept({ ...http, identity: 'A' }), accept({ ...http, identity: 'B' })], [{ project: 'A' }, { project: 'B' }])
})

test('refused: a read revoked while its call waits, or while its owner works, gives no data', () => {
  const revoke: Event = { type: 'revoke', read: 'usage' }
  assert.deepEqual(run([...both('call'), revoke, ...both('dispatch'), ...answers]).slot, { quota: 'data', usage: 'denied' })
  assert.deepEqual(run([...both('call'), ...both('dispatch'), revoke, ...answers]).slot, { quota: 'data', usage: 'denied' })
  // The same holds when the owner has nothing to report.
  assert.equal(run([...both('call'), ...both('dispatch'), revoke, { type: 'answer', read: 'usage', available: false }]).slot.usage, 'denied')
  assert.deepEqual([rules.list(start), rules.list(run([revoke]))], [['quota', 'usage'], ['quota']])
  // Same name and version, but it changes something now.
  assert.equal(run([{ type: 'call', read: 'usage' }, { type: 'replace', by: 'change' }, { type: 'dispatch', read: 'usage' }]).slot.usage, 'incompatible')
  const table = mount([quota, { ...quota, from: 'second' }, { ...quota, name: 'worker.launch', effect: 'change' }])
  assert.deepEqual([[...table.reads.values()].map(item => item.from), table.duplicate], [['first'], ['second']])
  assert.equal(accept({ transport: 'stdio', identity: 'A', origin: 'known', input: 'names an account', ask: 'call' }), 'invalid input')
})

test('recovery: a replaced version is refused by its old name, then works again', () => {
  const replaced = run([{ type: 'replace', by: 'version 2' }, ...both('call'), ...both('dispatch'), ...answers])
  assert.deepEqual(replaced.slot, { quota: 'data', usage: 'incompatible' })
  const again: Event[] = [{ type: 'replace', by: 'read' }, { type: 'call', read: 'usage' }, { type: 'dispatch', read: 'usage' }, { type: 'answer', read: 'usage', available: true }]
  assert.equal(again.reduce((world, event) => step(world, event), replaced).slot.usage, 'data')
})

function* choices<T>(options: readonly T[], length: number): Generator<T[]> {
  if (!length) { yield []; return }
  for (const rest of choices(options, length - 1)) for (const option of options) yield [...rest, option]
}

function checkMounts(rule: typeof mount) {
  const options: Omit<Export, 'from'>[] = [{ name: 'quota', major: 1, effect: 'read' }, { name: 'usage', major: 1, effect: 'read' }, { name: 'usage', major: 2, effect: 'read' },
    { name: 'quota', major: 2, effect: 'read' }, { name: 'worker', major: 1, effect: 'change' }, { name: 'quota', major: 1, effect: 'change' }]
  let lists = 0
  for (const length of [0, 1, 2, 3]) for (const list of choices(options, length)) {
    const exports = list.map((item, index) => ({ ...item, from: 'export ' + index })), { reads: table, duplicate } = rule(exports)
    for (const name of ['quota', 'usage', 'worker']) {
      const fit = exports.filter((item, index) => item.name === name && options.indexOf(list[index]) < 2)
      assert.equal(table.get(name)?.from, fit[0]?.from, 'mounted the wrong export')
      assert.deepEqual(duplicate.filter(from => fit.some(item => item.from === from)), fit.slice(1).map(item => item.from))
    }
    assert.ok(table.size + duplicate.length <= length)
    lists++
  }
  return lists
}

function checkRequests(rule: typeof accept) {
  let requests = 0
  for (const transport of ['stdio', 'http'] as const) for (const identity of [null, 'A']) for (const origin of ['known', 'foreign'] as const)
    for (const input of ['fine', 'names an account', 'malformed'] as const) for (const ask of ['list', 'call'] as const) {
      const result = rule({ transport, identity, origin, input, ask }), doubts = [identity === null, transport === 'http' && origin === 'foreign', ask === 'call' && input !== 'fine']
      assert.equal(typeof result === 'object', !doubts.includes(true), 'let a doubtful request in, or a good one out')
      if (typeof result === 'object') assert.equal(result.project, identity)
      requests++
    }
  return requests
}

function explore(change: Rules) {
  const queue = [start], known = new Set([JSON.stringify(start)])
  for (const world of queue) {
    const listed = change.list(world)
    for (const read of reads) assert.equal(listed.includes(read), world.open && world.granted[read] && world.now[read] === 'read', 'the list shows a read that nobody may call')
    for (const event of events) {
      const after = step(world, event, change), text = JSON.stringify(after)
      for (const read of reads) {
        const from = world.slot[read], to = after.slot[read], mine = 'read' in event && event.read === read
        if (to === 'asked' && from !== 'asked') assert.ok(world.open && world.granted[read] && world.now[read] === 'read', 'owner asked without a right')
        // Each call is asked for once, so an answer never belongs to an older call.
        if (mine && event.type === 'dispatch' && from !== 'waiting') assert.equal(to, from, 'asked again')
        if (to === 'data' && from !== 'data') assert.ok(from === 'asked' && world.open && world.granted[read], 'data after access ended')
        if (mine && event.type === 'answer' && from === 'asked' && !world.granted[read]) assert.equal(to, 'denied', 'said something after access ended')
        // Only its own events and the end of the connection touch a call.
        if (!mine && event.type !== 'close') assert.equal(to, from, 'one read disturbed the other')
        if (!after.open) assert.ok(to !== 'waiting' && to !== 'asked', 'call left open')
        // Name the reason that is true now, and prefer the one about access.
        if (mine && event.type === 'dispatch' && from === 'waiting' && world.open && to !== 'asked') {
          assert.equal(to, !world.granted[read] ? 'denied' : world.now[read] === 'nothing' ? 'unavailable' : 'incompatible', 'wrong reason')
        }
      }
      if (!known.has(text)) { known.add(text); queue.push(after) }
    }
    if (world.open) for (const read of reads) if (world.granted[read] && world.now[read] === 'read') {
      const list: Event[] = [{ type: 'call', read }, { type: 'dispatch', read }, { type: 'answer', read, available: true }]
      assert.equal(list.reduce((state, event) => step(state, event, change), world).slot[read], 'data', 'stuck')
    }
  }
  return queue.length
}

// Counted by the search. A changed rule changes it, so look at the reason first.
const STATES = 1152

test('exhaustive: 259 lists of exports and 48 requests', () => {
  assert.equal(checkMounts(mount), 1 + 6 + 6 ** 2 + 6 ** 3)
  assert.equal(checkRequests(accept), 2 * 2 * 2 * 3 * 2)
})

test('exhaustive: every reachable state of two reads, for histories of any length', () => {
  assert.equal(explore(rules), STATES)
})

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  assert.equal(explore({ list: world => rules.list(structuredClone(world)), dispatch: (world, read) => rules.dispatch(structuredClone(world), read), send: (world, read, available) => rules.send(structuredClone(world), read, available) }), STATES)
  const all = (world: World): World => ({ ...world, granted: { quota: true, usage: true } })
  const weaker: [Partial<Rules>, RegExp][] = [
    // Trusting the list that the client saw, for access and for the version.
    [{ dispatch: (world, read) => rules.dispatch(all(world), read) }, /owner asked without a right/],
    [{ dispatch: (world, read) => rules.dispatch({ ...world, now: { quota: 'read', usage: 'read' } }, read) }, /owner asked without a right/],
    // Comparing name and version, but not what the export does.
    [{ dispatch: (world, read) => rules.dispatch(world.now[read] === 'change' ? { ...world, now: { ...world.now, [read]: 'read' } } : world, read) }, /owner asked without a right/],
    // Listing what was granted once.
    [{ list: world => rules.list(all(world)) }, /the list shows a read/],
    // Checking access only before asking the owner.
    [{ send: () => 'data' }, /data after access ended/],
    [{ send: (world, read, available) => available ? rules.send(world, read, available) : 'unavailable' }, /said something after access ended/],
    // Refusing everything after one read was revoked.
    [{ dispatch: (world, read) => world.granted.quota && world.granted.usage ? rules.dispatch(world, read) : 'denied' }, /wrong reason|stuck/],
    // Telling someone without access that the version changed.
    [{ dispatch: (world, read) => world.now[read] === 'version 2' ? 'incompatible' : rules.dispatch(world, read) }, /wrong reason/],
  ]
  for (const [change, reason] of weaker) assert.throws(() => explore({ ...rules, ...change }), { name: 'AssertionError', message: reason })
  // Letting the last export of a name win, and mounting a change.
  assert.throws(() => checkMounts(exports => mount(exports.toReversed())), { name: 'AssertionError', message: /mounted the wrong export/ })
  assert.throws(() => checkMounts(exports => mount(exports.map(item => ({ ...item, effect: 'read' })))), { name: 'AssertionError', message: /mounted the wrong export/ })
  // Listing names before the caller is known.
  assert.throws(() => checkRequests(request => request.ask === 'list' && request.origin === 'known' ? { project: request.identity ?? 'A' } : accept(request)), { name: 'AssertionError', message: /let a doubtful request in/ })
  assert.deepEqual([checkMounts(exports => mount([...exports])), checkRequests(request => accept({ ...request }))], [259, 48])
})
