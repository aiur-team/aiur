import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectGateway, type Binding, type Enrolled, type GatewayHost, type Limit, type Observation, type Offer } from './client.ts'

const boxA = { kind: 'local', host: 'box-a', instance: '3' } as const
const cloud = { kind: 'hosted', service: 'P', tenantRef: 'X', projectRef: 'Y', connectionRevision: '4' } as const
const start = { id: 'worker.start', major: 1, evidence: 'enforced', needs: [{ budget: 'a/sessions', amount: 1 }] } as const
const build = { id: 'build.run', major: 1, evidence: 'measured', needs: [{ budget: 'a/builds', amount: 1 }] } as const
const limits: Limit[] = [{ budget: 'a/sessions', revision: 's5', ceiling: 2, free: 1 }, { budget: 'a/builds', revision: 'b2', ceiling: 2, free: 0 }]
const option: Offer = { optionId: 'codex', session: 'a/sessions', operations: [start, build] }
const local = (more: Partial<Observation> = {}): Observation => ({ status: 'read', project: 'game', binding: { ...boxA, boot: '8' }, revision: '12', draining: false,
  sampleId: 'q1', observedMs: 100, validUntilMs: 150, limits, options: [option], ...more })
const hosted = (more: Partial<Observation> = {}) => local({ binding: cloud, revision: '4', limits: [], options: [], ...more })

type Answer = Observation | { status: 'gap', project: string, binding: Binding, revision: string, reason: string, observedMs: number } | 'denied'
type Peer = { identity?: unknown, answer?: unknown, onRead?(): void }
/** A simulated directory and transport. Every request to a peer is written down. */
function host(peer: Peer = {}, more: Partial<GatewayHost> = {}) {
  const asked: string[] = []
  const base: GatewayHost = {
    directory: gateway => gateway === 'A' ? boxA : gateway === 'P' ? cloud : undefined,
    permits: () => true, now: () => 110, deadlineMs: 1000,
    client: {
      async identify(gateway) { asked.push('identify ' + gateway); return ('identity' in peer ? peer.identity : gateway === 'A' ? boxA : cloud) as Binding },
      async read(gateway, { project, localOnly }) {
        asked.push(['read', gateway, project, localOnly].join(' '))
        peer.onRead?.()
        return ('answer' in peer ? peer.answer : gateway === 'A' ? local({ project }) : hosted({ project })) as Answer
      },
    },
  }
  return { asked, host: { ...base, ...more } }
}
async function seen(answer: unknown, need?: { operation: string, major: number }, gateway = 'A', more: Partial<GatewayHost> = {}) {
  const result = await inspectGateway({ gateway, project: 'game', need }, host({ answer }, more).host)
  if (typeof result === 'string') assert.fail(result)
  return result
}
const need = (operation: string, major = 1) => ({ operation, major })
const fit = async (answer: unknown, wanted = need('worker.start'), gateway = 'A') => (await seen(answer, wanted, gateway)).options[0]?.fit

test('A with two projects reports one machine ceiling', async () => {
  const { host: box, asked } = host()
  const results = await Promise.all(['game', 'site'].map(project => inspectGateway({ gateway: 'A', project }, box)))
  const [game, site] = results.map(result => typeof result === 'string' ? assert.fail(result) : result)
  // Both routes stay, and both name the same budget of the same boot, so its last slot counts once.
  assert.deepEqual([game.project, site.project, game.limits], ['game', 'site', site.limits])
  assert.deepEqual([...new Set([game, site].flatMap(({ limits }) => limits.map(({ budget }) => budget)))], ['a/sessions', 'a/builds'])
  assert.deepEqual(game, { gateway: 'A', project: 'game', binding: { ...boxA, boot: '8' }, revision: '12', draining: false, gap: null,
    sampleId: 'q1', observedMs: 100, validUntilMs: 150, ageMs: 10, fresh: true, limits, options: [{ ...option, freeSlots: 1, fit: 'unknown' }] })
  assert.deepEqual(asked.toSorted(), ['identify A', 'identify A', 'read A game true', 'read A site true'])
})

test('a session has room while a build waits, and each budget decides only its own operation', async () => {
  assert.deepEqual([await fit(local()), await fit(local(), need('build.run'))], ['yes', 'no'])
  const full = [{ ...limits[0], free: 0 }, { ...limits[1], free: 1 }]
  assert.deepEqual([await fit(local({ limits: full })), await fit(local({ limits: full }), need('build.run'))], ['no', 'yes'])
  // Two units do not fit in one.
  const wide = { ...option, operations: [{ ...start, needs: [{ budget: 'a/sessions', amount: 2 }] }] }
  assert.equal(await fit(local({ options: [wide] })), 'no')
  // Every budget must have room. A known shortage is a no, even beside an unknown one.
  const both = { ...option, operations: [{ ...start, needs: [...start.needs, ...build.needs] }] }
  assert.deepEqual([await fit(local({ options: [both] })), await fit(local({ options: [both], limits: [{ ...limits[0], free: null }, limits[1]] }))], ['no', 'no'])
  assert.equal(await fit(local({ options: [both], limits: [limits[0], { ...limits[1], free: null }] })), 'unknown')
})

test('a hosted session without a compatible capability stays unavailable, and no machine is invented', async () => {
  const review = { optionId: 'review', session: null, workerRef: 'run-7', operations: [{ id: 'diff.read', major: 1, evidence: 'enforced', needs: [] }] } as const
  const result = await seen(hosted({ options: [review] }), need('worker.start'), 'P')
  assert.deepEqual(result.binding, cloud)
  assert.deepEqual(result.options, [{ ...review, freeSlots: null, fit: 'no' }])
  // The same session can do what it does offer.
  assert.equal(await fit(hosted({ options: [review] }), need('diff.read'), 'P'), 'yes')
  assert.equal(await fit(hosted({ options: [review] }), need('diff.read', 2), 'P'), 'no')
  // Ten environments of one connection are ten options of one destination.
  const ten = Array.from({ length: 10 }, (_, i) => ({ ...review, optionId: 'env-' + i }))
  assert.deepEqual([(await seen(hosted({ options: ten }), undefined, 'P')).options.length, (await seen(hosted({ options: ten }), undefined, 'P')).binding], [10, cloud])
})

test('unseen slots admit work only where the service itself admits it', async () => {
  const launch = { optionId: 'launch', session: 'p/jobs', operations: [{ ...start, needs: [{ budget: 'p/jobs', amount: 1 }] }] }
  const unseen = { budget: 'p/jobs', revision: '1', ceiling: null, free: null }
  assert.equal(await fit(hosted({ options: [launch], limits: [unseen] }), need('worker.start'), 'P'), 'unknown')
  const admitted = await seen(hosted({ options: [launch], limits: [{ ...unseen, admits: true }] }), need('worker.start'), 'P')
  assert.deepEqual([admitted.options[0].fit, admitted.options[0].freeSlots], ['yes', null])
  // Zero is known, and a machine always has to show its slots.
  assert.equal(await fit(hosted({ options: [launch], limits: [{ ...unseen, free: 0, admits: true }] }), need('worker.start'), 'P'), 'no')
  assert.equal(await fit(local({ options: [launch], limits: [{ ...unseen, admits: true }] })), 'unknown')
})

test('another identity receives no project operation, whatever name it shows', async () => {
  const wrong: unknown[] = [{ ...boxA, host: 'box-b' }, { ...boxA, instance: '4' }, { ...cloud, label: 'box-a' }, { ...cloud, host: 'box-a', instance: '3' }, null, {}, 'box-a', { kind: 'local' }]
  for (const identity of wrong) {
    const { host: box, asked } = host({ identity })
    assert.equal(await inspectGateway({ gateway: 'A', project: 'game' }, box), 'wrong-target', JSON.stringify(identity))
    assert.deepEqual(asked, ['identify A'])
  }
  for (const [name, value] of [['service', 'Q'], ['tenantRef', 'Z'], ['projectRef', 'Z'], ['connectionRevision', '5']]) {
    const { host: box, asked } = host({ identity: { ...cloud, [name]: value } })
    assert.equal(await inspectGateway({ gateway: 'P', project: 'game' }, box), 'wrong-target', name)
    assert.deepEqual(asked, ['identify P'])
  }
  // An empty pin proves nothing, also when both sides are empty.
  const blank = { ...boxA, host: '' }
  const pinless = host({ identity: blank }, { directory: () => blank })
  assert.equal(await inspectGateway({ gateway: 'A', project: 'game' }, pinless.host), 'wrong-target')
  assert.deepEqual(pinless.asked, ['identify A'])
  // The machine can be replaced between the two calls, so the answer has to name its source as well.
  for (const binding of [{ ...boxA, host: 'box-b', boot: '8' }, { ...boxA, instance: '4', boot: '8' }, cloud, undefined]) {
    const answer = local({ binding: binding as Binding })
    assert.equal(await inspectGateway({ gateway: 'A', project: 'game' }, host({ answer }).host), 'wrong-target')
  }
})

test('unknown, denied and silent are three different answers', async () => {
  const stranger = host()
  assert.equal(await inspectGateway({ gateway: 'C', project: 'game' }, stranger.host), 'unknown-target')
  const refused = host({}, { permits: (gateway, project) => gateway === 'A' && project !== 'game' })
  assert.equal(await inspectGateway({ gateway: 'A', project: 'game' }, refused.host), 'denied')
  assert.deepEqual([stranger.asked, refused.asked], [[], []])
  assert.equal(await inspectGateway({ gateway: 'A', project: 'game' }, host({ answer: 'denied' }).host), 'denied')
  for (const broken of ['identify', 'read'] as const) {
    const { host: box } = host()
    box.client = { ...box.client, [broken]: async () => { throw Error('secret address') } }
    assert.equal(await inspectGateway({ gateway: 'A', project: 'game' }, box), 'unreachable')
  }
})

test('an enrollment that changes while the machine answers gives no observation, although the grant still holds', async () => {
  const other = { ...boxA, instance: 'other' }
  // Another object with the same pins is no change.
  for (const [next, expected] of [[{ ...boxA }, 'object'], [other, 'wrong-target'], [undefined, 'unknown-target']] as const) for (const inPlace of [false, true]) {
    if (inPlace && !next) continue
    for (const during of ['identify', 'read', 'failure'] as const) {
      const entry: Enrolled = { ...boxA }
      let current: Enrolled | undefined = entry
      const change = () => { if (inPlace) Object.assign(entry, next); else current = next }
      const box = host({ onRead() { if (during !== 'identify') change(); if (during === 'failure') throw Error('offline') } }, { directory: () => current })
      const { identify } = box.host.client
      box.host.client.identify = async (gateway, signal) => { if (during === 'identify') change(); return identify(gateway, signal) }
      const result = await inspectGateway({ gateway: 'A', project: 'game', need: need('worker.start') }, box.host)
      assert.equal(typeof result === 'string' ? result : 'object', expected === 'object' && during === 'failure' ? 'unreachable' : expected)
      assert.equal(box.asked.length, during === 'identify' && expected !== 'object' ? 1 : 2)
    }
  }
})

test('access that ended is denied over a connection that is still open', async () => {
  let granted = true
  const { host: box, asked } = host({}, { permits: () => granted })
  assert.equal(typeof await inspectGateway({ gateway: 'A', project: 'game' }, box), 'object')
  granted = false
  assert.equal(await inspectGateway({ gateway: 'A', project: 'game' }, box), 'denied')
  assert.equal(asked.length, 2)
  // It can also end while the machine answers, or while it fails to.
  for (const fails of [false, true]) {
    granted = true
    const late = host({ onRead() { granted = false; if (fails) throw Error('offline') } }, { permits: () => granted })
    assert.equal(await inspectGateway({ gateway: 'A', project: 'game' }, late.host), 'denied')
  }
  // Between the two calls it stops the project read.
  granted = true
  const between = host({}, { permits: () => granted })
  const { identify } = between.host.client
  between.host.client.identify = async (gateway, signal) => { granted = false; return identify(gateway, signal) }
  assert.equal(await inspectGateway({ gateway: 'A', project: 'game' }, between.host), 'denied')
  assert.deepEqual(between.asked, ['identify A'])
})

test('old or missing facts stay dated and never become a slot', async () => {
  for (const [more, ageMs, fresh] of [[{ observedMs: 60, validUntilMs: 111 }, 50, true], [{ observedMs: 60, validUntilMs: 110 }, 50, false], [{ observedMs: 110 }, 0, true],
    [{ observedMs: 111 }, null, false], [{ observedMs: NaN }, null, false], [{ validUntilMs: NaN }, 10, false]] as const) {
    const result = await seen(local(more), need('worker.start')), [codex] = result.options
    assert.deepEqual([result.ageMs, result.fresh, codex.freeSlots, codex.fit, result.limits[0].free, result.limits[0].ceiling], [ageMs, fresh, fresh ? 1 : null, fresh ? 'yes' : 'unknown', fresh ? 1 : null, 2], JSON.stringify(more))
  }
  const odd = await seen(local({ observedMs: NaN, validUntilMs: NaN, limits: [{ ...limits[0], ceiling: NaN }], options: [{ ...option, session: '' }] }))
  assert.deepEqual([odd.observedMs, odd.validUntilMs, odd.limits[0].ceiling, odd.options[0].session], [null, null, null, null])
  // A shortage from an old sample is old as well.
  assert.equal(await fit(local({ validUntilMs: 110 }), need('build.run')), 'unknown')
  // Without a boot nobody knows whether the slots are those of the running machine.
  for (const boot of [null, '', undefined]) {
    const result = await seen(local({ binding: { ...boxA, boot } as Binding }), need('worker.start'))
    assert.deepEqual([result.binding, result.options[0].fit], [{ ...boxA, boot: null }, 'unknown'])
  }
  // A budget that is named but not reported, a broken number, and a tool without evidence.
  for (const answer of [local({ limits: [] }), local({ limits: [{ ...limits[0], free: -1 }] }), local({ limits: [{ ...limits[0], free: 1.5 }] }),
    local({ options: [{ ...option, operations: [{ ...start, evidence: null }] }] }), local({ options: [{ ...option, operations: [{ ...start, evidence: 'said so' as never }] }] })]) assert.equal(await fit(answer), 'unknown')
  assert.equal(await fit(local({ options: [{ ...option, operations: [{ ...start, evidence: 'unavailable' }] }] })), 'no')
  assert.deepEqual([await fit(local({ draining: true })), await fit(local({ draining: undefined as never }))], ['no', 'unknown'])
  assert.equal((await seen(local({ draining: undefined as never }))).draining, null)
})

test('more free slots than the ceiling is a contradiction, and nobody knows which number holds', async () => {
  const unknown = { budget: 'a/sessions', revision: null, ceiling: null, free: null }
  const odd = { ...limits[0], ceiling: 1, free: 2 }
  // One clean reading beside it does not settle it, in either order.
  for (const rows of [[odd], [odd, limits[0]], [limits[0], odd]]) {
    const result = await seen(local({ limits: rows }), need('worker.start'))
    assert.deepEqual([result.limits, result.options[0].freeSlots, result.options[0].fit], [[unknown], null, 'unknown'])
  }
  // The service cannot vouch for it either, and an old sample is no better.
  assert.equal(await fit(local({ binding: cloud, limits: [{ ...odd, admits: true }] }), need('worker.start'), 'P'), 'unknown')
  assert.deepEqual((await seen(local({ limits: [odd], validUntilMs: 110 }))).limits, [unknown])
  // All slots free, or a free number without a known ceiling, is no contradiction.
  for (const ceiling of [1, null]) assert.equal(await fit(local({ limits: [{ ...limits[0], ceiling, free: 1 }] })), 'yes')
})

test('two readings of one budget count once, and a disagreement hides only that budget', async () => {
  const same = await seen(local({ limits: [...limits, { ...limits[0] }] }), need('worker.start'))
  assert.deepEqual([same.limits, same.options[0].fit], [limits, 'yes'])
  for (const other of [{ free: 2 }, { ceiling: 3 }, { revision: 's6' }, { admits: true }]) {
    const result = await seen(local({ limits: [limits[0], { ...limits[1], free: 1 }, { ...limits[0], ...other }, limits[0]] }), need('worker.start'))
    assert.deepEqual([result.limits[0], result.limits.length, result.options[0].freeSlots, result.options[0].fit],
      [{ budget: 'a/sessions', revision: null, ceiling: null, free: null }, 2, null, 'unknown'])
    assert.equal(result.limits[1].free, 1)
  }
})

test('a gap is dated and offers nothing', async () => {
  const gap = { status: 'gap', project: 'game', binding: { ...boxA, boot: '8' }, revision: '12', reason: 'store is locked', observedMs: 90 }
  assert.deepEqual(await seen(gap, need('worker.start')), { gateway: 'A', project: 'game', binding: gap.binding, revision: '12', draining: null, gap: 'store is locked',
    sampleId: null, observedMs: 90, validUntilMs: null, ageMs: 20, fresh: false, limits: [], options: [] })
  const broken = [local({ options: [option, option] }), local({ options: null as never }), local({ options: [{ ...option, optionId: ' ' }] }), local({ options: [{ ...option, operations: [start, start] }] }),
    local({ limits: [{ ...limits[0], budget: '' }] }), local({ options: [{ ...option, operations: [{ ...start, needs: [{ budget: 'a/sessions', amount: 0 }] }] }] }),
    // One slot is free and one use takes two. Each line alone would fit.
    ...[{ needs: [start.needs[0], start.needs[0]] }, { needs: [{ budget: '', amount: 1 }] }, { needs: [{ budget: 'a/sessions', amount: NaN }] }, { id: '' }, { major: -1 }].map(more => local({ options: [{ ...option, operations: [{ ...start, ...more }] }] })),
    local({ sampleId: '' }), local({ revision: '' }), local({ project: 'site' }), { ...gap, reason: '' }, { ...local(), status: 'odd' }]
  for (const answer of broken) {
    const result = await seen(answer, need('worker.start'))
    assert.deepEqual([result.gap, result.options, result.limits, result.fresh], ['The answer could not be read.', [], [], false], JSON.stringify(answer))
  }
  for (const answer of [null, undefined, 7, 'maybe']) assert.equal(await inspectGateway({ gateway: 'A', project: 'game' }, host({ answer }).host), 'wrong-target')
})

test('mutual peers answer from their own observation and ask nobody else', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const calls: string[] = []
  const pins = { A: boxA, B: { ...boxA, host: 'box-b' } }
  type Name = keyof typeof pins
  let stalled = false
  // Each simulated gateway would refresh its fleet view first, unless it is asked for its own observation only.
  const view = (self: Name): GatewayHost => ({
    directory: name => pins[name as Name], permits: () => true, now: () => 110, deadlineMs: 50,
    client: {
      async identify(name) { calls.push(self + '>' + name); return pins[name as Name] },
      async read(name, request) {
        calls.push(self + '>' + name + ' read')
        if (stalled && name === 'B') return new Promise<never>(() => {})
        if (!request.localOnly) await inspectGateway({ gateway: name === 'A' ? 'B' : 'A', project: request.project }, view(name as Name))
        return local({ project: request.project, binding: { ...pins[name as Name], boot: '1' } })
      },
    },
  })
  const answer = await inspectGateway({ gateway: 'B', project: 'game' }, view('A'))
  assert.equal(typeof answer === 'object' && answer.binding.kind === 'local' && answer.binding.host, 'box-b')
  assert.deepEqual(calls, ['A>B', 'A>B read'])
  // B stops answering. The read of A is ready without waiting for B, and B ends at its deadline.
  stalled = true
  const order: string[] = []
  const slow = inspectGateway({ gateway: 'B', project: 'game' }, view('A')).then(result => { order.push('B'); return result })
  await inspectGateway({ gateway: 'A', project: 'game' }, view('A')).then(() => order.push('A'))
  assert.deepEqual(order, ['A'])
  t.mock.timers.tick(49)
  await new Promise(resolve => { setImmediate(resolve) })
  assert.deepEqual(order, ['A'])
  t.mock.timers.tick(1)
  assert.equal(await slow, 'unreachable')
})

test('one deadline covers both calls, and a late identity starts no project read', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { host: box, asked } = host({}, { deadlineMs: 50 })
  const identity = Promise.withResolvers<Enrolled>(), signals: AbortSignal[] = []
  box.client.identify = (_, signal) => { signals.push(signal); return identity.promise }
  const result = inspectGateway({ gateway: 'A', project: 'game' }, box)
  t.mock.timers.tick(50)
  assert.equal(await result, 'unreachable')
  assert.equal(signals[0].aborted, true)
  identity.resolve(boxA)
  await new Promise(resolve => { setImmediate(resolve) })
  assert.deepEqual(asked, [])
  // After an answer in time, the deadline does nothing any more.
  const quick = host({}, { deadlineMs: 50 })
  const { identify } = quick.host.client
  quick.host.client.identify = (gateway, signal) => { signals.push(signal); return identify(gateway, signal) }
  assert.equal(typeof await inspectGateway({ gateway: 'A', project: 'game' }, quick.host), 'object')
  t.mock.timers.tick(50)
  assert.equal(signals[1].aborted, false)
  for (const deadlineMs of [0, -1, NaN, 1.5, Infinity, 2 ** 31]) await assert.rejects(inspectGateway({ gateway: 'A', project: 'game' }, host({}, { deadlineMs }).host), TypeError)
})

test('only named fields leave, and later changes at the source do not reach the caller', async () => {
  const answer = local({ binding: { ...boxA, boot: '8', token: 'secret' } as Binding, options: [{ ...option, token: 'secret' } as Offer], limits: limits.map(limit => ({ ...limit, token: 'secret' })) })
  const result = await seen(answer), before = structuredClone(result)
  assert.equal(JSON.stringify(result).includes('secret'), false)
  Object.assign(answer.limits[0], { free: 9 })
  Object.assign(answer.options[0], { optionId: 'other' })
  Object.assign(answer.binding, { host: 'other' })
  assert.deepEqual(result, before)
})

test('bounded: every combination of facts gives a start only when each fact is there', async () => {
  const yes = [true, false]
  let checked = 0, starts = 0
  for (const kind of ['local', 'hosted'] as const) for (const boot of ['8', null]) for (const evidence of ['enforced', 'unavailable', null] as const) for (const free of [null, 0, 1])
    for (const ageMs of [10, 50, 60]) for (const offered of yes) for (const admits of yes) for (const draining of yes) {
      const binding: Binding = kind === 'local' ? { ...boxA, boot } : cloud
      const result = await seen({ ...local(), binding, draining, observedMs: 110 - ageMs, validUntilMs: 160 - ageMs, limits: [{ budget: 'a/sessions', revision: 's5', ceiling: 1, free, admits }],
        options: [{ ...option, operations: offered ? [{ ...start, evidence }] : [] }] }, need('worker.start'), kind === 'local' ? 'A' : 'P')
      // Counted in another way than the source: list what forbids a start, then what is missing.
      const forbids = [!offered, evidence === 'unavailable' && offered, draining, free === 0 && ageMs < 50 && offered].some(Boolean)
      const missing = [evidence === null, ageMs >= 50, kind === 'local' && boot === null, free === null && !(kind === 'hosted' && admits)].some(Boolean)
      assert.equal(result.options[0].fit, forbids ? 'no' : missing ? 'unknown' : 'yes', JSON.stringify({ kind, boot, evidence, free, ageMs, offered, admits, draining }))
      assert.equal(result.options[0].freeSlots, ageMs < 50 ? free : null)
      checked++
      if (result.options[0].fit === 'yes') starts++
    }
  assert.deepEqual([checked, starts], [864, 8])
})
