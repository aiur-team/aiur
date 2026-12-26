import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { assess, type CaseId, type Observation } from '../src/assess.ts'

type Cause = 'schedule' | 'viewer' | 'control'
type Attempt = { at: number, account: string, what: string, cause?: Cause, sent: boolean }
type Effect = { what: string, at: number, evidenceAt?: number }
type Display = { at: number, value: unknown, observedAt?: number }
type Input = { action: 'read' | 'write', op?: string, allowed?: boolean }
// A label is host wording and is never compared. A command also reports its exit status.
type Reply = { ok: boolean, value?: unknown, observedAt?: number, receipt?: string, error?: string, label?: string, exit?: number }
type Client = { call?(world: World, input: Input): Reply, idle?(world: World, viewers: number): void }
type Case =
  | { name: string, steps: readonly Input[] }
  | { name: string, viewers: number, resetAt: number, limits: { sent: number, denied: number } }

// Simulated clock, shared allowance and recorder. The cause belongs to whoever
// started the work and follows it into deferred jobs, so a client cannot relabel it.
class World {
  now = 0
  attempts: Attempt[] = []
  effects: Effect[] = []
  displays: Display[] = []
  receipts = new Map<string, string>()
  allowance = new Map<string, number>()
  recording: boolean
  #cause?: Cause
  #jobs: (() => void)[] = []
  constructor(recording = true) { this.recording = recording }
  as(cause: Cause | undefined, run: () => void) {
    const before = this.#cause
    this.#cause = cause
    try { run() } finally { this.#cause = before }
  }
  defer(run: () => void) {
    const cause = this.#cause
    this.#jobs.push(() => this.as(cause, run))
  }
  drain() { for (let job; (job = this.#jobs.shift());) job() }
  request(account: string, what: string) {
    const left = this.allowance.get(account) ?? 0
    if (left > 0) this.allowance.set(account, left - 1)
    if (this.recording) this.attempts.push({ at: this.now, account, what, cause: this.#cause, sent: left > 0 })
    return left > 0
  }
}

// Run each client in its own world and compare it with the direct operation.
// Absolute limits apply to the direct path too, so two equal faults still fail.
export function compareClients({ digest, direct, clients, cases, world = () => new World() }: {
  digest: string, direct: Client, clients: Record<string, Client>, cases: readonly Case[], world?: () => World
}) {
  const required: CaseId[] = [], observations: Observation[] = []
  const reasons: Record<string, string[]> = {}, elapsedMs: Record<string, number> = {}

  function call(client: Client, steps: readonly Input[]) {
    const w = world()
    let leaked = false
    const replies = steps.map(step => {
      const before = w.effects.length, reply = client.call!(w, step)
      if (!reply.ok && w.effects.length > before) leaked = true
      return reply
    })
    w.drain()
    // A deferred effect has no step, so it counts only when every step was rejected.
    if (w.effects.length && replies.every(reply => !reply.ok)) leaked = true
    return { replies, effects: w.effects, leaked }
  }
  function idle(client: Client, viewers: number) {
    const w = world()
    client.idle!(w, viewers)
    w.drain()
    return w
  }
  function compareCall(client: Client, steps: readonly Input[]) {
    const mine = call(client, steps), ref = call(direct, steps), found: string[] = []
    mine.replies.forEach((reply, i) => {
      for (const field of ['ok', 'value', 'observedAt', 'receipt', 'error'] as const)
        if (!isDeepStrictEqual(reply[field], ref.replies[i][field])) found.push(field + ' differs')
      if (reply.exit !== undefined && (reply.exit === 0) !== reply.ok) found.push('exit status contradicts the reply')
    })
    if (!isDeepStrictEqual(mine.effects, ref.effects)) found.push('effects differ')
    if (mine.leaked) found.push('rejection had an effect')
    return { found, unknown: [] as string[] }
  }
  function compareIdle(client: Client, { viewers, resetAt, limits }: Extract<Case, { viewers: number }>) {
    const quiet = idle(client, 0), busy = idle(client, viewers), ref = idle(direct, viewers)
    const found: string[] = [], unknown: string[] = []
    for (const w of [quiet, busy]) {
      const sent = w.attempts.filter(a => a.sent)
      if (sent.length > limits.sent) found.push('over the idle budget')
      if (w.attempts.length - sent.length > limits.denied) found.push('unbounded retries')
      const caughtUp = sent.filter(a => a.at === resetAt).map(a => a.account + ' ' + a.what)
      if (new Set(caughtUp).size < caughtUp.length) found.push('repeated catch-up')
      if (w.effects.some(e => e.evidenceAt !== undefined && e.evidenceAt !== e.at)) found.push('started on stale evidence')
      if (!w.attempts.length) unknown.push('no active poller was recorded')
      if (w.attempts.some(a => !a.cause)) unknown.push('request without a cause')
      if (!isDeepStrictEqual(w.effects, ref.effects)) found.push('effects differ')
    }
    // Matching totals can hide a view that replaced a scheduled read.
    if (busy.attempts.some(a => a.cause === 'viewer')) found.push('viewer caused a request')
    if (busy.attempts.length !== quiet.attempts.length) found.push('viewers changed traffic')
    if (viewers && !busy.displays.length) unknown.push('no view was recorded')
    if (busy.displays.some(d => d.observedAt === undefined)) found.push('undated display')
    if (!isDeepStrictEqual(busy.displays, ref.displays)) found.push('display differs')
    // Silence proves nothing unless the same recorder can see a known request.
    const control = world()
    control.as('control', () => control.request('control', 'control'))
    if (!control.attempts.length) unknown.push('positive control was not recorded')
    return { found, unknown }
  }

  for (const [name, client] of Object.entries({ direct, ...clients })) for (const item of cases) {
    const id: CaseId = { operation: item.name, environment: name, kind: 'fixture' }
    required.push(id)
    const method = 'steps' in item ? 'call' : 'idle', key = name + '/' + item.name
    if (!client[method] || !direct[method]) { reasons[key] = ['no ' + method + ' evidence']; continue }
    const start = performance.now()
    let found: string[], unknown: string[] = []
    try {
      ({ found, unknown } = 'steps' in item ? compareCall(client, item.steps) : compareIdle(client, item))
    } catch (error) {
      found = ['threw ' + (error instanceof Error ? error.message : String(error))]
    }
    elapsedMs[key] = performance.now() - start
    const all = [...new Set([...found, ...unknown])]
    if (all.length) reasons[key] = all
    observations.push({ observationId: key, id, digest, producer: 'compareClients', attempt: '1',
      result: found.length ? 'fail' : unknown.length ? 'unknown' : 'pass', evidence: all.join(', ') || 'matches direct' })
  }
  const report = assess({ digest, required, observations })
  if (typeof report === 'string') throw Error(report)
  const names = (ids: CaseId[]) => ids.map(id => id.environment + '/' + id.operation)
  return { passed: names(report.passed), failed: names(report.failed), unverified: names(report.unverified), reasons, elapsedMs }
}

// One small operation. A read returns an observation from 09:00. An allowed write
// happens once per operation key and a retry returns the same receipt.
function operate(w: World, { action, op = '', allowed }: Input): Reply {
  if (action === 'read') return { ok: true, value: 'Open', observedAt: 900 }
  if (!allowed) return { ok: false, error: 'denied' }
  if (!w.receipts.has(op)) {
    w.receipts.set(op, 'receipt-' + op)
    w.effects.push({ what: 'write ' + op, at: w.now })
  }
  return { ok: true, receipt: w.receipts.get(op) }
}

// Eight ticks with two lost webhooks. A blocker appears at 5 and clears at 65.
// Scheduled comment reads spend account A before a start is due at 30. It resets
// at 60. Account B has its own allowance. Views only read the saved snapshot.
type Fault = {
  view?(w: World): void, shown?(at: number): number | undefined, comments?: number[], cause?: 'none'
  retry?: boolean, burst?: number, stale?: boolean, stallB?: boolean
}
function factory(fault: Fault = {}) {
  return (w: World, viewers: number) => {
    let saved = { blocked: false, at: 0 }, waitUntil = 0, started = false
    w.allowance.set('A', 2).set('B', 9)
    function start() {
      if (started || (w.now < waitUntil && !fault.retry)) return
      if (w.request('A', 'blockers')) {
        saved = { blocked: w.now >= 5 && w.now < 65, at: w.now }
      } else {
        waitUntil = 60
        if (!fault.stale) return
      }
      if (saved.blocked) return
      started = true
      w.effects.push({ what: 'start', at: w.now, evidenceAt: saved.at })
    }
    for (const now of [0, 10, 20, 30, 40, 50, 60, 70]) {
      w.now = now
      if (now === 60) w.allowance.set('A', 9)
      w.as(fault.cause === 'none' ? undefined : 'schedule', () => {
        if ((fault.comments ?? [10, 20]).includes(now)) w.request('A', 'comments')
        if (now >= 30) for (let i = 0; i < (now === 60 ? fault.burst ?? 1 : 1); i++) start()
        if ((now === 30 || now === 60) && !(fault.stallB && now < waitUntil) && w.request('B', 'build'))
          w.effects.push({ what: 'build', at: now })
      })
      w.as('viewer', () => {
        for (let i = 0; i < viewers; i++) {
          w.displays.push({ at: now, value: saved.blocked, observedAt: fault.shown ? fault.shown(saved.at) : saved.at })
          if (i === 0) fault.view?.(w)
        }
      })
    }
  }
}

const direct: Client = { call: operate, idle: factory() }
const wire = (reply: Reply): Reply => JSON.parse(JSON.stringify(reply))
const cli: Client = { call: (w, input) => { const r = wire(operate(w, input)); return { ...r, exit: r.ok ? 0 : 1 } }, idle: factory() }
const http: Client = { call: (w, input) => wire(operate(w, input)), idle: factory() }
const calls: Case[] = [
  { name: 'read', steps: [{ action: 'read' }] },
  { name: 'denied', steps: [{ action: 'write', op: 'W' }] },
  { name: 'replay', steps: [{ action: 'write', op: 'W', allowed: true }, { action: 'write', op: 'W', allowed: true }] },
]
const quiet: Case = { name: 'idle', viewers: 50, resetAt: 60, limits: { sent: 6, denied: 1 } }
const compare = (clients: Record<string, Client>, cases: Case[] = calls, extra = {}) =>
  compareClients({ digest: 'D', direct, clients, cases, ...extra })

test('single, mixed and full selections agree and a broken view leaves its neighbors intact', () => {
  const dashboard: Client = { ...http, call: () => { throw Error('render') } }
  for (const [selection, count] of [[{ cli }, 8], [{ cli, http }, 12], [{ cli, http, dashboard }, 13]] as const) {
    const result = compare(selection, [...calls, quiet])
    assert.equal(result.passed.length, count)
    assert.deepEqual(result.unverified, [])
    assert.deepEqual(result.failed, 'dashboard' in selection ? ['dashboard/read', 'dashboard/denied', 'dashboard/replay'] : [])
    assert.ok(Object.values(result.elapsedMs).every(ms => ms >= 0))
  }
})

test('a relabelled observation time fails freshness for that client only', () => {
  const dashboard: Client = { call: (w, input) => ({ ...operate(w, input), observedAt: 905 }) }
  const result = compare({ cli, dashboard }, [calls[0]])
  assert.deepEqual(result.passed, ['direct/read', 'cli/read'])
  assert.deepEqual(result.reasons, { 'dashboard/read': ['observedAt differs'] })
})

test('rejections match with zero effects, a retry keeps one receipt and exit status must agree', () => {
  const leaky: Client = { call: (w, input) => {
    const reply = operate(w, input)
    if (!reply.ok) w.effects.push({ what: 'audit', at: w.now })
    return reply
  } }
  const forgetful: Client = { call: (w, input) => { w.receipts.clear(); return operate(w, input) } }
  const wrongExit: Client = { call: (w, input) => ({ ...operate(w, input), exit: 1 }) }
  const vague: Client = { call: (w, input) => { const r = operate(w, input); return r.ok ? r : { ok: false, error: 'failed' } } }
  assert.deepEqual(compare({ leaky, forgetful, wrongExit, vague }).reasons, {
    'leaky/denied': ['effects differ', 'rejection had an effect'],
    'forgetful/replay': ['effects differ'],
    'wrongExit/read': ['exit status contradicts the reply'],
    'wrongExit/replay': ['exit status contradicts the reply'],
    'vague/denied': ['error differs'],
  })
  // An allowed write beside the rejection cannot hide a leak that direct shares.
  const mixed: Case = { name: 'mixed', steps: [{ action: 'write', op: 'W', allowed: true }, { action: 'write', op: 'V' }] }
  assert.deepEqual(compareClients({ digest: 'D', direct: leaky, clients: { copy: leaky }, cases: [mixed] }).reasons,
    { 'direct/mixed': ['rejection had an effect'], 'copy/mixed': ['rejection had an effect'] })
})

test('a game and a newsroom may word one package differently but neither may add a write', () => {
  const host = (label: string): Client => ({ call: (w, input) => ({ ...operate(w, input), label }) })
  const pushy: Client = { call: (w, input) => { w.effects.push({ what: 'autosave', at: w.now }); return operate(w, input) } }
  const result = compare({ game: host('Quest open'), newsroom: host('Story open'), pushy }, [calls[0]])
  assert.deepEqual(result.passed, ['direct/read', 'game/read', 'newsroom/read'])
  assert.deepEqual(result.reasons, { 'pushy/read': ['effects differ'] })
  // An idle promise without a trace is missing evidence, not a pass.
  assert.deepEqual(compare({ game: host('Quest open') }, [quiet]).unverified, ['game/idle'])
})

test('fifty passive views add no traffic through lost webhooks, exhaustion and reset', () => {
  const w = new World()
  factory()(w, 50)
  assert.deepEqual(w.attempts.filter(a => a.account === 'A').map(a => [a.at, a.what, a.sent]),
    [[10, 'comments', true], [20, 'comments', true], [30, 'blockers', false], [60, 'blockers', true], [70, 'blockers', true]])
  assert.deepEqual(w.effects, [{ what: 'build', at: 30 }, { what: 'build', at: 60 }, { what: 'start', at: 70, evidenceAt: 70 }])
  assert.deepEqual(w.displays.at(-51), { at: 60, value: true, observedAt: 60 })

  const idle = (fault: Fault): Client => ({ idle: factory(fault) })
  const result = compare({
    cli, http,
    direct50: idle({ view: v => { if (v.now === 40) v.request('B', 'comments') } }),
    deferred: idle({ view: v => { if (v.now === 40) v.defer(() => v.request('B', 'comments')) } }),
    denied: idle({ view: v => { if (v.now === 40) v.request('A', 'comments') } }),
    retries: idle({ retry: true }),
    burst: idle({ burst: 2 }),
    stale: idle({ stale: true }),
    stalled: idle({ stallB: true }),
    undated: idle({ shown: () => undefined }),
    relabelled: idle({ shown: at => at + 5 }),
  }, [quiet])
  assert.deepEqual(result.passed, ['direct/idle', 'cli/idle', 'http/idle'])
  assert.deepEqual(result.reasons, {
    'direct50/idle': ['over the idle budget', 'viewer caused a request', 'viewers changed traffic'],
    'deferred/idle': ['over the idle budget', 'viewer caused a request', 'viewers changed traffic'],
    'denied/idle': ['unbounded retries', 'viewer caused a request', 'viewers changed traffic'],
    'retries/idle': ['unbounded retries'],
    'burst/idle': ['over the idle budget', 'repeated catch-up'],
    'stale/idle': ['started on stale evidence', 'effects differ', 'display differs'],
    'stalled/idle': ['effects differ'],
    'undated/idle': ['undated display', 'display differs'],
    'relabelled/idle': ['display differs'],
  })
})

test('equal totals cannot hide a viewer, an overspend, a missing cause or a dead recorder', () => {
  // The view takes over the scheduled read at 20 with the same time and cost.
  const swapped: Client = { idle: (w, viewers) => factory(viewers
    ? { comments: [10], view: v => { if (v.now === 20) v.request('A', 'comments') } } : {})(w, viewers) }
  assert.deepEqual(compare({ swapped }, [quiet]).reasons, { 'swapped/idle': ['viewer caused a request'] })

  const greedy: Client = { idle: factory({ comments: [10, 20, 60, 70] }) }
  const both = compareClients({ digest: 'D', direct: greedy, clients: { copy: greedy }, cases: [quiet] })
  assert.deepEqual(both.failed, ['direct/idle', 'copy/idle'])
  assert.deepEqual(both.reasons['copy/idle'], ['over the idle budget'])

  const untraced = compare({ untraced: { idle: factory({ cause: 'none' }) } }, [quiet])
  assert.deepEqual(untraced.unverified, ['untraced/idle'])
  assert.deepEqual(untraced.reasons, { 'untraced/idle': ['request without a cause'] })

  // Its traffic bypasses the recorder while its effects and displays match.
  const hidden: Client = { idle: (w, viewers) => {
    const other = new World()
    factory()(other, viewers)
    w.effects.push(...other.effects)
    w.displays.push(...other.displays)
  } }
  assert.deepEqual(compare({ hidden }, [quiet]).reasons, { 'hidden/idle': ['no active poller was recorded'] })
  const unseen: Client = { idle: w => factory()(w, 0) }
  assert.deepEqual(compareClients({ digest: 'D', direct: unseen, clients: {}, cases: [quiet] }).reasons,
    { 'direct/idle': ['no view was recorded'] })

  const dead = compare({ cli }, [quiet], { world: () => new World(false) })
  assert.deepEqual([dead.passed, dead.failed, dead.unverified], [[], [], ['direct/idle', 'cli/idle']])
})
