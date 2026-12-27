import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { validateOperation } from '../shared-contracts/src/declaration.ts'
import { invokeCommand } from './invoke.ts'
import { emitResult } from './output.ts'

const ticket = {
  active: true, paused: true, blocked: true, reasons: ['needs #7', 'waiting for review'], ageMs: null,
}
const success = (value: unknown) => ({ ok: true as const, value })
const stale = { ok: false, code: 'stale' } as const

function capture(input: Omit<Parameters<typeof emitResult>[0], 'stdout' | 'stderr'>) {
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  const status = emitResult({ ...input, stdout, stderr })
  const out: string = stdout.read()?.toString() ?? ''
  const err: string = stderr.read()?.toString() ?? ''
  return { status, out, err }
}

test('one JSON ticket retains every condition, both reasons and unknown age with diagnostics separate', () => {
  const outcome = success(ticket)
  const { status, out, err } = capture({ outcome, json: true, warnings: ['old cache'] })
  assert.equal(status, 0)
  assert.equal(out.indexOf('\n'), out.length - 1)
  assert.deepEqual(JSON.parse(out), outcome)
  assert.equal(err, 'old cache\n')
})

test('unknown remaining capacity succeeds, a stale owner refusal fails and bad arguments exit 2', () => {
  const quota = success({ remaining: 'unknown', observedAt: null })
  const usage = { ok: false as const, code: 'usage' }
  for (const [outcome, status] of [[quota, 0], [stale, 1], [usage, 2]] as const) {
    const reply = capture({ outcome, status, json: true })
    assert.equal(reply.status, status)
    assert.equal(reply.err, '')
    assert.deepEqual(JSON.parse(reply.out), outcome)
  }
  assert.equal(capture({ outcome: usage, status: 1, json: true }).status, 1, 'a code alone cannot signal bad argv')
})

test('a lost reply preserves the key and message across JSON framing and safe progress', () => {
  const outcome = { ok: false, code: 'uncertain', key: 'k7', message: 'No acknowledgement\nRead back the receipt' } as const
  const { status, out, err } = capture({ outcome, json: true, warnings: ['checking progress'] })
  assert.equal(status, 1)
  assert.equal(err, 'checking progress\n')
  assert.deepEqual(out.split('\n'), [JSON.stringify(outcome), ''])
  assert.deepEqual(JSON.parse(out), outcome)
})

test('an additive reason leaves the original error visible in JSON and human modes', () => {
  const outcome = { ...stale, reason: { code: 'changed', expected: 'r4', actual: 'r5' } }
  for (const json of [false, true]) {
    const reply = capture({ outcome, json, warnings: ['cached', 'offline'] })
    assert.equal(reply.status, 1)
    assert.equal(reply.err, 'cached\noffline\n')
    if (json) assert.deepEqual(JSON.parse(reply.out), outcome)
    else {
      assert.match(reply.out, /^Failed.*stale/)
      assert.match(reply.out, /changed.*r4.*r5/)
    }
  }
})

test('bounded comparison preserves all 256 ticket, warning and mode combinations', () => {
  let rows = 0
  for (let mask = 0; mask < 32; mask++) {
    const [active, paused, blocked, json, warn] = [1, 2, 4, 8, 16].map(bit => !!(mask & bit))
    for (const reasons of [[], ['needs #7'], ['line\nbreak', 'hold'], ['"quoted" → review']]) {
      for (const ageMs of [null, 0]) {
        const outcome = success({ active, paused, blocked, reasons, ageMs })
        const { out, err, status } = capture({ outcome, json, warnings: warn ? ['partial'] : [] })
        assert.equal(status, 0)
        assert.equal(err, warn ? 'partial\n' : '')
        assert.equal(out.split('\n').length, 2)
        assert.ok(out.endsWith('\n') && !out.includes('partial'))
        if (json) assert.deepEqual(JSON.parse(out), outcome)
        else {
          assert.equal(out.includes('Active'), active)
          assert.equal(out.includes('Paused'), paused)
          assert.equal(out.includes('Blocked'), blocked)
          assert.equal(out.includes('unknown'), ageMs === null)
          for (const reason of reasons) assert.ok(out.includes(reason.replaceAll('\n', ' ')))
        }
        rows++
      }
    }
  }
  assert.equal(rows, 256)
})

test('terminal controls do not create lines, color or false status in either stream', () => {
  const value = { title: '\u001b[32m✓\rfalse\nother\u2028line\u2029\u202e\u009b' }
  for (const json of [true, false]) {
    const reply = capture({ outcome: success(value), json, warnings: ['old\r\nalert\u001b[0m'] })
    for (const bytes of [reply.out, reply.err]) {
      assert.ok(bytes.endsWith('\n'))
      assert.doesNotMatch(bytes.slice(0, -1), /[\p{Cc}\p{Zp}\p{Zl}\p{Bidi_Control}]/u)
    }
    if (json) assert.deepEqual(JSON.parse(reply.out), success(value))
  }
})

test('direct status agrees with local and simulated gateway calls, including exit status and owner refusal', async () => {
  const declaration = {
    owner: 'quota-monitor', operation: 'quota.windows', major: 1, effect: 'read',
    inputSchema: { type: 'object' }, resultSchema: { type: 'object' }, errorCodes: ['denied'],
    examples: [{ input: {}, result: { remaining: null } }, { input: {}, error: 'denied' }],
    cli: { path: ['accounts'], options: {}, help: 'Show quota windows',
      example: 'aiur accounts --json', entryRef: 'quota-monitor/accounts' },
  }
  const direct = (grant: string) => grant === 'read' ? success({ remaining: null }) :
    { ok: false as const, code: 'denied', reason: 'read permission required' }
  const simulated = (grant: string) => JSON.parse(JSON.stringify(direct(grant))) as ReturnType<typeof direct>
  for (const route of [direct, simulated]) {
    for (const grant of ['read', 'expired']) {
      const run = await invokeCommand({
        selected: [declaration], validateOperation, scope: { project: 'A', actor: 'viewer', grant },
        argv: ['accounts', '--json'],
        lookup: () => ({ ...declaration, load: async () => ({
          ...declaration, invoke: (_, session) => route(session.grant),
        }) }),
      })
      const expected = direct(grant)
      const reply = capture(run)
      assert.deepEqual(JSON.parse(reply.out), expected)
      assert.equal(reply.status, expected.ok ? 0 : 1)
      assert.equal(reply.status, run.status)
      assert.equal(reply.err, '')
    }
  }
})

test('a write that asks for backpressure still receives just one complete record', () => {
  const writes: string[] = []
  const status = emitResult({
    outcome: stale, json: true,
    stdout: { write(text) {
      writes.push(text)
      return false
    } },
    stderr: { write() { throw new Error('no diagnostics expected') } },
  })
  assert.equal(status, 1)
  assert.deepEqual(writes, ['{"ok":false,"code":"stale"}\n'])
})

test('a lossy or unserializable value fails without writing a partial or misleading success', () => {
  const circular: Record<string, unknown> = {}
  circular.self = circular
  for (const value of [{ remaining: undefined }, { remaining: NaN }, 12n, circular]) {
    const result = capture({ outcome: success(value), json: true })
    assert.equal(result.status, 1)
    assert.equal(result.out, '{"ok":false,"code":"invalidResult"}\n')
    assert.equal(result.err, '')
  }
})

test('a closed warning stream cannot reverse the status of a delivered result', () => {
  const lines: string[] = []
  for (const [outcome, status] of [[success(ticket), 0], [stale, 1], [{ ok: false, code: 'usage' }, 2]] as const) {
    const exit = emitResult({
      outcome, json: true, status, warnings: ['partial'],
      stdout: { write(line) { lines.push(line) } },
      stderr: { write() { throw Error('diagnostics closed') } },
    })
    assert.equal(exit, status)
    assert.deepEqual(lines.splice(0), [JSON.stringify(outcome) + '\n'])
  }
})

test('a damaged receipt keeps only its key for reconciliation', () => {
  const broken = { ok: false, code: 'uncertain', key: 'k7', result: 3n } as const
  const reply = capture({ outcome: broken, json: true })
  assert.equal(reply.status, 1)
  assert.deepEqual(JSON.parse(reply.out), { ok: false, code: 'uncertain', key: 'k7' })
})

test('a failed stdout write returns a runtime failure without retries or redirecting the reply', () => {
  const writes: string[] = []
  const status = emitResult({
    outcome: success({ remaining: null }), json: true,
    stdout: { write() {
      writes.push('stdout')
      throw new Error('pipe closed')
    } },
    stderr: { write() { writes.push('stderr') } },
  })
  assert.equal(status, 1)
  assert.deepEqual(writes, ['stdout'])
})
