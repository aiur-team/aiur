import assert from 'node:assert/strict'
import test from 'node:test'

// Session Launcher. A model of its decisions, not a check of shipped code.
// Sources: components/BO-65.md, reviews V1-65-A to V1-65-C and the V1-65-B row
// of methods.json.
// Domains: 1,024 pairs of requests for a shell; 974 answers of the terminal
// manager; 6,448 reachable states of one project shell with two clients, where
// replies are lost, a shell dies or is replaced, someone else takes the name and the manager
// restarts with the same numbers; 9,772 reachable states of two agent tabs
// beside a tab of the user.
export const contract = {
  owner: 'BO-65',
  scope: 'Which local shell or agent tab a request means, when a new one is made, and when a client may return to it.',
  assumptions: [
    'The terminal manager creates a named session in one step and reports server, session, pane, starting folder and life correctly.',
    'Each start of the manager has its own identity. Session and pane numbers can repeat after a restart.',
    'Runner says which worker belongs to an attempt, and keeps the reservation of its tab (BO-01).',
  ],
  invariants: [
    'Host, user, real folder and profile together name one shell. Short names and paths do not.',
    'Two requests at once or a lost reply still make one shell.',
    'A client returns only to the same server, session and living pane, by their numbers, in the folder where it started. A replacement with the same name is left alone.',
    'Fields that are missing mean unsupported. An empty answer means not found, never a match.',
    'An attempt gets at most one tab, ever. Its worker has to be the original one.',
    'Only a finished tab with a saved result is closed, and only by its own reference. Other tabs stay.',
    'Nothing here starts, stops or restarts an agent.',
  ],
  progress: 'While the shell lives, every client that knows it can return. Without a session, a request in a known folder makes one.',
  exclusions: [
    'Choosing the workspace (BO-26) and recovery of an attempt (BO-01).',
    'Shells on another machine.',
    'A real terminal manager, its versions and its matching of names.',
  ],
  tickets: {
    'V1-65-A': 'shellKey: one real folder and profile, one shell. An unknown folder stops before anything is made.',
    'V1-65-B': 'inspect and step: one create, exact identity, unsupported when a field is missing.',
    'V1-65-C': 'step and tabs traces: return after closing, stale after a replacement, and close only an owned finished tab.',
  },
} as const

// Two paths can lead to one real folder. An unknown path leads nowhere.
export type Place = { host: string, user: string, path: string, profile: string }
const real: Readonly<Record<string, string>> = { '/w/one/app': '/w/one/app', '/link/app': '/w/one/app', '/w/two/app': '/w/two/app' }
export function shellKey({ host, user, path, profile }: Place): string | null {
  const root = Object.hasOwn(real, path) ? real[path] : null
  return root === null ? null : JSON.stringify([host, user, root, profile])
}

// What the manager reports about the exact name. Null means a missing field.
export type Pane = { server: number | null, session: number | null, pane: number | null, root: 'mine' | 'other' | null, dead: boolean | null }
export type Binding = { server: number, session: number, pane: number }
export function inspect(panes: readonly Pane[], expected: Binding | null): Binding | 'none' | 'unsupported' | 'wrong workspace' | 'stale' {
  if (panes.length === 0) return expected ? 'stale' : 'none'
  const [{ server, session, pane, root, dead }] = panes
  if (panes.length > 1 || server === null || session === null || pane === null || root === null || dead === null) return 'unsupported'
  if (expected && (expected.server !== server || expected.session !== session || expected.pane !== pane)) return 'stale'
  if (root !== 'mine') return 'wrong workspace'
  return dead ? 'stale' : { server, session, pane }
}

type Session = { id: number, pane: number, root: 'mine' | 'other', dead: boolean, moved: boolean }
export type World = { server: 1 | 2, next: number, session: Session | null, known: readonly [Binding | null, Binding | null], attached: readonly [Binding | null, Binding | null] }
export type Event = { type: 'open' | 'open, reply lost' | 'return' | 'leave', by: 0 | 1 } | { type: 'pane dies' | 'pane is replaced' | 'session ends' | 'other takes the name' | 'folder changes' | 'manager restarts' }
export const rules = { inspect, create: (world: World) => world.session === null }
export type Rules = typeof rules
export const start: World = { server: 1, next: 0, session: null, known: [null, null], attached: [null, null] }
const put = (pair: World['known'], by: 0 | 1, value: Binding | null): World['known'] => by === 0 ? [value, pair[1]] : [pair[0], value]
const report = ({ server, session }: World): Pane[] => session ? [{ server, session: session.id, pane: session.pane, root: session.root, dead: session.dead }] : []
const make = (world: World, root: 'mine' | 'other'): World => ({ ...world, next: world.next + 1, session: { id: world.next, pane: 0, root, dead: false, moved: false } })
export function step(world: World, event: Event, allow: Rules = rules): World {
  switch (event.type) {
    case 'open': case 'open, reply lost': {
      const made = allow.create(world) ? make(world, 'mine') : world
      const found = allow.inspect(report(made), null)
      return typeof found === 'object' && event.type === 'open' ? { ...made, known: put(world.known, event.by, found) } : made
    }
    case 'return': {
      const binding = world.known[event.by], found = binding && allow.inspect(report(world), binding)
      return found && typeof found === 'object' ? { ...world, attached: put(world.attached, event.by, { server: world.server, session: world.session!.id, pane: world.session!.pane }) } : world
    }
    case 'leave': return { ...world, attached: put(world.attached, event.by, null) }
    case 'pane dies': return world.session ? { ...world, session: { ...world.session, dead: true }, attached: [null, null] } : world
    // Same session and folder, but a new shell. The tests need only one of these.
    case 'pane is replaced': return world.session?.pane === 0 ? { ...world, session: { ...world.session, pane: 1, dead: false }, attached: [null, null] } : world
    case 'session ends': return { ...world, session: null, attached: [null, null] }
    case 'other takes the name': return world.session ? world : make(world, 'other')
    case 'folder changes': return world.session ? { ...world, session: { ...world.session, moved: true } } : world
    case 'manager restarts': return world.server === 1 ? { ...world, server: 2, next: 0, session: null, attached: [null, null] } : world
  }
}
const run = (events: readonly Event[]) => events.reduce((world, event) => step(world, event), start)

// Agent tabs in the project session. Titles may repeat and prove nothing.
export type Attempt = 'X' | 'Y'
export type Tab = { ref: number, owner: Attempt | 'user', worker: number, finished: boolean, saved: boolean }
export type Desk = { tabs: readonly Tab[], next: number, reserved: Readonly<Record<Attempt, number | null>>, worker: Readonly<Record<Attempt, number>> }
const limit = 3
export function prepare(desk: Desk, attempt: Attempt): { desk: Desk, reply: { tab: number, created: boolean } | 'stale' | 'full' } {
  const ref = desk.reserved[attempt]
  // The place alone is not enough. Attempt and worker have to be the original ones.
  if (ref !== null) return { desk, reply: desk.tabs.some(tab => tab.ref === ref && tab.owner === attempt && tab.worker === desk.worker[attempt]) ? { tab: ref, created: false } : 'stale' }
  if (desk.tabs.length >= limit) return { desk, reply: 'full' }
  const tab: Tab = { ref: desk.next, owner: attempt, worker: desk.worker[attempt], finished: false, saved: false }
  return { desk: { ...desk, tabs: [...desk.tabs, tab], next: desk.next + 1, reserved: { ...desk.reserved, [attempt]: tab.ref } }, reply: { tab: tab.ref, created: true } }
}
export function use(desk: Desk, action: 'focus' | 'retire', attempt: Attempt, ref: number): 'done' | 'denied' | 'stale' | 'unfinished' {
  if (desk.reserved[attempt] !== ref) return 'denied'
  const tab = desk.tabs.find(item => item.ref === ref)
  if (!tab || tab.owner !== attempt || tab.worker !== desk.worker[attempt]) return 'stale'
  return action === 'focus' || (tab.finished && tab.saved) ? 'done' : 'unfinished'
}

test('allowed: two paths share one shell, and both clients return to it', () => {
  const place = { host: 'h', user: 'u', path: '/w/one/app', profile: 'p' }
  assert.equal(shellKey(place), shellKey({ ...place, path: '/link/app' }))
  const both = run([{ type: 'open', by: 0 }, { type: 'open', by: 1 }, { type: 'return', by: 0 }, { type: 'return', by: 1 }])
  assert.deepEqual([both.next, both.attached], [1, [{ server: 1, session: 0, pane: 0 }, { server: 1, session: 0, pane: 0 }]])
})

test('refused: another worktree, a missing folder, a missing field, an empty answer and another folder', () => {
  const place = { host: 'h', user: 'u', path: '/w/one/app', profile: 'p' }
  assert.notEqual(shellKey(place), shellKey({ ...place, path: '/w/two/app' }))
  assert.equal(shellKey({ ...place, path: '/gone' }), null)
  const pane: Pane = { server: 1, session: 0, pane: 0, root: 'mine', dead: false }, binding = { server: 1, session: 0, pane: 0 }
  assert.equal(inspect([{ ...pane, dead: null }], binding), 'unsupported')
  assert.deepEqual([inspect([{ ...pane, pane: null }], binding), inspect([{ ...pane, pane: 1 }], binding)], ['unsupported', 'stale'])
  assert.equal(inspect([], binding), 'stale')
  assert.equal(inspect([{ ...pane, root: 'other' }], null), 'wrong workspace')
  assert.equal(inspect([{ ...pane, dead: true }], binding), 'stale')
})

test('recovery: a lost reply finds the same shell, and a restart with the same numbers is stale', () => {
  const lost = run([{ type: 'open, reply lost', by: 0 }, { type: 'folder changes' }, { type: 'open', by: 0 }, { type: 'return', by: 0 }])
  assert.deepEqual([lost.next, lost.attached[0]], [1, { server: 1, session: 0, pane: 0 }])
  const replaced = run([{ type: 'open', by: 0 }, { type: 'manager restarts' }, { type: 'open', by: 1 }])
  assert.deepEqual(replaced.known, [{ server: 1, session: 0, pane: 0 }, { server: 2, session: 0, pane: 0 }])
  assert.equal(step(replaced, { type: 'return', by: 0 }), replaced)
  // The shell died and a new one took its place in the same session.
  const again = run([{ type: 'open', by: 0 }, { type: 'pane dies' }, { type: 'pane is replaced' }])
  assert.equal(step(again, { type: 'return', by: 0 }), again)
  // The tab of a finished attempt is gone. A second one is never made.
  const empty: Desk = { tabs: [], next: 0, reserved: { X: null, Y: null }, worker: { X: 1, Y: 1 } }, made = prepare(empty, 'X').desk
  assert.deepEqual(prepare(made, 'X').reply, { tab: 0, created: false })
  assert.equal(prepare({ ...made, tabs: [] }, 'X').reply, 'stale')
  // Another worker for the attempt, or a tab of the user in its place.
  const mine: Tab = { ref: 0, owner: 'user', worker: 1, finished: true, saved: true }
  for (const desk of [{ ...made, worker: { X: 2, Y: 1 } }, { ...made, tabs: [mine] }]) assert.deepEqual([prepare(desk, 'X').reply, use(desk, 'focus', 'X', 0), use(desk, 'retire', 'X', 0)], ['stale', 'stale', 'stale'])
})

const flags = [false, true]
function checkKeys(rule: typeof shellKey) {
  const places: Place[] = ['h', 'h/u'].flatMap(host => ['u', 'u/u'].flatMap(user => ['/w/one/app', '/link/app', '/w/two/app', '/gone'].flatMap(path => ['p', 'q'].map(profile => ({ host, user, path, profile })))))
  let pairs = 0
  for (const a of places) for (const b of places) {
    const [left, right] = [rule(a), rule(b)], folder = (place: Place) => ({ '/w/one/app': 1, '/link/app': 1, '/w/two/app': 2 })[place.path] ?? 0
    assert.equal(left === null, folder(a) === 0, 'opened an unknown folder')
    if (left !== null && right !== null) {
      const same = a.host === b.host && a.user === b.user && folder(a) === folder(b) && a.profile === b.profile
      assert.equal(left === right, same, same ? 'two shells for one place' : 'one shell for two places')
    }
    pairs++
  }
  return pairs
}

function checkInspect(rule: typeof inspect) {
  let answers = 0
  const panes: Pane[] = []
  for (const server of [1, 2, null]) for (const session of [0, 1, null]) for (const pane of [0, 1, null]) for (const root of ['mine', 'other', null] as const) for (const dead of [false, true, null]) panes.push({ server, session, pane, root, dead })
  for (const expected of [null, { server: 1, session: 0, pane: 0 }]) for (const list of [[], ...panes.map(pane => [pane]), ...panes.map(pane => [pane, panes[0]])]) {
    const found = rule(list, expected)
    if (typeof found === 'object') {
      assert.equal(list.length, 1, 'matched an empty or double answer')
      assert.ok(!Object.values(list[0]).includes(null), 'guessed a missing field')
      assert.ok(list[0].root === 'mine' && list[0].dead === false, 'joined a wrong or dead shell')
      assert.deepEqual(found, { server: list[0].server, session: list[0].session, pane: list[0].pane }, 'reported another shell')
      if (expected) assert.deepEqual(found, expected, 'joined a replacement')
    } else if (list.length > 1 || list.length === 1 && Object.values(list[0]).includes(null)) assert.equal(found, 'unsupported', 'gave a reason that nobody knows')
    else if (found === 'none') assert.ok(list.length === 0 && !expected, 'hid a session')
    else if (list.length === 1 && list[0].root === 'mine' && list[0].dead === false) assert.ok(expected && (list[0].server !== 1 || list[0].session !== 0 || list[0].pane !== 0), 'refused the original shell')
    answers++
  }
  return answers
}

function exploreShell(allow: Rules) {
  const events: Event[] = [...([0, 1] as const).flatMap(by => (['open', 'open, reply lost', 'return', 'leave'] as const).map(type => ({ type, by }))),
    ...(['pane dies', 'pane is replaced', 'session ends', 'other takes the name', 'folder changes', 'manager restarts'] as const).map(type => ({ type }))]
  const queue = [start], seen = new Set([JSON.stringify(start)])
  let returned = 0
  for (const world of queue) for (const event of events) {
    const next = step(world, event, allow)
    if (event.type.startsWith('open') && next.next > world.next) assert.equal(world.session, null, 'made a second shell')
    if (event.type.startsWith('open') && !world.session) assert.equal(next.session?.root, 'mine', 'made no shell')
    if (event.type === 'open' && next.known !== world.known) assert.ok(next.session!.root === 'mine' && !next.session!.dead, 'took over a foreign or dead shell')
    if (event.type === 'return') {
      const known = world.known[event.by], mine = world.session && known?.server === world.server && known.session === world.session.id && known.pane === world.session.pane
      if (next !== world) assert.ok(mine && !world.session!.dead, 'returned to a replacement')
      else assert.ok(!mine || world.session!.dead, 'could not return to a living shell')
      returned += Number(next !== world)
    }
    // Three sessions in one server are enough to meet every number again.
    if (next.next > 3) continue
    const key = JSON.stringify(next)
    if (!seen.has(key)) { seen.add(key); queue.push(next) }
  }
  assert.ok(returned > 0, 'nobody can return')
  return seen.size
}

export const tabRules = { prepare, use }
function exploreTabs(allow: typeof tabRules) {
  type State = { desk: Desk, made: Record<Attempt, number> }
  const first: State = { desk: { tabs: [{ ref: 0, owner: 'user', worker: 0, finished: true, saved: true }], next: 1, reserved: { X: null, Y: null }, worker: { X: 1, Y: 1 } }, made: { X: 0, Y: 0 } }
  const queue = [first], seen = new Set([JSON.stringify(first)])
  let closed = 0
  for (const { desk, made } of queue) {
    const next: State[] = []
    for (const attempt of ['X', 'Y'] as const) {
      const { desk: after, reply } = allow.prepare(desk, attempt), created = typeof reply === 'object' && reply.created
      assert.ok(after.tabs.length <= limit, 'went over the limit')
      if (created) assert.equal(made[attempt], 0, 'made a second tab for one attempt')
      if (typeof reply === 'object') {
        const tab = after.tabs.find(item => item.ref === reply.tab)
        assert.equal(tab?.owner, attempt, 'gave away another tab')
        assert.equal(tab?.worker, desk.worker[attempt], 'gave back a tab with a replaced worker')
      }
      if (reply === 'full') assert.equal(desk.tabs.length, limit, 'refused with room left')
      next.push({ desk: after, made: { ...made, [attempt]: made[attempt] + Number(created) } })
      // The worker is replaced once by Runner.
      if (desk.worker[attempt] === 1 && made[attempt]) next.push({ desk: { ...desk, worker: { ...desk.worker, [attempt]: 2 } }, made })
      for (const ref of desk.tabs.map(tab => tab.ref)) for (const action of ['focus', 'retire'] as const) {
        const tab = desk.tabs.find(item => item.ref === ref)!, result = allow.use(desk, action, attempt, ref), mine = tab.owner === attempt
        if (desk.reserved[attempt] !== ref) assert.equal(result, 'denied', 'used the tab of someone else')
        if (result === 'done') {
          assert.ok(mine, 'used the tab of someone else')
          assert.equal(tab.worker, desk.worker[attempt], 'used a tab with a replaced worker')
          if (action === 'retire') {
            assert.ok(tab.finished && tab.saved, 'closed unfinished or unsaved work')
            next.push({ desk: { ...desk, tabs: desk.tabs.filter(item => item !== tab) }, made })
            closed++
          }
        } else if (mine && tab.worker === desk.worker[attempt]) assert.ok(action === 'retire' && !(tab.finished && tab.saved), 'refused the original tab')
      }
    }
    for (const tab of desk.tabs) {
      const change = (part: Partial<Tab>): State => ({ desk: { ...desk, tabs: desk.tabs.map(item => item === tab ? { ...item, ...part } : item) }, made })
      // The user can also get a tab in the place of an agent.
      if (tab.owner !== 'user') next.push(change({ owner: 'user', finished: true, saved: true }))
      next.push(change({ finished: true }), change({ saved: true }), { desk: { ...desk, tabs: desk.tabs.filter(item => item !== tab) }, made })
    }
    // The user opens one more tab, perhaps with the same title.
    if (desk.next < 4 && desk.tabs.length < limit) next.push({ desk: { ...desk, next: desk.next + 1, tabs: [...desk.tabs, { ref: desk.next, owner: 'user', worker: 0, finished: true, saved: true }] }, made })
    for (const state of next) {
      const key = JSON.stringify(state)
      if (!seen.has(key)) { seen.add(key); queue.push(state) }
    }
  }
  assert.ok(closed > 0, 'no tab can be closed')
  return seen.size
}

test('exhaustive: pairs of requests and answers of the manager', () => assert.deepEqual([checkKeys(shellKey), checkInspect(inspect)], [1024, 974]))
test('exhaustive: one shell, and only the original one is joined', () => assert.equal(exploreShell(rules), 6448))
test('exhaustive: one tab for each attempt, and no other tab is touched', () => assert.equal(exploreTabs(tabRules), 9772))

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (work: () => unknown, message: RegExp) => assert.throws(work, { name: 'AssertionError', message })
  // A key joined with slashes, a short name, the path as typed, and an unknown folder.
  fails(() => checkKeys(place => shellKey(place) && [place.host, place.user, real[place.path], place.profile].join('/')), /one shell for two places/)
  fails(() => checkKeys(place => shellKey(place) && shellKey({ ...place, path: '/w/one/app' })), /one shell for two places/)
  fails(() => checkKeys(place => shellKey(place) && JSON.stringify(place)), /two shells for one place/)
  fails(() => checkKeys(place => shellKey(place) ?? place.path), /opened an unknown folder/)
  // Taking the first of two answers, filling a gap, and forgetting one part.
  fails(() => checkInspect((panes, expected) => inspect(panes.slice(0, 1), expected)), /matched an empty or double answer/)
  fails(() => checkInspect((panes, expected) => inspect(panes.map(pane => ({ ...pane, dead: pane.dead ?? false })), expected)), /guessed a missing field/)
  fails(() => checkInspect((panes, expected) => inspect(panes.map(pane => ({ ...pane, dead: pane.dead && false })), expected)), /joined a wrong or dead shell/)
  fails(() => checkInspect((panes, expected) => inspect(panes.map(pane => ({ ...pane, root: pane.root ?? 'other' })), expected)), /gave a reason that nobody knows/)
  fails(() => checkInspect(panes => inspect(panes, null)), /joined a replacement|hid a session/)
  const seen = (change: (pane: Pane, expected: Binding | null) => Pane): Rules => ({ ...rules, inspect: (panes, expected) => inspect(panes.map(pane => change(pane, expected)), expected) })
  fails(() => exploreShell({ ...rules, create: () => true }), /made a second shell/)
  fails(() => exploreShell({ ...rules, create: () => false }), /made no shell/)
  fails(() => exploreShell(seen(pane => ({ ...pane, root: 'mine' }))), /took over a foreign or dead shell/)
  fails(() => exploreShell(seen((pane, expected) => expected ? { ...pane, server: expected.server } : pane)), /returned to a replacement/)
  fails(() => exploreShell(seen((pane, expected) => expected ? { ...pane, session: expected.session } : pane)), /returned to a replacement/)
  fails(() => exploreShell(seen((pane, expected) => expected ? { ...pane, pane: expected.pane } : pane)), /returned to a replacement/)
  fails(() => exploreShell(seen((pane, expected) => expected ? { ...pane, dead: false } : pane)), /returned to a replacement/)
  const tabs: [Partial<typeof tabRules>, RegExp][] = [
    [{ prepare: (desk, attempt) => prepare(desk.tabs.some(tab => tab.ref === desk.reserved[attempt]) ? desk : { ...desk, reserved: { ...desk.reserved, [attempt]: null } }, attempt) }, /made a second tab for one attempt/],
    [{ prepare: (desk, attempt) => desk.tabs.length >= limit && desk.reserved[attempt] === null ? { ...prepare({ ...desk, tabs: [] }, attempt), desk: { ...desk, tabs: [...desk.tabs, desk.tabs[0]] } } : prepare(desk, attempt) }, /went over the limit/],
    [{ use: (desk, action, attempt, ref) => use({ ...desk, tabs: desk.tabs.map(tab => ({ ...tab, owner: attempt })), reserved: { ...desk.reserved, [attempt]: ref }, worker: { ...desk.worker, [attempt]: desk.tabs.find(tab => tab.ref === ref)!.worker } }, action, attempt, ref) }, /used the tab of someone else/],
    // Looking only at the place of the tab, or not at its worker.
    [{ prepare: (desk, attempt) => { const ref = desk.reserved[attempt]; return desk.tabs.some(tab => tab.ref === ref) ? { desk, reply: { tab: ref!, created: false } } : prepare(desk, attempt) } }, /gave (away another tab|back a tab with a replaced worker)/],
    [{ prepare: (desk, attempt) => ({ ...prepare({ ...desk, worker: { X: 1, Y: 1 } }, attempt) }) }, /gave back a tab with a replaced worker/],
    [{ use: (desk, action, attempt, ref) => use({ ...desk, tabs: desk.tabs.map(tab => tab.ref === desk.reserved[attempt] ? { ...tab, owner: attempt } : tab) }, action, attempt, ref) }, /used the tab of someone else/],
    [{ use: (desk, action, attempt, ref) => use({ ...desk, worker: { X: 1, Y: 1 } }, action, attempt, ref) }, /used a tab with a replaced worker/],
    [{ use: (desk, action, attempt, ref) => use(desk, action, attempt, ref) === 'unfinished' && desk.tabs.find(tab => tab.ref === ref)!.finished ? 'done' : use(desk, action, attempt, ref) }, /closed unfinished or unsaved work/],
    [{ use: () => 'denied' }, /refused the original tab/],
  ]
  for (const [change, reason] of tabs) fails(() => exploreTabs({ ...tabRules, ...change }), reason)
  // The unchanged rules pass in the same kind of wrapper.
  assert.equal(checkKeys(place => shellKey({ ...place })), 1024)
  assert.equal(checkInspect((panes, expected) => inspect(panes.map(pane => ({ ...pane })), expected)), 974)
  assert.equal(exploreShell({ ...seen(pane => ({ ...pane })), create: world => rules.create({ ...world }) }), 6448)
  assert.equal(exploreTabs({ prepare: (desk, attempt) => prepare({ ...desk }, attempt), use: (desk, action, attempt, ref) => use({ ...desk }, action, attempt, ref) }), 9772)
})
