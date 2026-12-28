import assert from 'node:assert/strict'
import test from 'node:test'
import { changeModeOnce, type Change, type Current, type ModeJournal, type ModeReceipt } from './settings.ts'

const edit = { listener: 'A', run: 'work', watch: 'w7', expectedRevision: 4, requested: 'immediate' } as const
const accepted = { mode: 'immediate', revision: 5, changed: true }
type Actor = { id: string, role: 'agent' | 'owner' }
type Fault = 'before' | 'after' | 'denied' | 'unknown'

function host() {
  const current: Current = { inherited: { mode: 'off', revision: 4 }, locked: false, limit: 'immediate', held: 3, pending: 2 }
  const receipts = new Map<string, ModeReceipt>()
  let saves = 0
  function write(input: Change = edit, key = 'focus', fault?: Fault, actor: Actor = { role: 'agent', id: 'A' }) {
    const journal: ModeJournal = {
      transact(scope, id, apply) {
        if (fault === 'before') throw Error('storage offline')
        if (fault === 'denied') return 'denied'
        const prior = fault === 'unknown' ? undefined : receipts.get(id) ?? null
        const decision = apply(current, actor, prior)
        if (decision.save) {
          assert.ok(decision.receipt)
          assert.equal(decision.receipt.scope, scope)
          current.setting = decision.save
          saves++
        }
        if (decision.receipt) {
          assert.equal(decision.receipt.key, id)
          assert.equal(receipts.has(id), false)
          receipts.set(id, decision.receipt)
        }
        if (fault === 'after') throw Error('reply lost')
        return decision.result
      },
    }
    return changeModeOnce(input, key, journal)
  }
  return { current, receipts, write, saves: () => saves }
}

test('a lost reply recovers the original edit without recreating a notice or reverting a newer setting', () => {
  const { current, write, receipts, saves } = host()
  assert.equal(write(edit, 'focus', 'after'), 'unavailable')
  assert.deepEqual(structuredClone(current.setting), { mode: 'immediate', revision: 5, announced: 3, notice: { revision: 5, held: 2 } })
  const reply = write()
  assert.deepEqual(reply, accepted)
  assert.ok(typeof reply === 'object')
  reply.revision = 99
  current.setting!.notice = null
  const later = { ...edit, requested: 'off', expectedRevision: 5 } as const
  assert.deepEqual(write(later, 'done'), { mode: 'off', revision: 6, changed: true })
  assert.deepEqual(write(), accepted)
  assert.deepEqual(current.setting, { mode: 'off', revision: 6, announced: 3, notice: null })
  assert.equal(saves(), 2)
  assert.equal(receipts.size, 2)
})

test('a missing lookup does not establish absence and a conflicting key cannot retarget an edit', () => {
  const { write, saves, receipts } = host()
  assert.equal(write(edit, 'focus', 'before'), 'unavailable')
  assert.equal(write(edit, 'focus', 'unknown'), 'unavailable')
  assert.equal(saves(), 0)
  assert.deepEqual(write(), accepted)
  for (const change of [{ ...edit, requested: 'off' }, { ...edit, expectedRevision: 5 }, { ...edit, watch: 'w8' },
    { listener: 'A', channel: 'w7', requested: 'async', expectedRevision: 4 }] as const)
    assert.equal(write(change), 'conflict')
  assert.equal(write(edit, 'focus', 'denied'), 'denied')
  assert.equal(write(edit, 'focus', undefined, { id: 'B', role: 'agent' }), 'denied')
  assert.equal(write(edit, 'focus', undefined, { id: 'owner', role: 'owner' }), 'denied')
  assert.equal(saves(), 1)
  assert.equal(receipts.size, 1)
})

test('policy and version still decide first use, including no-op receipts', () => {
  const { current, write, saves, receipts } = host()
  current.locked = true
  assert.equal(write(), 'denied')
  current.locked = false
  assert.equal(write({ ...edit, expectedRevision: 3 }), 'stale')
  assert.equal(write(edit, ' '), 'invalid')
  assert.equal(write({ ...edit, watch: '' }), 'invalid')
  assert.equal(write({ ...edit, channel: 'C' } as unknown as Change), 'invalid')
  assert.equal(receipts.size, 0)
  assert.equal(saves(), 0)
  const noop = { ...edit, requested: 'off' } as const
  assert.deepEqual(write(noop), { mode: 'off', revision: 4, changed: false })
  assert.equal(saves(), 0)
  assert.equal(write(), 'conflict')
  assert.deepEqual(write(edit, 'next'), accepted)
  assert.deepEqual(write(noop), { mode: 'off', revision: 4, changed: false })
  assert.equal(saves(), 1)
})

test('the original chat self-minimum still applies to a keyed commit', () => {
  const { current, write } = host()
  current.setting = { mode: 'sync', revision: 7, notice: null }
  current.selfMinimum = 'async'
  const chat = { listener: 'A', channel: 'team', requested: 'async', expectedRevision: 7 } as const
  assert.equal(write({ ...chat, requested: 'mute' }), 'denied')
  assert.deepEqual(write(chat), { mode: 'async', revision: 8, changed: true })
  assert.deepEqual(write(chat), { mode: 'async', revision: 8, changed: true })
})

test('a corrupt saved result and a late transaction cannot recreate an edit', () => {
  const { current, write, receipts, saves } = host()
  assert.deepEqual(write(), accepted)
  receipts.get('focus')!.revision = 42
  assert.equal(write(), 'unavailable')
  assert.equal(saves(), 1)

  let late: Parameters<ModeJournal['transact']>[2] | undefined
  const delayed: ModeJournal = { transact(_scope, _key, apply) { late = apply; return true } }
  assert.equal(changeModeOnce(edit, 'later', delayed), 'unavailable')
  assert.deepEqual(late!(current, { role: 'agent', id: 'A' }, null), { result: false })
})

test('every event level and ceiling, before or after commit, agrees with the single-write rule', () => {
  const levels = ['off', 'queued', 'immediate'] as const
  let cases = 0
  for (const start of levels) for (const requested of levels) for (const limit of [undefined, ...levels])
    for (const locked of [false, true]) for (const fault of ['before', 'after'] as const) {
      const { current, write, receipts, saves } = host()
      const baseline = { mode: start, revision: 4 }
      current.inherited = baseline
      current.locked = locked
      current.limit = limit
      const change = { ...edit, requested }
      const same = requested === start
      const allowed = same || (!locked && limit !== undefined && levels.indexOf(requested) <= levels.indexOf(limit))
      const expected = allowed ? { mode: requested, revision: same ? 4 : 5, changed: !same } : 'denied'
      assert.equal(write(change, 'k', fault), 'unavailable')
      assert.equal(saves(), Number(fault === 'after' && allowed && !same))
      assert.deepEqual(write(change, 'k'), expected)
      const after = structuredClone(current)
      assert.deepEqual(write(change, 'k'), expected)
      assert.deepEqual(current, after)
      assert.equal(saves(), Number(allowed && !same))
      assert.equal(receipts.size, Number(allowed))
      assert.deepEqual(current.inherited, baseline)
      assert.deepEqual(current.setting?.notice ?? null, start === 'off' && allowed && !same ? { revision: 5, held: 2 } : null)
      cases++
    }
  assert.equal(cases, 144)
})
