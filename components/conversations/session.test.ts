import assert from 'node:assert/strict'
import test from 'node:test'
import { readExchange, type History, type Source } from './history.ts'
import { describeSession, type SessionProvider } from './session.ts'

const source: Source = {
  project: 'P', repository: 'R', ticket: 'T:1', account: 'provider:A', run: 'run',
  attempt: 'original', session: 'S', child: 'builder',
}
const target = { source, bindingRef: 'original-tab' }
const scope = { source, revision: 'journal-v1', grant: 'reader' }
const grant = () => ({ ...target, grant: 'join-v1' })
const active = {
  ...target, state: 'active' as const, current: true, joinRef: 'opaque-link',
  label: 'ticket-42', socket: 'private', hint: 'private',
}
const history: History = {
  grant: () => scope,
  load: () => ({
    scope, complete: true, rows: [{
      source, position: 12, visibility: 'visible', role: 'assistant', excerpt: 'Keep the old settings.',
      toolArguments: 'private',
    }],
  }),
}

test('The ticket drawer keeps history after exit, timeout or a replacement with the same label', async () => {
  const saved = readExchange({ source, limit: 1 }, history)
  assert.ok(typeof saved === 'object')
  const before = structuredClone(saved)
  const ended = { ...active, state: 'ended' } as const
  const replacement = { ...active, bindingRef: 'different-pane', joinRef: 'wrong' }
  const check = (lookup: SessionProvider['lookup']) => describeSession(target, { grant, lookup })
  assert.deepEqual(await check(() => active), { live: 'available', joinRef: 'opaque-link' })
  assert.deepEqual(await check(() => ended), { live: 'gone' })
  assert.deepEqual(await check(() => 'timeout'), { live: 'unknown' })
  assert.deepEqual(await check(() => replacement), { live: 'unknown' })
  assert.deepEqual(saved, before)
  assert.deepEqual(readExchange({ source, limit: 1 }, history), before)
})

test('The original account ended while a same-name worker on a different account stayed active', async () => {
  const other = { ...active, source: { ...source, account: 'provider:B' }, joinRef: 'foreign-link' }
  const sessions = [other, { ...active, state: 'ended' as const }]
  const lookups: string[] = []
  const provider: SessionProvider = {
    grant,
    lookup(selected) {
      lookups.push(selected.source.account)
      return sessions.find(item => item.source.account === selected.source.account)
    },
  }
  assert.deepEqual(await describeSession(target, provider), { live: 'gone' })
  assert.deepEqual(lookups, ['provider:A'])
  assert.deepEqual(await describeSession(target, { grant, lookup: () => other }), { live: 'unknown' })
  assert.deepEqual(await describeSession(target, { grant, lookup: () => ({ ...other, state: 'ended' }) }), { live: 'unknown' })
})

test('A readable page cannot supply join authority and a reachable worker grants no history access', async () => {
  const saved = readExchange({ source, limit: 1 }, history)
  assert.ok(typeof saved === 'object' && saved.entries.length === 1)
  let calls = 0
  const lookup = () => { calls++; return active }
  for (const missing of [undefined, { ...grant(), grant: '' }, { ...grant(), bindingRef: 'different' }]) {
    assert.equal(await describeSession(target, { grant: () => missing, lookup }), 'denied')
  }
  const readOnly = () => saved.scope as unknown as ReturnType<typeof grant>
  assert.equal(await describeSession(target, { grant: readOnly, lookup }), 'denied')
  assert.equal(calls, 0)
  assert.deepEqual(await describeSession(target, { grant, lookup }), { live: 'available', joinRef: 'opaque-link' })
  assert.equal(readExchange({ source, limit: 1 }, { ...history, grant: () => undefined }), 'denied')
  assert.equal(calls, 1)
})

test('Cached status, absent evidence, a timeout and provider errors are unknown. No process starts', async () => {
  const attempts: string[] = []
  const provider = {
    grant, lookup: (): typeof active | undefined => undefined,
    start: () => attempts.push('start'), attach: () => attempts.push('attach'), resume: () => attempts.push('resume'),
  }
  const cached = { ...target, cached: active }
  const lookups: SessionProvider['lookup'][] = [
    () => undefined, () => 'timeout', () => ({ ...active, current: false }),
    () => ({ ...active, state: 'ended', current: false }),
    () => ({ ...active, joinRef: undefined }), () => ({ ...active, joinRef: ' ' }),
    () => { throw Error('private error') }, async () => { throw Error('offline') },
  ]
  for (const lookup of lookups) {
    assert.deepEqual(await describeSession(cached, { ...provider, lookup }), { live: 'unknown' })
  }
  assert.deepEqual(attempts, [])
})

test('A changed grant while provider lookup is pending withholds even a valid live result', async () => {
  for (const change of [undefined, { ...grant(), grant: 'g2' }, { ...grant(), bindingRef: 'replaced' }]) {
    let allowed: ReturnType<typeof grant> | undefined = grant()
    const { promise, resolve } = Promise.withResolvers<typeof active>()
    const checking = describeSession(target, { grant: () => allowed, lookup: () => promise })
    allowed = change
    resolve(active)
    assert.equal(await checking, 'denied')
  }
})

test('The provider sees only the original binding. A caller mutation cannot redirect a pending lookup', async () => {
  const selected = { ...target, source: { ...source, socket: 'private' }, label: 'ticket-42', cached: active }
  const seen: object[] = []
  const checking = describeSession(selected, {
    grant(target) { seen.push(target); return grant() },
    async lookup(target) {
      seen.push(target)
      await Promise.resolve()
      return active
    },
  })
  selected.source.account = 'provider:B'
  selected.bindingRef = 'replacement'
  assert.deepEqual(await checking, { live: 'available', joinRef: 'opaque-link' })
  assert.deepEqual(seen, [target, target, target])
  assert.doesNotMatch(JSON.stringify(seen), /private|cached|ticket-42/)
})

test('Bounded: only one of 512 source and launcher bindings can be used, even with the same label', async () => {
  const fields = Object.keys(source)
  let wrongGrants = 0, wrongLookups = 0, calls = 0, available = 0, fooled = 0
  for (let mask = 0; mask < 512; mask++) {
    const changed = { ...source }
    for (const [bit, key] of fields.entries()) {
      if (mask & (1 << bit)) changed[key as keyof Source] = 'different'
    }
    const bindingRef = mask & 256 ? 'replaced-pane' : target.bindingRef
    const observed = { ...active, source: changed, bindingRef }
    const result = await describeSession(target, { grant, lookup: () => observed })
    const denied = await describeSession(target, {
      grant: () => ({ ...grant(), source: changed, bindingRef }),
      lookup() { calls++; return active },
    })
    if (mask === 0) {
      assert.deepEqual(result, { live: 'available', joinRef: 'opaque-link' })
      assert.deepEqual(denied, result)
      available++
    } else {
      assert.deepEqual(result, { live: 'unknown' })
      assert.equal(denied, 'denied')
      wrongGrants++
      wrongLookups++
      // Negative control: a provider that selects by label would offer the wrong session.
      if (observed.label === active.label) fooled++
    }
  }
  assert.deepEqual({ available, wrongGrants, wrongLookups, calls, fooled },
    { available: 1, wrongGrants: 511, wrongLookups: 511, calls: 1, fooled: 511 })
})

test('A missing child, invalid target or unavailable permission service cannot fall back to a parent', async () => {
  let calls = 0
  const lookup = () => { calls++; return active }
  for (const bad of [
    { ...target, bindingRef: '' }, { ...target, source: { ...source, account: ' ' } },
    { ...target, source: { ...source, child: '' } }, { ...target, source: { ...source, session: '' } },
  ]) assert.equal(await describeSession(bad, { grant, lookup }), 'denied')
  assert.equal(await describeSession(target, { grant: () => { throw Error('not authorized') }, lookup }), 'denied')
  assert.equal(calls, 0)
  const { child, ...parent } = source
  assert.deepEqual(await describeSession(target, {
    grant, lookup: () => ({ ...active, source: parent }),
  }), { live: 'unknown' })
  assert.deepEqual(await describeSession({ ...target, source: parent }, {
    grant: () => ({ ...grant(), source: parent }), lookup: () => ({ ...active, source: parent }),
  }), { live: 'available', joinRef: 'opaque-link' })
})
