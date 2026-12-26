import assert from 'node:assert/strict'
import test from 'node:test'
import {
  type Row,
  find,
  open,
  type Target,
  type Pane,
  parts,
  attach,
  target,
  type Event,
  start,
  rules,
  type Rules,
  step,
  pane
} from './rules.mts'

const events: Event[] = [
  'look',
  'leave',
  'connection drops',
  'worker sleeps',
  'worker is replaced',
  'worker ends',
  'only writable views',
  'only waking views',
  'command',
  'command, reply lost',
  'look up',
  'other account',
  'plan access ends'
]

const flags = [false, true]

function choices<T>(items: readonly T[], length: number): T[][] {
  return length === 0 ? [[]] : choices(items, length - 1).flatMap(start => items.map(item => [...start, item]))
}

/** Searches every list of four rows. */
export function checkSearch(rule: typeof find) {
  let count = 0
  const rows: Row[] = [
    { repository: 'repo-a', ticket: 42 },
    { repository: 'repo-b', ticket: 42 },
    { repository: 'repo-a', ticket: 421 },
    { repository: 'x/repo-a', ticket: 42 },
    { repository: 'repo-a', ticket: 4 }
  ]
  for (const list of choices(rows, 4)) {
    const found = rule(list, 'repo-a/42'),
      places = list.flatMap((row, index) => (row === rows[0] ? [index] : []))
    if (typeof found === 'number') assert.ok(places.length === 1 && places[0] === found, 'opened another ticket')
    else
      assert.equal(
        found,
        places.length ? 'listed twice' : 'not found',
        places.length === 1 ? 'missed the ticket' : 'wrong reason'
      )
    count++
  }
  return count
}

/** Tries every way to open a file. */
export function checkOpen(rule: typeof open) {
  let count = 0
  for (const access of flags)
    for (const there of flags)
      for (const readable of flags)
        for (const viewer of ['less', 'built in', 'none'] as const) {
          const found = rule({ access, there, readable }, viewer),
            started = found === 'less' || found === 'built in'
          if (started) {
            assert.ok(access, 'opened a plan without access')
            assert.ok(there && readable, 'started a viewer without a file')
            assert.equal(found, viewer, 'started another viewer')
          }
          if (!access) assert.equal(found, 'denied', 'spoke about a plan without access')
          if (access && there && readable && viewer !== 'none') assert.ok(started, 'refused a readable plan')
          count++
        }
  return count
}

/** Offers every kind of pane. */
export function checkPanes(rule: typeof attach) {
  let count = 0
  for (let bits = 0; bits < 64; bits++)
    for (const state of ['awake', 'asleep', 'gone'] as const)
      for (const mode of ['read-only', 'writable', 'wakes the worker'] as const)
        for (const more of [0, 1, 2]) {
          if (more === 2 && bits) continue
          const other: Target = { host: 'x', account: 'B', project: 'q', session: 't', pane: 2, worker: 2 }
          const changed = {
            ...target,
            state,
            mode,
            ...Object.fromEntries(parts.flatMap((part, index) => (bits & (1 << index) ? [[part, other[part]]] : [])))
          } as Pane
          // Alone, beside a stranger, or beside its own double.
          const list = more === 0 ? [changed] : more === 1 ? [{ ...pane, ...other }, changed] : [changed, { ...changed }],
            found = rule(target, list)
          if (found === 'show') {
            assert.equal(bits, 0, 'showed another pane')
            assert.notEqual(more, 2, 'chose between two panes')
            assert.equal(state, 'awake', 'showed a sleeping worker')
            assert.equal(mode, 'read-only', 'showed a view that can change something')
          }
          assert.equal(
            found,
            bits ? 'stay' : more === 2 ? 'ambiguous' : state !== 'awake' ? 'stay' : mode === 'read-only' ? 'show' : 'unsupported',
            'wrong answer about a pane'
          )
          count++
        }
  return count
}

/** Searches every reachable state and watches the worker. */
export function explore(allow: Rules) {
  const queue = [start],
    seen = new Set([JSON.stringify(start)])
  let shown = 0
  for (const world of queue)
    for (const event of events) {
      const next = step(world, event, allow),
        outside = event.startsWith('worker')
      assert.equal(next.touched, 0, 'looking changed a worker')
      if (!outside) assert.deepEqual([next.worker, next.state], [world.worker, world.state], 'the viewer changed the work')
      const mark = allow.mark(next)
      if (next.account !== 'A' || !next.readable) assert.equal(mark, null, 'showed the mark of another account')
      else assert.equal(mark, 'repo-a/42', 'lost the marked row')
      if (event === 'look' && next.view === 'live' && world.view !== 'live') {
        assert.ok(world.worker === 1 && world.account === 'A' && world.readable, 'showed the worker of someone else')
        assert.equal(world.state, 'awake', 'opened a view of a sleeper')
        shown++
      }
      if (event === 'leave') assert.equal(next.view, 'saved', 'could not leave')
      assert.ok(next.sent <= 1, 'sent one Command twice')
      if (next.sent > world.sent) assert.equal(world.account, 'A', 'another account sent the Command')
      if (next.told && !world.told) assert.ok(world.account === 'A' && next.accepted, 'told another account')
      const text = JSON.stringify(next)
      if (!seen.has(text)) {
        seen.add(text)
        queue.push(next)
      }
    }
  assert.ok(shown > 0, 'nothing can be shown')
  return seen.size
}

test('exhaustive: searches, files and panes', () =>
  assert.deepEqual([checkSearch(find), checkOpen(open), checkPanes(attach)], [625, 24, 1161]))

test('exhaustive: looking changes no worker and one Command is sent once', () => assert.equal(explore(rules), 186))
