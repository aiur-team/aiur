import assert from 'node:assert/strict'
import test from 'node:test'
import './BO-37/target.test.mts'
import './BO-37/controls.test.mts'
export { target } from './BO-37/target.mts'
export { step } from './BO-37/controls.mts'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-37.md, integration/COORDINATION.md, integration/reviews/27-39.md, methods.json (V1-37-D).
// Domain of the target: every registry made of X and Y (both project P) and Z (project Q), right and wrong host, named or missing instance and project, bound session or not, four scopes.
// Domain of the controls: instances X and Y on one machine with one worker slot, both with a ticket 42. X has six control requests from two people, one restart, two attempts,
// preparations that fail and a claim that can end.
// Y has one pause and one attempt. One outside hold, one end of the grant, workers that die or go silent, late reports, and every order.
export const contract = {
  owner: 'BO-37',
  scope: 'Which project instance a command means, how its pause and settings change, and when it may start a worker or bind a local dashboard on a shared machine.',
  assumptions: [
    'Controls, receipts and reservations are saved per instance, each in one step. They survive a restart. The intent to start is saved before the worker starts.',
    'The machine (BO-28) counts slots for all instances. An exit report is true and names instance and attempt.',
    'The claim (BO-03), the outside hold and the grant are read in the same step that starts a worker.',
    'The OS allocates a free loopback port exclusively. Each successful bind has a distinct handle.',
  ],
  invariants: [
    'A change names its instance or comes from a session bound to it. A folder or a single match is not enough.',
    'A command for one instance never changes the pause, settings, receipts or worker of another one.',
    'A change applies once, only with a grant and only at the expected generation. Its receipt answers only the same person with the same request to the same instance.',
    'Settings that fail validation are never applied. A restart keeps pause, settings and running workers.',
    'Only a new authorized resume ends a pause. It does not end an outside hold, and a late report ends nothing.',
    'A start names its reservation. A late start of an older one changes nothing.',
    'A worker starts only when, at that moment, there is a grant, no pause, no outside hold, a live claim, a free slot and an unchanged generation.',
    'A slot is freed only by a proven exit of that attempt or when a reservation ends without a saved intent to start. Silence stays unknown.',
    'A pause, a changed setting, a restart or a failed preparation frees an unused reservation at once.',
    'Dashboard binding requires a current instance and host permission. A collision preserves existing endpoints. Only the matching handle can close a listener.',
  ],
  progress: 'With a grant, a claim and no worker in the slot, an instance that is not paused can start one worker, also after a restart, with a fresh reservation.',
  exclusions: [
    'A pause does not stop a running worker. The answer says for each worker if it runs, stopped or is unknown.',
    'A worker that died without a report still says runs. That word means the last report, not a new observation.',
    'A silent worker that never reports keeps its slot until an operator proves that it ended.',
    'Process supervision, preparation of the checkout (BO-26), isolation (BO-13) and edits after the target branch moved.',
    'Work without a ticket has no claim. Here Y is such an instance.',
    'The same check before a pull request is opened, and several workers in one instance. Both need the live runner of #9201.',
    'Socket behavior, viewer authorization and rendering are outside the two-port model.',
  ],
  tickets: {
    'V1-37-A': 'target: a pause without an instance is ambiguous, also inside its folder. One visible project can be inspected by default.',
    'V1-37-B': 'step control: broken r9 leaves r7. A pause at 3 gives 4, its repeat gives 4 again, and a resume that expects 3 is stale.',
    'V1-37-C': 'step reserve and start: a second instance waits for the slot. A pause frees the unused slot at once. A hold or a lost claim frees it at the next start or when the reservation ends.',
    'V1-37-D': 'step restart: X keeps its pause, an old report cannot resume it, and Y keeps its worker, settings and slot. API-15: a busy port leaves both instances independent.',
  },
} as const

// API-15. X or an unrelated process may already own either port. Y can retry only under a fresh decision.
type Lease = 'X' | 'other' | 'Y' | 'replacement'
type Port = 0 | 1
type Sockets = ReadonlyMap<Port, Lease>

function bind(before: Sockets, port: Port, allowed: boolean, current: boolean): Sockets {
  if (!allowed || !current || before.has(port)) return before
  return new Map(before).set(port, 'Y')
}

function retire(before: Sockets, port: Port, byPortOnly = false): Sockets {
  if (!byPortOnly && before.get(port) !== 'Y') return before
  const after = new Map(before)
  after.delete(port)
  return after
}

test('BO-37 API-15: a denied or occupied listener never displaces its neighbor, including on retry', () => {
  const owners = [undefined, 'X', 'other'] as const
  for (const preferred of owners) for (const retry of owners) {
    const initial = new Map<Port, Lease>()
    if (preferred) initial.set(0, preferred)
    if (retry) initial.set(1, retry)
    for (const allowed of [false, true]) for (const current of [false, true]) {
      for (const port of [0, 1] as const) {
        const next = bind(initial, port, allowed, current)
        const prior = port === 0 ? preferred : retry
        assert.equal(next.get(port), prior ?? (allowed && current ? 'Y' : undefined))
        assert.equal(next.get(port === 0 ? 1 : 0), port === 0 ? retry : preferred)
        assert.deepEqual(retire(next, port), initial)
      }
    }
  }
})

test('BO-37 API-15 counterexample: a delayed cleanup by port would close the replacement', () => {
  const first: Sockets = new Map([[0, 'X']])
  const collision = bind(first, 0, true, true)
  const retry = bind(collision, 1, true, true)
  assert.deepEqual([...retry], [[0, 'X'], [1, 'Y']])
  const next = new Map(retire(retry, 1)).set(1, 'replacement')
  assert.deepEqual([...retire(next, 1)], [[0, 'X'], [1, 'replacement']])
  assert.equal(retire(next, 1, true).has(1), false)
})
