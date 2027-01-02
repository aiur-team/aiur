// Two requests can report one squash. The provider and target history are simulated. The saved record is serialized on every use.
// Nothing is sent to GitHub, and nothing is merged.
import assert from 'node:assert/strict'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { brotliDecompressSync } from 'node:zlib'
import type { ReviewRequest } from '../src/enqueue.ts'
import type { LandingRead, Mapping, Submission } from '../src/observe-landing.ts'
import { resumeQueue, type QueueHost, type QueueLine, type QueueRecord, type QueueStore } from '../src/resume.ts'

type Read = LandingRead | undefined
type Members = Submission['members']
const check = { name: 'test', producer: 'ci' }, target = { repo: 'o/r', branch: 'main' }

function ask(key: string, prs: readonly number[], { base = 'M', generation = 1, head = '' } = {}): ReviewRequest {
  const scope = { ...target, base, policyRev: 'P' }
  return { key, provider: 'native', generation, authorized: true, paused: false, authorityRef: 'grant', proofRefs: ['approval', 'checks'],
    mode: 'automatic', method: 'squash', admission: { ...scope, current: true, protected: true, required: [check], writers: ['native'],
      enforced: true, actor: 'operator', principals: [], allowAuthorMerge: false, members: prs.map(pr => {
        const revision = { ...scope, pr, head: head || 'h' + pr }
        return { pr, head: revision.head, author: 'writer', internal: true, draft: false, carried: [],
          review: { ...revision, approved: true, independentHuman: true }, checks: [{ ...revision, ...check, result: 'success' }] }
      }) } }
}

/** One durable record, one provider, and the exact requests that it accepted. `observe` gives each open request its own read. */
function queue(given?: Uint8Array) {
  let saved = given ?? serialize({ operations: new Map() } satisfies QueueRecord)
  const store: QueueStore = { transact(decide) {
    const record = deserialize(saved) as QueueRecord, result = decide(record)
    saved = serialize(record)
    return result
  } }
  const sent: string[] = [], reads: string[] = [], plans = new Map<string, Submission>()
  const live = new Map<string, ReviewRequest>()
  async function observe(read: (key: string) => Read | Promise<Read>, next: ReviewRequest[] = []) {
    for (const request of next) live.set(request.key, request)
    const host: QueueHost = {
      provider: 'native', atomic: true, async lookup() { return undefined },
      async enqueue(intent, allowed) {
        if (!allowed(live.get(intent.key)!)) return { intent, kind: 'refused', complete: true }
        sent.push(intent.key)
        return { intent, kind: 'queued', entry: 'E-' + intent.key, complete: true }
      },
      async landing(plan) { plans.set(plan.key, plan); reads.push(plan.key); return read(plan.key) },
    }
    return resumeQueue(store, host, next)
  }
  async function start(...requests: ReviewRequest[]) {
    await observe(() => undefined, requests)
    await observe(() => undefined)
    reads.length = 0
  }
  return { store, observe, start, sent, reads, plan: (key: string) => plans.get(key)!, record: () => deserialize(saved) as QueueRecord }
}

const history = (commit: string, base = 'M') => ({ ...target, path: [{ parent: base, commit, tree: 'tree-' + commit }], tip: commit })
/** Protected evidence that `plan` delivered `members` as `commit`. */
function row(plan: Submission, commit = 'S', members: Members = plan.members, entries = members.map((_, i) => i ? plan.entry + '-' + i : plan.entry!)): Mapping {
  const route = { kind: 'group', sha: 'group-' + entries.join(), entries } as const
  return { test: { request: plan, members, tree: 'tree-' + commit, route, result: 'success', authorized: true },
    association: { ...target, base: plan.base, commit, members, route } }
}
const landed = (...mappings: Mapping[]): LandingRead => ({ history: history(mappings[0].association.commit), mappings })
function joined(admissions: Submission[], commit = 'S'): LandingRead {
  const members = admissions.flatMap(a => a.members), entries = admissions.map(a => a.entry!)
  return { ...landed(...admissions.map(a => row(a, commit, members, entries))), admissions }
}
function exited(request: Submission, commit = 'X'): LandingRead {
  return { history: history(commit), mappings: [], exit: { request, tip: commit, complete: true, active: [], open: true,
    removedWithoutLanding: true, reason: 'removed' } }
}
const states = (lines: QueueLine[]) => lines.map(({ key, state }) => key + ' ' + state)

test('one squash never credits two independent requests, in any order of separate or combined reads', async () => {
  for (const heads of [{}, { head: 'same' }]) {
    const cases: [string, ((q: ReturnType<typeof queue>) => (key: string) => Read)[]][] = [
      ['one round', [q => key => landed(row(q.plan(key)))]],
      ['8 first', [q => key => key === '8' ? landed(row(q.plan('8'))) : undefined, q => key => key === '40' ? landed(row(q.plan('40'))) : undefined]],
      ['40 first', [q => key => key === '40' ? landed(row(q.plan('40'))) : undefined, q => key => key === '8' ? landed(row(q.plan('8'))) : undefined]],
      ['both rows', [q => () => landed(row(q.plan('8')), row(q.plan('40')))]],
      ['both rows, one reader', [q => key => key === '40' ? landed(row(q.plan('40')), row(q.plan('8'))) : undefined]],
      ['single rows called a group', [q => () => ({ ...landed(row(q.plan('8')), row(q.plan('40'))), admissions: [q.plan('8'), q.plan('40')] })]],
    ]
    for (const [name, rounds] of cases) {
      const q = queue()
      await q.start(ask('8', [8], heads), ask('40', [40], heads))
      for (const round of rounds) await q.observe(round(q))
      const lines = await q.observe(() => undefined)
      assert.deepEqual(states(lines), ['8 contested', '40 contested'], name)
    }
  }
})

test('a receipt that was already reported stays in the record, and a replay of the same evidence changes nothing', async () => {
  const q = queue()
  await q.start(ask('8', [8]), ask('40', [40]))
  const only = (key: string) => (reader: string) => reader === key ? landed(row(q.plan(key))) : undefined
  assert.deepEqual(states(await q.observe(only('8'))), ['8 landed', '40 queued'])
  const receipt = q.record().operations.get('8')!.settlement
  const lines = await q.observe(only('40'))
  const claims = [{ commit: 'S', keys: ['40'], members: [{ pr: 40, head: 'h40' }] }, { commit: 'S', keys: ['8'], members: [{ pr: 8, head: 'h8' }] }]
  assert.deepEqual(lines, [
    { key: '8', members: [{ pr: 8, head: 'h8' }], entry: 'E-8', state: 'contested', contest: { claims, receipt: 'landed' } },
    { key: '40', members: [{ pr: 40, head: 'h40' }], entry: 'E-40', state: 'contested', contest: { claims } },
  ])
  assert.deepEqual(q.record().operations.get('8')!.settlement, receipt)
  const saved = q.record()
  assert.deepEqual(await q.observe(only('40')), lines)
  assert.deepEqual(q.record(), saved)
  // Neither pull request can be sent again. Other work continues.
  const next = await q.observe(() => undefined, [ask('8b', [8]), ask('40b', [40]), ask('5', [5])])
  assert.deepEqual(states(next), ['8 contested', '40 contested', '5 queued', '8b blocked', '40b blocked'])
  assert.deepEqual(q.sent, ['8', '40', '5'])
})

test('a claim for a request outside this record also withholds credit, whichever reader found it', async () => {
  for (const reader of ['8', '7']) {
    const q = queue()
    await q.start(ask('8', [8]), ask('7', [7]))
    const foreign = { ...q.plan('8'), key: '40', entry: 'E-40', members: [{ pr: 40, head: 'h40' }] }
    await q.observe(key => key === reader ? landed(row(foreign)) : undefined)
    assert.deepEqual(states(await q.observe(key => key === '8' ? landed(row(q.plan('8'))) : undefined)), ['8 contested', '7 queued'])
  }
})

test('a real batch credits each proven member once, and its parts agree with it in any order', async () => {
  type Step = (q: ReturnType<typeof queue>) => Read
  const batch: Record<string, Step> = {
    part: q => landed(row(q.plan('pair'), 'S', q.plan('pair').members.slice(0, 1))),
    rest: q => landed(row(q.plan('pair'), 'S', q.plan('pair').members.slice(1))),
    whole: q => landed(row(q.plan('pair'))),
  }
  for (const [order, state] of [['part whole', 'landed'], ['whole part', 'landed'], ['part', 'partial'], ['part part', 'partial'],
    ['part rest', 'contested'], ['rest part', 'contested'], ['part rest whole', 'landed'], ['rest whole part', 'landed']]) {
    const q = queue()
    await q.start(ask('pair', [1, 2]))
    let lines: QueueLine[] = []
    for (const step of order.split(' ')) lines = await q.observe(() => batch[step](q))
    assert.deepEqual(states(lines), ['pair ' + state], order)
  }
  // Separate admissions of one native group. A single report for a member is part of that group.
  const group: Record<string, (q: ReturnType<typeof queue>) => (key: string) => Read> = {
    one: q => key => key === 'one' ? landed(row(q.plan('one'))) : undefined,
    two: q => key => key === 'two' ? landed(row(q.plan('two'))) : undefined,
    both: q => () => joined([q.plan('one'), q.plan('two')]),
    rival: q => key => key === 'rival' ? landed(row(q.plan('rival'))) : undefined,
  }
  for (const [order, state] of [['both', 'landed'], ['one both', 'landed'], ['one two', 'contested'], ['one two both', 'landed'],
    ['two both one', 'landed'], ['both rival', 'contested'], ['rival both', 'contested'], ['one rival both', 'contested']]) {
    const q = queue()
    await q.start(ask('one', [1]), ask('two', [2]), ask('rival', [3]))
    let lines: QueueLine[] = []
    for (const step of order.split(' ')) lines = await q.observe(group[step](q))
    assert.deepEqual(states(lines), ['one ' + state, 'two ' + state, 'rival ' + (order.includes('rival') ? 'contested' : 'queued')], order)
  }
})

test('a second commit for one admission is contested together with its group, in both orders', async () => {
  for (const order of [['group', 'again'], ['again', 'group']]) {
    const q = queue()
    await q.start(ask('one', [1]), ask('two', [2]))
    let lines: QueueLine[] = []
    for (const step of order) lines = await q.observe(key => step === 'group' ? joined([q.plan('one'), q.plan('two')])
      : key === 'two' ? landed(row(q.plan('two'), 'T')) : undefined)
    // A finished landing is not read again. Another request can still deliver the contradiction.
    if (order[0] === 'group') {
      assert.deepEqual(states(lines), ['one landed', 'two landed'])
      const late = ask('late', [3])
      await q.observe(() => undefined, [late])
      lines = await q.observe(() => landed(row(q.plan('two'), 'T')))
    }
    assert.deepEqual(states(lines).slice(0, 2), ['one contested', 'two contested'], order.join())
  }
})

test('a landing for an admission that already left is contested, while a later admission and unrelated work continue', async () => {
  for (const landsBefore of [true, false]) {
    const q = queue(), next = { base: 'X', generation: 2 }
    await q.start(ask('old', [1]), ask('by', [5]))
    await q.observe(key => exited(q.plan(key)))
    const again = ask('again', [1], next)
    if (landsBefore) {
      await q.observe(() => undefined, [again])
      await q.observe(() => undefined)
      const lines = await q.observe(key => key === 'again' ? { history: history('Y', 'X'), mappings: [row(q.plan('again'), 'Y')] } : undefined)
      assert.deepEqual(states(lines), ['old left', 'by left', 'again landed'])
    }
    // Another request on the old base reads that the first admission landed after all.
    await q.observe(() => undefined, [ask('reader', [6], landsBefore ? { generation: 2 } : {})])
    const lines = await q.observe(key => key === 'reader' ? landed(row(q.plan('old'))) : undefined)
    const [old] = lines
    assert.deepEqual([old.state, old.commit, old.followUp], ['contested', undefined, undefined])
    assert.deepEqual(old.contest, { receipt: 'left', claims: [{ commit: 'S', keys: ['old'], members: [{ pr: 1, head: 'h1' }] }],
      exit: { key: JSON.stringify(['o/r', 'main', 'native', 1, 'old', 'E-old']), reason: 'removed' } })
    assert.deepEqual(states(lines).slice(1), ['by left', ...(landsBefore ? ['again landed'] : []), 'reader queued'])
    await q.observe(key => key === 'reader' ? exited(q.plan('reader')) : undefined)
    const after = await q.observe(() => undefined, [ask('third', [1], next), ask('other', [7], next)])
    assert.deepEqual(states(after).slice(-2), ['other queued', 'third blocked'])
  }
})

test('two admissions of the same pull request cannot both use one squash', async () => {
  const q = queue()
  await q.start(ask('old', [1]))
  await q.observe(key => exited(q.plan(key)))
  await q.observe(() => undefined, [ask('again', [1])])
  const lines = await q.observe(() => landed(row(q.plan('old')), row(q.plan('again'))))
  assert.deepEqual(states(lines), ['old contested', 'again contested'])
})

test('finished history is never read from the host again, and one saved before claims existed still conflicts', async () => {
  const q = queue()
  await q.start(...Array.from({ length: 20 }, (_, i) => ask('cold' + i, [100 + i])))
  await q.observe(key => landed(row(q.plan(key), 'S-' + key)))
  q.reads.length = 0
  await q.observe(() => undefined, [ask('new', [1])])
  const lines = await q.observe(() => landed(row(q.plan('new'), 'S-cold3')))
  assert.deepEqual(q.reads, ['new'])
  assert.deepEqual(states(lines).filter(line => !line.endsWith('landed')), ['cold3 contested', 'new contested'])

  const { operations } = q.record()
  const old: QueueRecord = { operations: new Map([...operations].map(([key, { claims: _, ...rest }]) => [key, rest])) }
  const cold = { ...old.operations.get('cold4')! }
  const shared = { ...cold, settlement: { ...cold.settlement!, commit: 'S-cold3' } } as typeof cold
  old.operations.set('cold4', shared)
  old.operations.delete('new')
  const store: QueueStore = { transact: decide => decide(old) }
  const quiet: QueueHost = { provider: 'native', atomic: true, enqueue: async () => undefined, lookup: async () => undefined, landing: async () => undefined }
  // Two old receipts on one commit may be a batch. Nothing recorded says otherwise.
  assert.ok((await resumeQueue(store, quiet, [])).every(({ state }) => state === 'landed'))
  old.operations.set('new', { ...operations.get('new')!, claims: undefined })
  const upgraded = await resumeQueue(store, { ...quiet, landing: async () => landed(row(q.plan('new'), 'S-cold3')) }, [])
  assert.deepEqual(states(upgraded).filter(line => !line.endsWith('landed')), ['cold3 contested', 'cold4 contested', 'new contested'])
})

/** The record as an older version left it: receipts, but neither claims nor the members that a commit names. */
function older(q: ReturnType<typeof queue>) {
  q.store.transact(({ operations }) => { for (const row of operations.values()) { delete row.claims; delete row.associated } })
}

test('two receipts from before claims were kept are contested once independent rows for their commit are reported, as in a fresh record', async () => {
  type Plan = (key: string) => Submission
  const single = (...keys: string[]) => (plan: Plan) => landed(...keys.map(key => row(plan(key))))
  const rounds: [string, ((plan: Plan) => Read)[]][] = [
    ['together', [single('8', '9')]], ['together, other order', [single('9', '8')]], ['8 first', [single('8'), single('9')]], ['9 first', [single('9'), single('8')]],
    ['repeated', [single('8', '9'), single('8', '9')]], ['one of them twice', [single('8'), single('8'), single('9')]],
  ]
  for (const old of [true, false]) for (const [name, reads] of rounds) {
    const q = queue(), label = name + (old ? ', old' : ', fresh')
    await q.start(ask('8', [8]), ask('9', [9]), ask('40', [40]))
    if (old) {
      await q.observe(key => key === '40' ? undefined : joined([q.plan('8'), q.plan('9')]))
      older(q)
    }
    for (const [i, read] of reads.entries()) {
      const lines = await q.observe(key => key === '40' ? read(q.plan) : undefined)
      // One independent row can still be a part of the old batch. The second one cannot.
      if (old && i < reads.length - 1 && name !== 'repeated') assert.deepEqual(states(lines), ['8 landed', '9 landed', '40 queued'], label)
      else if (old || i === reads.length - 1) assert.deepEqual(states(lines), ['8 contested', '9 contested', '40 queued'], label)
    }
    const saved = q.record(), lines = await q.observe(() => undefined, [ask('8b', [8]), ask('9b', [9]), ask('50', [50])])
    assert.deepEqual(states(lines), ['8 contested', '9 contested', '40 queued', '50 queued', '8b blocked', '9b blocked'], label)
    assert.ok(lines.every(({ commit }) => !commit), label)
    // The same report after another restart adds nothing, and nothing is sent twice.
    await q.observe(key => key === '40' ? reads[0](q.plan) : undefined, [ask('8c', [8]), ask('9c', [9])])
    for (const key of ['8', '9']) assert.deepEqual(q.record().operations.get(key), saved.operations.get(key), label)
    assert.deepEqual(q.sent, ['8', '9', '40', '50'], label)
  }
})

test('old receipts for one commit stand until a report disagrees, and a report of the whole batch agrees with them', async () => {
  type Step = (q: ReturnType<typeof queue>) => Read
  const nothing: Step = () => undefined, batch: Step = q => joined([q.plan('8'), q.plan('9')]), one: Step = q => landed(row(q.plan('8')))
  // A request that this record does not have landed as another commit. That says nothing about the commit of the old receipts.
  const foreign: Step = q => landed(row({ ...q.plan('8'), key: '7', entry: 'E-7', members: [{ pr: 7, head: 'h7' }] }, 'U'))
  const stranger: Step = q => landed(row({ ...q.plan('8'), key: '7', entry: 'E-7', members: [{ pr: 7, head: 'h7' }] }))
  const cases: [string, Step[], string][] = [
    ['receipts alone', [nothing, nothing], 'landed'], ['the batch', [batch], 'landed'], ['the batch twice', [batch, batch], 'landed'],
    ['another commit', [foreign, foreign], 'landed'], ['one row, then the batch', [one, batch], 'landed'], ['the batch, then one row', [batch, one], 'landed'],
    ['one row', [one, one, foreign], 'landed'], ['a batch without 9', [q => joined([q.plan('8'), { ...q.plan('8'), key: '7', entry: 'E-7', members: [{ pr: 7, head: 'h7' }] }])], 'contested'], ['a request outside this record', [stranger], 'contested'],
  ]
  for (const [name, steps, state] of cases) {
    const q = queue()
    await q.start(ask('8', [8]), ask('9', [9]), ask('40', [40]))
    await q.observe(key => key === '40' ? undefined : joined([q.plan('8'), q.plan('9')]))
    older(q)
    for (const step of steps) await q.observe(key => key === '40' ? step(q) : undefined)
    const lines = await q.observe(() => undefined, [ask('50', [50])])
    assert.deepEqual(states(lines), ['8 ' + state, '9 ' + state, '40 queued', '50 queued'], name)
    // Only a report is saved as one.
    if (state === 'landed') for (const key of ['8', '9']) assert.equal('claims' in q.record().operations.get(key)!, steps.includes(batch) || (key === '8' && steps.includes(one)), name + key)
  }
  // The same foreign report reaches the row of an old partial receipt. It does not turn that receipt into a report.
  const q = queue()
  await q.start(ask('8', [8]), ask('40', [40, 41]))
  await q.observe(key => landed(key === '8' ? row(q.plan('8')) : row(q.plan('40'), 'V', q.plan('40').members.slice(0, 1))))
  older(q)
  q.store.transact(({ operations }) => {
    const receipt = operations.get('8')!.settlement!
    assert.ok('commit' in receipt)
    operations.get('8')!.settlement = { ...receipt, commit: 'V' }
  })
  for (let i = 0; i < 2; i++) assert.deepEqual(states(await q.observe(() => foreign(q))), ['8 landed', '40 partial'])
  const part = () => landed(row(q.plan('40'), 'V', q.plan('40').members.slice(0, 1)))
  assert.deepEqual(states(await q.observe(() => landed(row(q.plan('8'), 'V')))), ['8 landed', '40 partial'])
  assert.deepEqual(states(await q.observe(part)), ['8 contested', '40 contested'])
})

test('two of three old receipts reported on their own leave no credit for the third, in any order', async () => {
  for (const order of orders(['8', '9', 'nothing'])) for (const reopened of [false, true]) {
    const q = queue()
    await q.start(ask('8', [8]), ask('9', [9]), ask('10', [10]), ask('40', [40]))
    await q.observe(key => key === '40' ? undefined : joined([q.plan('8'), q.plan('9'), q.plan('10')]))
    older(q)
    const seen = new Set<string>()
    let lines: QueueLine[] = []
    for (const step of order) {
      lines = await q.observe(key => key === '40' && step !== 'nothing' ? landed(row(q.plan(step))) : undefined)
      if (step !== 'nothing') seen.add(step)
      const state = seen.size === 2 ? 'contested' : 'landed'
      assert.deepEqual(states(lines), ['8 ' + state, '9 ' + state, '10 ' + state, '40 queued'], order.join())
      if (reopened) await q.observe(() => undefined)
    }
    // Nobody reported 10. It waits because its commit is in doubt, and its receipt does not become a report.
    assert.deepEqual([...q.record().operations].filter(([, { claims }]) => claims).map(([key]) => key), ['8', '9'])
    // The whole batch settles it for all three.
    assert.deepEqual(states(await q.observe(key => key === '40' ? joined([q.plan('8'), q.plan('9'), q.plan('10')]) : undefined)), ['8 landed', '9 landed', '10 landed', '40 queued'])
  }
  // A reported batch that leaves one out disagrees with the old receipt of that one.
  const q = queue()
  await q.start(ask('8', [8]), ask('9', [9]), ask('10', [10]), ask('40', [40]))
  await q.observe(key => key === '40' ? undefined : joined([q.plan('8'), q.plan('9'), q.plan('10')]))
  older(q)
  assert.deepEqual(states(await q.observe(key => key === '40' ? joined([q.plan('8'), q.plan('10')]) : undefined)), ['8 contested', '9 contested', '10 contested', '40 queued'])
})

test('a report of more than an old partial or uncertain result contests the other old receipts, also in a journal that already has it', async () => {
  for (const kind of ['partial', 'uncertain']) for (const before of ['nothing', 'the same again', '8 alone', 'saved by an older version']) {
    const q = queue(), label = kind + ', ' + before
    await q.start(ask('8', [8]), ask('9', [9]), ask('P', [40, 41]), ask('70', [70]))
    const plan = q.plan('P'), part = row(plan, 'S', plan.members.slice(0, 1))
    if (kind === 'uncertain') part.test.result = 'cancelled'
    // Older versions credited each receipt without comparing it with the others.
    const alone = queue()
    await alone.start(ask('P', [40, 41]))
    await alone.observe(() => landed(part))
    await q.observe(key => key === '8' || key === '9' ? joined([q.plan('8'), q.plan('9')]) : undefined)
    q.store.transact(({ operations }) => { operations.get('P')!.settlement = alone.record().operations.get('P')!.settlement })
    older(q)
    const P = kind === 'partial' ? 'P partial' : 'P queued', report = (...mappings: Mapping[]) => q.observe(key => key === '70' ? landed(...mappings) : undefined)
    assert.deepEqual(states(await q.observe(() => undefined)), ['8 landed', '9 landed', P, '70 queued'], label)
    if (before === 'the same again') for (let i = 0; i < 2; i++) assert.deepEqual(states(await report(part)), ['8 landed', '9 landed', P, '70 queued'], label)
    if (before === '8 alone') assert.deepEqual(states(await report(row(q.plan('8')))), ['8 landed', '9 landed', P, '70 queued'], label)
    // That version saved what the receipt implies beside the report.
    if (before === 'saved by an older version') q.store.transact(({ operations }) => {
      const claim = (members: Members) => ({ commit: 'S', keys: ['P'], members })
      operations.get('P')!.claims = [...kind === 'partial' ? [claim(plan.members.slice(0, 1))] : [], claim(plan.members)]
    })
    else await report(row(plan))
    const lines = await q.observe(() => undefined, [ask('8b', [8]), ask('50', [50])])
    assert.deepEqual(states(lines), ['8 contested', '9 contested', 'P contested', '70 queued', '50 queued', '8b blocked'], label)
    assert.deepEqual(q.sent, ['8', '9', 'P', '70', '50'], label)
  }
})

/**
 * Saved records, written by the real sources: first by the parent of #10450, which kept no claims, then by v1 at f9ffa457.
 * 8 and 9 landed as S, and P has a partial receipt for S, with 40 of 40 and 41. Packed, and read as the same bytes.
 */
const journals = {
  /** Only the receipts. */
  receipts: 'G0MTABwHdmsO1ntZMTF4DUotslf2HyLUqfXDEtihvb0EX0YZ5iDJAZSbw6GEaPV/+/9/707H64tG+DeW8f+7MbYN2uu+1gAJwwVcFCiEUySoUUyJ+C8OtwxErD16xjFnLr+GS0dd+J4jB60NuMQ58SJ8Npg4Dj6FSWo2obQWU+LN8ZuL1mbB5qGJ4I6snNXkM8BIZj4Fjbxg9iCC6gZoZLxo+DfRbLKozbp0ranUAwenrdSR7mBKKLqhQm4oUh78aoXaoi2BVZolEo1KPGGxCmvmM3BQXDdEx4eZvTklGj0fD8aofPEXkIXhT7O52d5rJlatMXdTXCMBpo81zWrBQxD40BS/tantd9NO603BIAaij3T6meUTWkJ0L5GqXhSBHyMYSayCjb2pWhe9WAUFrE6DvUu54sc2+WEuvGMtnuT88aGjdTii/l6EsY/CuND3gzF5z/H1w66YsIOV70F9kdvweq1mDPaYHA5nHHT8g0kZCoZVJRtmj7aWyqDS7PqmwwjvBZz9xhdErVmLETF3AxFze1ANWBujMyycLdPPaoXl5OvepW44pz6bFU/OLdSpxzmITe9Tksq3Oo3SqoZrNGKq+0PoTztoAlF1uYFAjS1e9KJuLgXm0E9f8FJNvf9Rpq/VfGBRVi4wi/G9DbEfXJM8gbb4340aln8nNSzPmqJ1+PyTn4galqfQl1ajrx9LDcuzrHSuKezPxZpOtPaPsnt6uOh3D7ZD7BF45/0UyXDROx0ZLmLtCPEU+kbRoCJfpDVq2fspD4SMIjK8FewtiOcuvS1yA8q2tdUT5AAL+vaDWIMXFeaGlXdAbfis9t3i8md1lesn8Le66St5AA==',
  /** P read that a request outside the record landed as U. v1 showed 8, 9 and P as contested. */
  other: 'G74TACyPN6YaBsrQGnzVfNBDwWRqaqFVi+yV/YeA5rZ96diFgugzzOZoFdNvkbcvr5kE9ADqXBv8GDV+yo8LeS7kMwcHCmwLRT3j+C7o/3/vTr5EI2xjGY89bNAcb93fGpSF4QIuChQ+tkTSUU460V91cCFk4icvduZGg3NRCz+6EIfVD8vpnISAPhtsHEcmNqmlIa6zmLItl99yf2uSbEGGEfqRzY+ZIE3JoglaXvWoCEHoRhnKhKD5d+Fxe80eW2a2ROrJBd1X1wtxid5BxQBCKIBAqmCuQWigvzfWVZhlh4YqmaEGq3qmUwjcAKJOmObs3Tu+2CmvWFf5MixgAcYwzd1i+2g5lLPF83KnayTK6ljPY6YtzUdN06c2Dbi7b1YtRQZTIFK/3s02JLQO3+YA1RBEEKEpmBzKgk23VK2bvLggBSxOeO/mXBnaNvnR3PiKtcywzp8hdG4dUuIfAhqHKRpXq6lYr3tOb7WciklcUOUHQRf1RwNeqzkTm5GHZI6Dth/PFCIxXJRsgnM6OSeNKnDmP4UxvhZwdotfELXmKo6YcoelWEAZqwFrg57DxtmK/aQUNhLNyQjOOfNdiesa6lz1s4HVPmtSDVInsEoVGSPKVKMhoGkHTSBXKoclFDN4qRvU3ByYl6++MEA19f6jzPBqeceiYRxgX+dbGyY9uCWUMCnxvxtpkryTNEk0Jrl1yP/uJyJNEiXypZnq8mMxSTQsVTGUdH8uXRML0f5RbFOxLeqe32fUI/A5ZAKZzHmjuKHu+d2hHqGvFLWK+CK7plzsNbkjpBMEWQr25owP5IlFrkA1vbseIAfYqt79IBs8qDBXrAYHynVDVpFrXMOsgd1STAIPP5pCQy6+qMPqd5kHrEuKs+NFYTK73EiSRSPy1o0FYdYRjStlHmU=',
  /** P first read its own part again. v1 dropped that as known and then saved the same as for `other`. */
  both: 'GwwUAKyLNyaTDHlhGpy74hLvQ6Gf6XlEcS2yV/YfAnIb/LJbNyxGvhhdYES1yNuX10wCeoBs23bp0yMr3dTFahNDNHNwoKDm2ID3ANRqK0VgYv7/+3mm/y9ER7jGMowOC8q4760Lh8MC3mig8HElMlUdhoMD+KZRSGo7KSCkaScvpnGhxoHIgx+dif3yiwUUJy6QzwITx1EeQ2qqhYseUzTj+E03tmKJzUkrQv5l8V0XpCSZzIOeZ91jQhC6XloyLuj+Xbhfn/p9Q+sLpJ6c0W15ORNn+w1SdCCEHAikDFbWCDU09sJqErNoS0sl0lJgZesqhcB1IOm4Kc3eveHz7d9jViVfigM0wCj2mavYPlq0LH3+ON+oHPEydazmritL8UnTGEeqobzbepmRYlAFwvbLLT8UhObhmwBQdUEEHkqCwZaVsOGMzHWVFxOi6C1OaO9qrhR9G/xkrnxjLdKq+FOE3l+HHeLvAhm7SRln/ztmtfpwev/DzpjAGWW+E+qifFHgNZuTsLvUIV7jPe0/WilYYZhI2QD7uBqnnUqwjW+FUb4LODqjr17kmik1ouIOKTHH31Tdw9zoXMPKZsl+ViksJNIzXXDO5d//4oxQ5+KfNU3t05KqKHU0banCY9Qh1TAESHtPCexXlUMKqmvwQhequTowKz99oYBq6P1Hme7l4saiYGJinqerDVU9uCX+wmSJ/91IY+WdpLEiMtlnh5SffiLSWOEjX5oJLj8WY0XEUhCNT+3nUjOmYKw/io2nGbqn9gY99nhz5YGMY7/RBt1Te4Ieez0oihXxRdaMv1ib50ZIIgh8KVgbincEsWAAFfXmfEDeg1nw2gfZeg9qbwZWhQP+qoJVMOIqmjp2U/EAhhZleMCFJm7XZBAjbrfydMQxes9VzxvRa1L75bd9lNUkpji77LwYajdn+WH/rH3pQfcbAqoUQf4G',
  /** 8 and 9 have receipts for S, and then 10 was reported alone there. */
  single: 'G/AQgBwHuWnl4j0KOnPXIntl/yHCNUsiTNHSjy+52wfAvC3SXgEDtoWinnF8F3TimjeLEh15oX/2MiwoMnE0HBbwRgOFSpFBqcrC0AGydohaOXmfv4AQiJUnlD0w9QwbKXXiISUmvQMW0fmwADpT7ByWXhyb0IhH3JqP/9EVM/q7PgmaxNAADKSvWu7F0DiGXxysOm517Rwpa2dwscDS98JqsWmthkyrq9IRRcterIRWloChiNQRkUAx7INRp+R3W+yb0svvDSY+r4WKb9kXo0hYEWFjpXndu8Q7o+DX1qpcgQejooDjTBvtoa6Xrc5al3R92FkPK1i1zLUxPizhb2wq+dhy0HtUIMCT0Hu8fEmCyUzChxEoaoHoNho/t5fF6n1UdQ5HoAGivRrVj4zkCVxX94c49Gk1n69zB067s8Ga1N4CCFsphOPDXFtb71bvsJxqcSmqegk8EbiDWo1nDnWLDDbmu61rr09JQyhoytXFmT2oxoJCnPbBXaDPAfZ/ZKsddUYXH3De6uIlBiO6jXXRPL/QIeF+0gZTiYdSxJjNupduI4jr6rTuZo39sb6HJRS0ORlmU431aTLNteFrU97e5HXI4erC1LJwnhucHJkUx89egDL1vP8m09rrvqhIqefYzfyZBuwFu0QQJvb+u5GmS7+TNF3abNLZYKd/+4lI06UNyEtLM14+ljRd2sxixNlCr1U3cOx20zXZP4phrbrVhj7tXhvt1DsI9k2k16S2XpdrXq26UbwjA59fY2NhTXqHUTB3bYlExK7RhaNqoG6Y2vkL9f8OTzmSpwQD',
}
const reopen = (name: keyof typeof journals) => queue(brotliDecompressSync(Buffer.from(journals[name], 'base64')))

test('a journal that an older version held stays held when it is opened again, until the whole group is reported', async () => {
  const held = ['8 contested', '9 contested', 'P contested'], free = ['8 landed', '9 landed', 'P partial'], retries = () => [ask('8b', [8]), ask('9b', [9]), ask('50', [50])]
  for (const name of ['other', 'both'] as const) for (const then of ['nothing', 'U again', 'its part', '8 and 9 as a batch', 'the batch with P']) {
    const q = reopen(name), before = q.record(), label = name + ', ' + then
    assert.deepEqual(states(await q.observe(() => undefined)), held, label)
    assert.deepEqual(q.record(), before, label)
    const plan = q.plan('P'), { 8: eight, 9: nine } = Object.fromEntries(['8', '9'].map(key => {
      const { observation } = before.operations.get(key)!
      assert.ok(observation.kind === 'queued')
      return [key, { ...plan, key, entry: observation.entry, members: observation.intent.members }]
    }))
    const reads: Record<string, Read> = { 'U again': landed(row({ ...plan, key: '7', entry: 'E-7', members: [{ pr: 7, head: 'h7' }] }, 'U')),
      'its part': landed(row(plan, 'S', plan.members.slice(0, 1))), '8 and 9 as a batch': joined([eight, nine]), 'the batch with P': joined([eight, nine, plan]) }
    // A group has one pull request for each request, so none can include P. Its owner has to resolve this one.
    const lines = await q.observe(key => key === 'P' ? reads[then] : undefined, retries())
    assert.deepEqual(states(lines), [...held, '50 queued', '8b blocked', '9b blocked'], label)
    assert.ok(lines.every(({ commit }) => !commit), label)
    assert.deepEqual(q.sent, ['50'], label)
  }
  // The whole group settles it where there can be one. Until then only other work goes on.
  const q = reopen('single')
  assert.deepEqual(states(await q.observe(() => undefined, retries())), ['8 contested', '9 contested', '10 contested', '50 queued', '8b blocked', '9b blocked'])
  const ten = q.plan('10'), parts = ['8', '9'].map(key => ({ ...ten, key, entry: 'E-' + key, members: [{ pr: +key, head: 'h' + key }] }))
  assert.deepEqual(states(await q.observe(key => key === '10' ? joined([...parts, ten]) : undefined)), ['8 landed', '9 landed', '10 landed', '50 queued'])

  // This version can write the same record as `both`, after the same reports. Nothing in it says who saved it, so both are held.
  const again = reopen('receipts')
  assert.deepEqual(states(await again.observe(() => undefined)), free)
  const plan = again.plan('P'), part = landed(row(plan, 'S', plan.members.slice(0, 1))), other = landed(row({ ...plan, key: '7', entry: 'E-7', members: [{ pr: 7, head: 'h7' }] }, 'U'))
  for (let i = 0; i < 3; i++) assert.deepEqual(states(await again.observe(() => part)), free)
  assert.deepEqual(states(await again.observe(() => other)), held)
  assert.deepEqual(again.record(), reopen('both').record())
  // The report about U alone is harmless. The record then has no claim for S.
  const alone = reopen('receipts')
  await alone.observe(() => undefined)
  for (let i = 0; i < 3; i++) assert.deepEqual(states(await alone.observe(() => other)), free)
  assert.deepEqual(alone.record().operations.get('P')!.claims?.map(({ commit }) => commit), ['U'])
  // Both reports are held, whichever came first.
  assert.deepEqual(states(await alone.observe(() => part)), held)
})

test('an old receipt still counts beside reports for another commit, another request or fewer members', async () => {
  const reader = async (prs: number[], old: (q: ReturnType<typeof queue>) => Read) => {
    const q = queue()
    await q.start(ask('8', prs), ask('40', [40]))
    await q.observe(key => key === '8' ? old(q) : undefined)
    older(q)
    return { q, report: (...mappings: Mapping[]) => q.observe(key => key === '40' ? landed(...mappings) : undefined) }
  }
  // The same request was delivered twice, or not at all.
  const twice = await reader([8], q => landed(row(q.plan('8'))))
  assert.deepEqual(states(await twice.report(row(twice.q.plan('8'), 'T'))), ['8 contested', '40 queued'])
  // A request outside this record has the commit of an old partial receipt. Only the reader keeps that report.
  for (const pr of [7, 8]) {
    const other = await reader([8, 9], q => landed(row(q.plan('8'), 'S', q.plan('8').members.slice(0, 1))))
    const foreign = row({ ...other.q.plan('8'), key: '7', entry: 'E-7', members: [{ pr, head: 'h' + pr }] })
    assert.deepEqual(states(await other.q.observe(key => key === '8' ? landed(foreign) : undefined)), ['8 contested', '40 queued'], String(pr))
  }
  // Two parts disagree only if nothing shows the whole.
  const whole = await reader([8, 9], q => landed(row(q.plan('8')))), [first, second] = whole.q.plan('8').members
  await whole.report(row(whole.q.plan('8'), 'S', [first]))
  assert.deepEqual(states(await whole.report(row(whole.q.plan('8'), 'S', [second]))), ['8 landed', '40 queued'])
})

test('evidence for a changed admission is no claim, so it cannot contest an exact one', async () => {
  for (const changedRow of ['own', 'group', 'neighbor']) {
    const q = queue()
    await q.start(ask('8', [8]), ask('9', [9]), ask('40', [40]))
    const changed = (key: string) => ({ ...q.plan(key), proofRefs: ['replaced'] })
    await q.observe(key => key !== '8' ? undefined
      : changedRow === 'group' ? joined([changed('9'), q.plan('8')]) : landed(row(changed(changedRow === 'own' ? '8' : '9'))))
    const lines = await q.observe(key => key === '40' ? landed(row(q.plan('40'))) : undefined)
    assert.deepEqual(states(lines), ['8 queued', '9 queued', '40 landed'], changedRow)
  }
})

test('a group with a request outside this record still claims its commit, in both orders', async () => {
  for (const order of [['8', '40'], ['40', '8']]) {
    const q = queue()
    await q.start(ask('8', [8]), ask('40', [40]))
    const missing = { ...q.plan('8'), key: '7', entry: 'E-7', members: [{ pr: 7, head: 'h7' }] }
    let lines: QueueLine[] = []
    for (const turn of order) lines = await q.observe(key => key !== turn ? undefined
      : key === '8' ? joined([missing, q.plan('8')]) : landed(row(q.plan('40'))))
    assert.deepEqual(states(lines), ['8 contested', '40 contested'], order.join())
  }
})

test('a claim for a request whose reply is still missing is kept until that request is recovered', async () => {
  const q = queue()
  await q.start(ask('8', [8]), ask('40', [40]))
  const exact = q.plan('40'), store = q.store
  // The provider accepted 40, but this record has not seen its entry yet.
  store.transact(({ operations }) => {
    const row = operations.get('40')!
    operations.set('40', { ...row, observation: { kind: 'uncertain', intent: row.observation.intent } })
  })
  await q.observe(() => landed(row(exact)))
  assert.deepEqual(states(await q.observe(key => key === '8' ? landed(row(q.plan('8'))) : undefined)), ['8 contested', '40 uncertain'])
})

test('a read that never returns delays credit, but every earlier claim is already saved', async () => {
  const q = queue()
  await q.start(ask('8', [8]), ask('40', [40]))
  const asked = Promise.withResolvers<void>()
  void q.observe(key => {
    if (key === '8') return landed(row(q.plan('8')))
    asked.resolve()
    return new Promise<Read>(() => {})
  })
  await asked.promise
  assert.equal(q.record().operations.get('8')!.settlement?.kind, undefined)
  assert.equal(q.record().operations.get('8')!.associatedAt, 'S')
  const lines = await q.observe(key => key === '40' ? landed(row(q.plan('40'))) : undefined)
  assert.deepEqual(states(lines), ['8 contested', '40 contested'])
})

/** Start a pass that reads 8 and then waits for 40 forever. Return once the answer for 8 has been handled. */
async function interrupted(q: ReturnType<typeof queue>, read: (key: string) => Read) {
  const asked = Promise.withResolvers<void>()
  void q.observe(key => {
    if (key === '8') return read(key)
    asked.resolve()
    return new Promise<Read>(() => {})
  })
  await asked.promise
}

test('an interrupted pass keeps a verified exit, so a later landing for it is contested in either order', async () => {
  for (const firstRead of ['exit', 'landing']) for (const stopped of [true, false]) {
    const q = queue()
    await q.start(ask('8', [8]), ask('40', [40]))
    const exit = () => exited(q.plan('8')), landing = () => landed(row(q.plan('8')))
    const [first, second] = firstRead === 'exit' ? [exit, landing] : [landing, exit]
    if (stopped) await interrupted(q, first)
    else await q.observe(key => key === '8' ? first() : undefined)
    // 8 is finished in the completed pass. Then only another reader can still report its landing.
    const lines = await q.observe(key => key === '8' || (!stopped && firstRead === 'exit') ? second() : undefined)
    if (!stopped && firstRead === 'landing') {
      assert.deepEqual(states(lines), ['8 landed', '40 queued'])
      continue
    }
    const [line] = lines
    assert.deepEqual([line.state, line.commit, line.followUp, line.contest?.exit?.reason],
      ['contested', undefined, undefined, 'removed'], [firstRead, stopped].join())
    assert.deepEqual(line.contest?.claims, [{ commit: 'S', keys: ['8'], members: [{ pr: 8, head: 'h8' }] }])
    assert.deepEqual(states(await q.observe(() => undefined, [ask('retry', [8]), ask('5', [5])])),
      ['8 contested', '40 queued', '5 queued', 'retry blocked'])
  }
})

test('a saved exit changes nothing until a pass completes, and then needs no second read', async () => {
  for (const next of ['missing', 'same exit', 'no result']) {
    const q = queue()
    await q.start(ask('8', [8]), ask('40', [40]))
    await interrupted(q, () => exited(q.plan('8')))
    const saved = q.record().operations.get('8')!
    assert.deepEqual([saved.settlement, saved.departure?.followUp.reason], [undefined, 'removed'])
    // Another writer cannot take the pull request yet.
    const blocked = await resumeQueue({ transact: q.store.transact }, { provider: 'other', atomic: true, enqueue: async () => undefined,
      lookup: async () => undefined, landing: async () => undefined }, [])
    assert.deepEqual(states(blocked), ['8 queued', '40 queued'])
    assert.equal(blocked[0].followUp, undefined)
    const lines = await q.observe(key => key !== '8' || next === 'missing' ? undefined
      : next === 'same exit' ? exited(q.plan('8')) : { history: history('X'), mappings: [] }, [ask('again', [8])])
    assert.deepEqual(states(lines), ['8 left', '40 queued', 'again queued'], next)
    assert.equal(lines[0].followUp?.reason, 'removed')
    await q.observe(() => undefined)
    assert.deepEqual(states(await q.observe(key => key === 'again' ? landed(row(q.plan('again'), 'T')) : undefined)),
      ['8 left', '40 queued', 'again landed'])
  }
})

test('an association found after a saved exit keeps the request reserved', async () => {
  const held = queue()
  await held.start(ask('8', [8]), ask('40', [40]))
  await interrupted(held, () => exited(held.plan('8')))
  const seen = row(held.plan('8'))
  seen.test.result = 'cancelled'
  assert.deepEqual(states(await held.observe(key => key === '40' ? landed(seen) : undefined)), ['8 contested', '40 queued'])
  assert.deepEqual(states(await held.observe(() => undefined, [ask('again', [8])])), ['8 contested', '40 queued', 'again blocked'])
})

test('an exit with evidence for a changed group is not saved', async () => {
  const q = queue()
  await q.start(ask('8', [8]), ask('40', [40]))
  for (const admissions of [[q.plan('8'), { ...q.plan('40'), proofRefs: ['replaced'] }], [q.plan('40')]]) {
    await interrupted(q, () => ({ ...exited(q.plan('8')), admissions }))
    assert.equal(q.record().operations.get('8')!.departure, undefined)
    assert.deepEqual(states(await q.observe(() => undefined)), ['8 queued', '40 queued'])
  }
})

type Queue = ReturnType<typeof queue>
type Step = { by: string, read: () => Read }
const orders = <T,>(items: T[]): T[][] => items.length < 2 ? [items]
  : items.flatMap((item, i) => orders(items.toSpliced(i, 1)).map(rest => [item, ...rest]))

/**
 * Deliver each step through an observer that began before any of them, so a finished request can still receive a late report.
 * A stopped observer handles its step, then waits for the last request and never ends.
 */
async function deliver(q: Queue, steps: Step[], stopped: boolean) {
  const turns = steps.map(({ by, read }) => {
    const asked = Promise.withResolvers<void>(), answer = Promise.withResolvers<Read>(), reached = Promise.withResolvers<void>()
    const pass = q.observe(key => {
      if (key === by) { asked.resolve(); return answer.promise }
      if (key !== 'last' || !stopped) return
      reached.resolve()
      return new Promise<Read>(() => {})
    })
    return { asked: asked.promise, answer: () => answer.resolve(read()), done: stopped ? reached.promise : pass }
  })
  for (const turn of turns) await turn.asked
  for (const turn of turns) { turn.answer(); await turn.done }
}

test('a verified exit and a full landing of the same admission are contested in every order, with or without earlier evidence', async () => {
  const single = (q: Queue) => {
    const seen = row(q.plan('8'))
    seen.test.result = 'cancelled'
    return { early: { by: '8', read: () => landed(seen) }, exit: { by: '8', read: () => exited(q.plan('8')) }, landing: { by: '8', read: () => landed(row(q.plan('8'))) } }
  }
  const partial = (q: Queue) => ({ ...single(q), early: { by: '8', read: () => landed(row(q.plan('8'), 'S', q.plan('8').members.slice(0, 1))) } })
  const group = (q: Queue) => {
    const both = joined([q.plan('8'), q.plan('two')])
    return { early: { by: '8', read: () => ({ ...both, admissions: undefined, mappings: both.mappings.slice(0, 1) }) },
      exit: { by: 'two', read: () => exited(q.plan('two')) }, landing: { by: '8', read: () => both } }
  }
  for (const [name, prs, steps] of [['single', [8], single], ['partial', [8, 9], partial], ['joined', [8], group]] as const)
    for (const stopped of [false, true]) {
      const clear = ['early', 'landing'] as const, all = ['early', 'exit', 'landing'] as const
      const results: QueueLine['contest'][] = []
      for (const order of [...orders([...all]), ...orders(['exit', 'landing'] as (typeof all)[number][]), ...orders([...clear])]) {
        const q = queue(), label = [name, stopped, ...order].join()
        await q.start(ask('8', prs), ask('two', [2]), ask('last', [40]))
        const step = steps(q)
        await deliver(q, order.map(kind => step[kind]), stopped)
        const ends = name === 'joined' ? ['8', 'two'] : ['8']
        // Without an exit nothing contradicts the landing. An interrupted pass needs to read it once more.
        const lines = (await q.observe(key => stopped && !order.some(kind => kind === 'exit') && key === '8' ? step.landing.read() : undefined,
          [ask('retry', [8]), ask('other', [50])]))
        const found = lines.filter(({ key }) => ends.includes(key))
        assert.deepEqual(found.map(({ key }) => key), ends, label)
        if (!order.some(kind => kind === 'exit')) {
          assert.ok(found.every(({ state, commit }) => state === 'landed' && commit === 'S'), label)
          continue
        }
        assert.ok(found.every(({ state, commit, followUp }) => state === 'contested' && !commit && !followUp), label + JSON.stringify(found))
        assert.equal(found.at(-1)!.contest!.exit!.reason, 'removed', label)
        assert.deepEqual(states(lines).slice(-2), ['other queued', 'retry blocked'], label)
        assert.deepEqual(q.sent, ['8', 'two', 'last', 'other'], label)
        if (order.length === 3) results.push({ ...found.at(-1)!.contest!, receipt: undefined })
      }
      for (const contest of results) assert.deepEqual(contest, results[0], name)
    }
})

test('a verified exit and an association or partial result surface together, in both orders and across a restart', async () => {
  for (const part of [false, true]) for (const exitFirst of [false, true]) for (const stopped of [false, true]) {
    const q = queue()
    await q.start(ask('8', [8, 9]), ask('last', [40]))
    const members = q.plan('8').members.slice(0, 1), seen = row(q.plan('8'), 'S', members)
    if (!part) seen.test.result = 'cancelled'
    const steps = [{ by: '8', read: () => landed(seen) }, { by: '8', read: () => exited(q.plan('8')) }]
    await deliver(q, exitFirst ? steps.reverse() : steps, stopped)
    const [line] = await q.observe(() => undefined), label = [part, exitFirst, stopped].join()
    assert.deepEqual([line.state, line.commit, line.followUp], ['contested', undefined, undefined], label)
    // The association names a commit even where no evidence could earn credit.
    const receipt = stopped ? undefined : exitFirst ? 'left' : part ? 'partial' : undefined
    assert.deepEqual(line.contest, { claims: part ? [{ commit: 'S', keys: ['8'], members }] : [], ...(!part && { associatedAt: 'S', reserved: members }),
      ...(receipt && { receipt }), exit: { key: JSON.stringify(['o/r', 'main', 'native', 1, '8', 'E-8']), reason: 'removed' } }, label)
    assert.deepEqual(states(await q.observe(() => undefined, [ask('again', [8]), ask('5', [5]), ask('9', [9])])),
      // Only landing evidence also holds the member that no commit names.
      part ? ['8 contested', 'last queued', '5 queued', 'again blocked', '9 blocked'] : ['8 contested', 'last queued', '5 queued', '9 queued', 'again blocked'], label)
  }
})

test('an absence, a refusal or an exit for another admission contradicts nothing', async () => {
  for (const control of ['absent', 'incomplete', 'still active', 'another admission', 'refused']) {
    const q = queue()
    await q.start(ask('8', [8]), ask('40', [40]))
    const seen = row(q.plan('8')), other = exited(q.plan('40')).exit!
    seen.test.result = 'cancelled'
    await q.observe(key => key === '8' ? landed(seen) : undefined)
    if (control === 'refused') {
      // The reply for 8 is missing here, and the provider then says that it refused 8.
      const queued = q.record().operations.get('8')!
      const put = (observation: typeof queued.observation) => q.store.transact(({ operations }) => {
        operations.set('8', { ...operations.get('8')!, observation })
      })
      put({ kind: 'uncertain', intent: queued.observation.intent })
      const lines = await resumeQueue(q.store, { provider: 'native', atomic: true, enqueue: async () => undefined, landing: async () => undefined,
        async lookup(intent) { return { intent, kind: 'refused', complete: true } } }, [])
      assert.deepEqual(states(lines), ['8 uncertain', '40 queued'])
      put(queued.observation)
    } else await q.observe(key => {
      if (key !== '8') return
      const read = exited(q.plan('8'))
      if (control === 'absent') return { ...read, exit: undefined }
      if (control === 'another admission') return { ...read, exit: other }
      return { ...read, exit: { ...read.exit!, ...(control === 'incomplete' ? { complete: false } : { active: ['E-8'] }) } }
    })
    assert.equal(q.record().operations.get('8')!.departure, undefined, control)
    assert.deepEqual(states(await q.observe(() => undefined)), ['8 queued', '40 queued'], control)
    assert.deepEqual(states(await q.observe(key => key === '8' ? landed(row(q.plan('8'))) : undefined)), ['8 landed', '40 queued'], control)
  }
})

test('the association of a later admission does not contest the earlier exit of the same pull request', async () => {
  const q = queue()
  await q.start(ask('old', [1]), ask('40', [40]))
  await q.observe(key => key === 'old' ? exited(q.plan('old')) : undefined)
  await q.observe(() => undefined, [ask('again', [1])])
  await q.observe(() => undefined)
  const seen = row(q.plan('again'))
  seen.test.result = 'cancelled'
  assert.deepEqual(states(await q.observe(key => key === '40' ? landed(seen) : undefined)), ['old left', '40 queued', 'again queued'])
  assert.deepEqual(states(await q.observe(key => key === 'again' ? landed(row(q.plan('again'))) : undefined)), ['old left', '40 queued', 'again landed'])
})

test('only another admission that can be the named commit explains it, in both orders', async () => {
  const named = (plan: Submission, commit = 'S') => { const seen = row(plan, commit); seen.test.result = 'cancelled'; return landed(seen) }
  type Turn = (q: Queue) => unknown
  const reads = (by: string, read: (q: Queue) => Read): Turn => q => q.observe(key => key === by ? read(q) : undefined)
  // `old` left, and its pull request came back as `again`. Then these reports arrive in either order.
  const found = reads('40', q => named(q.plan('old'))), lands = (base?: string) => reads('again', q => ({ ...landed(row(q.plan('again'), 'T')), history: history('T', base) }))
  const cases: [string, Parameters<typeof ask>[2], Turn[], string[]][] = [
    ['the same commit', {}, [found, reads('again', q => landed(row(q.plan('again'))))], ['old left', '40 queued', 'again landed', 'next queued']],
    // Its commit has another parent than the approval of `old`, so the two are different deliveries.
    ['a newer base', { base: 'N' }, [found], ['old contested', '40 queued', 'again queued', 'next blocked']],
    ['a newer base that landed', { base: 'N' }, [found, lands('N')], ['old contested', '40 queued', 'again landed', 'next blocked']],
    ['another commit', {}, [found, lands()], ['old contested', '40 queued', 'again landed', 'next blocked']],
    ['another head', { head: 'new' }, [found], ['old contested', '40 queued', 'again queued', 'next blocked']],
    ['it left too', {}, [found, reads('again', q => exited(q.plan('again')))], ['old contested', '40 queued', 'again contested', 'next blocked']],
  ]
  for (const [name, change, turns, expected] of cases) for (const order of orders(turns)) {
    const q = queue()
    await q.start(ask('old', [1]), ask('40', [40]))
    await reads('old', q => exited(q.plan('old')))(q)
    await q.observe(() => undefined, [ask('again', [1], change)])
    await q.observe(() => undefined)
    for (const turn of order) await turn(q)
    const lines = await q.observe(() => undefined, [ask('next', [1], { head: 'next' }), ask('5', [5])])
    assert.deepEqual(states(lines).filter(line => line !== '5 queued').sort(), [...expected].sort(), name)
    assert.ok(states(lines).includes('5 queued'), name)
    const old = lines.find(({ key }) => key === 'old')!
    if (old.contest) assert.deepEqual([old.contest.associatedAt, old.contest.claims, old.contest.receipt], ['S', [], 'left'], name)
    const saved = q.record()
    await q.observe(() => undefined)
    assert.deepEqual(q.record(), saved)
  }
  // A refused admission explains nothing, and one for another branch neither.
  const replace = (change: object, branch = 'main'): Turn => q => q.store.transact(({ operations }) => {
    const again = operations.get('again')!, { observation } = again
    operations.set('again', { ...again, observation: { ...observation, ...change, intent: { ...observation.intent, branch } } as typeof observation })
  })
  // Two members left together and one is back. That explains only a commit that names nothing else.
  for (const [prs, members, turns, expected] of [[[1], [0], [replace({ kind: 'refused' })], 'contested'], [[1], [0], [replace({}, 'release')], 'contested'], [[1], [0], [], 'left'], [[1, 2], [0], [], 'left'], [[1, 2], [0, 1], [], 'contested'], [[1, 2], [1], [], 'contested']] as const) {
    const q = queue()
    await q.start(ask('old', prs), ask('40', [40]))
    await reads('old', q => exited(q.plan('old')))(q)
    await q.observe(() => undefined, [ask('again', [1])])
    await q.observe(() => undefined)
    for (const turn of turns) await turn(q)
    const plan = q.plan('old'), seen = row(plan, 'S', members.map(i => plan.members[i]))
    seen.test.result = 'cancelled'
    assert.equal((await q.observe(key => key === '40' ? landed(seen) : undefined))[0].state, expected, [prs, members].join(' of '))
  }
})

test('a pull request that somebody merged by hand after the exit holds only itself', async () => {
  for (const exitFirst of [true, false]) for (const [first, second] of [['S', 'T'], ['T', 'S']]) {
    const q = queue()
    await q.start(ask('old', [1, 2, 3]), ask('40', [40]))
    const plan = q.plan('old'), leave = () => q.observe(key => key === 'old' ? exited(plan) : undefined)
    const name = (commit: string, i: number) => {
      const seen = row(plan, commit, [plan.members[i]])
      seen.test.result = 'cancelled'
      return q.observe(key => key === '40' ? landed(seen) : undefined)
    }
    if (exitFirst) await leave()
    await name(first, 0)
    if (!exitFirst) await leave()
    // A second commit names another member, so that one is in doubt too.
    await name(second, 2)
    const lines = await q.observe(() => undefined, [ask('one', [1], { base: 'S', head: 'new' }), ask('two', [2], { head: 'new' }), ask('three', [3]), ask('both', [1, 2])])
    assert.deepEqual(states(lines), ['old contested', '40 queued', 'two queued', 'one blocked', 'three blocked', 'both blocked'])
    assert.deepEqual([lines[0].contest!.associatedAt, lines[0].contest!.reserved], ['S', [plan.members[0], plan.members[2]]])
    await q.observe(() => undefined, [ask('two again', [2], { head: 'new' })])
    assert.deepEqual(q.sent, ['old', '40', 'two'])
  }
})

test('the order of two naming commits and two rival claims changes no state and nothing that is shown for the exit', async () => {
  const answers = new Set<string>()
  for (const order of orders(['S names old', 'T names old', 'again claims T', '9 claims T'])) {
    const q = queue()
    await q.start(ask('old', [1]), ask('40', [40]), ask('9', [9]))
    await q.observe(key => key === 'old' ? exited(q.plan('old')) : undefined)
    await q.observe(() => undefined, [ask('again', [1])])
    await q.observe(() => undefined)
    for (const turn of order) await q.observe(key => {
      if (turn.endsWith('claims T')) return turn.startsWith(key + ' ') ? landed(row(q.plan(key), 'T')) : undefined
      const seen = row(q.plan('old'), turn[0])
      seen.test.result = 'cancelled'
      return key === '40' ? landed(seen) : undefined
    })
    const lines = await q.observe(() => undefined)
    assert.deepEqual(states(lines), ['old contested', '40 queued', '9 contested', 'again contested'], order.join())
    answers.add(JSON.stringify(lines[0]))
  }
  assert.equal(answers.size, 1)
})

test('two rival claims for another commit leave the old exit contested, whichever came first', async () => {
  for (const order of orders(['again', '9'])) {
    const q = queue()
    await q.start(ask('old', [1]), ask('40', [40]), ask('9', [9]))
    await q.observe(key => key === 'old' ? exited(q.plan('old')) : undefined)
    await q.observe(() => undefined, [ask('again', [1])])
    await q.observe(() => undefined)
    const seen = row(q.plan('old'))
    seen.test.result = 'cancelled'
    await q.observe(key => key === '40' ? landed(seen) : undefined)
    for (const by of order) await q.observe(key => key === by ? landed(row(q.plan(by), 'T')) : undefined)
    assert.deepEqual(states(await q.observe(() => undefined)), ['old contested', '40 queued', '9 contested', 'again contested'], order.join())
  }
})

test('an exit whose own read names the work is not saved, so the request stays reserved without a contest', async () => {
  for (const before of [false, true]) {
    const q = queue()
    await q.start(ask('8', [8]), ask('40', [40]))
    const seen = row(q.plan('8'))
    seen.test.result = 'cancelled'
    if (before) await q.observe(key => key === '8' ? landed(seen) : undefined)
    await q.observe(key => key === '8' ? { ...exited(q.plan('8'), 'S'), mappings: [seen] } : undefined)
    assert.deepEqual(states(await q.observe(() => undefined, [ask('again', [8])])), ['8 queued', '40 queued', 'again blocked'])
  }
})

test('an integration commit keeps every pull request of its request reserved, even if another report names only one', async () => {
  const change = { pr: 99, head: 'h99' }, route = { kind: 'integration', change } as const
  for (const control of ['carried', 'reply missing', 'another request', 'another entry', 'another change', 'another branch', 'another base', 'another commit']) for (const order of orders(['integration', 'exit', 'name'])) {
    const q = queue()
    await q.start(ask('8', [1, 2]), ask('40', [40]))
    const plan = q.plan('8'), carried = row(plan), direct = row(plan, 'S', [change]), seen = row(plan, 'S', plan.members.slice(0, 1))
    Object.assign(carried.test, { route, result: 'pending' })
    Object.assign(carried.association, { route, members: [change] })
    seen.test.result = 'cancelled'
    if (control === 'another request') carried.test.request = { ...plan, proofRefs: ['replaced'] }
    if (control === 'another entry') carried.test.request = { ...plan, entry: 'E-other' }
    if (control === 'another change') carried.association.members = [{ ...change, head: 'other' }]
    if (control === 'another branch') carried.association.branch = 'release'
    if (control === 'another base') carried.association.base = 'N'
    if (control === 'another commit') carried.association.commit = 'T'
    for (const step of order) {
      const queued = q.record().operations.get('8')!.observation
      const put = (observation: typeof queued) => q.store.transact(({ operations }) => { operations.get('8')!.observation = observation })
      // The record can learn of the integration before it has the reply for 8.
      if (control === 'reply missing' && step === 'integration') put({ kind: 'uncertain', intent: queued.intent })
      await q.observe(key => step === 'exit' ? key === '8' ? exited(plan) : undefined
        : key === '40' ? { history: history('S'), mappings: step === 'name' ? [seen] : [null!, carried, direct] } : undefined)
      put(queued)
    }
    const all = control === 'carried' || control === 'reply missing', label = [control, ...order].join()
    const lines = await q.observe(() => undefined, [ask('two', [2], { head: 'new' })])
    assert.deepEqual(states(lines), ['8 contested', '40 queued', 'two ' + (all ? 'blocked' : 'queued')], label)
    assert.deepEqual(lines[0].contest!.reserved, all ? plan.members : plan.members.slice(0, 1), label)
  }
})

test('a contested exit frees no pull request until a pass has finished after it was saved', async () => {
  for (const late of ['nothing', 'names 2', 'integration']) {
    const q = queue()
    await q.start(ask('8', [1, 2]), ask('40', [40]))
    const plan = q.plan('8'), change = { pr: 99, head: 'h99' }, route = { kind: 'integration', change } as const
    const name = (i: number) => { const seen = row(plan, 'S', [plan.members[i]]); seen.test.result = 'cancelled'; return landed(seen) }
    const two = ask('two', [2], { head: 'new' })
    await q.observe(key => key === '40' ? name(0) : undefined)
    // B waits for 40. Then A saves the exit and waits for 40 too. The read of B ends without an answer.
    const asked = Promise.withResolvers<void>(), answer = Promise.withResolvers<Read>()
    const b = q.observe(key => { if (key === '40') { asked.resolve(); return answer.promise } }, [two])
    await asked.promise
    await interrupted(q, () => exited(plan))
    answer.resolve(undefined)
    const lines = await b
    assert.deepEqual(states(lines), ['8 contested', '40 queued', 'two blocked'], late)
    assert.deepEqual([lines[0].contest!.associatedAt, lines[0].contest!.reserved], ['S', undefined])
    // A stops here. The next pass can still hear about PR 2, and only its end frees what no commit names.
    const integration = row(plan)
    Object.assign(integration.test, { route, result: 'pending' })
    Object.assign(integration.association, { route, members: [change] })
    const after = await q.observe(key => key !== '40' || late === 'nothing' ? undefined : late === 'integration' ? landed(integration) : name(1), [two])
    const free = late === 'nothing'
    assert.deepEqual(states(after), ['8 contested', '40 queued', 'two ' + (free ? 'queued' : 'blocked')], late)
    assert.deepEqual(after[0].contest!.reserved, free ? plan.members.slice(0, 1) : plan.members, late)
  }
})

test('a pass for another provider does not free a pull request of a contested exit', async () => {
  const q = queue()
  await q.start(ask('8', [1, 2]), ask('40', [40]))
  const seen = row(q.plan('8'), 'S', q.plan('8').members.slice(0, 1))
  seen.test.result = 'cancelled'
  await q.observe(key => key === '40' ? landed(seen) : undefined)
  await interrupted(q, () => exited(q.plan('8')))
  const other = { provider: 'other', atomic: true, enqueue: async () => undefined, lookup: async () => undefined, landing: async () => undefined }
  assert.equal((await resumeQueue(q.store, other, []))[0].contest!.reserved, undefined)
  assert.deepEqual((await q.observe(() => undefined))[0].contest!.reserved, [{ pr: 1, head: 'h1' }])
})

test('a landed request keeps its record when another reader names it again', async () => {
  const q = queue()
  await q.start(ask('8', [8]), ask('40', [40]))
  await q.observe(key => key === '8' ? landed(row(q.plan('8'))) : undefined)
  const saved = q.record(), seen = row(q.plan('8'), 'T')
  seen.test.result = 'cancelled'
  assert.deepEqual(states(await q.observe(key => key === '40' ? landed(seen) : undefined)), ['8 landed', '40 queued'])
  assert.deepEqual(q.record().operations.get('8'), saved.operations.get('8'))
})

test('a record from before the named members were kept still shows its contest', async () => {
  for (const again of [false, true]) {
    const q = queue()
    await q.start(ask('8', [8, 9]), ask('40', [40]))
    const seen = row(q.plan('8'), 'S', q.plan('8').members.slice(0, 1))
    seen.test.result = 'cancelled'
    await q.observe(key => key === '8' ? landed(seen) : undefined)
    q.store.transact(({ operations }) => { delete operations.get('8')!.associated })
    // A second commit does not replace the saved one. Nobody knows which members the saved one names, so all stay reserved.
    seen.association.commit = 'T'
    if (again) await q.observe(key => key === '8' ? { ...landed(seen), history: history('T') } : undefined)
    const lines = await q.observe(key => key === '8' ? exited(q.plan('8')) : undefined, [ask('9', [9])])
    assert.deepEqual(states(lines), ['8 contested', '40 queued', '9 blocked'])
    assert.deepEqual([lines[0].contest!.associatedAt, lines[0].contest!.reserved], ['S', q.plan('8').members])
  }
})

test('an older record that kept an integration commit without members holds every pull request of its request', async () => {
  const change = { pr: 99, head: 'h99' }, route = { kind: 'integration', change } as const
  // `own` is a read of 8 itself, which replaces the saved result. `other` is a report through 40.
  for (const order of [['exit'], ...orders(['exit', 'other']), ...orders(['exit', 'own']), ...orders(['exit', 'own', 'other'])]) for (const commit of ['S', 'T']) {
    const q = queue()
    await q.start(ask('8', [1, 2]), ask('40', [40]))
    const plan = q.plan('8'), integration = row(plan), seen = row(plan, commit, plan.members.slice(0, 1))
    Object.assign(integration.test, { route, result: 'pending' })
    Object.assign(integration.association, { route, members: [change] })
    seen.test.result = 'cancelled'
    await q.observe(key => key === '8' ? landed(integration) : undefined)
    q.store.transact(({ operations }) => {
      const old = operations.get('8')!
      assert.deepEqual(old.settlement?.kind === 'uncertain' && old.settlement.observed, { commit: 'S', members: [] })
      delete old.associated
      delete old.associatedAt
    })
    for (const step of order) await q.observe(key => key !== (step === 'other' ? '40' : '8') ? undefined : step === 'exit' ? exited(plan) : landed(seen))
    const lines = await q.observe(() => undefined, [ask('two', [2], { head: 'new' })]), label = [commit, ...order].join()
    assert.deepEqual(states(lines), ['8 contested', '40 queued', 'two blocked'], label)
    assert.deepEqual([lines[0].contest!.associatedAt, lines[0].contest!.reserved], ['S', plan.members], label)
  }
})

/** Four requests and U. A group report goes to its open requests, or `late` to U, since a finished request is not read again. X is missing here. */
async function overlap() {
  const q = queue()
  await q.start(...['8', '9', '10', '11'].map(key => ask(key, [+key])), ask('U', [70]))
  const plan = (key: string) => key === 'X' ? { ...q.plan('8'), key, entry: 'E-X', members: [{ pr: 7, head: 'h7' }] } : q.plan(key)
  const group = (name: string, [members, commit] = name.split('@')) => members.includes('+') ? joined(members.split('+').map(plan), commit) : landed(row(plan(members), commit))
  const report = async (name: string, late = false) => states(await q.observe(key => (late ? key === 'U' : name.split(/[+@]/).includes(key)) ? group(name) : undefined)).slice(0, 4)
  return { q, group, report }
}
const pairs = ['8+9', '9+10', '8+10'], three = (state: string) => ['8 ' + state, '9 ' + state, '10 ' + state]

test('reports of overlapping pairs stay contested in every order until one report names the whole group', async () => {
  const held = [...three('contested'), '11 queued'], done = [...three('landed'), '11 queued'], retries = () => [ask('8b', [8]), ask('9b', [9]), ask('10b', [10]), ask('50', [50])]
  for (const order of orders(pairs)) {
    const { q, group, report } = await overlap(), label = order.join()
    await report(order[0])
    for (const name of order.slice(1)) assert.deepEqual(await report(name), held, label)
    const saved = q.record()
    for (const name of pairs) assert.deepEqual([await report(name), q.record()], [held, saved], label)
    const lines = await q.observe(key => key === 'U' ? group('U@V') : undefined, retries())
    assert.deepEqual(states(lines), [...held, 'U landed', '50 queued', '8b blocked', '9b blocked', '10b blocked'], label)
    // The whole group settles it once. Earlier receipts stay as they were, and nothing is read or changed again.
    assert.deepEqual(await report('8+9+10'), done, label)
    const settled = q.record(), last = ['8', '9', '10'].find(key => !order[0].split('+').includes(key))!
    for (const key of order[0].split('+')) assert.deepEqual(settled.operations.get(key)!.settlement, saved.operations.get(key)!.settlement, label)
    q.reads.length = 0
    assert.deepEqual([await report('8+9+10'), q.record(), q.reads], [done, settled, ['11', '50']], label)
    const once = await overlap(), onePass = await once.q.observe(key => order[+key - 8] ? once.group(order[+key - 8]) : undefined)
    assert.deepEqual(states(onePass).slice(0, 4), held, label)
    // The record that v1 at ec8a5be8 credited the third pair, too, opens as contested and unchanged. Only another request can still bring the whole group.
    saved.operations.get(last)!.settlement = settled.operations.get(last)!.settlement
    const old = queue(serialize(saved)), opened = await old.observe(() => undefined, retries().slice(0, 3))
    assert.deepEqual([states(opened).slice(0, 4), opened.map(({ contest }) => contest?.receipt).slice(0, 4), old.record(), old.sent], [held, ['landed', 'landed', 'landed', undefined], saved, []], label)
    assert.deepEqual(states(await old.observe(key => key === 'U' ? group('8+9+10') : undefined)).slice(0, 4), done, label)
  }
})

test('one report has to name every request that the others name, even one that is missing here', async () => {
  for (const [reports, state] of [['8+9+10 8+9 9+10 8+10', [...three('landed'), '11 queued']], ['8+9+10 8+9+11 10+11', [...three('contested'), '11 contested']],
    ['8+9+10 8+9+11 10+11 8+9+10+11', [...three('landed'), '11 landed']], ['8+9 9+X 8+X', ['8 contested', '9 contested', '10 queued', '11 queued']],
    ['8+9 9+10 8+9+10 10@T', [...three('contested'), '11 queued']]] as const) for (const order of orders(reports.split(' '))) {
    const { report } = await overlap()
    for (const name of order) { await report(name); await report(name, true) }
    assert.deepEqual(await report('U@V'), state, order.join())
  }
  // A group with X ends this dispute and proves no landing here. Only the receipt from 8+9 before it still counts, and it alone justifies 8b.
  for (const [order, state] of [['8+9 9+X 8+X 8+9+X', 'landed'], ['9+X 8+X 8+9 8+9+X', 'queued']]) {
    const { q, report } = await overlap(), seen: unknown[] = [], receipt = () => q.record().operations.get('8')!.settlement
    for (const name of order.split(' ')) { await report(name); seen.push((await report(name, true))[0], receipt()) }
    const first = state === 'landed' ? seen[1] : undefined, lines = await q.observe(() => undefined, [ask('8b', [8])])
    assert.deepEqual([...seen.slice(4), ...states(lines).slice(0, 2), q.sent.includes('8b'), q.record().operations.has('X')], ['8 contested', first, '8 ' + state, first, '8 ' + state, '9 ' + state, !!first, false], order)
    assert.deepEqual(await report('8@T', true), ['8 contested', '9 contested', '10 queued', '11 queued'], order)
  }
})
