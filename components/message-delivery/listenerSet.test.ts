import assert from 'node:assert/strict'
import test from 'node:test'
import { bindOperation } from '../aiur-sdk/bind.ts'
import { runCli } from '../cli/process.ts'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { bindListenerSet, listenerSet, type ListenerEditor } from './listenerSet.ts'
import { bindListenerShow, listenerShow } from './listenerShow.ts'
import type { Current, ModeJournal, ModeReceipt } from './settings.ts'

const subject = { project: 'demo', actor: 'worker', grant: 'scoped', run: 'run', attempt: 'try' }
const watch = { watch: 'w7', attention: 'immediate', 'expected-revision': 4, key: '001' } as const
const chat = { channel: 'team', mode: 'async', 'expected-revision': 4, key: '002' } as const
const args = ['--watch', 'w7', '--attention', 'immediate', '--expected-revision', '4', '--key', '001']
const denied = { ok: false, code: 'denied' }
const uncertain = { ok: false, code: 'uncertain', key: '001' }
const accepted = { ok: true, value: { mode: 'immediate', revision: 5, changed: true } }

function host(channel?: string) {
  const current: Current = { locked: false, pending: 2, held: 3, selfMinimum: 'async', limit: 'immediate',
    ...(channel ? { setting: { mode: 'sync', revision: 4, notice: null } as const } :
      { inherited: { mode: 'off', revision: 4 } as const }) }
  const receipts = new Map<string, ModeReceipt>()
  const actor: { role: 'agent' | 'owner', id: string } = { role: 'agent', id: subject.actor }
  const state = { lost: false, missing: false, saves: 0, attempts: 0, loads: 0, active: true }
  const editor: ListenerEditor = {
    ...subject, ...(channel ? { channel } : { watch: 'w7' }), listener: 'worker', role: 'agent', revision: 'access-1',
    transact(permission, scope, key, apply) {
      state.attempts++
      assert.equal(permission, 'listener:write')
      assert.equal(scope, JSON.stringify(channel ? ['worker', 'channel', channel] : ['worker', 'watch', 'run', 'w7']))
      const decision = apply(current, actor, state.missing ? undefined : receipts.get(key) ?? null)
      if (decision.receipt) {
        assert.equal(receipts.has(key), false)
        receipts.set(key, decision.receipt)
      }
      if (decision.save) {
        current.setting = decision.save
        state.saves++
      }
      if (state.lost) throw Error('private settings store')
      return decision.result
    },
  }
  const binding = bindListenerSet(() => state.active ? editor : undefined, validateOperation)
  async function cli(flags: string[]) {
    const lines: string[] = []
    const status = await runCli({
      scope: subject, validateOperation, selected: [listenerShow, listenerSet],
      argv: ['listener', 'set', ...flags, '--json'],
      lookup(ref) {
        state.loads++
        if (ref === listenerSet.cli.entryRef) return binding
      },
      stdout: { write: text => lines.push(text) }, stderr: { write: assert.fail },
    })
    assert.equal(lines.length, 1)
    return [status, JSON.parse(lines[0])]
  }
  return { current, receipts, actor, state, editor, binding, cli }
}

test('the CLI loses one reply, then the SDK finds the original edit even after another change', async () => {
  const { state, cli, binding, current, receipts } = host()
  assert.equal((await cli(['--help']))[0], 0)
  assert.equal(state.loads, 0)
  const selected = validateOperation(listenerSet)
  assert.ok(typeof selected === 'object' && 'id' in selected)
  const set = bindOperation(selected, await binding.load())
  assert.equal(await set(watch, subject, AbortSignal.abort()), 'cancelledBeforeDispatch')
  assert.equal(state.attempts, 0)
  state.lost = true
  assert.deepEqual(await cli(args), [1, uncertain])
  assert.deepEqual([state.saves, state.attempts], [1, 1])
  assert.deepEqual(current.setting, { mode: 'immediate', revision: 5, announced: 3, notice: { revision: 5, held: 2 } })
  state.lost = false
  assert.deepEqual(await set(watch, subject), accepted)
  assert.deepEqual(await set({ ...watch, attention: 'off' }, subject), { ok: false, code: 'conflict' })
  const later = { ...watch, key: 'next', attention: 'off', 'expected-revision': 5 } as const
  assert.deepEqual(await set(later, subject), { ok: true, value: { mode: 'off', revision: 6, changed: true } })
  assert.deepEqual(await cli(args), [0, accepted])
  assert.deepEqual([receipts.size, state.saves, current.setting.notice], [2, 2, null])

  const reader = await bindListenerShow(() => ({
    ...subject, listener: 'worker', revision: 'access-1', watch: 'w7',
    transact(_, read) {
      return read(current, { role: 'agent', id: 'worker' }, { target: 'active', addressed: true, fromAgent: false,
        adapter: { verified: true, wake: true, ping: false, queue: true, steer: false } })
    },
  }), validateOperation).load()
  const live = reader.invoke({ watch: 'w7' }, subject)
  assert.ok(live.ok)
  assert.deepEqual([live.value.requested, live.value.revision], ['off', 6])
})

test('a channel edit respects locks, minimum mode and revision, including a no-op receipt', async () => {
  const { cli, binding, current, state, receipts } = host('team')
  const owner = await binding.load()
  const flags = ['--channel', 'team', '--mode', 'async', '--expected-revision', '4', '--key', '002']
  current.locked = true
  assert.deepEqual(await cli(flags), [1, denied])
  assert.equal(state.attempts, 1)
  current.locked = false
  assert.deepEqual(owner.invoke({ ...chat, mode: 'mute' }, subject), denied)
  assert.deepEqual(owner.invoke({ ...chat, 'expected-revision': 3 }, subject), { ok: false, code: 'stale' })
  assert.deepEqual([state.saves, receipts.size], [0, 0])
  assert.deepEqual(await cli(flags), [0, { ok: true, value: { mode: 'async', revision: 5, changed: true } }])
  const noop = { ...chat, key: 'again', 'expected-revision': 5 }
  assert.deepEqual(owner.invoke(noop, subject), { ok: true, value: { mode: 'async', revision: 5, changed: false } })
  assert.deepEqual([state.saves, receipts.size], [1, 2])
})

test('only a complete watch or channel edit reaches authorization', async () => {
  const { state, binding, cli } = host()
  const owner = await binding.load()
  for (const invalid of [{}, { ...watch, attention: 'sync' }, { ...chat, mode: 'queued' }, { ...watch, channel: 'c' },
    { ...chat, attention: 'queued' }, { ...watch, watch: ' ' }, { ...chat, key: '' }, { ...watch, 'expected-revision': -1 },
    { ...watch, 'expected-revision': 1.1 }, { ...watch, 'expected-revision': '4' }, { ...watch, ...subject }]) {
    assert.throws(() => owner.parseIn(invalid))
    assert.deepEqual(owner.invoke(invalid, subject), { ok: false, code: 'invalid' })
  }
  for (const flag of ['listener', 'actor', 'role', 'project', 'grant', 'run', 'attempt', 'permission', 'key', 'revision'])
    assert.deepEqual(await cli([...args, '--' + flag, 'replacement']), [2, { ok: false, code: 'usage' }])
  for (const flags of [args.slice(0, 6), args.filter((_, i) => i !== 4 && i !== 5), [...args.slice(0, 5), '04', ...args.slice(6)]])
    assert.deepEqual(await cli(flags), [2, { ok: false, code: 'usage' }])
  assert.equal(state.attempts, 0)
  for (const answer of [{ ...uncertain, key: '' }, { ...denied, key: 'leak' }, { ...accepted, extra: true },
    { ok: true, value: { ...accepted.value, effective: 'immediate' } }, { ok: true, value: { ...accepted.value, revision: -1 } }])
    assert.throws(() => owner.parseOut(answer))
})

test('revoke before the decision or on replay, including role and assignment changes', async () => {
  for (const field of ['actor', 'project', 'grant', 'listener', 'run', 'attempt', 'revision', 'watch', 'channel', 'role']) {
    const { editor, state, binding } = host()
    const original = editor.transact
    editor.transact = (...args) => {
      Object.assign(editor, { [field]: field === 'role' ? 'owner' : 'different' })
      return original(...args)
    }
    assert.deepEqual((await binding.load()).invoke(watch, subject), denied, field)
    assert.equal(state.saves, 0)
  }

  const { editor, actor, state, binding } = host()
  const owner = await binding.load()
  for (const change of [{ actor: 'sibling' }, { actor: {} }, { grant: 'other' }, { project: 'P' }, { run: 'r' }, { attempt: 'a' }])
    assert.deepEqual(owner.invoke(watch, { ...subject, ...change }), denied)
  assert.deepEqual(owner.invoke({ ...watch, watch: 'other' }, subject), denied)
  assert.deepEqual(owner.invoke(chat, subject), denied)
  assert.equal(state.attempts, 0)
  actor.id = 'sibling'
  assert.deepEqual(owner.invoke(watch, subject), denied)
  actor.id = 'worker'
  assert.deepEqual(owner.invoke(watch, subject), accepted)
  actor.role = 'owner'
  assert.deepEqual(owner.invoke(watch, subject), denied)
  editor.role = 'owner'
  assert.deepEqual(owner.invoke(watch, subject), denied)
  state.active = false
  actor.role = editor.role = 'agent'
  assert.deepEqual(owner.invoke(watch, subject), denied)
  assert.equal(state.saves, 1)
})

test('interrupted and late transactions preserve the original key without replaying a write', async () => {
  const { state, editor, current, binding, actor } = host()
  const owner = await binding.load()
  const write = () => owner.invoke(watch, subject)
  state.missing = true
  assert.deepEqual(write(), uncertain)
  assert.equal(state.saves, 0)
  state.missing = false
  const original = editor.transact
  let callback: Parameters<ModeJournal['transact']>[2] | undefined
  editor.transact = (_, _scope, _key, apply) => { callback = apply; return true }
  assert.deepEqual(write(), uncertain)
  assert.deepEqual(callback!(current, actor, null), { result: false })
  editor.transact = () => 'denied'
  assert.deepEqual(write(), denied)
  editor.transact = (...args) => {
    const result = original(...args)
    editor.revision = 'grant-replaced'
    return result
  }
  assert.deepEqual(write(), uncertain)
  assert.equal(state.saves, 1)
  editor.transact = original
  assert.deepEqual(write(), accepted)
  assert.equal(state.saves, 1)
})

test('a changed or inaccessible grant after commit cannot erase the reconciliation key', async () => {
  const { actor, editor, state, binding } = host()
  editor.actor = actor.id = 'operator'
  actor.role = editor.role = 'owner'
  const operator = { ...subject, actor: editor.actor }
  const owner = await binding.load()
  const original = editor.transact
  editor.transact = (...args) => {
    const result = original(...args)
    Object.defineProperty(editor, 'revision', { configurable: true, get() { throw Error('revoked') } })
    return result
  }
  assert.deepEqual(owner.invoke(watch, operator), uncertain)
  assert.equal(state.saves, 1)
  Object.defineProperty(editor, 'revision', { value: 'current' })
  editor.transact = original
  assert.deepEqual(owner.invoke(watch, operator), accepted)
  assert.equal(state.saves, 1)
})

test('a stop during the owner decision drops the proposed edit and receipt', async () => {
  const { editor, current, binding, state, receipts } = host()
  Object.defineProperty(current, 'locked', { get() { editor.attempt = 'replacement'; return false } })
  assert.deepEqual((await binding.load()).invoke(watch, subject), denied)
  assert.deepEqual([state.saves, receipts.size], [0, 0])
})
