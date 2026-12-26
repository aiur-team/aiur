// docs/research/2026-12-15-aiur-v1-component-review/implementation/
// components/BO-76.md:48–66,108–115,126–185,197–203 and integration/reviews/66-78.md (V1-76).
// #9337–39. launch/PROGRESS.md:42. Linux generation check at the V0 pin in BO-76.md:84–90.
import assert from 'node:assert/strict'
import test from 'node:test'

export const contract = {
  owner: 'BO-76',
  scope: 'A simulated two-key panel, two connection generations and two projects. Compare displayed, pressed, released and current bindings before delegating to a fixture.',
  assumptions: [
    'A trusted sidecar reports confirmed redraws and disconnections. Fresh press IDs increase per key within each connection. Replays retain their original ID.',
    'The host resolves the installed declaration, authenticated account and current policy at release. The operation owner independently rechecks rights and expected revision at commit.',
    'An owner receipt binds the submitted press to its complete target. A retained pending record survives reconnects and can be looked up without repeating the operation.',
    'Within one actor, instance and project, a newer expected revision of the same operation, major and effect cannot resolve an older uncertain write. Reconcile that press before permitting another attempt.',
  ],
  invariants: [
    'Blank on reconnect. A release needs its own key-down, the displayed frame and the same current binding including operation major, effect and revision.',
    'Confirmation routes to review only. A refusal replaces old success on that key without calling an owner. Unknown delivery remains pending across redraw on its own target. An unrelated receipt cannot confirm it.',
    'Concurrent keys for the same decision delegate once, even if confirmation beats the second release. Unrelated keys remain usable. Emulator success cannot qualify hardware.',
  ],
  progress: 'A fresh press can follow a verified redraw. An uncertain press needs matching authoritative read-back. A failed trial leaves the native shortcut available.',
  exclusions: [
    'The operation fixture makes no real writes. Device I/O, actual key attribution, permission enforcement, owner durability, archive integrity and physical performance remain unverified.',
    'Serialized panel events, generations 7–8 and two press IDs per key. A trial decision recommends review and cannot itself enable hardware.',
  ],
  tickets: {
    'V1-76-A': 'Resolve only the exact installed declaration and displayed project. Route sensitive actions to review.',
    'V1-76-B': 'Invalidate held gestures on disconnect, preserve pending results and never resend after an unknown outcome.',
    'V1-76-C': 'Exercise a mixed panel and distinguish emulator evidence from an opt-in physical trial.',
  },
} as const

type Key = 2 | 3
type Binding = {
  key: Key, frame: 'x' | 'y', generation: 7 | 8, instance: 'I' | 'J', project: 'A' | 'B',
  actor: 'one' | 'two', operation: 'queue.preview' | 'queue.pause', major: 1 | 2,
  effect: 'read' | 'write', revision: '9007199254740992' | '9007199254740993',
}
type Press = { shown: Binding, id: 1 | 2 }
type OwnerStatus = 'pending' | 'confirmed' | 'unavailable'
type PressRecord = Press & { status: OwnerStatus | 'review' }
type State = {
  generation: 7 | 8, displayed: readonly Binding[], held: readonly Press[], history: readonly PressRecord[],
  last: { 2: number, 3: number },
}
type Event =
  | { kind: 'reconnect', generation: 8 }
  | { kind: 'paint', binding: Binding }
  | { kind: 'remove', key: Key }
  | { kind: 'down', press: Press }
  | { kind: 'release', press: Press, current: Binding | null, policy: 'allow' | 'review' | 'unavailable', reliable: boolean }
  | { kind: 'readBack', press: Press, outcome: 'confirmed' | 'refused' | 'lookupFailed' | 'pending', authorized: boolean }
type Result = { state: State, effect: 'none' | 'review' | 'delegate' | 'unavailable' | 'stale' | 'pending', intent?: Press }

function same(a: Binding, b: Binding): boolean {
  return a.key === b.key && a.generation === b.generation && a.frame === b.frame && a.instance === b.instance &&
    a.actor === b.actor && a.project === b.project && a.operation === b.operation && a.major === b.major &&
    a.effect === b.effect && a.revision === b.revision
}
function matches(a: Press, b: Press): boolean {
  return a.id === b.id && same(a.shown, b.shown)
}
// Another key, fresh frame or newer revision cannot settle this decision.
function sameDecision(a: Binding, b: Binding) {
  return a.actor === b.actor && a.instance === b.instance && a.project === b.project &&
    a.operation === b.operation && a.major === b.major && a.effect === b.effect
}
function unsettled(s: State, b: Binding): boolean {
  return s.history.some(r => r.status === 'pending' && sameDecision(r.shown, b))
}
function status(s: State, key: Key) {
  const b = s.displayed.find(row => row.key === key)
  if (!b) return 'blank'
  if (unsettled(s, b)) return 'pending'
  return s.history.findLast(r => same(b, r.shown))?.status ?? 'ready'
}

export function step(s: State, e: Event): Result {
  const keep = (effect: Result['effect']): Result => ({ state: s, effect })
  if (e.kind === 'reconnect') {
    if (s.generation >= e.generation) return keep('stale')
    return { state: { ...s, generation: e.generation, held: [], displayed: [], last: { 2: 0, 3: 0 } }, effect: 'none' }
  }
  if (e.kind === 'paint' || e.kind === 'remove') {
    if (e.kind === 'paint' && e.binding.generation !== s.generation) return keep('stale')
    const key = e.kind === 'paint' ? e.binding.key : e.key
    const displayed = s.displayed.filter(b => b.key !== key)
    if (e.kind === 'paint') displayed.push({ ...e.binding })
    return { state: { ...s, displayed, held: s.held.filter(x => x.shown.key !== key) }, effect: 'none' }
  }
  if (e.kind === 'readBack') {
    if (!e.authorized || (e.outcome !== 'refused' && e.outcome !== 'confirmed')) return keep('none')
    const status: OwnerStatus = e.outcome === 'refused' ? 'unavailable' : 'confirmed'
    const history = s.history.map(r => r.status === 'pending' && matches(r, e.press) ? { ...r, status } : r)
    return { state: { ...s, history }, effect: 'none' }
  }
  const { key } = e.press.shown
  const b = s.displayed.find(row => row.key === key)
  if (!b || !same(b, e.press.shown)) return keep('stale')
  if (e.kind === 'down') {
    if (s.last[key] >= e.press.id) return keep('stale')
    const last = { ...s.last, [key]: e.press.id }
    if (s.held.some(x => x.shown.key === key)) return { state: { ...s, last }, effect: 'stale' }
    if (unsettled(s, b)) return { state: { ...s, last }, effect: 'pending' }
    return { state: { ...s, last, held: [...s.held, { id: e.press.id, shown: b }] }, effect: 'none' }
  }
  const captured = s.held.find(x => matches(x, e.press))
  if (!captured) return keep('stale')
  const released = { ...s, held: s.held.filter(x => x !== captured) }
  const record = (status: PressRecord['status']): State =>
    ({ ...released, history: [...s.history, { ...captured, shown: { ...captured.shown }, status }] })
  if (!e.current || !same(e.current, b)) return { state: record('unavailable'), effect: 'stale' }
  if (e.policy === 'unavailable' || (!e.reliable && b.effect === 'write'))
    return { state: record('unavailable'), effect: 'unavailable' }
  if (e.policy === 'review') return { state: record('review'), effect: 'review' }
  if (unsettled(s, b)) return { state: released, effect: 'pending' }
  const held = released.held.filter(other => !sameDecision(other.shown, b))
  return { state: { ...record('pending'), held }, effect: 'delegate', intent: { ...captured, shown: { ...captured.shown } } }
}

type Trial = {
  source: 'emulator' | 'physical', model: string | null, digest: string | null,
  optIn: boolean, allBindings: boolean, staleWrites: 0 | 1, improvement: 'unknown' | 'none' | 'measured',
}
function recommendation(t: Trial) {
  if (t.staleWrites) return 'native only'
  if (!t.optIn || t.source !== 'physical' || !t.model || !t.digest || !t.allBindings || t.improvement === 'unknown') return 'unverified'
  return t.improvement === 'measured' ? 'eligible for review' : 'native only'
}

const a: Binding = {
  key: 2, frame: 'x', generation: 7, instance: 'I', project: 'A', actor: 'one',
  operation: 'queue.preview', major: 1, effect: 'read', revision: '9007199254740993',
}
// Fixture name for the pause action in BO-76.md:9. No installed write operation is presumed.
const pause: Binding = { ...a, operation: 'queue.pause', effect: 'write', key: 3 }
const empty: State = { generation: 7, held: [], displayed: [], history: [], last: { 2: 0, 3: 0 } }
const paint = (s: State, binding: Binding) => step(s, { kind: 'paint', binding }).state
const panel = paint(paint(empty, a), pause)
const press = (shown: Binding, id: Press['id'] = 1): Press => ({ shown, id })
const down = (s: State, press: Press) => step(s, { kind: 'down', press }).state
function release(press: Press): Extract<Event, { kind: 'release' }> {
  return { kind: 'release', press, current: press.shown, policy: 'allow', reliable: true }
}

test('V1-76-A · all 1,024 current binding tuples against both displayed actions and three authority outcomes', () => {
  let checks = 0, delegates = 0
  for (const shown of [a, pause]) {
    const held = down(panel, press(shown))
    for (const key of [2, 3] as const) for (const frame of ['x', 'y'] as const)
      for (const generation of [7, 8] as const) for (const instance of ['I', 'J'] as const)
        for (const project of ['A', 'B'] as const) for (const actor of ['one', 'two'] as const)
          for (const operation of ['queue.preview', 'queue.pause'] as const) for (const major of [1, 2] as const)
            for (const effect of ['read', 'write'] as const) for (const revision of ['9007199254740992', '9007199254740993'] as const)
              for (const policy of ['allow', 'review', 'unavailable'] as const) for (const reliable of [false, true]) {
                const current = { key, frame, generation, instance, project, actor, operation, major, effect, revision }
                const result = step(held, { ...release(press(shown)), current, policy, reliable })
                const exact = JSON.stringify(current) === JSON.stringify(shown)
                const expected = !exact ? 'stale' : !reliable && shown === pause ? 'unavailable' : policy === 'allow' ? 'delegate' : policy
                assert.equal(result.effect, expected)
                if (result.intent) {
                  delegates++
                  assert.deepEqual(result.intent, press(shown))
                }
                checks++
              }
  }
  assert.deepEqual([checks, delegates], [12288, 3])
  assert.equal(step(empty, release(press(a))).effect, 'stale')
  assert.equal(step(down(panel, press(a)), { ...release(press(a)), current: null }).effect, 'stale')
})

test('V1-76-B · disconnect, redraw, delayed release and a lost reply. A key-only lookup would redirect the write', () => {
  const b: Binding = { ...pause, generation: 8, frame: 'y', project: 'B' }
  for (const target of [b, { ...b, project: 'A', instance: 'J' } as const]) {
    const old = press(pause)
    const blank = step(down(panel, old), { kind: 'reconnect', generation: 8 }).state
    assert.equal(status(blank, 3), 'blank')
    const redraw = paint(blank, target)
    const weak = redraw.displayed.find(row => row.key === old.shown.key)
    assert.deepEqual(weak, target)
    assert.notDeepEqual(weak, pause)
    assert.equal(step(redraw, release(old)).effect, 'stale')
    const fresh = press(target)
    const held = down(redraw, fresh)
    const late = step(held, release(old))
    assert.equal(late.effect, 'stale')
    const call = step(late.state, release(fresh))
    assert.deepEqual(call.intent, fresh)
    assert.equal(status(call.state, 3), 'pending')
    assert.equal(step(call.state, release(fresh)).effect, 'stale')
    assert.equal(step(call.state, { kind: 'down', press: press(target, 2) }).effect, 'pending')
    const ack = { kind: 'readBack', outcome: 'confirmed', authorized: true, press: fresh } as const
    for (const wrong of [{ ...ack, press: old }, { ...ack, authorized: false }, { ...ack, press: press(target, 2) }])
      assert.equal(status(step(call.state, wrong).state, 3), 'pending')
    const confirmed = step(call.state, ack).state
    assert.equal(status(confirmed, 3), 'confirmed')
    assert.deepEqual(step(confirmed, { ...ack, outcome: 'refused' }).state, confirmed)
    assert.equal(status(step(call.state, { ...ack, outcome: 'refused' }).state, 3), 'unavailable')
  }
})

test('V1-76-B/C · switch without disconnect, lose focus or change the declaration while a key is held', () => {
  const held = down(panel, press(pause))
  for (const next of [{ ...pause, project: 'B' }, { ...pause, major: 2 }, { ...pause, actor: 'two' }] as const) {
    const replaced = paint(held, next)
    assert.equal(step(replaced, release(press(next))).effect, 'stale')
    assert.equal(step(paint(replaced, pause), release(press(pause))).effect, 'stale')
  }
  const removed = step(held, { kind: 'remove', key: 3 }).state
  assert.equal(step(removed, release(press(pause))).effect, 'stale')
  const remaining = step(down(removed, press(a)), release(press(a)))
  assert.deepEqual(remaining.intent, press(a))
  const confirmed = step(remaining.state, { kind: 'readBack', outcome: 'confirmed', press: press(a), authorized: true }).state
  assert.deepEqual([status(confirmed, 2), status(confirmed, 3)], ['confirmed', 'blank'])
})

test('V1-76-B · an unresolved press stays pending across reconnect, without showing an A receipt on B', () => {
  const pending = step(down(panel, press(pause)), release(press(pause))).state
  const blank = step(pending, { kind: 'reconnect', generation: 8 }).state
  const moved = { ...pause, generation: 8, frame: 'y' } as const
  assert.equal(step(paint(blank, moved), { kind: 'down', press: press(moved) }).effect, 'pending')
  const other = paint(blank, { ...moved, project: 'B' })
  assert.equal(status(other, 3), 'ready')
  const resolved = step(other, { kind: 'readBack', press: press(pause), outcome: 'confirmed', authorized: true })
  assert.equal(status(resolved.state, 3), 'ready')
  assert.equal(resolved.state.history.length, 1)
})

test('V1-76-C · every synthetic trial outcome. No emulator or incomplete evidence qualifies hardware', () => {
  let checked = 0, eligible = 0
  for (const source of ['physical', 'emulator'] as const) for (const model of [null, 'fixture'])
    for (const digest of [null, 'fixture digest']) for (const optIn of [false, true]) for (const allBindings of [false, true])
      for (const staleWrites of [0, 1] as const) for (const improvement of ['unknown', 'none', 'measured'] as const) {
        const evidence = { source, model, digest, optIn, allBindings, staleWrites, improvement }
        const verdict = recommendation(evidence)
        if (verdict === 'eligible for review') {
          eligible++
          assert.deepEqual(evidence, {
            source: 'physical', model: 'fixture', digest: 'fixture digest', optIn: true,
            allBindings: true, staleWrites: 0, improvement: 'measured',
          })
        }
        if (source === 'emulator' && staleWrites === 0) assert.equal(verdict, 'unverified')
        if (staleWrites > 0) assert.equal(verdict, 'native only')
        checked++
      }
  assert.deepEqual([checked, eligible], [192, 1])
})

test('V1-76-B · all three-event windows while a key is held, including A to B to A and unrelated repaints', () => {
  const initial = down(panel, press(pause))
  const interrupts: Event[] = [
    { kind: 'reconnect', generation: 8 },
    { kind: 'paint', binding: { ...pause, project: 'B', frame: 'y' } },
    { kind: 'paint', binding: pause },
    { kind: 'remove', key: 3 },
    { kind: 'paint', binding: { ...a, frame: 'y' } },
    { kind: 'remove', key: 2 },
    { kind: 'paint', binding: { ...pause, generation: 8 } },
  ]
  let count = 0, permitted = 0
  for (const first of interrupts) for (const second of interrupts) for (const third of interrupts) {
    const events = [first, second, third]
    const sequence = events.reduce((s, e) => step(s, e).state, initial)
    // An unrelated key update or a frame from an unopened connection leaves the original press eligible.
    const survived = events.every(e => (e.kind === 'remove' && e.key === 2) ||
      (e.kind === 'paint' && (e.binding.key === 2 || e.binding.generation === 8)))
    const result = step(sequence, release(press(pause)))
    assert.equal(result.effect === 'delegate', survived)
    if (result.intent) permitted++
    assert.equal(step(result.state, release(press(pause))).intent, undefined)
    count++
  }
  assert.deepEqual([count, permitted], [343, 27])
})

function panelOracle(advance: typeof step) {
  const p = press(pause)
  const pending = advance(down(panel, p), release(p)).state
  const confirmed = { kind: 'readBack', press: p, outcome: 'confirmed', authorized: true } as const
  const ready = advance(pending, confirmed).state
  assert.equal(status(ready, 3), 'confirmed')
  const retry = press(pause, 2)
  for (const event of [
    { ...release(retry), policy: 'unavailable' as const },
    { ...release(retry), reliable: false },
    { ...release(retry), current: null },
    { ...release(retry), policy: 'review' as const },
  ]) {
    const refused = advance(down(ready, retry), event)
    assert.equal(refused.intent, undefined)
    const report = event.policy === 'review' ? 'review' : 'unavailable'
    assert.equal(status(refused.state, 3), report, 'prior success hid the latest refusal')
    for (const press of [p, retry]) {
      const late = advance(refused.state, { ...confirmed, press })
      assert.equal(status(late.state, 3), report, 'late read-back overwrote a refusal')
    }
    assert.equal(advance(refused.state, release(retry)).intent, undefined)
  }
  const blank = advance(pending, { kind: 'reconnect', generation: 8 }).state
  const redrawn: Binding = { ...pause, generation: 8, frame: 'y' }
  for (const target of [redrawn, { ...redrawn, key: 2 }, { ...redrawn, revision: '9007199254740992' }] as const) {
    const again = paint(blank, target)
    assert.equal(status(again, target.key), 'pending', 'reconnect lost the pending record')
    assert.equal(advance(again, { kind: 'down', press: press(target) }).effect, 'pending', 'redraw repeated an operation')
  }
  for (const target of [
    { ...redrawn, instance: 'J' }, { ...redrawn, project: 'B' }, { ...redrawn, actor: 'two' },
    { ...redrawn, major: 2 }, { ...redrawn, effect: 'read' }, { ...redrawn, operation: 'queue.preview' },
  ] as const) {
    const other = paint(blank, target)
    const held = advance(other, { kind: 'down', press: press(target) })
    assert.equal(held.effect, 'none', 'unrelated authority inherited pending work')
    assert.equal(status(other, 3), 'ready', 'unrelated display disclosed a pending result')
    const fresh = advance(held.state, release(press(target)))
    assert.equal(fresh.effect, 'delegate')
    const old = advance(fresh.state, confirmed)
    assert.equal(status(old.state, 3), 'pending', 'foreign receipt settled a new press')
    const done = advance(old.state, { ...confirmed, press: press(target) })
    assert.equal(status(done.state, 3), 'confirmed')
  }
}

test('V1-76-A/B · an unavailable press replaces old success. An unresolved operation follows its own instance.', () => {
  panelOracle(step)
  const keepSuccess: typeof step = (s, e) => {
    const out = step(s, e)
    return out.effect === 'unavailable' ? { ...out, state: { ...out.state, history: s.history } } : out
  }
  const ignoreInstance: typeof step = (s, e) => {
    if (e.kind !== 'down') return step(s, e)
    const history = s.history.map(r => ({ ...r, shown: { ...r.shown, instance: e.press.shown.instance } }))
    return step({ ...s, history }, e)
  }
  const losePending: typeof step = (s, e) => step(e.kind === 'reconnect' ? { ...s, history: [] } : s, e)
  assert.throws(() => panelOracle(keepSuccess), /prior success hid the latest refusal/)
  assert.throws(() => panelOracle(ignoreInstance), /unrelated authority inherited pending work/)
  assert.throws(() => panelOracle(losePending), /reconnect lost the pending record/)
})

function pressOracle(delegate: typeof step) {
  const shown = paint(empty, pause)
  const original = press(pause)
  const out = delegate(down(shown, original), release(original))
  assert.ok(out.intent)
  out.intent.id = 2
  out.intent.shown.project = 'B'
  out.intent.shown.instance = 'J'
  assert.deepEqual(out.state.history, [{ ...original, status: 'pending' }], 'recipient rewrote the saved press')
  assert.deepEqual(out.state.displayed, [pause], 'recipient repainted the panel')
  const readBack = step(out.state, { kind: 'readBack', press: original, outcome: 'confirmed', authorized: true })
  assert.equal(status(readBack.state, 3), 'confirmed')
}

test('V1-76-B · delegation cannot change the saved target through a nested reference', () => {
  pressOracle(step)
  const shallow: typeof step = (s, e) => {
    const out = step(s, e)
    const saved = out.state.history.at(-1)
    return out.intent && saved ? { ...out, intent: { ...out.intent, shown: saved.shown } } : out
  }
  assert.throws(() => pressOracle(shallow), /recipient rewrote the saved press/)
})

function readBackOracle(advance: typeof step) {
  const old = press(pause)
  const pending = advance(down(panel, old), release(old)).state
  const receipt = { kind: 'readBack', press: old, outcome: 'confirmed', authorized: true } as const
  for (const outcome of ['lookupFailed', 'pending'] as const) {
    const failed = advance(pending, { ...receipt, outcome })
    assert.equal(status(failed.state, 3), 'pending', 'a failed lookup resolved the write')
    const retry = press(pause, 2)
    const blocked = advance(failed.state, { kind: 'down', press: retry })
    assert.equal(blocked.effect, 'pending')
    assert.equal(advance(blocked.state, release(retry)).intent, undefined)
    const ack = advance(blocked.state, receipt)
    assert.equal(status(ack.state, 3), 'confirmed', 'late confirmation was lost')
    const denied = advance(failed.state, { ...receipt, outcome: 'refused' })
    assert.equal(status(denied.state, 3), 'unavailable', 'a witnessed refusal stayed pending')
    assert.equal(status(advance(denied.state, receipt).state, 3), 'unavailable')
  }
}

test('V1-76-B · lookup failure is inconclusive. Only an authorized matching decision resolves the press.', () => {
  readBackOracle(step)
  const failClosed: typeof step = (s, e) =>
    step(s, e.kind === 'readBack' && e.outcome === 'lookupFailed' ? { ...e, outcome: 'refused' } : e)
  const neverSettle: typeof step = (s, e) =>
    step(s, e.kind === 'readBack' && e.outcome === 'refused' ? { ...e, outcome: 'pending' } : e)
  assert.throws(() => readBackOracle(failClosed), /a failed lookup resolved/)
  assert.throws(() => readBackOracle(neverSettle), /a witnessed refusal stayed pending/)
})

function replayOracle(advance: typeof step) {
  const p = press(pause)
  const held = advance(panel, { kind: 'down', press: p }).state
  for (const next of [p, press(pause, 2)]) {
    const duplicate = advance(held, { kind: 'down', press: next })
    assert.equal(duplicate.effect, 'stale', 'a second key-down replaced a held press')
    const sent = advance(duplicate.state, release(p))
    assert.deepEqual(sent.intent, p)
    const ack = advance(sent.state, { kind: 'readBack', press: p, outcome: 'confirmed', authorized: true })
    const replay = advance(ack.state, { kind: 'down', press: next })
    assert.equal(replay.effect, 'stale', 'a consumed press was rearmed')
    assert.equal(advance(replay.state, release(next)).intent, undefined)
  }
}

test('V1-76-B · duplicate and overlapping key-downs cannot be replayed after confirmation', () => {
  replayOracle(step)
  const forgetHeld: typeof step = (s, e) =>
    step(e.kind === 'down' && e.press.id > s.last[e.press.shown.key] ? { ...s, held: [] } : s, e)
  const resetSerial: typeof step = (s, e) => {
    const out = step(s, e)
    return e.kind === 'readBack' ? { ...out, state: { ...out.state, last: empty.last } } : out
  }
  assert.throws(() => replayOracle(forgetHeld), /a second key-down replaced/)
  assert.throws(() => replayOracle(resetSerial), /a consumed press was rearmed/)
})

function siblingOracle(advance: typeof step) {
  const left = press({ ...pause, key: 2 })
  const right = press(pause)
  const pair = paint(panel, left.shown)
  for (const first of [left, right]) for (const winner of [left, right]) for (const earlyAck of [false, true]) {
    const held = down(down(pair, first), first === left ? right : left)
    const sent = advance(held, release(winner))
    assert.deepEqual(sent.intent, winner)
    const later = winner === left ? right : left
    const receipt = { kind: 'readBack', press: winner, outcome: 'confirmed', authorized: true } as const
    const ready = earlyAck ? advance(sent.state, receipt).state : sent.state
    const second = advance(ready, release(later))
    assert.equal(second.intent, undefined, 'two held keys issued the same write')
    const settled = earlyAck ? second.state : advance(second.state, receipt).state
    const fresh = press(later.shown, 2)
    assert.deepEqual(advance(down(settled, fresh), release(fresh)).intent, fresh)
  }
  const independent = down(down(panel, right), press(a))
  assert.deepEqual(advance(advance(independent, release(right)).state, release(press(a))).intent, press(a))
}

test('V1-76-A/B · two keys for one decision delegate once in all eight release and receipt orders', () => {
  siblingOracle(step)
  const keepSiblings: typeof step = (s, e) => {
    const out = step(s, e)
    if (!out.intent) return out
    const held = s.held.filter(p => p.shown.key !== out.intent!.shown.key)
    return { ...out, state: { ...out.state, held } }
  }
  assert.throws(() => siblingOracle(keepSiblings), /two held keys issued/)
})
