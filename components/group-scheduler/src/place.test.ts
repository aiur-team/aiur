import assert from 'node:assert/strict'
import test from 'node:test'
import { decide, type Snapshot } from '../../group-tickets/src/decide.ts'
import { chooseProvider } from '../../group-providers/choose.ts'
import { place, type Host, type Task } from './place.ts'

const target = (gateway: string) => ({
  gateway, binding: { host: gateway, instance: 'i', boot: 'boot-1' }, optionId: 'worker',
})
const host = (gateway: string, more: Partial<Host> = {}): Host => ({
  ...target(gateway), sampleId: 's1', budget: gateway, observedMs: 0, validUntilMs: 10,
  priority: 1, slots: 1, capabilities: ['cpu'], ...more,
})
const route = (gateway: string) => ({ ...target(gateway), funded: true, fit: 'yes' as const })
const task = (work: string, more: Partial<Task> = {}): Task => ({
  work, initiative: 'garden', urgency: 1, order: 1, eligible: true, requires: ['cpu'],
  routes: [route('cpu'), route('gpu')], ...more,
})
type Input = Parameters<typeof place>[0]
const snapshot = (tasks: Task[], offers: Host[], more: Partial<Input> = {}): Input => ({
  revision: 'q1', atMs: 5, tasks, offers, rankWork: ([first]) => first, rankHosts: (_, [first]) => first, ...more,
})

test('the offline GPU pin waits while a funded test uses the CPU without a write', () => {
  const render = task('render', { pin: target('gpu'), requires: ['gpu'], urgency: 9 })
  const gpu = host('gpu', { capabilities: ['gpu'], validUntilMs: 5 })
  const facts = snapshot([render, task('test')], [gpu, host('cpu')])
  const before = structuredClone({ tasks: facts.tasks, offers: facts.offers })
  const choice = place(facts)
  assert.ok('gateway' in choice)
  assert.deepEqual([choice.work, choice.gateway, choice.revision], ['test', 'cpu', 'q1'])
  assert.ok(choice.excluded.some(e => e.work === 'render' && e.target?.gateway === 'gpu' && e.reason === 'stale'))
  assert.ok(choice.excluded.some(e => e.work === 'render' && e.target?.gateway === 'cpu' && e.reason === 'pinned elsewhere'))
  assert.deepEqual({ tasks: facts.tasks, offers: facts.offers }, before)
  const online = { ...gpu, validUntilMs: 6 }
  assert.equal(place(snapshot([render], [online, host('cpu')])).work, 'render')
})

test('a duplicate host identity invalidates the preview', () => {
  assert.equal(place(snapshot([task('test')], [host('cpu'), host('cpu')])).hold, 'invalid')
})

test('one worker must have the funding, capability, write permission and current binding together', () => {
  const render = task('render', {
    requires: ['gpu', 'write'],
    routes: [route('X'), { ...route('Y'), funded: false }],
  })
  const x = host('X', { capabilities: ['gpu', 'write'], validUntilMs: 4 })
  const y = host('Y', { capabilities: ['gpu', 'write'] })
  const stopped = place(snapshot([render], [x, y], {
    rankWork: () => assert.fail('no eligible task'), rankHosts: () => assert.fail('no eligible host'),
  }))
  assert.equal(stopped.hold, 'none-eligible')
  assert.deepEqual(stopped.excluded.map(e => [e.target?.gateway, e.reason]), [['X', 'stale'], ['Y', 'not funded']])
  const funded = { ...render, routes: [route('X'), route('Y')] }
  const gpuOnly = host('X', { capabilities: ['gpu'] })
  const writer = host('Y', { capabilities: ['write'] })
  assert.equal(place(snapshot([funded], [gpuOnly, writer])).hold, 'none-eligible')
  const replacement = { ...y, binding: { ...target('Y').binding, boot: 'new' } }
  assert.equal(place(snapshot([funded], [replacement])).hold, 'none-eligible')
  assert.equal(place(snapshot([funded], [y])).work, 'render')
})

test('a paused ticket and insufficient disk both stay visible until their owners independently clear them', () => {
  const project = task('setup', { eligible: false, reason: 'paused', routes: [
    { ...route('cpu'), fit: 'no', reason: '3 GiB free, 4 required' },
  ] })
  const cpu = host('cpu')
  const result = place(snapshot([project, task('review')], [cpu]))
  assert.equal(result.work, 'review')
  assert.deepEqual(result.excluded.filter(e => e.work === 'setup').map(e => [e.reason, e.detail]), [
    ['not eligible', 'paused'], ['does not fit', '3 GiB free, 4 required'],
  ])
  const restored = { ...project, routes: [route('cpu')] }
  assert.deepEqual(place(snapshot([restored], [cpu])).excluded, [{ work: 'setup', reason: 'not eligible', detail: 'paused' }])
  const resumed = { ...restored, eligible: true }
  assert.equal(place(snapshot([resumed], [host('cpu', { observedMs: 6 })])).hold, 'none-eligible')
  assert.equal(place(snapshot([resumed], [cpu])).work, 'setup')
})

test('full builds wait independently while review fits and a portable build can move', () => {
  const a = host('A', { slots: 8 })
  const b = host('B')
  const build = task('build', {
    urgency: 3, routes: [{ ...route('A'), fit: 'no', reason: 'build permit' }, route('B')],
  })
  const review = task('review', { routes: [route('A')] })
  const choice = place(snapshot([review, build], [a, b]))
  assert.ok('gateway' in choice)
  assert.deepEqual([choice.work, choice.gateway], ['build', 'B'])
  const pinned = { ...build, pin: target('A') }
  assert.equal(place(snapshot([pinned, review], [a, b])).work, 'review')
  const full = host('B', { slots: 0 })
  assert.equal(place(snapshot([build], [full])).hold, 'none-eligible')
  const parent = { ...build, parentGrant: 'same-session', routes: [{ ...route('B'), parentGrant: 'same-session' }] }
  const increment = place(snapshot([parent], [full]))
  assert.ok('gateway' in increment)
  assert.deepEqual([increment.work, increment.gateway, increment.debits], ['build', 'B', []])
  assert.equal(place(snapshot([{ ...parent, parentGrant: 'other' }], [full])).hold, 'none-eligible')
})

test('only current reports can dispute a shared capacity observation', () => {
  const fresh = host('B', { budget: 'shared', sampleId: 's2' })
  const work = task('test', { routes: [route('A'), route('B')] })
  for (const window of [{ validUntilMs: 5 }, { observedMs: 6 }]) {
    const stale = host('A', { budget: 'shared', slots: 0, ...window })
    for (const offers of [[stale, fresh], [fresh, stale]]) {
      const result = place(snapshot([work], offers))
      assert.ok('gateway' in result)
      assert.equal(result.gateway, 'B')
      assert.ok(result.excluded.some(e => e.target?.gateway === 'A' && e.reason === 'stale'))
      assert.ok(!result.excluded.some(e => e.reason === 'conflicting limit'))
    }
  }
})

test('aliases cannot multiply capacity or hide conflicting samples, independent budgets stay available', () => {
  const provider = { id: 'provider', sampleId: 'q1', remaining: 1 }
  const a = host('A', { budget: 'shared', limits: [provider, provider] })
  const b = host('B', { budget: 'shared', limits: [provider] })
  const c = host('C')
  const work = task('test', { routes: [route('A'), route('B'), route('C')] })
  const choice = place(snapshot([work], [b, a]))
  assert.ok('gateway' in choice)
  assert.deepEqual([choice.gateway, choice.debits], ['A', ['provider', 'shared']])
  for (const conflict of [
    { slots: 2 }, { sampleId: 's2' }, { limits: [{ ...provider, remaining: 2 }] },
    { limits: [{ ...provider, sampleId: 'q2' }] },
  ]) {
    const result = place(snapshot([work], [a, { ...b, ...conflict }, c]))
    assert.ok('gateway' in result)
    assert.equal(result.gateway, 'C')
    assert.equal(result.excluded.filter(e => e.reason === 'conflicting limit').length, 2)
    assert.equal(place(snapshot([work], [a, { ...b, ...conflict }])).hold, 'none-eligible')
  }
})

test('a fixed host may use a different option on the same binding, but never a different boot', () => {
  const { gateway, binding } = target('cpu')
  const alternative = { ...route('cpu'), optionId: 'second' }
  const offered = { ...host('cpu'), optionId: 'second' }
  const work = task('run', { pin: { gateway, binding }, routes: [alternative] })
  assert.equal(place(snapshot([work], [offered])).work, 'run')
  const replacement = { ...binding, boot: 'new-boot' }
  const preview = place(snapshot([{ ...work, routes: [{ ...alternative, binding: replacement }] }],
    [{ ...offered, binding: replacement }]))
  assert.equal(preview.hold, 'none-eligible')
  assert.equal(preview.excluded[0].reason, 'pinned elsewhere')
})

test('a host preference can never steer a call to an omitted route or ineligible task', () => {
  const blocked = task('unknown', { eligible: null, pin: target('gpu'), urgency: 9 })
  const a = task('a', { order: 2 })
  const b = task('b', { routes: [route('cpu'), { ...route('gpu'), funded: null }] })
  const cpu = host('cpu')
  const gpu = host('gpu')
  const rankers: Partial<Input> = {
    rankWork: tasks => {
      assert.deepEqual(tasks.map(t => t.work), ['b', 'a'])
      assert.deepEqual(tasks[0].routes.map(r => r.gateway), ['cpu'])
      return tasks[0]
    },
    rankHosts: (_, hosts) => {
      assert.deepEqual(hosts.map(h => h.gateway), ['cpu'])
      return hosts[0]
    },
  }
  const facts = snapshot([blocked, a, b], [gpu, cpu], rankers)
  const result = place(facts)
  assert.equal(result.work, 'b')
  assert.deepEqual(place(snapshot([a, blocked, b], [cpu, gpu], rankers)), result)
  assert.equal(place({ ...facts, rankWork: () => blocked }).hold, 'invalid')
  assert.equal(place({ ...facts, rankHosts: () => gpu }).hold, 'invalid')
  assert.equal(place({ ...facts, rankWork: () => 'incomplete-service' }).hold, 'incomplete-service')
})

test('reject duplicate keys, repeated routes, incoherent identities and unsafe numbers before ranking', () => {
  const job = task('work')
  const cpu = host('cpu')
  const facts = snapshot([job], [cpu], { rankWork: () => assert.fail('invalid inputs reached ranking') })
  for (const patch of [
    { tasks: [job, job] }, { tasks: [{ ...job, routes: [route('cpu'), route('cpu')] }] },
    { offers: [cpu, { ...cpu, binding: { ...target('cpu').binding, boot: 'replacement' } }] },
    { offers: [{ ...cpu, slots: -1 }] }, { offers: [{ ...cpu, priority: 3.2 }] },
    { offers: [{ ...cpu, sampleId: '' }] }, { tasks: [{ ...job, order: Number.MAX_SAFE_INTEGER + 1 }] },
    { tasks: [{ ...job, urgency: Number.NaN }] }, { tasks: [{ ...job, reason: { changed: true } }] },
    { tasks: [{ ...job, routes: [{ ...route('cpu'), funded: 'true' }] }] },
    { offers: [{ ...cpu, binding: { host: 'h', instance: 'i', boot: '' } }] },
    { offers: [{ ...cpu, limits: [{ id: 'a', sampleId: 's', remaining: 0.1 }] }] },
    { tasks: [null] }, { offers: [null] }, { atMs: -1 }, { revision: '' },
  ]) assert.equal(place({ ...facts, ...patch } as Input).hold, 'invalid')
})

test('only a complete current release map reaches work ranking after hard constraints', () => {
  const first = task('feature')
  const check = task('test', { order: 8 })
  const excluded = task('large', { requires: ['memory'] })
  const counts = new Map([['feature', 0], ['test', 3], ['large', 5]])
  const facts = snapshot([check, first, excluded], [host('cpu')], {
    rankWork: (tasks, impact) => {
      if (!impact) return tasks[0]
      assert.deepEqual([...impact], [['feature', 0], ['test', 3]])
      return tasks[1]
    },
  })
  assert.equal(place({ ...facts, impact: { revision: 'q1', counts } }).work, 'test')
  assert.equal(place({ ...facts, impact: { revision: 'q0', counts } }).work, 'feature')
  counts.delete('feature')
  assert.equal(place({ ...facts, impact: { revision: 'q1', counts } }).work, 'feature')
  assert.equal(place(facts).work, 'feature')
})

// Ticket and provider decisions are real. Their inputs, queue order and host capacity are simulated.
function ticket(work: string, changes: Partial<Snapshot['evidence']> = {}) {
  const decision = decide({
    ref: work, revision: 'q1', generation: 'g1', scope: 'garden', atMs: 5,
    evidence: {
      complete: true, closed: false, confirmedLaunch: false, attempt: 'none',
      owner: 'free', ready: true, automatic: true, granted: true, competingOffer: false,
      labels: [], steps: [{ id: 'edit', prerequisiteCoverage: 'complete', prerequisites: [] }], children: [], prs: [], proof: null, ...changes,
    },
  })
  return task(work, { eligible: decision.eligible, reason: decision.reason })
}

function funded(gateway: string, funding: 'funded' | 'exhausted' | 'unknown') {
  const choice = chooseProvider({
    host: gateway, operation: 'run', minimum: 'medium',
    candidates: [{
      route: {
        id: 'run', host: gateway, provider: 'studio', transport: 'app', model: 'M', family: 'm',
        account: 'garden', billing: 'subscription', billingRef: 'paid-through',
      },
      granted: true, funding, operations: ['run'], efforts: ['medium'],
    }],
  })
  return { ...route(gateway), funded: choice.status === 'chosen' ? true : funding === 'unknown' ? null : false }
}

test('unknown dependencies, an uncertain launch or triage cannot block a verified independent ticket', () => {
  const cpu = host('cpu')
  const waiting = { ...ticket('change', {
    steps: [{ id: 'edit', prerequisiteCoverage: 'complete', prerequisites: [{ id: 'base', delivered: null }] }],
  }), pin: target('cpu'), urgency: 5 }
  const uncertain = ticket('unknown', { attempt: 'unknown' })
  const triage = ticket('triage', { ready: false })
  const ready = ticket('review')
  const backlog = Array.from({ length: 126 }, (_, i) => ticket('pending-' + i, { complete: false }))
  const tasks = [waiting, uncertain, triage, ready, ...backlog]
  const result = place(snapshot(tasks, [cpu]))
  assert.equal(result.work, 'review')
  assert.equal(result.excluded.filter(e => e.reason === 'eligibility unknown').length, 128)
  assert.ok(result.excluded.some(e => e.work === 'triage' && e.reason === 'not eligible'))
  assert.deepEqual(place(snapshot(tasks.toReversed(), [cpu])), result)
  // A corrected owner snapshot admits the recovered work, with no local graph or label inference.
  const changed = { ...ticket('change'), urgency: 5, pin: target('cpu') }
  assert.equal(place(snapshot([ready, changed], [cpu], { revision: 'q2' })).work, 'change')
})

test('two exhausted routes hold twelve jobs until one owner confirms recovery', () => {
  const offers = [host('A'), host('B')]
  const jobs = Array.from({ length: 12 }, (_, i) => ({
    ...ticket('job-' + i), routes: [funded('A', 'exhausted'), funded('B', 'exhausted')],
  }))
  for (const atMs of [5, 9]) {
    const blocked = place(snapshot(jobs, offers, { atMs }))
    assert.equal(blocked.hold, 'none-eligible')
    assert.equal(blocked.excluded.filter(e => e.reason === 'not funded').length, 24)
  }
  const uncertain = { ...ticket('live', { attempt: 'unknown' }), urgency: 4, routes: [funded('A', 'funded')] }
  const recovered = { ...jobs[0], routes: [funded('A', 'unknown'), funded('B', 'funded')] }
  const result = place(snapshot([uncertain, recovered, ...jobs.slice(1)], offers))
  assert.ok('gateway' in result)
  assert.deepEqual([result.work, result.gateway], ['job-0', 'B'])
  assert.ok(result.excluded.some(e => e.work === 'job-0' && e.reason === 'funding unknown'))
})

test('two queues see one shared validation budget and an independent repair reserve', () => {
  const review = task('PR', { routes: [route('A'), route('B')] })
  const repair = task('repair', { urgency: 3, routes: [route('R')] })
  const queues = (remaining: number) => [host('A'), host('B')].map(h => ({
    ...h, limits: [{ id: 'validations', remaining, sampleId: 'ci1' }],
  }))
  const reserve = host('R', { budget: 'reserve' })
  const spent = 6 * 3
  const noBuild = queues((18 - spent) / 3)
  assert.equal(place(snapshot([review], noBuild)).hold, 'none-eligible')
  const choice = place(snapshot([review, repair], [...noBuild, reserve]))
  assert.ok('gateway' in choice)
  assert.deepEqual([choice.work, choice.debits], ['repair', ['reserve']])
  assert.equal(place(snapshot([review], queues(1))).work, 'PR')
})

test('100-ticket gateway replay keeps six previews stable across input permutations and counts W once', () => {
  const cloud = (gateway: string, slots: number): Host => host(gateway, {
    slots, binding: { service: 'hosted', tenantRef: 'tenant', projectRef: 'garden', connectionRevision: '7' },
  })
  const offers = [
    host('W', { slots: 2, optionId: 'render', capabilities: ['gpu', 'write'] }),
    host('W', { slots: 2, optionId: 'test' }), host('R', { capabilities: ['fixture'] }),
    cloud('A', 2), cloud('B', 1),
  ]
  const routes = offers.map(({ gateway, optionId, binding }) => ({ ...route(gateway), optionId, binding }))
  const pref = new Map([['T03', 'A'], ['T04', 'A'], ['T05', 'A'], ['T06', 'B'], ['T07', 'B']])
  const tasks = Array.from({ length: 100 }, (_, index) => {
    const work = 'T' + String(index + 1).padStart(2, '0')
    const requires = index === 0 ? ['gpu', 'write'] : index === 1 ? ['fixture'] : ['cpu']
    return task(work, { urgency: index < 2 ? 3 : 1, requires, eligible: index < 10, routes })
  })
  // Simulate the caller's provisional charges and policy. The operation never writes a reservation.
  function replay(waiting: Task[], available: Host[]) {
    const chosen: string[] = []
    const preference = (t: Task) => !pref.has(t.work) ? 1 : t.routes.some(r => r.gateway === pref.get(t.work)) ? 0 : 2
    for (;;) {
      const answer = place(snapshot(waiting, available, {
        rankWork: group => group.toSorted((a, b) => preference(a) - preference(b))[0],
        rankHosts: (t, hosts) => hosts.find(h => h.gateway === pref.get(t.work)) ?? hosts[0],
      }))
      if (!('gateway' in answer)) {
        assert.equal(answer.hold, 'none-eligible')
        assert.equal(answer.excluded.filter(e => e.reason === 'not eligible').length, 90)
        assert.equal(waiting.filter(t => t.eligible).length, 4)
        return chosen
      }
      chosen.push([answer.work, answer.gateway, answer.optionId].join('/'))
      assert.deepEqual(answer.debits, [answer.gateway])
      waiting = waiting.filter(t => t.work !== answer.work)
      available = available.map(h => answer.debits.includes(h.budget) ? { ...h, slots: h.slots! - 1 } : h)
    }
  }
  const expected = ['T01/W/render', 'T02/R/worker', 'T03/A/worker', 'T04/A/worker', 'T06/B/worker', 'T08/W/test']
  assert.deepEqual(replay(tasks, offers), expected)
  const reversed = tasks.toReversed().map(t => ({ ...t, routes: t.routes.toReversed() }))
  assert.deepEqual(replay(reversed, offers.toReversed()), expected)
  assert.deepEqual(offers.map(h => h.slots), [2, 2, 1, 2, 1])
})

test('bounded replay requires every positive fact for this option, independent of discovery order', () => {
  const other = host('safe')
  const unpinned = task('review', { routes: [route('safe')] })
  let checked = 0
  for (const eligible of [null, false, true]) {
    for (const funded of [false, true, null]) {
      for (const slots of [0, null, 1]) {
        for (const fit of ['yes', 'no', 'unknown'] as const) {
          for (let mask = 0; mask < 16; mask++) {
            const pin = target(mask & 1 ? 'wrong' : 'gpu')
            const budget = { id: 'pool', sampleId: 'pool1', remaining: mask & 2 ? 0 : 1 }
            const gpu = host('gpu', {
              slots, limits: [budget], capabilities: mask & 4 ? ['write'] : ['write', 'gpu'],
              validUntilMs: mask & 8 ? 5 : 6,
            })
            const render = task('render', {
              eligible, pin, urgency: 4, requires: ['gpu', 'write'], routes: [{ ...route('gpu'), funded, fit }],
            })
            const result = place(snapshot([render, unpinned], [gpu, other]))
            const allowed = !!eligible && !!funded && slots === 1 && fit === 'yes' && mask === 0
            assert.equal(result.work, allowed ? 'render' : 'review')
            assert.deepEqual(result, place(snapshot([unpinned, render], [other, gpu])))
            checked++
          }
        }
      }
    }
  }
  assert.equal(checked, 1296)
})

test('callbacks can choose among eligible options without editing the decision or the supplied facts', () => {
  const original = host('cpu')
  const job = task('inspect')
  const before = structuredClone({ job, original })
  const result = place(snapshot([job], [original], {
    rankWork: ([first]) => {
      first.work = 'blocked'
      return first
    },
    rankHosts: (_, [first]) => {
      first.gateway = 'other'
      first.optionId = 'unfunded'
      return first
    },
  }))
  assert.ok('gateway' in result)
  assert.deepEqual([result.work, result.gateway, result.optionId], ['inspect', 'cpu', 'worker'])
  assert.deepEqual({ job, original }, before)
})

test('invalid callbacks, unknown slots and unknown remaining limits fail closed', () => {
  const facts = snapshot([task('test')], [host('cpu')])
  assert.equal(place({ ...facts, rankWork: null } as unknown as Input).hold, 'invalid')
  assert.equal(place({ ...facts, rankHosts: undefined } as unknown as Input).hold, 'invalid')
  assert.equal(place({ ...facts, offers: [host('cpu', { slots: null })] }).hold, 'none-eligible')
  const limits = [{ id: 'cap', remaining: null, sampleId: 's' }]
  assert.equal(place({ ...facts, offers: [host('cpu', { limits })] }).hold, 'none-eligible')
  assert.deepEqual(place({ ...facts, offers: [] }).excluded, [{ work: 'test', reason: 'no offers' }])
})

test('a fresh hosted connection cannot inherit a prior funded route or a local grant', () => {
  const binding = { service: 'hosted', tenantRef: 'tenant', projectRef: 'garden', connectionRevision: '1' }
  const cloud = { ...host('cloud'), binding }
  const local = target('cloud')
  const job = task('edit', { routes: [{ ...route('cloud'), binding }] })
  assert.equal(place(snapshot([job], [cloud])).work, 'edit')
  for (const patch of [
    { tenantRef: 'foreign' }, { projectRef: 'other' }, { service: 'other' }, { connectionRevision: '2' },
  ]) {
    assert.equal(place(snapshot([job], [{ ...cloud, binding: { ...binding, ...patch } }])).hold, 'none-eligible')
  }
  assert.equal(place(snapshot([{ ...job, pin: local }], [cloud])).hold, 'none-eligible')
  assert.equal(place(snapshot([job], [host('cloud')])).hold, 'none-eligible')
})

test('a preference falls back for a sketch, never for GPU-only rendering or a pinned writer', () => {
  const studio = host('studio', { capabilities: ['cpu', 'gpu'] })
  const desk = host('desk')
  const sketch = task('sketch', { routes: [route('studio'), route('desk')] })
  const render = { ...sketch, work: 'render', requires: ['gpu'] }
  const preference: Partial<Input> = {
    rankHosts: (_, hosts) => hosts.find(h => h.gateway === 'studio') ?? hosts[0],
  }
  function preview(job: Task, preferred: Host) {
    const result = place(snapshot([job], [desk, preferred], preference))
    return 'gateway' in result ? result.gateway : result.hold
  }
  assert.equal(preview(sketch, studio), 'studio')
  for (const unavailable of [{ ...studio, slots: 0 }, { ...studio, validUntilMs: 5 }]) {
    assert.equal(preview(sketch, unavailable), 'desk')
    assert.equal(preview(render, unavailable), 'none-eligible')
    assert.equal(preview({ ...sketch, pin: target('studio') }, unavailable), 'none-eligible')
  }
  assert.equal(preview(render, studio), 'studio')
})

test('the selected task follows the injected service decision within funded urgency only', () => {
  const a = task('A')
  const b = task('B', { initiative: 'bees', order: 2 })
  // Reuse V0's 7:3 examples with the caller supplying the service decision.
  for (const [service, first] of [[60n, 'A'], [100n, 'B']] as const) {
    const facts = snapshot([a, b], [host('cpu')], {
      rankWork: candidates => candidates.length === 1 ? candidates[0] : candidates[service * 3n < 40n * 7n ? 0 : 1],
    })
    assert.equal(place(facts).work, first)
    assert.equal(place({ ...facts, tasks: [{ ...b, routes: [] }, a] }).work, 'A')
    assert.equal(place({ ...facts, tasks: [b, { ...a, urgency: 2 }] }).work, 'A')
  }
})
