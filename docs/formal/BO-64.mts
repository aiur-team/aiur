import assert from 'node:assert/strict'
import test from 'node:test'

// Host Actions. A model of its decisions, not a check of shipped code.
// Sources: components/BO-64.md, reviews V1-64-A to V1-64-D and the V1-64-B row
// of methods.json.
// Domains: 240 requests for a preview; 144 finished jobs; all 492 reachable
// states of one host with two keys, four inputs, a new owner, a restart, an ended grant
// and a lost record, where any request can arrive at any time.
export const contract = {
  owner: 'BO-64',
  scope: 'When a typed action may start on one host, what a repeated request gets, and which result counts as success.',
  assumptions: [
    'The target checks grant, generation and start of the host in the same step as the reservation. If it cannot, coordinated work is refused.',
    'Reservations survive a restart, or the target knows that some are lost.',
    'A key belongs to one project and host. A sender keeps its key and never makes a new one for a job that may have started.',
  ],
  invariants: [
    'Only a declared action with a known recipe, allowed inputs and a grant for this host becomes a job.',
    'One key starts at most one job. The same request gets the original job, and other inputs under that key are a conflict.',
    'A new job needs the current grant, the current generation and the current start of the host, also with an unused key.',
    'After a restart an old request can only be looked up. Without a record the answer is uncertain, and no job starts.',
    'Access is checked again for every reply. Without it nothing is said about the job.',
    'Success needs the right job, host and build, exit 0, the exact file and a clean end. A failure never runs the job again.',
  ],
  progress: 'A valid request with an unused key and complete records starts, and every later identical request finds that job.',
  exclusions: [
    'Which hosts exist and who gets a grant (BO-38).',
    'What an action does, and whether a preview looks right.',
    'Real processes, limits, restarts and storage on a target.',
  ],
  tickets: {
    'V1-64-A': 'resolve: a bounded typed job, or no job.',
    'V1-64-B': 'receive: reserve, reuse, conflict, denied, stale or uncertain in one step.',
    'V1-64-C': 'judge: every part of the receipt, with a failed cleanup reported.',
    'V1-64-D': 'receive traces: two clients find one job, and an ended grant discloses nothing.',
  },
} as const

export type Ask = { action: 'preview.capture' | 'shell', recipe: 'known' | 'other', width: number, height: number, extra: boolean, grant: 'B' | 'A' | null }
const size = (value: number, most: number) => Number.isInteger(value) && value > 0 && value <= most
export function resolve({ action, recipe, width, height, extra, grant }: Ask): { job: 'preview.capture', width: number, height: number } | 'denied' | 'invalid' {
  if (grant !== 'B') return 'denied'
  if (action !== 'preview.capture' || recipe !== 'known' || extra || !(size(width, 1920) && size(height, 1080))) return 'invalid'
  return { job: action, width, height }
}

export type Key = 'K' | 'L'
// The complete input of the job, as resolved. Every part of it counts.
export type Input = { width: 640 | 800, height: 480 | 600 }
export type Job = Input & { id: number }
export type Target = { grant: boolean, generation: 4 | 5, boot: 1 | 2, complete: boolean, jobs: Readonly<Record<Key, Job | null>> }
export type Request = Input & { key: Key, generation: 4 | 5, boot: 1 | 2 }
export type Reply = { job: number } | 'denied' | 'conflict' | 'stale' | 'uncertain'
export function receive(target: Target, request: Request): { reply: Reply, start: boolean } {
  const no = (reply: Reply) => ({ reply, start: false })
  if (!target.grant) return no('denied')
  const job = target.jobs[request.key]
  if (job) return no(job.width === request.width && job.height === request.height ? { job: job.id } : 'conflict')
  // Nothing recorded means nothing started only if no record is lost.
  if (!target.complete || request.boot !== target.boot) return no('uncertain')
  if (request.generation !== target.generation) return no('stale')
  return { reply: { job: 1 + Object.values(target.jobs).filter(Boolean).length }, start: true }
}

export type Result = { job: boolean, host: boolean, build: boolean, exit: 0 | 1 | null, file: 'exact' | 'changed' | 'missing', left: boolean }
export function judge({ job, host, build, exit, file, left }: Result): 'success' | 'failed' | 'invalid' | 'cleanup failed' | 'pending' {
  if (!job || !host || !build) return 'invalid'
  if (left) return 'cleanup failed'
  if (exit === null) return 'pending'
  return exit !== 0 ? 'failed' : file === 'exact' ? 'success' : 'invalid'
}

const fresh: Target = { grant: true, generation: 4, boot: 1, complete: true, jobs: { K: null, L: null } }
const ask: Request = { key: 'K', width: 640, height: 480, generation: 4, boot: 1 }
const reserve = (target: Target, { key, width, height }: Request, id: number): Target => ({ ...target, jobs: { ...target.jobs, [key]: { id, width, height } } })
const capture: Ask = { action: 'preview.capture', recipe: 'known', width: 640, height: 480, extra: false, grant: 'B' }
const result: Result = { job: true, host: true, build: true, exit: 0, file: 'exact', left: false }

test('allowed: a small capture starts once, and a second client gets the same job', () => {
  assert.deepEqual(resolve(capture), { job: 'preview.capture', width: 640, height: 480 })
  assert.deepEqual(receive(fresh, ask), { reply: { job: 1 }, start: true })
  assert.deepEqual(receive(reserve(fresh, ask, 1), ask), { reply: { job: 1 }, start: false })
  assert.equal(judge(result), 'success')
})

test('refused: a shell, a grant for A, a changed width, an old owner with a new key, and a file of another build', () => {
  assert.deepEqual([resolve({ ...capture, action: 'shell' }), resolve({ ...capture, grant: 'A' }), resolve({ ...capture, extra: true })], ['invalid', 'denied', 'invalid'])
  for (const other of [{ width: 800 }, { height: 600 }] as const) assert.deepEqual(receive(reserve(fresh, ask, 1), { ...ask, ...other }), { reply: 'conflict', start: false })
  assert.deepEqual(receive({ ...fresh, generation: 5 }, { ...ask, key: 'L' }), { reply: 'stale', start: false })
  assert.equal(judge({ ...result, build: false }), 'invalid')
  assert.equal(judge({ ...result, left: true }), 'cleanup failed')
})

test('recovery: after a restart the job is found, a lost record starts nothing, and an ended grant says nothing', () => {
  const kept = { ...reserve(fresh, ask, 1), boot: 2 as const }
  assert.deepEqual(receive(kept, ask), { reply: { job: 1 }, start: false })
  assert.deepEqual(receive({ ...kept, generation: 5 }, ask).reply, { job: 1 })
  assert.deepEqual(receive({ ...fresh, boot: 2, complete: false }, { ...ask, boot: 2 }), { reply: 'uncertain', start: false })
  assert.deepEqual(receive({ ...kept, grant: false }, ask), { reply: 'denied', start: false })
})

const flags = [false, true]
function checkAsks(rule: typeof resolve) {
  let asks = 0
  for (const action of ['preview.capture', 'shell'] as const) for (const recipe of ['known', 'other'] as const) for (const [width, height] of [[640, 480], [1920, 1080], [1921, 480], [640, 1081], [0, 480], [640, 0], [NaN, 480], [640, -1], [640.5, 480], [640, 479.5]]) for (const extra of flags) for (const grant of ['B', 'A', null] as const) {
    const found = rule({ action, recipe, width, height, extra, grant })
    const allowed = grant === 'B' && action === 'preview.capture' && recipe === 'known' && !extra && ['640x480', '1920x1080'].includes(`${width}x${height}`)
    if (typeof found === 'object') assert.ok(allowed, 'made a job from a bad request')
    assert.deepEqual(found, allowed ? { job: action, width, height } : grant === 'B' ? 'invalid' : 'denied', 'refused or described it wrongly')
    asks++
  }
  return asks
}

function checkResults(rule: typeof judge) {
  let results = 0
  for (const job of flags) for (const host of flags) for (const build of flags) for (const exit of [0, 1, null] as const) for (const file of ['exact', 'changed', 'missing'] as const) for (const left of flags) {
    const found = rule({ job, host, build, exit, file, left }), mine = [job, host, build].every(Boolean)
    if (found === 'success') assert.ok(mine && exit === 0 && file === 'exact' && !left, 'called it a success')
    assert.equal(found, !mine ? 'invalid' : left ? 'cleanup failed' : exit === null ? 'pending' : exit === 1 ? 'failed' : file === 'exact' ? 'success' : 'invalid', 'wrong account of a job')
    results++
  }
  return results
}

// Also remembers which jobs really started, even when the record is lost.
function explore(rule: typeof receive) {
  type World = { target: Target, started: Record<Key, Job | null> }
  const start: World = { target: fresh, started: { K: null, L: null } }, queue = [start], seen = new Set([JSON.stringify(start)])
  const requests: Request[] = (['K', 'L'] as const).flatMap(key => ([640, 800] as const).flatMap(width => ([480, 600] as const).flatMap(height => ([4, 5] as const).flatMap(generation => ([1, 2] as const).map(boot => ({ key, width, height, generation, boot }))))))
  for (const { target, started } of queue) {
    const next: World[] = [{ target: { ...target, grant: !target.grant }, started }, { target: { ...target, generation: 5 }, started }, { target: { ...target, boot: 2 }, started },
      { target: { ...target, boot: 2, complete: false, jobs: { K: null, L: null } }, started }]
    for (const request of requests) {
      const { reply, start } = rule(target, request), truth = started[request.key]
      if (!target.grant) assert.deepEqual([reply, start], ['denied', false], 'answered without access')
      if (start) {
        assert.equal(truth, null, 'started one key twice')
        assert.equal(request.generation, target.generation, 'started for an old owner')
        assert.equal(request.boot, target.boot, 'started an old request after a restart')
        assert.ok(target.complete, 'started without complete records')
      }
      if (typeof reply === 'object' && !start) assert.deepEqual(truth, { id: reply.job, width: request.width, height: request.height }, 'named a job with other inputs')
      if (target.grant && target.jobs[request.key]) assert.ok(reply === 'conflict' ? truth?.width !== request.width || truth.height !== request.height : typeof reply === 'object', 'hid the original job')
      if (reply === 'stale') assert.equal(truth, null, 'denied a job that ran')
      if (target.grant && target.complete && !truth && request.generation === target.generation && request.boot === target.boot) assert.ok(start, 'refused a good request')
      if (start && typeof reply === 'object') next.push({ target: reserve(target, request, reply.job), started: { ...started, [request.key]: { id: reply.job, width: request.width, height: request.height } } })
    }
    for (const world of next) {
      const key = JSON.stringify(world)
      if (!seen.has(key)) { seen.add(key); queue.push(world) }
    }
  }
  return seen.size
}

test('exhaustive: requests and results', () => assert.deepEqual([checkAsks(resolve), checkResults(judge)], [240, 144]))
test('exhaustive: one job for each key in all 492 reachable states', () => assert.equal(explore(receive), 492))

test('negative control: each check catches a real weaker rule, for the expected reason', () => {
  const fails = (work: () => unknown, message: RegExp) => assert.throws(work, { name: 'AssertionError', message })
  for (const change of [{ grant: 'B' }, { action: 'preview.capture' }, { recipe: 'known' }, { extra: false }] as const) fails(() => checkAsks(item => resolve({ ...item, ...change })), /made a job from a bad request/)
  // Cutting a size down instead of refusing it.
  fails(() => checkAsks(item => resolve({ ...item, width: Math.min(item.width, 1920) })), /made a job from a bad request/)
  fails(() => checkAsks(item => resolve({ ...item, width: Math.floor(item.width) })), /made a job from a bad request/)
  for (const change of [{ job: true }, { host: true }, { build: true }, { file: 'exact' }, { left: false }] as const) fails(() => checkResults(item => judge({ ...item, ...change })), /called it a success/)
  // Each check at the target left out.
  fails(() => explore((target, request) => receive({ ...target, grant: true }, request)), /answered without access/)
  fails(() => explore((target, request) => receive(target, { ...request, generation: target.generation })), /started for an old owner/)
  fails(() => explore((target, request) => receive(target, { ...request, boot: target.boot })), /started an old request after a restart/)
  fails(() => explore((target, request) => receive({ ...target, complete: true }, request)), /started one key twice|started without complete records/)
  fails(() => explore((target, request) => target.jobs[request.key] ? receive(target, { ...request, width: target.jobs[request.key]!.width }) : receive(target, request)), /named a job with other inputs/)
  fails(() => explore((target, request) => target.jobs[request.key] ? receive(target, { ...request, height: target.jobs[request.key]!.height }) : receive(target, request)), /named a job with other inputs/)
  fails(() => explore((target, request) => { const found = receive(target, request); return found.reply === 'conflict' ? { reply: { job: 2 }, start: true } : found }), /started one key twice/)
  // Refusing an old owner before looking for the original job.
  fails(() => explore((target, request) => target.grant && request.generation !== target.generation ? { reply: 'stale', start: false } : receive(target, request)), /hid the original job/)
  fails(() => explore((target, request) => { const found = receive(target, request); return found.reply === 'uncertain' ? { reply: 'stale', start: false } : found }), /denied a job that ran/)
  fails(() => explore((target, request) => request.key === 'L' && target.grant && !target.jobs.L ? { reply: 'uncertain', start: false } : receive(target, request)), /refused a good request/)
  // The unchanged rules pass in the same kind of wrapper.
  assert.deepEqual([checkAsks(item => resolve({ ...item })), checkResults(item => judge({ ...item }))], [240, 144])
  assert.equal(explore((target, request) => ({ ...receive(structuredClone(target), { ...request }) })), 492)
})
