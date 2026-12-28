# Check a project switch

A queue key goes down on **A**. The panel reconnects to **B** before release. Neither project should change. A fresh key press may act on B only after its redraw and a new permission check.

Use a native shortcut for a fixed read. Try the [panel](../src/controls.ts) when the key must show live state. **Hardware unverified. Activation deferred.**

## Run the emulator offline

Use Node 24 and [install local tarballs in a clean caller](../../../TESTING.md#check-a-package). Pack `stream-deck shared-contracts` in place of `verify`. Save the block as `trial.mts` in that caller and run `node trial.mts`.

Both libraries run unchanged. The Linux sidecar events, redraw acknowledgments, permissions, owner receipts and fleet sources are simulated. No device or service is contacted.

| Input | Required observation |
| --- | --- |
| Read key alone, then add and remove Pause | Read still returns A and its own receipt |
| Reconnect mid-press, then lose focus | No owner call from either invalid release |
| Deny Pause at execution | Unavailable after read-back, no change |
| Allow a new press, lose its reply | Pending until matching receipt, exactly one B change |
| Change fleet membership | Wait for matching sources, even if the counts agree |

**Expected receipts.** After removal, Read returns A on `7/0/2`. During the switch both write counts stay zero. Only the final authorized Pause changes B, once, on `8/1/3`. Keys here use connection generation, key index and press ID within one isolated panel.

<details>
<summary>Offline trial · trial.mts</summary>

```ts
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { validateOperation } from '@aiur/shared-contracts/declaration'
import type { Binding } from '@aiur/stream-deck/binding'
import { connectControls, type Press } from '@aiur/stream-deck/controls'

const read = { owner: 'fixture', operation: 'queue.read', major: 1, effect: 'read' } as const
const pause = { ...read, operation: 'queue.pause', effect: 'change' } as const
const chosen = []
for (const op of [read, pause]) {
  const entry = validateOperation({
    ...op, inputSchema: { type: 'object' }, resultSchema: { type: 'object' },
    errorCodes: ['denied'], examples: [{ input: {}, error: 'denied' }],
  }, chosen)
  assert.ok(typeof entry === 'object' && 'id' in entry)
  chosen.push(entry)
}

const actor = 'tester', instance = 'local'
let project: 'A' | 'B' = 'A', generation = 7, revision = 'r1'
let focused = true, allowed = false, canRead = true
let fleet = { project: 'A', generation: 20, members: ['one'] }
const writes = { A: 0, B: 0 }
const receipts = new Map<string, {
  press: Press, outcome: 'confirmed' | 'refused', observed?: typeof fleet
}>()
const key = ({ shown, id }: Press) => [shown.generation, shown.key, id].join('/')
let calls = 0
const deck = connectControls({
  current(shown) {
    if (!focused) return null
    const installed = shown.key === 0 ? read : pause
    return { ...shown, actor, project, instance, generation, revision, installed, reliable: true, policy: 'allow' }
  },
  send(press, intent) {
    calls++
    const change = intent.effect === 'change'
    const ok = intent.actor === actor && intent.target === project && intent.instance === instance &&
      intent.expectedRevision === revision && (!change || allowed)
    const receipt = key(press)
    assert.ok(!receipts.has(receipt))
    if (ok && change) writes[project]++
    receipts.set(receipt, { press, outcome: ok ? 'confirmed' : 'refused',
      observed: ok && !change ? structuredClone(fleet) : undefined })
    if (ok && change) throw Error('Reply lost after commit')
  },
  readBack(press) {
    const saved = receipts.get(key(press))
    return canRead && saved ? { ...saved, authorized: true } : null
  },
})

function paint(index: 0 | 1, frame: string): Binding {
  const shown = { ...(index === 0 ? read : pause), key: index, frame, generation, actor, project, instance, revision }
  deck.paint(shown)
  return shown
}
function down(shown: Binding, id: number) {
  const press = { shown, id }
  deck.down(press)
  return press
}
async function inspect(shown: Binding, id: number) {
  const press = down(shown, id)
  assert.equal(await deck.release(press), 'pending')
  const requestedAt = performance.now()
  await deck.refresh(shown.key)
  const confirmedAt = performance.now()
  assert.equal(deck.status(shown.key), 'confirmed')
  const saved = receipts.get(key(press))!
  assert.equal(saved.press.shown.project, project)
  assert.deepEqual(saved.observed, fleet)
  console.log({ target: saved.press.shown.project, receipt: key(press), revision, readBackMs: confirmedAt - requestedAt })
  return { observation: saved.observed!, confirmedAt }
}

deck.reconnect(generation)
const first = paint(0, 'read-A')
await inspect(first, 1)
const removed = paint(1, 'pause-A')
deck.remove(removed)
assert.equal(deck.status(1), 'blank')
await inspect(first, 2)
const old = down(paint(1, 'redraw-A'), 1)
const before = calls
deck.disconnect(generation)
assert.equal(deck.status(1), 'blank')
project = 'B'
fleet = { project, generation: 21, members: ['one'] }
deck.reconnect(++generation)
const start = performance.now()
const status = paint(0, 'read-B'), action = paint(1, 'pause-B')
const redrawn = performance.now()
assert.equal(await deck.release(old), 'stale')
assert.equal(calls, before)
assert.deepEqual(writes, { A: 0, B: 0 })
const previous = await inspect(status, 1)
console.log({ redrawMs: redrawn - start, throughReadMs: previous.confirmedAt - start })

const held = down(action, 1)
focused = false
assert.equal(await deck.release(held), 'stale')
assert.equal(calls, before + 1)
focused = true
assert.equal(await deck.release(down(action, 2)), 'pending')
await deck.refresh(1)
assert.equal(deck.status(1), 'unavailable')
assert.deepEqual(writes, { A: 0, B: 0 })

allowed = true
const fresh = down(action, 3)
assert.equal(await deck.release(fresh), 'pending')
canRead = false
await deck.refresh(1)
assert.equal(deck.status(1), 'pending')
assert.equal(await deck.release(down(action, 4)), 'stale')
canRead = true
await deck.refresh(1)
assert.equal(deck.status(1), 'confirmed')
assert.equal(await deck.release(fresh), 'stale')
assert.equal(calls, before + 3)
assert.deepEqual(writes, { A: 0, B: 1 })

revision = 'r2'
fleet = { project, generation: 22, members: ['two'] }
const { observation } = await inspect(paint(0, 'read-B2'), 2)
const cli = { project: 'B', generation: 22, members: ['two'] }
const agrees = (dashboard: unknown) =>
  isDeepStrictEqual(observation, cli) && isDeepStrictEqual(dashboard, cli)
assert.equal(previous.observation.members.length, cli.members.length)
assert.equal(agrees(previous.observation), false)
assert.equal(agrees({ fixedCount: 1 }), false)
assert.equal(agrees({ project: 'B', generation: 22, members: ['two'] }), true)
console.log({ writes, receipt: key(fresh), hardware: 'unverified', activation: 'deferred' })
```

</details>

## Compare a physical key only with permission

Add this check to the next authorized [device comparison](https://github.com/aiur-team/aiur/issues/6049). Use the existing Linux sidecar with isolated A and B fixtures. Keep the native shortcut available. Never point this trial at a live queue. If key-down cannot be tied to a confirmed frame, keep mutable controls disabled. An operation needing review goes through Request.

1. Record separate rows for native shortcut, emulator and physical key. Capture actual model, plugin archive SHA-256, software revision, enabled mappings, target, connection generation and owner receipt. A package tarball digest does not identify the plugin archive.
2. Repeat the same read and mixed panel sequence for every enabled mapping. Time the native shortcut and key from input to the same verified result. Record redraw and read-back separately. The emulator timings above cover only local callbacks. Count calls and changes during focus loss, project switch, revoked access and dropped replies.
3. Compare emulator, CLI and dashboard only for the same project, fleet generation and members. Change membership and wait for all three to refresh. Compare visible counts and meters only against that shared observation. A fixed meter or missing source leaves [agreement unverified](../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/history/integration.md#int-33).
4. A stale target or unintended write stops the trial. Disable that mapping and return to the native shortcut. If the same model passes in emulation on archive X but fails physically on Y, record both results. Physical X remains unverified.

Without hardware, native timing and physical parity are unknown. Only repeatable improvement on the exact model and archive, with all mappings checked and zero stale writes, merits [owner review](../../../docs/formal/BO-76.mts). No trial enables a mapping.
