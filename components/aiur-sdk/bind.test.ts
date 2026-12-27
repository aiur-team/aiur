import assert from 'node:assert/strict'
import test from 'node:test'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { quota, type QuotaGrant } from '../group-quota/windows.ts'
import { bindOperation } from './bind.ts'

const input = { account: '7' }
const scope = { project: 'north' }
const reading = {
  remaining_percent: null,
  windows: [{ kind: 'weekly', observedMs: 20, ageMs: 80, freshness: 'stale' }],
}

function selected() {
  const result = validateOperation({
    owner: 'group-quota', operation: 'quota.windows', major: 1, effect: 'read',
    inputSchema: { type: 'object', properties: { account: { type: 'string' } }, required: ['account'] },
    resultSchema: { type: 'object', required: ['remaining_percent', 'windows'] },
    errorCodes: ['forbidden', 'unavailable'], examples: [{ input, result: reading }, { input, error: 'forbidden' }],
  })
  assert.ok(typeof result === 'object' && 'id' in result)
  return result
}

function parseIn(value: unknown) {
  if (!value || typeof value !== 'object' || !('account' in value) || typeof value.account !== 'string') {
    throw new TypeError('account')
  }
  return { account: value.account }
}

function parseWindow(row: unknown) {
  if (!row || typeof row !== 'object' ||
      !('kind' in row) || typeof row.kind !== 'string' ||
      !('observedMs' in row) || typeof row.observedMs !== 'number' || !Number.isSafeInteger(row.observedMs) ||
      !('ageMs' in row) || typeof row.ageMs !== 'number' || !Number.isSafeInteger(row.ageMs) ||
      !('freshness' in row) || typeof row.freshness !== 'string') throw new TypeError('window')
  return { kind: row.kind, observedMs: row.observedMs, ageMs: row.ageMs, freshness: row.freshness }
}

function parseOut(value: unknown) {
  if (value === 'forbidden' || value === 'unavailable') return value
  if (!value || typeof value !== 'object' || !('remaining_percent' in value) ||
      !('windows' in value) || !Array.isArray(value.windows)) throw new TypeError('quota')
  const remaining = value.remaining_percent
  if (remaining !== null && !(typeof remaining === 'number' && remaining >= 0 && remaining <= 100)) {
    throw new TypeError('percentage')
  }
  return { remaining_percent: remaining, windows: value.windows.map(parseWindow) }
}

const codecs = { id: 'quota.windows', major: 1, parseIn, parseOut }

test('the Dashboard distinguishes numeric 7 from the scoped account "7" and keeps the stale observation', async () => {
  const calls: { account: string, context: typeof scope, signal?: AbortSignal }[] = []
  const read = bindOperation(selected(), {
    ...codecs,
    invoke(request, context: typeof scope, signal) {
      calls.push({ account: request.account, context, signal })
      return reading
    },
  })
  const { signal } = new AbortController()
  // @ts-expect-error The account comes from the owner decoder and must also be checked at runtime.
  assert.equal(await read({ account: 7 }, scope, signal), 'invalidInput')
  // @ts-expect-error A caller without a context cannot make a scoped read.
  assert.equal(await read(input), 'invalidInput')
  assert.deepEqual(calls, [])
  const result = await read(input, scope, signal)
  if (typeof result === 'string') assert.fail(result)
  const percent: number | null = result.remaining_percent
  const age: number = result.windows[0].ageMs
  assert.deepEqual([percent, age], [null, 80])
  assert.deepEqual(result, reading)
  assert.deepEqual(calls, [{ account: '7', context: scope, signal }])
})

test('an undeclared ID or major never invokes, including an upgrade between binding and dispatch', async () => {
  let sent = 0
  const owner = {
    ...codecs,
    invoke() {
      sent++
      return reading
    },
  }
  for (const major of [2, 0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    const read = bindOperation(selected(), { ...owner, major })
    assert.equal(await read(input, scope), 'unsupportedMajor')
  }
  const declaration = selected()
  const read = bindOperation(declaration, owner)
  declaration.major = 2
  assert.equal(await read(input, scope), 'unsupportedMajor')
  owner.major = 2
  assert.equal(await read(input, scope), 'unsupportedMajor')
  declaration.major = owner.major = 1
  declaration.id = 'quota.other'
  assert.equal(await read(input, scope), 'undeclaredOperation')
  owner.id = 'quota.other'
  assert.equal(await read(input, scope), 'undeclaredOperation')
  assert.equal(await bindOperation(Object.create(selected()), { ...owner, ...codecs })(input, scope), 'undeclaredOperation')
  const unsupported = { ...selected(), major: 2 }
  const mismatched = bindOperation(unsupported, { ...owner, ...codecs })
  unsupported.major = 1
  assert.equal(await mismatched(input, scope), 'unsupportedMajor')
  assert.equal(sent, 0)
})

test('the original binding checks selection and cancellation after the input codec', async () => {
  const controller = new AbortController()
  const declaration = selected()
  let sent = 0
  const owner = {
    ...codecs,
    invoke() {
      sent++
      return reading
    },
    parseIn(value: unknown) {
      declaration.major = 2
      return parseIn(value)
    },
  }
  assert.equal(await bindOperation(declaration, owner)(input, scope), 'unsupportedMajor')
  const cancelled = bindOperation(selected(), {
    ...owner,
    parseIn(value) {
      controller.abort()
      return parseIn(value)
    },
  })
  assert.equal(await cancelled(input, scope, controller.signal), 'cancelledBeforeDispatch')
  assert.equal(sent, 0)
})

test('reject malformed windows after a single scoped call, then recover with a new explicit read', async () => {
  let malformed = true
  const seen: unknown[] = []
  const controller = new AbortController()
  const read = bindOperation(selected(), {
    ...codecs,
    async invoke(request, context: typeof scope, signal) {
      seen.push(request, context, signal)
      if (malformed) return { ...reading, windows: [{ ...reading.windows[0], observedMs: '20' }] }
      return { ...reading, remaining_percent: 0 }
    },
  })
  const untrusted = { ...input, project: 'wrong', grants: ['forged'] }
  assert.equal(await read(untrusted, scope, controller.signal), 'invalidReply')
  assert.deepEqual(seen[0], input)
  assert.equal(seen[1], scope)
  assert.equal(seen[2], controller.signal)
  assert.equal(seen.length, 3)
  malformed = false
  assert.deepEqual(await read(input, scope), { ...reading, remaining_percent: 0 })
  assert.equal(seen.length, 6)
})

test('BO-04 selection and quota.windows agree with the direct quota owner under simulated grants', async () => {
  const account = { provider: 'P', alias: input.account, accountRef: 'Q' }
  const grants = [{ ...account, permission: 'quota:read' }]
  const source = {
    ...account, windows: [{ kind: 'weekly', observedMs: 20, resetMs: 120, usedPercent: 30 }],
  }
  const direct = (request: typeof input, context: { grants: readonly QuotaGrant[] }) => quota.windows({
    provider: account.provider, alias: request.account, nowMs: 100, maxAgeMs: 80, required: ['weekly'], snapshot: source,
  }, context.grants)
  const read = bindOperation(selected(), { ...codecs, invoke: direct })
  const result = await read(input, { grants })
  assert.deepEqual(result, parseOut(direct(input, { grants })))
  assert.deepEqual(result, reading)
  assert.equal(await read(input, { grants: [] }), 'forbidden')
  assert.equal(await read({ account: 'other' }, { grants }), 'forbidden')
})

test('bounded quota readings keep unknown, zero and time distinct from broken replies', async () => {
  let received: unknown
  let calls = 0
  const read = bindOperation(selected(), {
    ...codecs,
    invoke() {
      calls++
      return received
    },
  })
  for (const remaining of [undefined, null, -1, 0, 1, 50, 100, 101, NaN, Infinity, '5', true]) {
    for (const observed of [undefined, null, 0, 7, 1.5, '7']) {
      const windows = [{ ...reading.windows[0], observedMs: observed }]
      received = { remaining_percent: remaining, windows }
      const valid = [null, 0, 1, 50, 100].some(n => n === remaining) && (observed === 0 || observed === 7)
      assert.deepEqual(await read(input, scope), valid ? received : 'invalidReply')
    }
  }
  assert.equal(calls, 72)
})

test('one direct read, refusal, malformed reply or failure and no hidden retry when cancelled', async () => {
  let checked = 0
  for (const account of ['7', 7]) for (const major of [1, 2]) {
    for (const cancel of ['none', 'before', 'after']) for (const reply of ['ok', 'refused', 'lost', 'invalid']) {
      const controller = new AbortController()
      let sent = 0
      const read = bindOperation(selected(), {
        ...codecs, major,
        async invoke() {
          sent++
          if (cancel === 'after') controller.abort()
          if (reply === 'lost') throw new Error('private detail')
          if (reply === 'invalid') return { windows: [] }
          return reply === 'refused' ? 'forbidden' : reading
        },
      })
      if (cancel === 'before') controller.abort()
      // @ts-expect-error Include untyped callers attempting to send a numeric account.
      const answer = await read({ account }, scope, controller.signal)
      const stopped = account !== '7' ? 'invalidInput' : major !== 1 ? 'unsupportedMajor' :
        cancel === 'before' ? 'cancelledBeforeDispatch' : undefined
      assert.equal(sent, stopped ? 0 : 1)
      if (stopped) assert.equal(answer, stopped)
      else if (cancel === 'after' || reply === 'lost') assert.equal(answer, 'unavailable')
      else if (reply === 'invalid') assert.equal(answer, 'invalidReply')
      else if (reply === 'refused') assert.equal(answer, 'forbidden')
      else assert.deepEqual(answer, reading)
      checked++
    }
  }
  assert.equal(checked, 48)
})
