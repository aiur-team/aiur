import assert from 'node:assert/strict'
import test from 'node:test'
import { bindOperation } from '../aiur-sdk/bind.ts'
import { runCli } from '../cli/process.ts'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { bindListenerShow, listenerShow, type ListenerViewer } from './listenerShow.ts'
import type { Current } from './settings.ts'

const scope = { project: 'demo', actor: 'worker', grant: 'local' }
const target = { target: 'active', addressed: true, fromAgent: false,
  adapter: { verified: true, wake: true, queue: true, ping: false, steer: false } } as const
const actor = { role: 'agent', id: 'worker' } as const

test('a selected watch reads the inherited preference without touching its backlog', async () => {
  const current: Current = { inherited: { mode: 'immediate', revision: 4 }, locked: true, pending: 2 }
  const viewer: ListenerViewer = {
    ...scope, listener: 'worker', run: 'run', attempt: 'try', watch: 'w7', revision: 'grant-1',
    transact(permission, read) {
      assert.equal(permission, 'listener:read')
      return read(current, actor, target)
    },
  }
  const before = structuredClone(current)
  let loads = 0
  const output: string[] = []
  const status = await runCli({
    selected: [listenerShow], validateOperation, scope, argv: ['listener', 'show', '--watch', 'w7', '--json'],
    stdout: { write: line => output.push(line) }, stderr: { write: assert.fail },
    lookup(ref) {
      if (ref !== listenerShow.cli.entryRef) return
      loads++
      return bindListenerShow(() => viewer, validateOperation)
    },
  })
  assert.deepEqual([status, loads, output.length], [0, 1, 1])
  const answer = { ok: true, value: { requested: 'immediate', effective: 'immediate', locked: true,
    revision: 4, pending: 2, reason: 'next safe boundary' } }
  assert.deepEqual(JSON.parse(output[0]), answer)
  const selected = validateOperation(listenerShow)
  assert.ok(typeof selected === 'object' && 'id' in selected)
  const owner = await bindListenerShow(() => viewer, validateOperation).load()
  const inspect = bindOperation(selected, owner)
  assert.deepEqual(await inspect({ watch: 'w7' }, scope), answer)
  assert.deepEqual(current, before)
})

test('a chat preview uses the real transport fallback, while a watch stays quiet on an unverified target', async () => {
  const chat: Current = { setting: { mode: 'steer', revision: 3, notice: null }, locked: false, pending: 6 }
  const event: Current = { setting: { mode: 'queued', revision: 5, notice: null }, locked: true, pending: 4 }
  const binding = bindListenerShow((subject, selector) => ({
    ...subject, ...selector, listener: 'worker', run: 'run', attempt: 'try', revision: 'grant-1',
    transact(_, read) {
      if (selector.watch) return read(event, actor, { ...target, adapter: { ...target.adapter, verified: false } })
      return read(chat, actor, target)
    },
  }), validateOperation)
  const owner = await binding.load()
  assert.deepEqual(owner.invoke({ channel: 'chat' }, scope), { ok: true, value: {
    requested: 'steer', effective: 'sync', locked: false, pending: 6, revision: 3, reason: 'turn boundary',
  } })
  assert.deepEqual(owner.invoke({ watch: 'branch' }, scope), { ok: true, value: {
    requested: 'queued', locked: true, pending: 4, revision: 5, reason: 'unverified adapter',
  } })
})

test('neither a second selector nor caller-supplied authority can reach the settings reader', async () => {
  let calls = 0
  const binding = bindListenerShow(() => { calls++; return undefined }, validateOperation)
  const owner = await binding.load()
  for (const value of [{}, { watch: '' }, { channel: ' ' }, { watch: 'w', channel: 'c' }, { watch: 'w', ...scope }]) {
    assert.throws(() => owner.parseIn(value))
    assert.deepEqual(owner.invoke(value, scope), { ok: false, code: 'invalid' })
  }
  for (const flag of ['actor', 'listener', 'run', 'grant', 'attempt', 'project', 'mode', 'key']) {
    const lines: string[] = []
    const status = await runCli({ scope, selected: [listenerShow], validateOperation,
      argv: ['listener', 'show', '--channel', 'chat', '--' + flag, 'other', '--json'],
      lookup() { calls++; return binding },
      stdout: { write: text => lines.push(text) }, stderr: { write: assert.fail } })
    assert.deepEqual([status, lines], [2, ['{"ok":false,"code":"usage"}\n']])
  }
  assert.equal(calls, 0)
})

test('each call rechecks the exact listener and assignment, including during the read', async () => {
  const denied = { ok: false, code: 'denied' }
  const input = { watch: 'branch' }
  const live = { ...scope, run: 'r1', attempt: 'attempt-1' }
  let as: { role: 'owner' | 'agent', id: string } = actor
  let active = true, revoke = false
  const viewer: ListenerViewer = {
    ...live, ...input, listener: 'worker', revision: 'access-1',
    transact(_, read) {
      const value = read({ inherited: { mode: 'off', revision: 1 }, locked: false, pending: 11 }, as, target)
      if (revoke) viewer.attempt = 'attempt-2'
      return value
    },
  }
  const owner = await bindListenerShow(() => active ? viewer : undefined, validateOperation).load()
  assert.equal(owner.invoke(input, live).ok, true)
  for (const change of [{ project: 'wrong' }, { actor: ['ambiguous'] }, { actor: 'wrong' }, { grant: 'other' },
    { attempt: 'stale' }, { run: 'another' }]) assert.deepEqual(owner.invoke(input, { ...live, ...change }), denied)
  for (const route of [{ channel: 'branch' }, { watch: 'another' }]) assert.deepEqual(owner.invoke(route, live), denied)
  as = { ...actor, id: 'sibling' }
  assert.deepEqual(owner.invoke(input, live), denied)
  as = actor
  viewer.listener = 'sibling'
  assert.deepEqual(owner.invoke(input, live), denied)
  as = { role: 'owner', id: 'worker' }
  assert.equal(owner.invoke(input, live).ok, true)
  active = false
  assert.deepEqual(owner.invoke(input, live), denied)
  active = true
  revoke = true
  assert.deepEqual(owner.invoke(input, live), denied)
})

test('a missing watch setting never borrows a chat mode or returns partial or extra data', async () => {
  const rows: Current[] = [
    { locked: true, pending: 0 },
    { locked: true, pending: 0, inherited: { mode: 'async', revision: 1 } },
    { locked: true, pending: 1, held: 0, inherited: { mode: 'queued', revision: 1 } },
  ]
  const owner = await bindListenerShow(() => ({
    ...scope, listener: 'worker', run: 'run', attempt: 'try', watch: 'w', revision: 'grant-1',
    transact(_, read) { return read(rows.shift()!, actor, target) },
  }), validateOperation).load()
  while (rows.length) assert.deepEqual(owner.invoke({ watch: 'w' }, scope), { ok: false, code: 'unavailable' })
  const sample = listenerShow.examples[0].result
  for (const change of [{ revision: -1 }, { pending: 1.5 }, { grant: 'extra' }, { effective: 'steer' }, { requested: 'bad' }])
    assert.throws(() => owner.parseOut({ ok: true, value: { ...sample, ...change } }))
})
