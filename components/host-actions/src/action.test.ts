import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectGateway } from '../../group-gateway/src/client.ts'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import { previewCapture, resolveAction, type ActionHost, type ActionJob, type ActionRecipe, type ActionRequest, type JobLimits } from './action.ts'

const X = 'sha256:' + '1'.repeat(64), Y = 'sha256:' + '2'.repeat(64)
const B = { gateway: 'G', instance: 'B', boot: '7' }, A = { ...B, instance: 'A' }
const needs: JobLimits = { cpuMillis: 1000, memoryBytes: 500, diskBytes: 100, pids: 20, seconds: 60 }
const recipe: ActionRecipe = { project: 'game', action: 'preview.capture', revision: 'r3', viewport: { width: 1920, height: 1080 }, needs }
const request: ActionRequest = { project: 'game', target: B, action: 'preview.capture', recipeRevision: 'r3', buildDigest: X, inputs: { width: 640, height: 480 } }
const grant = { project: 'game', action: 'preview.capture', target: B }
const host = (more: Partial<ActionHost> = {}): ActionHost => ({ target: B, grants: [grant], recipes: [recipe], builds: [{ project: 'game', digest: X }], ceiling: needs, ...more })

/** A simulated job controller. It takes typed jobs only and starts no process. */
function submit(asked: ActionRequest, facts = host()) {
  const jobs: ActionJob[] = [], answer = resolveAction(asked, facts)
  if (typeof answer === 'object' && 'action' in answer) jobs.push(answer)
  return { jobs, answer }
}
function refused(answer: unknown, asked: object, facts?: Partial<ActionHost>, why = JSON.stringify([asked, facts])) {
  const { jobs, answer: got } = submit({ ...request, ...asked }, host(facts))
  assert.deepEqual([got, jobs.length], [answer, 0], why)
}

test('a 640 by 480 capture of build X on B becomes one typed job, and nothing else is in it', () => {
  const facts = host(), before = structuredClone({ request, facts }), { jobs } = submit(request, facts)
  assert.deepEqual(jobs, [{ project: 'game', target: B, action: 'preview.capture', major: 1, recipeRevision: 'r3', buildDigest: X, inputs: { width: 640, height: 480 }, limits: needs }])
  for (const part of [jobs[0], jobs[0].target, jobs[0].inputs, jobs[0].limits]) assert.ok(Object.isFrozen(part))
  assert.deepEqual({ request, facts }, before)
  // The largest picture fits exactly.
  assert.equal(submit({ ...request, inputs: { width: 1920, height: 1080 } }).jobs.length, 1)
})

test('a grant for A on the same gateway starts nothing on B, and it tells nothing', () => {
  for (const other of [{ target: A }, { target: { ...B, gateway: 'H' } }, { target: { ...B, boot: '6' } }, { project: 'site' }, { action: 'preview.record' }]) refused('denied', {}, { grants: [{ ...grant, ...other }] })
  refused('denied', {}, { grants: [] })
  // Without a grant every other mistake gives the same answer, so nobody can search for actions or builds.
  for (const asked of [{ action: 'shell' }, { recipeRevision: 'r9' }, { buildDigest: Y }, { inputs: { width: 640 } }, { command: 'id' }, { target: null }, { project: '' }, { target: A }]) refused('denied', asked, { grants: [{ ...grant, target: { ...B, boot: '6' } }] })
  // Empty names prove no identity.
  const blank = { ...B, boot: '' }
  refused('denied', { target: blank }, { target: blank, grants: [{ ...grant, target: blank }] })
  refused('denied', { project: ' ' }, { grants: [{ ...grant, project: ' ' }] })
})

test('undeclared arguments start nothing, wherever they stand', () => {
  for (const extra of [{ url: 'https://example.test' }, { args: ['--no-sandbox'] }, { [Symbol('hidden')]: 1 }]) {
    refused({ invalid: 'inputs' }, { inputs: { width: 640, height: 480, ...extra } })
    refused({ invalid: 'request' }, extra)
    refused({ invalid: 'request' }, { target: { ...B, ...extra } })
  }
  refused({ invalid: 'inputs' }, { inputs: Object.defineProperty({ width: 640, height: 480 }, 'command', { value: 'id', enumerable: false }) })
  refused({ invalid: 'inputs' }, { inputs: JSON.parse('{"width":640,"height":480,"__proto__":{"command":"id"}}') })
  // Inherited values were not sent by the caller.
  refused({ invalid: 'inputs' }, { inputs: Object.create({ width: 640, height: 480 }) })
  refused({ invalid: 'inputs' }, { inputs: Object.assign(Object.create({ height: 480 }), { width: 640, x: 1 }) })
  for (const inputs of [null, undefined, 'x', 640, [], [640, 480], { width: 640 }, { height: 480 }]) refused({ invalid: 'inputs' }, { inputs })
})

test('a picture that is too large is refused and not made smaller', () => {
  for (const [width, height] of [[1921, 480], [640, 1081], [0, 480], [640, 0], [-1, 480], [640.5, 480], [NaN, 480], [640, Infinity], ['640', 480], [640, null], [[640], 480]]) refused({ invalid: 'inputs' }, { inputs: { width, height } })
})

test('an unknown action, recipe or build is refused even with a grant', () => {
  const anyAction = { grants: [grant, { ...grant, action: 'shell' }] }
  refused({ invalid: 'action' }, { action: 'shell' }, anyAction)
  refused({ invalid: 'action' }, { action: 'shell' }, { ...anyAction, recipes: [{ ...recipe, action: 'shell' as never }] })
  for (const recipeRevision of ['r4', 'latest', '', null]) refused({ invalid: 'recipe' }, { recipeRevision })
  for (const recipes of [[], [{ ...recipe, project: 'site' }], [recipe, { ...recipe, viewport: { width: 10, height: 10 } }], [recipe, recipe]]) refused({ invalid: 'recipe' }, {}, { recipes })
  refused({ invalid: 'recipe' }, { recipeRevision: '' }, { recipes: [{ ...recipe, revision: '' }] })
  for (const buildDigest of [Y, 'latest', X.toUpperCase(), X + '\n', X.slice(0, -1), '', null]) refused({ invalid: 'build' }, { buildDigest })
  // Also when the host itself lists something that pins no bytes.
  for (const digest of ['latest', X + '0', 'x' + X, 'sha1:' + '1'.repeat(40)]) refused({ invalid: 'build' }, { buildDigest: digest }, { builds: [{ project: 'game', digest }] })
  refused({ invalid: 'build' }, {}, { builds: [{ project: 'site', digest: X }] })
})

test('a recipe without all its limits, or above the limit of the host, is refused', () => {
  for (const name of ['cpuMillis', 'memoryBytes', 'diskBytes', 'pids', 'seconds'] as const) {
    // The build and the grant match. Only this one need is one unit too large.
    refused({ invalid: 'limits' }, {}, { ceiling: { ...needs, [name]: needs[name] - 1 } }, name)
    assert.equal(submit(request, host({ ceiling: { ...needs, [name]: needs[name] + 1 } })).jobs[0].limits[name], needs[name])
    for (const bad of [0, -1, NaN, Infinity, 1.5, null, undefined]) {
      refused({ invalid: 'recipe' }, {}, { recipes: [{ ...recipe, needs: { ...needs, [name]: bad as number } }] })
      refused({ invalid: 'limits' }, {}, { ceiling: { ...needs, [name]: bad as number } })
    }
  }
  refused({ invalid: 'limits' }, {}, { ceiling: null })
  for (const viewport of [{ width: NaN, height: 1080 }, { width: 1920, height: 0 }, { width: Infinity, height: 1080 }]) refused({ invalid: 'recipe' }, {}, { recipes: [{ ...recipe, viewport }] })
})

test('a host that restarted after the grant gets no job for the old start', () => {
  const now = { ...B, boot: '8' }
  refused({ invalid: 'target' }, {}, { target: now })
  // A new grant for the new start is needed, and then the same request can be made again for it.
  refused('denied', { target: now }, { target: now })
  assert.deepEqual(submit({ ...request, target: now }, host({ target: now, grants: [{ ...grant, target: now }] })).jobs[0].target, now)
})

test('a later change of the request or the recipe does not reach the job', () => {
  const asked = structuredClone(request), own = structuredClone(recipe), facts = host({ target: { ...B }, recipes: [own] }), [job] = submit(asked, facts).jobs, before = structuredClone(job)
  Object.assign(asked.inputs as object, { width: 9 })
  asked.target.boot = '9'
  facts.target.boot = '9'
  own.needs.memoryBytes = 9
  assert.deepEqual(job, before)
})

test('a consumer without types cannot change the published operation, so no job leaves its grant', () => {
  const change = (part: object): void => {
    assert.ok(Object.isFrozen(part))
    for (const [name, value] of Object.entries(part)) {
      assert.throws(() => { (part as Record<string, unknown>)[name] = 99 }, TypeError, name)
      if (typeof value === 'object') change(value)
    }
  }
  change(previewCapture)
  // The same without strict mode, where a refused change is silent.
  Reflect.set(previewCapture, 'major', 99)
  Reflect.set(previewCapture, 'operation', 'shell')
  assert.equal(submit(request).jobs[0].major, 1)
  refused({ invalid: 'action' }, { action: 'shell' }, { grants: [grant, { ...grant, action: 'shell' }] })
})

test('values of a wrong kind are ordinary refusals and never an exception', () => {
  const digest = { toString() { throw Error('read') } }
  for (const buildDigest of [[X], digest, Object.create(null), Symbol('x'), 1, true, undefined]) {
    refused({ invalid: 'build' }, { buildDigest }, {}, 'digest')
    // Also when the host lists the same value.
    refused({ invalid: 'build' }, { buildDigest }, { builds: [{ project: 'game', digest: buildDigest as string }] }, 'listed digest')
  }
  for (const asked of [null, undefined, 'x', 1, []]) assert.equal(resolveAction(asked as never, host()), 'denied')
})

test('the declaration is accepted by the shared check, and a real gateway inspection supplies the target', async () => {
  assert.deepEqual(validateOperation(previewCapture), { id: 'preview.capture', major: 1 })
  // The inspection code is the merged one. Its machine is simulated.
  const pin = { kind: 'local', host: 'box-b', instance: 'B' } as const
  const seen = await inspectGateway({ gateway: 'G', project: 'game', need: { operation: previewCapture.operation, major: previewCapture.major } }, {
    directory: () => pin, permits: () => true, now: () => 110, deadlineMs: 1000,
    client: { identify: async () => pin, read: async (_, { project }) => ({ status: 'read', project, binding: { ...pin, boot: '7' }, revision: '1', draining: false, sampleId: 's', observedMs: 100, validUntilMs: 200,
      limits: [{ budget: 'b', revision: '1', ceiling: 1, free: 1 }], options: [{ optionId: 'capture', session: null, operations: [{ id: 'preview.capture', major: 1, evidence: 'enforced', needs: [{ budget: 'b', amount: 1 }] }] }] }) },
  })
  if (typeof seen === 'string' || seen.binding.kind !== 'local') return assert.fail('no machine')
  assert.equal(seen.options[0].fit, 'yes')
  const target = { gateway: seen.gateway, instance: seen.binding.instance, boot: seen.binding.boot! }
  // The offer says that the machine can do it. Only the grant says that this caller may.
  refused('denied', { target }, { target, grants: [] })
  assert.equal(submit({ ...request, target }, host({ target })).jobs.length, 1)
})

test('bounded: only the request with every right part becomes a job', () => {
  // Each part has one right value and wrong ones. The first wrong part in the order of the contract is named.
  const targets = [B, A], actions = ['preview.capture', 'shell'], revisions = ['r3', 'r4'], digests = [X, Y], sizes = [[640, 480], [1921, 480], [640, 1081], [0, 1]], flags = [false, true]
  let count = 0, made = 0
  for (const target of targets) for (const here of targets) for (const granted of [B, A, null]) for (const action of actions) for (const recipeRevision of revisions) for (const buildDigest of digests)
    for (const [width, height] of sizes) for (const extra of flags) for (const stray of flags) for (const small of flags) {
      const { jobs, answer } = submit({ project: 'game', target, action, recipeRevision, buildDigest, inputs: { width, height, ...(extra && { x: 1 }) }, ...(stray && { x: 1 }) },
        host({ target: here, grants: granted ? actions.map(item => ({ ...grant, action: item, target: granted })) : [], ceiling: small ? { ...needs, pids: 1 } : needs }))
      const wrong = [[granted !== target, 'denied'], [stray, 'request'], [here !== target, 'target'], [action !== 'preview.capture', 'action'], [recipeRevision !== 'r3', 'recipe'],
        [buildDigest !== X, 'build'], [extra || width !== 640 || height !== 480, 'inputs'], [small, 'limits']] as const
      const first = wrong.find(([is]) => is)?.[1]
      assert.equal(jobs.length, first ? 0 : 1)
      if (first) assert.deepEqual(answer, first === 'denied' ? 'denied' : { invalid: first })
      count++
      made += jobs.length
    }
  assert.deepEqual([count, made], [3_072, 2])
})
